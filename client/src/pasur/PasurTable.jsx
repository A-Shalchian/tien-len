import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { playSound, unlockSound, isMuted, setMuted, buzz } from '../hokm/sound.js';
import { EmoteSheet, EmotePop } from '../hokm/EmoteSheet.jsx';
import DeckPicker from '../hokm/DeckPicker.jsx';
import { ChatPanel, ChatBubble } from '../hokm/ChatPanel.jsx';
import TvPanel, { TvIcon } from '../hokm/TvPanel.jsx';
import { saveDeck } from '../hokm/prefs.js';
import { Ask, Paused } from '../tienlen/panels.jsx';
import { useNews } from '../table/useNews.js';
import { TURN_BUZZ, useTurnTitle } from '../utils/turnAlert.js';
import { PasurScene, sortHand } from './scene.js';
import { spotOf, stageFor } from './stage.js';
import { aimOf, choicesOf, fitting } from './choices.js';
import { sideOf } from './rules.js';
import Moment, { MOMENT_STAYS } from './Moment.jsx';
import { cardName, MiniCard, Plate, ResetVote, Result } from './panels.jsx';
import './sounds.js';
import '../hokm/watch.css';

const EMOTE_MS = 3400;
const BACKLOG = 3;
const hasMove = (view) => view.turn === view.you;
const isNewTurn = (before, view, events) => hasMove(view) && (before ? !hasMove(before) || events.some((e) => e.t === 'deal') : events.length > 0);
const withEnd = (paused) => (paused?.msLeft != null ? { ...paused, endsAt: Date.now() + paused.msLeft } : paused ?? null);
const isShuffle = (events) => events.some((e) => e.t === 'shuffle');
const beforeDeal = (view, scores) => ({ ...view, phase: 'intro', turn: null, surs: null, result: null, scores });

const Icon = ({ children }) => <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;

