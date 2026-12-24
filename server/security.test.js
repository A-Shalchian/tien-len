import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'http';
import express from 'express';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { createGameServer } from './game-server.js';
import { rooms, sanitizeNickname } from './rooms.js';
import { clientIp, limitOpenConnections, smallJson, SLOW_DOWN } from './security.js';
import { recordOnlineHand } from './chips.js';

const sockets = [];
const servers = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function listen(limits, prepare = () => {}) {
  const http = createServer();
  const io = new Server(http);
  prepare(io);
  createGameServer(io, {
    getUser: async (headers) => (headers['x-test-user'] ? { id: headers['x-test-user'] } : null),
    loadPlayer: async (id) => ({ userId: id, name: id, termsAccepted: true }),
    getBalance: async () => 5000,
    recordOnlineHand: async () => {},
    limits: { events: 1e6, rooms: 1e6, connections: 1e6, ...limits },
  });
  await new Promise((resolve) => http.listen(0, resolve));
  servers.push(() => { io.close(); http.close(); });
  return `http://localhost:${http.address().port}`;
}

async function client(url, ip, user) {
  const socket = connect(url, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: { 'cf-connecting-ip': ip, ...(user ? { 'x-test-user': user } : {}) },
    auth: { key: `security-key-${sockets.length}` },
  });
  sockets.push(socket);
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return socket;
}

