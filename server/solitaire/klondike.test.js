import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { CARDS, isDeal, shuffledDeal } from '../../client/src/solitaire/rules.js';
import { MAX_MOVES, canMove, cardsAt, finish, firstOpen, play, readMoves, replay, start, turn, writeMoves } from '../../client/src/solitaire/klondike.js';
import { addDays, dayOf, nextMidnight } from './day.js';
import { createKlondikeSearch } from './klondike-solver.js';

process.env.BETTER_AUTH_SECRET = 'test-secret-for-daily-solitaire-0001';
process.env.BETTER_AUTH_URL = 'http://cards.test';
const { createDaily, listSolitaire } = await import('./daily.js');
const { KLONDIKE, newGame, readGame, winnableKlondike } = await import('./klondike.js');
const { createKlondikeRouter } = await import('./routes.js');

const pg = new PGlite();
const db = {
  query: async (sql, params) => {
    const { rows, affectedRows } = await pg.query(sql, params);
    return { rows, rowCount: affectedRows || rows.length };
  },
};

function numbers(seed) {
  let x = seed;
  return (n) => {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
    return (x >> 8) % n;
  };
}

const solve = (deal, limit) => createKlondikeSearch(deal, { limit }).run();
const makeSeeded = (seed) => {
  const next = numbers(seed);
  return winnableKlondike(() => shuffledDeal(next));
};
const DEAL = await makeSeeded(11);
const OTHER = await makeSeeded(77);
const PROOF = solve(DEAL).moves;
const MOVES = writeMoves(PROOF);
const NOON = Date.parse('2026-12-25T17:00:00Z');
const DAY = '2026-12-25';

let now = NOON;
let http;
let base;
const clock = () => now;
const makeDaily = () => createDaily(db, { clock, game: KLONDIKE, makeDeal: async () => DEAL });
const makeRouter = () => createKlondikeRouter({
  daily,
  clock,
  limits: { opens: 200, wins: 200, deals: 5 },
  getUser: async (req) => (req.headers['x-user'] ? { id: req.headers['x-user'] } : null),
  hasAcceptedTerms: async () => true,
});
let daily = makeDaily();
let router = makeRouter();
const app = express();
app.use('/api/solitaire/klondike', (req, res, next) => router(req, res, next));

const said = [];
async function call(user, method, path, body, headers = {}) {
  const res = await fetch(`${base}/api/solitaire/klondike${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.0.0.${said.length % 250}`, ...(user && { 'x-user': user }), ...headers },
    body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
  });
  const text = await res.text();
  said.push(text);
  return { status: res.status, body: JSON.parse(text), cookie: res.headers.get('set-cookie') };
}

const open = (user, headers) => call(user, 'POST', '/daily', {}, headers);
const turnOver = (body) => call(null, 'POST', '/turn', body);
const win = (user, moves = MOVES, day = dayOf(now)) => call(user, 'POST', '/win', { day, moves });
const see = (user) => call(user, 'GET', '/');
const restart = () => {
  daily = makeDaily();
  router = makeRouter();
};

before(async () => {
  await pg.exec(`
    create table "user" (id text primary key, name text, email text, image text, "createdAt" timestamptz default now());
    create table "session" (id text primary key, "userId" text references "user"(id));
    create table "account" (id text primary key, "accountId" text, "providerId" text, "userId" text references "user"(id));
  `);
  const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
  await pg.exec(schema);
  await pg.exec(schema);
  for (const [id, name] of [['ana', 'Ana Smith'], ['ben', 'Ben Jones']]) {
    await db.query('insert into "user" (id, name) values ($1, $2)', [id, name]);
    await db.query('insert into profiles (user_id, terms_accepted_at) values ($1, now())', [id]);
  }
  app.set('trust proxy', true);
  http = createServer(app);
  await new Promise((done) => http.listen(0, done));
  base = `http://localhost:${http.address().port}`;
});

