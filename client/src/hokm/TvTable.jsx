import { useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { isMuted, playSound, setMuted, unlockSound } from './sound.js';
import { EmotePop } from './EmoteSheet.jsx';
import { Stage, useStage } from './Stage.jsx';

const POP_MS = 3400;
const TOO_FAR_BEHIND = 3;

const beforeDeal = (view) => ({
  ...view, phase: 'intro', turn: null, hakem: null, trump: null, stock: 52, discards: 0, counts: view.counts.map(() => 0), trick: [], tricks: [0, 0], piles: [0, 0],
  abilities: view.counts.map(() => []), double: false, result: null, hands: undefined,
});

function toggleFullScreen() {
  const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
  change?.catch(() => {});
}

export default function TvTable({ socket, first, latest, online, idle, onLeave }) {
  const { t } = useLang();
  const starts = first.events.some((e) => e.t === 'shuffle');
  const stage = useStage({ view: starts ? beforeDeal(first.view) : first.view, seats: first.seats, deck: first.deck, far: true });
  const [clock, setClock] = useState(null);
  const [paused, setPaused] = useState(first.paused);
  const [pops, setPops] = useState([]);
  const [quiet, setQuiet] = useState(isMuted);
  const { ready, show, sceneRef, setSeats } = stage;
  const queue = useRef([]);
  const wake = useRef(() => {});

  useEffect(() => {
    let alive = true;
    let running = false;
    let started = false;
    let shownDeck = first.deck;
    const timers = new Set();
    const stamp = ({ msLeft, budget }) => (msLeft === null || msLeft === undefined ? null : { deadline: Date.now() + msLeft, budget });
    const changeDeck = (id) => {
      if (id === shownDeck) return;
      shownDeck = id;
      sceneRef.current?.setDeck(id);
    };

    const run = async () => {
      if (running || !started) return;
      running = true;
      while (alive && queue.current.length > 0) {
        const behind = queue.current.length > TOO_FAR_BEHIND;
        const update = behind ? queue.current.at(-1) : queue.current.shift();
        if (behind) queue.current = [];
        setClock(update.clock);
        changeDeck(update.deck);
        await show(behind ? { ...update, events: [] } : update);
      }
      running = false;
    };
    wake.current = () => {
      started = true;
      run();
    };

    const onWatch = (update) => {
      if (!update.view) return;
      setPaused(update.paused);
      queue.current.push({ ...update, clock: stamp(update) });
      run();
    };
    const onSeats = ({ seats }) => setSeats(seats);
    const onPaused = (pause) => {
      for (const update of queue.current) update.clock = null;
      setClock(null);
      setPaused(pause);
    };
    const onResumed = (data) => {
      setPaused(null);
      const last = queue.current.at(-1);
      if (last) last.clock = stamp(data);
      else setClock(stamp(data));
    };
    const onDeck = ({ deck }) => changeDeck(deck);
    const onEmote = ({ p, id }) => {
      const key = `${Date.now()}-${Math.random()}`;
      setPops((list) => [...list.filter((x) => x.p !== p), { key, p, id }]);
      playSound('pop');
      const timer = setTimeout(() => {
        timers.delete(timer);
        setPops((list) => list.filter((x) => x.key !== key));
      }, POP_MS);
      timers.add(timer);
    };
    const listeners = { watch: onWatch, seats: onSeats, paused: onPaused, resumed: onResumed, deck: onDeck, emote: onEmote };
    for (const [event, listener] of Object.entries(listeners)) socket.on(event, listener);
    queue.current = [first, ...(latest.current === first ? [] : [{ ...latest.current, events: [] }])].map((update) => ({ ...update, clock: stamp(update) }));
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
      for (const [event, listener] of Object.entries(listeners)) socket.off(event, listener);
    };
  }, [socket]);

  useEffect(() => {
    if (ready) wake.current();
  }, [ready]);

  const toggleSound = () => {
    setMuted(!quiet);
    setQuiet(!quiet);
    unlockSound();
    playSound('pop');
  };

  const tools = (
    <span className="hk-tv-tools">
      <button type="button" className="hk-icon" onClick={toggleSound} aria-pressed={quiet} aria-label={quiet ? t('Turn sound on') : t('Turn sound off')}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9Z" />{quiet ? <path d="m17 9 5 6m0-6-5 6" /> : <path d="M17 9a4 4 0 0 1 0 6m2.5-9a8 8 0 0 1 0 12" />}</svg>
      </button>
      <button type="button" className="hk-icon" onClick={toggleFullScreen} aria-label={t('Full screen')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5" /></svg></button>
      <button type="button" className="hk-icon" onClick={onLeave} aria-label={t('Stop watching')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
    </span>
  );

  return (
    <Stage
      stage={stage}
      tools={tools}
      clock={paused ? null : clock}
      look={idle ? 'hk-tv hk-tv-idle' : 'hk-tv'}
      pops={(spotOf, nameOf) => pops.map(({ key, p, id }) => {
        const { x, y, at } = spotOf(p);
        const up = at === 'middle' || y > 300;
        return <div key={key} className="hk-watch-pop" style={{ left: at === 'start' ? x + 70 : x, top: y + (up ? -84 : 84) }}><EmotePop id={id} place="screen" name={nameOf(p)} /></div>;
      })}
    >
      {paused && <p className="hk-tv-note" role="status">{t('Paused')}</p>}
      {!online && <p className="hk-tv-note hk-tv-lost" role="status">{t('Connection lost. Reconnecting...')}</p>}
    </Stage>
  );
}
