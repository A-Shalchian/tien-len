import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { playSound, unlockSound, isMuted, setMuted, buzz } from '../hokm/sound.js';
import { SUIT_NAMES } from '../hokm/cardArt.js';
import { EmoteSheet, EmotePop } from '../hokm/EmoteSheet.jsx';
import { ChatPanel, ChatBubble } from '../hokm/ChatPanel.jsx';
import { useNews } from '../table/useNews.js';
import { TURN_BUZZ, useTurnTitle } from '../utils/turnAlert.js';
import { TienLenScene } from './scene.js';
import { SORTS, SORT_IDS, canBeat, identify, playable } from './combos.js';
import { alertsMe, placesOf, readMessage } from './views.js';
import { placeName } from '../i18n/describe.js';
import { flyChips } from './chips.js';
import { NOTICE_MS } from './timing.js';
import { savedSort, saveCloth, saveDeck, saveSort } from './prefs.js';
import Moment, { MOMENT_STAYS } from './Moment.jsx';
import TvPanel, { TvIcon } from '../hokm/TvPanel.jsx';
import LookSheet from './LookSheet.jsx';
import { Ask, Paused, Plate, Result, ResetVote } from './panels.jsx';
import './sounds.js';

const EMOTE_MS = 3400;
const BACKLOG = 3;
const SORT_NAMES = { rank: 'Sorted by number', sets: 'Sorted by sets', suit: 'Sorted by suit' };
const PARTY = ['#ffd75e', '#e2ad52', '#c4281f', '#fff3cf', '#2f9e77'];

function whyNot(view, ids) {
  const cards = view.hand.filter((card) => ids.includes(card.id));
  if (cards.length !== ids.length || cards.length === 0) return 'Those cards are not in your hand';
  const combo = identify(cards);
  if (!combo) return 'Invalid combination';
  if (view.mustPlay3S && !ids.includes('3S')) return 'Must play 3♠ on your first play';
  return canBeat(combo, view.table && identify(view.table.cards)) ? null : 'Play does not beat the current cards on the table';
}

const withEnd = (paused) => (paused?.msLeft != null ? { ...paused, endsAt: Date.now() + paused.msLeft } : paused ?? null);

const chipSpot = (root) => (id) => {
  const box = root.getBoundingClientRect();
  const rect = root.querySelector(`[data-seat="${CSS.escape(id)}"] .tl-chips i`)?.getBoundingClientRect();
  return rect && [rect.left - box.left, rect.top - box.top];
};

const Icon = ({ children }) => <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;

