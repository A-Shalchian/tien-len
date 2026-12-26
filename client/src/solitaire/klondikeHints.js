import { HOME, rankOf, suitOf } from './rules.js';
import { COLUMNS, DECK, PILES, WASTE, canMove, cardsAt, inSight, isPile, play, turn } from './klondike.js';

const LIMIT = 4000;
const BATCH = 8;
const SLICE_MS = 7;
const COST = { move: 10, turn: 3 };
const EXTRA = { opens: 0, safe: 0, waste: 10, look: 12, home: 25 };

const keyOf = ({ cols, waste, stock, home }) => `${cols.map(({ down, up }) => `${down.length}:${up}`).join('|')}|${waste}/${stock.length}|${home.map((pile) => pile.length)}`;

function isSafe(state, card) {
  const rank = rankOf(card);
  const suit = suitOf(card);
  return rank <= 2 || (state.home[(suit + 1) & 3].length >= rank - 1 && state.home[(suit + 3) & 3].length >= rank - 1);
}

function movesIn(faces, state) {
  const moves = [];
  const empty = [...COLUMNS].find((place) => !state.cols[place].up.length);
  const add = (from, to, n) => {
    if (canMove(faces, state, { from, to, n })) moves.push({ from, to, n });
  };
  for (const from of [...COLUMNS, WASTE, ...PILES]) {
    const most = COLUMNS.includes(from) ? state.cols[from].up.length : cardsAt(state, from).length;
    if (most) add(from, HOME, 1);
    for (let n = most; n >= 1; n--) {
      for (const to of COLUMNS) {
        const bare = !state.cols[to].up.length;
        if (bare && (to !== empty || (COLUMNS.includes(from) && !state.cols[from].down.length && n === most))) continue;
        add(from, to, n);
      }
    }
  }
  if (canMove(faces, state, turn())) moves.push(turn());
  return moves;
}

function gain(faces, state, move, opened) {
  if (move.from === DECK) return opened.some((id) => !faces[id]) ? EXTRA.look : null;
  if (opened.length) return EXTRA.opens;
  if (move.to === HOME) return isSafe(state, faces[cardsAt(state, move.from)[0]]) ? EXTRA.safe : EXTRA.home;
  return move.from === WASTE ? EXTRA.waste : null;
}

const countHome = (state) => state.home.reduce((sum, pile) => sum + pile.length, 0);

function pathTo(node, last) {
  const path = [{ state: node.state, move: last }];
  for (let at = node; at.before; at = at.before) path.unshift({ state: at.before.state, move: at.move });
  return path;
}

function* search(faces, from, any) {
  if (inSight(from).some((id) => !faces[id])) return { stuck: false, path: null };
  const seen = new Set([keyOf(from)]);
  const waiting = [[{ state: from }]];
  const home = countHome(from);
  let best = null;
  let checked = 0;
  for (let cost = 0; cost < waiting.length && !(best && best.cost <= cost); cost++) {
    for (const node of waiting[cost] ?? []) {
      checked += 1;
      if (checked % BATCH === 0) yield;
      if (checked > LIMIT) return { stuck: false, path: best && pathTo(best.node, best.move) };
      for (const move of movesIn(faces, node.state)) {
        const next = play(faces, node.state, move);
        const now = cost + (move.from === DECK ? COST.turn : COST.move);
        const extra = move.to === HOME && !next.opened.length && countHome(next.state) <= home ? null : gain(faces, node.state, move, next.opened);
        if (extra !== null) {
          if (any) return { stuck: false, path: null };
          if (!best || now + extra < best.cost) best = { cost: now + extra, node, move };
          continue;
        }
        const key = keyOf(next.state);
        if (seen.has(key)) continue;
        seen.add(key);
        (waiting[now] ||= []).push({ state: next.state, move, before: node });
      }
    }
  }
  return { stuck: !best, path: best && pathTo(best.node, best.move) };
}

export function look(faces, state, { any = false } = {}) {
  const steps = search(faces, state, any);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

async function lookSlowly(faces, state, any, isOld) {
  const steps = search(faces, state, any);
  for (;;) {
    const until = performance.now() + SLICE_MS;
    let step = steps.next();
    while (!step.done && performance.now() < until) step = steps.next();
    if (isOld()) return null;
    if (step.done) return step.value;
    await new Promise((done) => setTimeout(done, 0));
  }
}

export function createKlondikeHints(faces) {
  let plan = new Map();
  let asked = 0;
  let checked = 0;
  return {
    stop() {
      asked += 1;
      checked += 1;
    },
    forget() {
      plan = new Map();
    },
    async isStuck(state) {
      checked += 1;
      const mine = checked;
      return Boolean((await lookSlowly(faces, state, true, () => mine !== checked))?.stuck);
    },
    async find(state) {
      asked += 1;
      const mine = asked;
      const ready = plan.get(keyOf(state));
      if (ready) return { move: ready };
      const found = await lookSlowly(faces, state, false, () => mine !== asked);
      if (!found) return null;
      if (!found.path) return { move: null };
      plan = new Map(found.path.map((step) => [keyOf(step.state), step.move]));
      return { move: found.path[0].move };
    },
  };
}

export function bestPlace(faces, state, from, n) {
  const fits = (to) => canMove(faces, state, { from, to, n });
  if (isPile(from)) return null;
  if (fits(HOME)) return HOME;
  const columns = [...COLUMNS].filter(fits);
  const filled = columns.find((to) => state.cols[to].up.length);
  if (filled) return filled;
  const whole = COLUMNS.includes(from) && !state.cols[from].down.length && state.cols[from].up.length === n;
  return whole ? null : columns[0] ?? null;
}
