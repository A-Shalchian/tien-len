import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../utils/api.js';
import { useLang } from '../i18n/index.jsx';
import { SUIT_NAMES } from '../hokm/cardArt.js';
import { playSound } from '../hokm/sound.js';
import { HOME, SUITS, rankOf } from './rules.js';
import {
  COLUMNS, DECK, MAX_MOVES, PILES, WASTE, canMove, cardsAt, finish as finishOf, inSight, isColumn, isPile, play, rebuild, start, turn, writeMoves,
} from './klondike.js';
import { bestPlace, createKlondikeHints } from './klondikeHints.js';
import { createKlondikeLayout } from './klondikeLayout.js';
import { nameOf } from './moves.js';
import { createTable } from './table.js';
import { fontsReady } from './faces.js';
import { readFaces, savedDeck, saveKlondike, writeFaces } from './prefs.js';
import { AUTO_GAP, DAILY_HINTS, TableShell, isCalm, usePlayedTime, useShell, useWin } from './shell.jsx';
import './sounds.js';

const ALL = Array.from({ length: 52 }, (_, id) => id);
const SLOTS = [{ again: true }, ...SUITS.map((suit) => ({ suit })), ...Array(7).fill(null)];
const TOP = [DECK, WASTE, null, ...PILES];
const AGAIN_MS = [600, 1200, 2500, 5000, 8000];

function fresh(game) {
  return { game, ...rebuild(readFaces(game.faces), game.draw, game.moves), playedMs: game.playedMs, hints: game.hints, won: false, endedMs: null };
}

const pause = (ms) => new Promise((done) => {
  const go = () => {
    clearTimeout(timer);
    window.removeEventListener('online', go);
    done();
  };
  const timer = setTimeout(go, ms);
  window.addEventListener('online', go);
});

