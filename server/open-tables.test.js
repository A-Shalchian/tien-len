import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { createHokmServer } from './hokm/server.js';
import { createAnnouncer, pickListed } from './open-tables.js';

const closers = [];
const errors = [];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

after(() => closers.forEach((close) => close()));

const LIMITS = { events: 1e6, rooms: 1e6, addressRooms: 1e6, wrongCodes: 1e6, openRooms: 1e6, connections: 1e6 };

async function listen(create, deps) {
  const http = createServer();
  const io = new Server(http);
  const game = create(io, {
    onError: (err, where) => errors.push(`${where}: ${err.stack}`), limits: LIMITS, listEveryMs: 0, resumeMs: 5, ...deps,
  });
  await new Promise((resolve) => http.listen(0, resolve));
  closers.push(() => { io.close(); http.close(); });
  return { game, url: `http://localhost:${http.address().port}` };
}

const hokm = async (deps) => {
  const { game, url } = await listen(createHokmServer, { animationMs: () => 0, botThinkMs: () => 5000, nextHandMs: 5, ...deps });
  return { game, url: `${url}/hokm` };
};

let people = 0;
async function person(url, { key = `open-key-${people}`, ip = `10.8.0.${people}` } = {}) {
  people += 1;
  const socket = connect(url, {
    transports: ['websocket'], forceNew: true, reconnection: false, auth: { key, tab: key }, extraHeaders: { 'cf-connecting-ip': ip },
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
