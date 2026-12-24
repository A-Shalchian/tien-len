import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { createGameServer } from './game-server.js';
import { rooms } from './rooms.js';

const closers = [];
const errors = [];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

after(() => closers.forEach((close) => close()));

async function listen(deps = {}) {
  const http = createServer();
  const io = new Server(http);
  createGameServer(io, {
    animationMs: 0,
    getUser: async (headers) => (headers['x-test-user'] ? { id: headers['x-test-user'] } : null),
    loadPlayer: async (id) => ({ userId: id, name: id, termsAccepted: true }),
    getBalance: async () => 5000,
    recordOnlineHand: async () => {},
    onError: (err, where) => errors.push(`${where}: ${err.stack}`),
    limits: { events: 1e6, rooms: 1e6, addressRooms: 1e6, openRooms: 1e6, connections: 1e6 },
    botDelay: () => 5,
    ...deps,
  });
  await new Promise((resolve) => http.listen(0, resolve));
  closers.push(() => { io.close(); http.close(); });
  return `http://localhost:${http.address().port}`;
}

async function person(url, { user, ip, key = `key-of-${user}`, tab = `tab-of-${user}` }) {
  const socket = connect(url, {
    transports: ['websocket'], forceNew: true, reconnection: false, auth: { key, tab }, extraHeaders: { 'cf-connecting-ip': ip, ...(user && { 'x-test-user': user }) },
  });
  closers.unshift(() => socket.disconnect());
  socket.got = [];
  socket.onAny((event, data) => socket.got.push([event, data]));
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return socket;
}

const heard = (socket, event) => socket.got.find(([name]) => name === event)?.[1];

async function until(check, ms = 5000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('waited too long');
    await wait(5);
  }
}

async function quickMatch(url, one, two) {
  const pair = [await person(url, { user: one, ip: '10.7.0.1' }), await person(url, { user: two, ip: '10.7.0.2' })];
  for (const socket of pair) socket.emit('find-match', { bet: 10, maxPlayers: 2 });
  await until(() => pair.every((socket) => heard(socket, 'game-start')));
  const room = [...rooms.values()].find((r) => r.players.some((p) => p.userId === one));
  const turn = room.players.findIndex((p) => p.id === room.game.turn);
  if (turn < 0) return quickMatch(url, `${one}-again`, `${two}-again`);
  return { room, slow: room.players[turn], slowIp: turn === 0 ? '10.7.0.1' : '10.7.0.2', slowSocket: pair[turn] };
}

test('dropping and coming back over and over does not hold up a Quick Match', async () => {
  const url = await listen({ turnMs: 300, resumeExtraMs: 200, dropGraceMs: 200, stallMs: 300 });
  const { room, slow, slowIp, slowSocket } = await quickMatch(url, 'staller-a', 'staller-b');
  const cards = room.game.hands[slow.id].length;
  let socket = slowSocket;
  const start = Date.now();
  while (room.game.hands[slow.id]?.length === cards && Date.now() - start < 2500) {
    socket.disconnect();
    await wait(40);
    socket = await person(url, { user: slow.userId, ip: slowIp });
    socket.emit('rejoin', { playing: true });
    await until(() => heard(socket, 'rejoined'));
    await wait(40);
  }
  assert.ok(Date.now() - start < 1200, `the turn lasted ${Date.now() - start} ms`);
});

test('a short drop during a turn still leaves time to play', async () => {
  const url = await listen({ turnMs: 1500, resumeExtraMs: 1200, dropGraceMs: 2000, stallMs: 3000 });
  const { room, slow, slowIp, slowSocket } = await quickMatch(url, 'dropped-a', 'dropped-b');
  const cards = room.game.hands[slow.id].length;
  await wait(1000);
  slowSocket.disconnect();
  await wait(200);
  const back = await person(url, { user: slow.userId, ip: slowIp });
  back.emit('rejoin', { playing: true });
  await until(() => heard(back, 'rejoined'));
  await wait(700);
  assert.equal(room.game.hands[slow.id].length, cards);
});

test('another account in the same browser does not get a Quick Match seat or see its cards', async () => {
  const url = await listen({ dropGraceMs: 60000 });
  const { slow, slowIp, slowSocket } = await quickMatch(url, 'sister', 'stranger');
  const browser = { key: `key-of-${slow.userId}`, tab: `tab-of-${slow.userId}`, ip: slowIp };
  slowSocket.disconnect();
  await until(() => slow.away);
  const brother = await person(url, { ...browser, user: 'brother' });
  brother.emit('rejoin', { playing: true });
  await until(() => heard(brother, 'rejoin-none') || heard(brother, 'rejoined'));
  assert.equal(heard(brother, 'rejoined'), undefined);
  assert.equal(slow.away, true);
  const sister = await person(url, { ...browser, user: slow.userId, tab: 'a-new-tab-of-hers' });
  sister.emit('rejoin', { playing: true });
  await until(() => heard(sister, 'rejoined'));
});

test('coming back long after the hand began changes no chips and gives no second match', async () => {
  const paid = [];
  const url = await listen({ recordOnlineHand: async (hand) => { paid.push(hand); }, turnMs: 60000 });
  const { room, slow, slowIp, slowSocket } = await quickMatch(url, 'late-a', 'late-b');
  const before = { ...room.game.balances };
  const other = room.players.find((p) => p !== slow);
  slowSocket.disconnect();
  await until(() => slow.away);
  slow.awaySince = Date.now() - 600000;
  const secondTab = await person(url, { user: slow.userId, ip: slowIp, key: 'another-device-key', tab: 'another-device-tab' });
  secondTab.emit('find-match', { bet: 10, maxPlayers: 2 });
  await until(() => heard(secondTab, 'match-error'));
  secondTab.disconnect();
  const back = await person(url, { user: slow.userId, ip: slowIp });
  back.emit('rejoin', { playing: true });
  await until(() => heard(back, 'rejoined'));
  assert.deepEqual(room.game.balances, before);
  assert.equal(JSON.stringify(back.got).includes(JSON.stringify(room.game.hands[other.id])), false);
  assert.ok(room.game.hands[slow.id].length <= 13);
  back.disconnect();
  await until(() => slow.away);
  slow.awaySince = Date.now() - 600000;
  other.idle = true;
  const watcher = await person(url, { user: slow.userId, ip: slowIp });
  watcher.emit('rejoin', { playing: true });
  await until(() => heard(watcher, 'rejoined'));
  slow.idle = true;
  watcher.disconnect();
  await until(() => room.game.handOver, 8000);
  await wait(50);
  assert.equal(paid.length, 1);
  assert.equal(Object.values(room.game.balances).reduce((a, b) => a + b, 0), Object.values(before).reduce((a, b) => a + b, 0));
});

test('no handler threw', () => assert.deepEqual(errors, []));
