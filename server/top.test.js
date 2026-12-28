import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import express from 'express';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { PGlite } from '@electric-sql/pglite';
import { counts, createTop, createTopRouter, forgetTop, listMatches, rank, recordMatch, resultsSaved, saveMatch, weekStart } from './top.js';
import { createGameServer } from './game-server.js';
import * as hokm from './hokm/testing.js';
import * as pasur from './pasur/testing.js';
import * as khabis from './khabis/testing.js';

const pg = new PGlite();
const adapt = (db) => ({
  query: async (sql, params) => {
    const { rows, affectedRows } = await db.query(sql, params);
    return { rows, rowCount: affectedRows || rows.length };
  },
});
const db = adapt(pg);
const run = (fn) => pg.transaction((tx) => fn(adapt(tx)));
const save = (match) => saveMatch(match, run);
const NOON = Date.parse('2026-12-25T17:00:00Z');
const top = createTop(db, { clock: () => NOON });
let http;
let base;
let made = 0;

const duel = (winner, loser, game = 'hokm') => {
  made += 1;
  return save({ id: `m${made}`, game, seats: [{ userId: winner, side: 0, won: true }, { userId: loser, side: 1, won: false }] });
};
const names = (rows) => rows.map((r) => r.name);

before(async () => {
  await pg.exec(`
    create table "user" (id text primary key, name text, email text, image text, "createdAt" timestamptz default now());
    create table "session" (id text primary key, "userId" text references "user"(id));
    create table "account" (id text primary key, "accountId" text, "providerId" text, "userId" text references "user"(id));
  `);
  const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  await pg.exec(schema);
  await pg.exec(schema);
  for (const id of ['ana', 'ben', 'cam', 'dee', 'newcomer']) {
    await db.query('insert into "user" (id, name, image) values ($1, $2, $3)', [id, id === 'newcomer' ? 'New' : id, 'https://lh3.googleusercontent.com/x']);
    if (id !== 'newcomer') await db.query('insert into profiles (user_id, display_name, terms_accepted_at) values ($1, $1, now())', [id]);
  }
  const app = express();
  app.use('/api/top', createTopRouter({ top, getUser: async (req) => (req.headers['x-user'] ? { id: req.headers['x-user'] } : null) }));
  http = createServer(app);
  await new Promise((done) => http.listen(0, done));
  base = `http://localhost:${http.address().port}/api/top`;
});

beforeEach(async () => {
  await db.query('delete from match_results');
  await db.query('update profiles set hide_from_leaderboard = false, private_profile = false, hide_avatar = false');
  forgetTop();
});

after(async () => {
  hokm.closeAll();
  pasur.closeAll();
  khabis.closeAll();
  http.close();
  await pg.close();
});

test('a match counts only when different signed-in people are on different sides', async () => {
  const seat = (userId, side) => ({ userId, side });
  assert.equal(counts([seat('ana', 0), seat('ben', 1)]), true);
  assert.equal(counts([seat('ana', 0)]), false);
  assert.equal(counts([seat('ana', 0), seat('ben', 0)]), false);
  assert.equal(counts([seat('ana', 0), seat('ana', 1)]), false);
  assert.equal(await duel('ana', null), false);
  assert.equal(await duel('ana', 'newcomer'), false);
  assert.equal(await duel('ana', 'gone'), false);
  assert.equal((await db.query('select 1 from match_results')).rows.length, 0);
});

test('most wins is first, fewer losses breaks a tie, and equals share a place', async () => {
  await duel('ana', 'cam');
  await duel('ana', 'cam');
  await duel('ben', 'cam');
  await duel('ben', 'ana');
  const { rows, me } = await top.list('hokm', 'all', 'cam');
  assert.deepEqual(rows.map((r) => [r.place, r.name, r.wins, r.losses]), [[1, 'ben', 2, 0], [2, 'ana', 2, 1], [3, 'cam', 0, 3]]);
  assert.deepEqual(me, { place: 3, wins: 0, losses: 3, hidden: false });
  assert.deepEqual(rank([{ wins: 2, losses: 0 }, { wins: 2, losses: 0 }, { wins: 1, losses: 0 }]).map((r) => r.place), [1, 1, 3]);
  assert.deepEqual((await top.list('pasur', 'all')).rows, []);
});

test('the same match saved twice counts once', async () => {
  const match = { id: 'same', game: 'khabis', seats: [{ userId: 'ana', side: 0, won: true }, { userId: 'ben', side: 1, won: false }] };
  assert.equal(await save(match), true);
  assert.equal(await save(match), false);
  assert.equal((await top.list('khabis', 'all')).rows[0].wins, 1);
});