beforeEach(async () => {
  now = NOON;
  restart();
  await db.query('delete from klondike_plays');
  await db.query('delete from klondike_days');
});

after(async () => {
  http.close();
  await pg.close();
});

function faces(cards) {
  const known = Array(52).fill('');
  for (const [id, card] of Object.entries(cards)) known[id] = card;
  return known;
}

function deckOf(top) {
  const rest = [...CARDS].filter((card) => !Object.values(top).includes(card));
  return Array.from({ length: 52 }, (_, id) => top[id] ?? rest.shift()).join('');
}

test('the cards are dealt as klondike', () => {
  const state = start(1);
  assert.deepEqual(state.cols.map(({ down, up }) => [down.length, up.length]), [[0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1]]);
  assert.equal(state.stock.length, 24);
  const all = [...state.cols.flatMap(({ down, up }) => [...down, ...up]), ...state.stock];
  assert.equal(new Set(all).size, 52);
  assert.deepEqual(firstOpen(), state.cols.map(({ up }) => up[0]));
});

test('the deck gives 1 or 3 cards and goes round again in the same order', () => {
  for (const draw of [1, 3]) {
    let state = start(draw);
    const first = [];
    while (state.stock.length) {
      const next = play(DEAL, state, turn());
      assert.equal(next.opened.length, draw);
      first.push(...next.opened);
      state = next.state;
    }
    assert.equal(new Set(first).size, 24);
    assert.equal(state.through, true);
    state = play(DEAL, state, turn()).state;
    assert.equal(state.waste.length, 0);
    assert.deepEqual(play(DEAL, state, turn()).opened, first.slice(0, draw));
  }
});

test('columns take one lower in the other color, and only a king goes in an empty one', () => {
  const card = (rank, suit) => CARDS[(rank - 1) * 4 + suit];
  const [s0, s1, s2] = firstOpen();
  const deal = deckOf({ [s0]: card(13, 1), [s1]: card(12, 0), [s2]: card(11, 0), 28: card(1, 2) });
  let state = start(1);
  assert.equal(canMove(deal, state, { from: '1', to: '0', n: 1 }), true);
  assert.equal(canMove(deal, state, { from: '2', to: '1', n: 1 }), false);
  assert.equal(canMove(deal, state, { from: '1', to: 'H', n: 1 }), false);
  assert.equal(canMove(deal, state, { from: '1', to: '0', n: 2 }), false);
  assert.equal(canMove(deal, state, { from: 'w', to: 'H', n: 1 }), false);
  state = play(deal, state, turn()).state;
  assert.equal(canMove(deal, state, { from: 'w', to: 'H', n: 1 }), true);
  state = play(deal, state, { from: 'w', to: 'H', n: 1 }).state;
  assert.deepEqual(state.home[2], [28]);
  const moved = play(deal, state, { from: '1', to: '0', n: 1 });
  assert.equal(moved.opened.length, 1);
  const bare = { ...state, cols: state.cols.map((col, i) => (i === 3 ? { down: [], up: [] } : col)) };
  assert.equal(canMove(deal, bare, { from: '0', to: '3', n: 1 }), true);
  assert.equal(canMove(deal, bare, { from: '1', to: '3', n: 1 }), false);
});

test('a card the player cannot see never makes a legal move', () => {
  const known = faces({});
  const state = start(1);
  for (const from of '0123456w') for (const to of '0123456H') assert.equal(canMove(known, state, { from, to, n: 1 }), false);
  assert.equal(canMove(known, state, turn()), true);
});

test('the proof of the solver plays through to a win on many deals', () => {
  let won = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const deal = shuffledDeal(numbers(seed));
    const result = solve(deal, 1000);
    if (result.status !== 'won') {
      assert.equal(result.moves, undefined);
      continue;
    }
    won += 1;
    const played = replay(deal, 1, writeMoves(result.moves));
    assert.equal(played.won, true);
    const { state } = finish(deal, played.state);
    assert.deepEqual(state.home.map((pile) => pile.length), [13, 13, 13, 13]);
  }
  assert.ok(won > 20);
});

