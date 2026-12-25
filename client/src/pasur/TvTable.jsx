import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { playSound } from '../hokm/sound.js';
import { EmotePop } from '../hokm/EmoteSheet.jsx';
import { zoomFor } from '../hokm/stage.js';
import { useWatching } from '../table/useWatching.js';
import WatchTools from '../table/WatchTools.jsx';
import { PasurScene } from './scene.js';
import { spotOf, stageFor } from './stage.js';
import Moment, { MOMENT_STAYS } from './Moment.jsx';
import { Count, Plate, resultTitle } from './panels.jsx';
import './sounds.js';

const beforeDeal = (view) => ({ ...view, phase: 'intro', turn: null, surs: null, result: null });
const isShuffle = (events) => events.some((e) => e.t === 'shuffle');

export default function TvTable({ socket, first, latest, online, idle, onLeave }) {
  const { t } = useLang();
  const rootRef = useRef(null);
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const [view, setView] = useState(() => (isShuffle(first.events) ? beforeDeal(first.view) : first.view));
  const [seats, setSeats] = useState(first.seats);
  const [moment, setMoment] = useState(null);
  const [settled, setSettled] = useState(!isShuffle(first.events));
  const [ready, setReady] = useState(false);
  const [broken, setBroken] = useState(false);
  const [size, setSize] = useState(null);

  const { players } = view;
  const zoom = size ? zoomFor(size.w, size.h, true) : 1;
  const stage = useMemo(() => size && stageFor(size.w / zoom, size.h / zoom, players, true), [size, zoom, players]);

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
    const scene = new PasurScene(canvasRef.current, {
      onMoment: (next) => {
        clearTimeout(timer);
        setMoment({ ...next, key: Math.random() });
        timer = setTimeout(() => setMoment(null), MOMENT_STAYS[next.t]);
      },
    }, first.deck, { watching: true });
    sceneRef.current = scene;
    scene.init()
      .then(() => {
        if (!alive) return;
        if (!isShuffle(first.events)) scene.sync(first.view);
        setReady(true);
      })
      .catch((err) => {
        console.error('The table failed to start', err);
        if (alive) setBroken(true);
      });
    return () => {
      alive = false;
      clearTimeout(timer);
      scene.dispose();
    };
  }, []);

  const show = useCallback(async ({ events, view: next, seats: nowSeats }) => {
    const scene = sceneRef.current;
    setSeats(nowSeats);
    if (isShuffle(events)) {
      setMoment(null);
      setView(beforeDeal(next));
    } else setView((v) => ({ ...next, phase: 'moving', scores: v.scores, surs: v.surs, result: null }));
    if (events.length > 0) setSettled(false);
    await scene.play(events, next);
    if (scene.disposed) return;
    setView(next);
    setSettled(true);
    if (next.phase === 'matchOver' && events.length > 0) {
      playSound('win');
      scene.party();
    }
  }, []);

  const onLook = (name, id) => name === 'deck' && sceneRef.current.setDeck(id);
  const { clock, paused, pops } = useWatching({ socket, first, latest, ready, show, setSeats, onLook });
  const lastRound = view.round === view.rounds;

  return (
    <div className={`hk-table ps-table hk-tv ${idle ? 'hk-tv-idle' : ''} ${stage?.wide ? 'ps-wide' : ''}`} ref={rootRef}>
      <canvas ref={canvasRef} className="hk-canvas" aria-hidden="true" />
      <div className="hk-watch-over" style={{ zoom }}>
        <div className="hk-watch-top">
          <p className="hk-scores ps-round">
            <span className={lastRound ? 'ps-last' : ''}>{lastRound ? t('Last round') : t('Round {n} of {m}', { n: view.round || 1, m: view.rounds })}</span>
            <span>{t('First to {n}', { n: view.target })}</span>
          </p>
          <WatchTools onLeave={onLeave} />
        </div>
        {stage && seats.map((seat, p) => (
          <Plate key={p} seat={seat} view={view} p={p} spot={stage.plates[spotOf(p, 0, players)]} watching deadline={clock?.deadline} budget={clock?.budget} />
        ))}
        {stage && moment && <Moment key={moment.key} moment={moment} seats={seats} you={null} stage={stage} />}
        {settled && view.result && (
          <div className="hk-watch-result ps-tv-result" role="status">
            <h2>{resultTitle(t, { view, seats, you: null })}</h2>
            <Count view={view} seats={seats} you={null} />
          </div>
        )}
        {stage && pops.map(({ key, p, id }) => {
          const { x, y } = stage.hands[spotOf(p, 0, players)];
          return <div key={key} className="hk-watch-pop" style={{ left: Math.min(size.w / zoom - 58, Math.max(58, x)), top: Math.max(y, 70) }}><EmotePop id={id} place="screen" name={seats[p].name} /></div>;
        })}
        <div className="ps-tv-notes">
          {paused && <p className="hk-tv-note" role="status">{t(paused.vote ? '{name} wants to reset this hand' : '{name} paused the game', { name: seats[paused.by]?.name })}</p>}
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
