import { CELLS, COLUMNS, HOME, RANKS, SUITS, canMove, cardsAt, fitsOn, rankOf, room, runLength, suitOf } from './rules.js';

export const nameOf = (card) => ({ rank: RANKS[rankOf(card) - 1], suit: SUITS[suitOf(card)] });

export function bestPlace(state, from, n) {
  if (canMove(state, from, HOME, n)) return HOME;
  const columns = [...COLUMNS].filter((to) => canMove(state, from, to, n));
  const filled = columns.filter((to) => state.cols[to]).sort((a, b) => runLength(state.cols[b]) - runLength(state.cols[a]));
  if (filled.length) return filled[0];
  const wholeColumn = COLUMNS.includes(from) && state.cols[from].length === n;
  if (columns.length && !wholeColumn && (n > 1 || CELLS.includes(from))) return columns[0];
  const cell = [...CELLS].find((to) => canMove(state, from, to, n));
  if (cell && !CELLS.includes(from)) return cell;
  return columns.length && !wholeColumn ? columns[0] : null;
}

export function roomFor(state, from, to, n) {
  if (n < 2 || from === to || !COLUMNS.includes(to) || runLength(state.cols[from]) < n) return null;
  const target = state.cols[to];
  const most = room(state, !target);
  const fits = !target || fitsOn(cardsAt(state, from, n)[0], target.at(-1));
  return fits && most < n ? most : null;
}

export function tooMany(state, from, n) {
  for (const to of COLUMNS) {
    const most = state.cols[to] ? roomFor(state, from, to, n) : null;
    if (most) return most;
  }
  return null;
}

export const exactKey = (state) => `${state.cols.join('.')}|${state.cells.map((card) => card || '-').join('')}`;
