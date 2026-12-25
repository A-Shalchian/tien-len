import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { HokmScene } from './scene.js';
import { TURN_MS } from './timing.js';
import { SUITS, SUIT_NAMES } from './cardArt.js';
import { playSound, unlockSound, isMuted, setMuted, buzz } from './sound.js';
import { hasMove, isNewTurn } from './turns.js';
import { teamOf, partnerOf } from './seats.js';
import { TURN_BUZZ, useTurnTitle } from '../utils/turnAlert.js';
import { signIn } from '../utils/api.js';
import SuitIcon from './SuitIcon.jsx';
import AbilityIcon, { ABILITY_NAMES } from './AbilityIcon.jsx';
import { AimPanel, DoubleBadge, NEEDS_CARDS, PickPanel, PowerButtons, whyNot } from './Powers.jsx';
import { EmoteSheet, EmotePop } from './EmoteSheet.jsx';
import DeckPicker from './DeckPicker.jsx';
import { ChatPanel, ChatBubble } from './ChatPanel.jsx';
import LayoutPanel from './LayoutPanel.jsx';
import TvPanel, { TvIcon } from './TvPanel.jsx';
import { Crown, Pips, drawClass, seatingOf } from './parts.jsx';
import { orderHand } from './layout.js';
import { placesIn, slideFrom } from './slide.js';
import { saveDeck, savedLayout, saveLayout } from './prefs.js';
import { Timer, useSecondsLeft } from '../table/Timer.jsx';
import { useNews } from '../table/useNews.js';

const cardName = (card, t) => (card.rank ? t('{rank} of {suit}', { rank: card.rank, suit: t(SUIT_NAMES[card.suit]) }) : t('Hidden card'));

const HokmBadge = ({ suit }) => {
  const { t } = useLang();
  return <span className="hk-trump hk-trump-mid" key={suit} role="img" aria-label={t('{suit} is hokm', { suit: t(SUIT_NAMES[suit]) })}><SuitIcon suit={suit} /></span>;
};

function TeamScore({ view, us, badge }) {
  const { t, num } = useLang();
  return (
    <p className="hk-scores hk-team-scores" aria-label={t('Score {a} to {b}, first to {n}', { a: view.scores[us], b: view.scores[1 - us], n: view.target })}>
      {[us, 1 - us].map((team) => (
        <Fragment key={team}>
          {team !== us && badge}
          <span className="hk-team">
            <span>{team === us ? t('Us') : t('Them')} <b>{num(view.scores[team])}</b><i>/{num(view.target)}</i></span>
            <Pips won={view.tricks[team]} />
          </span>
        </Fragment>
      ))}
    </p>
  );
}

function TeamReveal({ seats, you }) {
  const { t } = useLang();
  const them = you % 2 ? 0 : 1;
  return (
    <div className="hk-teams" role="status">
      <p><span>{t('You')}</span><i>+</i><span>{seats[partnerOf(you)].name}</span></p>
      <p><span>{seats[them].name}</span><i>+</i><span>{seats[partnerOf(them)].name}</span></p>
    </div>
  );
}

function Plate({ seat, view, p, place, partner, look, deadline, budget }) {
  const { t } = useLang();
  const mine = p === view.you;
  const active = view.turn === p;
  const teams = view.counts.length === 4;
  return (
    <div className={`hk-plate hk-plate-${place} ${active ? 'hk-active' : ''} ${look}`}>
      <span className="hk-name">
        {view.hakem === p && (
          <Crown />
        )}
        <span>{mine ? t('You') : seat.name}</span>
        {partner && <em className="hk-partner">{t('partner')}</em>}
        {seat.away && <em>{t('away')}</em>}
      </span>
      {!teams && <Pips won={view.tricks[p]} />}
      {!mine && view.theirAbilities > 0 && (
        <span className="hk-bolts" role="img" aria-label={t('{n} modifiers left', { n: view.theirAbilities })}>
          {Array.from({ length: view.theirAbilities }, (_, i) => <svg key={i} viewBox="0 0 12 18"><path d="M7 0 0 10h5l-1 8 8-11H7Z" /></svg>)}
        </span>
      )}
      {active && <Timer deadline={deadline} total={budget || TURN_MS} mine={mine} />}
    </div>
  );
}

