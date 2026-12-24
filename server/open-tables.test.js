import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { createGameServer } from './game-server.js';
import { createHokmServer } from './hokm/server.js';
import { CHAT_TOO_FAST, createAnnouncer, NO_PAUSES_LEFT, pickListed } from './open-tables.js';

const closers = [];
const errors = [];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

after(() => closers.forEach((close) => close()));

function memoryStore() {
  let saved = [];
  return {
    save: async (tables) => { saved.push(...JSON.parse(JSON.stringify(tables))); },
    claim: async () => saved.splice(0),
  };
}

const LIMITS = { events: 1e6, rooms: 1e6, addressRooms: 1e6, wrongCodes: 1e6, openRooms: 1e6, connections: 1e6 };

async function listen(create, deps) {
  const http = createServer();
  const io = new Server(http);
  const game = create(io, {
    onError: (err, where) => errors.push(`${where}: ${err.stack}`), limits: LIMITS, listEveryMs: 0, openPauseMs: 60, resumeMs: 5, ...deps,
  });
  await new Promise((resolve) => http.listen(0, resolve));
  closers.push(() => { io.close(); http.close(); });
  return { game, url: `http://localhost:${http.address().port}` };
}

const tienlen = (deps) => listen(createGameServer, {
  animationMs: 0,
  botDelay: () => 5000,
  getUser: async (headers) => (headers['x-test-user'] ? { id: headers['x-test-user'] } : null),
  loadPlayer: async (id) => ({ userId: id, name: id, termsAccepted: true }),
  getBalance: async () => 5000,
  recordOnlineHand: async () => {},
  ...deps,
});
const hokm = async (deps) => {
  const { game, url } = await listen(createHokmServer, { animationMs: () => 0, botThinkMs: () => 5000, nextHandMs: 5, ...deps });
  return { game, url: `${url}/hokm` };
};

