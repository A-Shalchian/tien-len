import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { createGameServer } from './game-server.js';
import { rooms } from './rooms.js';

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
    animationMs: 0,
    version: 'now',
    getUser: async (headers) => (headers['x-test-user'] ? { id: headers['x-test-user'] } : null),
    loadPlayer: async (id) => ({ userId: id, name: `Player ${id}`, termsAccepted: true }),
    getBalance: async () => 5000,
    recordOnlineHand: async () => {},
    onError: (err, where) => errors.push(`${where}: ${err.stack}`),
    limits: { events: 1e6, rooms: 1e6, addressRooms: 1e6, openRooms: 1e6, connections: 1e6 },
    botDelay: () => 5,
    resumeMs: 30,
    resumeExtraMs: 0,
    claimEveryMs: 10,
    ...deps,
  });
  await new Promise((resolve) => http.listen(0, resolve));
  servers.push(() => { io.close(); http.close(); });
  return { game, url: `http://localhost:${http.address().port}` };
}

let people = 0;
async function client(url, { version = 'now', user, key } = {}) {
  people += 1;
  const socket = connect(url, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: user ? { 'x-test-user': user, 'cf-connecting-ip': `10.9.0.${people}` } : {},
    auth: { key: key ?? `extras-key-${people}`, ...(version && { version }) },
  });
  sockets.push(socket);
  socket.got = [];
  socket.onAny((event, data) => socket.got.push([event, data]));
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return socket;
}

async function until(socket, event, matches = () => true) {
  const end = Date.now() + 6000;
  for (;;) {
    const at = socket.got.findIndex(([name, data]) => name === event && matches(data));
    if (at >= 0) return socket.got.splice(at, 1)[0][1];
    if (Date.now() > end) throw new Error(`no ${event}`);
    await wait(5);
  }
}

const heard = (socket, event) => socket.got.filter(([name]) => name === event).map(([, data]) => data);

async function table(url, options = [{}, {}]) {
  const seats = [];
  for (const o of options) seats.push(await client(url, o));
  seats[0].emit('create-room', { nickname: 'Ana', maxPlayers: seats.length });
  const { roomCode } = await until(seats[0], 'room-created');
  for (const s of seats.slice(1)) s.emit('join-room', { roomCode, nickname: 'Ben' });
  const starts = [];
  for (const s of seats) starts.push(await until(s, 'game-start'));
  return starts[0].firstPlayer ? { seats, starts, roomCode } : table(url, options);
}

after(() => {
  for (const socket of sockets) socket.disconnect();
  for (const close of servers) close();
});

test('emojis and emotes reach everyone, and a page from before the update only gets what it can draw', async () => {
  const { url } = await listen();
  const { seats: [ana, ben, old], starts } = await table(url, [{}, {}, { version: null }]);
  ana.emit('emote', { emoteId: '💀' });
  ana.emit('emote', { emoteId: 'gg' });
  await wait(900);
  ana.emit('emote', { emoteId: 'gg' });
  await wait(100);
  const expected = [{ from: starts[0].you, emoteId: '💀' }, { from: starts[0].you, emoteId: 'gg' }];
  assert.deepEqual(heard(ana, 'emote'), expected);
  assert.deepEqual(heard(ben, 'emote'), expected);
  assert.deepEqual(heard(old, 'emote'), [expected[1]]);
});

test('chat is cleaned, sent once, kept for a player who comes back and never saved', async () => {
  const store = memoryStore();
  const { url, game } = await listen({ store });
  const { seats: [ana, ben], starts, roomCode } = await table(url, [{}, { key: 'extras-ben-key' }]);
  ana.emit('chat', { text: '  hi\0 there ', ref: 'ref-number-1' });
  ana.emit('chat', { text: 'hi there', ref: 'ref-number-1' });
  ana.emit('chat', { text: '   ', ref: 'ref-number-2' });
  ana.emit('chat', { text: 'x'.repeat(5000), ref: 'ref-number-3' });
  const first = await until(ben, 'chat');
  assert.equal(first.text, 'hi there');
  assert.equal(first.p, starts[0].you);
  assert.equal(first.name, 'Ana');
  const second = await until(ben, 'chat');
  assert.equal(second.text.length, 1500);
  assert.ok(second.id > first.id);
  ben.disconnect();
  await until(ana, 'player-away');
  const back = await client(url, { key: 'extras-ben-key' });
  back.emit('rejoin', { playing: true });
  const log = await until(back, 'chat-log');
  assert.equal(log.roomCode, roomCode);
  assert.deepEqual(log.messages.map((m) => m.id), [first.id, second.id]);
  assert.deepEqual(heard(back, 'chat'), []);
  await game.handOff(100);
  assert.equal(JSON.stringify(store.peek()).includes('hi there'), false);
});

