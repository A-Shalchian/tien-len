import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { playSound } from '../hokm/sound.js';
import { EmotePop } from '../hokm/EmoteSheet.jsx';
import { zoomFor } from '../hokm/stage.js';
import { useWatching } from '../table/useWatching.js';
import WatchTools from '../table/WatchTools.jsx';
import { WatchScene } from './WatchScene.js';
import { spotsOf, stageFor } from './stage.js';
import { flyChips } from './chips.js';
import Moment, { MOMENT_STAYS } from './Moment.jsx';
import { Plate, Ranks, winnerOf } from './panels.jsx';
import './sounds.js';

const PARTY = ['#ffd75e', '#e2ad52', '#c4281f', '#fff3cf', '#2f9e77'];

const beforeDeal = (view) => ({ ...view, phase: 'intro', turn: null, finished: [], passed: [], table: null, result: null });
const isDeal = (events) => events.some((e) => e.t === 'deal');
const seatMap = (seats) => Object.fromEntries(seats.map((s) => [s.id, s]));

export default function TvTable({ socket, first, latest, online, idle, onLeave }) {
  const { t, num } = useLang();
  const rootRef = useRef(null);
  const canvasRef = useRef(null);
  const coinsRef = useRef(null);
  const sceneRef = useRef(null);
  const spotAt = useRef(() => null);
  const balances = useRef(first.view.balances);
  const [view, setView] = useState(() => (isDeal(first.events) ? beforeDeal(first.view) : first.view));
  const [seats, setSeats] = useState(() => seatMap(first.seats));
  const [cloth, setCloth] = useState(first.cloth);
  const [moment, setMoment] = useState(null);
  const [gains, setGains] = useState(null);
  const [settled, setSettled] = useState(!isDeal(first.events));
  const [ready, setReady] = useState(false);
  const [broken, setBroken] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });

  const { players } = view;
  const zoom = zoomFor(size.w || 1, size.h || 1, true);
  const stage = useMemo(() => stageFor(size.w / zoom, size.h / zoom, players.length), [size, zoom, players.length]);
  const spots = spotsOf(players.length);
  const plateOf = (id) => stage.plates[spots[(players.indexOf(id) + 1) % players.length]];
  spotAt.current = (id) => {
    const plate = plateOf(id);
    return plate && [plate.at === 'start' ? plate.x + 30 : plate.x, plate.y];
  };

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
    const scene = new WatchScene(canvasRef.current, {
      onMoment: (next) => {
        clearTimeout(timer);
        setMoment({ ...next, key: Math.random() });
        timer = setTimeout(() => setMoment(null), MOMENT_STAYS[next.t] ?? 1650);
        if (next.t === 'place') setView((v) => (v.finished.includes(next.p) ? v : { ...v, finished: [...v.finished, next.p] }));
      },
      onChips: async (chips) => {
        const flying = flyChips(coinsRef.current, (id) => spotAt.current(id), chips, scene.calm);
        setTimeout(() => {
          if (!alive) return;
          setGains(chips);
          setView((v) => ({ ...v, balances: balances.current }));
        }, 480);
        await flying;
      },
    }, { deck: first.deck, cloth: first.cloth, sort: 'rank' });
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
      scene.dispose();
    };
  }, []);

  const show = useCallback(async ({ events, view: next, seats: nowSeats }) => {
    const scene = sceneRef.current;
    const deal = isDeal(events);
    balances.current = next.balances;
    setSeats((old) => ({ ...old, ...seatMap(nowSeats) }));
    if (deal) {
      setGains(null);
      setMoment(null);
      setView(beforeDeal(next));
    } else if (next.phase === 'over' && events.length > 0) {
      setView((v) => ({ ...v, phase: 'ending', turn: null, passed: [], counts: next.counts }));
    } else setView((v) => ({ ...next, turn: null, finished: v.phase === 'play' && events.length > 0 ? v.finished : next.finished, passed: events.some((e) => e.t === 'clear') ? [] : next.passed }));
    if (events.length > 0) setSettled(false);
    await scene.play(events, next);
    if (scene.disposed) return;
    setView(next);
    setSettled(true);
    if (next.phase === 'over' && events.length > 0) {
      playSound('win');
      for (const side of [-1, 0, 1]) scene.burst(scene.tableAt(scene.w * (0.5 + side * 0.3), scene.h * 0.35).setZ(1), PARTY, 60, 4);
    }
  }, []);

  const onLook = (name, id) => {
    if (name === 'cloth') setCloth(id);
    sceneRef.current[name === 'deck' ? 'setDeck' : 'setCloth'](id);
  };
  const mergeSeats = (list) => setSeats((old) => ({ ...old, ...seatMap(list) }));
  const { clock, paused, pops } = useWatching({ socket, first, latest, ready, show, setSeats: mergeSeats, onLook });
  const nameOf = (id) => seats[id]?.name ?? t('Player');
  const shown = { ...view, turnMs: clock?.budget };

  return (
    <div className={`hk-table tl-table tl-cloth-${cloth} hk-tv tl-tv ${idle ? 'hk-tv-idle' : ''} ${stage.wide ? 'tl-tv-wide' : ''}`} ref={rootRef}>
      <canvas ref={canvasRef} className="hk-canvas" aria-hidden="true" />
      <div className="hk-watch-over" style={{ zoom }}>
        <div className="hk-watch-top">
          <p className="hk-scores tl-stake"><span>{view.ranked ? t('Quick Match') : first.code}</span><b>{num(view.stake)}</b><span>{t('per point')}</span></p>
          <WatchTools onLeave={onLeave} />
        </div>
        {size.w > 0 && players.map((id) => {
          const { x, y, at, room } = plateOf(id);
          const style = { left: x, top: y, maxWidth: room, transform: `translate(${at === 'start' ? '0' : '-50%'}, -50%)` };
          return seats[id] && <Plate key={id} seat={seats[id]} view={shown} place="tv" style={style} deadline={clock?.deadline} gain={gains?.[id]} showCount={view.phase === 'play'} />;
        })}
        <div className="tl-coins" ref={coinsRef} aria-hidden="true" />
        {moment && <Moment key={moment.key} moment={moment} seats={seats} you={null} />}
        {settled && view.phase === 'over' && view.result && (
          <div className="hk-watch-result tl-result" role="status">
            <h2>{t('{name} wins', { name: nameOf(winnerOf(view.result)) })}</h2>
            <Ranks view={view} />
          </div>
        )}
        {pops.map(({ key, p, id }) => {
          const plate = players.includes(p) && plateOf(p);
          if (!plate) return null;
          return <div key={key} className="hk-watch-pop" style={{ left: plate.at === 'start' ? plate.x + 70 : plate.x, top: plate.y + (plate.y > stage.zone.bottom ? -90 : 90) }}><EmotePop id={id} place="screen" name={nameOf(p)} /></div>;
        })}
        <div className="tl-tv-notes">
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