test('a daily deal is never one the solver gave up on', async () => {
  const lost = [];
  for (let seed = 1; lost.length < 3; seed++) {
    const deal = shuffledDeal(numbers(seed));
    if (solve(deal, 1000).status !== 'won') lost.push(deal);
  }
  const queue = [...lost, DEAL];
  assert.equal(await winnableKlondike(() => queue.shift()), DEAL);
});

test('looking for a deal lets the server do other work', async () => {
  let looking = true;
  let worst = 0;
  const watch = (async () => {
    while (looking) {
      const before = performance.now();
      await new Promise((done) => setImmediate(done));
      worst = Math.max(worst, performance.now() - before);
    }
  })();
  for (let i = 0; i < 5; i++) await makeSeeded(100 + i);
  looking = false;
  await watch;
  assert.ok(worst < 250, `${worst} ms`);
});

test('every reply holds only cards that were turned over', async () => {
  said.length = 0;
  const opened = await open('ana');
  let known = opened.body.seen;
  assert.deepEqual(Object.keys(known).map(Number).sort((a, b) => a - b), [...firstOpen()].sort((a, b) => a - b));
  assert.equal(opened.body.deal, undefined);
  let state = start(1);
  for (let i = 0; i < PROOF.length; i++) {
    const next = play(DEAL, state, PROOF[i]);
    state = next.state;
    if (next.opened.every((id) => known[id])) continue;
    const { status, body } = await turnOver({ day: DAY, moves: writeMoves(PROOF.slice(0, i + 1)) });
    assert.equal(status, 200);
    const hidden = new Set([...state.cols.flatMap(({ down }) => down), ...state.stock.filter((id) => !known[id])]);
    for (const [id, card] of Object.entries(body.seen)) {
      assert.equal(card, DEAL[id]);
      assert.equal(hidden.has(Number(id)), false, `card ${id} is still hidden`);
    }
    known = { ...known, ...body.seen };
  }
  await see('ana');
  await open(null);
  for (const moves of ['H', '0H1', 'D'.repeat(20000), 'w', null]) await turnOver({ day: DAY, moves });
  now += 60000;
  await win('ana', 'DDD');
  await win('ana');
  assert.ok(said.length > 20);
  for (const text of said) {
    assert.equal(text.includes(DEAL), false);
    assert.equal(/"deal"/.test(text), false);
  }
});

test('illegal and made up moves are refused without telling anything', async () => {
  const known = replay(DEAL, 1, '').state;
  const illegal = [];
  for (const from of '0123456wabcd') for (const to of '0123456H') if (!canMove(DEAL, known, { from, to, n: 1 })) illegal.push(`${from}${to}1`);
  assert.ok(illegal.length > 50);
  for (const moves of [...illegal.slice(0, 40), 'x', 'D0', 'DwD1', '009', '0H-', '70', '__p', 5, [MOVES], {}, 'D'.repeat(MAX_MOVES + 1)]) {
    const { status, body } = await turnOver({ day: DAY, moves });
    assert.equal(status, 400, String(moves).slice(0, 10));
    assert.deepEqual(Object.keys(body).sort(), ['error', 'lost']);
  }
  await open('ana');
  now += 60000;
  for (const moves of [MOVES.slice(0, 30), '', 'xyz', `0H1${MOVES}`, null, writeMoves(solve(OTHER).moves)]) {
    assert.equal((await win('ana', moves)).status, 400);
  }
  assert.equal((await see('ana')).body.me.win, null);
  assert.equal(readMoves('D'.repeat(MAX_MOVES + 1)), null);
});

