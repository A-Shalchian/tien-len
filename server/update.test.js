import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { createGameServer } from './game-server.js';
import { createTableStore } from './table-store.js';

const errors = [];
const sockets = [];
const servers = [];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function memoryStore() {
  let saved = [];
  return {
    peek: () => saved,
    save: async (tables) => { saved.push(...JSON.parse(JSON.stringify(tables))); },
    claim: async () => saved.splice(0),
  };
}

async function listen(deps = {}) {
  const http = createServer();
  const io = new Server(http);
  const game = createGameServer(io, {
    getUser: async (headers) => (headers['x-test-user'] ? { id: headers['x-test-user'] } : null),
    loadPlayer: async (id) => ({ userId: id, name: `Player ${id}`, termsAccepted: true }),
    getBalance: async () => 5000,
    recordOnlineHand: async () => {},
    onError: (err, where) => errors.push(`${where}: ${err.stack}`),
    limits: { events: 1e6, rooms: 1e6, addressRooms: 1e6, wrongCodes: 1e6, openRooms: 1e6, connections: 1e6 },
    botDelay: () => 1,
    claimEveryMs: 10,
    ...deps,
  });
  await new Promise((resolve) => http.listen(0, resolve));
  servers.push(() => { io.close(); http.close(); });
  return { game, url: `http://localhost:${http.address().port}` };
}

