import { useCallback, useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { HokmScene } from './scene.js';
import { TURN_MS } from './timing.js';
import { SUITS, SUIT_NAMES } from './cardArt.js';
import { playSound, unlockSound, isMuted, setMuted } from './sound.js';
import SuitIcon from './SuitIcon.jsx';

const TRICKS_TO_WIN = 7;
const cardName = (card, t) => t('{rank} of {suit}', { rank: card.rank, suit: t(SUIT_NAMES[card.suit]) });

function useSecondsLeft(deadline) {
  const [left, setLeft] = useState(null);
  useEffect(() => {
    if (!deadline) {
      setLeft(null);
      return undefined;
    }
    const update = () => setLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    update();
    const timer = setInterval(update, 200);
    return () => clearInterval(timer);
  }, [deadline]);
  return left;
}

function Timer({ deadline, mine }) {
  const left = useSecondsLeft(deadline);
  const urgent = left !== null && left <= 3;
  useEffect(() => {
    if (mine && urgent && left > 0) playSound('tick');
  }, [mine, urgent, left]);
  if (left === null) return null;
  const delay = deadline - Date.now() - TURN_MS;
  return (
    <span className={`hk-timer ${urgent ? 'hk-urgent' : ''}`}>
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="17" />
        <circle key={deadline} className="hk-timer-run" cx="20" cy="20" r="17" pathLength="1" style={{ animationDuration: `${TURN_MS}ms`, animationDelay: `${delay}ms` }} />
      </svg>
      <span>{Math.min(left, TURN_MS / 1000)}</span>
    </span>
  );
}

function Plate({ seat, view, p, active, deadline, mine }) {
  const { t } = useLang();
  return (
    <div className={`hk-plate ${mine ? 'hk-plate-me' : 'hk-plate-them'} ${active ? 'hk-active' : ''}`}>
      <span className="hk-name">
        {view.hakem === p && (
          <svg className="hk-crown" viewBox="0 0 24 18" role="img" aria-label={t('Hakem')}><path d="M2 16 1 4l6 5 5-8 5 8 6-5-1 12Z" /></svg>
        )}
        <span>{mine ? t('You') : seat.name}</span>
        {seat.away && <em>{t('away')}</em>}
      </span>
      <span className="hk-pips" role="img" aria-label={t('{n} tricks', { n: view.tricks[p] })}>
        {Array.from({ length: TRICKS_TO_WIN }, (_, i) => <i key={i} className={i < view.tricks[p] ? 'hk-won' : ''} />)}
      </span>
      {active && <Timer deadline={deadline} mine={mine} />}
    </div>
  );
}

function Result({ view, seats, deadline, onReady, onLeave }) {
  const { t } = useLang();
  const left = useSecondsLeft(deadline);
  const { result, scores, you } = view;
  const won = result.winner === you;
  const over = view.phase === 'matchOver';
  const them = seats[1 - you].name;
  let title = won ? t('You won the hand') : t('{name} won the hand', { name: them });
  if (over) title = won ? t('You won the match') : t('{name} won the match', { name: them });
  else if (result.kot) title = won ? t('Kot! You swept them') : t('Kot! {name} swept you', { name: them });
  return (
    <div className={`hk-result ${won ? 'hk-result-won' : ''}`} role="dialog" aria-label={title}>
      <h2>{title}</h2>
      <p className="hk-score-line"><b>{scores[you]}</b><span>{t('first to {n}', { n: view.target })}</span><b>{scores[1 - you]}</b></p>
      <p className="hk-note">
        {t('Tricks {a} to {b}', { a: result.tricks[you], b: result.tricks[1 - you] })} · {t('+{n} points', { n: result.points })}
      </p>
      <button type="button" className="hk-btn hk-btn-main" disabled={seats[you].ready} onClick={onReady}>
        {seats[you].ready ? t('Waiting for {name}', { name: them }) : over ? t('Play again') : t('Next hand')}
        {left !== null && !over && ` (${left})`}
      </button>
      {over && <button type="button" className="hk-btn hk-btn-quiet" onClick={onLeave}>{t('Leave table')}</button>}
    </div>
  );
}

export default function HokmTable({ socket, first, online, onLeave }) {
  const { t } = useLang();
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const queue = useRef([first]);
  const latest = useRef({});
  const [view, setView] = useState({ ...first.view, phase: 'intro', turn: null, hakem: null, trump: null, tricks: [0, 0], result: null });
  const [seats, setSeats] = useState(first.seats);
  const [deadline, setDeadline] = useState(null);
  const [busy, setBusy] = useState(true);
  const [sent, setSent] = useState(false);
  const [picked, setPicked] = useState([]);
  const [effect, setEffect] = useState(null);
  const [toast, setToast] = useState(null);
  const [broken, setBroken] = useState(false);
  const [quiet, setQuiet] = useState(isMuted);
  const [leaving, setLeaving] = useState(false);

  const { you } = view;
  const myTurn = !busy && !sent && view.turn === you;

  const send = useCallback((action) => {
    setSent(true);
    socket.emit('act', action);
  }, [socket]);

  latest.current = { view, myTurn, picked, send, t };

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    let alive = true;
    let running = false;
    let effectTimer;

    const togglePick = (id) => setPicked((now) => {
      if (now.includes(id)) return now.filter((x) => x !== id);
      return now.length < 3 ? [...now, id] : now;
    });

    const scene = new HokmScene(canvasRef.current, {
      onTap: (card) => {
        const now = latest.current;
        if (!now.myTurn || !card) return;
        if (now.view.phase === 'keep') {
          playSound('flick');
          togglePick(card.id);
        } else if (now.view.phase === 'play') {
          if (!now.view.legal.includes(card.id)) {
            setToast(now.t('You have to follow suit'));
            return;
          }
          scene.setSelected([card.id]);
          now.send({ type: 'play', id: card.id });
        }
      },
      onSwipe: (down) => {
        const now = latest.current;
        if (now.myTurn && now.view.phase === 'draw') now.send({ type: 'draw', take: down });
      },
      onEffect: (e) => {
        clearTimeout(effectTimer);
        setEffect({ ...e, key: Date.now() });
        effectTimer = setTimeout(() => setEffect(null), 1700);
        if (e.t === 'hakem') setView((v) => ({ ...v, hakem: e.p }));
        if (e.t === 'trump') setView((v) => ({ ...v, trump: e.suit }));
      },
    });
    sceneRef.current = scene;

    const run = async () => {
      if (running) return;
      running = true;
      while (alive && queue.current.length > 0) {
        const backlog = queue.current.length > 3;
        const update = backlog ? queue.current.at(-1) : queue.current.shift();
        if (backlog) queue.current = [];
        setBusy(true);
        setPicked([]);
        setSeats(update.seats);
        const { events, view: next } = update;
        if (events[0]?.auto) {
          setToast(events[0].p === next.you
            ? latest.current.t('Time ran out, so the game picked for you')
            : latest.current.t('{name} ran out of time', { name: update.seats[events[0].p].name }));
        }
        if (events.some((e) => e.t === 'shuffle')) setView((v) => ({ ...v, phase: 'intro', turn: null, trump: null, tricks: [0, 0], result: null }));
        else setView((v) => ({ ...v, turn: next.turn, phase: v.phase === next.phase ? v.phase : 'moving' }));
        setDeadline(update.deadline);
        await scene.play(backlog ? [] : events, next);
        if (!alive) return;
        setView(next);
        setSent(false);
        setBusy(false);
        const mine = next.turn === next.you;
        scene.setLegal(mine && next.phase === 'play' ? next.legal : null);
        if (mine && queue.current.length === 0) playSound('turn');
      }
      running = false;
    };

    const stamped = (update) => ({ ...update, deadline: update.msLeft === null ? null : Date.now() + update.msLeft });
    queue.current = queue.current.map(stamped);
    const onUpdate = (update) => {
      queue.current.push(stamped(update));
      if (scene.ready) run();
    };
    const onRejected = ({ error, ...update }) => {
      setToast(latest.current.t(error));
      onUpdate(update);
    };
    const onSeats = (data) => setSeats(data.seats);
    const onNotice = ({ text }) => setToast(latest.current.t(text));
    socket.on('update', onUpdate);
    socket.on('rejected', onRejected);
    socket.on('seats', onSeats);
    socket.on('notice', onNotice);

    scene.init()
      .then(() => {
        if (!alive) return;
        scene.ready = true;
        run();
      })
      .catch((err) => {
        console.error('Hokm table failed to start', err);
        if (alive) setBroken(true);
      });

    return () => {
      alive = false;
      clearTimeout(effectTimer);
      socket.off('update', onUpdate);
      socket.off('rejected', onRejected);
      socket.off('seats', onSeats);
      socket.off('notice', onNotice);
      scene.dispose();
    };
  }, [socket]);

  useEffect(() => {
    if (sceneRef.current?.ready) sceneRef.current.setSelected(picked);
  }, [picked]);

  const toggleSound = () => {
    setMuted(!quiet);
    setQuiet(!quiet);
    unlockSound();
  };

  let prompt = null;
  if (!busy && view.turn !== null && !myTurn && !sent) {
    const waits = {
      keep: '{name} is choosing 3 cards', trump: '{name} is choosing hokm', draw: '{name} is at the deck', play: "{name}'s turn",
    };
    prompt = t(waits[view.phase], { name: seats[1 - you].name });
  }

  return (
    <div className="hk-table" onPointerDown={unlockSound}>
      <canvas ref={canvasRef} className="hk-canvas" aria-hidden="true" />

      <div className="hk-top">
        <button type="button" className="hk-icon" onClick={() => setLeaving(true)} aria-label={t('Leave table')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7" /></svg>
        </button>
        <p className="hk-scores" aria-label={t('Score {a} to {b}, first to {n}', { a: view.scores[you], b: view.scores[1 - you], n: view.target })}>
          <span>{t('You')}</span><b>{view.scores[you]}</b><i>/{view.target}</i><b>{view.scores[1 - you]}</b><span>{seats[1 - you].name}</span>
        </p>
        <button type="button" className="hk-icon" onClick={toggleSound} aria-pressed={quiet} aria-label={quiet ? t('Turn sound on') : t('Turn sound off')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9Z" />{quiet ? <path d="m17 9 5 6m0-6-5 6" /> : <path d="M17 9a4 4 0 0 1 0 6m2.5-9a8 8 0 0 1 0 12" />}</svg>
        </button>
      </div>

      <Plate seat={seats[1 - you]} view={view} p={1 - you} active={view.turn === 1 - you} deadline={deadline} />
      <Plate seat={seats[you]} view={view} p={you} active={view.turn === you} deadline={deadline} mine />

      {view.trump && (
        <div className="hk-trump" key={view.trump}>
          <SuitIcon suit={view.trump} />
          <span>{t('hokm')}</span>
        </div>
      )}
      {view.phase === 'draw' && <p className="hk-stock">{t('{n} cards left', { n: view.stock + 1 })}</p>}

      <div className="hk-actions">
        {prompt && <p className="hk-prompt" role="status">{prompt}</p>}
        {myTurn && view.phase === 'keep' && (
          <>
            <p className="hk-prompt" role="status">{t('Tap 3 cards to keep')}</p>
            <button type="button" className="hk-btn hk-btn-main" disabled={picked.length !== 3} onClick={() => send({ type: 'keep', ids: picked })}>
              {picked.length === 3 ? t('Keep these 3') : t('{n} of 3 picked', { n: picked.length })}
            </button>
          </>
        )}
        {myTurn && view.phase === 'trump' && (
          <>
            <p className="hk-prompt" role="status">{t('You are hakem. Choose hokm')}</p>
            <div className="hk-suits">
              {SUITS.map((suit) => (
                <button key={suit} type="button" onClick={() => send({ type: 'trump', suit })} aria-label={t(SUIT_NAMES[suit])}><SuitIcon suit={suit} /></button>
              ))}
            </div>
          </>
        )}
        {myTurn && view.phase === 'draw' && view.drawn && (
          <div className="hk-choice" role="group" aria-label={cardName(view.drawn, t)}>
            <button type="button" className="hk-btn" onClick={() => send({ type: 'draw', take: false })}>{t('Throw')}</button>
            <button type="button" className="hk-btn hk-btn-main" onClick={() => send({ type: 'draw', take: true })}>{t('Take')}</button>
          </div>
        )}
        {myTurn && view.phase === 'play' && (
          <p className="hk-prompt" role="status">{view.trick.length > 0 ? t('Your turn. Beat it if you can') : t('Your turn. Lead a card')}</p>
        )}
      </div>

      {myTurn && (view.phase === 'keep' || view.phase === 'play') && (
        <div className="hk-hidden" role="group" aria-label={t('Your cards')}>
          {view.hand.map((card) => (
            <button
              key={card.id}
              type="button"
              disabled={view.phase === 'play' && !view.legal.includes(card.id)}
              aria-pressed={view.phase === 'keep' ? picked.includes(card.id) : undefined}
              onClick={() => sceneRef.current?.handlers.onTap(card)}
            >
              {cardName(card, t)}
            </button>
          ))}
        </div>
      )}

      {effect && effect.t !== 'hand' && (
        <div className="hk-effect" key={effect.key} role="status">
          {effect.t === 'trump' && <SuitIcon suit={effect.suit} />}
          <strong>
            {effect.t === 'hakem'
              ? (effect.p === you ? t('You are hakem') : t('{name} is hakem', { name: seats[effect.p].name }))
              : t('{suit} is hokm', { suit: t(SUIT_NAMES[effect.suit]) })}
          </strong>
        </div>
      )}
      {toast && <p className="hk-toast" role="status">{toast}</p>}
      {!online && <p className="hk-toast hk-toast-warn" role="status">{t('Connection lost. Reconnecting...')}</p>}
      {!busy && view.result && (
        <Result view={view} seats={seats} deadline={deadline} onReady={() => socket.emit('ready')} onLeave={onLeave} />
      )}
      {leaving && (
        <div className="hk-result" role="dialog" aria-label={t('Leave table')}>
          <h2>{t('Leave this game?')}</h2>
          <p className="hk-note">{t('A bot will play your cards.')}</p>
          <button type="button" className="hk-btn hk-btn-main" onClick={() => setLeaving(false)}>{t('Keep playing')}</button>
          <button type="button" className="hk-btn hk-btn-quiet" onClick={onLeave}>{t('Leave table')}</button>
        </div>
      )}
      {broken && (
        <div className="hk-result" role="alert">
          <h2>{t('This browser cannot draw the table')}</h2>
          <p className="hk-note">{t('Hokm needs WebGL 2. Try another browser or turn on hardware acceleration.')}</p>
          <button type="button" className="hk-btn hk-btn-main" onClick={onLeave}>{t('Leave table')}</button>
        </div>
      )}
    </div>
  );
}
