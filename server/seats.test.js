import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { createGameServer } from './game-server.js';
import { createHokmServer } from './hokm/server.js';
import { createPasurServer } from './pasur/server.js';
import { createKhabisServer } from './khabis/server.js';
import { createScreens } from './screens.js';
import { ELSEWHERE } from './seats.js';

const cardGame = (path, solo, duel) => ({
  path,
  create: 'create',
  solo,
  duel,
  waiting: 'waiting',
  join: 'join',
  joinWith: (code) => ({ code }),
  begun: 'update',
  back: 'update',
  codeOf: (data) => data.code,
  handOf: (data) => data.view.hand,
  closed: 'closed',
  refused: 'problem',
  error: 'Room is full',
});

const GAMES = {
  hokm: cardGame('/hokm', { bot: true }, {}),
  pasur: cardGame('/pasur', { bot: true, players: 2 }, { players: 2 }),
  khabis: cardGame('/khabis', { bots: true, size: 2 }, { size: 2 }),
  'tien len': {
    path: '',
    create: 'create-room',
    solo: { maxPlayers: 2, start: true },
    duel: { maxPlayers: 2 },
    waiting: 'room-created',
    join: 'join-room',
    joinWith: (roomCode) => ({ roomCode }),
    begun: 'game-start',
    back: 'rejoined',
    codeOf: (data) => data.roomCode,
    handOf: (data) => (data.state ?? data).hand,
    closed: 'room-closed',
    refused: 'join-error',
    error: 'Game already in progress',
  },
};

const errors = [];
const sockets = [];
let http;
let io;
let url;

before(async () => {
  http = createServer();
  io = new Server(http);
  const deps = {
    screens: createScreens(io),
    getUser: async (headers) => (headers['x-test-user'] ? { id: headers['x-test-user'] } : null),
    loadPlayer: async (id) => ({ userId: id, name: id, termsAccepted: true }),
    onError: (err, where) => errors.push(`${where}: ${err.stack}`),
    limits: { events: 1e6, rooms: 1e6, addressRooms: 1e6, openRooms: 1e6, wrongCodes: 1e6, connections: 1e6 },
    botThinkMs: () => 600000,
    botDelay: () => 600000,
    turnMs: 600000,
  };
  createGameServer(io, { ...deps, getBalance: async () => 5000, recordOnlineHand: async () => {} });
  createHokmServer(io, deps);
  createPasurServer(io, deps);
  createKhabisServer(io, deps);
  await new Promise((resolve) => http.listen(0, resolve));
  url = `http://localhost:${http.address().port}`;
});

after(() => {
  for (const socket of sockets) socket.disconnect();
  io.close();
  http.close();
});

let count = 0;
const fresh = (name) => `${name}-${count += 1}-abcdefgh`;

async function open(game, { key = fresh('key'), tab = fresh('tab'), user } = {}) {
  const socket = connect(`${url}${game.path}`, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: user ? { 'x-test-user': user } : {},
    auth: { key, tab },
  });
  sockets.push(socket);
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return socket;
}