test('only today and yesterday can be played, never a day ahead', async () => {
  await daily.prepare();
  const tomorrow = addDays(DAY, 1);
  assert.equal((await db.query('select * from klondike_days')).rows.length, 2);
  for (const day of [tomorrow, addDays(DAY, 2), addDays(DAY, -1), addDays(DAY, -2), '', null, 7, ['2026-12-25']]) {
    const { status, body } = await turnOver({ day, moves: 'D' });
    assert.equal(status, 409, String(day));
    assert.equal(body.seen, undefined);
  }
  assert.equal((await db.query('select * from klondike_days')).rows.length, 2);
  now = nextMidnight(NOON) + 1000;
  assert.equal((await turnOver({ day: DAY, moves: 'D' })).status, 200);
  assert.equal((await turnOver({ day: tomorrow, moves: 'D' })).status, 200);
  now += 24 * 3600000;
  assert.equal((await turnOver({ day: DAY, moves: 'D' })).status, 409);
});

test('a game goes on after the server restarts', async () => {
  await open('ana');
  const half = writeMoves(PROOF.slice(0, 60));
  const first = await turnOver({ day: DAY, moves: half });
  const { body: random } = await call('ana', 'POST', '/deal', { draw: 3 });
  const beforeIt = await turnOver({ token: random.token, moves: 'DDDD' });
  now += 100000;
  restart();
  assert.deepEqual((await turnOver({ day: DAY, moves: half })).body, first.body);
  assert.deepEqual((await turnOver({ token: random.token, moves: 'DDDD' })).body, beforeIt.body);
  assert.equal((await open('ana')).body.me.elapsedMs, 100000);
  now += 20000;
  assert.deepEqual((await win('ana')).body.me.win, { seconds: 120, moves: PROOF.length, place: 1 });
});

test('only the first win counts', async () => {
  await open('ana');
  now += 100000;
  const both = await Promise.all([win('ana'), win('ana')]);
  assert.deepEqual(both.map((r) => r.body.counted).sort(), [false, true]);
  now += 50000;
  const again = await win('ana', `D${'D'.repeat(24)}${MOVES}`);
  assert.equal(again.body.counted, false);
  const { body } = await see('ana');
  assert.deepEqual(body.board.map((r) => [r.seconds, r.moves]), [[100, PROOF.length]]);
});

test('a win has to be opened first and take a believable time', async () => {
  assert.equal((await win('ana')).status, 409);
  assert.equal((await win(null)).status, 401);
  await open('ana');
  now += 5000;
  assert.equal((await win('ana')).status, 400);
  assert.equal((await see('ana')).body.board.length, 0);
});

test('midnight closes the deal, names the winner and keeps the streak', async () => {
  await open('ana');
  await open('ben');
  now += 90000;
  await win('ana');
  now = nextMidnight(NOON) + 1000;
  const late = await win('ben', MOVES, DAY);
  assert.equal(late.status, 409);
  assert.equal(late.body.closed, true);
  const { body } = await see('ana');
  assert.equal(body.day, '2026-12-26');
  assert.deepEqual(body.board, []);
  assert.equal(body.yesterday.name, 'Ana S.');
  assert.deepEqual([body.me.streak, body.me.opened], [1, false]);
});

test('the freecell board, times and streaks are apart from klondike', async () => {
  await db.query('insert into solitaire_days values ($1, $2) on conflict do nothing', [DAY, DEAL]);
  await db.query('insert into solitaire_plays values ($1, $2, now(), now(), 70, 90)', [DAY, 'ana']);
  const { body } = await see('ana');
  assert.deepEqual([body.board.length, body.me.streak, body.me.opened], [0, 0, false]);
  await open('ana');
  now += 80000;
  await win('ana');
  const freecell = createDaily(db, { clock });
  const other = await freecell.overview('ana');
  assert.deepEqual(other.me.win, { seconds: 70, moves: 90, place: 1 });
  assert.deepEqual((await listSolitaire('ana', db)).map((p) => p.seconds), [70]);
  assert.deepEqual((await listSolitaire('ana', db, KLONDIKE)).map((p) => p.seconds), [80]);
  await db.query('delete from solitaire_plays');
});

