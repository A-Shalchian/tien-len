import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { PGlite } from '@electric-sql/pglite';
import { createGameServer } from './game-server.js';
import { rooms } from './rooms.js';
import { giveStartingChips, eraseOldFormerAccounts } from './former-accounts.js';
import { claimDaily, claimRefill, getBalance, recordOnlineHand } from './chips.js';

process.env.BETTER_AUTH_SECRET = 'test-secret-for-former-accounts-0001';
const { eraseAccount } = await import('./profile.js');

const pg = new PGlite();
const adapt = (db) => ({
  query: async (sql, params) => {
    const { rows, affectedRows } = await db.query(sql, params);
    return { rows, rowCount: affectedRows || rows.length };
  },
});
const db = adapt(pg);
const run = (fn) => pg.transaction((tx) => fn(adapt(tx)));

const googleId = (n) => `10000000000000000000${n}`;
let users = 0;

async function signUp(google, providerId = 'google') {
  const userId = `user-${++users}`;
  await db.query('insert into "user" (id, email) values ($1, $2)', [userId, `${userId}@test.local`]);
  await db.query('insert into "account" (id, "accountId", "providerId", "userId") values ($1, $2, $3, $1)', [userId, google, providerId]);
  await giveStartingChips({ userId, providerId, accountId: google }, run);
  return userId;
}

const remove = (userId, playing) => run((tx) => eraseAccount(tx, userId, playing));
const add = (userId, amount) => db.query(`insert into chip_ledger (user_id, amount, reason) values ($1, $2, 'online')`, [userId, amount]);
const kept = async () => (await db.query('select * from former_accounts')).rows;

const hand = (id, winner, loser, chips) => ({
  id,
  stake: 10,
  data: {},
  players: [
    { seat: 0, userId: winner, name: 'A', place: 1, points: 1, chips },
    { seat: 1, userId: loser, name: 'B', place: 2, points: -1, chips: -chips },
  ],
});

before(async () => {
  await pg.exec(`
    create table "user" (id text primary key, email text);
    create table "session" (id text primary key, "userId" text references "user"(id));
    create table "account" (id text primary key, "accountId" text, "providerId" text, "userId" text references "user"(id));
  `);
  const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  await pg.exec(schema);
  await pg.exec(schema);
});

beforeEach(() => db.query('delete from former_accounts'));

after(() => pg.close());

test('a new player gets the normal starting chips and both claims', async () => {
  const other = await signUp(googleId(1));
  await remove(other);
  const userId = await signUp(googleId(2));
  assert.equal(await getBalance(userId, db), 1000);
  assert.equal(await claimDaily(userId, run), true);
  await add(userId, -1050);
  assert.equal(await claimRefill(userId, run), true);
  assert.equal((await kept()).length, 1);
});

test('signing up again brings back the old chips and claim times, not a new set', async () => {
  const first = await signUp(googleId(3));
  await claimDaily(first, run);
  await add(first, -1050);
  assert.equal(await claimRefill(first, run), true);
  await add(first, -1030);
  await remove(first);

  const second = await signUp(googleId(3));
  assert.equal(await getBalance(second, db), 20);
  assert.equal(await claimDaily(second, run), false);
  assert.equal(await claimRefill(second, run), false);
  assert.deepEqual(await kept(), []);
});

test('deleting twice in a row does not reset anything', async () => {
  const first = await signUp(googleId(4));
  await claimDaily(first, run);
  await add(first, -1100);
  await remove(first);
  const second = await signUp(googleId(4));
  await remove(second);
  const third = await signUp(googleId(4));
  assert.equal(await getBalance(third, db), 0);
  assert.equal(await claimDaily(third, run), false);
  assert.equal(await claimRefill(third, run), true);
});

test('a rich player comes back with no more than a new player gets', async () => {
  const first = await signUp(googleId(5));
  await add(first, 50000);
  await remove(first);
  assert.equal(await getBalance(await signUp(googleId(5)), db), 1000);
});

test('the record holds no name, email or readable Google ID', async () => {
  await remove(await signUp(googleId(6)));
  const [row] = await kept();
  assert.deepEqual(Object.keys(row).sort(), ['chips', 'daily_at', 'deleted_at', 'refill_at', 'scrambled_id']);
  assert.match(row.scrambled_id, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(row).includes(googleId(6)));

  const secret = process.env.BETTER_AUTH_SECRET;
  process.env.BETTER_AUTH_SECRET = 'another-secret-for-former-accounts-02';
  try {
    await remove(await signUp(googleId(6)));
  } finally {
    process.env.BETTER_AUTH_SECRET = secret;
  }
  assert.equal(new Set((await kept()).map((r) => r.scrambled_id)).size, 2);
});

