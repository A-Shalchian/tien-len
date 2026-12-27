import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { createGameServer } from './game-server.js';
import { createHokmServer } from './hokm/server.js';
import { createScreens } from './screens.js';
import { closeRoom, createRoom, rooms } from './rooms.js';

const errors = [];
const closers = [];
after(() => closers.reverse().forEach((close) => close()));

const LIMITS = { events: 1e6, rooms: 1e6, addressRooms: 1e6, wrongCodes: 1e6, openRooms: 1e6, connections: 1e6 };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function memoryStore() {
  let saved = [];
  return { save: async (tables) => { saved.push(...JSON.parse(JSON.stringify(tables))); }, claim: async () => saved.splice(0) };
}

async function listen({ limits, stores, ...deps } = {}) {
  const http = createServer();
  const io = new Server(http);
  const screens = createScreens(io);
  const shared = { limits: { ...LIMITS, ...limits }, onError: (err, where) => errors.push(`${where}: ${err.stack}`), claimEveryMs: 20, screens };
  const game = createGameServer(io, {
    ...shared, animationMs: 0, botDelay: () => 1, turnMs: 60000, nextHandMs: 20, resumeMs: 10,
    getUser: async (headers) => (headers['x-test-user'] ? { id: headers['x-test-user'] } : null),
    loadPlayer: async (id) => ({ userId: id, name: `Player ${id}`, termsAccepted: true }),
    getBalance: async () => 5000, recordOnlineHand: async () => {},
    store: stores?.game, ...deps,
  });
  const hokm = createHokmServer(io, { ...shared, animationMs: () => 0, botThinkMs: () => 1, turnMs: 60000, nextHandMs: 5, store: stores?.hokm });
  await new Promise((resolve) => http.listen(0, resolve));
  closers.push(() => { io.close(); http.close(); });
  return { url: `http://localhost:${http.address().port}`, game, hokm, screens };
}

let people = 0;
async function client(target, { user, screen } = {}) {
  people += 1;
  const id = `screens-key-${people}`;
  const socket = connect(target, {
    transports: ['websocket'], forceNew: true, reconnection: false,
    extraHeaders: user ? { 'x-test-user': user, 'cf-connecting-ip': `10.7.0.${people}` } : {},
    auth: screen ? { version: 'now' } : { key: id, tab: id, version: 'now' },
  });
  closers.push(() => socket.close());
  socket.seen = [];
  socket.onAny((event, data) => socket.seen.push([event, data]));
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return socket;
}

