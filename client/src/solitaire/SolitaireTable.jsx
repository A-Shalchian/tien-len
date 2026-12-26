import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { SUIT_NAMES } from '../hokm/cardArt.js';
import { playSound } from '../hokm/sound.js';
import { CARDS, CELLS, COLUMNS, HOME, MAX_MOVES, SUITS, canMove, cardsAt, deal as dealOf, isWon, play, rankOf, readMoves, runLength, start, writeMoves } from './rules.js';
import { movesIn } from './solver.js';
import { bestPlace, nameOf, roomFor, tooMany } from './moves.js';
import { createHints } from './hints.js';
import { createTable } from './table.js';
import { FREECELL_LAYOUT } from './freecellLayout.js';
import { fontsReady } from './faces.js';
import { savedDeck, saveGame } from './prefs.js';
import { AUTO_GAP, DAILY_HINTS, TableShell, isCalm, usePlayedTime, useShell, useWin } from './shell.jsx';
import './sounds.js';

const ALL = [...CARDS];
const SLOTS = [...Array(4).fill(null), ...SUITS.map((suit) => ({ suit })), ...Array(8).fill(null)];

function rebuild(deal, text) {
  const states = [start(deal).state];
  for (const move of readMoves(text)) states.push(play(states.at(-1), move).state);
  return states;
}

export default function SolitaireTable({ game, path, signedIn, onLeave, onNew }) {
  const { t } = useLang();
  const [states, setStates] = useState(() => rebuild(game.deal, game.moves));
  const [hints, setHints] = useState(game.hints);
  const [thinking, setThinking] = useState(false);
  const [picked, setPicked] = useState(null);

  const table = useRef(null);
  const shell = useShell(table);
  const { refs, sheet, asking, cursor, tell, setToast, setSaid, setCursor, setSheet, setAsking } = shell;
  const live = useRef({ game, states, moves: readMoves(game.moves), playedMs: game.playedMs, hints: game.hints, won: false, endedMs: null });
  const actions = useRef({});
  const hintsMaker = useMemo(createHints, []);

  const state = states.at(-1);
  const won = isWon(state);
  const stuck = useMemo(() => !won && movesIn(state).length === 0, [state, won]);
  const daily = game.kind === 'daily';

  const cardName = useCallback((card) => {
    const { rank, suit } = nameOf(card);
    return t('{rank} of {suit}', { rank, suit: t(SUIT_NAMES[suit]) });
  }, [t]);

  const keep = useCallback(() => {
    const now = live.current;
    const { key, counts, startedAt, endsAt, ...rest } = now.game;
    saveGame({ ...rest, moves: writeMoves(now.moves), hints: now.hints, playedMs: now.playedMs, won: now.won });
  }, []);

  const { readClock, send, finish, stop, sent, shown } = useWin({ live, table, keep, path: '/solitaire/win', write: writeMoves });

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
    playSound(move.to === HOME ? `sol_home_${rankOf(cardsAt(from, move.from, 1))}` : 'sol_place');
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
    const engine = createTable({
      layout: FREECELL_LAYOUT,
      stage: refs.stage.current,
      elements: refs.cards.current,
      slots: refs.slots.current,
      marker: refs.marker.current,
      cursor: refs.cursor.current,
      trail: refs.trail.current,
      calm: isCalm(),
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
    return () => {
      engine.destroy();
      table.current = null;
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
    stop();
    setStates(fresh);
    setHints(game.hints);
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
  }, [game, setCursor, setToast, stop]);

  usePlayedTime(live, keep);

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
          setSheet(false);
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

  const another = () => onNew('new').catch((err) => tell(t(err.message)));

  return (
    <TableShell
      shell={shell}
      game={game}
      path={path}
      slots={SLOTS}
      cards={ALL}
      readClock={readClock}
      moves={states.length - 1}
      won={won}
      stuck={stuck}
      thinking={thinking}
      hints={hints}
      shown={shown}
      sent={sent}
      signedIn={signedIn}
      onUndo={undo}
      onHint={hint}
      onRestart={restart}
      onLeave={onLeave}
      onNew={another}
      onSend={send}
    />
  );
}