export default function KlondikeTable({ game, path, signedIn, onLeave, onNew, onBroken }) {
  const { t } = useLang();
  const faces = useMemo(() => readFaces(game.faces), []);
  const live = useRef(null);
  live.current ??= fresh(game);
  const [states, setStates] = useState(live.current.states);
  const [hints, setHints] = useState(game.hints);
  const [won, setWon] = useState(false);
  const [stuck, setStuck] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [picked, setPicked] = useState(null);

  const table = useRef(null);
  const shell = useShell(table);
  const { refs, sheet, asking, cursor, tell, setToast, setSaid, setCursor, setSheet, setAsking } = shell;
  const actions = useRef({});
  const asked = useRef(null);
  const hintsMaker = useMemo(() => createKlondikeHints(faces), [faces]);
  const daily = game.kind === 'daily';
  const state = states.at(-1);

  const cardName = useCallback((id) => {
    if (!faces[id]) return t('Face-down card');
    const { rank, suit } = nameOf(faces[id]);
    return t('{rank} of {suit}', { rank, suit: t(SUIT_NAMES[suit]) });
  }, [faces, t]);

  const keep = useCallback(() => {
    const now = live.current;
    const { key, counts, startedAt, endsAt, ...rest } = now.game;
    saveKlondike({ ...rest, faces: writeFaces(faces), moves: writeMoves(now.moves), hints: now.hints, playedMs: now.playedMs, won: now.won });
  }, [faces]);

  const { readClock, send, finish, stop, sent, shown } = useWin({ live, table, keep, path: '/solitaire/klondike/win', write: writeMoves });

  const settle = useCallback(() => {
    const now = live.current;
    const last = now.states.at(-1);
    if (now.won) return;
    if (inSight(last).some((id) => !faces[id])) {
      setStuck(false);
      keep();
      return;
    }
    const end = finishOf(faces, last);
    if (end) {
      setWon(true);
      setStuck(false);
      setPicked(null);
      table.current.show(end.state, { order: end.sent, gap: AUTO_GAP, wait: 0.2 });
      finish(end.sent.length * AUTO_GAP * 1000 + 650);
      return;
    }
    keep();
    hintsMaker.isStuck(last).then((none) => {
      if (live.current !== now || now.states.at(-1) !== last) return;
      setStuck(none);
      if (none) playSound('sol_stuck');
    });
  }, [faces, finish, hintsMaker, keep]);

  const reset = useCallback(() => {
    const now = live.current;
    now.moves = [];
    now.states = now.states.slice(0, 1);
    hintsMaker.stop();
    hintsMaker.forget();
    setThinking(false);
    setStuck(false);
    setStates(now.states);
    setPicked(null);
    table.current.show(now.states[0]);
    keep();
  }, [hintsMaker, keep]);

  const reveal = useCallback(async () => {
    const now = live.current;
    if (asked.current === now) return;
    asked.current = now;
    let failed = 0;
    const isHere = () => live.current === now && Boolean(table.current);
    while (isHere() && inSight(now.states.at(-1)).some((id) => !faces[id])) {
      try {
        const { day, token } = now.game;
        const { seen } = await api('/solitaire/klondike/turn', { method: 'POST', body: { ...(token ? { token } : { day }), moves: writeMoves(now.moves) } });
        if (!isHere()) break;
        failed = 0;
        const learned = Object.keys(seen).map(Number).filter((id) => !faces[id]);
        for (const id of learned) faces[id] = seen[id];
        table.current.learn(learned);
        setToast(null);
        setStates([...now.states]);
        settle();
      } catch (err) {
        if (!isHere()) break;
        if (err.data?.lost) {
          tell(t(err.message));
          reset();
          break;
        }
        if (err.data?.gone || err.data?.closed) {
          onBroken(now.game.kind, err.message);
          break;
        }
        if (failed > 0) tell(t('Waiting for the connection. The card turns over as soon as it is back.'));
        await pause(AGAIN_MS[Math.min(failed, AGAIN_MS.length - 1)]);
        failed += 1;
      }
    }
    if (asked.current === now) asked.current = null;
  }, [faces, onBroken, reset, setToast, settle, t, tell]);

  const makeMove = useCallback((move) => {
    const now = live.current;
    const from = now.states.at(-1);
    if (now.won || !canMove(faces, from, move) || now.moves.length >= MAX_MOVES) return false;
    const { state: next } = play(faces, from, move);
    const [card] = cardsAt(from, move.from, move.n);
    now.moves = [...now.moves, move];
    now.states = [...now.states, next];
    hintsMaker.stop();
    setThinking(false);
    setStates(now.states);
    setPicked(null);
    setToast(null);
    playSound(move.to === HOME ? `sol_home_${rankOf(faces[card])}` : move.from === DECK ? 'sol_lift' : 'sol_place');
    table.current.show(next);
    settle();
    reveal();
    return true;
  }, [faces, hintsMaker, reveal, setToast, settle]);

  const refuse = useCallback(({ from, n }) => {
    table.current.nudge(cardsAt(live.current.states.at(-1), from, n));
    playSound('sol_no');
  }, []);

  const smartMove = useCallback((from, n) => {
    if (from === DECK) {
      if (!makeMove(turn())) refuse({ from: WASTE, n: 1 });
      return;
    }
    const to = bestPlace(faces, live.current.states.at(-1), from, n);
    if (to) makeMove({ from, to, n });
    else refuse({ from, n });
  }, [faces, makeMove, refuse]);

  const undo = useCallback(() => {
    const now = live.current;
    if (now.won || now.moves.length === 0 || table.current.locked) return;
    now.moves = now.moves.slice(0, -1);
    now.states = now.states.slice(0, -1);
    hintsMaker.stop();
    setThinking(false);
    setStuck(false);
    setStates(now.states);
    setPicked(null);
    table.current.show(now.states.at(-1));
    playSound('sol_undo');
    keep();
  }, [hintsMaker, keep]);

  const restart = useCallback(() => {
    setAsking(false);
    if (live.current.won || table.current.locked) return;
    reset();
    playSound('sol_undo');
  }, [reset, setAsking]);

  const hint = useCallback(async () => {
    const now = live.current;
    if (now.won || thinking || table.current.locked) return;
    if (daily && now.hints >= DAILY_HINTS) {
      tell(t("You used all the hints for today's deal."));
      return;
    }
    const at = now.states.at(-1);
    if (inSight(at).some((id) => !faces[id])) return;
    setThinking(true);
    const found = await hintsMaker.find(at);
    if (!found || !table.current || now.states.at(-1) !== at) return;
    setThinking(false);
    if (!found.move) {
      playSound('sol_stuck');
      tell(t('No useful move in sight. Try taking a few moves back.'));
      return;
    }
    now.hints += 1;
    setHints(now.hints);
    keep();
    playSound('sol_hint');
    table.current.hint(found.move);
    setSaid(found.move.from === DECK ? t('Hint: turn a card from the deck') : t('Hint: move the {card}', { card: cardName(cardsAt(at, found.move.from, found.move.n)[0]) }));
  }, [cardName, daily, faces, hintsMaker, keep, setSaid, t, tell, thinking]);

  actions.current = { makeMove, smartMove, refuse, settle, reveal };

  useLayoutEffect(() => {
    const engine = createTable({
      layout: createKlondikeLayout(faces),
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
      onFly: (id, place) => {
        if (engine.dealing) return;
        if (place === 'lift') playSound('sol_lift');
        else if (place === HOME) playSound(`sol_home_${rankOf(faces[id])}`);
      },
    });
    table.current = engine;
    engine.setDeck(savedDeck());
    fontsReady().then(() => {
      if (table.current === engine) engine.setDeck(savedDeck());
    });
    const now = live.current;
    const begin = async () => {
      if (now.moves.length > 0) engine.setAt(now.states.at(-1));
      else {
        engine.dealing = true;
        playSound('sol_deal');
        const alive = await engine.dealOut(now.states[0], true);
        engine.dealing = false;
        if (!alive || live.current !== now) return;
      }
      actions.current.settle();
      actions.current.reveal();
    };
    begin();
    return () => {
      engine.destroy();
      table.current = null;
      hintsMaker.stop();
    };
  }, [faces, hintsMaker]);

  const shownGame = useRef(game.key);
  useEffect(() => {
    if (shownGame.current === game.key) return;
    shownGame.current = game.key;
    const engine = table.current;
    const next = fresh(game);
    live.current = next;
    hintsMaker.stop();
    hintsMaker.forget();
    stop();
    setStates(next.states);
    setHints(game.hints);
    setWon(false);
    setStuck(false);
    setThinking(false);
    setPicked(null);
    setCursor(null);
    setToast(null);
    engine.tidy();
    engine.dealing = true;
    playSound('sol_deal');
    const known = readFaces(game.faces);
    engine.dealOut(start(game.draw), false, () => {
      ALL.forEach((id) => { faces[id] = known[id]; });
      engine.learn(ALL);
    }).then((alive) => {
      engine.dealing = false;
      if (alive && live.current === next) actions.current.settle();
    });
  }, [faces, game, hintsMaker, setCursor, setToast, stop]);

  usePlayedTime(live, keep);

  const placeAt = (at) => (at < 7 ? TOP[at] : COLUMNS[at - 7]);

  useEffect(() => {
    if (!cursor || won) table.current?.point(null);
    else table.current?.point({ place: placeAt(cursor.at), up: cursor.up, picked: Boolean(picked) });
  }, [cursor, picked, state, won]);

  useEffect(() => {
    const describe = ({ at, up }) => {
      const now = live.current.states.at(-1);
      const place = placeAt(at);
      if (place === DECK) return now.stock.length ? t('Deck: {n} cards', { n: now.stock.length }) : t('The deck is empty. Press Enter to go through it again.');
      const [card] = cardsAt(now, place, up + 1);
      if (isPile(place)) return card === undefined ? t('Empty pile for {suit}', { suit: t(SUIT_NAMES[SUITS[at - 3]]) }) : t('Pile: {card}', { card: cardName(card) });
      if (card === undefined) return place === WASTE ? t('No cards turned over') : t('Empty column');
      const hidden = isColumn(place) ? now.cols[place].down.length : 0;
      return hidden ? t('{card}, {n} face down', { card: cardName(card), n: hidden }) : cardName(card);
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
      const at = cursor?.at ?? 7;
      const up = cursor?.up ?? 0;
      const run = at >= 7 ? now.cols[at - 7].up.length : 1;
      if (key === 'arrowright' || key === 'arrowleft') {
        const row = at < 7 ? 0 : 7;
        const by = key === 'arrowright' ? 1 : 6;
        let to = row + ((at - row + by) % 7);
        if (to === 2) to = by === 1 ? 3 : 1;
        go(cursor ? { at: to, up: 0 } : { at: 7, up: 0 });
      } else if (key === 'arrowup') {
        if (!cursor) go({ at: 7, up: 0 });
        else if (at >= 7 && up + 1 < run && !picked) go({ at, up: up + 1 });
        else if (at >= 7) go({ at: at === 9 ? 1 : at - 7, up: 0 });
      } else if (key === 'arrowdown') go(!cursor ? { at: 7, up: 0 } : at < 7 ? { at: at + 7, up: 0 } : { at, up: Math.max(0, up - 1) });
      else if ((key === 'enter' || key === ' ') && !onButton) {
        if (!cursor || table.current.locked) return;
        const place = placeAt(at);
        if (place === DECK) {
          setPicked(null);
          smartMove(DECK, 1);
        } else if (!picked) {
          const n = up + 1;
          if (cardsAt(now, place, n).length) {
            setPicked({ from: place, n });
            setSaid(t('Picked up. Choose a place, or press Enter again for a good one.'));
            playSound('sol_lift');
          }
        } else if (place === picked.from) {
          setPicked(null);
          smartMove(picked.from, picked.n);
          setCursor({ at, up: 0 });
        } else {
          const move = { ...picked, to: isPile(place) ? HOME : place };
          if (canMove(faces, now, move)) {
            makeMove(move);
            setCursor({ at, up: 0 });
          } else {
            refuse(picked);
            setPicked(null);
          }
        }
      } else if (key === 'escape') {
        setPicked(null);
        setCursor(null);
      } else if (key === 'd' && !table.current.locked) smartMove(DECK, 1);
      else if (key === 'u') undo();
      else if (key === 'h') hint();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [asking, cardName, cursor, faces, hint, makeMove, picked, refuse, setAsking, setCursor, setSaid, setSheet, sheet, shown, smartMove, t, undo]);

  const another = () => onNew('new', game.draw).catch((err) => tell(t(err.message)));

  return (
    <TableShell
      shell={shell}
      game={game}
      path={path}
      slots={SLOTS}
      cards={ALL}
      backs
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