function until(socket, event, matches = () => true, ms = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event}`)), ms);
    timer.unref();
    const listener = (data) => {
      if (!matches(data)) return;
      clearTimeout(timer);
      socket.off(event, listener);
      resolve(data);
    };
    socket.on(event, listener);
  });
}

const screenAt = (url) => client(`${url}/hokm`, { screen: true });

async function watch(url, code) {
  const tv = await screenAt(url);
  tv.emit('watch', { code });
  return { tv, first: await until(tv, 'watch') };
}

async function tienLen(url, options = {}) {
  const host = await client(url);
  host.emit('create-room', { nickname: 'Ana', maxPlayers: 3, stake: 5, ...options });
  const { roomCode } = await until(host, 'room-created');
  return { host, code: roomCode };
}

async function hokmTable(url) {
  const host = await client(`${url}/hokm`);
  host.emit('create', { nickname: 'Reza' });
  const { code } = await until(host, 'waiting');
  return { host, code };
}

async function started(url) {
  const { host, code } = await tienLen(url, { maxPlayers: 2 });
  const guest = await client(url);
  const deal = until(host, 'game-start');
  guest.emit('join-room', { roomCode: code, nickname: 'Ben' });
  await deal;
  return { host, guest, code };
}

test('one page opens the right game from the code alone', async () => {
  const { url } = await listen();
  const [a, b] = [await tienLen(url), await hokmTable(url)];
  const { tv, first } = await watch(url, a.code.toLowerCase());
  assert.deepEqual([first.game, first.code, first.size, first.stake], ['tienlen', a.code, 3, 5]);
  assert.deepEqual(first.seats.map((s) => s.name), ['Ana']);
  assert.equal(first.view, undefined);
  const left = until(a.host, 'tv', (d) => d.count === 0);
  tv.emit('watch', { code: b.code });
  const other = await until(tv, 'watch');
  assert.deepEqual([other.game, other.code], ['hokm', b.code]);
  assert.deepEqual(await left, { count: 0, off: false });
});

test('a table code is never used by both games', async () => {
  const { url, screens } = await listen();
  const { code } = await hokmTable(url);
  assert.equal(screens.isTaken(code), true);
  const made = createRoom({ socketId: 'fake', ip: null });
  assert.notEqual(made, code);
  assert.equal(screens.isTaken(made), true);
  closeRoom(made);

  const stores = { game: memoryStore(), hokm: memoryStore() };
  const first = await listen({ stores });
  const table = await tienLen(first.url);
  await first.game.handOff(1000);
  const [saved] = await stores.game.claim();
  const second = await listen({ stores: { game: stores.game, hokm: memoryStore() } });
  const hokm = await hokmTable(second.url);
  await stores.game.save([{ ...saved, code: hokm.code }]);
  await wait(80);
  const moved = [...rooms.values()].find((room) => room.players[0].nickname === 'Ana' && room.host === saved.host);
  assert.ok(moved && moved.code !== hokm.code, `restored as ${moved?.code}`);
  assert.equal((await watch(second.url, hokm.code)).first.game, 'hokm');
  assert.ok(table.code);
});

test('a screen follows a hand from the free seats to the open cards, and never gets a hand early', async () => {
  const { url } = await listen({ turnMs: 1 });
  const { host, code } = await tienLen(url);
  const { tv } = await watch(url, code);
  const joined = until(tv, 'watch', (d) => d.seats.length === 2);
  const guest = await client(url);
  guest.emit('join-room', { roomCode: code, nickname: 'Ben' });
  assert.equal((await joined).view, undefined);
  const dealt = until(tv, 'watch', (d) => d.view);
  host.emit('start-game', { bots: true });
  const start = await dealt;
  assert.deepEqual(start.events, [{ t: 'deal', hand: Array(13).fill(null), reset: false }]);
  assert.equal(start.seats.length, 3);
  let hands = 0;
  while (hands < 4) {
    await until(tv, 'watch', (d) => d.view?.phase === 'over', 20000);
    hands += 1;
    for (const socket of [host, guest]) socket.emit('new-hand');
  }
  const cards = (value) => [...JSON.stringify(value).matchAll(/"id":"((?:10|[2-9JQKA])[SHCD])"/g)].map(([, id]) => id);
  let played = new Set();
  let checked = 0;
  for (const [event, update] of tv.seen) {
    if (event !== 'watch' || !update.view) {
      assert.deepEqual(cards(update), []);
      continue;
    }
    if (update.events.some((e) => e.t === 'deal')) played = new Set();
    if (update.view.phase === 'over') continue;
    for (const e of update.events) if (e.t === 'play') for (const c of e.cards) played.add(c.id);
    for (const id of cards(update)) assert.ok(played.has(id), `${id} was sent early`);
    checked += 1;
  }
  assert.ok(checked > 30);
  assert.ok(!JSON.stringify(tv.seen).includes('screens-key'));
});

test('a screen that joins in the middle of a hand gets no hands', async () => {
  const { url } = await listen();
  const { host, code } = await started(url);
  const { first } = await watch(url, code);
  assert.deepEqual(Object.values(first.view.counts), [13, 13]);
  assert.ok(first.msLeft > 0 && first.budget === 60000);
  const room = rooms.get(code);
  const all = JSON.stringify(first);
  for (const card of Object.values(room.game.hands).flat()) assert.ok(!all.includes(`"${card.id}"`));
  assert.deepEqual(first.events, []);
  assert.ok(host.connected);
});

test('a screen sees pauses, resets, emotes, the look and who is away, but no chat', async () => {
  const { url } = await listen();
  const { host, guest, code } = await started(url);
  const { tv } = await watch(url, code);
  const paused = until(tv, 'paused');
  host.emit('pause');
  assert.equal((await paused).name, 'Ana');
  const resumed = until(tv, 'resumed');
  guest.emit('unpause');
  assert.ok((await resumed).msLeft > 0);
  const [emote, deck, cloth] = [until(tv, 'emote'), until(tv, 'deck'), until(tv, 'cloth')];
  host.emit('emote', { emoteId: '😂' });
  guest.emit('deck', { deck: 'tet' });
  guest.emit('cloth', { cloth: 'night' });
  await wait(40);
  host.emit('deck', { deck: rooms.get(code).deck === 'lotus' ? 'drum' : 'lotus' });
  host.emit('cloth', { cloth: 'jade' });
  assert.deepEqual(await emote, { p: rooms.get(code).players[0].id, id: '😂' });
  assert.equal((await deck).deck, rooms.get(code).deck);
  assert.equal((await cloth).cloth, 'jade');
  host.emit('chat', { text: 'secret plan', ref: 'reference-1' });
  await until(guest, 'chat');
  const vote = until(tv, 'paused');
  host.emit('reset', {});
  assert.equal((await vote).vote, true);
  const again = until(tv, 'watch', (d) => d.events?.[0]?.t === 'deal');
  guest.emit('reset', { agree: true });
  assert.equal((await again).events[0].reset, true);
  const away = until(tv, 'seats', (d) => d.seats.some((s) => s.away));
  guest.disconnect();
  assert.equal((await away).seats.find((s) => s.away).name, 'Ben');
  assert.ok(!JSON.stringify(tv.seen).includes('secret plan'));
});

test('a screen cannot play or change a table', async () => {
  const { url } = await listen();
  const { host, guest, code } = await started(url);
  const { tv } = await watch(url, code);
  const heard = [];
  for (const socket of [host, guest]) socket.onAny((event) => heard.push(event));
  const main = await client(url);
  for (const socket of [tv, main]) {
    for (const [event, data] of [['play-cards', { cardIds: ['3S'] }], ['pass'], ['pause'], ['unpause'], ['reset', {}], ['deck', { deck: 'lotus' }], ['cloth', { cloth: 'jade' }], ['emote', { emoteId: '😂', id: '😂' }], ['chat', { text: 'hi' }], ['tv', { off: true }], ['new-hand'], ['start-game', {}]]) socket.emit(event, data);
  }
  await wait(80);
  assert.deepEqual(heard.filter((event) => event !== 'tv'), []);
  assert.equal(rooms.get(code).tvOff, false);
});

test('players see the number of screens and can turn watching off and on', async () => {
  const { url } = await listen();
  const { host, guest, code } = await started(url);
  const counted = until(guest, 'tv');
  const { tv } = await watch(url, code);
  assert.deepEqual(await counted, { count: 1, off: false });
  const [over, told] = [until(tv, 'watch-over'), until(host, 'tv')];
  guest.emit('tv', { off: true });
  assert.match((await over).reason, /Watching is turned off/);
  assert.deepEqual(await told, { count: 0, off: true });
  const before = tv.seen.length;
  host.emit('emote', { emoteId: '😂' });
  await until(guest, 'emote');
  tv.emit('watch', { code });
  await until(tv, 'watch-over');
  assert.ok(tv.seen.slice(before).every(([event]) => event === 'watch-over'));
  guest.emit('tv', { off: false });
  await until(host, 'tv');
  tv.emit('watch', { code });
  assert.equal((await until(tv, 'watch')).code, code);
});

test('watching starts off where strangers can sit, and a player there can turn it on', async () => {
  const { url } = await listen();
  const { host, code } = await tienLen(url, { isPublic: true });
  const tv = await screenAt(url);
  tv.emit('watch', { code });
  assert.match((await until(tv, 'watch-over')).reason, /Watching is turned off/);
  host.emit('tv', { off: false });
  assert.deepEqual(await until(host, 'tv'), { count: 0, off: false });
  tv.emit('watch', { code });
  assert.equal((await until(tv, 'watch')).code, code);

  const pair = [await client(url, { user: 'tv-a' }), await client(url, { user: 'tv-b' })];
  const starts = pair.map((socket) => until(socket, 'game-start'));
  for (const socket of pair) socket.emit('find-match', { bet: 1, maxPlayers: 2 });
  const [match] = await Promise.all(starts);
  assert.equal(match.ranked, true);
  assert.deepEqual(match.tv, { count: 0, off: true });
  tv.emit('watch', { code: match.roomCode });
  assert.match((await until(tv, 'watch-over')).reason, /Watching is turned off/);
});

test('a table takes 10 screens and one more is turned away', async () => {
  const { url } = await listen();
  const { code } = await started(url);
  for (let i = 0; i < 10; i++) await watch(url, code);
  const extra = await screenAt(url);
  extra.emit('watch', { code });
  assert.match((await until(extra, 'watch-over')).reason, /10 screens/);
});

test('a closed table sends its screens away, and screens do not keep one open', async () => {
  const { url, game } = await listen();
  const one = await tienLen(url);
  const { tv } = await watch(url, one.code);
  const gone = until(tv, 'watch-over');
  one.host.emit('leave-room');
  assert.match((await gone).reason, /closed/);
  const two = await started(url);
  tv.emit('watch', { code: two.code });
  await until(tv, 'watch');
  const closed = until(tv, 'watch-over');
  game.closeRoomFor(two.code, 'An admin closed this room.');
  assert.equal((await closed).reason, 'An admin closed this room.');
  tv.emit('watch', { code: two.code });
  assert.equal((await until(tv, 'watch-over')).reason, 'Room not found');
});

test('wrong codes on the TV page count against both games', async () => {
  const { url } = await listen({ limits: { wrongCodes: 3, wrongCodeWindowMs: 60000 } });
  const [a, b] = [await tienLen(url), await hokmTable(url)];
  const tv = await screenAt(url);
  for (let i = 0; i < 3; i++) {
    tv.emit('watch', { code: '????' });
    assert.equal((await until(tv, 'watch-over')).reason, 'Room not found');
  }
  for (const { code } of [a, b]) {
    tv.emit('watch', { code });
    assert.notEqual((await until(tv, 'watch-over')).reason, 'Room not found');
  }
  const guest = await client(url);
  guest.emit('join-room', { roomCode: a.code, nickname: 'Ben' });
  assert.notEqual((await until(guest, 'join-error')).error, 'Room not found');
  const other = await client(`${url}/hokm`);
  other.emit('join', { code: b.code, nickname: 'Ben' });
  assert.notEqual((await until(other, 'problem')).error, 'Room not found');
});

test('wrong codes when joining one game block the TV page but not the other game', async () => {
  const { url } = await listen({ limits: { wrongCodes: 3, wrongCodeWindowMs: 60000 } });
  const { code } = await hokmTable(url);
  const guest = await client(url);
  for (let i = 0; i < 3; i++) {
    guest.emit('join-room', { roomCode: '????', nickname: 'Ben' });
    await until(guest, 'join-error');
  }
  const tv = await screenAt(url);
  tv.emit('watch', { code });
  assert.notEqual((await until(tv, 'watch-over')).reason, 'Room not found');
  const other = await client(`${url}/hokm`);
  other.emit('join', { code, nickname: 'Ben' });
  assert.ok(await until(other, 'update'));
});

test('a screen finds its table after a server update, and watching stays off if it was off', async () => {
  const stores = { game: memoryStore(), hokm: memoryStore() };
  const first = await listen({ stores });
  const [on, off] = [await started(first.url), await started(first.url)];
  off.host.emit('tv', { off: true });
  await until(off.host, 'tv');
  const { tv: old } = await watch(first.url, on.code);
  const cut = until(old, 'disconnect');
  await Promise.all([first.game.handOff(1000), first.hokm.handOff(1000)]);
  await cut;
  const second = await listen({ stores });
  const [tv, other] = [await screenAt(second.url), await screenAt(second.url)];
  const [found, refused] = [until(tv, 'watch'), until(other, 'watch-over')];
  tv.emit('watch', { code: on.code });
  other.emit('watch', { code: off.code });
  const update = await found;
  assert.deepEqual([update.game, update.code, update.view.phase], ['tienlen', on.code, 'play']);
  assert.match((await refused).reason, /Watching is turned off/);
});

test('nothing went wrong on the server', () => assert.deepEqual(errors, []));