test('the week starts on monday in toronto', async () => {
  assert.equal(weekStart(NOON), Date.parse('2026-12-21T05:00:00Z'));
  assert.equal(weekStart(Date.parse('2026-12-21T05:00:00Z')), Date.parse('2026-12-21T05:00:00Z'));
  assert.equal(weekStart(Date.parse('2026-12-21T04:59:59Z')), Date.parse('2026-12-14T05:00:00Z'));
  await duel('ana', 'ben');
  await db.query(`update match_results set played_at = '2026-12-20T12:00:00Z'`);
  await duel('ben', 'ana');
  await db.query(`update match_results set played_at = '2026-12-24T12:00:00Z' where played_at > '2026-12-20T12:00:00Z' or id = $1`, [`m${made}`]);
  forgetTop();
  assert.equal((await top.list('hokm', 'week')).rows[0].name, 'ben');
  assert.equal((await top.list('hokm', 'week')).rows[0].losses, 0);
  assert.equal((await top.list('hokm', 'all')).rows[0].losses, 1);
});

test('people who left the leaderboard are gone everywhere and private profiles have no link', async () => {
  await duel('ana', 'ben');
  await duel('cam', 'ben');
  await db.query(`update profiles set hide_from_leaderboard = true where user_id = 'ana'`);
  await db.query(`update profiles set private_profile = true, hide_avatar = true where user_id = 'cam'`);
  forgetTop();
  const { rows, me } = await top.list('hokm', 'all', 'ana');
  assert.deepEqual(names(rows), ['cam', 'ben']);
  assert.deepEqual([rows[0].id, rows[0].image], [null, null]);
  assert.deepEqual(me, { place: null, wins: 1, losses: 0, hidden: true });
  assert.deepEqual(names(await top.friends('hokm', 'all', 'ben')), ['cam']);
});

test('recent games show every seat, the score and who won, newest first', async () => {
  await db.query(`insert into "user" (id, name) values ('leaver', 'Leaver')`);
  await db.query(`insert into profiles (user_id, terms_accepted_at) values ('leaver', now())`);
  const seats = [['ana', 0], ['ben', 1], [null, 0], ['leaver', 1]].map(([userId, side]) => ({ userId, side, won: side === 1 }));
  await save({ id: 'full', game: 'hokm4', scores: [5, 7], seats });
  await save({ id: 'bots', game: 'hokm4', seats: [['newcomer', 0], ['ben', 1], ['cam', 0], [null, 1]].map(([userId, side]) => ({ userId, isBot: !userId, side, won: side === 0 })) });
  await db.query(`update match_results set played_at = '2026-12-20T12:00:00Z' where id = 'full'`);
  await db.query(`delete from "user" where id = 'leaver'`);
  await db.query(`update profiles set hide_from_leaderboard = true where user_id = 'ben'`);
  await db.query(`update profiles set private_profile = true where user_id = 'ana'`);
  forgetTop();
  const [newest, oldest] = await top.recent('hokm4', 'cam');
  const kinds = (row) => row.sides.map((s) => [s.won, s.score, s.players.map((p) => p.name ?? p.kind).sort()]);
  assert.deepEqual(kinds(newest), [[true, null, ['cam', 'guest']], [false, null, ['bot', 'hidden']]]);
  assert.deepEqual(kinds(oldest), [[true, 7, ['deleted', 'hidden']], [false, 5, ['ana', 'guest']]]);
  assert.deepEqual(oldest.sides[1].players.find((p) => p.name), { kind: 'user', id: null, name: 'ana', isMe: false });
  assert.equal(newest.sides[0].players.find((p) => p.name).isMe, true);
  assert.equal((await top.recent('hokm4', 'ben'))[1].sides[0].players.find((p) => p.name).name, 'ben');
  assert.equal(JSON.stringify(await top.recent('hokm4')).includes('google_name'), false);
  assert.deepEqual(await top.recent('pasur'), []);
  await db.query(`update match_results set seats = null where id = 'full'`);
  forgetTop();
  assert.deepEqual(kinds((await top.recent('hokm4'))[1]), [[true, 7, ['hidden']], [false, 5, ['ana']]]);
});

