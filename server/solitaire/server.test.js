import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { shuffledDeal, start, writeMoves } from '../../client/src/solitaire/rules.js';
import { solve } from '../../client/src/solitaire/solver.js';
import { addDays, dayOf, nextMidnight, startOf } from './day.js';

process.env.BETTER_AUTH_SECRET = 'test-secret-for-daily-solitaire-0001';
process.env.BETTER_AUTH_URL = 'http://cards.test';
const { createDaily, listSolitaire, winnableDeal } = await import('./daily.js');
const { createSolitaireRouter, readOpened, writeOpened } = await import('./routes.js');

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

const DEAL = await winnableDeal(() => shuffledDeal(numbers(11)));
const MOVES = writeMoves(solve(start(DEAL).state).moves);
const NOON = Date.parse('2026-12-25T17:00:00Z');
const HOUR = 3600000;

let now = NOON;
let http;
let base;
const clock = () => now;
const makeDaily = () => createDaily(db, { clock, makeDeal: async () => DEAL });
let daily = makeDaily();

const app = express();
const limits = { opens: 200, wins: 200, deals: 5 };
app.use('/api/solitaire', (req, res, next) => router(req, res, next));
const makeRouter = () => createSolitaireRouter({
  daily,
  clock,
  limits,
  getUser: async (req) => (req.headers['x-user'] ? { id: req.headers['x-user'] } : null),
  hasAcceptedTerms: async (id) => id !== 'newcomer',
});
let router = makeRouter();

async function call(user, method, path, body, headers = {}) {
  const res = await fetch(`${base}/api/solitaire${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(user && { 'x-user': user }), ...headers },
    body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
  });
  return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie') };
}

const open = (user, headers) => call(user, 'POST', '/daily', {}, headers);
const win = (user, moves = MOVES, day = dayOf(now)) => call(user, 'POST', '/win', { day, moves });
const see = (user) => call(user, 'GET', '/');

async function playDay(user, seconds) {
  await open(user);
  now += seconds * 1000;
  return win(user);
}

before(async () => {
  await pg.exec(`
    create table "user" (id text primary key, name text, email text, image text, "createdAt" timestamptz default now());
    create table "session" (id text primary key, "userId" text references "user"(id));
    create table "account" (id text primary key, "accountId" text, "providerId" text, "userId" text references "user"(id));
  `);
  const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
  await pg.exec(schema);
  await pg.exec(schema);
  for (const [id, name] of [['ana', 'Ana Smith'], ['ben', 'Ben Jones'], ['cam', 'Cam'], ['newcomer', 'New']]) {
    await db.query('insert into "user" (id, name, image) values ($1, $2, $3)', [id, name, 'https://lh3.googleusercontent.com/x']);
    if (id !== 'newcomer') await db.query('insert into profiles (user_id, terms_accepted_at) values ($1, now())', [id]);
  }
  http = createServer(app);
  await new Promise((done) => http.listen(0, done));
  base = `http://localhost:${http.address().port}`;
});

beforeEach(async () => {
  now = NOON;
  daily = makeDaily();
  router = makeRouter();
  await db.query('delete from solitaire_plays');
  await db.query('delete from solitaire_days');
  await db.query('update profiles set display_name = null, hide_avatar = false, hide_from_leaderboard = false, private_profile = false');
});

after(async () => {
  http.close();
  await pg.close();
});

test('the day changes at midnight in toronto, also when the clocks change', () => {
  assert.equal(dayOf(Date.parse('2026-12-25T04:59:59Z')), '2026-12-24');
  assert.equal(dayOf(Date.parse('2026-12-25T05:00:00Z')), '2026-12-25');
  assert.equal(dayOf(Date.parse('2026-07-01T03:59:59Z')), '2026-06-30');
  assert.equal(dayOf(Date.parse('2026-07-01T04:00:00Z')), '2026-07-01');
  const hours = (day) => (startOf(addDays(day, 1)) - startOf(day)) / HOUR;
  assert.equal(hours('2026-03-08'), 23);
  assert.equal(hours('2026-11-01'), 25);
  assert.equal(hours('2026-12-31'), 24);
  assert.equal(nextMidnight(NOON) - NOON, 12 * HOUR);
});

test('a daily deal is always one the solver won', async () => {
  let asked = 0;
  const lost = 'ABCD'.repeat(13);
  const cards = await winnableDeal(() => {
    asked += 1;
    return asked === 1 ? [...shuffledDeal(numbers(4))].join('') : DEAL;
  });
  assert.equal(solve(start(cards).state).status, 'won');
  assert.notEqual(cards, lost);
});

