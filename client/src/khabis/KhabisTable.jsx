import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { playSound, unlockSound, isMuted, setMuted, buzz } from '../hokm/sound.js';
import { SUIT_NAMES } from '../hokm/cardArt.js';
import { EmoteSheet, EmotePop } from '../hokm/EmoteSheet.jsx';
import { ChatPanel, ChatBubble } from '../hokm/ChatPanel.jsx';
import DeckPicker from '../hokm/DeckPicker.jsx';
import TvPanel, { TvIcon } from '../hokm/TvPanel.jsx';
import { saveDeck, savedDeck } from '../hokm/prefs.js';
import { useNews } from '../table/useNews.js';
import { Ask } from '../tienlen/panels.jsx';
import { TURN_BUZZ, useTurnTitle } from '../utils/turnAlert.js';
import { CALL_SAFE_MS } from './timing.js';
import { KhabisScene } from './scene.js';
import { stageFor, seatAt } from './stage.js';
import { applyEvent, endsHand, inPlay, litCards, isAside, matesOf, othersIn, sortHand, whyNot } from './views.js';
import { SUIT_KEYS } from './keys.js';
import { PLUS_TEXT, cardText, endText, isPlus, nameText } from './texts.js';
import Moment, { MOMENT_MS, momentOf } from './Moment.jsx';
import { CardList, CatchButton, Centre, Paused, Plate, ResetVote, Result, SuitPicker, TakBarg, TargetPicker } from './panels.jsx';
import './sounds.js';

const POP_MS = 3400;
const TOAST_MS = 2600;
const BACKLOG = 3;
const PARTY = ['#ffd75e', '#f2a03d', '#c26bdc', '#fff3cf', '#e0342b'];

const Icon = ({ children }) => <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;
const withEnd = (paused) => (paused?.msLeft != null ? { ...paused, endsAt: Date.now() + paused.msLeft } : paused ?? null);
const isDeal = (events) => events.some((e) => e.t === 'shuffle');
const clockOf = ({ msLeft, budget }, at) => (msLeft === null || msLeft === undefined ? null : { deadline: at + msLeft, budget });

