import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api, signIn } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import { SUIT_NAMES, SUIT_PATHS } from '../hokm/cardArt.js';
import { buzz, isMuted, playSound, setMuted, unlockSound } from '../hokm/sound.js';
import { CARDS, CELLS, COLUMNS, HOME, MAX_MOVES, SUITS, canMove, cardsAt, deal as dealOf, isWon, play, rankOf, readMoves, runLength, start, writeMoves } from './rules.js';
import { movesIn } from './solver.js';
import { bestPlace, nameOf, roomFor, tooMany } from './moves.js';
import { createHints } from './hints.js';
import { createTable } from './table.js';
import { fontsReady } from './faces.js';
import { saveDeck, savedDeck, saveGame } from './prefs.js';
import { Countdown, lasted, useTick } from './time.jsx';
import DeckSheet from './DeckSheet.jsx';
import './sounds.js';

export const DAILY_HINTS = 3;
const TOAST_MS = 3600;
const RESULT_MS = 2600;
const AUTO_GAP = 0.085;

function rebuild(deal, text) {
  const states = [start(deal).state];
  for (const move of readMoves(text)) states.push(play(states.at(-1), move).state);
  return states;
}

function Clock({ read, stopped }) {
  const { num } = useLang();
  useTick(!stopped);
  return <span className="sol-clock" role="timer">{num(lasted(read() / 1000))}</span>;
}

function Icon({ d }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
}

const ICONS = {
  back: 'M15 5l-7 7 7 7',
  undo: 'M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-4',
  hint: 'M9.5 18h5M10.5 21h3M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.2 1.1 2.2h5c0-1 .4-1.6 1.1-2.2A6 6 0 0 0 12 3Z',
  again: 'M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6',
  fresh: 'M12 5v14M5 12h14',
  cards: 'M4 7l8-3 5 13-8 3ZM15 6h5v13h-4',
  sound: 'M4 10v4h4l5 4V6L8 10ZM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11',
  quiet: 'M4 10v4h4l5 4V6L8 10ZM17 10l4 4M21 10l-4 4',
};

function Result({ game, sent, clock, moves, signedIn, onLeave, onNew, onSend }) {
  const { t, num, href } = useLang();
  const daily = game.kind === 'daily';
  const win = sent?.me?.win;
  const time = win && sent.counted ? win.seconds : Math.floor(clock / 1000);
  return (
    <div className="hk-result hk-result-won sol-won" role="dialog" aria-label={t('You won!')}>
      <h2>{t('You won!')}</h2>
      <p className="sol-numbers">
        <span><b>{num(lasted(time))}</b><small>{t('Time')}</small></span>
        <span><b>{num(moves)}</b><small>{t('Moves')}</small></span>
        {win?.place && <span><b>{num(win.place)}</b><small>{t('Place today')}</small></span>}
      </p>
      {game.counts && !sent && <p className="hk-note" role="status">{t('Checking your win...')}</p>}
      {sent?.error && <p className="hk-note" role="alert">{t(sent.error)}</p>}
      {sent?.offline && <button type="button" className="hk-btn hk-btn-main" onClick={onSend}>{t('Send it again')}</button>}
      {sent?.me?.streak > 1 && <p className="hk-note">{t('{n} days in a row', { n: sent.me.streak })}</p>}
      {daily && !game.counts && signedIn && <p className="hk-note">{t('Only your first win of the day counts.')}</p>}
      {daily && <p className="hk-note">{t('Next deal in')} <b dir="ltr"><Countdown endsAt={game.endsAt} /></b></p>}
      {signedIn && <button type="button" className={`hk-btn ${daily ? '' : 'hk-btn-main'}`} onClick={() => onNew('new')}>{t('Play a random deal')}</button>}
      {!signedIn && daily && <button type="button" className="hk-btn hk-btn-main" onClick={() => signIn(href('/solitaire'))}>{t('Sign in to count this win')}</button>}
      <button type="button" className={`hk-btn ${daily && signedIn ? 'hk-btn-main' : 'hk-btn-quiet'}`} onClick={onLeave}>{daily ? t('See the leaderboard') : t('Done')}</button>
    </div>
  );
}

