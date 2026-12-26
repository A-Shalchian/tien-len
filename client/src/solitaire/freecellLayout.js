import { CARDS, CELLS, COLUMNS, HOME, canMove, cardsAt, rankOf, runLength, suitOf } from './rules.js';

const CELL_AT = [0, 1, 2, 3];
const HOME_AT = [4, 5, 6, 7];

function spotOf(at, place, i = 0, count = 1) {
  if (place === HOME) return { x: at.columnX(4 + i), y: at.pad };
  if (CELLS.includes(place)) return { x: at.columnX(CELLS.indexOf(place)), y: at.pad };
  return { x: at.columnX(Number(place)), y: at.size.top + i * at.stepOf(count) };
}

function lastSpot(at, state, place, up = 0) {
  const { length } = state.cols[place];
  return spotOf(at, place, Math.max(0, length - 1 - up), length);
}

export const FREECELL_LAYOUT = {
  ids: [...CARDS],
  across: 8,
  cardFor: (face) => face,
  faceOf: (id) => id,
  cardsAt,
  canMove: (state, { from, to, n }) => canMove(state, from, to, n),

  slots: (at) => [...CELL_AT.map((i) => spotOf(at, CELLS[i])), ...HOME_AT.map((_, i) => spotOf(at, HOME, i)), ...[...COLUMNS].map((place) => spotOf(at, place))],

  targets(state, at) {
    const found = {};
    [...COLUMNS].forEach((place) => {
      const column = state.cols[place];
      [...column].forEach((id, i) => { found[id] = { place, base: 10 + i, ...spotOf(at, place, i, column.length) }; });
    });
    state.cells.forEach((id, i) => { if (id) found[id] = { place: CELLS[i], base: 10, ...spotOf(at, CELLS[i]) }; });
    for (const id of CARDS) {
      if (!found[id]) found[id] = { place: HOME, base: rankOf(id), ...spotOf(at, HOME, suitOf(id)) };
    }
    return found;
  },

  hit(state, at, i, y) {
    if (at.onTop(y)) return i < 4 && state.cells[i] ? { from: CELLS[i], n: 1, loose: true } : null;
    const column = state.cols[i];
    if (!column) return null;
    const step = at.stepOf(column.length);
    if (y > at.size.top + (column.length - 1) * step + at.size.h * 1.3) return null;
    const n = column.length - Math.min(column.length - 1, Math.max(0, Math.floor((y - at.size.top) / step)));
    return { from: COLUMNS[i], n, loose: n <= runLength(column) };
  },

  places: (top) => (top ? [...CELLS].map((place, i) => [place, i]).concat(HOME_AT.map((i) => [HOME, i])) : [...COLUMNS].map((place, i) => [place, i])),

  instead(state, place, { from, n }) {
    if (!CELLS.includes(place) || n !== 1 || CELLS.includes(from)) return null;
    return [...CELLS].find((cell) => canMove(state, from, cell, 1)) ?? null;
  },

  resting(state, at, place, id) {
    if (place === HOME) return spotOf(at, HOME, suitOf(id));
    return CELLS.includes(place) ? spotOf(at, place) : lastSpot(at, state, place);
  },

  cursor(state, at, { place, home, up = 0 }) {
    if (place === HOME) return spotOf(at, HOME, home);
    return CELLS.includes(place) ? spotOf(at, place) : lastSpot(at, state, place, up);
  },

  dealOrder(state) {
    const order = [];
    for (let row = 0; row < 7; row++) for (const place of COLUMNS) if (state.cols[place][row]) order.push(state.cols[place][row]);
    return order;
  },
};