test('records go away after 30 days and stop counting even before that', async () => {
  const first = await signUp(googleId(7));
  await add(first, -1000);
  await remove(first);
  const fresh = await signUp(googleId(8));
  await remove(fresh);
  await db.query(`update former_accounts set deleted_at = now() - interval '31 days' where chips = 0`);

  await eraseOldFormerAccounts(db);
  assert.deepEqual((await kept()).map((r) => r.chips), [1000]);

  const old = await signUp(googleId(10));
  await add(old, -1000);
  await remove(old);
  await db.query(`update former_accounts set deleted_at = now() - interval '31 days' where chips = 0`);
  assert.equal(await getBalance(await signUp(googleId(10)), db), 1000);
});

test('without the secret, deleting and signing up still work', async () => {
  const secret = process.env.BETTER_AUTH_SECRET;
  delete process.env.BETTER_AUTH_SECRET;
  try {
    await remove(await signUp(googleId(11)));
    assert.deepEqual(await kept(), []);
    assert.equal(await getBalance(await signUp(googleId(11)), db), 1000);
  } finally {
    process.env.BETTER_AUTH_SECRET = secret;
  }
});

test('starting chips are given once per account', async () => {
  const userId = await signUp(googleId(12));
  await giveStartingChips({ userId, providerId: 'google', accountId: googleId(12) }, run);
  assert.equal(await getBalance(userId, db), 1000);
});

test('deleting during a hand still pays the winner and leaves the loser nothing', async () => {
  const winner = await signUp(googleId(13));
  const loser = await signUp(googleId(14));
  await remove(loser, true);
  await recordOnlineHand(hand('race-1', winner, loser, 400), run);
  assert.equal(await getBalance(winner, db), 1400);
  assert.equal(await getBalance(await signUp(googleId(14)), db), 0);
});

test('closing an account mid-hand takes the player off the table and the hand is still saved', async () => {
  const ids = [await signUp(googleId(15)), await signUp(googleId(16))];
  const http = createServer();
  const io = new Server(http);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let saved;
  const done = new Promise((resolve) => { saved = resolve; });
  const game = createGameServer(io, {
    getUser: async (headers) => ({ id: headers['x-test-user'] }),
    loadPlayer: async (id) => ({ userId: id, name: id, termsAccepted: true }),
    getBalance: (id) => getBalance(id, db),
    recordOnlineHand: async (played) => {
      await gate;
      await recordOnlineHand(played, run);
      saved(played);
    },
    turnMs: 40,
    botDelay: () => 5,
    nextHandMs: 600000,
  });
  await new Promise((resolve) => http.listen(0, resolve));
  const sockets = ids.map((id, i) => connect(`http://localhost:${http.address().port}`, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: { 'cf-connecting-ip': `10.9.${i}.1`, 'x-test-user': id },
    auth: { key: `former-key-${i}-abcdef` },
  }));
  const [leaver] = sockets;
  try {
    const started = new Promise((resolve) => leaver.once('game-start', resolve));
    for (const socket of sockets) socket.emit('find-match', { bet: 10, maxPlayers: 2 });
    await started;

    const closed = new Promise((resolve) => leaver.once('room-closed', resolve));
    const playing = game.closeAccount(ids[0]);
    assert.equal(playing, true);
    await closed;
    await remove(ids[0], playing);
    release();

    const played = await done;
    const mine = (id) => played.players.find((p) => p.userId === id).chips;
    const { rows } = await db.query('select user_id, chips from online_hand_players where hand_id = $1', [played.id]);
    assert.equal(rows.length, 2);
    assert.equal(rows.filter((r) => r.user_id === null).length, 1);
    assert.equal(await getBalance(ids[1], db), 1000 + mine(ids[1]));

    const refused = new Promise((resolve) => leaver.once('match-error', resolve));
    leaver.emit('find-match', { bet: 10, maxPlayers: 2 });
    assert.equal((await refused).needsLogin, true);
    assert.equal(await getBalance(await signUp(googleId(15)), db), 0);
  } finally {
    release();
    for (const socket of sockets) socket.disconnect();
    io.close();
    http.close();
    rooms.clear();
  }
});
