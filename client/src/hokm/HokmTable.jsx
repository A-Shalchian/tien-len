import { useCallback, useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { HokmScene } from './scene.js';
import { TURN_MS } from './timing.js';
import { SUITS, SUIT_NAMES } from './cardArt.js';
import { playSound, unlockSound, isMuted, setMuted, buzz } from './sound.js';
import { isNewTurn } from './turns.js';
import { TURN_BUZZ, useTurnTitle } from '../utils/turnAlert.js';
import SuitIcon from './SuitIcon.jsx';
import AbilityIcon, { ABILITY_NAMES, ABILITY_NOTES } from './AbilityIcon.jsx';
import { EmoteSheet, EmotePop } from './EmoteSheet.jsx';
import DeckPicker from './DeckPicker.jsx';
import { ChatPanel, ChatBubble } from './ChatPanel.jsx';
import { saveDeck, savedSeen, saveSeen } from './prefs.js';

const TRICKS_TO_WIN = 7;
const BUBBLE_MS = 6000;
const cardName = (card, t) => (card.rank ? t('{rank} of {suit}', { rank: card.rank, suit: t(SUIT_NAMES[card.suit]) }) : t('Hidden card'));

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

function Timer({ deadline, budget, mine }) {
  const left = useSecondsLeft(deadline);
  const urgent = left !== null && left <= 3;
  useEffect(() => {
    if (mine && urgent && left > 0) playSound('tick');
  }, [mine, urgent, left]);
  if (left === null) return null;
  const total = budget || TURN_MS;
  const delay = deadline - Date.now() - total;
  return (
    <span className={`hk-timer ${urgent ? 'hk-urgent' : ''}`}>
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="17" />
        <circle key={deadline} className="hk-timer-run" cx="20" cy="20" r="17" pathLength="1" style={{ animationDuration: `${total}ms`, animationDelay: `${delay}ms` }} />
      </svg>
      <span>{Math.min(left, Math.ceil(total / 1000))}</span>
    </span>
  );
}

function useNews({ messages }, code, you, open) {
  const [seen, setSeen] = useState(() => savedSeen(code));
  const [shown, setShown] = useState(0);
  const last = messages.at(-1)?.id ?? 0;
  const unread = open ? [] : messages.filter((m) => m.p !== you && m.id > seen);
  const news = unread.at(-1);

  useEffect(() => {
    if (!open || last === 0) return;
    setSeen(last);
    saveSeen(code, last);
  }, [open, last, code]);

  useEffect(() => {
    if (!news) return undefined;
    const timer = setTimeout(() => setShown(news.id), BUBBLE_MS);
    return () => clearTimeout(timer);
  }, [news?.id]);

  return { unread: unread.length, bubble: news && news.id > shown ? news : null };
}

function Plate({ seat, view, p, active, deadline, budget, mine }) {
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
      {!mine && view.theirAbilities > 0 && (
        <span className="hk-bolts" role="img" aria-label={t('{n} abilities left', { n: view.theirAbilities })}>
          {Array.from({ length: view.theirAbilities }, (_, i) => <svg key={i} viewBox="0 0 12 18"><path d="M7 0 0 10h5l-1 8 8-11H7Z" /></svg>)}
        </span>
      )}
      {active && <Timer deadline={deadline} budget={budget} mine={mine} />}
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

function Paused({ paused, seats, you, onResume, onLeave }) {
  const { t } = useLang();
  const left = useSecondsLeft(paused.until);
  useEffect(() => {
    if (left > 0) playSound('tick');
  }, [left]);
  if (paused.until) return <p className="hk-countdown" key={left} role="status">{left || ''}</p>;
  return (
    <div className="hk-veil">
      <div className="hk-result" role="dialog" aria-label={t('Paused')}>
        <h2>{t('Paused')}</h2>
        <p className="hk-note">{paused.by === you ? t('You paused the game. Take your time.') : t('{name} paused the game', { name: seats[paused.by].name })}</p>
        <button type="button" className="hk-btn hk-btn-main" onClick={onResume}>{t('Resume')}</button>
        <button type="button" className="hk-btn hk-btn-quiet" onClick={onLeave}>{t('Leave table')}</button>
      </div>
    </div>
  );
}

function ResetVote({ vote, seats, you, onAgree, onRefuse }) {
  const { t } = useLang();
  const left = useSecondsLeft(vote.endsAt);
  const mine = vote.by === you;
  const { name } = seats[1 - you];
  const title = mine ? t('Waiting for {name}', { name }) : t('{name} wants to reset this hand', { name });
  return (
    <div className="hk-veil">
      <div className="hk-result hk-vote" role="alertdialog" aria-label={title}>
        <h2>{title}</h2>
        <p className="hk-note">{mine ? t('{name} has to agree too.', { name }) : t('The cards are dealt again. The score stays.')}</p>
        {!mine && <button type="button" className="hk-btn hk-btn-main" onClick={onAgree}>{t('Reset')}</button>}
        <button type="button" className="hk-btn" onClick={onRefuse}>{mine ? t('Cancel') : t('Keep playing')}{left !== null && ` (${left})`}</button>
      </div>
    </div>
  );
}

const withEnd = (paused) => (paused?.vote ? { ...paused, endsAt: Date.now() + paused.msLeft } : paused);

export default function HokmTable({ socket, first, chat, online, onLeave }) {
  const { t } = useLang();
  const tableRef = useRef(null);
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
  const [budget, setBudget] = useState(null);
  const [deck, setDeck] = useState(first.deck);
  const [paused, setPaused] = useState(() => withEnd(first.paused));
  const [asking, setAsking] = useState(false);
  const [sheet, setSheet] = useState(null);
  const [pops, setPops] = useState([]);
  const [onMove, setOnMove] = useState(first.view.turn === first.view.you);

  const { you } = view;
  const friend = !seats[1 - you].isBot;
  const { unread, bubble } = useNews(chat, first.code, you, sheet === 'chat');
  const myTurn = !busy && !sent && !paused && view.turn === you;
  useTurnTitle(onMove && !paused, t('Your turn'));

  const send = useCallback((action) => {
    setSent(true);
    socket.emit('act', action);
  }, [socket]);

  const spend = (id) => {
    setSent(true);
    socket.emit('ability', { id });
  };

  latest.current = { view, myTurn, picked, send, t, seats, deck, paused };

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    let alive = true;
    let running = false;
    let effectTimer;
    let pauseTimer;
    let newest = first.view;
    let alertDue = isNewTurn(null, first.view, first.events);
    let stopped = Boolean(first.paused);
    const popTimers = new Set();

    const togglePick = (id) => setPicked((now) => {
      if (now.includes(id)) return now.filter((x) => x !== id);
      return now.length < 3 ? [...now, id] : now;
    });

    const alertTurn = () => {
      if (!alertDue || stopped) return;
      alertDue = false;
      playSound('turn');
      buzz(TURN_BUZZ);
    };
    const alertHidden = () => {
      if (document.hidden) alertTurn();
    };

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
        effectTimer = setTimeout(() => setEffect(null), e.kot ? 1800 : 1700);
        if (e.t === 'hakem') setView((v) => ({ ...v, hakem: e.p }));
        if (e.t === 'trump') setView((v) => ({ ...v, trump: e.suit }));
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
        const backlog = queue.current.length > 3;
        const update = backlog ? queue.current.at(-1) : queue.current.shift();
        if (backlog) queue.current = [];
        setBusy(true);
        setPicked([]);
        setSeats(update.seats);
        const { events, view: next } = update;
        if (events[0]?.reset) setToast(latest.current.t('The hand starts again'));
        if (events[0]?.auto) {
          setToast(events[0].p === next.you
            ? latest.current.t('Time ran out, so the game picked for you')
            : latest.current.t('{name} ran out of time', { name: update.seats[events[0].p].name }));
        }
        if (events.some((e) => e.t === 'shuffle')) setView((v) => ({ ...v, phase: 'intro', turn: null, trump: null, tricks: [0, 0], result: null }));
        else setView((v) => ({ ...v, turn: next.turn, phase: v.phase === next.phase ? v.phase : 'moving' }));
        setDeadline(update.deadline);
        setBudget(update.budget);
        changeDeck(update.deck);
        await scene.play(backlog ? [] : events, next);
        if (!alive) return;
        setView(next);
        setSent(false);
        setBusy(false);
        const mine = next.turn === next.you;
        scene.setLegal(mine && next.phase === 'play' ? next.legal : null);
        if (mine && queue.current.length === 0) alertTurn();
      }
      running = false;
    };

    const stamped = (update) => ({ ...update, deadline: update.msLeft === null ? null : Date.now() + update.msLeft });
    queue.current = queue.current.map(stamped);
    const onUpdate = (update) => {
      setPaused((now) => (update.paused ? withEnd(update.paused) : now?.until ? now : null));
      if (update.paused) stopped = true;
      else if (!latest.current.paused?.until) stopped = false;
      alertDue = isNewTurn(newest, update.view, update.events) || (alertDue && update.view.turn === update.view.you);
      newest = update.view;
      setOnMove(newest.turn === newest.you);
      alertHidden();
      queue.current.push(stamped(update));
      if (scene.ready) run();
    };
    const onRejected = ({ error, ...update }) => {
      setToast(latest.current.t(error));
      onUpdate(update);
    };
    const onSeats = (data) => setSeats(data.seats);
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
      if (latest.current.paused?.vote) setToast(latest.current.t('No reset. The hand goes on.'));
      setPaused({ until: Date.now() + waitMs });
      clearTimeout(pauseTimer);
      pauseTimer = setTimeout(() => {
        setPaused(null);
        stopped = false;
        if (document.hidden || !running) alertTurn();
      }, waitMs);
    };
    const onDeck = ({ deck: id, by }) => {
      const { seats: now, view: { you: me }, t: say } = latest.current;
      if (changeDeck(id) && by !== me) setToast(say('{name} changed the cards', { name: now[by].name }));
    };
    const onEmote = ({ p, id }) => {
      const key = `${Date.now()}-${Math.random()}`;
      setPops((list) => [...list.filter((x) => x.p !== p), { key, p, id }]);
      playSound('pop');
      const timer = setTimeout(() => {
        popTimers.delete(timer);
        setPops((list) => list.filter((x) => x.key !== key));
      }, 3400);
      popTimers.add(timer);
    };
    const onChat = ({ p }) => {
      if (p !== first.view.you) playSound('pop');
    };
    const onNotice = ({ text }) => setToast(latest.current.t(text));
    socket.on('update', onUpdate);
    socket.on('rejected', onRejected);
    socket.on('seats', onSeats);
    socket.on('notice', onNotice);
    socket.on('paused', onPaused);
    socket.on('resumed', onResumed);
    socket.on('deck', onDeck);
    socket.on('emote', onEmote);
    socket.on('chat', onChat);
    document.addEventListener('visibilitychange', alertHidden);
    alertHidden();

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
      clearTimeout(pauseTimer);
      popTimers.forEach(clearTimeout);
      document.removeEventListener('visibilitychange', alertHidden);
      socket.off('paused', onPaused);
      socket.off('resumed', onResumed);
      socket.off('deck', onDeck);
      socket.off('emote', onEmote);
      socket.off('chat', onChat);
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

  const pickDeck = (id) => {
    saveDeck(id);
    setSheet(null);
    socket.emit('deck', { deck: id });
  };

  const sendEmote = (id) => {
    setSheet(null);
    socket.emit('emote', { id });
  };

  let prompt = null;
  if (!busy && !paused && view.turn !== null && !myTurn && !sent) {
    const waits = {
      keep: '{name} is choosing 3 cards', trump: '{name} is choosing hokm', draw: '{name} is at the deck', play: "{name}'s turn",
    };
    prompt = t(waits[view.phase], { name: seats[1 - you].name });
  }

  let playPrompt = view.trick.length > 0 ? t('Your turn. Beat it if you can') : t('Your turn. Lead a card');
  if (view.hand[0] && !view.hand[0].rank) playPrompt = t('Fog! Pick a card blind');

  const effectText = (e) => {
    if (e.t === 'hand') {
      return e.winner === you ? t('Kot! +{n} points', { n: e.points }) : t('Kot! +{n} for {name}', { n: e.points, name: seats[e.winner].name });
    }
    if (e.t === 'weak') {
      if (e.weak.length === 2) return t('No card above 10 for either of you. New cards!');
      return e.weak[0] === you ? t('You have no card above 10. New cards!') : t('{name} has no card above 10. New cards!', { name: seats[1 - you].name });
    }
    if (e.t === 'trump') return t('{suit} is hokm', { suit: t(SUIT_NAMES[e.suit]) });
    const mine = e.p === you;
    const { name } = seats[e.p];
    if (e.t === 'hakem') return mine ? t('You are hakem') : t('{name} is hakem', { name });
    return mine ? t(ABILITY_NAMES[e.id]) : t('{name}: {ability}', { name, ability: t(ABILITY_NAMES[e.id]) });
  };

  return (
    <div className="hk-table" ref={tableRef} onPointerDown={unlockSound}>
      <canvas ref={canvasRef} className="hk-canvas" aria-hidden="true" />

      <div className="hk-top">
        <button type="button" className="hk-icon" onClick={() => setLeaving(true)} aria-label={t('Leave table')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7" /></svg>
        </button>
        <p className="hk-scores" aria-label={t('Score {a} to {b}, first to {n}', { a: view.scores[you], b: view.scores[1 - you], n: view.target })}>
          <span>{t('You')}</span><b>{view.scores[you]}</b><i>/{view.target}</i><b>{view.scores[1 - you]}</b><span>{seats[1 - you].name}</span>
        </p>
        <button type="button" className="hk-icon hk-icon-sound" onClick={toggleSound} aria-pressed={quiet} aria-label={quiet ? t('Turn sound on') : t('Turn sound off')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9Z" />{quiet ? <path d="m17 9 5 6m0-6-5 6" /> : <path d="M17 9a4 4 0 0 1 0 6m2.5-9a8 8 0 0 1 0 12" />}</svg>
        </button>
        <button type="button" className="hk-icon" disabled={Boolean(paused) || view.phase === 'matchOver'} onClick={() => socket.emit('pause')} aria-label={t('Pause')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 5.5v13m7-13v13" /></svg>
        </button>
      </div>

      <Plate seat={seats[1 - you]} view={view} p={1 - you} active={view.turn === 1 - you} deadline={deadline} budget={budget} />
      <Plate seat={seats[you]} view={view} p={you} active={view.turn === you} deadline={deadline} budget={budget} mine />

      {view.trump && (
        <div className="hk-trump" key={view.trump}>
          <SuitIcon suit={view.trump} />
          <span>{t('hokm')}</span>
        </div>
      )}
      {view.phase === 'draw' && <p className="hk-stock">{t('{n} left', { n: view.stock + 1 })}</p>}

      {view.abilities?.length > 0 && view.phase !== 'intro' && !view.result && (
        <div className="hk-powers" role="group" aria-label={t('Abilities')}>
          {view.abilities.map((a) => (
            <button key={a.id} type="button" className={a.used ? 'hk-spent' : ''} disabled={!myTurn || !a.ready} title={t(ABILITY_NOTES[a.id])} onClick={() => spend(a.id)}>
              <AbilityIcon id={a.id} />
              <span>{t(ABILITY_NAMES[a.id])}</span>
            </button>
          ))}
        </div>
      )}

      <button
        type="button"
        className="hk-icon hk-reset"
        disabled={Boolean(paused) || view.phase === 'intro' || Boolean(view.result) || (friend && seats[1 - you].away)}
        onClick={() => setAsking(true)}
        aria-label={t('Reset this hand')}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 5v5h5M5 10a8 8 0 1 1-.6 5" /></svg>
      </button>

      <div className="hk-tools">
        {friend && (
          <button type="button" className="hk-icon" aria-expanded={sheet === 'chat'} onClick={() => setSheet(sheet === 'chat' ? null : 'chat')} aria-label={unread ? t('Chat, {n} new', { n: unread }) : t('Chat')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4c5 0 9 3.2 9 7.4s-4 7.4-9 7.4a11 11 0 0 1-3-.4L4.6 20.5l.9-3.7C4 15.4 3 13.5 3 11.4 3 7.2 7 4 12 4Z" /></svg>
            {unread > 0 && <b className="hk-unread">{unread > 99 ? '99+' : unread}</b>}
          </button>
        )}
        <button type="button" className="hk-icon" aria-expanded={sheet === 'deck'} onClick={() => setSheet(sheet === 'deck' ? null : 'deck')} aria-label={t('Change the cards')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9.5" y="4" width="10" height="14.5" rx="2" /><path d="M6.5 7.5 4.8 8a1.6 1.6 0 0 0-1 2l3 9.4a1.6 1.6 0 0 0 2 1l3-.9" /></svg>
        </button>
        <button type="button" className="hk-icon" aria-expanded={sheet === 'emotes'} onClick={() => setSheet(sheet === 'emotes' ? null : 'emotes')} aria-label={t('Emotes')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5a4.2 4.2 0 0 0 7 0M9 9.5v.1m6-.1v.1" /></svg>
        </button>
      </div>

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
          <p className="hk-prompt" role="status">{playPrompt}</p>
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

      {effect && (effect.t !== 'hand' || effect.kot) && (
        <div className={`hk-effect ${effect.kot ? 'hk-kot' : ''} ${effect.t === 'weak' ? 'hk-weak' : ''}`} key={effect.key} role="status">
          {effect.t === 'trump' && <SuitIcon suit={effect.suit} />}
          <strong>
            {effect.t === 'power' && <AbilityIcon id={effect.id} />}
            {effectText(effect)}
          </strong>
        </div>
      )}
      {pops.map(({ key, p, id }) => <EmotePop key={key} id={id} mine={p === you} name={seats[p].name} />)}
      {friend && bubble && <ChatBubble key={bubble.id} message={bubble} name={seats[1 - you].name} aside={Boolean(view.abilities?.length)} onOpen={() => setSheet('chat')} />}
      {friend && sheet === 'chat' && <ChatPanel chat={chat} seats={seats} you={you} tableRef={tableRef} onClose={() => setSheet(null)} />}
      {sheet && sheet !== 'chat' && <button type="button" className="hk-shade" onClick={() => setSheet(null)} aria-label={t('Close')} />}
      {sheet && sheet !== 'chat' && (
        <div className="hk-sheet">
          {sheet === 'emotes' ? <EmoteSheet onSend={sendEmote} /> : (
            <>
              <p className="hk-note">{t('Changes the cards for both of you.')}</p>
              <DeckPicker deck={deck} onPick={pickDeck} />
            </>
          )}
        </div>
      )}
      {toast && <p className="hk-toast" role="status">{toast}</p>}
      {!online && <p className="hk-toast hk-toast-warn" role="status">{t('Connection lost. Reconnecting...')}</p>}
      {!busy && view.result && (
        <Result view={view} seats={seats} deadline={deadline} onReady={() => socket.emit('ready')} onLeave={onLeave} />
      )}
      {paused?.vote && (
        <ResetVote vote={paused} seats={seats} you={you} onAgree={() => socket.emit('reset', { agree: true })} onRefuse={() => socket.emit('resume')} />
      )}
      {asking && !view.result && (
        <div className="hk-result hk-vote" role="dialog" aria-label={t('Reset this hand')}>
          <h2>{t('Reset this hand?')}</h2>
          <p className="hk-note">{t('The cards are dealt again. The score stays.')}</p>
          <button type="button" className="hk-btn hk-btn-main" onClick={() => { setAsking(false); socket.emit('reset'); }}>
            {friend ? t('Ask {name}', { name: seats[1 - you].name }) : t('Reset')}
          </button>
          <button type="button" className="hk-btn hk-btn-quiet" onClick={() => setAsking(false)}>{t('Keep playing')}</button>
        </div>
      )}
      {paused && !paused.vote && <Paused paused={paused} seats={seats} you={you} onResume={() => socket.emit('resume')} onLeave={() => setLeaving(true)} />}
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