function KeepLine({ replay, over }) {
  const { t } = useLang();
  if (replay.signedIn) return over && replay.id && <a className="hk-btn" href={`/hokm/replay/${replay.id}`} target="_blank" rel="noreferrer">{t('Watch the replay')}</a>;
  if (replay.signedIn !== false) return null;
  if (!over) return <p className="hk-note">{t('Sign in to keep replays of your matches.')}</p>;
  return <button type="button" className="hk-btn hk-btn-quiet" onClick={() => signIn().catch(() => {})}>{t('Sign in to keep replays')}</button>;
}

function Result({ view, seats, deadline, replay, onReady, onLeave }) {
  const { t, num } = useLang();
  const left = useSecondsLeft(deadline);
  const { result, scores, you } = view;
  const teams = seats.length === 4;
  const us = teamOf(you);
  const won = result.winner === us;
  const over = view.phase === 'matchOver';
  const them = teams ? t('{a} and {b}', { a: seats[1 - us].name, b: seats[partnerOf(1 - us)].name }) : seats[1 - you].name;
  let title = won ? (teams ? t('Your team won the hand') : t('You won the hand')) : t('{name} won the hand', { name: them });
  if (over) title = won ? (teams ? t('Your team won the match') : t('You won the match')) : t('{name} won the match', { name: them });
  else if (result.kot) title = won ? t('Kot! You swept them') : t('Kot! {name} swept you', { name: them });
  return (
    <div className={`hk-result ${won ? 'hk-result-won' : ''}`} role="dialog" aria-label={title}>
      <h2>{title}</h2>
      <p className="hk-score-line"><b>{num(scores[us])}</b><span>{t('first to {n}', { n: view.target })}</span><b>{num(scores[1 - us])}</b></p>
      <p className="hk-note">
        {t('Tricks {a} to {b}', { a: result.tricks[us], b: result.tricks[1 - us] })} · {t('+{n} points', { n: result.points })}
      </p>
      <button type="button" className="hk-btn hk-btn-main" disabled={seats[you].ready} onClick={onReady}>
        {seats[you].ready ? (teams ? t('Waiting for the others') : t('Waiting for {name}', { name: them })) : over ? t('Play again') : t('Next hand')}
        {left !== null && !over && ` (${num(left)})`}
      </button>
      <KeepLine replay={replay} over={over} />
      {over && <button type="button" className="hk-btn hk-btn-quiet" onClick={onLeave}>{t('Leave table')}</button>}
    </div>
  );
}

function Paused({ paused, seats, you, onResume, onLeave }) {
  const { t, num } = useLang();
  const { until, endsAt } = paused;
  const left = useSecondsLeft(until ?? endsAt);
  useEffect(() => {
    if (until && left > 0) playSound('tick');
  }, [until, left]);
  if (until) return <p className="hk-countdown" key={left} role="status">{left ? num(left) : ''}</p>;
  return (
    <div className="hk-veil">
      <div className="hk-result" role="dialog" aria-label={t('Paused')}>
        <h2>{t('Paused')}</h2>
        <p className="hk-note">{paused.by === you ? t(endsAt ? 'You paused the game.' : 'You paused the game. Take your time.') : t('{name} paused the game', { name: seats[paused.by].name })}</p>
        {left !== null && <p className="hk-note">{t('The game goes on in {n} seconds.', { n: left })}</p>}
        <button type="button" className="hk-btn hk-btn-main" onClick={onResume}>{t('Resume')}</button>
        <button type="button" className="hk-btn hk-btn-quiet" onClick={onLeave}>{t('Leave table')}</button>
      </div>
    </div>
  );
}