test('friends show the score between you and the games you won as partners', async () => {
  await duel('ana', 'ben', 'hokm4');
  await duel('ben', 'ana', 'hokm4');
  await duel('ana', 'ben', 'hokm4');
  await save({ id: 'pairs', game: 'hokm4', seats: [['ana', 0], ['cam', 1], ['ben', 0], ['dee', 1]].map(([userId, side]) => ({ userId, side, won: side === 0 })) });
  const rows = await top.friends('hokm4', 'all', 'ana');
  const of = (name) => rows.find((r) => r.name === name);
  assert.deepEqual([of('ben').won, of('ben').lost, of('ben').together, of('ben').togetherWon], [2, 1, 1, 1]);
  assert.deepEqual([of('cam').won, of('cam').lost, of('cam').together], [1, 0, 0]);
  assert.equal(rows[0].name, 'ben');
});

test('deleting an account removes its results', async () => {
  await db.query(`insert into "user" (id, name) values ('leaver', 'Leaver')`);
  await db.query(`insert into profiles (user_id, terms_accepted_at) values ('leaver', now())`);
  await duel('ana', 'leaver');
  await db.query(`delete from "user" where id = 'leaver'`);
  forgetTop();
  assert.deepEqual((await top.list('hokm', 'all')).rows.map((r) => [r.name, r.wins]), [['ana', 1]]);
  assert.deepEqual((await listMatches('ana', db)).map((m) => [m.game, m.won]), [['hokm', true]]);
});

test('the routes check what is asked and friends needs a sign-in', async () => {
  await duel('ana', 'ben');
  const get = async (path, user) => {
    const res = await fetch(`${base}${path}`, { headers: user ? { 'x-user': user } : {} });
    return { status: res.status, body: await res.json() };
  };
  for (const bad of ['', '?game=poker', '?game=hokm&period=year', '?game[]=hokm']) assert.equal((await get(`/${bad}`)).status, 400, bad);
  const board = await get('/?game=hokm', 'ana');
  assert.deepEqual([board.status, board.body.rows[0].isMe, board.body.me.place], [200, true, 1]);
  assert.equal((await get('/?game=hokm')).body.me, null);
  assert.equal((await get('/friends?game=hokm')).status, 401);
  assert.deepEqual(names((await get('/friends?game=hokm', 'ana')).body.rows), ['ben']);
});

test('a failed save is tried again', async () => {
  let tries = 0;
  const seats = [{ userId: 'ana', side: 0, won: true }, { userId: 'ben', side: 1, won: false }];
  recordMatch({ game: 'hokm', seats }, async (match) => {
    tries += 1;
    if (tries < 3) throw new Error('the database is asleep');
    return save(match);
  }, [0, 1, 1]);
  await resultsSaved();
  assert.equal(tries, 3);
  assert.equal((await top.list('hokm', 'all')).rows[0].wins, 1);
});

const signedIn = (deps) => ({
  getUser: async (headers) => (headers['x-test-user'] ? { id: headers['x-test-user'] } : null),
  loadPlayer: async (id) => ({ userId: id, name: id, termsAccepted: true }),
  ...deps,
});

for (const [game, kit, size, options, wanted] of [
  ['hokm', hokm, 2, { target: 3 }, 'hokm'],
  ['hokm', hokm, 4, { target: 3, teams: true }, 'hokm4'],
  ['pasur', pasur, 2, { players: 2, target: 62 }, 'pasur'],
  ['pasur', pasur, 4, { players: 4, target: 62 }, 'pasur'],
  ['khabis', khabis, 2, { size: 2 }, 'khabis'],
]) {
  test(`a finished ${wanted} match with ${size} seats is recorded once with the right winners`, async () => {
    const found = [];
    const { url } = await kit.listen(signedIn({ recordMatch: (match) => found.push(match), turnMs: 5, botTakeoverMs: 1 }));
    const open = (user) => new Promise((resolve, reject) => {
      const socket = connect(`${url}/${game}`, { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: { 'x-test-user': user }, auth: { key: `${user}-key-abcdef`, tab: `${user}-tab-abcdef` } });
      kit.sockets.push(socket);
      socket.once('connect', () => resolve(socket));
      socket.once('connect_error', reject);
    });
    const a = await open('ana');
    const b = await open('ben');
    let last;
    a.on('update', (u) => {
      last = u;
      if (u.view?.phase === 'handOver') a.emit('ready');
    });
    b.on('update', (u) => u.view?.phase === 'handOver' && b.emit('ready'));
    const waiting = kit.until(a, 'waiting');
    a.emit('create', { nickname: 'ana', ...options });
    const { code } = await waiting;
    const joined = size > 2 ? kit.until(a, 'waiting', ({ seats }) => seats.length === 2) : null;
    b.emit('join', { nickname: 'ben', code });
    if (joined) {
      await joined;
      a.emit('start');
    }
    for (let i = 0; i < 3000 && found.length === 0; i++) await kit.wait(10);
    await kit.wait(60);
    assert.equal(found.length, 1);
    const [{ game: id, seats }] = found;
    assert.equal(id, wanted);
    assert.equal(seats.length, size);
    assert.equal(seats.filter((s) => s.isBot).length, size - 2);
    assert.equal(found[0].scores.length, new Set(seats.map((s) => s.side)).size);
    assert.deepEqual(seats.map((s) => s.userId).filter(Boolean).sort(), ['ana', 'ben']);
    const mine = seats.findIndex((s) => s.userId === 'ana');
    assert.equal(new Set(seats.filter((s) => s.won).map((s) => s.side)).size, 1);
    assert.equal(seats.filter((s) => s.won).length, size === 4 ? 2 : 1);
    if (last.view.you !== undefined) assert.equal(last.view.you, mine);
  });
}