test('a lone player with bots has nobody to chat with', async () => {
  const { url } = await listen();
  const ana = await client(url);
  ana.emit('create-room', { nickname: 'Ana', maxPlayers: 3, start: true });
  const start = await until(ana, 'game-start');
  assert.equal(start.players.length, 3);
  assert.equal(Object.values(start.bots).filter(Boolean).length, 2);
  ana.emit('chat', { text: 'hello', ref: 'ref-number-9' });
  await wait(60);
  assert.deepEqual(heard(ana, 'chat'), []);
});

test('starting alone in a waiting room fills the table with bots', async () => {
  const { url } = await listen();
  const ana = await client(url);
  ana.emit('create-room', { nickname: 'Ana', maxPlayers: 4 });
  await until(ana, 'room-created');
  ana.emit('start-game');
  const start = await until(ana, 'game-start');
  assert.equal(start.players.length, 4);
});

test('cards and cloth change for the whole table, with a wait between changes', async () => {
  const { url } = await listen();
  const { seats: [ana, ben], starts } = await table(url);
  assert.equal(starts[0].deck, 'drum');
  assert.equal(starts[0].cloth, 'lacquer');
  ben.emit('deck', { deck: 'nope' });
  ben.emit('deck', { deck: 'lotus' });
  ben.emit('cloth', { cloth: 'jade' });
  ana.emit('cloth', { cloth: 'night' });
  assert.deepEqual(await until(ana, 'deck'), { deck: 'lotus', by: starts[1].you, name: 'Ben' });
  assert.deepEqual(await until(ben, 'cloth'), { cloth: 'night', by: starts[0].you, name: 'Ana' });
  await wait(50);
  assert.equal(heard(ana, 'cloth').filter((c) => c.cloth === 'jade').length, 0);
});

test('a pause stops the clock and every play until someone resumes', async () => {
  const { url } = await listen({ turnMs: 400 });
  const { seats, starts } = await table(url);
  const first = starts.findIndex((s) => s.firstPlayer === s.you);
  seats[1 - first].emit('pause');
  const paused = await until(seats[first], 'paused');
  assert.equal(paused.by, starts[1 - first].you);
  seats[first].emit('play-cards', { cardIds: [starts[first].hand[0].id] });
  assert.equal((await until(seats[first], 'invalid-play')).reason, 'The game is paused');
  await wait(600);
  assert.deepEqual(heard(seats[first], 'turn-timeout'), []);
  seats[first].emit('unpause');
  const on = await until(seats[first], 'unpaused');
  assert.ok(on.turnMsLeft > 30 && on.turnMsLeft <= 430, `${on.turnMsLeft}`);
  seats[first].emit('play-cards', { cardIds: [starts[first].hand[0].id] });
  const state = await until(seats[1 - first], 'game-state', (g) => g.table.length > 0);
  assert.equal(state.lastPlay.type, 'single');
  assert.equal(state.paused, null);
});

test('a pause between hands holds the next deal', async () => {
  const { url } = await listen({ turnMs: 5, nextHandMs: 200 });
  const { seats: [ana, ben] } = await table(url);
  const over = await until(ana, 'hand-over');
  assert.ok(over.data.instantWin || over.last.cards.length > 0);
  ana.emit('pause');
  await until(ben, 'paused');
  ben.emit('new-hand');
  ana.emit('new-hand');
  await wait(400);
  assert.deepEqual(heard(ana, 'game-start'), []);
  ben.emit('unpause');
  assert.ok((await until(ana, 'unpaused')).nextHandMs > 0);
  ana.emit('new-hand');
  await until(ana, 'game-start');
});

