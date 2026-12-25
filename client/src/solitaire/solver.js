import { CELLS, COLUMNS, HOME, cardsAt, canMove, isWon, play, rankOf, room, runLength, suitOf } from './rules.js';

export const keyOf = (state) => `${[...state.cols].sort().join('.')}|${[...state.cells].sort().join('')}`;

export function movesIn(state) {
  const moves = [];
  const emptyColumn = [...COLUMNS].find((place) => !state.cols[place]);
  const emptyCell = [...CELLS].find((place, i) => !state.cells[i]);
  const filled = [...COLUMNS].filter((place) => state.cols[place]);
  const add = (from, to, n) => {
    if (canMove(state, from, to, n)) moves.push({ from, to, n });
  };
  for (const from of [...filled, ...CELLS]) {
    const card = cardsAt(state, from);
    if (!card) continue;
    const inColumn = COLUMNS.includes(from);
    const run = inColumn ? runLength(state.cols[from]) : 1;
    add(from, HOME, 1);
    for (const to of filled) {
      const n = rankOf(state.cols[to].at(-1)) - rankOf(card);
      if (n >= 1 && n <= run) add(from, to, n);
    }
    if (emptyColumn) {
      const most = Math.min(run, room(state, true));
      for (let n = most; n >= 1; n--) if (!inColumn || n < state.cols[from].length) add(from, emptyColumn, n);
    }
    if (inColumn && emptyCell) add(from, emptyCell, 1);
  }
  return moves;
}

export function distance(state) {
  let left = 52;
  let buried = 0;
  let mixed = 0;
  for (const rank of state.home) left -= rank;
  for (const column of state.cols) {
    let lowest = 14;
    for (let i = 0; i < column.length; i++) {
      const rank = rankOf(column[i]);
      if (rank > lowest) mixed += 1;
      else lowest = rank;
      if (rank === state.home[suitOf(column[i])] + 1) buried += column.length - 1 - i;
    }
  }
  const used = state.cells.filter(Boolean).length;
  const empty = state.cols.filter((column) => !column).length;
  return left * 4 + mixed * 5 + buried * 3 + used * 4 - empty * 6 + 30;
}

export function createSearch(from, { limit = 40000 } = {}) {
  const seen = new Set([keyOf(from)]);
  const waiting = [];
  let lowest = 0;
  let checked = 0;
  let result = null;

  const put = (node) => {
    const at = Math.max(0, distance(node.state)) + Math.floor(node.depth / 4);
    (waiting[at] ||= []).push(node);
    if (at < lowest) lowest = at;
  };

  const take = () => {
    while (lowest < waiting.length && !waiting[lowest]?.length) lowest += 1;
    return waiting[lowest]?.pop();
  };

  const pathTo = (node) => {
    const moves = [];
    for (let at = node; at.move; at = at.before) moves.unshift(at.move);
    return moves;
  };

  put({ state: from, depth: 0 });

  return {
    get checked() { return checked; },
    run(steps = Infinity) {
      for (let i = 0; i < steps && !result; i++) {
        const node = take();
        if (!node) {
          result = { status: 'lost' };
        } else if (isWon(node.state)) {
          result = { status: 'won', moves: pathTo(node) };
        } else if (checked >= limit) {
          result = { status: 'unknown' };
        } else {
          checked += 1;
          for (const move of movesIn(node.state)) {
            const { state } = play(node.state, move);
            const key = keyOf(state);
            if (seen.has(key)) continue;
            seen.add(key);
            put({ state, move, before: node, depth: node.depth + 1 });
          }
        }
      }
      return result;
    },
  };
}

export const solve = (state, options) => createSearch(state, options).run();

export function suggest(state, seen = new Set()) {
  let best = null;
  for (const move of movesIn(state)) {
    const next = play(state, move).state;
    const score = distance(next) + (seen.has(keyOf(next)) ? 1000 : 0);
    if (!best || score < best.score) best = { move, score };
  }
  return best?.move ?? null;
}
