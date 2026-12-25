import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { playSound } from '../hokm/sound.js';
import { EmotePop } from '../hokm/EmoteSheet.jsx';
import { zoomFor } from '../hokm/stage.js';
import { useWatching } from '../table/useWatching.js';
import WatchTools from '../table/WatchTools.jsx';
import { KhabisScene } from './scene.js';
import { stageFor } from './stage.js';
import { applyEvent } from './views.js';
import { goalText } from './texts.js';
import Moment, { MOMENT_MS, momentOf } from './Moment.jsx';
import { Centre, Plate, Ranks, ResultNote, titleOf } from './panels.jsx';
import './sounds.js';

const PARTY = ['#ffd75e', '#f2a03d', '#c26bdc', '#fff3cf', '#e0342b'];
const NOTE_MS = 1500;
const isDeal = (events) => events.some((e) => e.t === 'shuffle');
const beforeDeal = (view) => applyEvent(view, { t: 'shuffle' });

export default function TvTable({ socket, first, latest, online, idle, onLeave }) {
  const { t } = useLang();
  const words = useRef(t);
  const rootRef = useRef(null);
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const [view, setView] = useState(() => (isDeal(first.events) ? beforeDeal(first.view) : first.view));
  const [seats, setSeats] = useState(first.seats);
  const [moment, setMoment] = useState(null);
  const [notes, setNotes] = useState({});
  const [place, setPlace] = useState(null);
  const [settled, setSettled] = useState(!isDeal(first.events));
  const [ready, setReady] = useState(false);
  const [broken, setBroken] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  words.current = t;

  const { players, options } = view;
  const zoom = zoomFor(size.w || 1, size.h || 1, true);
  const stage = useMemo(() => stageFor(size.w / zoom || 1, size.h / zoom || 1, players, true), [size, zoom, players]);

  useLayoutEffect(() => {
    const measure = () => setSize({ w: rootRef.current.clientWidth, h: rootRef.current.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(rootRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let alive = true;
    let timer;
    const timers = new Set();
    const note = (p, text) => {
      setNotes((now) => ({ ...now, [p]: text }));
      const clear = setTimeout(() => {
        timers.delete(clear);
        setNotes((now) => (now[p] === text ? { ...now, [p]: null } : now));
      }, NOTE_MS);
      timers.add(clear);
    };
    const scene = new KhabisScene(canvasRef.current, {
      onPlace: setPlace,
      onEvent: (event) => {
        if (!alive) return;
        setView((v) => applyEvent(v, event));
        if (event.t === 'skip') note(event.skipped, words.current('Skipped'));
        if (event.t === 'again') note(event.p, words.current('Plays again'));
        if (event.t === 'give') note(event.to, words.current('+{n}', { n: event.n }));
        const next = momentOf(event, first.view.options);
        if (!next) return;
        clearTimeout(timer);
        setMoment({ ...next, key: Math.random() });
        timer = setTimeout(() => setMoment(null), MOMENT_MS[next.t]);
      },
    }, { deck: first.deck, players: first.view.players, watching: true });
    sceneRef.current = scene;
    scene.init()
      .then(() => {
        if (!alive) return;
        if (!isDeal(first.events)) scene.sync(first.view);
        setReady(true);
      })
      .catch((err) => {
        console.error('The table failed to start', err);
        if (alive) setBroken(true);
      });
    return () => {
      alive = false;
      clearTimeout(timer);
      timers.forEach(clearTimeout);
      scene.dispose();
    };
  }, []);

  const show = useCallback(async ({ events, view: next, seats: nowSeats }) => {
    const scene = sceneRef.current;
    setSeats(nowSeats);
    if (isDeal(events)) setMoment(null);
    if (events.length > 0) setSettled(false);
    await scene.play(events, next);
    if (scene.disposed) return;
    setView(next);
    setSettled(true);
    if (next.result && events.length > 0) {
      playSound('win');
      for (const side of [-1, 0, 1]) scene.burst(scene.tableAt(scene.w * (0.5 + side * 0.3), scene.h * 0.35).setZ(1), PARTY, 60, 4);
    }
  }, []);

  const onLook = (name, id) => {
    if (name === 'deck') sceneRef.current.setDeck(id);
  };
  const { clock, paused, pops } = useWatching({ socket, first, latest, ready, show, setSeats, onLook });
  const nameOf = (p) => seats[p]?.name ?? t('Player');

  return (
    <div className={`hk-table kb-table hk-tv kb-tv kb-${stage.shape} ${idle ? 'hk-tv-idle' : ''}`} ref={rootRef}>
      <canvas ref={canvasRef} className="hk-canvas" aria-hidden="true" />
      <div className="hk-watch-over" style={{ zoom }}>
        <div className="hk-watch-top">
          <p className="hk-scores kb-tv-goal"><b dir="ltr">{first.code}</b><span>{goalText(t, options)}</span></p>
          <WatchTools onLeave={onLeave} />
        </div>
        {size.w > 0 && seats.map((seat, p) => <Plate key={p} p={p} seat={seat} view={view} spot={stage.seats[p]} clock={clock} note={notes[p]} />)}
        <Centre view={view} place={place} />
        {moment && <Moment key={moment.key} moment={moment} you={null} name={nameOf} />}
        {settled && view.result && (
          <div className="hk-watch-result kb-tv-result" role="status">
            <h2>{titleOf(t, view, seats)}</h2>
            <ResultNote view={view} />
            <Ranks view={view} seats={seats} />
          </div>
        )}
        {pops.map(({ key, p, id }) => {
          const spot = stage.seats[p];
          return spot && <div key={key} className="hk-watch-pop" style={{ left: spot.x, top: spot.y + (p === 0 ? -90 : 90) }}><EmotePop id={id} place="screen" name={nameOf(p)} /></div>;
        })}
        <div className="kb-tv-notes">
          {paused && <p className="hk-tv-note" role="status">{t(paused.vote ? '{name} wants to reset this hand' : '{name} paused the game', { name: paused.name })}</p>}
          {!online && <p className="hk-tv-note hk-tv-lost" role="status">{t('Connection lost. Reconnecting...')}</p>}
        </div>
        {broken && (
          <div className="hk-result" role="alert">
            <h2>{t('This browser cannot draw the table')}</h2>
            <p className="hk-note">{t('The table needs WebGL 2. Try another browser or turn on hardware acceleration.')}</p>
          </div>
        )}
      </div>
    </div>
  );
}