export default function TienLenTable({ socket, feed, first, chat, online, onLeave }) {
  const { t, num } = useLang();
  const rootRef = useRef(null);
  const canvasRef = useRef(null);
  const coinsRef = useRef(null);
  const sceneRef = useRef(null);
  const latest = useRef({});
  const [view, setView] = useState(() => ({ ...readMessage(null, first.event, first.data).view, phase: 'intro', turn: null, finished: [], passed: [], result: null }));
  const [newest, setNewest] = useState(view);
  const [deadline, setDeadline] = useState(null);
  const [busy, setBusy] = useState(true);
  const [sent, setSent] = useState(false);
  const [picked, setPicked] = useState([]);
  const [sort, setSort] = useState(savedSort);
  const [deck, setDeck] = useState(view.deck);
  const [cloth, setCloth] = useState(view.cloth);
  const [moment, setMoment] = useState(null);
  const [gains, setGains] = useState(null);
  const [tv, setTv] = useState(first.data.tv ?? { count: 0, off: false });
  const [toast, setToast] = useState(null);
  const [paused, setPaused] = useState(null);
  const [nextAt, setNextAt] = useState(null);
  const [ready, setReady] = useState(false);
  const [stopped, setStopped] = useState(null);
  const [asking, setAsking] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [pops, setPops] = useState([]);
  const [quiet, setQuiet] = useState(isMuted);
  const [broken, setBroken] = useState(false);

  const { you, seats, players } = view;
  const places = useMemo(() => placesOf({ players, you }), [players, you]);
  const friend = Object.values(seats).some((s) => s.id !== you && !s.isBot);
  const { unread, bubble } = useNews(chat, view.code, you, sheet === 'chat');
  const idle = view.phase === 'play' && newest.seats[you]?.idle;
  const myTurn = !busy && !sent && !paused && !idle && view.turn === you;
  const myPlace = view.phase === 'play' ? view.finished.indexOf(you) + 1 : 0;
  const waitsForMe = newest.phase === 'play' && newest.turn === you && !newest.seats[you].idle;
  useTurnTitle(waitsForMe && !paused, t('Your turn'));

  const say = useCallback((text, ms = NOTICE_MS) => setToast({ text, ms, key: Math.random() }), []);

  const legal = useMemo(() => (myTurn ? playable(view.hand, view.table && identify(view.table.cards), view.mustPlay3S) : null), [myTurn, view]);
  const stuck = Boolean(legal) && legal.size === 0;

  const play = useCallback((ids) => {
    const now = latest.current;
    if (!now.myTurn) return false;
    const problem = whyNot(now.view, ids);
    if (problem) {
      say(now.t(problem));
      return false;
    }
    setSent(true);
    socket.emit('play-cards', { cardIds: ids });
    return true;
  }, [socket, say]);

  const pass = useCallback(() => {
    const now = latest.current;
    if (!now.myTurn || !now.view.table) return;
    setSent(true);
    setPicked([]);
    sceneRef.current?.setSelected([]);
    socket.emit('pass');
  }, [socket]);

  latest.current = { view, myTurn, picked, t, seats, paused, friend };

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), toast.ms);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    let alive = true;
    let running = false;
    let known = null;
    let halted = false;
    let alertDue = false;
    let pauseTimer;
    let watched = first.data.tv ?? { count: 0, off: false };
    let momentTimer;
    const queue = [];
    const popTimers = new Set();
    const tell = (text, vars, ms) => say(latest.current.t(text, vars), ms);

    const alertTurn = () => {
      if (!alertDue || halted) return;
      alertDue = false;
      playSound('turn');
      buzz(TURN_BUZZ);
    };
    const alertHidden = () => {
      if (document.hidden) alertTurn();
    };

    const scene = new TienLenScene(canvasRef.current, {
      onSelect: setPicked,
      canDrag: () => latest.current.myTurn,
      onLift: (id) => {
        const now = latest.current;
        let ids = now.picked.includes(id) ? now.picked : [...now.picked, id];
        if (!now.picked.includes(id) && whyNot(now.view, ids)) ids = [id];
        setPicked(ids);
        return ids;
      },
      onPlay: play,
      onMoment: (next) => {
        clearTimeout(momentTimer);
        setMoment({ ...next, key: Math.random() });
        momentTimer = setTimeout(() => setMoment(null), MOMENT_STAYS[next.t] ?? 1650);
        if (next.t === 'place') setView((v) => (v.finished.includes(next.p) ? v : { ...v, finished: [...v.finished, next.p] }));
      },
      onChips: async (chips) => {
        const flying = flyChips(coinsRef.current, chipSpot(rootRef.current), chips, scene.calm);
        setTimeout(() => {
          if (!alive) return;
          setGains(chips);
          setView((v) => ({ ...v, balances: known.balances }));
        }, 480);
        await flying;
      },
    }, { deck: view.deck, cloth: view.cloth, sort: savedSort() });
    sceneRef.current = scene;

    const look = { deck: view.deck, cloth: view.cloth };
    const changeLook = (name, id) => {
      if (!id || look[name] === id) return false;
      look[name] = id;
      if (name === 'deck') {
        setDeck(id);
        scene.setDeck(id);
      } else {
        setCloth(id);
        scene.setCloth(id);
      }
      return true;
    };

    const show = async (step, events) => {
      const { view: next } = step;
      const deal = events.some((e) => e.t === 'deal');
      setBusy(true);
      setDeadline(step.deadline);
      if (deal) {
        setPicked([]);
        setGains(null);
        setMoment(null);
        setReady(false);
        setNextAt(null);
        setAsking((now) => (now === 'reset' ? null : now));
        if (events[0].reset) tell('The hand starts again');
        setView({ ...next, phase: 'intro', turn: null });
      } else if (next.phase === 'over') {
        setAsking((now) => (now === 'reset' ? null : now));
        setView((v) => ({ ...v, phase: 'ending', turn: null, passed: [], counts: next.counts, seats: next.seats }));
      } else setView((v) => ({ ...next, turn: null, finished: v.finished, passed: events.some((e) => e.t === 'clear') ? [] : next.passed }));
      await scene.play(events, next);
      if (!alive) return;
      setPicked((now) => {
        const kept = now.filter((id) => next.phase === 'play' && next.hand.some((card) => card.id === id));
        if (kept.length !== scene.selected.size) scene.setSelected(kept);
        return kept.length === now.length ? now : kept;
      });
      setView(next);
      setSent(false);
      setBusy(false);
      setNextAt(step.nextAt ?? null);
      setReady(Boolean(step.ready));
      if (next.phase === 'over') {
        const winner = next.result.data.instantWin || next.result.data.order[0];
        if (winner === next.you && events.length > 0) {
          playSound('win');
          for (const side of [-1, 0, 1]) scene.burst(scene.tableAt(scene.w * (0.5 + side * 0.3), scene.h * 0.35).setZ(1), PARTY, 60, 4);
        } else if (events.length > 0 && (next.result.data.instantWin || next.result.data.order.at(-1) === next.you)) playSound('lose');
      }
    };

    const run = async () => {
      if (running) return;
      running = true;
      while (alive && queue.length > 0) {
        const late = queue.length > BACKLOG;
        const step = late ? queue.at(-1) : queue.shift();
        if (late) queue.length = 0;
        await show(step, late ? [] : step.events);
        if (alive && queue.length === 0) alertTurn();
      }
      running = false;
    };

    const onStep = (step, at) => {
      const before = known;
      known = step.view;
      setNewest(known);
      const { timer } = step;
      if (timer && 'paused' in timer) {
        halted = Boolean(timer.paused);
        setPaused((now) => (timer.paused ? withEnd(timer.paused) : now?.until ? now : null));
      }
      if (alertsMe(before, known, step.events)) alertDue = true;
      else if (known.turn !== known.you) alertDue = false;
      alertHidden();
      changeLook('deck', known.deck);
      changeLook('cloth', known.cloth);
      queue.push({
        ...step,
        deadline: timer?.turnMsLeft != null ? at + timer.turnMsLeft : null,
        nextAt: step.nextHandMs != null ? at + step.nextHandMs : null,
      });
      if (scene.ready) run();
    };

    const takeTv = (now) => {
      if (now.off !== watched.off) tell(now.off ? 'Watching is off for this table' : 'Screens can watch this table');
      else if (now.count > watched.count) tell('A TV is watching');
      watched = now;
      setTv(now);
    };

    const handlers = {
      tv: takeTv,
      paused: (data) => {
        halted = true;
        clearTimeout(pauseTimer);
        for (const step of queue) Object.assign(step, { deadline: null, nextAt: null });
        setPaused(withEnd(data));
        setAsking(null);
        if (data.vote) document.activeElement?.blur();
        setDeadline(null);
        setNextAt(null);
        setSheet((now) => (now === 'chat' ? now : null));
        playSound('pop');
      },
      unpaused: ({ waitMs, vote, nextHandMs, turnMsLeft }) => {
        const deadlineAt = turnMsLeft != null ? Date.now() + turnMsLeft : null;
        const startsAt = nextHandMs != null ? Date.now() + nextHandMs : null;
        const last = queue.at(-1);
        if (last) Object.assign(last, { deadline: deadlineAt, nextAt: startsAt });
        else {
          setDeadline(deadlineAt);
          setNextAt(startsAt);
        }
        if (vote) tell('No reset. The hand goes on.');
        setPaused({ until: Date.now() + waitMs });
        clearTimeout(pauseTimer);
        pauseTimer = setTimeout(() => {
          setPaused(null);
          halted = false;
          if (document.hidden || !running) alertTurn();
        }, waitMs);
      },
      agreed: ({ agreed }) => setPaused((now) => (now?.vote ? { ...now, agreed } : now)),
      notice: ({ text }) => tell(text),
      deck: ({ deck: id, by, name }) => {
        if (changeLook('deck', id) && by !== known?.you) tell('{name} changed the cards', { name });
      },
      cloth: ({ cloth: id, by, name }) => {
        if (changeLook('cloth', id) && by !== known?.you) tell('{name} changed the table cloth', { name });
      },
      emote: ({ from, emoteId }) => {
        const key = Math.random();
        setPops((list) => [...list.filter((x) => x.p !== from), { key, p: from, id: emoteId }]);
        playSound('pop');
        const timer = setTimeout(() => {
          popTimers.delete(timer);
          setPops((list) => list.filter((x) => x.key !== key));
        }, EMOTE_MS);
        popTimers.add(timer);
      },
      chat: ({ p }) => {
        if (p !== known?.you) playSound('pop');
      },
      'invalid-play': ({ reason }) => {
        setSent(false);
        scene.layoutHand();
        tell(reason);
      },
      'turn-timeout': ({ playerId, nickname, action }) => {
        if (playerId !== known?.you) tell('{name} ran out of time', { name: nickname });
        else tell(action === 'pass' ? "Time's up. You passed." : "Time's up. Your lowest card was played.");
      },
      'player-away': ({ nickname, left }) => tell(left ? '{name} left. A bot is finishing their hand.' : "{name} lost connection. A bot plays until they're back.", { name: nickname }, 3500),
      'player-back': ({ nickname }) => tell('{name} is back', { name: nickname }),
      'player-kicked': ({ nickname }) => tell('{name} was removed (not enough chips)', { name: nickname }, 3500),
      'bought-in': ({ players: ids }) => {
        const names = ids.filter((id) => id !== known?.you).map((id) => known?.seats[id]?.name).filter(Boolean);
        if (ids.includes(known?.you)) tell('You bought back in with 1,000 chips', undefined, 3500);
        else tell('{name} bought back in with 1,000 chips', { name: names.join(', ') }, 3500);
      },
      'waiting-for-opponent': () => setReady(true),
      'next-hand-timer': ({ nextHandMs }) => {
        const at = Date.now() + nextHandMs;
        const last = queue.at(-1);
        if (last) last.nextAt = at;
        else setNextAt(at);
      },
      'server-update': ({ reason }) => tell(reason, undefined, 6000),
      'kicked-low-balance': (data) => setStopped({ poor: true, ...data }),
      'game-over-insufficient': (data) => setStopped(data),
      back: () => setAsking((now) => (now === 'leave' ? null : 'leave')),
    };

    const unlisten = feed.listen(({ event, data, at }) => {
      if (data.tv) takeTv(data.tv);
      const step = readMessage(known, event, data);
      if (step) onStep(step, at);
      else handlers[event]?.(data);
    });
    document.addEventListener('visibilitychange', alertHidden);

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
      unlisten();
      clearTimeout(pauseTimer);
      clearTimeout(momentTimer);
      popTimers.forEach(clearTimeout);
      document.removeEventListener('visibilitychange', alertHidden);
      scene.dispose();
    };
  }, [socket, feed]);

  useEffect(() => {
    if (sceneRef.current?.ready) sceneRef.current.setLegal(view.table || view.mustPlay3S ? legal : null);
  }, [legal, view.table, view.mustPlay3S]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.('input, textarea, button, a, [role="dialog"]') || e.ctrlKey || e.metaKey || e.altKey) return;
      const now = latest.current;
      if (e.key === 'Enter') play(now.picked);
      else if (e.key === ' ') pass();
      else if (e.key === 'Escape') {
        setSheet(null);
        choose([]);
      } else if (/^\d$/.test(e.key)) {
        const card = sceneRef.current?.lists.mine[(Number(e.key) + 9) % 10];
        if (card?.face?.rank) toggle(card.face.id);
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [play, pass]);

  const choose = (ids) => {
    latest.current.picked = ids;
    setPicked(ids);
    sceneRef.current?.setSelected(ids);
  };

  const toggle = (id) => {
    const now = latest.current.picked;
    playSound('flick');
    choose(now.includes(id) ? now.filter((x) => x !== id) : [...now, id]);
  };

  const changeSort = () => {
    const next = SORT_IDS[(SORT_IDS.indexOf(sort) + 1) % SORT_IDS.length];
    setSort(next);
    saveSort(next);
    sceneRef.current?.setSort(next);
    say(t(SORT_NAMES[next]), 1200);
  };

  const toggleSound = () => {
    setMuted(!quiet);
    setQuiet(!quiet);
    unlockSound();
  };

  const pickLook = (name, id) => {
    (name === 'deck' ? saveDeck : saveCloth)(id);
    setSheet(null);
    socket.emit(name, { [name]: id });
  };

  const openSheet = (name) => setSheet((now) => (now === name ? null : name));
  const inPlay = view.phase === 'play' || view.phase === 'intro';
  const over = !busy && view.phase === 'over' && view.result;

  let prompt = null;
  if (!busy && !paused && !idle && view.phase === 'play') {
    if (myPlace) prompt = t('You finished {place}', { place: placeName(t, myPlace) });
    else if (view.turn !== you && seats[view.turn]) prompt = t("{name}'s turn", { name: seats[view.turn].name });
    else if (myTurn && view.mustPlay3S) prompt = t('Start with the 3♠');
    else if (stuck) prompt = t('Nothing beats that');
    else if (myTurn && !view.table) prompt = t('Your turn. Lead anything');
  }

  return (
    <div className={`hk-table tl-table tl-seats-${players.length} tl-cloth-${cloth}`} ref={rootRef} onPointerDown={unlockSound}>
      <canvas ref={canvasRef} className="hk-canvas" aria-hidden="true" />

      <div className="hk-top">
        <button type="button" className="hk-icon" onClick={() => setAsking('leave')} aria-label={t('Leave table')}><Icon><path d="M15 5 8 12l7 7" /></Icon></button>
        <p className="hk-scores tl-stake">
          <span>{view.ranked ? t('Quick Match') : view.code}</span><b>{num(view.stake)}</b><span>{t('per point')}</span>
        </p>
        <button type="button" className="hk-icon hk-icon-sound" onClick={toggleSound} aria-pressed={quiet} aria-label={quiet ? t('Turn sound on') : t('Turn sound off')}>
          <Icon><path d="M4 9v6h4l5 4V5L8 9Z" />{quiet ? <path d="m17 9 5 6m0-6-5 6" /> : <path d="M17 9a4 4 0 0 1 0 6m2.5-9a8 8 0 0 1 0 12" />}</Icon>
        </button>
        {!view.ranked && (
          <button type="button" className="hk-icon" disabled={Boolean(paused)} onClick={() => socket.emit('pause')} aria-label={t('Pause')}><Icon><path d="M8.5 5.5v13m7-13v13" /></Icon></button>
        )}
      </div>

      {players.map((id) => (
        <Plate key={id} seat={newest.seats[id] ?? seats[id]} view={view} place={places[id]} deadline={deadline} gain={gains?.[id]} showCount={view.phase === 'play'} />
      ))}

      <div className="tl-corner">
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
        {!view.ranked && (
          <button type="button" className="hk-icon" disabled={Boolean(paused) || view.phase !== 'play'} onClick={() => setAsking('reset')} aria-label={t('Reset this hand')}>
            <Icon><path d="M4.5 5v5h5M5 10a8 8 0 1 1-.6 5" /></Icon>
          </button>
        )}
      </div>

      <div className="hk-tools">
        {friend && (
          <button type="button" className="hk-icon" aria-expanded={sheet === 'chat'} onClick={() => openSheet('chat')} aria-label={unread ? t('Chat, {n} new', { n: unread }) : t('Chat')}>
            <Icon><path d="M12 4c5 0 9 3.2 9 7.4s-4 7.4-9 7.4a11 11 0 0 1-3-.4L4.6 20.5l.9-3.7C4 15.4 3 13.5 3 11.4 3 7.2 7 4 12 4Z" /></Icon>
            {unread > 0 && <b className="hk-unread">{num(unread > 99 ? '99+' : unread)}</b>}
          </button>
        )}
        <button type="button" className="hk-icon" aria-expanded={sheet === 'look'} onClick={() => openSheet('look')} aria-label={t('Change the cards and table')}>
          <Icon><rect x="9.5" y="4" width="10" height="14.5" rx="2" /><path d="M6.5 7.5 4.8 8a1.6 1.6 0 0 0-1 2l3 9.4a1.6 1.6 0 0 0 2 1l3-.9" /></Icon>
        </button>
        <button type="button" className="hk-icon" aria-expanded={sheet === 'emotes'} onClick={() => openSheet('emotes')} aria-label={t('Emotes')}>
          <Icon><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5a4.2 4.2 0 0 0 7 0M9 9.5v.1m6-.1v.1" /></Icon>
        </button>
      </div>

      {inPlay && (
        <div className={`tl-actions ${myTurn ? 'tl-mine' : ''}`}>
          {prompt && <p className="hk-prompt" role="status">{prompt}</p>}
          <div className="tl-buttons">
            {view.hand.length > 1 && view.phase === 'play' && (
              <button type="button" className="hk-icon tl-sort" onClick={changeSort} aria-label={t('Sort cards')}><Icon><path d="M8 5v14m0 0-3-3m3 3 3-3M16 19V5m0 0-3 3m3-3 3 3" /></Icon></button>
            )}
            {myTurn && (
              <>
                {view.table && <button type="button" className={`hk-btn ${stuck ? 'hk-btn-main' : ''}`} onClick={pass}>{t('Pass')}</button>}
                <button type="button" className={`hk-btn ${whyNot(view, picked) ? '' : 'hk-btn-main'}`} disabled={picked.length === 0} onClick={() => play(picked)}>
                  {picked.length > 0 ? t('Play ({n})', { n: picked.length }) : t('Play')}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {view.phase === 'play' && view.hand.length > 0 && (
        <div className="hk-hidden" role="group" aria-label={t('Your cards')}>
          {SORTS[sort](view.hand).map((card) => (
            <button key={card.id} type="button" aria-pressed={picked.includes(card.id)} onClick={() => toggle(card.id)}>
              {t('{rank} of {suit}', { rank: card.rank, suit: t(SUIT_NAMES[card.suit]) })}
            </button>
          ))}
        </div>
      )}

      <div className="tl-coins" ref={coinsRef} aria-hidden="true" />
      {moment && <Moment key={moment.key} moment={moment} seats={seats} you={you} />}
      {pops.map(({ key, p, id }) => seats[p] && <EmotePop key={key} id={id} place={places[p]} name={seats[p].name} />)}
      {friend && bubble && <ChatBubble key={bubble.id} message={bubble} name={seats[bubble.p]?.name ?? bubble.name} named={players.length > 2} onOpen={() => setSheet('chat')} />}
      {friend && sheet === 'chat' && <ChatPanel chat={chat} seats={seats} you={you} group tableRef={rootRef} onClose={() => setSheet(null)} />}
      {['look', 'emotes', 'tv'].includes(sheet) && (
        <>
          <button type="button" className="hk-shade" onClick={() => setSheet(null)} aria-label={t('Close')} />
          <div className="hk-sheet">
            {sheet === 'emotes' && <EmoteSheet game="tienlen" onSend={(emoteId) => { setSheet(null); socket.emit('emote', { emoteId }); }} />}
            {sheet === 'look' && <LookSheet deck={deck} cloth={cloth} onDeck={(id) => pickLook('deck', id)} onCloth={(id) => pickLook('cloth', id)} />}
            {sheet === 'tv' && <TvPanel code={view.code} tv={tv} onSwitch={(off) => socket.emit('tv', { off })} />}
          </div>
        </>
      )}

      {toast && <p className="hk-toast" key={toast.key} role="status">{toast.text}</p>}
      {!online && <p className="hk-toast hk-toast-warn" role="status">{t('Connection lost. Reconnecting...')}</p>}
      {idle && !paused && !stopped && (
        <Ask low title={t('Are you there?')} note={t('You missed 2 turns, so a bot is playing for you.')} yes={t("I'm back")} onYes={() => socket.emit('resume')} />
      )}
      {over && !stopped && (
        <Result view={view} nextAt={nextAt} ready={ready} onNext={() => { setReady(true); socket.emit('new-hand'); }} onLeave={() => setAsking('leave')} />
      )}
      {paused?.vote && !paused.until && (
        <ResetVote vote={paused} seats={newest.seats} you={you} onAgree={() => socket.emit('reset', { agree: true })} onRefuse={() => socket.emit('unpause')} />
      )}
      {paused && !paused.vote && <Paused paused={paused} you={you} onResume={() => socket.emit('unpause')} onLeave={() => setAsking('leave')} />}
      {asking === 'reset' && (
        <Ask
          low
          title={t('Reset this hand?')}
          note={t('The cards are dealt again. No chips move.')}
          yes={friend ? t('Ask the others') : t('Reset')}
          no={t('Keep playing')}
          onYes={() => { setAsking(null); socket.emit('reset'); }}
          onNo={() => setAsking(null)}
        />
      )}
      {asking === 'leave' && !stopped && (
        <Ask
          title={t('Leave this game?')}
          note={view.phase === 'over' ? null : view.ranked ? t('A bot finishes your hand and you keep the result') : t('A bot will play your cards.')}
          yes={t('Keep playing')}
          no={t('Leave table')}
          onYes={() => setAsking(null)}
          onNo={onLeave}
        />
      )}
      {stopped && (
        <Ask
          title={stopped.poor ? t('Insufficient Chips') : t('Game Over')}
          note={stopped.poor ? `${t('You need at least {needed} chips to continue.', { needed: stopped.needed })} ${t('Your balance: {balance} chips', { balance: stopped.balance })}` : t(stopped.reason)}
          yes={t('Back to Lobby')}
          onYes={onLeave}
        />
      )}
      {broken && (
        <Ask title={t('This browser cannot draw the table')} note={t('The table needs WebGL 2. Try another browser or turn on hardware acceleration.')} yes={t('Leave table')} onYes={onLeave} />
      )}
    </div>
  );
}
