import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { readReplay } from './replay.js';
import { isMuted, playSound, setMuted, unlockSound } from './sound.js';
import { Stage, useNames, useStage } from './Stage.jsx';

const SPEEDS = [0.5, 1, 2, 4];
const REST_MS = { hand: 3200, trick: 250, play: 450, keep: 800, draw: 350, trump: 500, picked: 1500 };
const POWER_REST_MS = 700;

const restAfter = (events) => REST_MS[events.at(-1).t] ?? REST_MS[events[0].t] ?? POWER_REST_MS;

function Icon({ d, solid }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className={solid ? 'hk-icon-solid' : ''}><path d={d} /></svg>;
}

function Hands({ steps, at, onJump }) {
  const { t, num } = useLang();
  const listRef = useRef(null);
  const hands = useMemo(() => {
    const found = [];
    steps.forEach((step, i) => {
      if (step.hand === found.length) found.push({ from: i });
      found[step.hand].scores = step.view.scores;
    });
    return found;
  }, [steps]);
  const now = steps[Math.max(0, at)].hand;
  const from = hands[now].from;
  const until = (hands[now + 1]?.from ?? steps.length) - 1;
  const done = Math.max(0, Math.min(1, (at - from) / Math.max(1, until - from)));

  useEffect(() => {
    const list = listRef.current;
    const button = list.children[now];
    list.scrollTo({ left: button.offsetLeft - (list.clientWidth - button.offsetWidth) / 2, behavior: 'smooth' });
  }, [now]);

  return (
    <div className="hk-replay-hands" ref={listRef} role="group" aria-label={t('Hands')}>
      {hands.map((hand, i) => (
        <button
          key={hand.from}
          type="button"
          aria-current={i === now ? 'step' : undefined}
          aria-label={t('Hand {n}', { n: i + 1 })}
          style={{ '--done': i < now ? 1 : i === now ? done : 0 }}
          onClick={() => onJump(hand.from)}
        >
          {num(i + 1)}
        </button>
      ))}
    </div>
  );
}