for (const [game, kit, options] of [
  ['hokm', hokm, { target: 3 }],
  ['pasur', pasur, { players: 2, target: 62 }],
  ['khabis', khabis, { size: 2 }],
]) {
  test(`a ${game} match counts for someone who accepts the terms while playing`, async () => {
    const found = [];
    const accepted = new Set(['ana']);
    const { url } = await kit.listen(signedIn({
      loadPlayer: async (id) => ({ userId: id, name: id, termsAccepted: accepted.has(id) }),
      recordMatch: (match) => found.push(match),
      turnMs: 5,
      botTakeoverMs: 1,
    }));
    const open = (user) => new Promise((resolve, reject) => {
      const socket = connect(`${url}/${game}`, { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: { 'x-test-user': user }, auth: { key: `${user}-key-abcdef`, tab: `${user}-tab-abcdef` } });
      kit.sockets.push(socket);
      socket.on('update', (u) => u.view?.phase === 'handOver' && socket.emit('ready'));
      socket.once('connect', () => resolve(socket));
      socket.once('connect_error', reject);
    });
    const a = await open('ana');
    const b = await open('ben');
    const waiting = kit.until(a, 'waiting');
    a.emit('create', { nickname: 'ana', ...options });
    const { code } = await waiting;
    const started = kit.until(b, 'update');
    b.emit('join', { nickname: 'ben', code });
    await started;
    b.disconnect();
    accepted.add('ben');
    const again = await open('ben');
    again.emit('rejoin', { playing: true, code });
    for (let i = 0; i < 3000 && found.length === 0; i++) await kit.wait(10);
    assert.deepEqual(found[0].seats.map((s) => s.userId).sort(), ['ana', 'ben']);
  });
}

test('a friendly tiến lên hand is recorded with one winner', async () => {
  const found = [];
  const server = createServer();
  const io = new Server(server);
  createGameServer(io, signedIn({ recordMatch: (match) => found.push(match), getBalance: async () => 0, recordOnlineHand: async () => {}, animationMs: 0, turnMs: 10, botDelay: () => 5, nextHandMs: 60000 }));
  await new Promise((done) => server.listen(0, done));
  const sockets = ['ana', 'ben'].map((user) => connect(`http://localhost:${server.address().port}`, { transports: ['websocket'], forceNew: true, extraHeaders: { 'x-test-user': user }, auth: { key: `${user}-key-abcdef` } }));
  const [a, b] = sockets;
  const once = (socket, event) => new Promise((done) => socket.once(event, done));
  await Promise.all(sockets.map((s) => once(s, 'connect')));
  const created = once(a, 'room-created');
  a.emit('create-room', { nickname: 'ana', maxPlayers: 2, stake: 1 });
  const { roomCode } = await created;
  b.emit('join-room', { nickname: 'ben', roomCode });
  for (let i = 0; i < 400 && found.length === 0; i++) await new Promise((done) => setTimeout(done, 20));
  for (const s of sockets) s.disconnect();
  io.close();
  server.close();
  assert.equal(found.length, 1);
  assert.equal(found[0].game, 'tienlen');
  assert.deepEqual(found[0].seats.map((s) => s.userId).sort(), ['ana', 'ben']);
  assert.equal(found[0].seats.filter((s) => s.won).length, 1);
});
