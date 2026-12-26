import { fitsOn, rankOf, suitOf, HOME } from '../../client/src/solitaire/rules.js';
import { DECK_FROM, WASTE, canMove, cardsAt, finish, play, start, turn } from '../../client/src/solitaire/klondike.js';

const keyOf = (state) => `${state.cols.map(({ down, up }) => `${down.length}${up}`).sort().join('.')}|${state.deck}|${state.home}`;

function open(faces) {
  return {
    cols: start().cols.map(({ down, up }) => ({ down: down.map((id) => faces[id]).join(''), up: faces[up[0]] })),
    deck: faces.slice(DECK_FROM),
    home: [0, 0, 0, 0],
  };
}

const fitsHome = (state, card) => state.home[suitOf(card)] === rankOf(card) - 1;

function isSafe(state, card) {
  const rank = rankOf(card);
  const suit = suitOf(card);
  return rank <= 2 || (state.home[(suit + 1) & 3] >= rank - 1 && state.home[(suit + 3) & 3] >= rank - 1);
}

function movesIn(state) {
  const moves = [];
  const sources = [];
  state.cols.forEach(({ up }, from) => { if (up) sources.push([from, up.at(-1)]); });
  for (const card of state.deck) sources.push([WASTE, card]);
  for (const [from, card] of sources) {
    if (!fitsHome(state, card)) continue;
    const move = { from, to: HOME, card, n: 1 };
    if (isSafe(state, card) && from !== WASTE) return [move];
    moves.push(move);
  }
  const empty = state.cols.findIndex(({ up }) => !up);
  state.cols.forEach(({ down, up }, from) => {
    for (let n = 1; n <= up.length; n++) {
      const card = up[up.length - n];
      if (n < up.length && !fitsHome(state, up[up.length - n - 1])) continue;
      if (rankOf(card) === 13) {
        if (empty >= 0 && down) moves.push({ from, to: empty, card, n });
        continue;
      }
      state.cols.forEach((col, to) => {
        if (to !== from && col.up && fitsOn(card, col.up.at(-1))) moves.push({ from, to, card, n });
      });
    }
  });
  for (const card of state.deck) {
    if (rankOf(card) === 13) {
      if (empty >= 0) moves.push({ from: WASTE, to: empty, card, n: 1 });
      continue;
    }
    state.cols.forEach((col, to) => {
      if (col.up && fitsOn(card, col.up.at(-1))) moves.push({ from: WASTE, to, card, n: 1 });
    });
  }
  return moves;
}

function step(state, { from, to, card, n }) {
  const next = { cols: [...state.cols], deck: state.deck, home: [...state.home] };
  let cards = card;
  if (from === WASTE) next.deck = next.deck.replace(card, '');
  else {
    const { down, up } = state.cols[from];
    cards = up.slice(-n);
    const left = up.slice(0, -n);
    next.cols[from] = left || !down ? { down, up: left } : { down: down.slice(0, -1), up: down.at(-1) };
  }
  if (to === HOME) next.home[suitOf(card)] += 1;
  else next.cols[to] = { down: next.cols[to].down, up: next.cols[to].up + cards };
  return next;
}

const isOpen = (state) => state.cols.every(({ down }) => !down);

function distance(state) {
  let far = state.deck.length * 2;
  for (const { down } of state.cols) {
    far += down.length * 6;
    for (let i = 0; i < down.length; i++) if (rankOf(down[i]) <= 3) far += down.length - i;
  }
  for (const rank of state.home) far -= rank;
  return far + 52;
}

function toRealMoves(faces, steps) {
  const moves = [];
  let state = start(1);
  for (const { from, to, card, n } of steps) {
    let turns = 0;
    while (from === WASTE && faces[cardsAt(state, WASTE)[0]] !== card) {
      if (turns > 52) return null;
      moves.push(turn());
      state = play(faces, state, turn()).state;
      turns += 1;
    }
    const move = { from: String(from), to: String(to), n };
    if (!canMove(faces, state, move)) return null;
    moves.push(move);
    state = play(faces, state, move).state;
  }
  for (let turns = 0; !finish(faces, state); turns++) {
    if (turns > 52 || !canMove(faces, state, turn())) return null;
    moves.push(turn());
    state = play(faces, state, turn()).state;
  }
  return moves;
}

export function createKlondikeSearch(faces, { limit = 4000 } = {}) {
  const from = open(faces);
  const seen = new Set([keyOf(from)]);
  const waiting = [];
  let lowest = 0;
  let checked = 0;
  let result = null;

  const put = (node) => {
    const at = distance(node.state) + node.depth;
    (waiting[at] ||= []).push(node);
    if (at < lowest) lowest = at;
  };
  const take = () => {
    while (lowest < waiting.length && !waiting[lowest]?.length) lowest += 1;
    return waiting[lowest]?.pop();
  };
  const pathTo = (node) => {
    const steps = [];
    for (let at = node; at.move; at = at.before) steps.unshift(at.move);
    return steps;
  };

  put({ state: from, depth: 0 });

  return {
    get checked() { return checked; },
    run(steps = Infinity) {
      for (let i = 0; i < steps && !result; i++) {
        const node = take();
        if (!node || checked >= limit) result = { status: 'unknown' };
        else if (isOpen(node.state)) {
          const moves = toRealMoves(faces, pathTo(node));
          result = moves ? { status: 'won', moves } : { status: 'unknown' };
        } else {
          checked += 1;
          for (const move of movesIn(node.state)) {
            const state = step(node.state, move);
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