test('a paused table waits for its players and opens again after an update', async () => {
  const store = memoryStore();
  const old = await listen({ store });
  const ana = await client(old.url, { key: 'extras-paused-key' });
  ana.emit('create-room', { nickname: 'Ana', maxPlayers: 2, start: true, deck: 'tet', cloth: 'wood' });
  const start = await until(ana, 'game-start');
  if (!start.firstPlayer) return;
  ana.emit('pause');
  await until(ana, 'paused');
  await old.game.handOff(100);
  const fresh = await listen({ store });
  await wait(80);
  const back = await client(fresh.url, { key: 'extras-paused-key' });
  back.emit('rejoin', { playing: true });
  const { state } = await until(back, 'rejoined');
  assert.equal(state.paused.by, start.you);
  assert.equal(state.deck, 'tet');
  assert.equal(state.cloth, 'wood');
  assert.equal(state.turnMsLeft, null);
  back.emit('unpause');
  await until(back, 'unpaused');
  await until(back, 'game-state', () => true).catch(() => {});
});

test('a table paused by a player who then leaves for good is closed', async () => {
  const { url } = await listen();
  const ana = await client(url);
  ana.emit('create-room', { nickname: 'Ana', maxPlayers: 2, start: true });
  const { roomCode, firstPlayer } = await until(ana, 'game-start');
  if (!firstPlayer) return;
  ana.emit('pause');
  await until(ana, 'paused');
  ana.emit('leave-room');
  await wait(60);
  assert.equal(rooms.has(roomCode), false);
});

test('everyone has to agree before a hand is dealt again', async () => {
  const { url } = await listen({ askAgainMs: 100 });
  const { seats: [ana, ben, cat], starts } = await table(url, [{}, {}, {}]);
  ana.emit('reset');
  const vote = await until(ben, 'paused');
  assert.deepEqual([vote.vote, vote.by, vote.agreed], [true, starts[0].you, [starts[0].you]]);
  ben.emit('reset', { agree: true });
  assert.equal((await until(cat, 'agreed')).agreed.length, 2);
  assert.deepEqual(heard(ana, 'game-start'), []);
  cat.emit('reset', { agree: true });
  const again = await until(ana, 'game-start');
  assert.equal(again.reset, true);
  assert.deepEqual(again.balances, starts[0].balances);
  const starter = [ana, ben, cat];
  const all = [again, await until(ben, 'game-start'), await until(cat, 'game-start')];
  if (again.firstPlayer) {
    const first = all.findIndex((s) => s.you === again.firstPlayer);
    assert.equal(all[first].mustPlay3S, all.some((s) => s.hand.some((c) => c.id === '3S')));
    assert.ok(starter[first]);
  }
});

test('one no ends the vote, and asking again takes a while', async () => {
  const { url } = await listen();
  const { seats: [ana, ben] } = await table(url);
  ana.emit('reset');
  await until(ben, 'paused');
  ben.emit('unpause');
  assert.equal((await until(ana, 'unpaused')).vote, true);
  ana.emit('reset');
  assert.match((await until(ana, 'notice')).text, /just asked/);
  assert.deepEqual(heard(ben, 'game-start'), []);
});

test('Quick Match has no pause and no reset', async () => {
  const { url } = await listen();
  const seats = [await client(url, { user: 'q1' }), await client(url, { user: 'q2' })];
  for (const s of seats) s.emit('find-match', { bet: 5, maxPlayers: 2 });
  const start = await until(seats[0], 'game-start');
  assert.equal(start.ranked, true);
  seats[0].emit('pause');
  seats[0].emit('reset');
  seats[1].emit('chat', { text: 'gl', ref: 'ref-number-7' });
  assert.equal((await until(seats[0], 'chat')).text, 'gl');
  await wait(60);
  assert.deepEqual(heard(seats[1], 'paused'), []);
});

test('a page from another version is told, a page from before versions is not', async () => {
  const { url } = await listen();
  const stale = await client(url, { version: 'before' });
  await until(stale, 'outdated');
  const old = await client(url, { version: null });
  const same = await client(url);
  await wait(60);
  assert.deepEqual([heard(old, 'outdated'), heard(same, 'outdated')], [[], []]);
});

test('nobody is sent another player\'s cards', async () => {
  const { url } = await listen({ turnMs: 5 });
  const { seats, starts } = await table(url, [{}, {}, {}, {}]);
  await until(seats[0], 'hand-over');
  seats.forEach((socket, i) => {
    const before = socket.got.filter(([name]) => name === 'game-state');
    assert.ok(before.length > 0);
    for (const [, state] of before) {
      const own = new Set(starts[i].hand.map((c) => c.id));
      assert.ok(state.hand.every((c) => own.has(c.id)));
      assert.ok(Object.values(state.opponents).every(Number.isInteger));
      assert.equal('hands' in state, false);
    }
  });
});

test('no handler threw', () => assert.deepEqual(errors, []));
