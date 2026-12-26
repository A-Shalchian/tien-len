import { HOME, fitsOn, isDeal, rankOf, suitOf } from './rules.js';

export const DECK = 'D';
export const WASTE = 'w';
export const COLUMNS = '0123456';
export const PILES = 'abcd';
export const MAX_MOVES = 4000;
export const DRAWS = [1, 3];
export const DECK_FROM = 28;

const COUNTS = '0123456789abcd';
const TURN = { from: DECK, to: WASTE, n: 1 };

export const isColumn = (place) => place.length === 1 && COLUMNS.includes(place);
export const isPile = (place) => place.length === 1 && PILES.includes(place);
export const isTurn = (move) => move.from === DECK;
export const turn = () => TURN;

export function start(draw = 1) {
  const cols = [...COLUMNS].map(() => ({ down: [], up: [] }));
  let id = 0;
  for (let row = 0; row < 7; row++) {
    for (let col = row; col < 7; col++) {
      cols[col][col === row ? 'up' : 'down'].push(id);
      id += 1;
    }
  }
  const stock = [];
  for (let at = 51; at >= DECK_FROM; at--) stock.push(at);
  return { draw, cols, stock, waste: [], home: [[], [], [], []], through: false };
}

export function cardsAt(state, from, n = 1) {
  if (isColumn(from)) return n <= state.cols[from].up.length ? state.cols[from].up.slice(-n) : [];
  if (n !== 1) return [];
  if (from === WASTE) return state.waste.slice(-1);
  if (isPile(from)) return state.home[PILES.indexOf(from)].slice(-1);
  return [];
}

export function canMove(faces, state, { from, to, n }) {
  if (from === DECK) return to === WASTE && n === 1 && state.stock.length + state.waste.length > 0;
  if (from === to || !(n >= 1)) return false;
  const [id] = cardsAt(state, from, n);
  const card = faces[id];
  if (!card) return false;
  if (to === HOME) return n === 1 && !isPile(from) && state.home[suitOf(card)].length === rankOf(card) - 1;
  if (!isColumn(to)) return false;
  const { down, up } = state.cols[to];
  if (up.length === 0) return down.length === 0 && rankOf(card) === 13;
  const below = faces[up.at(-1)];
  return Boolean(below) && fitsOn(card, below);
}

function turnDeck(state) {
  if (!state.stock.length) return { state: { ...state, stock: [...state.waste].reverse(), waste: [] }, opened: [] };
  const opened = state.stock.slice(-state.draw).reverse();
  const stock = state.stock.slice(0, -opened.length);
  return { state: { ...state, stock, waste: [...state.waste, ...opened], through: state.through || !stock.length }, opened };
}

export function play(faces, state, move) {
  if (isTurn(move)) return turnDeck(state);
  const { from, to, n } = move;
  const cards = cardsAt(state, from, n);
  const next = { ...state, cols: [...state.cols], home: [...state.home] };
  const opened = [];
  if (from === WASTE) next.waste = state.waste.slice(0, -1);
  else if (isPile(from)) next.home[PILES.indexOf(from)] = state.home[PILES.indexOf(from)].slice(0, -1);
  else {
    const { down, up } = state.cols[from];
    const left = up.slice(0, -n);
    if (!left.length && down.length) {
      opened.push(down.at(-1));
      next.cols[from] = { down: down.slice(0, -1), up: opened.slice() };
    } else next.cols[from] = { down, up: left };
  }
  if (to === HOME) {
    const suit = suitOf(faces[cards[0]]);
    next.home[suit] = [...next.home[suit], cards[0]];
  } else next.cols[to] = { down: next.cols[to].down, up: [...next.cols[to].up, ...cards] };
  return { state: next, opened };
}

export function finish(faces, state) {
  if (!state.through || state.cols.some(({ down }) => down.length)) return null;
  const sent = [];
  let at = state;
  let idle = 0;
  while (at.home.some((pile) => pile.length < 13)) {
    const from = [WASTE, ...COLUMNS].find((place) => canMove(faces, at, { from: place, to: HOME, n: 1 }));
    if (from) {
      sent.push(cardsAt(at, from)[0]);
      at = play(faces, at, { from, to: HOME, n: 1 }).state;
      idle = 0;
    } else {
      if (idle > at.stock.length + at.waste.length + 2 || !canMove(faces, at, TURN)) return null;
      at = turnDeck(at).state;
      idle += 1;
    }
  }
  return { state: at, sent };
}

export const writeMoves = (moves) => moves.map((move) => (isTurn(move) ? DECK : move.from + move.to + COUNTS[move.n])).join('');

export function readMoves(text) {
  if (typeof text !== 'string' || text.length > MAX_MOVES * 3) return null;
  const moves = [];
  for (let i = 0; i < text.length;) {
    if (text[i] === DECK) {
      moves.push(TURN);
      i += 1;
    } else {
      if (i + 3 > text.length) return null;
      moves.push({ from: text[i], to: text[i + 1], n: COUNTS.indexOf(text[i + 2]) });
      i += 3;
    }
  }
  return moves.length > MAX_MOVES ? null : moves;
}

export function rebuild(faces, draw, text) {
  const moves = readMoves(text);
  if (!moves) return null;
  const states = [start(draw)];
  for (const move of moves) {
    if (!canMove(faces, states.at(-1), move)) return null;
    states.push(play(faces, states.at(-1), move).state);
  }
  return { states, moves };
}

export const inSight = (state) => [...state.cols.flatMap(({ up }) => up), ...state.waste];

export function firstOpen() {
  return start().cols.map(({ up }) => up[0]);
}

export function replay(faces, draw, text) {
  const moves = isDeal(faces) && DRAWS.includes(draw) ? readMoves(text) : null;
  if (!moves) return null;
  const seen = new Set(firstOpen());
  let state = start(draw);
  for (const move of moves) {
    if (!canMove(faces, state, move)) return null;
    const next = play(faces, state, move);
    state = next.state;
    for (const id of next.opened) seen.add(id);
  }
  return { state, seen, moves: moves.length, won: Boolean(finish(faces, state)) };
}