function ResetVote({ vote, seats, you, onAgree, onRefuse }) {
  const { t, num } = useLang();
  const left = useSecondsLeft(vote.endsAt);
  const teams = seats.length === 4;
  const mine = vote.agreed.includes(you);
  const { name } = seats[teams ? vote.by : 1 - you];
  const waitingFor = teams ? t('Waiting for the others') : t('Waiting for {name}', { name });
  const title = mine ? waitingFor : t('{name} wants to reset this hand', { name });
  const voters = seats.filter((s, p) => vote.agreed.includes(p) || (!s.isBot && !s.away)).length;
  const need = teams ? t('{n} of {m} agreed. Everyone has to.', { n: vote.agreed.length, m: voters }) : t('{name} has to agree too.', { name });
  return (
    <div className="hk-veil">
      <div className="hk-result hk-vote" role="alertdialog" aria-label={title}>
        <h2>{title}</h2>
        <p className="hk-note">{mine ? need : t('The cards are dealt again. The score stays.')}</p>
        {!mine && <button type="button" className="hk-btn hk-btn-main" onClick={onAgree}>{t('Reset')}</button>}
        <button type="button" className="hk-btn" onClick={onRefuse}>{mine ? t('Cancel') : t('Keep playing')}{left !== null && ` (${num(left)})`}</button>
      </div>
    </div>
  );
}

const withEnd = (paused) => (paused?.msLeft != null ? { ...paused, endsAt: Date.now() + paused.msLeft } : paused);

const nearest = (a, b) => (Math.abs(a) < Math.abs(b) ? a : b);