function client(url, who) {
  const socket = connect(url, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: who.user ? { 'x-test-user': who.user, 'cf-connecting-ip': who.ip } : {},
    auth: { key: who.key, tab: who.tab },
  });
  sockets.push(socket);
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function until(socket, event, matches = () => true, ms = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event} within ${ms} ms`)), ms);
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

let people = 0;
function person(extra = {}) {
  people += 1;
  return { key: `update-key-${people}`, tab: `update-tab-${people}`, ...extra };
}

async function friends(url, count = 2, options = {}) {
  const who = Array.from({ length: count }, () => person());
  const seats = [];
  for (const p of who) seats.push(await client(url, p));
  const starts = seats.map((s) => until(s, 'game-start'));
  seats[0].emit('create-room', { nickname: 'Ana', maxPlayers: count, ...options });
  const { roomCode } = await until(seats[0], 'room-created');
  for (const s of seats.slice(1)) s.emit('join-room', { roomCode, nickname: 'Ben' });
  const dealt = await Promise.all(starts);
  return dealt[0].firstPlayer ? { who, seats, roomCode, starts: dealt } : friends(url, count, options);
}

async function comeBack(url, who) {
  const socket = await client(url, who);
  const back = until(socket, 'rejoined');
  socket.emit('rejoin', { playing: true });
  return { socket, state: await back };
}

after(() => {
  for (const socket of sockets) socket.disconnect();
  for (const close of servers) close();
});

test('an update keeps a running hand: same cards, table, turn and time left', async () => {
  const store = memoryStore();
  const old = await listen({ store, turnMs: 20000 });
  const { who, seats, roomCode, starts } = await friends(old.url);
  const first = starts.findIndex((s) => s.firstPlayer === s.you);
  const low = starts[first].hand[0].id;
  const played = seats.map((s) => until(s, 'game-state', (g) => g.table.length > 0));
  seats[first].emit('play-cards', { cardIds: [low] });
  const before = await Promise.all(played);
  const dropped = seats.map((s) => until(s, 'disconnect'));
  await wait(100);
  assert.deepEqual(await old.game.handOff(1000), { unfinished: 0, handedOver: 1 });
  assert.deepEqual(await Promise.all(dropped), ['transport close', 'transport close']);

  const fresh = await listen({ store, turnMs: 20000 });
  const a = await comeBack(fresh.url, who[0]);
  assert.equal(a.state.roomCode, roomCode);
  assert.equal(a.state.start.you, starts[0].you);
  assert.deepEqual(a.state.state.hand, before[0].hand);
  assert.deepEqual(a.state.state.table.map((c) => c.id), [low]);
  assert.equal(a.state.state.turn, before[0].turn);
  assert.equal(a.state.state.turnMsLeft, null);

  const going = until(a.socket, 'game-state', (g) => g.turnMsLeft !== null);
  const b = await comeBack(fresh.url, who[1]);
  assert.deepEqual(b.state.state.hand, before[1].hand);
  const clock = await going;
  assert.ok(clock.turnMsLeft > 20000 && clock.turnMsLeft < 22950, `${clock.turnMsLeft} ms left`);
  assert.deepEqual(clock.away, []);

  const next = [a.socket, b.socket][1 - first];
  const passed = until(a.socket, 'game-state', (g) => g.passedBy);
  next.emit('pass');
  assert.equal((await passed).turn, starts[first].you);
  assert.deepEqual(errors, []);
});

test('a player who does not come back is covered by a bot and can return later', async () => {
  const store = memoryStore();
  const old = await listen({ store, turnMs: 200 });
  const { who, starts } = await friends(old.url);
  await old.game.handOff(1000);
  const fresh = await listen({ store, holdMs: 60, botDelay: () => 20, turnMs: 40, dropGraceMs: 0 });
  const a = await comeBack(fresh.url, who[0]);
  await until(a.socket, 'game-state', (g) => g.away.includes(starts[1].you) && g.opponents[starts[1].you] < 13);
  const b = await comeBack(fresh.url, who[1]);
  assert.equal(b.state.start.you, starts[1].you);
});

test('between hands, a press on next hand is kept', async () => {
  const store = memoryStore();
  const old = await listen({ store, turnMs: 5, nextHandMs: 60000 });
  const { who, seats, roomCode } = await friends(old.url);
  await Promise.all(seats.map((s) => until(s, 'hand-over')));
  for (const s of seats) s.emit('resume');
  await wait(30);
  seats[0].emit('new-hand');
  await until(seats[0], 'waiting-for-opponent');
  await old.game.handOff(1000);
  assert.ok(store.peek().find((t) => t.code === roomCode).nextHandLeft > 50000);

  const fresh = await listen({ store, nextHandMs: 60000 });
  const a = await comeBack(fresh.url, who[0]);
  assert.ok(a.state.handOver.data.order.length > 0);
  const timer = until(a.socket, 'next-hand-timer');
  const b = await comeBack(fresh.url, who[1]);
  const { nextHandMs } = await timer;
  assert.ok(nextHandMs > 50000, `next hand in ${nextHandMs} ms`);
  const dealt = until(a.socket, 'game-start');
  b.socket.emit('new-hand');
  assert.equal((await dealt).hand.length, 13);
});

test('a waiting room keeps its code and players, and the game can still start', async () => {
  const store = memoryStore();
  const old = await listen({ store });
  const host = person();
  const guest = person();
  const h = await client(old.url, host);
  h.emit('create-room', { nickname: 'Host', maxPlayers: 3, isPublic: true });
  const { roomCode } = await until(h, 'room-created');
  const g = await client(old.url, guest);
  g.emit('join-room', { roomCode, nickname: 'Guest' });
  await until(g, 'player-joined');
  await old.game.handOff(1000);

  const fresh = await listen({ store });
  const h2 = await client(fresh.url, host);
  const waiting = until(h2, 'player-joined');
  h2.emit('rejoin', { playing: true });
  const room = await waiting;
  assert.equal(room.roomCode, roomCode);
  assert.equal(room.playerCount, 2);
  const g2 = await client(fresh.url, guest);
  g2.emit('rejoin', { playing: true });
  await until(g2, 'player-joined');
  const started = until(g2, 'game-start');
  h2.emit('start-game');
  assert.equal((await started).players.length, 2);
});

test('a waiting room is still there for a host who loses connection for a moment', async () => {
  const { url } = await listen();
  const host = person();
  const h = await client(url, host);
  h.emit('create-room', { nickname: 'Host', maxPlayers: 2 });
  const { roomCode } = await until(h, 'room-created');
  h.disconnect();
  await wait(50);
  const h2 = await client(url, host);
  const back = until(h2, 'player-joined');
  h2.emit('rejoin', { playing: true });
  assert.equal((await back).roomCode, roomCode);
  const guest = await client(url, person());
  const started = until(h2, 'game-start');
  guest.emit('join-room', { roomCode, nickname: 'Guest' });
  assert.equal((await started).players.length, 2);

  const again = await client(url, person());
  again.emit('create-room', { nickname: 'Again', maxPlayers: 2 });
  const { roomCode: closing } = await until(again, 'room-created');
  again.emit('leave-room');
  await wait(50);
  const late = await client(url, person());
  late.emit('join-room', { roomCode: closing, nickname: 'Late' });
  assert.match((await until(late, 'join-error')).error, /not found/);
});

test('a table that is still being picked up when the next update hits moves on', async () => {
  const store = memoryStore();
  const old = await listen({ store });
  const { who } = await friends(old.url);
  await old.game.handOff(1000);
  let slow = true;
  const middle = await listen({ store: { ...store, claim: async () => { const tables = await store.claim(); if (slow) await wait(150); return tables; } } });
  await wait(20);
  await middle.game.handOff(1000);
  slow = false;
  const fresh = await listen({ store });
  await comeBack(fresh.url, who[0]);
});

for (const restart of [false, true]) {
  test(`connections cut in the middle of a turn keep the clock and the cards${restart ? ' when an update follows' : ''}`, async () => {
    const store = memoryStore();
    const old = await listen({ store, turnMs: 20000 });
    const { who, seats, starts, roomCode } = await friends(old.url);
    await wait(300);
    for (const s of seats) s.io.engine.close();
    await wait(200);
    let { url } = old;
    if (restart) {
      await old.game.handOff(1000);
      const { turnLeft } = store.peek().find((t) => t.code === roomCode);
      assert.ok(turnLeft > 18000 && turnLeft < 19800, `saved ${turnLeft} ms`);
      ({ url } = await listen({ store, turnMs: 20000 }));
    }
    const a = await comeBack(url, who[0]);
    const clock = until(a.socket, 'game-state', (g) => g.turnMsLeft !== null);
    const b = await comeBack(url, who[1]);
    const mover = starts[0].firstPlayer === starts[0].you ? a : b;
    if (!restart && mover === a) mover.socket.emit('play-cards', { cardIds: [starts[0].hand[0].id] });
    const { turnMsLeft } = await clock;
    if (restart) assert.ok(turnMsLeft > 21000 && turnMsLeft < 22800, `${turnMsLeft} ms left`);
    assert.deepEqual(a.state.state.hand, starts[0].hand);
    assert.deepEqual(b.state.state.hand, starts[1].hand);
  });
}

test('Quick Match hands moved over and over pay out once each and lose no chips', async () => {
  const store = memoryStore();
  const recorded = [];
  const options = { store, turnMs: 12, botDelay: () => 3, nextHandMs: 20, holdMs: 40, resumeExtraMs: 0, recordOnlineHand: async (hand) => { recorded.push(hand); } };
  let server = await listen(options);
  const who = [person({ user: 'quick-1', ip: '10.0.0.1' }), person({ user: 'quick-2', ip: '10.0.0.2' })];
  let seats = await Promise.all(who.map((p) => client(server.url, p)));
  const starts = seats.map((s) => until(s, 'game-start'));
  for (const s of seats) s.emit('find-match', { bet: 10, maxPlayers: 2 });
  await Promise.all(starts);
  const movedHands = [];
  let balances = null;
  for (let i = 0; i < 80 && !(recorded.length >= 4 && movedHands.some((id) => recorded.some((h) => h.id === id))); i++) {
    for (const s of seats) {
      s.on('hand-over', () => s.emit('new-hand'));
      s.emit('resume');
      s.emit('new-hand');
    }
    await wait(90);
    await server.game.handOff(1000);
    const table = store.peek().find((t) => t.ranked);
    if (!table.game.handOver) movedHands.push(table.handId);
    balances = table.game.balances;
    server = await listen(options);
    const back = await Promise.all(who.map((p) => comeBack(server.url, p)));
    seats = back.map((b) => b.socket);
  }
  const ids = recorded.map((h) => h.id);
  assert.ok(ids.length >= 2, `only ${ids.length} hands ended`);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(movedHands.some((id) => ids.includes(id)), 'no hand was moved and then finished');
  for (const hand of recorded) {
    assert.equal(hand.players.reduce((sum, p) => sum + p.chips, 0), 0);
    assert.deepEqual(hand.players.map((p) => p.userId).sort(), ['quick-1', 'quick-2']);
  }
  assert.equal(Object.values(balances).reduce((sum, n) => sum + n, 0), 10000);
  assert.deepEqual(errors, []);
});

test('two tabs of one browser get their own seats back', async () => {
  const store = memoryStore();
  const old = await listen({ store });
  const key = 'one-browser-key';
  const who = [{ key, tab: 'tab-number-one' }, { key, tab: 'tab-number-two' }];
  const [a, b] = [await client(old.url, who[0]), await client(old.url, who[1])];
  const started = until(b, 'game-start');
  a.emit('create-room', { nickname: 'A', maxPlayers: 2 });
  const { roomCode } = await until(a, 'room-created');
  b.emit('join-room', { roomCode, nickname: 'B' });
  const { you, hand } = await started;
  await old.game.handOff(1000);
  const fresh = await listen({ store });
  const back = await comeBack(fresh.url, who[1]);
  assert.equal(back.state.start.you, you);
  assert.deepEqual(back.state.state.hand, hand);
});

test('a tab whose old connection died unnoticed gets its seat back, another tab does not take it', async () => {
  const { url } = await listen({ turnMs: 20000 });
  const { seats: [old, friend], who, starts } = await friends(url);
  const other = await client(url, { ...who[0], tab: 'some-other-tab' });
  const none = until(other, 'rejoin-none');
  other.emit('rejoin', { playing: true });
  await none;

  const { socket, state } = await comeBack(url, who[0]);
  assert.equal(state.start.you, starts[0].you);
  assert.deepEqual(state.state.hand, starts[0].hand);
  const wrong = [];
  old.onAny((event) => wrong.push(event));
  friend.on('player-away', () => wrong.push('away'));
  const said = until(socket, 'chat');
  friend.emit('chat', { text: 'still here' });
  await said;
  old.disconnect();
  await wait(100);
  assert.deepEqual(wrong, []);
});

test('a page that asks before the tables arrive gets its seat, or is told the table closed', async () => {
  const store = memoryStore();
  const old = await listen({ store });
  const { who } = await friends(old.url);
  await old.game.handOff(1000);
  const moving = store.claim();
  const fresh = await listen({ store, claimForMs: 300 });
  const early = await client(fresh.url, who[0]);
  const lost = await client(fresh.url, person());
  const back = until(early, 'rejoined');
  const closed = until(lost, 'room-closed');
  early.emit('rejoin', { playing: true });
  lost.emit('rejoin', { playing: true });
  await wait(50);
  await store.save(await moving);
  await back;
  assert.match((await closed).reason, /closed/);
});

test('if tables cannot be saved, the running hand finishes on the old server', async () => {
  const failures = [];
  const store = { save: async () => { throw new Error('database is down'); }, claim: async () => [] };
  const { game, url } = await listen({ store, turnMs: 5, drainCloseMs: 50, onError: (err, where) => failures.push(where) });
  const { seats } = await friends(url);
  const closed = until(seats[0], 'room-closed', () => true, 15000);
  const done = game.handOff(15000);
  assert.match((await closed).reason, /updating/);
  assert.deepEqual(await done, { unfinished: 0 });
  assert.deepEqual(failures, ['save tables']);
});

test('names Postgres cannot store do not stop the save', async () => {
  let sent = null;
  const store = createTableStore({ query: async (sql, params) => { sent = params; } }, 'tienlen_tables', 'here');
  await store.save([{ code: 'ABCD', name: 'cut \ud83d', other: 'a\0b', fine: 'Hi 😂' }]);
  assert.deepEqual(JSON.parse(sent[1]), [{ code: 'ABCD', name: 'cut ', other: 'ab', fine: 'Hi 😂' }]);
  assert.throws(() => createTableStore({}, 'x; drop table y', 'here'));
});

test('a damaged saved table is dropped and the others still open', async () => {
  const store = memoryStore();
  const old = await listen({ store });
  const { who, roomCode } = await friends(old.url);
  await old.game.handOff(1000);
  const good = (await store.claim()).find((table) => table.code === roomCode);
  const damaged = ['hands', 'balances'].map((part, i) => ({ ...good, code: `BAD${i}`, game: { ...good.game, [part]: null } }));
  await store.save([null, 'x', {}, ...damaged, good]);

  const dropped = [];
  const fresh = await listen({ store, onError: (err, where) => dropped.push(where) });
  const a = await comeBack(fresh.url, who[0]);
  assert.equal(a.state.roomCode, roomCode);
  assert.deepEqual(dropped, Array(5).fill('restore table'));
  assert.ok(fresh.game.live().rooms.every((room) => !room.code.startsWith('BAD')));
});