export default function SolitaireTable({ game, signedIn, onLeave, onNew }) {
  const { t, num } = useLang();
  const [states, setStates] = useState(() => rebuild(game.deal, game.moves));
  const [hints, setHints] = useState(game.hints);
  const [deck, setDeck] = useState(savedDeck);
  const [quiet, setQuiet] = useState(false);
  const [sheet, setSheet] = useState(null);
  const [toast, setToast] = useState(null);
  const [said, setSaid] = useState('');
  const [thinking, setThinking] = useState(false);
  const [shown, setShown] = useState(false);
  const [sent, setSent] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [picked, setPicked] = useState(null);
  const [asking, setAsking] = useState(false);

  const stageRef = useRef(null);
  const cardsRef = useRef([]);
  const slotsRef = useRef([]);
  const markerRef = useRef(null);
  const cursorRef = useRef(null);
  const trailRef = useRef(null);
  const table = useRef(null);
  const live = useRef({ game, states, moves: readMoves(game.moves), playedMs: game.playedMs, hints: game.hints, won: false, endedMs: null });
  const actions = useRef({});
  const toastTimer = useRef(0);
  const resultTimer = useRef(0);
  const hintsMaker = useMemo(createHints, []);

  const state = states.at(-1);
  const won = isWon(state);
  const stuck = useMemo(() => !won && movesIn(state).length === 0, [state, won]);
  const daily = game.kind === 'daily';
  const hintsLeft = daily ? Math.max(0, DAILY_HINTS - hints) : null;

  const tell = useCallback((text) => {
    clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);

  const cardName = useCallback((card) => {
    const { rank, suit } = nameOf(card);
    return t('{rank} of {suit}', { rank, suit: t(SUIT_NAMES[suit]) });
  }, [t]);

  const readClock = useCallback(() => {
    const now = live.current;
    if (now.endedMs !== null) return now.endedMs;
    return now.game.startedAt ? Date.now() - now.game.startedAt : now.playedMs;
  }, []);

  const keep = useCallback(() => {
    const now = live.current;
    const { key, counts, startedAt, endsAt, ...rest } = now.game;
    saveGame({ ...rest, moves: writeMoves(now.moves), hints: now.hints, playedMs: now.playedMs, won: now.won });
  }, []);

  const send = useCallback(async () => {
    const now = live.current;
    if (!now.game.counts) return;
    setSent(null);
    try {
      const answer = await api('/solitaire/win', { method: 'POST', body: { day: now.game.day, moves: writeMoves(now.moves) } });
      setSent(answer);
    } catch (err) {
      setSent({ error: err.message, offline: Boolean(err.offline) });
    }
  }, []);

  const finish = useCallback((delay) => {
    const now = live.current;
    now.endedMs = readClock();
    now.won = true;
    keep();
    send();
    clearTimeout(resultTimer.current);
    resultTimer.current = setTimeout(() => {
      playSound('sol_win');
      buzz([30, 60, 30]);
      table.current?.celebrate();
      resultTimer.current = setTimeout(() => setShown(true), window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 300 : RESULT_MS);
    }, delay);
  }, [keep, readClock, send]);

  const makeMove = useCallback((move) => {
    const now = live.current;
    const from = now.states.at(-1);
    if (now.won || !canMove(from, move.from, move.to, move.n) || now.moves.length >= MAX_MOVES) return false;
    const { state: next, auto } = play(from, move);
    now.moves = [...now.moves, move];
    now.states = [...now.states, next];
    hintsMaker.stop();
    setThinking(false);
    setStates(now.states);
    setPicked(null);
    setToast(null);
    table.current.show(next, { order: auto.map((step) => step.card).join(''), gap: AUTO_GAP, wait: 0.16 });
    if (isWon(next)) finish(auto.length * AUTO_GAP * 1000 + 650);
    else {
      keep();
      if (movesIn(next).length === 0) playSound('sol_stuck');
    }
    return true;
  }, [finish, hintsMaker, keep]);

  const refuse = useCallback(({ from, to, n, covered }) => {
    const now = live.current.states.at(-1);
    const cards = cardsAt(now, from, n);
    table.current.nudge(cards);
    playSound('sol_no');
    if (covered) return;
    const most = to ? roomFor(now, from, to, n) : tooMany(now, from, n);
    if (most) tell(most === 1 ? t('Only 1 card can move at once right now. Empty a cell or a column first.') : t('Only {n} cards can move at once right now. Empty a cell or a column first.', { n: most }));
  }, [t, tell]);

  const smartMove = useCallback((from, n) => {
    const now = live.current.states.at(-1);
    const to = bestPlace(now, from, n);
    if (to) makeMove({ from, to, n });
    else refuse({ from, n });
  }, [makeMove, refuse]);

  const undo = useCallback(() => {
    const now = live.current;
    if (now.won || now.moves.length === 0 || table.current.locked) return;
    now.moves = now.moves.slice(0, -1);
    now.states = now.states.slice(0, -1);
    hintsMaker.stop();
    setThinking(false);
    setStates(now.states);
    setPicked(null);
    table.current.show(now.states.at(-1));
    playSound('sol_undo');
    keep();
  }, [hintsMaker, keep]);

  const restart = useCallback(() => {
    const now = live.current;
    setAsking(false);
    if (now.won || table.current.locked) return;
    now.moves = [];
    now.states = now.states.slice(0, 1);
    hintsMaker.stop();
    setThinking(false);
    setStates(now.states);
    setPicked(null);
    table.current.show(now.states[0]);
    playSound('sol_undo');
    keep();
  }, [hintsMaker, keep]);

  const hint = useCallback(async () => {
    const now = live.current;
    if (now.won || thinking || table.current.locked) return;
    if (daily && now.hints >= DAILY_HINTS) {
      tell(t("You used all the hints for today's deal."));
      return;
    }
    const at = now.states.at(-1);
    setThinking(true);
    const found = await hintsMaker.find(at, now.states);
    if (!found || !table.current || now.states.at(-1) !== at) return;
    setThinking(false);
    now.hints += 1;
    setHints(now.hints);
    keep();
    if (found.lost || !found.move) {
      playSound('sol_stuck');
      tell(t('You cannot win from here any more. Undo a few moves or start again.'));
      return;
    }
    playSound('sol_hint');
    table.current.hint(found.move);
    const [card] = cardsAt(at, found.move.from, found.move.n);
    setSaid(t('Hint: move the {card}', { card: cardName(card) }));
  }, [cardName, daily, hintsMaker, keep, t, tell, thinking]);

  actions.current = { makeMove, smartMove, refuse };

  useLayoutEffect(() => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const engine = createTable({
      stage: stageRef.current,
      elements: cardsRef.current,
      slots: slotsRef.current,
      marker: markerRef.current,
      cursor: cursorRef.current,
      trail: trailRef.current,
      calm,
      onMove: (move) => actions.current.makeMove(move),
      onTap: (from, n) => actions.current.smartMove(from, n),
      onRefuse: (detail) => actions.current.refuse(detail),
      onFly: (card, place) => {
        if (engine.dealing) return;
        if (place === 'lift') playSound('sol_lift');
        else if (place === HOME) playSound(`sol_home_${rankOf(card)}`);
      },
    });
    table.current = engine;
    engine.setDeck(savedDeck());
    fontsReady().then(() => {
      if (table.current === engine) engine.setDeck(savedDeck());
    });
    const now = live.current;
    const last = now.states.at(-1);
    const begin = async () => {
      if (now.moves.length > 0) {
        engine.setAt(last);
        if (isWon(last)) finish(200);
        return;
      }
      engine.dealing = true;
      playSound('sol_deal');
      const alive = await engine.dealOut(dealOf(now.game.deal), true);
      engine.dealing = false;
      if (!alive) return;
      const { auto } = start(now.game.deal);
      engine.show(now.states.at(-1), { order: auto.map((step) => step.card).join(''), gap: AUTO_GAP, wait: 0.05 });
    };
    begin();
    setQuiet(isMuted());
    return () => {
      engine.destroy();
      table.current = null;
      clearTimeout(resultTimer.current);
      clearTimeout(toastTimer.current);
      hintsMaker.stop();
    };
  }, [finish, hintsMaker]);

  const shownGame = useRef(game.key);
  useEffect(() => {
    if (shownGame.current === game.key) return;
    shownGame.current = game.key;
    const engine = table.current;
    const fresh = rebuild(game.deal, game.moves);
    live.current = { game, states: fresh, moves: readMoves(game.moves), playedMs: game.playedMs, hints: game.hints, won: false, endedMs: null };
    clearTimeout(resultTimer.current);
    setStates(fresh);
    setHints(game.hints);
    setShown(false);
    setSent(null);
    setPicked(null);
    setCursor(null);
    setToast(null);
    engine.tidy();
    engine.dealing = true;
    playSound('sol_deal');
    engine.dealOut(dealOf(game.deal), false).then((alive) => {
      engine.dealing = false;
      if (!alive || live.current.game !== game) return;
      const { auto } = start(game.deal);
      engine.show(live.current.states.at(-1), { order: auto.map((step) => step.card).join(''), gap: AUTO_GAP, wait: 0.05 });
    });
  }, [game]);

  useEffect(() => {
    let before = Date.now();
    const count = () => {
      const now = Date.now();
      if (!document.hidden && !live.current.won) live.current.playedMs += Math.min(1500, now - before);
      before = now;
    };
    const id = setInterval(count, 500);
    const save = () => {
      if (document.hidden) keep();
    };
    document.addEventListener('visibilitychange', save);
    window.addEventListener('pagehide', keep);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', save);
      window.removeEventListener('pagehide', keep);
      keep();
    };
  }, [keep]);

  const placeAt = (at) => (at < 4 ? CELLS[at] : at < 8 ? HOME : COLUMNS[at - 8]);

  useEffect(() => {
    if (!cursor || won) {
      table.current?.point(null);
      return;
    }
    table.current?.point({ place: placeAt(cursor.at), home: cursor.at - 4, up: cursor.up, picked: Boolean(picked) });
  }, [cursor, picked, state, won]);

  useEffect(() => {
    const describe = ({ at, up }) => {
      const now = live.current.states.at(-1);
      const place = placeAt(at);
      if (place === HOME) {
        const suit = at - 4;
        const rank = now.home[suit];
        return rank ? t('Pile: {card}', { card: cardName(CARDS[(rank - 1) * 4 + suit]) }) : t('Empty pile for {suit}', { suit: t(SUIT_NAMES[SUITS[suit]]) });
      }
      const card = cardsAt(now, place, up + 1)[0];
      if (card) return cardName(card);
      return CELLS.includes(place) ? t('Empty cell') : t('Empty column');
    };
    const onKey = (e) => {
      const key = e.key.toLowerCase();
      if (sheet || shown || asking) {
        if (key === 'escape') {
          setSheet(null);
          setAsking(false);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && key === 'z') {
        e.preventDefault();
        undo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const onButton = e.target.closest?.('button, a');
      const now = live.current.states.at(-1);
      const go = (next) => {
        setCursor(next);
        setSaid(describe(next));
      };
      const at = cursor?.at ?? 8;
      const up = cursor?.up ?? 0;
      const run = at >= 8 ? runLength(now.cols[at - 8]) : 1;
      if (key === 'arrowright' || key === 'arrowleft') {
        const row = at < 8 ? 0 : 8;
        go(cursor ? { at: row + ((at - row + (key === 'arrowright' ? 1 : 7)) % 8), up: 0 } : { at: 8, up: 0 });
      } else if (key === 'arrowup') go(!cursor ? { at: 8, up: 0 } : at >= 8 && up + 1 < run && !picked ? { at, up: up + 1 } : { at: at % 8, up: 0 });
      else if (key === 'arrowdown') go(!cursor ? { at: 8, up: 0 } : at < 8 ? { at: at + 8, up: 0 } : { at, up: Math.max(0, up - 1) });
      else if ((key === 'enter' || key === ' ') && !onButton) {
        if (!cursor || table.current.locked) return;
        const place = placeAt(at);
        if (!picked) {
          const n = up + 1;
          if (place !== HOME && cardsAt(now, place, n)) {
            setPicked({ from: place, n });
            setSaid(t('Picked up. Choose a place, or press Enter again for a good one.'));
            playSound('sol_lift');
          }
        } else if (place === picked.from) {
          setPicked(null);
          smartMove(picked.from, picked.n);
          setCursor({ at, up: 0 });
        } else if (canMove(now, picked.from, place, picked.n)) {
          makeMove({ ...picked, to: place });
          setCursor({ at, up: 0 });
        } else {
          refuse({ ...picked, to: place });
          setPicked(null);
        }
      } else if (key === 'escape') {
        setPicked(null);
        setCursor(null);
      } else if (key === 'u') undo();
      else if (key === 'h') hint();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [asking, cardName, cursor, hint, makeMove, picked, refuse, sheet, shown, smartMove, t, undo]);

  useEffect(() => {
    const hide = () => setCursor(null);
    const stage = stageRef.current;
    stage.addEventListener('pointerdown', hide);
    return () => stage.removeEventListener('pointerdown', hide);
  }, []);

  const pickDeck = (id) => {
    saveDeck(id);
    setDeck(id);
    table.current.setDeck(id);
  };

  const toggleSound = () => {
    setMuted(!quiet);
    setQuiet(!quiet);
    unlockSound();
  };

  const another = (what) => onNew(what).catch((err) => tell(t(err.message)));
  const moves = states.length - 1;

  return (
    <div className="hk-table sol-table">
      <header className="hk-top sol-top">
        <button type="button" className="hk-icon" onClick={onLeave} aria-label={t('Leave the table')}><Icon d={ICONS.back} /></button>
        <div className="sol-facts hk-note">
          <b>{daily ? t("Today's deal") : t('Random deal')}</b>
          <span><Clock read={readClock} stopped={won} /> <i>{moves === 1 ? t('1 move') : t('{n} moves', { n: moves })}</i></span>
        </div>
        <button type="button" className="hk-icon" onClick={toggleSound} aria-label={quiet ? t('Turn sound on') : t('Turn sound off')}><Icon d={quiet ? ICONS.quiet : ICONS.sound} /></button>
        <button type="button" className="hk-icon" onClick={() => setSheet(sheet ? null : 'cards')} aria-label={t('Change cards')} aria-expanded={Boolean(sheet)}><Icon d={ICONS.cards} /></button>
      </header>

      <div ref={stageRef} className="sol-stage" role="group" aria-label={t('Cards. Use the arrow keys and Enter to play.')}>
        {Array.from({ length: 16 }, (_, i) => (
          <div key={i} ref={(el) => { slotsRef.current[i] = el; }} className={`sol-slot ${i >= 4 && i < 8 ? 'sol-slot-home' : ''}`}>
            {i >= 4 && i < 8 && <svg viewBox="0 0 100 100" aria-hidden="true"><path d={SUIT_PATHS[SUITS[i - 4]]} /></svg>}
          </div>
        ))}
        {[...CARDS].map((card, i) => (
          <div key={card} ref={(el) => { cardsRef.current[i] = el; }} className="sol-piece" aria-hidden="true"><canvas /></div>
        ))}
        <div ref={markerRef} className="sol-marker" />
        <div ref={cursorRef} className="sol-marker sol-cursor" />
        <canvas ref={trailRef} className="sol-trail sol-faded" aria-hidden="true" />
      </div>
      <p className="sol-said" aria-live="polite">{said}</p>

      <nav className="sol-tools" aria-label={t('Game')}>
        <button type="button" onClick={undo} disabled={moves === 0 || won}><Icon d={ICONS.undo} /><span>{t('Undo')}</span></button>
        <button type="button" onClick={hint} disabled={won || thinking} className={thinking ? 'sol-thinking' : ''}>
          <Icon d={ICONS.hint} /><span>{daily ? t('Hint ({n})', { n: hintsLeft }) : t('Hint')}</span>
        </button>
        <button type="button" onClick={() => setAsking(true)} disabled={moves === 0 || won}><Icon d={ICONS.again} /><span>{t('Start again')}</span></button>
        {!daily && <button type="button" onClick={() => another('new')}><Icon d={ICONS.fresh} /><span>{t('New deal')}</span></button>}
      </nav>

      {stuck && !asking && (
        <div className="sol-stuck hk-panel" role="alert">
          <p>{t('No moves left.')}</p>
          <button type="button" className="hk-btn hk-btn-main" onClick={undo}>{t('Undo')}</button>
          <button type="button" className="hk-btn" onClick={restart}>{t('Start again')}</button>
        </div>
      )}
      {asking && (
        <>
          <button type="button" className="hk-shade sol-shade" onClick={() => setAsking(false)} aria-label={t('Close')} />
          <div className="sol-stuck hk-panel" role="dialog" aria-label={t('Start again')}>
            <p>{game.counts ? t('Put the cards back? Your clock keeps running.') : t('Put the cards back?')}</p>
            <button type="button" className="hk-btn hk-btn-main" onClick={restart} autoFocus>{t('Start again')}</button>
            <button type="button" className="hk-btn" onClick={() => setAsking(false)}>{t('Cancel')}</button>
          </div>
        </>
      )}
      {sheet && (
        <>
          <button type="button" className="hk-shade sol-shade" onClick={() => setSheet(null)} aria-label={t('Close')} />
          <DeckSheet deck={deck} onPick={pickDeck} />
        </>
      )}
      {toast && <p className="hk-toast sol-toast" role="status">{toast}</p>}
      {shown && (
        <Result game={game} sent={sent} clock={readClock()} moves={moves} signedIn={signedIn} onLeave={onLeave} onNew={another} onSend={send} />
      )}
    </div>
  );
}