export default function Replay({ replay, onLeave }) {
  const { t, num } = useLang();
  const { start, steps } = useMemo(() => readReplay(replay, replay.you ?? 0), [replay]);
  const stage = useStage({ view: start, seats: replay.seats, open: true });
  const [at, setAt] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [quiet, setQuiet] = useState(isMuted);
  const [copied, setCopied] = useState(false);
  const now = useRef({ at: -1, moving: false, once: false, run: 0, playing: false, speed: 1 });
  const { nameOf } = useNames(replay.seats);
  const last = steps.length - 1;
  const { ready, show, jump, sceneRef } = stage;

  const pace = useCallback((on) => {
    const { moving, speed: usual } = now.current;
    if (!on && !moving) now.current.run += 1;
    now.current.playing = on;
    setPlaying(on);
    sceneRef.current.setSpeed(on || !moving ? usual : 0);
  }, [sceneRef]);

  const goTo = useCallback((i) => {
    now.current.run += 1;
    now.current.at = i;
    now.current.moving = false;
    setAt(i);
    sceneRef.current.setSpeed(now.current.speed);
    jump(i < 0 ? start : steps[i].view);
  }, [jump, sceneRef, start, steps]);

  const run = useCallback(async (once = false) => {
    const id = ++now.current.run;
    now.current.once = once;
    const stale = () => now.current.run !== id;
    while (now.current.at < last) {
      const next = steps[now.current.at + 1];
      now.current.moving = true;
      setAt(now.current.at + 1);
      await show(next);
      if (stale()) return;
      now.current.at += 1;
      now.current.moving = false;
      if (now.current.once) break;
      await sceneRef.current.wait(restAfter(next.events));
      if (stale()) return;
    }
    pace(false);
  }, [last, pace, sceneRef, show, steps]);

  const play = useCallback(() => {
    if (now.current.at >= last) goTo(-1);
    const resting = !now.current.moving;
    now.current.once = false;
    pace(true);
    if (resting) run();
  }, [goTo, last, pace, run]);

  const toggle = useCallback(() => {
    unlockSound();
    if (now.current.playing) pace(false);
    else play();
  }, [pace, play]);

  const forward = useCallback(() => {
    if (now.current.moving) {
      pace(false);
      goTo(now.current.at + 1);
    } else if (now.current.at < last) {
      pace(true);
      run(true);
    }
  }, [goTo, last, pace, run]);

  const back = useCallback(() => {
    pace(false);
    goTo(Math.max(-1, now.current.at - (now.current.moving ? 0 : 1)));
  }, [goTo, pace]);

  const jumpHand = useCallback((first) => {
    if (now.current.playing) {
      goTo(first - 1);
      run();
    } else goTo(first);
  }, [goTo, run]);

  const changeSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    now.current.speed = next;
    if (now.current.playing) sceneRef.current.setSpeed(next);
  };

  const toggleSound = () => {
    setMuted(!quiet);
    setQuiet(!quiet);
    unlockSound();
    playSound('pop');
  };

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: t('Hokm replay'), url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  useEffect(() => {
    if (ready) play();
  }, [ready]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !ready) return;
      const keys = { ArrowRight: forward, ArrowLeft: back, ' ': toggle };
      if (!keys[e.key] || (e.key === ' ' && e.target.closest?.('button, a'))) return;
      e.preventDefault();
      keys[e.key]();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ready, forward, back, toggle]);

  const ended = at >= last && !playing;
  const backButton = (
    <button type="button" className="hk-icon" onClick={onLeave} aria-label={t('Leave the replay')}><Icon d="M15 5 8 12l7 7" /></button>
  );
  const tools = (
    <button type="button" className="hk-icon" onClick={toggleSound} aria-pressed={quiet} aria-label={quiet ? t('Turn sound on') : t('Turn sound off')}>
      <Icon d={quiet ? 'M4 9v6h4l5 4V5L8 9Zm13 0 5 6m0-6-5 6' : 'M4 9v6h4l5 4V5L8 9Zm13 0a4 4 0 0 1 0 6m2.5-9a8 8 0 0 1 0 12'} />
    </button>
  );

  return (
    <Stage stage={stage} back={backButton} tools={tools}>
      <div className="hk-replay" role="group" aria-label={t('Replay of {names}', { names: replay.seats.map((_, p) => nameOf(p)).join(t(', ')) })}>
        <Hands steps={steps} at={at} onJump={jumpHand} />
        <div className="hk-replay-keys">
          <button type="button" className="hk-replay-speed" onClick={changeSpeed} aria-label={t('Speed {n}x', { n: speed })}>{num(`${speed}x`)}</button>
          <button type="button" className="hk-icon" disabled={!ready || at < 0} onClick={back} aria-label={t('Step back')}><Icon d="M17 6 9 12l8 6ZM6 6v12" solid /></button>
          <button type="button" className="hk-icon hk-replay-play" disabled={!ready} onClick={toggle} aria-label={playing ? t('Pause') : ended ? t('Watch again') : t('Play the replay')}>
            <Icon d={playing ? 'M8.5 5.5v13m7-13v13' : ended ? 'M4.5 5v5h5M5 10a8 8 0 1 1-.6 5' : 'M8 5.5 18.5 12 8 18.5Z'} solid={!playing && !ended} />
          </button>
          <button type="button" className="hk-icon" disabled={!ready || ended} onClick={forward} aria-label={t('Step forward')}><Icon d="m7 6 8 6-8 6ZM18 6v12" solid /></button>
          <button type="button" className="hk-replay-speed" onClick={share} aria-label={t('Copy the link')}>{copied ? t('Copied') : t('Share')}</button>
        </div>
      </div>
    </Stage>
  );
}