test('signed out people play the same deal, and the clock follows them when they sign in', async () => {
  const anon = await open(null);
  assert.equal(anon.body.me, null);
  assert.deepEqual(anon.body.seen, (await open('ben')).body.seen);
  assert.match(anon.cookie, /^klondike_opened=.*HttpOnly/);
  assert.equal((await turnOver({ day: DAY, moves: 'D' })).body.seen[28], DEAL[28]);
  assert.equal((await call(null, 'POST', '/deal')).status, 401);
  now += 600000;
  const sent = anon.cookie.split(';')[0];
  assert.equal((await open('ana', { cookie: sent.replace('klondike_opened', 'solitaire_opened') })).body.me.elapsedMs, 0);
  await db.query('delete from klondike_plays');
  assert.equal((await open('ana', { cookie: sent })).body.me.elapsedMs, 600000);
});

test('random games are hidden too, differ, and cannot be made up', async () => {
  const one = (await call('ana', 'POST', '/deal', { draw: 1 })).body;
  const three = (await call('ana', 'POST', '/deal', { draw: 3 })).body;
  assert.deepEqual(Object.keys(one).sort(), ['seen', 'token']);
  assert.equal(Object.keys(one.seen).length, 7);
  assert.notDeepEqual(one.seen, three.seen);
  assert.equal(Object.keys((await turnOver({ token: one.token, moves: 'D' })).body.seen).length, 8);
  assert.equal(Object.keys((await turnOver({ token: three.token, moves: 'D' })).body.seen).length, 10);
  const swapped = one.token.replace(/^1/, '3');
  const last = one.token.at(-1) === 'A' ? 'B' : 'A';
  for (const token of [swapped, `${one.token.slice(0, -2)}${last}${last}`, '', null, 5, {}, one.token.split('.')[0]]) {
    const { status, body } = await turnOver({ token, moves: 'D' });
    assert.equal(status, 404, String(token));
    assert.equal(body.gone, true);
  }
  assert.equal((await db.query('select * from klondike_plays')).rows.length, 0);
});

test('random games use the whole deck evenly', () => {
  const first = new Map();
  for (let i = 0; i < 1040; i++) {
    const { token, deal } = newGame(1);
    assert.ok(isDeal(deal));
    if (i < 20) assert.equal(readGame(token).deal, deal);
    first.set(deal[0], (first.get(deal[0]) ?? 0) + 1);
  }
  assert.equal(first.size, 52);
  assert.ok(Math.max(...first.values()) < 50);
});

test('the rest plays itself once every card is face up, in both draws', () => {
  for (const draw of [1, 3]) {
    let state = start(draw);
    state = { ...state, cols: state.cols.map(({ down, up }) => ({ down: [], up: [...down, ...up] })) };
    const sorted = deckOf({});
    assert.equal(finish(sorted, state), null);
  }
  const played = replay(DEAL, 1, MOVES);
  const { sent } = finish(DEAL, played.state);
  const left = 52 - played.state.home.flat().length;
  assert.equal(sent.length, left);
  assert.equal(finish(faces({}), { ...played.state }), null);
  assert.equal(cardsAt(played.state, '0', 9).length, 0);
});

test('a deleted account leaves no klondike results', async () => {
  await db.query(`insert into "user" (id, name) values ('leaver', 'Leaver')`);
  await db.query(`insert into profiles (user_id, terms_accepted_at) values ('leaver', now())`);
  await open('leaver');
  now += 60000;
  await win('leaver');
  assert.equal((await see(null)).body.board.length, 1);
  const { eraseAccount } = await import('../profile.js');
  await eraseAccount(db, 'leaver');
  assert.equal((await listSolitaire('leaver', db, KLONDIKE)).length, 0);
  assert.equal((await see(null)).body.board.length, 0);
});
