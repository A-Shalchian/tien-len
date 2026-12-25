import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { SUIT_NAMES } from './cardArt.js';
import { teamOf } from './seats.js';
import { seatsOf, stageFor, zoomFor } from './stage.js';
import { WatchScene } from './WatchScene.js';
import SuitIcon from './SuitIcon.jsx';
import AbilityIcon, { ABILITY_NAMES } from './AbilityIcon.jsx';
import { DoubleBadge } from './Powers.jsx';
import { Timer } from '../table/Timer.jsx';
import { TURN_MS } from './timing.js';
import { Crown, Pips, drawClass, seatingOf } from './parts.jsx';
import { savedDeck, savedLayout } from './prefs.js';
import './watch.css';

const EFFECT_MS = 1700;
const EMPTY_TABLE = { phase: 'intro', turn: null, trump: null, tricks: [0, 0], result: null, abilities: [], double: false };

export function useStage({ view: firstView, seats: firstSeats, deck, far = false, open = false }) {
  const tableRef = useRef(null);
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const bottom = useRef(0);
  const effectTimer = useRef(null);
  const [view, setView] = useState(firstView);
  const [seats, setSeats] = useState(firstSeats);
  const [seating, setSeating] = useState(null);
  const [draw, setDraw] = useState(null);
  const [effect, setEffect] = useState(null);
  const [ready, setReady] = useState(false);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    let alive = true;
    const scene = new WatchScene(canvasRef.current, {
      onEffect: (e) => {
        clearTimeout(effectTimer.current);
        const ms = EFFECT_MS / Math.max(1, scene.speed);
        setEffect({ ...e, key: Date.now(), ms });
        effectTimer.current = setTimeout(() => setEffect(null), ms);
        if (e.t === 'hakem') setView((v) => ({ ...v, hakem: e.p }));
        if (e.t === 'trump') setView((v) => ({ ...v, trump: e.suit }));
      },
      onDraw: (stage) => {
        setDraw(stage);
        if (stage === 'seated') setSeating(null);
      },
    }, deck ?? savedDeck(), { hokmAt: savedLayout().cards, far, open, bottom: () => bottom.current });
    sceneRef.current = scene;
    scene.init()
      .then(() => {
        if (!alive) return;
        scene.sync(firstView, true);
        setReady(true);
      })
      .catch((err) => {
        console.error('Hokm table failed to start', err);
        if (alive) setBroken(true);
      });
    return () => {
      alive = false;
      clearTimeout(effectTimer.current);
      scene.dispose();
    };
  }, []);

  const show = useCallback(async ({ events, view: next, seats: nowSeats }) => {
    if (nowSeats) setSeats(nowSeats);
    const from = seatingOf(events);
    setSeating(from);
    setDraw(null);
    if (events.some((e) => e.t === 'shuffle')) setView((v) => ({ ...v, ...EMPTY_TABLE, you: next.you, scores: next.scores, hakem: from ? null : v.hakem }));
    else setView((v) => ({ ...v, turn: next.turn }));
    await sceneRef.current.play(events, next);
    setSeating(null);
    setDraw(null);
    setView(next);
  }, []);

  const jump = useCallback((next, nowSeats) => {
    if (nowSeats) setSeats(nowSeats);
    clearTimeout(effectTimer.current);
    setEffect(null);
    setSeating(null);
    setDraw(null);
    setView(next);
    sceneRef.current.cut();
    sceneRef.current.sync(next, true);
  }, []);

  return { tableRef, canvasRef, sceneRef, bottom, view, seats, seating, draw, effect, ready, broken, show, jump, setSeats, far };
}