let people = 0;
async function person(url, { user, key = `open-key-${people}`, ip = `10.8.0.${people}` } = {}) {
  people += 1;
  const socket = connect(url, {
    transports: ['websocket'], forceNew: true, reconnection: false, auth: { key, tab: key }, extraHeaders: { 'cf-connecting-ip': ip, ...(user && { 'x-test-user': user }) },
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

async function until(socket, event, matches = () => true) {
  const end = Date.now() + 5000;
  for (;;) {
    const at = socket.got.findIndex(([name, data]) => name === event && matches(data));
    if (at >= 0) return socket.got.splice(at, 1)[0][1];
    if (Date.now() > end) throw new Error(`no ${event}`);
    await wait(3);
  }
}
const heard = (socket, event) => socket.got.filter(([name]) => name === event).map(([, data]) => data);

async function hokmPair(url, options) {
  const host = await person(url);
  host.emit('create', { nickname: 'Host', target: 3, ...options });
  const { code } = await until(host, 'waiting');
  const guest = await person(url);
  guest.emit('join', { code, nickname: 'Guest' });
  await until(host, 'update');
  await until(guest, 'update');
  return { host, guest, code };
}

async function tienlenPair(url, options) {
  const host = await person(url);
  host.emit('create-room', { nickname: 'Host', maxPlayers: 2, ...options });
  const { roomCode: code } = await until(host, 'room-created');
  const guest = await person(url);
  guest.emit('join-room', { roomCode: code, nickname: 'Guest' });
  await until(host, 'game-start');
  await until(guest, 'game-start');
  return { host, guest, code };
}

test('open Hokm tables are listed until they are full, tables for friends never are', async () => {
  const { url } = await hokm();
  const looking = await person(url);
  looking.emit('watch-rooms');
  assert.deepEqual(await until(looking, 'room-list'), []);
  const friend = await person(url);
  friend.emit('create', { nickname: 'Friend' });
  await until(friend, 'waiting');
  const lone = await person(url);
  lone.emit('create', { nickname: 'Lone', bot: true, isPublic: true });
  await until(lone, 'update');
  const host = await person(url);
  host.emit('create', { nickname: 'Host', target: 5, chaos: true, isPublic: true });
  const { code, isPublic, tv } = await until(host, 'waiting');
  assert.deepEqual([isPublic, tv.off], [true, true]);
  assert.deepEqual(await until(looking, 'room-list', (list) => list.length > 0), [{ code, host: 'Host', players: 1, size: 2, target: 5, chaos: true }]);
  looking.emit('join', { code, nickname: 'New' });
  await until(looking, 'update');
  await until(looking, 'room-list', (list) => list.length === 0);
});

test('an open 2 vs 2 table starts when the fourth player sits down, a private one waits for its host', async () => {
  const { url } = await hokm();
  for (const isPublic of [true, false]) {
    const host = await person(url);
    host.emit('create', { teams: true, isPublic });
    const { code } = await until(host, 'waiting');
    for (let i = 0; i < 3; i++) (await person(url)).emit('join', { code });
    if (isPublic) await until(host, 'update');
    else {
      await until(host, 'waiting', ({ seats }) => seats.length === 4);
      await wait(40);
      assert.equal(heard(host, 'update').length, 0);
    }
  }
});

test('nobody can watch an open Hokm table until a player allows it', async () => {
  const { url } = await hokm();
  const { host, code } = await hokmPair(url, { isPublic: true });
  const screen = await person(url);
  screen.emit('watch', { code });
  assert.match((await until(screen, 'watch-over')).reason, /turned off/);
  host.emit('tv', { off: false });
  await until(host, 'tv', ({ off }) => !off);
  screen.emit('watch', { code });
  assert.equal((await until(screen, 'watch')).code, code);
});

const GAMES = [
  { name: 'Tiến Lên', open: tienlen, pair: tienlenPair, resume: 'unpause', resumed: 'unpaused' },
  { name: 'Hokm', open: hokm, pair: hokmPair, resume: 'resume', resumed: 'resumed' },
];

for (const { name, open, pair, resume, resumed } of GAMES) {
  test(`${name}: at an open table each player gets 2 pauses that end by themselves`, async () => {
    const { url } = await open();
    const { host, guest } = await pair(url, { isPublic: true });
    for (let i = 0; i < 2; i++) {
      host.emit('pause');
      const paused = await until(guest, 'paused');
      assert.ok(paused.msLeft > 0 && paused.msLeft <= 60 && !('until' in paused));
      await until(guest, resumed);
    }
    host.emit('pause');
    assert.equal((await until(host, 'notice')).text, NO_PAUSES_LEFT);
    assert.equal(heard(guest, 'paused').length, 0);
    guest.emit('pause');
    await until(host, 'paused');
    host.emit(resume);
    await until(guest, resumed);
    await wait(90);
    assert.equal(heard(guest, resumed).length, 0);
  });

  test(`${name}: with friends a pause has no limit`, async () => {
    const { url } = await open();
    const { host, guest } = await pair(url, {});
    for (let i = 0; i < 4; i++) {
      host.emit('pause');
      assert.equal('msLeft' in (await until(guest, 'paused')), false);
      if (i === 0) {
        await wait(90);
        assert.equal(heard(guest, resumed).length, 0);
      }
      guest.emit(resume);
      await until(guest, resumed);
    }
  });

  test(`${name}: chat is slowed down at an open table, not with friends`, async () => {
    const { url } = await open();
    for (const [isPublic, arrived] of [[true, 20], [false, 30]]) {
      const { host, guest } = await pair(url, { isPublic });
      for (let i = 0; i < 30; i++) host.emit('chat', { text: `message ${i}` });
      if (isPublic) assert.equal((await until(host, 'notice')).text, CHAT_TOO_FAST);
      for (let i = 0; i < 100 && heard(guest, 'chat').length < arrived; i++) await wait(30);
      await wait(60);
      assert.equal(heard(guest, 'chat').length, arrived);
    }
  });
}

test('chat is slowed down in Quick Match', async () => {
  const { url } = await tienlen();
  const pair = [await person(url, { user: 'chatty' }), await person(url, { user: 'quiet' })];
  for (const socket of pair) socket.emit('find-match', { bet: 10, maxPlayers: 2 });
  await until(pair[1], 'game-start');
  for (let i = 0; i < 30; i++) pair[0].emit('chat', { text: `message ${i}` });
  await until(pair[0], 'notice');
  assert.equal(heard(pair[1], 'chat').length, 20);
});

test('a server update keeps an open Hokm table open, its pauses counted, and does not leave it paused', async () => {
  const store = memoryStore();
  const old = await hokm({ store, claimEveryMs: 5, openPauseMs: 60000 });
  const { host, guest } = await hokmPair(old.url, { isPublic: true });
  for (let i = 0; i < 2; i++) {
    host.emit('pause');
    await until(guest, 'paused');
    if (i === 0) guest.emit('resume');
  }
  await old.game.handOff(1000);
  const next = await hokm({ store, claimEveryMs: 5 });
  const [host2, guest2] = [await person(next.url, { key: host.auth.key }), await person(next.url, { key: guest.auth.key })];
  for (const socket of [host2, guest2]) socket.emit('rejoin', { playing: true });
  await until(host2, 'resumed');
  host2.emit('pause');
  assert.equal((await until(host2, 'notice')).text, NO_PAUSES_LEFT);
  assert.equal(next.game.live()[0].isPublic, true);
});

test('one network cannot fill the list, and the list is not sent on every change', async () => {
  const flood = Array.from({ length: 100 }, (_, i) => ({ code: `F${i}`, openedFrom: '6.6.6.6' }));
  const others = Array.from({ length: 80 }, (_, i) => ({ code: `O${i}`, openedFrom: `7.7.7.${i}` }));
  const listed = pickListed([...flood, ...others]);
  assert.equal(listed.length, 50);
  assert.equal(listed.filter((r) => r.openedFrom === '6.6.6.6').length, 3);
  let told = 0;
  const tell = createAnnouncer(() => { told += 1; }, 40);
  for (let i = 0; i < 50; i++) tell();
  assert.equal(told, 1);
  await wait(70);
  assert.equal(told, 2);
});

test('no handler threw', () => assert.deepEqual(errors, []));
