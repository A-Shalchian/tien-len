import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import express from 'express';
import { count, countMatch, recordError, createStats } from './stats.js';
import { levelOf, deviceOf } from './admin-data.js';
import { pool, transaction } from './db.js';
import { useMemoryDatabase } from './memory-db.js';

process.env.ADMIN_EMAILS = 'owner@test.local';
process.env.BETTER_AUTH_SECRET = 'test-secret-for-the-admin-page-00001';
process.env.BETTER_AUTH_URL = 'http://cards.test';
const { createAdminRouter } = await import('./admin.js');
const { migrate } = await import('./migrate.js');

const pg = await useMemoryDatabase();
const stats = createStats({ run: transaction, version: 'abc1234' });

const PEOPLE = {
  owner: ['owner@test.local', true],
  player: ['player@test.local', true],
  farmer: ['farmer@test.local', true],
  feeder: ['feeder@test.local', true],
  friend: ['friend@test.local', true],
};

function cookieFor(token) {
  const signature = createHmac('sha256', process.env.BETTER_AUTH_SECRET).update(token).digest('base64');
  return `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`;
}

async function signIn(id) {
  await pool.query(
    `insert into "session" (id, "userId", token, "expiresAt", "createdAt", "updatedAt", "ipAddress", "userAgent")
     values ($1, $1, $2, now() + interval '30 days', now(), now(), '203.0.113.9', $3)`,
    [id, `token-of-${id}`, 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36'],
  );
}

let tables;
const closed = [];
const deps = {
  live: () => ({
    tienlen: { rooms: tables.tienlen.map((code) => ({ code })) },
    hokm: { rooms: tables.hokm.map((code) => ({ code })) },
    pasur: { rooms: tables.pasur.map((code) => ({ code })) },
    khabis: { rooms: tables.khabis.map((code) => ({ code })) },
  }),
  close: { tienlen: (code) => closed.push(`tienlen ${code}`), hokm: (code) => closed.push(`hokm ${code}`), pasur: (code) => closed.push(`pasur ${code}`), khabis: (code) => closed.push(`khabis ${code}`) },
  emotes: { list: () => [{ id: 'gg', status: 'approved' }], setStatus: async (id) => id === 'gg' },
  saveCounts: stats.flush,
};
const router = createAdminRouter(deps);
const app = express();
app.use('/api/admin', router);
const http = createServer(app);
let base;

async function call(person, method, path, body, headers = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { ...(person && { cookie: cookieFor(`token-of-${person}`) }), 'content-type': 'application/json', origin: 'http://cards.test', ...headers },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  return { status: res.status, body: await res.json(), headers: res.headers };
}
const owner = (method, path, body, headers) => call('owner', method, `/api/admin${path}`, body, headers);
const log = async () => (await pool.query('select admin_id, action, target, details from admin_log order by id')).rows;

const endpoints = router.stack.filter((layer) => layer.route).flatMap(({ route }) => Object.keys(route.methods)
  .map((method) => [method.toUpperCase(), route.path.replace(':code', 'ABCD').replace(':id', 'player')]));

async function hand(id, results, stake = 10) {
  await pool.query(`insert into online_hands (id, stake, data) values ($1, $2, '{}')`, [id, stake]);
  for (const [seat, [userId, chips]] of results.entries()) {
    await pool.query(
      `insert into online_hand_players (hand_id, seat, user_id, name, place, points, chips) values ($1, $2, $3, 'P', $4, 0, $5)`,
      [id, seat, userId, chips > 0 ? 1 : 2, chips],
    );
    await pool.query(`insert into chip_ledger (user_id, amount, reason, game_id) values ($1, $2, 'online', $3)`, [userId, chips, id]);
  }
}

before(async () => {
  await migrate();
  await migrate();
  for (const [id, [email, verified]] of Object.entries(PEOPLE)) {
    await pool.query('insert into "user" (id, name, email, "emailVerified") values ($1, $1, $2, $3)', [id, email, verified]);
    await pool.query(`insert into chip_ledger (user_id, amount, reason) values ($1, 1000, 'signup')`, [id]);
  }
  await signIn('owner');
  await signIn('player');
  await new Promise((resolve) => http.listen(0, resolve));
  base = `http://localhost:${http.address().port}`;
});

beforeEach(async () => {
  tables = { tienlen: ['ABCD'], hokm: ['WXYZ'], pasur: ['PQRS'], khabis: ['KHAB'] };
  closed.length = 0;
  await pool.query('delete from admin_log');
});

after(async () => {
  http.close();
  await pg.close();
});

async function refused(person, why) {
  for (const [method, path] of [...endpoints, ['GET', '/nothing'], ['GET', '/']]) {
    const { status, body } = await call(person, method, `/api/admin${path}`, { userId: 'player', amount: 5, status: 'approved' });
    assert.equal(status, 404, `${why}: ${method} ${path}`);
    assert.deepEqual(body, { error: 'Not found' });
  }
  assert.deepEqual(closed, []);
  assert.deepEqual(await log(), []);
}

test('the list of tested endpoints is complete', () => {
  assert.deepEqual(endpoints.map((e) => e.join(' ')).sort(), [
    'GET /emotes', 'GET /live', 'GET /overview', 'GET /users', 'GET /users/player',
    'POST /chips', 'POST /emotes/player', 'POST /hokm/ABCD/close', 'POST /khabis/ABCD/close', 'POST /pasur/ABCD/close', 'POST /rooms/ABCD/close',
  ]);
});

test('a signed-out visitor is refused on every endpoint', () => refused(null, 'signed out'));

test('a normal player is refused on every endpoint', () => refused('player', 'player'));

test('a made-up sign-in is refused on every endpoint', () => refused('nobody', 'unknown token'));

test('the owner address without a verified email is refused on every endpoint', async () => {
  await pool.query('update "user" set "emailVerified" = false where id = $1', ['owner']);
  try {
    await refused('owner', 'unverified');
  } finally {
    await pool.query('update "user" set "emailVerified" = true where id = $1', ['owner']);
  }
  assert.equal((await owner('GET', '/live')).status, 200);
});

test('an expired sign-in is refused', async () => {
  await pool.query(`update "session" set "expiresAt" = now() - interval '1 minute' where id = 'owner'`);
  assert.equal((await owner('GET', '/live')).status, 404);
  await pool.query(`delete from "session" where id = 'owner'`);
  await signIn('owner');
});

test('nobody is an admin while ADMIN_EMAILS is empty', async () => {
  const saved = process.env.ADMIN_EMAILS;
  try {
    for (const value of ['', ' , ']) {
      process.env.ADMIN_EMAILS = value;
      assert.equal((await owner('GET', '/live')).status, 404);
    }
  } finally {
    process.env.ADMIN_EMAILS = saved;
  }
  assert.equal((await owner('GET', '/live')).status, 200);
});

test('changes from another site are refused', async () => {
  for (const [method, path] of endpoints.filter(([m]) => m !== 'GET')) {
    assert.equal((await owner(method, path, {}, { origin: 'https://evil.test' })).status, 403);
    assert.equal((await owner(method, path, {}, { 'content-type': 'text/plain' })).status, 403);
  }
  assert.deepEqual(closed, []);
});

test('closing a table in either game is logged', async () => {
  assert.equal((await owner('POST', '/rooms/abcd/close')).status, 200);
  assert.equal((await owner('POST', '/hokm/wxyz/close')).status, 200);
  assert.equal((await owner('POST', '/hokm/ABCD/close')).status, 404);
  assert.equal((await owner('POST', '/pasur/pqrs/close')).status, 200);
  assert.equal((await owner('POST', '/khabis/khab/close')).status, 200);
  assert.deepEqual(closed, ['tienlen ABCD', 'hokm WXYZ', 'pasur PQRS', 'khabis KHAB']);
  assert.deepEqual((await log()).map((r) => [r.admin_id, r.action, r.target]), [['owner', 'close-room', 'ABCD'], ['owner', 'close-hokm', 'WXYZ'], ['owner', 'close-pasur', 'PQRS'], ['owner', 'close-khabis', 'KHAB']]);
});

test('chip changes need a recent sign-in and are logged', async () => {
  await pool.query(`update "session" set "createdAt" = now() - interval '25 hours' where id = 'owner'`);
  const stale = await owner('POST', '/chips', { userId: 'friend', amount: 50 });
  assert.equal(stale.status, 403);
  assert.equal(stale.body.reauth, true);
  await pool.query(`update "session" set "createdAt" = now() where id = 'owner'`);
  assert.equal((await owner('POST', '/chips', { userId: 'friend', amount: 50 })).body.balance, 1050);
  assert.equal((await owner('POST', '/chips', { userId: 'friend', amount: -5000 })).status, 400);
  assert.equal((await owner('POST', '/chips', { userId: 'nobody', amount: 5 })).status, 404);
  assert.deepEqual((await log()).map((r) => [r.action, r.target, r.details.amount]), [['chips', 'friend', 50]]);
});

test('emote decisions are logged', async () => {
  assert.equal((await owner('POST', '/emotes/gg', { status: 'approved' })).status, 200);
  assert.equal((await owner('POST', '/emotes/nope', { status: 'approved' })).status, 400);
  assert.deepEqual((await log()).map((r) => [r.action, r.target]), [['emote', 'gg']]);
});

test('the overview counts games, limits, errors, movers and one-sided pairs', async () => {
  for (let i = 0; i < 6; i++) await hand(`farm-${i}`, [['farmer', 100], ['feeder', -100]]);
  for (let i = 0; i < 6; i++) await hand(`fair-${i}`, [['player', i % 2 ? 100 : -100], ['friend', i % 2 ? -100 : 100]]);
  count('tienlen:room', 3);
  count('pasur:3', 2);
  count('khabis:4', 3);
  count('solitaire:daily', 4);
  count('solitaire:won', 1);
  count('klondike:daily', 3);
  count('klondike:random', 2);
  count('limit:api', 2);
  count('bytes', 4e9);
  countMatch('duel', ['player']);
  countMatch('teams', ['player', 'friend', 'deleted-account']);
  recordError('Hokm act failed', new TypeError('boom'));
  await owner('POST', '/chips', { userId: 'owner', amount: 1 });

  const { status, body, headers } = await owner('GET', '/overview');
  assert.equal(status, 200);
  assert.equal(headers.get('cache-control'), 'no-store');
  assert.equal(body.players.total, 5);
  assert.equal(body.players.activeWeek, 2);
  assert.equal(body.players.signups.length, 30);
  assert.deepEqual(body.players.signups.at(-1).counts, [5]);
  assert.deepEqual(body.games.tienlen.totals, [12, 3]);
  assert.deepEqual(body.games.tienlen.days.at(-1).counts, [12, 3]);
  assert.deepEqual(body.games.hokm.totals, [1, 1, 0]);
  assert.deepEqual(body.games.pasur.totals, [0, 2, 0]);
  assert.deepEqual(body.games.khabis.totals, [0, 0, 3, 0, 0, 0, 0]);
  assert.deepEqual(body.games.solitaire.totals, [4, 0]);
  assert.equal(body.games.solitaire.won, 1);
  assert.deepEqual(body.games.klondike.totals, [3, 2]);
  assert.equal(body.games.klondike.won, 0);
  assert.deepEqual(body.games.solitaire.days.at(-1).counts, [4, 0]);
  assert.deepEqual(body.games.pasur.days.at(-1).counts, [0, 2, 0]);
  assert.equal(body.plan.data.level, 'warn');
  assert.ok(body.plan.database.used > 0);
  assert.deepEqual(body.health.blocked.api, { today: 2, week: 2, month: 2 });
  assert.equal(body.health.errors[0].message, 'Hokm act failed: TypeError boom');
  assert.equal(body.health.errors[0].version, 'abc1234');
  assert.match(body.health.errors[0].place, /^server\/admin\.test\.js:\d+$/);
  assert.deepEqual(body.chips.farms.map((f) => [f.winner.id, f.loser.id, f.hands, f.chips]), [['farmer', 'feeder', 6, 600]]);
  assert.deepEqual(body.chips.movers.map((m) => [m.id, m.change]), [['farmer', 600], ['feeder', -600]]);
  assert.equal(body.actions[0].action, 'chips');
});

test('the overview adds up visits, pages and where people came from', async () => {
  const views = { today: 6, week: 6, month: 6 };
  count('views:home', 4);
  count('views:hokm', 2);
  count('visitors:all', 3);
  count('visitors:home', 3);
  count('from:reddit.com', 2);
  count('from:other', 1);
  await pool.query(`insert into site_counts values
    ((now() at time zone 'utc')::date - 10, 'visitors:all', 5), ((now() at time zone 'utc')::date - 200, 'from:old.test', 5)`);
  await owner('POST', '/chips', { userId: 'owner', amount: 1 });
  const { visits } = (await owner('GET', '/overview')).body;
  assert.deepEqual(visits.views, views);
  assert.deepEqual(visits.visitors, { today: 3, week: 3, month: 8 });
  assert.deepEqual(visits.pages.map((p) => p.page), ['home', 'games', 'game3d', 'tienlen', 'hokm', 'pasur', 'khabis', 'solitaire', 'scores', 'tv', 'rules', 'other']);
  assert.deepEqual(visits.pages[0].visitors, { today: 3, week: 3, month: 3 });
  assert.deepEqual(visits.sources.map((s) => [s.site, s.month]), [['reddit.com', 2], ['other', 1]]);
  assert.deepEqual([visits.viewDays.length, visits.viewDays.at(-1).counts, visits.visitorDays.at(-11).counts], [30, [6], [5]]);
  assert.equal((await pool.query(`select 1 from site_counts where name = 'from:old.test'`)).rows.length, 0);
});

test('one player shows chips, games and sign-ins without the address or token', async () => {
  const { status, body } = await owner('GET', '/users/player');
  assert.equal(status, 200);
  assert.equal(body.hokmMatches, 2);
  assert.deepEqual(body.hands, { total: 6, wins: 3, week: 6 });
  assert.equal(body.balance, 1000);
  assert.equal(body.chipHistory[0].balance, 1000);
  assert.equal(body.chipHistory.at(-1).balance, 1000);
  assert.deepEqual([body.signIns[0].browser, body.signIns[0].system], ['Chrome', 'Android']);
  const text = JSON.stringify(body);
  assert.ok(!text.includes('203.0.113') && !text.includes('token-of') && !text.includes('Mozilla'));
  assert.equal((await owner('GET', '/users/nobody')).status, 404);
});

test('search finds players and treats wildcards as text', async () => {
  assert.deepEqual((await owner('GET', '/users?q=farm')).body.players.map((u) => u.id), ['farmer']);
  assert.deepEqual((await owner('GET', '/users?q=%25')).body, { total: 0, players: [] });
});

test('the list has every player once, newest first, with games and when they were last here', async () => {
  const { body } = await owner('GET', '/users');
  assert.equal(body.total, 5);
  const player = body.players.find((u) => u.id === 'player');
  assert.deepEqual([player.hands, player.hokmMatches, player.balance], [6, 2, 1000]);
  const feeder = body.players.find((u) => u.id === 'feeder');
  assert.ok(new Date(feeder.lastSeen) >= new Date(feeder.joinedAt));

  await pool.query(`insert into "user" (id, name, email, "emailVerified", "createdAt")
    select 'many-' || i, 'Many ' || i, 'many-' || i || '@test.local', true, date_trunc('day', now()) - interval '1 year' - (i / 3) * interval '1 day'
    from generate_series(1, 120) i`);
  const pages = [];
  for (const skip of [0, 50, 100, 150]) pages.push((await owner('GET', `/users?skip=${skip}`)).body);
  assert.deepEqual(pages.map((p) => p.players.length), [50, 50, 25, 0]);
  assert.deepEqual(pages.map((p) => p.total), [125, 125, 125, 150]);
  const everyone = pages.flatMap((p) => p.players);
  assert.equal(new Set(everyone.map((u) => u.id)).size, 125);
  const joined = everyone.map((u) => new Date(u.joinedAt).getTime());
  assert.deepEqual(joined, joined.toSorted((a, b) => b - a));
  assert.equal((await owner('GET', '/users?q=many&skip=100')).body.players.length, 20);
  for (const skip of ['-5', 'x', '1;drop', '1e99']) assert.equal((await owner('GET', `/users?skip=${skip}`)).status, 200);
  await pool.query(`delete from "user" where id like 'many-%'`);
});

test('deleting an account removes its Hokm count', async () => {
  await pool.query('insert into "user" (id, name, email, "emailVerified") values ($1, $1, $1, true)', ['short']);
  countMatch('duel', ['short']);
  await stats.flush();
  await pool.query('delete from "user" where id = $1', ['short']);
  const { rows } = await pool.query('select 1 from hokm_player_matches where user_id = $1', ['short']);
  assert.equal(rows.length, 0);
});

test('warnings start at 70% and 90%', () => {
  assert.deepEqual([69, 70, 89, 90, 120].map((n) => levelOf(n, 100)), ['ok', 'warn', 'warn', 'high', 'high']);
});

test('devices are named from the browser text', () => {
  assert.deepEqual(deviceOf('Mozilla/5.0 (Windows NT 10.0) Chrome/143.0 Safari/537.36 Edg/143.0'), { browser: 'Edge', system: 'Windows' });
  assert.deepEqual(deviceOf(null), { browser: null, system: null });
});