function next(socket, event, ms = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event} within ${ms} ms`)), ms);
    timer.unref();
    socket.once(event, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

after(() => {
  for (const socket of sockets) socket.disconnect();
  for (const close of servers) close();
});

test('every address in one IPv6 home network counts as the same visitor', () => {
  const ip = (address) => clientIp({ 'cf-connecting-ip': address });
  assert.equal(ip('2001:db8:1:2::1'), '2001:db8:1:2::/64');
  assert.equal(ip('2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd'), ip('2001:db8:1:2::1'));
  assert.notEqual(ip('2001:db8:1:3::1'), ip('2001:db8:1:2::1'));
  assert.equal(ip('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(ip('203.0.113.7'), '203.0.113.7');
  assert.equal(clientIp({}, '::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(clientIp({}, '::1'), '0:0:0:0::/64');
  assert.equal(clientIp({}), 'unknown');
});

test('one visitor cannot use up the sign-in limit of another', async () => {
  Object.assign(process.env, {
    NODE_ENV: 'production',
    BETTER_AUTH_URL: 'https://cards.example',
    BETTER_AUTH_SECRET: 'q7Zp2Lw9Xc4Vb8Nm3Kj6Hg5Fd1Sa0RtYu',
    GOOGLE_CLIENT_ID: 'id',
    GOOGLE_CLIENT_SECRET: 'secret',
  });
  const { betterAuth } = await import('better-auth');
  const { auth: live } = await import('./auth.js');
  const auth = betterAuth({ ...live.options, database: undefined });
  const visit = async (ip) => (await auth.handler(new Request('https://cards.example/api/auth/ok', {
    headers: { 'cf-connecting-ip': ip, 'x-forwarded-for': `${ip}, 172.70.0.1, 10.0.0.1` },
  }))).status;
  let last;
  for (let i = 0; i < 101; i++) last = await visit('203.0.113.7');
  assert.equal(last, 429);
  assert.equal(await visit('203.0.113.8'), 200);
});

test('one address can hold only so many open connections', async () => {
  const url = await listen({}, (io) => limitOpenConnections(io, 2));
  const first = await client(url, '10.0.0.1');
  await client(url, '10.0.0.1');
  await assert.rejects(Promise.race([
    client(url, '10.0.0.1'),
    sleep(1000).then(() => { throw new Error('refused'); }),
  ]));
  await client(url, '10.0.0.2');
  first.disconnect();
  await sleep(100);
  await client(url, '10.0.0.1');
});

test('one address can keep only so many rooms open', async () => {
  const url = await listen({ openRooms: 2 });
  for (let i = 0; i < 2; i++) {
    const socket = await client(url, '10.0.1.1');
    socket.emit('create-room', {});
    await next(socket, 'room-created');
  }
  const third = await client(url, '10.0.1.1');
  third.emit('create-room', {});
  assert.match((await next(third, 'join-error')).error, /Too many rooms/);
  const other = await client(url, '10.0.1.2');
  other.emit('create-room', {});
  await next(other, 'room-created');
});

test('room codes cannot be guessed faster by opening more connections', async () => {
  const url = await listen({ addressRooms: 3, roomWindowMs: 60000 });
  const answers = [];
  for (let i = 0; i < 5; i++) {
    const socket = await client(url, '10.0.2.1');
    socket.emit('join-room', { roomCode: 'ZZZZ' });
    answers.push((await next(socket, 'join-error')).error);
  }
  assert.deepEqual(answers.map((error) => error === SLOW_DOWN), [false, false, false, true, true]);
});

test('waiting for Quick Match and sitting in a room never happen together', async () => {
  const url = await listen();
  const a = await client(url, '10.0.3.1', 'both-a');
  a.emit('find-match', { bet: 13, maxPlayers: 2 });
  await next(a, 'match-queued');
  a.emit('create-room', {});
  const { roomCode } = await next(a, 'room-created');

  const b = await client(url, '10.0.3.2', 'both-b');
  b.emit('find-match', { bet: 13, maxPlayers: 2 });
  assert.equal((await next(b, 'match-queued')).position, 1);

  a.emit('find-match', { bet: 13, maxPlayers: 2 });
  await next(a, 'game-start');
  assert.equal(rooms.has(roomCode), false);
});

function fakeDb(balances) {
  const saved = { players: [], ledger: [] };
  return {
    saved,
    run: (fn) => fn({
      query: async (sql, params) => {
        if (sql.includes('user_balances')) return { rows: Object.entries(balances).map(([id, balance]) => ({ id, balance })) };
        if (sql.includes('into online_hand_players')) saved.players.push({ userId: params[2], chips: params[6] });
        if (sql.includes('into chip_ledger')) saved.ledger.push({ userId: params[0], amount: params[1] });
        return { rows: [] };
      },
    }),
  };
}

const hand = (loss) => ({
  id: 'hand-1',
  stake: 10,
  data: {},
  players: [
    { seat: 0, userId: 'winner', name: 'W', place: 1, points: 1, chips: loss },
    { seat: 1, userId: 'loser', name: 'L', place: 2, points: -1, chips: -loss },
  ],
});

test('a saved hand never takes or pays chips the loser no longer has', async () => {
  const twice = fakeDb({ winner: 500, loser: 30 });
  await recordOnlineHand(hand(100), twice.run);
  assert.deepEqual(twice.saved.ledger, [{ userId: 'winner', amount: 30 }, { userId: 'loser', amount: -30 }]);

  const normal = fakeDb({ winner: 500, loser: 500 });
  await recordOnlineHand(hand(100), normal.run);
  assert.deepEqual(normal.saved.ledger, [{ userId: 'winner', amount: 100 }, { userId: 'loser', amount: -100 }]);
});

test('the winner is still paid when the loser deletes the account during the hand', async () => {
  const gone = fakeDb({ winner: 500 });
  await recordOnlineHand(hand(100), gone.run);
  assert.deepEqual(gone.saved.ledger, [{ userId: 'winner', amount: 100 }]);
  assert.deepEqual(gone.saved.players, [{ userId: 'winner', chips: 100 }, { userId: null, chips: -100 }]);
});

test('nicknames lose hidden characters that flip or break text', () => {
  assert.equal(sanitizeNickname('\u202eAnna\u0000\u2066\n'), 'Anna');
  assert.equal(sanitizeNickname('می\u200cخواهم'), 'می\u200cخواهم');
});

test('a recorded game cannot carry an endless list of chops', async () => {
  const { validateGame } = await import('./scores.js');
  const game = (count) => validateGame(['Ann', 'Ben'], {}, {
    order: ['Ann', 'Ben'],
    chops: Array(count).fill({ by: 'Ann', victim: 'Ben', black: 1 }),
  });
  assert.equal(game(4).game.chops.length, 4);
  assert.equal(game(3000).error, 'Invalid chop');
});

test('sign-in requests with a big body are refused and small ones still arrive', async () => {
  const app = express();
  app.use(smallJson, (req, res) => res.json(req.body));
  const http = createServer(app);
  await new Promise((resolve) => http.listen(0, resolve));
  servers.push(() => http.close());
  const send = (body, type) => fetch(`http://localhost:${http.address().port}`, { method: 'POST', body, headers: { 'content-type': type } });

  assert.deepEqual(await (await send('{"provider":"google"}', 'application/json')).json(), { provider: 'google' });
  const big = JSON.stringify({ x: 'a'.repeat(20000) });
  assert.equal((await send(big, 'application/json')).status, 413);
  assert.equal((await send(big, 'text/plain')).status, 413);
  assert.equal((await send('x=1', 'application/x-www-form-urlencoded')).status, 400);
});

test('cleanup runs after sign-in requests, but not more often than allowed', async () => {
  const { createCleanup } = await import('./cleanup.js');
  let runs = 0;
  const { afterRequest } = createCleanup([async () => { runs += 1; }], 60000);
  const visit = (method) => afterRequest({ method }, { once: (event, fn) => fn() }, () => {});
  visit('GET');
  assert.equal(runs, 0);
  visit('POST');
  visit('POST');
  assert.equal(runs, 1);
});