function useSize(ref) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const measure = () => setSize({ w: ref.current.clientWidth, h: ref.current.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

export function useNames(seats) {
  const { t } = useLang();
  const nameOf = (p) => seats[p].name || t('Deleted player');
  const sideOf = (team) => (seats.length === 4 ? t('{a} and {b}', { a: nameOf(team), b: nameOf(team + 2) }) : nameOf(team));
  return { nameOf, sideOf };
}

function Score({ view, seats, room }) {
  const { t, num } = useLang();
  const { nameOf, sideOf } = useNames(seats);
  const us = teamOf(view.you);
  const short = (team) => (seats.length === 4 ? `${nameOf(team)} + ${nameOf(team + 2)}` : nameOf(team));
  return (
    <p className="hk-scores hk-watch-scores" style={{ maxWidth: room }} aria-label={t('{a} {n}, {b} {m}, first to {target}', { a: sideOf(us), n: view.scores[us], b: sideOf(1 - us), m: view.scores[1 - us], target: view.target })}>
      {[us, 1 - us].map((team) => (
        <span key={team} className="hk-watch-side">
          <span><em>{short(team)}</em><b>{num(view.scores[team])}</b><i>/{num(view.target)}</i></span>
          <Pips won={view.tricks[team]} />
        </span>
      ))}
    </p>
  );
}

function Plate({ view, seats, p, look, spot, clock }) {
  const { t } = useLang();
  const { nameOf } = useNames(seats);
  const powers = view.abilities?.[p] ?? [];
  const shift = spot.at === 'start' ? '0' : '-50%';
  return (
    <div
      className={`hk-plate hk-watch-plate ${view.turn === p ? 'hk-active' : ''} ${look}`}
      style={{ left: spot.x, top: spot.y, maxWidth: spot.room, transform: `translate(${shift}, -50%)` }}
    >
      <span className="hk-name">
        {view.hakem === p && <Crown />}
        <span>{nameOf(p)}</span>
        {seats[p].away && <em>{t('away')}</em>}
      </span>
      {powers.map(({ id, used }) => (
        <span key={id} className={`hk-watch-power ${used ? 'hk-watch-used' : ''}`} role="img" aria-label={used ? t('{ability}, used', { ability: t(ABILITY_NAMES[id]) }) : t(ABILITY_NAMES[id])} title={t(ABILITY_NAMES[id])}>
          <AbilityIcon id={id} />
        </span>
      ))}
      {clock && view.turn === p && <Timer deadline={clock.deadline} total={clock.budget || TURN_MS} />}
    </div>
  );
}

function effectText(e, { t, nameOf, sideOf }) {
  if (e.t === 'hand') return t('Kot! +{n} for {name}', { n: e.points, name: sideOf(e.winner) });
  if (e.t === 'weak') return e.weak.length > 1 ? t('More than one hand has no card above 10. New cards!') : t('{name} has no card above 10. New cards!', { name: nameOf(e.weak[0]) });
  if (e.t === 'trump') return t('{suit} is hokm', { suit: t(SUIT_NAMES[e.suit]) });
  if (e.t === 'hakem') return t('{name} is hakem', { name: nameOf(e.p) });
  return t('{name}: {ability}', { name: nameOf(e.p), ability: t(ABILITY_NAMES[e.id]) });
}

function Effect({ effect, you, seats }) {
  const { t } = useLang();
  const names = useNames(seats);
  if (!effect || (effect.t === 'hand' && !effect.kot)) return null;
  const power = effect.t === 'power';
  return (
    <>
      {power && <div key={`fx${effect.key}`} className={`hk-fx hk-fx-${effect.id} ${effect.p === you ? 'hk-fx-mine' : ''}`} aria-hidden="true" />}
      <div className={`hk-effect ${effect.kot ? 'hk-kot' : ''} ${effect.t === 'weak' ? 'hk-weak' : ''} ${power ? `hk-cast ${effect.p === you ? '' : 'hk-cast-theirs'}` : ''}`} key={effect.key} style={{ animationDuration: `${effect.ms}ms` }} role="status">
        {effect.t === 'trump' && <SuitIcon suit={effect.suit} />}
        <strong>
          {power && <AbilityIcon id={effect.id} />}
          {effectText(effect, { t, ...names })}
        </strong>
      </div>
    </>
  );
}

function Teams({ seats, you }) {
  const { nameOf } = useNames(seats);
  return (
    <div className="hk-teams" role="status">
      {[teamOf(you), 1 - teamOf(you)].map((team) => <p key={team}><span>{nameOf(team)}</span><i>+</i><span>{nameOf(team + 2)}</span></p>)}
    </div>
  );
}

function Result({ view, seats }) {
  const { t, num } = useLang();
  const { sideOf } = useNames(seats);
  const { result, scores } = view;
  const name = sideOf(result.winner);
  const over = view.phase === 'matchOver';
  return (
    <div className="hk-watch-result" role="status">
      <h2>{over ? t('{name} won the match', { name }) : t('{name} won the hand', { name })}</h2>
      <p className="hk-score-line"><b>{num(scores[result.winner])}</b><span>{t('first to {n}', { n: view.target })}</span><b>{num(scores[1 - result.winner])}</b></p>
      <p className="hk-note">
        {t('Tricks {a} to {b}', { a: result.tricks[result.winner], b: result.tricks[1 - result.winner] })} · {t('+{n} points', { n: result.points })}
      </p>
    </div>
  );
}

function Status({ view, nameOf }) {
  const { t } = useLang();
  const lines = {
    pick: () => t('Players are picking modifiers'),
    trump: () => view.hakem !== null && t('{name} is choosing hokm', { name: nameOf(view.hakem) }),
    keep: () => view.turn !== null && t('{name} is choosing 3 cards', { name: nameOf(view.turn) }),
    draw: () => t('{n} left', { n: view.stock + 1 }),
  };
  const line = lines[view.phase]?.();
  return line ? <p className="hk-tv-status">{line}</p> : null;
}

export function Stage({ stage, back, tools, pops, clock, look = '', children }) {
  const { t } = useLang();
  const { tableRef, canvasRef, bottom, view, seats, seating, draw, effect, broken, far } = stage;
  const footRef = useRef(null);
  const size = useSize(tableRef);
  const [foot, setFoot] = useState(0);
  const zoom = zoomFor(size.w || 1, size.h || 1, far);
  const { you } = view;
  const players = seats.length;
  const spots = useMemo(() => stageFor(size.w / zoom, size.h / zoom, players, foot), [size, zoom, players, foot]);
  const seatNow = (p) => seating?.[p] ?? p;
  const placeOf = (p) => seatsOf(players)[(seatNow(p) - seatNow(you) + players) % players];
  const { nameOf } = useNames(seats);

  useLayoutEffect(() => {
    if (!footRef.current) return undefined;
    const measure = () => {
      bottom.current = footRef.current.offsetHeight;
      setFoot(bottom.current);
      stage.sceneRef.current?.renderer && stage.sceneRef.current.snapAll();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(footRef.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={`hk-table hk-watch ${spots.wide ? 'hk-watch-wide' : ''} ${look}`} ref={tableRef}>
      <canvas ref={canvasRef} className="hk-canvas" aria-hidden="true" />
      <div className="hk-watch-over" style={{ zoom }}>
        <div className="hk-watch-top">
          {back}
          <Score view={view} seats={seats} room={spots.scoreRoom + (back ? 0 : 52)} />
          {tools}
        </div>
        {far && spots.wide && (
          <div className="hk-tv-corner" style={{ bottom: foot + 12 }}>
            {view.trump && <span className="hk-trump" key={view.trump} role="img" aria-label={t('{suit} is hokm', { suit: t(SUIT_NAMES[view.trump]) })}><SuitIcon suit={view.trump} /><span>{t('hokm')}</span></span>}
            {!draw && <Status view={view} nameOf={nameOf} />}
          </div>
        )}
        {view.trump && !(far && spots.wide) && <span className="hk-trump hk-watch-trump" key={view.trump} style={spots.wide ? { bottom: foot + 12 } : undefined} role="img" aria-label={t('{suit} is hokm', { suit: t(SUIT_NAMES[view.trump]) })}><SuitIcon suit={view.trump} /></span>}
        {size.w > 0 && seats.map((_, p) => <Plate key={p} view={view} seats={seats} p={p} look={drawClass(draw, view, p)} spot={spots.plates[placeOf(p)]} clock={clock} />)}
        {view.phase === 'draw' && !(far && spots.wide) && <p className="hk-watch-stock" style={{ top: spots.centre }}>{t('{n} left', { n: view.stock + 1 })}</p>}
        {!view.result && <DoubleBadge double={view.double} />}
        {draw === 'mate' && view.hakem !== null && <p className="hk-draw-note" role="status">{t("The next ace is {name}'s partner", { name: nameOf(view.hakem) })}</p>}
        {(draw === 'teams' || draw === 'seated') && <Teams seats={seats} you={you} />}
        <Effect effect={effect} you={you} seats={seats} />
        {view.result && <Result view={view} seats={seats} />}
        {pops?.((p) => spots.plates[placeOf(p)], nameOf)}
        {broken && (
          <div className="hk-result" role="alert">
            <h2>{t('This browser cannot draw the table')}</h2>
            <p className="hk-note">{t('Hokm needs WebGL 2. Try another browser or turn on hardware acceleration.')}</p>
          </div>
        )}
        <div className="hk-watch-foot" ref={footRef}>{children}</div>
      </div>
    </div>
  );
}