export default function KhabisTable({ socket, first, chat, online, onLeave }) {
  const { t, num } = useLang();
  const rootRef = useRef(null);
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const latest = useRef({});
  const [view, setView] = useState(() => (isDeal(first.events) ? applyEvent(first.view, { t: 'shuffle' }) : first.view));
  const [newest, setNewest] = useState(first.view);
  const [catches, setCatches] = useState({});
  const [clock, setClock] = useState(null);
  const [seats, setSeats] = useState(first.seats);
  const [busy, setBusy] = useState(true);
  const [sent, setSent] = useState(false);
  const [choice, setChoice] = useState(null);
  const [focus, setFocus] = useState(null);
  const [deck, setDeck] = useState(savedDeck);
  const [moment, setMoment] = useState(null);
  const [looked, setLooked] = useState(null);
  const [tv, setTv] = useState(first.tv);
  const [toast, setToast] = useState(null);
  const [paused, setPaused] = useState(null);
  const [asking, setAsking] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [pops, setPops] = useState([]);
  const [quiet, setQuiet] = useState(isMuted);
  const [broken, setBroken] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [place, setPlace] = useState(null);
  const [, tick] = useState(0);

  const { you, players, options } = view;
  const stage = useMemo(() => stageFor(size.w || 1, size.h || 1, players), [size, players]);
  const friend = seats.some((s, p) => p !== you && !s.isBot);
  const { unread, bubble } = useNews(chat, first.code, you, sheet === 'chat');
  const idle = seats[you].idle && view.phase === 'play';
  const myTurn = !busy && !sent && !paused && !idle && view.phase === 'play' && view.turn === you;
  const over = !busy && Boolean(view.result);
  const waitsForMe = newest.phase === 'play' && newest.turn === you && !seats[you].idle;
  useTurnTitle(waitsForMe && !paused, t('Your turn'));
  const nameOf = useCallback((p) => (p === you ? t('You') : seats[p]?.name ?? ''), [seats, you, t]);

  const say = useCallback((text, ms = TOAST_MS) => setToast({ text, ms, key: Math.random() }), []);

  const send = useCallback((action) => {
    setSent(true);
    setChoice(null);
    setFocus(null);
    socket.emit('act', action);
  }, [socket]);

  const finish = useCallback((card, mate) => {
    const { view: now } = latest.current;
    const action = { type: 'play', id: card.id, ...(mate && { mate: mate.id }) };
    const suit = card.rank === 'J' && !endsHand(now, card, mate ? 2 : 1);
    const target = card.rank === '2' && othersIn(now).length > 1;
    if (suit || target) {
      setChoice({ card, action, kind: suit ? 'suit' : 'target' });
      sceneRef.current?.setPicked(card.id);
      playSound('pop');
      return false;
    }
    send(action);
    return true;
  }, [send]);

  const play = useCallback((card, alone = false) => {
    const now = latest.current;
    if (!now.myTurn) return false;
    const first = now.choice?.kind === 'pair' ? now.choice.card : null;
    if (first && first.id !== card.id && first.rank === card.rank) {
      const legal = now.view.legal.includes(first.id);
      if (legal || now.view.legal.includes(card.id)) return legal ? finish(first, card) : finish(card, first);
    }
    if (!alone && first?.id !== card.id && matesOf(now.view, card).length > 0) {
      setChoice({ card, kind: 'pair' });
      sceneRef.current?.setPicked(card.id);
      playSound('pop');
      return false;
    }
    if (first) {
      setChoice(null);
      sceneRef.current?.setPicked(null);
    }
    const problem = whyNot(now.view, card);
    if (problem) {
      sceneRef.current?.refuse(card.id);
      say(now.t(problem));
      return false;
    }
    return finish(card);
  }, [say, finish]);

  const drawCard = useCallback(() => {
    const now = latest.current;
    if (!now.myTurn) return;
    if (now.view.canDraw) send({ type: 'draw' });
    else say(now.t(now.view.drawn ? 'Play the card you just drew' : 'You have a card you can play'));
  }, [say, send]);

  const cancelChoice = useCallback(() => {
    setChoice(null);
    sceneRef.current?.setPicked(null);
  }, []);

  latest.current = { view, myTurn, t, seats, paused, choice, focus, play, drawCard, shout: latest.current.shout };

  useLayoutEffect(() => {
    const measure = () => setSize({ w: rootRef.current.clientWidth, h: rootRef.current.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(rootRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), toast.ms);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const now = Date.now();
    const timers = Object.values(catches).flatMap((at) => [at - CALL_SAFE_MS, at]).filter((at) => at > now)
      .map((at) => setTimeout(() => tick((n) => n + 1), at - now + 20));
    return () => timers.forEach(clearTimeout);
  }, [catches]);

  useEffect(() => {
    let alive = true;
    let running = false;
    let halted = Boolean(first.paused);
    let alertDue = false;
    let known = first.view;
    let watched = first.tv;
    let pauseTimer;
    let momentTimer;
    const queue = [];
    const timers = new Set();
    const tell = (text, vars, ms) => say(latest.current.t(text, vars), ms);
    const after = (fn, ms) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        fn();
      }, ms);
      timers.add(timer);
    };

    const alertTurn = () => {
      if (!alertDue || halted) return;
      alertDue = false;
      playSound('turn');
      buzz(TURN_BUZZ);
    };
    const alertHidden = () => {
      if (document.hidden) alertTurn();
    };

    const scene = new KhabisScene(canvasRef.current, {
      onPlay: (card, thrown) => latest.current.play(card, thrown),
      onStock: () => latest.current.drawCard(),
      onPlace: setPlace,
      onLook: setLooked,
      onEvent: (event) => {
        if (!alive) return;
        setView((v) => applyEvent(v, event));
        if (event.t === 'refill') tell('The played cards are shuffled into the deck');
        const next = momentOf(event, first.view.options);
        if (!next) return;
        clearTimeout(momentTimer);
        setMoment({ ...next, key: Math.random() });
        momentTimer = setTimeout(() => setMoment(null), MOMENT_MS[next.t]);
      },
    }, { deck: savedDeck(), players: first.view.players, options: first.view.options, base: first.view.you });
    sceneRef.current = scene;

    const show = async ({ view: next, events, clock: nextClock }) => {
      const aside = next.turn === next.you && isAside(events) && !events.some((e) => e.t === 'caught' && e.p === next.you);
      if (!aside) setBusy(true);
      setClock(nextClock());
      if (events.length > 0 && !aside) {
        setChoice(null);
        scene.setPicked(null);
        setView((v) => ({ ...v, hand: next.hand, legal: [], canDraw: false }));
      }
      if (isDeal(events)) {
        setMoment(null);
        setAsking((now) => (now === 'reset' ? null : now));
        if (events[0].reset) tell('The hand starts again');
      }
      if (events[0]?.auto && events[0].p !== undefined) {
        const who = events[0].p;
        if (who === next.you) tell("Time's up. The game moved for you.");
        else tell('{name} ran out of time', { name: latest.current.seats[who].name });
      }
      await scene.play(events, next);
      if (!alive) return;
      setView(next);
      if (!aside) setSent(false);
      setBusy(false);
      if (next.result && events.length > 0) {
        const best = next.result.matchOver ? next.result.order[0] : next.result.winner;
        if (best === next.you) {
          playSound('win');
          for (const side of [-1, 0, 1]) scene.burst(scene.tableAt(scene.w * (0.5 + side * 0.3), scene.h * 0.35).setZ(1), PARTY, 60, 4);
        } else playSound('lose');
      }
    };

    const run = async () => {
      if (running || !scene.ready) return;
      running = true;
      while (alive && queue.length > 0) {
        const late = queue.length > BACKLOG;
        const step = late ? queue.at(-1) : queue.shift();
        if (late) queue.length = 0;
        await show(late ? { ...step, events: [] } : step);
        if (alive && queue.length === 0) alertTurn();
      }
      running = false;
    };

    const takeCalls = (calls, at = Date.now()) => setCatches(Object.fromEntries(calls.map(({ p, msLeft }) => [p, at + msLeft])));

    const tellSafe = (events) => {
      const free = events.find((e) => e.t === 'safe');
      if (!free) return;
      if (free.p === known.you) tell('Nobody noticed. You are safe.');
      else tell('Too late. {name} is safe.', { name: latest.current.seats[free.p].name });
    };

    const take = (data, at = Date.now()) => {
      const before = known;
      known = data.view;
      setNewest(known);
      setSeats(data.seats);
      takeCalls(data.calls, at);
      takeTv(data.tv);
      halted = Boolean(data.paused);
      setPaused((now) => (data.paused ? withEnd(data.paused) : now?.until ? now : null));
      const mine = known.phase === 'play' && known.turn === known.you;
      if (mine && data.events.length > 0 && !(before.turn === known.you && isAside(data.events))) alertDue = true;
      if (!mine) alertDue = false;
      alertHidden();
      tellSafe(data.events);
      const step = { view: known, events: data.events, stamp: clockOf(data, at), clock: () => (halted ? null : step.stamp) };
      queue.push(step);
      run();
    };

    const takeTv = (now) => {
      if (!now) return;
      if (now.off !== watched.off) tell(now.off ? 'Watching is off for this table' : 'Screens can watch this table');
      else if (now.count > watched.count) tell('A TV is watching');
      watched = now;
      setTv(now);
    };

    const listeners = {
      update: (data) => take(data),
      rejected: (data) => {
        take({ ...data, events: [] });
        tell(data.error);
      },
      seats: ({ seats: list }) => setSeats(list),
      tv: takeTv,
      paused: (data) => {
        halted = true;
        clearTimeout(pauseTimer);
        setPaused(withEnd(data));
        setAsking(null);
        setChoice(null);
        scene.setPicked(null);
        setClock(null);
        if (data.vote) document.activeElement?.blur();
        setSheet((now) => (now === 'chat' ? now : null));
        playSound('pop');
      },
      calls: ({ calls }) => takeCalls(calls),
      resumed: ({ waitMs, msLeft, budget, calls }) => {
        if (calls) takeCalls(calls);
        const stamp = clockOf({ msLeft, budget }, Date.now());
        const last = queue.at(-1);
        halted = false;
        if (last) last.stamp = stamp;
        setClock(stamp);
        setPaused((now) => {
          if (now?.vote) tell('No reset. The hand goes on.');
          return { until: Date.now() + waitMs };
        });
        clearTimeout(pauseTimer);
        pauseTimer = setTimeout(() => {
          setPaused(null);
          if (document.hidden || !running) alertTurn();
        }, waitMs);
      },
      agreed: ({ agreed }) => setPaused((now) => (now?.vote ? { ...now, agreed } : now)),
      notice: ({ text }) => tell(text, undefined, 4000),
      emote: ({ p, id }) => {
        const key = Math.random();
        setPops((list) => [...list.filter((x) => x.p !== p), { key, p, id }]);
        playSound('pop');
        after(() => setPops((list) => list.filter((x) => x.key !== key)), POP_MS);
      },
      chat: ({ p }) => {
        if (p !== known.you) playSound('pop');
      },
    };
    for (const [event, fn] of Object.entries(listeners)) socket.on(event, fn);
    document.addEventListener('visibilitychange', alertHidden);
    take(first, first.at);
    if (isPlus(first.view.options)) tell(PLUS_TEXT, undefined, 6000);

    scene.init()
      .then(() => {
        if (!alive) return;
        scene.ready = true;
        run();
      })
      .catch((err) => {
        console.error('The table failed to start', err);
        if (alive) setBroken(true);
      });

    return () => {
      alive = false;
      for (const [event, fn] of Object.entries(listeners)) socket.off(event, fn);
      clearTimeout(pauseTimer);
      clearTimeout(momentTimer);
      timers.forEach(clearTimeout);
      document.removeEventListener('visibilitychange', alertHidden);
      scene.dispose();
    };
  }, [socket]);

  useEffect(() => {
    sceneRef.current?.setLegal(...litCards(view, myTurn, choice?.kind === 'pair' ? choice.card : null));
  }, [myTurn, view, choice]);

  const hand = useMemo(() => sortHand(view.hand), [view.hand]);

  useEffect(() => {
    const step = (by) => {
      if (hand.length === 0) return;
      const at = hand.findIndex((c) => c.id === latest.current.focus);
      const next = hand[at < 0 ? (by > 0 ? 0 : hand.length - 1) : (at + by + hand.length) % hand.length];
      setFocus(next.id);
      sceneRef.current?.setPicked(next.id);
      playSound('flick');
    };
    const onKey = (e) => {
      if (e.target.closest?.('input, textarea, button, a') || e.ctrlKey || e.metaKey || e.altKey) return;
      const now = latest.current;
      const suit = SUIT_KEYS[e.key.toLowerCase()];
      if (e.key.toLowerCase() === 't' && now.shout) now.shout();
      else if (now.choice?.kind === 'suit' && suit) send({ ...now.choice.action, suit });
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'Enter' || e.key === ' ') {
        const card = hand.find((c) => c.id === now.focus);
        if (card) now.play(card);
        else if (now.view.canDraw) now.drawCard();
      } else if (e.key === 'Escape') {
        setSheet(null);
        setFocus(null);
        cancelChoice();
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hand, send, cancelChoice]);

  const toggleSound = () => {
    setMuted(!quiet);
    setQuiet(!quiet);
    unlockSound();
  };
  const pickDeck = (id) => {
    saveDeck(id);
    setDeck(id);
    if (id !== deck) sceneRef.current?.setDeck(id);
    setSheet(null);
    socket.emit('deck', { deck: id });
  };
  const openSheet = (name) => setSheet((now) => (now === name ? null : name));

  const calling = newest.phase === 'play' && !paused;
  const mustSay = calling && newest.silent.includes(you) && (catches[you] ?? 0) - CALL_SAFE_MS <= Date.now();
  const caught = calling ? newest.silent.filter((p) => p !== you && view.counts[p] === 1 && (catches[p] ?? 0) <= Date.now()) : [];
  const canCatch = !view.out.includes(you) ? caught : [];
  const sayIt = () => socket.emit('call');
  const catchOne = (p) => socket.emit('catch', { p });
  latest.current.shout = mustSay ? sayIt : canCatch.length > 0 ? () => catchOne(canCatch[0]) : null;
  const choosing = choice && choice.kind !== 'pair' && myTurn;
  const pressed = choice?.kind === 'pair' && myTurn ? choice.card : null;
  const mates = pressed ? matesOf(view, pressed) : [];
  const aimed = choosing || pressed ? null : hand.find((c) => c.id === (looked?.id ?? focus));
  const tip = aimed && cardText(aimed.rank, options, inPlay(view).length);

  let prompt = null;
  let hot = false;
  if (view.phase === 'play' && !busy && !paused && !idle) {
    if (view.out.includes(you)) prompt = t('You finished. {name} plays on.', { name: nameOf(view.turn) });
    else if (view.turn !== you) prompt = t("{name}'s turn", { name: nameOf(view.turn) });
    else if (myTurn && !choosing) {
      hot = true;
      if (pressed) prompt = stage.shape === 'short' && mates.length === 1 ? null : t('Press the other {rank} to play both', { rank: pressed.rank });
      else if (view.due > 0) prompt = view.legal.length > 0 ? t('Pass it on with a 7, or take the cards') : t('No 7. Take the cards');
      else if (view.drawn) prompt = t('That one fits. Play it');
      else if (view.canDraw) prompt = t('Nothing fits');
      else if (view.again) prompt = t('Play again after the 8');
      else prompt = t('Your turn');
    }
  }

  return (
    <div className={`hk-table kb-table kb-${stage.shape}`} ref={rootRef} onPointerDown={unlockSound}>
      <canvas ref={canvasRef} className="hk-canvas" aria-hidden="true" />

      <div className="hk-top kb-top">
        <button type="button" className="hk-icon" onClick={() => setAsking('leave')} aria-label={t('Leave table')}><Icon><path d="M15 5 8 12l7 7" /></Icon></button>
        <p className="kb-goal"><b dir="ltr">{first.code}</b>{isPlus(options) && <span className="kb-goal-plus">{nameText(t, options)}</span>}<span>{endText(t, options)}</span></p>
        <button
          type="button"
          className={`hk-icon hk-tv-button ${tv.count > 0 ? 'hk-tv-on' : ''}`}
          aria-expanded={sheet === 'tv'}
          onClick={() => openSheet('tv')}
          aria-label={tv.count > 0 ? t('TV is watching. Screens: {n}', { n: tv.count }) : t('Watch on a TV')}
        >
          <TvIcon />
          {tv.count > 0 && <b>{num(tv.count)}</b>}
        </button>
        <button type="button" className="hk-icon" disabled={Boolean(paused) || view.phase !== 'play'} onClick={() => setAsking('reset')} aria-label={t('Reset this hand')}><Icon><path d="M4.5 5v5h5M5 10a8 8 0 1 1-.6 5" /></Icon></button>
        <button type="button" className="hk-icon" onClick={toggleSound} aria-pressed={quiet} aria-label={quiet ? t('Turn sound on') : t('Turn sound off')}>
          <Icon><path d="M4 9v6h4l5 4V5L8 9Z" />{quiet ? <path d="m17 9 5 6m0-6-5 6" /> : <path d="M17 9a4 4 0 0 1 0 6m2.5-9a8 8 0 0 1 0 12" />}</Icon>
        </button>
        <button type="button" className="hk-icon" disabled={Boolean(paused) || newest.phase === 'matchOver'} onClick={() => socket.emit('pause')} aria-label={t('Pause')}><Icon><path d="M8.5 5.5v13m7-13v13" /></Icon></button>
      </div>

      {size.w > 0 && seats.map((seat, p) => (
        <Plate
          key={p}
          p={p}
          seat={seat}
          view={view}
          spot={stage.seats[seatAt(p, you, players)]}
          clock={clock}
          target={choosing && choice.kind === 'target' && othersIn(view).includes(p)}
          onPick={(target) => send({ ...choice.action, target })}
        />
      ))}
      <Centre view={view} place={place} />

      <div className="hk-tools">
        {friend && (
          <button type="button" className="hk-icon" aria-expanded={sheet === 'chat'} onClick={() => openSheet('chat')} aria-label={unread ? t('Chat, {n} new', { n: unread }) : t('Chat')}>
            <Icon><path d="M12 4c5 0 9 3.2 9 7.4s-4 7.4-9 7.4a11 11 0 0 1-3-.4L4.6 20.5l.9-3.7C4 15.4 3 13.5 3 11.4 3 7.2 7 4 12 4Z" /></Icon>
            {unread > 0 && <b className="hk-unread">{num(unread > 99 ? '99+' : unread)}</b>}
          </button>
        )}
        <button type="button" className="hk-icon" aria-expanded={sheet === 'deck'} onClick={() => openSheet('deck')} aria-label={t('Change the cards')}>
          <Icon><rect x="9.5" y="4" width="10" height="14.5" rx="2" /><path d="M6.5 7.5 4.8 8a1.6 1.6 0 0 0-1 2l3 9.4a1.6 1.6 0 0 0 2 1l3-.9" /></Icon>
        </button>
        <button type="button" className="hk-icon" aria-expanded={sheet === 'emotes'} onClick={() => openSheet('emotes')} aria-label={t('Emotes')}>
          <Icon><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5a4.2 4.2 0 0 0 7 0M9 9.5v.1m6-.1v.1" /></Icon>
        </button>
      </div>

      <button type="button" className="hk-icon kb-help" aria-expanded={sheet === 'cards'} onClick={() => openSheet('cards')} aria-label={t('What the cards do')}>
        <Icon><path d="M9 9.2a3 3 0 1 1 4.4 2.7c-.9.5-1.4 1.1-1.4 2.1v.4m0 3.1v.1" /></Icon>
      </button>

      {['play', 'intro'].includes(view.phase) && (
        <div className="kb-actions" style={{ bottom: stage.shape === 'short' ? undefined : stage.actions.bottom }}>
          {(mustSay || canCatch.length > 0) && (
            <div className="kb-shouts">
              {mustSay && <TakBarg safeAt={catches[you] ?? 0} onCall={sayIt} />}
              {canCatch.map((p) => <CatchButton key={p} name={seats[p].name} onCatch={() => catchOne(p)} />)}
            </div>
          )}
          <div className="kb-lines">
            {prompt && <p className={`kb-prompt ${hot ? 'kb-prompt-mine' : ''}`} role="status">{prompt}</p>}
            {tip && <p className="kb-tip" key={aimed.id}><b>{aimed.rank}</b><span>{t(tip)}</span></p>}
          </div>
          <div className="kb-buttons">
            {mates.length === 1 && <button type="button" className="hk-btn hk-btn-main" onClick={() => play(mates[0])}>{t('Play both')}</button>}
            {pressed && view.legal.includes(pressed.id) && <button type="button" className="hk-btn" onClick={() => play(pressed)}>{t('Play one')}</button>}
            {myTurn && view.canDraw && !choosing && (
              <button type="button" className={`hk-btn hk-btn-main ${view.due > 0 ? 'kb-take' : ''}`} onClick={drawCard}>
                {view.due > 0 ? t('Take {n}', { n: view.due }) : isPlus(options) ? t('Take until one fits') : t('Take a card')}
              </button>
            )}
          </div>
        </div>
      )}

      {view.phase === 'play' && hand.length > 0 && (
        <div className="hk-hidden" role="group" aria-label={t('Your cards')}>
          {hand.map((card) => (
            <button key={card.id} type="button" aria-disabled={myTurn && !view.legal.includes(card.id)} onClick={() => play(card)}>{t('{rank} of {suit}', { rank: card.rank, suit: t(SUIT_NAMES[card.suit]) })}</button>
          ))}
        </div>
      )}

      {moment && <Moment key={moment.key} moment={moment} you={you} name={nameOf} place={place} />}
      {choosing && choice.kind === 'suit' && <SuitPicker hand={view.hand} without={choice.card.id} onPick={(suit) => send({ ...choice.action, suit })} onClose={cancelChoice} />}
      {choosing && choice.kind === 'target' && <TargetPicker view={view} seats={seats} pair={Boolean(choice.action.mate)} onPick={(target) => send({ ...choice.action, target })} onClose={cancelChoice} />}

      {pops.map(({ key, p, id }) => {
        const spot = stage.seats[seatAt(p, you, players)];
        const x = Math.min(size.w - 58, Math.max(58, spot.x));
        return <div key={key} className="hk-watch-pop" style={{ left: x, top: spot.y + (p === you ? -90 : 84) }}><EmotePop id={id} place="screen" name={nameOf(p)} /></div>;
      })}
      {friend && bubble && <ChatBubble key={bubble.id} message={bubble} name={seats[bubble.p].name} named={players > 2} onOpen={() => setSheet('chat')} />}
      {friend && sheet === 'chat' && <ChatPanel chat={chat} seats={seats} you={you} group={players > 2} tableRef={rootRef} onClose={() => setSheet(null)} />}
      {['deck', 'emotes', 'tv', 'cards'].includes(sheet) && (
        <>
          <button type="button" className="hk-shade" onClick={() => setSheet(null)} aria-label={t('Close')} />
          <div className={`hk-sheet ${sheet === 'cards' ? 'kb-sheet-cards' : ''}`}>
            {sheet === 'cards' && <CardList options={options} playing={inPlay(view).length} />}
            {sheet === 'emotes' && <EmoteSheet onSend={(id) => { setSheet(null); socket.emit('emote', { id }); }} />}
            {sheet === 'deck' && (
              <>
                <p className="hk-note">{t('Only you see this change.')}</p>
                <DeckPicker deck={deck} onPick={pickDeck} />
              </>
            )}
            {sheet === 'tv' && <TvPanel code={first.code} tv={tv} onSwitch={(off) => socket.emit('tv', { off })} />}
          </div>
        </>
      )}

      {toast && <p className="hk-toast" key={toast.key} role="status" style={{ bottom: stage.shape === 'short' ? undefined : stage.actions.bottom + 92 }}>{toast.text}</p>}
      {!online && <p className="hk-toast hk-toast-warn" role="status">{t('Connection lost. Reconnecting...')}</p>}
      {idle && !paused && <Ask low title={t('Are you there?')} note={t('You missed 2 turns, so a bot is playing for you.')} yes={t("I'm back")} onYes={() => socket.emit('back')} />}
      {over && <Result view={view} seats={seats} nextAt={clock?.deadline} ready={seats[you].ready} onNext={() => socket.emit('ready')} onLeave={() => setAsking('leave')} />}
      {paused?.vote && !paused.until && <ResetVote vote={paused} seats={seats} you={you} onAgree={() => socket.emit('reset', { agree: true })} onRefuse={() => socket.emit('resume')} />}
      {paused && !paused.vote && <Paused paused={paused} you={you} seats={seats} onResume={() => socket.emit('resume')} onLeave={() => setAsking('leave')} />}
      {asking === 'reset' && (
        <Ask
          low
          title={t('Reset this hand?')}
          note={t('The cards are dealt again. The score stays.')}
          yes={friend ? t('Ask the others') : t('Reset')}
          no={t('Keep playing')}
          onYes={() => { setAsking(null); socket.emit('reset'); }}
          onNo={() => setAsking(null)}
        />
      )}
      {asking === 'leave' && (
        <Ask
          title={t('Leave this game?')}
          note={over ? null : t('A bot will play your cards.')}
          yes={t('Keep playing')}
          no={t('Leave table')}
          onYes={() => setAsking(null)}
          onNo={onLeave}
        />
      )}
      {broken && <Ask title={t('This browser cannot draw the table')} note={t('The table needs WebGL 2. Try another browser or turn on hardware acceleration.')} yes={t('Leave table')} onYes={onLeave} />}
    </div>
  );
}