test('everyone gets the same deal and a restart keeps it', async () => {
  let made = 0;
  const fresh = () => createDaily(db, { clock, makeDeal: async () => { made += 1; return made === 1 ? DEAL : shuffledDeal(numbers(made)); } });
  daily = fresh();
  router = makeRouter();
  const answers = await Promise.all([open('ana'), open('ben'), open(null)]);
  daily = fresh();
  router = makeRouter();
  answers.push(await open('cam'));
  assert.deepEqual(new Set(answers.map((a) => a.body.deal)), new Set([DEAL]));
  assert.equal(made, 1);
  assert.equal(answers[0].body.day, '2026-12-25');
  assert.equal(answers[0].body.endsInMs, 12 * HOUR);
});

test('the clock starts on the first open and survives reopening and a restart', async () => {
  assert.equal((await open('ana')).body.me.elapsedMs, 0);
  now += 60000;
  assert.equal((await open('ana')).body.me.elapsedMs, 60000);
  daily = makeDaily();
  router = makeRouter();
  now += 60000;
  const done = await win('ana');
  assert.equal(done.body.counted, true);
  assert.deepEqual(done.body.me.win, { seconds: 120, moves: MOVES.length / 3, place: 1 });
});

test('only the first win counts', async () => {
  await playDay('ana', 100);
  now += 50000;
  const again = await win('ana');
  assert.equal(again.status, 200);
  assert.equal(again.body.counted, false);
  assert.equal(again.body.me.win.seconds, 100);
  await open('ana');
  assert.equal((await see('ana')).body.board.length, 1);
});

test('two wins at the same moment count once', async () => {
  await open('ana');
  now += 90000;
  const both = await Promise.all([win('ana'), win('ana')]);
  assert.deepEqual(both.map((r) => r.body.counted).sort(), [false, true]);
});

test('a time or a win made up by the client is refused', async () => {
  assert.equal((await win('ana')).status, 409);
  await open('ana');
  now += 60000;
  for (const moves of [MOVES.slice(0, -3), '', 'xyz', `${MOVES}0a1`, null, 5, [MOVES], '0'.repeat(7000)]) {
    assert.equal((await win('ana', moves)).status, 400, String(moves).slice(0, 20));
  }
  const claimed = await call('ana', 'POST', '/win', { day: '2026-12-25', moves: MOVES, seconds: 1, startedAt: now, userId: 'ben', won: true });
  assert.equal(claimed.body.me.win.seconds, 60);
  assert.equal((await see('ben')).body.me.opened, false);
});

test('a win faster than a person can play is refused', async () => {
  await open('ana');
  now += 5000;
  const { status, body } = await win('ana');
  assert.equal(status, 400);
  assert.equal(body.error, 'That was too fast to count.');
  assert.equal((await see('ana')).body.board.length, 0);
});

test('signed out people get the deal but no place, and strangers to the terms wait', async () => {
  const anon = await open(null);
  assert.equal(anon.body.deal, DEAL);
  assert.equal(anon.body.me, null);
  assert.equal((await win(null)).status, 401);
  assert.equal((await call(null, 'POST', '/deal')).status, 401);
  assert.equal((await open('newcomer')).body.needsConsent, true);
  assert.equal((await db.query('select * from solitaire_plays')).rows.length, 0);
});

test('practising signed out in the same browser starts the clock there', async () => {
  const { cookie } = await open(null);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  const sent = { cookie: `other=1; ${cookie.split(';')[0]}` };
  now += 10 * 60000;
  assert.equal((await open(null, sent)).cookie, null);
  assert.equal((await open('ana', sent)).body.me.elapsedMs, 10 * 60000);
  now += 60000;
  assert.equal((await win('ana')).body.me.win.seconds, 660);
});

test('a changed or old cookie does nothing', async () => {
  const value = writeOpened(now - 60000);
  assert.equal(readOpened(`solitaire_opened=${value}`), now - 60000);
  for (const bad of [value.replace(/^\d/, '2'), `${now}.`, `${now}`, '', 'x.y', `${value}x`]) assert.equal(readOpened(`solitaire_opened=${bad}`), null, bad);
  assert.equal(readOpened(undefined), null);
  const old = { cookie: `solitaire_opened=${writeOpened(now - 30 * HOUR)}` };
  assert.equal((await open('ana', old)).body.me.elapsedMs, 0);
  const ahead = { cookie: `solitaire_opened=${writeOpened(now + HOUR)}` };
  assert.equal((await open('ben', ahead)).body.me.elapsedMs, 0);
});