export default function HokmTable({ socket, first, chat, online, onLeave }) {
  const { t, num } = useLang();
  const tableRef = useRef(null);
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const queue = useRef([first]);
  const latest = useRef({});
  const [view, setView] = useState({ ...first.view, phase: 'intro', turn: null, hakem: null, trump: null, tricks: [0, 0], result: null });
  const [seats, setSeats] = useState(first.seats);
  const [seating, setSeating] = useState(() => seatingOf(first.events));
  const [draw, setDraw] = useState(null);
  const platesAt = useRef(null);
  const [deadline, setDeadline] = useState(null);
  const [busy, setBusy] = useState(true);
  const [sent, setSent] = useState(false);
  const [picked, setPicked] = useState([]);
  const [aim, setAim] = useState(null);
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
  const [onMove, setOnMove] = useState(hasMove(first.view));
  const [layout, setLayout] = useState(savedLayout);
  const [replay, setReplay] = useState({ signedIn: first.signedIn, id: first.replay });
  const [tv, setTv] = useState(first.tv ?? { count: 0, off: false });
  const partsAt = useRef(null);

  const { you } = view;
  const teams = seats.length === 4;
  const us = teamOf(you);
  const others = seats.filter((_, p) => p !== you);
  const friend = others.some((s) => !s.isBot);
  const seatNow = (p) => seating?.[p] ?? p;
  const placeOf = (p) => (teams ? ['me', 'right', 'them', 'left'][(seatNow(p) - seatNow(you) + 4) % 4] : p === you ? 'me' : 'them');
  const { unread, bubble } = useNews(chat, first.code, you, sheet === 'chat');
  const myTurn = !busy && !sent && !paused && view.turn === you;
  useTurnTitle(onMove && !paused, t('Your turn'));

  const send = useCallback((action) => {
    setSent(true);
    socket.emit('act', action);
  }, [socket]);

  const spend = (choice) => {
    setSent(true);
    setAim(null);
    socket.emit('ability', choice);
  };

  const stopAiming = () => {
    setAim(null);
    setPicked([]);
  };

  const press = (ability) => {
    if (aim?.id === ability.id) stopAiming();
    else if (!myTurn || !ability.ready) setToast(t(whyNot(ability, view)));
    else if (NEEDS_CARDS[ability.id]) {
      setPicked([]);
      setAim({ id: ability.id, take: null });
    } else spend({ id: ability.id });
  };

  const finishAim = () => spend(aim.id === 'rescue' ? { id: aim.id, take: aim.take, give: picked[0] } : { id: aim.id, ids: picked });

  const pickModifiers = (ids) => {
    setSent(true);
    playSound('power');
    socket.emit('pick', { ids });
  };

  latest.current = { view, myTurn, picked, send, t, seats, deck, paused, aim, sent, tv };

  const changeLayout = (next) => {
    partsAt.current = placesIn(tableRef.current);
    setLayout(next);
    saveLayout(next);
    playSound('flick');
    sceneRef.current?.setHokmAt(next.cards);
  };

  useLayoutEffect(() => {
    if (partsAt.current) slideFrom(partsAt.current, tableRef.current);
    partsAt.current = null;
  }, [layout]);

  useLayoutEffect(() => {
    const before = platesAt.current;
    platesAt.current = null;
    if (!before || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    tableRef.current.querySelectorAll('.hk-plate').forEach((plate, p) => {
      const now = plate.getBoundingClientRect();
      const x = nearest(before[p].left - now.left, before[p].right - now.right);
      const y = before[p].top - now.top;
      if (Math.abs(x) + Math.abs(y) < 2) return;
      plate.animate([{ translate: `${x}px ${y}px`, zIndex: 1 }, { translate: `${x / 2}px ${y / 2}px`, scale: '1.12', zIndex: 1 }, { translate: '0 0', zIndex: 1 }], { duration: 750, easing: 'ease-in-out' });
    });
  }, [seating]);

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

    const togglePick = (id, most) => setPicked((now) => {
      if (now.includes(id)) return now.filter((x) => x !== id);
      if (now.length < most) return [...now, id];
      return most === 1 ? [id] : now;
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
        if (now.aim || now.view.phase === 'keep') {
          playSound('flick');
          togglePick(card.id, now.aim ? NEEDS_CARDS[now.aim.id] : 3);
        } else if (now.view.phase === 'play') {
          if (!now.view.legal.includes(card.id)) {
            setToast(now.t(now.view.locked.includes(card.id) ? 'That card is locked' : 'You have to follow suit'));
            return;
          }
          scene.setSelected([card.id]);
          now.send({ type: 'play', id: card.id });
        }
      },
      onSwipe: (down) => {
        const now = latest.current;
        if (now.myTurn && !now.aim && now.view.phase === 'draw') now.send({ type: 'draw', take: down });
      },
      onEffect: (e) => {
        clearTimeout(effectTimer);
        setEffect({ ...e, key: Date.now() });
        effectTimer = setTimeout(() => setEffect(null), e.kot ? 1800 : 1700);
        if (e.t === 'hakem') setView((v) => ({ ...v, hakem: e.p }));
        if (e.t === 'trump') setView((v) => ({ ...v, trump: e.suit }));
      },
      onDraw: (stage) => {
        setDraw(stage);
        if (stage !== 'seated') return;
        platesAt.current = [...tableRef.current.querySelectorAll('.hk-plate')].map((plate) => plate.getBoundingClientRect());
        setSeating(null);
      },
    }, first.deck, layout.cards);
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
        setAim(null);
        setSeats(update.seats);
        const { events, view: next } = update;
        const from = backlog ? null : seatingOf(events);
        setSeating(from);
        setDraw(null);
        if (from) {
          setPops([]);
          setView((v) => ({ ...v, you: next.you, hakem: null, scores: next.scores }));
        }
        if (events[0]?.t === 'picked' && latest.current.view.offers?.length > 0 && !latest.current.sent) {
          setToast(latest.current.t('Time ran out, so the game picked for you'));
        }
        if (events[0]?.reset) setToast(latest.current.t('The hand starts again'));
        if (events[0]?.auto) {
          setToast(events[0].p === next.you
            ? latest.current.t('Time ran out, so the game picked for you')
            : latest.current.t('{name} ran out of time', { name: update.seats[events[0].p].name }));
        }
        if (events.some((e) => e.t === 'shuffle')) setView((v) => ({ ...v, phase: 'intro', turn: null, trump: null, tricks: [0, 0], result: null, theirAbilities: 0, effects: [], double: false }));
        else setView((v) => ({ ...v, turn: next.turn, phase: v.phase === next.phase ? v.phase : 'moving' }));
        setDeadline(update.deadline);
        setBudget(update.budget);
        changeDeck(update.deck);
        await scene.play(backlog ? [] : events, next);
        if (!alive) return;
        setSeating(null);
        setDraw(null);
        setView(next);
        setSent(false);
        setBusy(false);
        scene.setLegal(next.turn === next.you && next.phase === 'play' ? next.legal : null);
        if (hasMove(next) && queue.current.length === 0) alertTurn();
      }
      running = false;
    };

    const stamped = (update) => ({ ...update, deadline: update.msLeft === null ? null : Date.now() + update.msLeft });
    queue.current = queue.current.map(stamped);
    const onUpdate = (update) => {
      if (update.tv) {
        screens = update.tv.count;
        setTv(update.tv);
      }
      if ('signedIn' in update) setReplay({ signedIn: update.signedIn, id: update.replay });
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
    const onRejected = ({ error, ...update }) => {
      setToast(latest.current.t(error));
      onUpdate(update);
    };
    const onReplay = ({ id }) => setReplay((now) => ({ ...now, id }));
    let screens = first.tv?.count ?? 0;
    const onTv = (now) => {
      if (now.count > screens) setToast(latest.current.t('A TV is watching'));
      if (now.off !== latest.current.tv.off) setToast(latest.current.t(now.off ? 'Watching is off for this table' : 'Screens can watch this table'));
      screens = now.count;
      setTv(now);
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
    const onAgreed = ({ agreed }) => setPaused((now) => (now?.vote ? { ...now, agreed } : now));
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
      if (p !== newest.you) playSound('pop');
    };
    const onNotice = ({ text }) => setToast(latest.current.t(text));
    socket.on('update', onUpdate);
    socket.on('rejected', onRejected);
    socket.on('seats', onSeats);
    socket.on('replay', onReplay);
    socket.on('tv', onTv);
    socket.on('notice', onNotice);
    socket.on('paused', onPaused);
    socket.on('resumed', onResumed);
    socket.on('agreed', onAgreed);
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
      socket.off('agreed', onAgreed);
      socket.off('deck', onDeck);
      socket.off('emote', onEmote);
      socket.off('chat', onChat);
      socket.off('update', onUpdate);
      socket.off('rejected', onRejected);
      socket.off('seats', onSeats);
      socket.off('replay', onReplay);
      socket.off('tv', onTv);
      socket.off('notice', onNotice);
      scene.dispose();
    };
  }, [socket]);

  useEffect(() => {
    if (sceneRef.current?.ready) sceneRef.current.setSelected(picked);
  }, [picked]);

  useEffect(() => {
    if (!busy && view.turn === you && view.phase === 'play') sceneRef.current?.setLegal(aim ? null : view.legal);
  }, [aim]);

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
    prompt = t(waits[view.phase], { name: seats[view.turn].name });
  }

  if (!busy && !paused && view.phase === 'pick' && view.offers.length === 0) prompt = t('Waiting for {name}', { name: seats[1 - you].name });
  const choosing = !busy && !sent && !paused && view.phase === 'pick' && view.offers.length > 0;
  const aiming = myTurn && aim;
  const needsMiddle = Boolean(choosing || aiming || (myTurn && view.phase === 'draw'));

  useEffect(() => {
    if (needsMiddle) setSheet((now) => (now === 'layout' ? null : now));
  }, [needsMiddle]);

  let playPrompt = view.trick.length > 0 ? t('Your turn. Beat it if you can') : t('Your turn. Lead a card');
  if (teams && view.trick.length > 0) playPrompt = t('Your turn');
  const fogged = view.effects?.some((e) => e.id === 'fog');
  if (fogged) playPrompt = t('Fog! Pick a card blind');

  const effectText = (e) => {
    if (e.t === 'hand') {
      if (e.winner === us) return t('Kot! +{n} points', { n: e.points });
      return t('Kot! +{n} for {name}', { n: e.points, name: teams ? t('Them') : seats[e.winner].name });
    }
    if (e.t === 'weak') {
      if (teams && e.weak.length > 1) return t('More than one hand has no card above 10. New cards!');
      if (e.weak.length === 2) return t('No card above 10 for either of you. New cards!');
      return e.weak[0] === you ? t('You have no card above 10. New cards!') : t('{name} has no card above 10. New cards!', { name: seats[e.weak[0]].name });
    }
    if (e.t === 'trump') return t('{suit} is hokm', { suit: t(SUIT_NAMES[e.suit]) });
    const mine = e.p === you;
    const { name } = seats[e.p];
    if (e.t === 'hakem') return mine ? t('You are hakem') : t('{name} is hakem', { name });
    return mine ? t(ABILITY_NAMES[e.id]) : t('{name}: {ability}', { name, ability: t(ABILITY_NAMES[e.id]) });
  };

  const badge = view.trump && layout.sign === 'middle' ? <HokmBadge key={view.trump} suit={view.trump} /> : null;
  const toolsLeft = layout.tools === 'left';
  const powersRight = view.chaos && layout.powers === 'right';
  const looks = [
    teams && 'hk-four', friend && 'hk-chatty', `hk-sign-${layout.sign}`, toolsLeft && 'hk-tools-left', view.chaos && `hk-powers-${layout.powers}`,
  ].filter(Boolean).join(' ');

  return (
    <div className={`hk-table ${looks}`} ref={tableRef} onPointerDown={unlockSound}>
      <canvas ref={canvasRef} className="hk-canvas" aria-hidden="true" />

      <div className="hk-top">
        <button type="button" className="hk-icon" onClick={() => setLeaving(true)} aria-label={t('Leave table')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7" /></svg>
        </button>
        {teams ? <TeamScore view={view} us={us} badge={badge} /> : <p className="hk-scores" aria-label={t('Score {a} to {b}, first to {n}', { a: view.scores[you], b: view.scores[1 - you], n: view.target })}>
          <span>{t('You')}</span><b>{num(view.scores[you])}</b><i>/{num(view.target)}</i>{badge}<b>{num(view.scores[1 - you])}</b><span>{seats[1 - you].name}</span>
        </p>}
        <button type="button" className="hk-icon hk-icon-sound" onClick={toggleSound} aria-pressed={quiet} aria-label={quiet ? t('Turn sound on') : t('Turn sound off')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9Z" />{quiet ? <path d="m17 9 5 6m0-6-5 6" /> : <path d="M17 9a4 4 0 0 1 0 6m2.5-9a8 8 0 0 1 0 12" />}</svg>
        </button>
        <button type="button" className="hk-icon" disabled={Boolean(paused) || view.phase === 'matchOver'} onClick={() => socket.emit('pause')} aria-label={t('Pause')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 5.5v13m7-13v13" /></svg>
        </button>
      </div>

      {seats.map((seat, p) => <Plate key={p} seat={seat} view={view} p={p} place={placeOf(p)} partner={teams && !seating && p === partnerOf(you)} look={drawClass(draw, view, p)} deadline={deadline} budget={budget} />)}
      {draw === 'mate' && <p className="hk-draw-note" role="status">{view.hakem === you ? t('The next ace is your partner') : t("The next ace is {name}'s partner", { name: seats[view.hakem].name })}</p>}
      {(draw === 'teams' || draw === 'seated') && <TeamReveal seats={seats} you={you} />}

      {view.trump && layout.sign !== 'middle' && (
        <div className="hk-trump" key={view.trump}>
          <SuitIcon suit={view.trump} />
          <span>{t('hokm')}</span>
        </div>
      )}
      {view.phase === 'draw' && <p className="hk-stock">{t('{n} left', { n: view.stock + 1 })}</p>}

      {view.abilities?.length > 0 && view.phase !== 'intro' && !view.result && (
        <PowerButtons view={view} myTurn={myTurn} aim={aim} onPress={press} />
      )}
      {!view.result && <DoubleBadge double={view.double} />}
      {fogged && <div className="hk-mist" aria-hidden="true" />}
      {choosing && (
        <PickPanel key={view.offers.join()} offers={view.offers} timer={<Timer deadline={deadline} total={budget || TURN_MS} mine />} onPick={pickModifiers} />
      )}

      <div className="hk-side">
        <button
          type="button"
          className="hk-icon"
          disabled={Boolean(paused) || view.phase === 'intro' || Boolean(view.result) || (!teams && friend && others[0].away)}
          onClick={() => setAsking(true)}
          aria-label={t('Reset this hand')}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 5v5h5M5 10a8 8 0 1 1-.6 5" /></svg>
        </button>
        <button
          type="button"
          className={`hk-icon hk-tv-button ${tv.count > 0 ? 'hk-tv-on' : ''}`}
          aria-expanded={sheet === 'tv'}
          onClick={() => setSheet(sheet === 'tv' ? null : 'tv')}
          aria-label={tv.count > 0 ? t('TV is watching. Screens: {n}', { n: tv.count }) : t('Watch on a TV')}
        >
          <TvIcon />
          {tv.count > 0 && <b>{num(tv.count)}</b>}
        </button>
      </div>

      <div className="hk-tools">
        {friend && (
          <button type="button" className="hk-icon" aria-expanded={sheet === 'chat'} onClick={() => setSheet(sheet === 'chat' ? null : 'chat')} aria-label={unread ? t('Chat, {n} new', { n: unread }) : t('Chat')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4c5 0 9 3.2 9 7.4s-4 7.4-9 7.4a11 11 0 0 1-3-.4L4.6 20.5l.9-3.7C4 15.4 3 13.5 3 11.4 3 7.2 7 4 12 4Z" /></svg>
            {unread > 0 && <b className="hk-unread">{num(unread > 99 ? '99+' : unread)}</b>}
          </button>
        )}
        <button type="button" className="hk-icon" aria-expanded={sheet === 'layout'} onClick={() => setSheet(sheet === 'layout' ? null : 'layout')} aria-label={t('Layout')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h7m5 0h4M4 17h3m5 0h8" /><circle cx="13.5" cy="7" r="2.5" /><circle cx="9.5" cy="17" r="2.5" /></svg>
        </button>
        <button type="button" className="hk-icon" aria-expanded={sheet === 'deck'} onClick={() => setSheet(sheet === 'deck' ? null : 'deck')} aria-label={t('Change the cards')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9.5" y="4" width="10" height="14.5" rx="2" /><path d="M6.5 7.5 4.8 8a1.6 1.6 0 0 0-1 2l3 9.4a1.6 1.6 0 0 0 2 1l3-.9" /></svg>
        </button>
        <button type="button" className="hk-icon" aria-expanded={sheet === 'emotes'} onClick={() => setSheet(sheet === 'emotes' ? null : 'emotes')} aria-label={t('Emotes')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5a4.2 4.2 0 0 0 7 0M9 9.5v.1m6-.1v.1" /></svg>
        </button>
      </div>

      <div className="hk-actions">
        {sheet === 'layout' && <LayoutPanel layout={layout} chaos={view.chaos} onChange={changeLayout} onClose={() => setSheet(null)} />}
        {prompt && <p className="hk-prompt" role="status">{prompt}</p>}
        {aiming && (
          <AimPanel aim={aim} thrown={view.thrown} picked={picked} onTake={(take) => setAim({ ...aim, take })} onUse={finishAim} onCancel={stopAiming} />
        )}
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
        {myTurn && !aiming && view.phase === 'draw' && view.drawn && (
          <div className="hk-choice" role="group" aria-label={cardName(view.drawn, t)}>
            <button type="button" className="hk-btn" onClick={() => send({ type: 'draw', take: false })}>{t('Throw')}</button>
            <button type="button" className="hk-btn hk-btn-main" onClick={() => send({ type: 'draw', take: true })}>{t('Take')}</button>
          </div>
        )}
        {myTurn && !aiming && view.phase === 'play' && (
          <p className="hk-prompt" role="status">{playPrompt}</p>
        )}
      </div>

      {myTurn && (aiming || view.phase === 'keep' || view.phase === 'play') && (
        <div className="hk-hidden" role="group" aria-label={t('Your cards')}>
          {orderHand(view.hand, view.trump, layout.cards).map((card) => (
            <button
              key={card.id}
              type="button"
              disabled={!aiming && view.phase === 'play' && !view.legal.includes(card.id)}
              aria-pressed={aiming || view.phase === 'keep' ? picked.includes(card.id) : undefined}
              onClick={() => sceneRef.current?.handlers.onTap(card)}
            >
              {cardName(card, t)}
            </button>
          ))}
        </div>
      )}

      {effect?.t === 'power' && <div key={`fx${effect.key}`} className={`hk-fx hk-fx-${effect.id} ${effect.p === you ? 'hk-fx-mine' : ''}`} aria-hidden="true" />}
      {effect && (effect.t !== 'hand' || effect.kot) && (
        <div className={`hk-effect ${effect.kot ? 'hk-kot' : ''} ${effect.t === 'weak' ? 'hk-weak' : ''} ${effect.t === 'power' ? `hk-cast ${effect.p === you ? '' : 'hk-cast-theirs'}` : ''}`} key={effect.key} role="status">
          {effect.t === 'trump' && <SuitIcon suit={effect.suit} />}
          <strong>
            {effect.t === 'power' && <AbilityIcon id={effect.id} />}
            {effectText(effect)}
          </strong>
        </div>
      )}
      {pops.map(({ key, p, id }) => <EmotePop key={key} id={id} place={placeOf(p)} name={seats[p].name} />)}
      {friend && bubble && <ChatBubble key={bubble.id} message={bubble} name={seats[bubble.p].name} named={teams} aside={powersRight || Boolean(view.abilities?.length)} onOpen={() => setSheet('chat')} />}
      {friend && sheet === 'chat' && <ChatPanel chat={chat} seats={seats} you={you} tableRef={tableRef} onClose={() => setSheet(null)} />}
      {['deck', 'emotes', 'tv'].includes(sheet) && <button type="button" className="hk-shade" onClick={() => setSheet(null)} aria-label={t('Close')} />}
      {sheet === 'tv' && <div className="hk-sheet"><TvPanel code={first.code} tv={tv} onSwitch={(off) => socket.emit('tv', { off })} /></div>}
      {(sheet === 'deck' || sheet === 'emotes') && (
        <div className="hk-sheet">
          {sheet === 'emotes' ? <EmoteSheet onSend={sendEmote} /> : (
            <>
              <p className="hk-note">{teams ? t('Changes the cards for everyone here.') : t('Changes the cards for both of you.')}</p>
              <DeckPicker deck={deck} onPick={pickDeck} />
            </>
          )}
        </div>
      )}
      {toast && <p className="hk-toast" role="status">{toast}</p>}
      {!online && <p className="hk-toast hk-toast-warn" role="status">{t('Connection lost. Reconnecting...')}</p>}
      {!busy && view.result && (
        <Result view={view} seats={seats} deadline={deadline} replay={replay} onReady={() => socket.emit('ready')} onLeave={onLeave} />
      )}
      {paused?.vote && (
        <ResetVote vote={paused} seats={seats} you={you} onAgree={() => socket.emit('reset', { agree: true })} onRefuse={() => socket.emit('resume')} />
      )}
      {asking && !view.result && (
        <div className="hk-result hk-vote" role="dialog" aria-label={t('Reset this hand')}>
          <h2>{t('Reset this hand?')}</h2>
          <p className="hk-note">{t('The cards are dealt again. The score stays.')}</p>
          <button type="button" className="hk-btn hk-btn-main" onClick={() => { setAsking(false); socket.emit('reset'); }}>
            {!friend ? t('Reset') : teams ? t('Ask the others') : t('Ask {name}', { name: others[0].name })}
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