export default function PasurTable({ socket, first, chat, online, onLeave }) {
  const { t, num } = useLang();
  const tableRef = useRef(null);
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const queue = useRef([first]);
  const latest = useRef({});
  const [size, setSize] = useState(null);
  const [view, setView] = useState(() => beforeDeal(first.view, first.view.scores));
  const [seats, setSeats] = useState(first.seats);
  const [deadline, setDeadline] = useState(null);
  const [budget, setBudget] = useState(null);
  const [busy, setBusy] = useState(true);
  const [sent, setSent] = useState(false);
  const [choice, setChoice] = useState(null);
  const [moment, setMoment] = useState(null);
  const [toast, setToast] = useState(null);
  const [broken, setBroken] = useState(false);
  const [quiet, setQuiet] = useState(isMuted);
  const [leaving, setLeaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [deck, setDeck] = useState(first.deck);
  const [paused, setPaused] = useState(() => withEnd(first.paused));
  const [sheet, setSheet] = useState(null);
  const [pops, setPops] = useState([]);
  const [onMove, setOnMove] = useState(hasMove(first.view));
  const [tv, setTv] = useState(first.tv ?? { count: 0, off: false });

  const { you, players } = view;
  const stage = useMemo(() => size && stageFor(size.w, size.h, players), [size, players]);
  const friend = seats.some((s, p) => p !== you && !s.isBot);
  const { unread, bubble } = useNews(chat, first.code, you, sheet === 'chat');
  const myTurn = !busy && !sent && !paused && view.turn === you;
  const fits = choice ? fitting(choice.options, choice.wanted) : [];
  useTurnTitle(onMove && !paused, t('Your turn'));

  useLayoutEffect(() => {
    const measure = () => setSize({ w: tableRef.current.clientWidth, h: tableRef.current.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(tableRef.current);
    return () => observer.disconnect();
  }, []);

  const choose = useCallback((next) => {
    latest.current.choice = next;
    setChoice(next);
    sceneRef.current?.setAim(next && aimOf(next.options, next.wanted));
  }, []);

  const play = useCallback((card, take) => {
    choose(null);
    latest.current.myTurn = false;
    setSent(true);
    sceneRef.current?.setSelected([card.id]);
    socket.emit('act', { type: 'play', id: card.id, take: take?.map((c) => c.id) });
  }, [socket, choose]);

  const cancel = useCallback(() => {
    choose(null);
    sceneRef.current?.setSelected([]);
  }, [choose]);

  const tapHand = useCallback((card) => {
    const now = latest.current;
    if (!now.myTurn || !now.view.hand.some((c) => c.id === card.id)) return false;
    if (now.choice?.card.id === card.id) {
      cancel();
      return false;
    }
    const options = choicesOf(card, now.view.table);
    if (options.length <= 1) {
      play(card, options[0]);
      return true;
    }
    playSound('flick');
    sceneRef.current?.setSelected([card.id]);
    choose({ card, options, wanted: [] });
    return false;
  }, [play, cancel, choose]);

  const tapTable = useCallback(({ id }) => {
    const { choice: now, myTurn: mine } = latest.current;
    if (!mine || !now) return;
    let wanted = now.wanted.includes(id) ? now.wanted.filter((x) => x !== id) : [...now.wanted, id];
    if (fitting(now.options, wanted).length === 0) wanted = fitting(now.options, [id]).length > 0 ? [id] : now.wanted;
    const left = fitting(now.options, wanted);
    if (left.length === 1 && wanted.includes(id)) {
      play(now.card, left[0]);
      return;
    }
    playSound('flick');
    choose({ ...now, wanted });
  }, [play, choose]);

  latest.current = { ...latest.current, view, myTurn, choice, t, seats, paused, tv };

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!myTurn && latest.current.choice) cancel();
  }, [myTurn, cancel]);

  useEffect(() => {
    let alive = true;
    let running = false;
    let momentTimer;
    let pauseTimer;
    let newest = first.view;
    let alertDue = isNewTurn(null, first.view, first.events);
    let stopped = Boolean(first.paused);
    let screens = first.tv?.count ?? 0;
    const popTimers = new Set();
    const say = (text, vars) => setToast(latest.current.t(text, vars));

    const alertTurn = () => {
      if (!alertDue || stopped) return;
      alertDue = false;
      playSound('turn');
      buzz(TURN_BUZZ);
    };
    const alertHidden = () => {
      if (document.hidden) alertTurn();
    };

    const scene = new PasurScene(canvasRef.current, {
      canPlay: () => latest.current.myTurn,
      canTake: (card) => latest.current.choice?.options.some((cards) => cards.some((c) => c.id === card?.id)),
      onTap: tapHand,
      onTableCard: tapTable,
      onHover: (card) => {
        const now = latest.current;
        if (!now.myTurn || now.choice) return;
        const options = card ? choicesOf(card, now.view.table) : [];
        scene.setAim(aimOf(options));
      },
      onMoment: (next) => {
        clearTimeout(momentTimer);
        setMoment({ ...next, key: Math.random() });
        momentTimer = setTimeout(() => setMoment(null), MOMENT_STAYS[next.t]);
      },
    }, first.deck);
    sceneRef.current = scene;

    let shownDeck = first.deck;
    const changeDeck = (id) => {
      if (id === shownDeck) return false;
      shownDeck = id;
      setDeck(id);
      scene.setDeck(id);
      return true;
    };

    const run = async () => {
      if (running) return;
      running = true;
      while (alive && queue.current.length > 0) {
        const late = queue.current.length > BACKLOG;
        const update = late ? queue.current.at(-1) : queue.current.shift();
        if (late) queue.current = [];
        const { view: next } = update;
        const events = late ? [] : update.events;
        setBusy(true);
        setSeats(update.seats);
        if (events[0]?.reset) say('The hand starts again');
        if (events[0]?.auto) {
          if (events[0].p === next.you) say('Time ran out, so the game picked for you');
          else say('{name} ran out of time', { name: update.seats[events[0].p].name });
        }
        if (isShuffle(events)) {
          setMoment(null);
          setView(beforeDeal(next, next.scores));
        } else setView((v) => ({ ...next, turn: next.phase === 'play' ? next.turn : null, phase: 'moving', scores: v.scores, surs: v.surs, round: v.round || next.round, result: null }));
        setDeadline(update.deadline);
        setBudget(update.budget);
        changeDeck(update.deck);
        await scene.play(events, next);
        if (!alive) return;
        scene.setSelected([]);
        setView(next);
        setSent(false);
        setBusy(false);
        if (hasMove(next) && queue.current.length === 0) alertTurn();
        if (next.phase === 'matchOver' && events.length > 0) {
          const won = next.result.winner === sideOf(next.you, next.players);
          playSound(won ? 'win' : 'lose');
          if (won) scene.party();
        }
      }
      running = false;
    };

    const stamped = (update) => ({ ...update, deadline: update.msLeft === null ? null : Date.now() + update.msLeft });
    queue.current = queue.current.map(stamped);
    const onTv = (now) => {
      if (now.off !== latest.current.tv.off) say(now.off ? 'Watching is off for this table' : 'Screens can watch this table');
      else if (now.count > screens) say('A TV is watching');
      screens = now.count;
      setTv(now);
    };
    const onUpdate = (update) => {
      if (update.tv) {
        screens = update.tv.count;
        setTv(update.tv);
      }
      setPaused((now) => (update.paused ? withEnd(update.paused) : now?.until ? now : null));
      if (update.paused) stopped = true;
      else if (!latest.current.paused?.until) stopped = false;
      alertDue = isNewTurn(newest, update.view, update.events) || (alertDue && hasMove(update.view));
      newest = update.view;
      setOnMove(hasMove(newest));
      alertHidden();
      queue.current.push(stamped(update));
      if (scene.ready) run();
    };
    const onPaused = (pause) => {
      stopped = true;
      clearTimeout(pauseTimer);
      for (const update of queue.current) update.deadline = null;
      setPaused(withEnd(pause));
      setAsking(false);
      if (pause.vote) document.activeElement?.blur();
      setDeadline(null);
      setSheet((now) => (now === 'chat' ? now : null));
      playSound('pop');
    };
    const onResumed = ({ waitMs, msLeft, budget: total }) => {
      const at = msLeft === null ? null : Date.now() + msLeft;
      const last = queue.current.at(-1);
      if (last) last.deadline = at;
      else {
        setDeadline(at);
        setBudget(total);
      }
      if (latest.current.paused?.vote) say('No reset. The hand goes on.');
      setPaused({ until: Date.now() + waitMs });
      clearTimeout(pauseTimer);
      pauseTimer = setTimeout(() => {
        setPaused(null);
        stopped = false;
        if (document.hidden || !running) alertTurn();
      }, waitMs);
    };
    const onEmote = ({ p, id }) => {
      const key = Math.random();
      setPops((list) => [...list.filter((x) => x.p !== p), { key, p, id }]);
      playSound('pop');
      const timer = setTimeout(() => {
        popTimers.delete(timer);
        setPops((list) => list.filter((x) => x.key !== key));
      }, EMOTE_MS);
      popTimers.add(timer);
    };
    const listeners = {
      update: onUpdate,
      rejected: ({ error, ...update }) => {
        say(error);
        scene.letGo?.();
        onUpdate(update);
      },
      seats: (data) => setSeats(data.seats),
      tv: onTv,
      notice: ({ text }) => say(text),
      paused: onPaused,
      resumed: onResumed,
      agreed: ({ agreed }) => setPaused((now) => (now?.vote ? { ...now, agreed } : now)),
      deck: ({ deck: id, by }) => {
        if (changeDeck(id) && by !== newest.you) say('{name} changed the cards', { name: latest.current.seats[by].name });
      },
      emote: onEmote,
      chat: ({ p }) => {
        if (p !== newest.you) playSound('pop');
      },
    };
    for (const [event, listener] of Object.entries(listeners)) socket.on(event, listener);
    document.addEventListener('visibilitychange', alertHidden);
    alertHidden();

    scene.init()
      .then(() => {
        if (!alive) return;
        scene.ready = true;
        run();
      })
      .catch((err) => {
        console.error('Pasur table failed to start', err);
        if (alive) setBroken(true);
      });

    return () => {
      alive = false;
      clearTimeout(momentTimer);
      clearTimeout(pauseTimer);
      popTimers.forEach(clearTimeout);
      document.removeEventListener('visibilitychange', alertHidden);
      for (const [event, listener] of Object.entries(listeners)) socket.off(event, listener);
      scene.dispose();
    };
  }, [socket]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.('input, textarea, button, a, [role="dialog"]') || e.ctrlKey || e.metaKey || e.altKey) return;
      const now = latest.current;
      const at = Number(e.key) - 1;
      if (e.key === 'Escape') {
        setSheet(null);
        cancel();
      } else if (now.choice && fitting(now.choice.options, now.choice.wanted)[at]) play(now.choice.card, fitting(now.choice.options, now.choice.wanted)[at]);
      else if (!now.choice && sortHand(now.view.hand)[at]) tapHand(sortHand(now.view.hand)[at]);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cancel, play, tapHand]);

  const toggleSound = () => {
    setMuted(!quiet);
    setQuiet(!quiet);
    unlockSound();
  };
  const openSheet = (name) => setSheet((now) => (now === name ? null : name));
  const emit = (event, data) => {
    setSheet(null);
    socket.emit(event, data);
  };
  const point = (cards) => sceneRef.current?.setAim(aimOf(cards ? [cards] : choice.options, cards ? [] : choice.wanted));

  let prompt = null;
  if (!busy && !paused && view.phase === 'play' && !choice) {
    if (myTurn) prompt = view.table.length > 0 ? t('Your turn. Make 11') : t('Your turn. The table is empty');
    else if (view.turn !== you) prompt = t("{name}'s turn", { name: seats[view.turn].name });
  }
  const lastRound = view.round === view.rounds;

  return (
    <div className={`hk-table ps-table ${stage?.wide ? 'ps-wide' : ''}`} ref={tableRef} onPointerDown={unlockSound}>
      <canvas ref={canvasRef} className="hk-canvas" aria-hidden="true" />

      <div className="hk-top">
        <button type="button" className="hk-icon" onClick={() => setLeaving(true)} aria-label={t('Leave table')}><Icon><path d="M15 5 8 12l7 7" /></Icon></button>
        <p className="hk-scores ps-round">
          <span className={lastRound ? 'ps-last' : ''}>{lastRound ? t('Last round') : t('Round {n} of {m}', { n: view.round || 1, m: view.rounds })}</span>
          <span>{t('First to {n}', { n: view.target })}</span>
        </p>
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
        <button type="button" className="hk-icon" onClick={toggleSound} aria-pressed={quiet} aria-label={quiet ? t('Turn sound on') : t('Turn sound off')}>
          <Icon><path d="M4 9v6h4l5 4V5L8 9Z" />{quiet ? <path d="m17 9 5 6m0-6-5 6" /> : <path d="M17 9a4 4 0 0 1 0 6m2.5-9a8 8 0 0 1 0 12" />}</Icon>
        </button>
        <button type="button" className="hk-icon" disabled={Boolean(paused) || view.phase === 'matchOver'} onClick={() => socket.emit('pause')} aria-label={t('Pause')}><Icon><path d="M8.5 5.5v13m7-13v13" /></Icon></button>
      </div>

      {stage && seats.map((seat, p) => <Plate key={p} seat={seat} view={view} p={p} spot={stage.plates[spotOf(p, you, players)]} deadline={deadline} budget={budget} />)}

      <div className="hk-tools">
        {friend && (
          <button type="button" className="hk-icon" aria-expanded={sheet === 'chat'} onClick={() => openSheet('chat')} aria-label={unread ? t('Chat, {n} new', { n: unread }) : t('Chat')}>
            <Icon><path d="M12 4c5 0 9 3.2 9 7.4s-4 7.4-9 7.4a11 11 0 0 1-3-.4L4.6 20.5l.9-3.7C4 15.4 3 13.5 3 11.4 3 7.2 7 4 12 4Z" /></Icon>
            {unread > 0 && <b className="hk-unread">{num(unread > 99 ? '99+' : unread)}</b>}
          </button>
        )}
        <button type="button" className="hk-icon" disabled={Boolean(paused) || !['play', 'moving'].includes(view.phase)} onClick={() => setAsking(true)} aria-label={t('Reset this hand')}><Icon><path d="M4.5 5v5h5M5 10a8 8 0 1 1-.6 5" /></Icon></button>
        <button type="button" className="hk-icon" aria-expanded={sheet === 'deck'} onClick={() => openSheet('deck')} aria-label={t('Change the cards')}>
          <Icon><rect x="9.5" y="4" width="10" height="14.5" rx="2" /><path d="M6.5 7.5 4.8 8a1.6 1.6 0 0 0-1 2l3 9.4a1.6 1.6 0 0 0 2 1l3-.9" /></Icon>
        </button>
        <button type="button" className="hk-icon" aria-expanded={sheet === 'emotes'} onClick={() => openSheet('emotes')} aria-label={t('Emotes')}>
          <Icon><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5a4.2 4.2 0 0 0 7 0M9 9.5v.1m6-.1v.1" /></Icon>
        </button>
      </div>

      {stage && (
        <div className="ps-strip" style={{ left: stage.strip.x, bottom: size.h - stage.strip.y - stage.strip.height / 2, maxWidth: stage.strip.room }}>
          {prompt && <p className="hk-prompt" role="status">{prompt}</p>}
          {choice && (
            <div className="ps-choice" role="group" aria-label={t('Which cards do you take?')}>
              <p className="hk-prompt" role="status">{t('Which cards do you take?')}</p>
              <div className="ps-options" onPointerLeave={() => point(null)}>
                <div>{fits.map((cards) => (
                  <button
                    key={cards.map((c) => c.id).join()}
                    type="button"
                    onClick={() => play(choice.card, cards)}
                    onPointerEnter={(e) => e.pointerType === 'mouse' && point(cards)}
                    onFocus={() => point(cards)}
                    aria-label={t('Take {cards}', { cards: cards.map((c) => cardName(c, t)).join(t(', ')) })}
                  >
                    {cards.map((card) => <MiniCard key={card.id} card={card} />)}
                  </button>
                ))}</div>
                <button type="button" className="ps-cancel" onClick={cancel} aria-label={t('Cancel')}><Icon><path d="m6 6 12 12M18 6 6 18" /></Icon></button>
              </div>
            </div>
          )}
        </div>
      )}

      {myTurn && (
        <div className="hk-hidden" role="group" aria-label={t('Your cards')}>
          {sortHand(view.hand).map((card) => (
            <button key={card.id} type="button" aria-pressed={choice?.card.id === card.id} onClick={() => tapHand(card)}>{cardName(card, t)}</button>
          ))}
          <p>{t('On the table')}: {view.table.map((card) => cardName(card, t)).join(t(', '))}</p>
        </div>
      )}

      {stage && moment && <Moment key={moment.key} moment={moment} seats={seats} you={you} stage={stage} />}
      {stage && pops.map(({ key, p, id }) => {
        const spot = spotOf(p, you, players);
        const { x, y } = stage.hands[spot];
        const top = spot === 'mine' ? stage.strip.y - 40 : Math.max(y, 70);
        return <div key={key} className="hk-watch-pop" style={{ left: Math.min(size.w - 58, Math.max(58, x)), top }}><EmotePop id={id} place="screen" name={seats[p].name} /></div>;
      })}
      {friend && bubble && <ChatBubble key={bubble.id} message={bubble} name={seats[bubble.p].name} named={players > 2} onOpen={() => setSheet('chat')} />}
      {friend && sheet === 'chat' && <ChatPanel chat={chat} seats={seats} you={you} group={players > 2} tableRef={tableRef} onClose={() => setSheet(null)} />}
      {['deck', 'emotes', 'tv'].includes(sheet) && (
        <>
          <button type="button" className="hk-shade" onClick={() => setSheet(null)} aria-label={t('Close')} />
          <div className="hk-sheet">
            {sheet === 'tv' && <TvPanel code={first.code} tv={tv} onSwitch={(off) => socket.emit('tv', { off })} />}
            {sheet === 'emotes' && <EmoteSheet onSend={(id) => emit('emote', { id })} />}
            {sheet === 'deck' && (
              <>
                <p className="hk-note">{t('Changes the cards for everyone here.')}</p>
                <DeckPicker deck={deck} onPick={(id) => { saveDeck(id); emit('deck', { deck: id }); }} />
              </>
            )}
          </div>
        </>
      )}

      {toast && <p className="hk-toast" role="status">{toast}</p>}
      {!online && <p className="hk-toast hk-toast-warn" role="status">{t('Connection lost. Reconnecting...')}</p>}
      {!busy && view.result && <Result view={view} seats={seats} deadline={deadline} onReady={() => socket.emit('ready')} onLeave={onLeave} />}
      {paused?.vote && <ResetVote vote={paused} seats={seats} you={you} onAgree={() => socket.emit('reset', { agree: true })} onRefuse={() => socket.emit('resume')} />}
      {paused && !paused.vote && <Paused paused={{ ...paused, name: seats[paused.by]?.name }} you={you} onResume={() => socket.emit('resume')} onLeave={() => setLeaving(true)} />}
      {asking && !view.result && (
        <Ask
          low
          title={t('Reset this hand?')}
          note={t('The cards are dealt again. The score stays.')}
          yes={!friend ? t('Reset') : players > 2 ? t('Ask the others') : t('Ask {name}', { name: seats[1 - you].name })}
          no={t('Keep playing')}
          onYes={() => { setAsking(false); socket.emit('reset'); }}
          onNo={() => setAsking(false)}
        />
      )}
      {leaving && <Ask title={t('Leave this game?')} note={view.phase === 'matchOver' ? null : t('A bot will play your cards.')} yes={t('Keep playing')} no={t('Leave table')} onYes={() => setLeaving(false)} onNo={onLeave} />}
      {broken && <Ask title={t('This browser cannot draw the table')} note={t('The table needs WebGL 2. Try another browser or turn on hardware acceleration.')} yes={t('Leave table')} onYes={onLeave} />}
    </div>
  );
}