test('the leaderboard goes by time, then fewest moves', async () => {
  await db.query('insert into solitaire_days values ($1, $2)', ['2026-12-25', DEAL]);
  for (const [user, seconds, moves] of [['ana', 200, 90], ['ben', 200, 80], ['cam', 199, 150]]) {
    await db.query('insert into solitaire_plays values ($1, $2, now(), now(), $3, $4)', ['2026-12-25', user, seconds, moves]);
  }
  const { body } = await see('ana');
  assert.deepEqual(body.board.map((r) => [r.name, r.seconds, r.moves, r.isMe]), [['Cam', 199, 150, false], ['Ben J.', 200, 80, false], ['Ana S.', 200, 90, true]]);
  assert.equal(body.me.win.place, 3);
  assert.equal((await see(null)).body.me, null);
});

test('the leaderboard respects names, hidden pictures, private profiles and people who left it', async () => {
  await playDay('ana', 100);
  now = NOON;
  await playDay('ben', 90);
  now = NOON;
  await playDay('cam', 80);
  await db.query(`update profiles set display_name = 'Queen', hide_avatar = true, private_profile = true where user_id = 'ana'`);
  await db.query(`update profiles set hide_from_leaderboard = true where user_id = 'cam'`);
  const { body } = await see('ana');
  assert.deepEqual(body.board.map((r) => [r.name, r.id, r.image]), [['Ben J.', 'ben', 'https://lh3.googleusercontent.com/x'], ['Queen', null, null]]);
  assert.equal(body.me.win.place, 2);
  const cam = (await see('cam')).body.me;
  assert.equal(cam.hidden, true);
  assert.deepEqual(cam.win, { seconds: 80, moves: MOVES.length / 3, place: null });
});

test('midnight closes the deal, empties the board and names the winner', async () => {
  await playDay('ana', 100);
  await open('ben');
  now = nextMidnight(NOON) + 1000;
  const late = await win('ben', MOVES, '2026-12-25');
  assert.equal(late.status, 409);
  assert.equal(late.body.closed, true);
  const { body } = await see('ben');
  assert.equal(body.day, '2026-12-26');
  assert.deepEqual(body.board, []);
  assert.equal(body.yesterday.name, 'Ana S.');
  assert.equal(body.me.opened, false);
});

test('the streak grows a day at a time and ends after a missed day', async () => {
  const streak = async () => (await see('ana')).body.me.streak;
  assert.equal(await streak(), 0);
  for (const day of [1, 2, 3]) {
    now = NOON + (day - 1) * 24 * HOUR;
    await playDay('ana', 60);
    assert.equal(await streak(), day);
  }
  now = NOON + 3 * 24 * HOUR;
  await open('ana');
  assert.equal(await streak(), 3);
  now = NOON + 4 * 24 * HOUR;
  assert.equal(await streak(), 0);
  await playDay('ana', 60);
  assert.equal(await streak(), 1);
});

test('practice deals are random, need an account and have a limit', async () => {
  const deals = await Promise.all([1, 2, 3].map(() => call('ana', 'POST', '/deal')));
  assert.equal(new Set(deals.map((d) => d.body.deal)).size, 3);
  for (let i = 0; i < 2; i++) await call('ana', 'POST', '/deal');
  assert.equal((await call('ana', 'POST', '/deal')).status, 429);
  assert.equal((await db.query('select * from solitaire_plays')).rows.length, 0);
});

test('a broken body is refused', async () => {
  const res = await fetch(`${base}/api/solitaire/win`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-user': 'ana' }, body: '{' });
  assert.equal(res.status, 400);
  const big = await call('ana', 'POST', '/win', { moves: '0'.repeat(20000) });
  assert.equal(big.status, 413);
});

test('the download has the plays and a deleted account leaves none', async () => {
  await playDay('ana', 100);
  const [play] = await listSolitaire('ana', db);
  assert.deepEqual([play.day, play.seconds, play.moves], ['2026-12-25', 100, MOVES.length / 3]);
  await db.query(`insert into "user" (id, name) values ('leaver', 'Leaver')`);
  await db.query(`insert into profiles (user_id, terms_accepted_at) values ('leaver', now())`);
  now = NOON;
  await playDay('leaver', 50);
  assert.equal((await see('ana')).body.board.length, 2);
  const { eraseAccount } = await import('../profile.js');
  await eraseAccount(db, 'leaver');
  assert.equal((await listSolitaire('leaver', db)).length, 0);
  assert.equal((await see('ana')).body.board.length, 1);
});
