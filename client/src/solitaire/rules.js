export const CARDS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const COLUMNS = '01234567';
export const CELLS = 'abcd';
export const HOME = 'H';
export const MAX_MOVES = 2000;

const COUNTS = '0123456789abcd';
const INDEX = Object.fromEntries([...CARDS].map((card, i) => [card, i]));

export const rankOf = (card) => (INDEX[card] >> 2) + 1;
export const suitOf = (card) => INDEX[card] & 3;
const isRed = (card) => (INDEX[card] & 1) === 1;
export const fitsOn = (card, below) => rankOf(below) === rankOf(card) + 1 && isRed(below) !== isRed(card);

export const isDeal = (deal) => typeof deal === 'string' && deal.length === 52 && [...deal].sort().join('') === CARDS;

export function shuffledDeal(random) {
  const cards = [...CARDS];
  for (let i = cards.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards.join('');
}

export function runLength(column) {
  let n = column.length ? 1 : 0;
  while (n < column.length && fitsOn(column[column.length - n], column[column.length - n - 1])) n += 1;
  return n;
}

export function room(state, toEmpty = false) {
  const cells = state.cells.filter((card) => !card).length;
  const empty = state.cols.filter((column) => !column).length - (toEmpty ? 1 : 0);
  return (cells + 1) * 2 ** empty;
}

const isColumn = (place) => place.length === 1 && COLUMNS.includes(place);
const isCell = (place) => place.length === 1 && CELLS.includes(place);

export function cardsAt(state, from, n = 1) {
  if (isColumn(from)) return n <= state.cols[from].length ? state.cols[from].slice(-n) : '';
  if (isCell(from)) return n === 1 ? state.cells[CELLS.indexOf(from)] : '';
  return '';
}

export function canMove(state, from, to, n = 1) {
  if (from === to || !(n >= 1)) return false;
  const cards = cardsAt(state, from, n);
  if (!cards) return false;
  if (to === HOME) return n === 1 && state.home[suitOf(cards)] === rankOf(cards) - 1;
  if (isCell(to)) return n === 1 && !state.cells[CELLS.indexOf(to)];
  if (!isColumn(to)) return false;
  if (n > 1 && runLength(state.cols[from]) < n) return false;
  const target = state.cols[to];
  if (!target) return n <= room(state, true);
  return fitsOn(cards[0], target.at(-1)) && n <= room(state);
}

function shift(state, from, to, n) {
  const cards = cardsAt(state, from, n);
  const next = { cols: [...state.cols], cells: [...state.cells], home: [...state.home] };
  if (isColumn(from)) next.cols[from] = next.cols[from].slice(0, -n);
  else next.cells[CELLS.indexOf(from)] = '';
  if (to === HOME) next.home[suitOf(cards)] += 1;
  else if (isColumn(to)) next.cols[to] += cards;
  else next.cells[CELLS.indexOf(to)] = cards;
  return next;
}

function isSorted(column) {
  for (let i = 1; i < column.length; i++) if (rankOf(column[i]) > rankOf(column[i - 1])) return false;
  return true;
}

function goesHome(state, card, all) {
  const rank = rankOf(card);
  const suit = suitOf(card);
  if (state.home[suit] !== rank - 1) return false;
  return all || rank <= 2 || (state.home[(suit + 1) & 3] >= rank - 1 && state.home[(suit + 3) & 3] >= rank - 1);
}

export function settle(state) {
  const auto = [];
  let next = state;
  for (;;) {
    const all = next.cols.every(isSorted);
    const from = [...COLUMNS, ...CELLS].find((place) => {
      const card = cardsAt(next, place);
      return card && goesHome(next, card, all);
    });
    if (!from) return { state: next, auto };
    auto.push({ card: cardsAt(next, from), from, to: HOME });
    next = shift(next, from, HOME, 1);
  }
}

export function deal(cards) {
  const cols = COLUMNS.split('').map(() => '');
  [...cards].forEach((card, i) => { cols[i % 8] += card; });
  return { cols, cells: ['', '', '', ''], home: [0, 0, 0, 0] };
}

export const start = (cards) => settle(deal(cards));

export function play(state, move) {
  return settle(shift(state, move.from, move.to, move.n));
}

export const isWon = (state) => state.home.every((rank) => rank === 13);

export const writeMoves = (moves) => moves.map(({ from, to, n }) => from + to + COUNTS[n]).join('');

export function readMoves(text) {
  if (typeof text !== 'string' || text.length % 3 || text.length > MAX_MOVES * 3) return null;
  const moves = [];
  for (let i = 0; i < text.length; i += 3) moves.push({ from: text[i], to: text[i + 1], n: COUNTS.indexOf(text[i + 2]) });
  return moves;
}

export function replay(cards, text) {
  const moves = isDeal(cards) ? readMoves(text) : null;
  if (!moves) return null;
  let { state } = start(cards);
  for (const { from, to, n } of moves) {
    if (isWon(state) || !canMove(state, from, to, n)) return null;
    state = play(state, { from, to, n }).state;
  }
  return { state, moves: moves.length, won: isWon(state) };
}