function next(socket, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event}`)), 4000);
    socket.once(event, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

function ask(socket, event, data, answer) {
  const answered = next(socket, answer);
  socket.emit(event, data);
  return answered;
}

async function playBot(game, who) {
  const player = await open(game, who);
  const start = await ask(player, game.create, game.solo, game.begun);
  return { player, start, code: game.codeOf(start) };
}

for (const [name, game] of Object.entries(GAMES)) {
  const sitDown = (socket, code, answer) => ask(socket, game.join, game.joinWith(code), answer);

  test(`${name}: a reload gets the seat back while the old connection still counts`, async () => {
    const key = fresh('key');
    const { player, start, code } = await playBot(game, { key });
    const told = next(player, game.closed);
    const reloaded = await open(game, { key });
    const back = await ask(reloaded, 'rejoin', { playing: false, code }, game.back);
    assert.equal(game.codeOf(back), code);
    assert.deepEqual(game.handOf(back), game.handOf(start));
    assert.equal((await told).reason, ELSEWHERE);
    player.disconnect();
    const again = await open(game, { key });
    assert.equal(game.codeOf(await sitDown(again, code, game.back)), code);
  });

  test(`${name}: an account gets its seat back from another browser`, async () => {
    const user = fresh('user');
    const { code } = await playBot(game, { user });
    const phone = await open(game, { user });
    assert.equal(game.codeOf(await sitDown(phone, code, game.back)), code);
  });

  test(`${name}: nobody else gets the seat, whatever they send`, async () => {
    const key = fresh('key');
    const user = fresh('user');
    const { player, code } = await playBot(game, { key, user });
    let lost = false;
    player.on(game.closed, () => { lost = true; });
    for (const who of [{}, { user: fresh('user') }, { key }, { key, user: fresh('user') }]) {
      const other = await open(game, who);
      await ask(other, 'rejoin', { playing: true, code, userId: user, key, nickname: user }, 'rejoin-none');
      const answered = next(other, game.refused);
      other.emit(game.join, { ...game.joinWith(code), userId: user, key, nickname: user });
      assert.equal((await answered).error, game.error);
    }
    assert.equal(lost, false);
  });

  test(`${name}: a new tab without the table link leaves the game alone`, async () => {
    const key = fresh('key');
    await playBot(game, { key });
    await ask(await open(game, { key }), 'rejoin', { playing: false, code: null }, 'rejoin-none');
  });

  test(`${name}: one browser can still play both seats in two tabs`, async () => {
    const key = fresh('key');
    const host = await open(game, { key });
    const code = game.codeOf(await ask(host, game.create, game.duel, game.waiting));
    const second = await open(game, { key });
    await ask(second, 'rejoin', { playing: false, code }, 'rejoin-none');
    const started = next(host, game.begun);
    const forSecond = await sitDown(second, code, game.begun);
    assert.notDeepEqual(game.handOf(await started), game.handOf(forSecond));
  });

  test(`${name}: rejoining a table that still waits gives the same seat, not the free one`, async () => {
    const key = fresh('key');
    const host = await open(game, { key });
    const code = game.codeOf(await ask(host, game.create, game.duel, game.waiting));
    const stranger = await open(game);
    await ask(stranger, 'rejoin', { playing: false, code, mine: true }, 'rejoin-none');
    const told = next(host, game.closed);
    const again = await open(game, { key });
    const waiting = await ask(again, 'rejoin', { playing: false, code, mine: true }, game.path ? game.waiting : 'player-joined');
    assert.equal(waiting.seats.length, 1);
    await told;
    const friend = await open(game);
    const back = next(again, game.begun);
    await sitDown(friend, code, game.begun);
    const third = await open(game, { key });
    const seat = await ask(third, 'rejoin', { playing: false, code, mine: true }, game.back);
    assert.deepEqual(game.handOf(seat), game.handOf(await back));
  });

  test(`${name}: a player who pressed Leave gets the seat back with the code, not by itself`, async () => {
    const key = fresh('key');
    const host = await open(game);
    const code = game.codeOf(await ask(host, game.create, game.duel, game.waiting));
    const guest = await open(game, { key });
    const start = await sitDown(guest, code, game.begun);
    guest.emit(game.path ? 'leave' : 'leave-room');
    await ask(guest, 'rejoin', { playing: false, code }, 'rejoin-none');
    const back = await sitDown(guest, code, game.back);
    assert.deepEqual(game.handOf(back), game.handOf(start));
    guest.disconnect();
    const reloaded = await open(game, { key });
    assert.equal(game.codeOf(await ask(reloaded, 'rejoin', { playing: true, code }, game.back)), code);
  });

  test(`${name}: the table can let a player in from another browser`, async () => {
    const host = await open(game);
    const code = game.codeOf(await ask(host, game.create, game.duel, game.waiting));
    const guest = await open(game, { key: fresh('key') });
    const start = await sitDown(guest, code, game.begun);
    guest.disconnect();
    const phone = await open(game, { key: fresh('key') });
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    const { seats } = await sitDown(phone, code, 'seats-away');
    assert.equal(seats.length, 1);
    assert.deepEqual(Object.keys(seats[0]).sort(), ['id', 'name']);
    const heard = next(host, 'seat-ask');
    await ask(phone, 'ask-seat', { seat: seats[0].id }, 'seat-asked');
    const back = next(phone, game.back);
    host.emit('answer-seat', { id: (await heard).id, yes: true });
    assert.deepEqual(game.handOf(await back), game.handOf(start));
    phone.disconnect();
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    const again = await open(game, { key: phone.auth.key });
    assert.equal(game.codeOf(await ask(again, 'rejoin', { playing: true, code }, game.back)), code);
  });
}

test('no handler threw', () => assert.deepEqual(errors, []));
