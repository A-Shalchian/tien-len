import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { createGameServer } from './game-server.js';
import { createHokmServer } from './hokm/server.js';
import { createKhabisServer } from './khabis/server.js';
import { createPasurServer } from './pasur/server.js';
import { createSlaps } from './slaps.js';

const closers = [];
after(() => closers.forEach((close) => close()));

const deps = {
  version: null, getUser: async () => null, loadPlayer: async () => null, getBalance: async () => 0, recordOnlineHand: async () => {},
  limits: { connections: 1e6 },
};

async function listen(start) {
  const http = createServer();
  const io = new Server(http);
  start(io);
  await new Promise((resolve) => http.listen(0, resolve));
  closers.push(() => { io.close(); http.close(); });
  return async (path, key, { hasBody = true } = {}) => {
    const socket = connect(`http://localhost:${http.address().port}${path}`, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { key: `${key}-${path}-key`.replaceAll('/', 'x'), version: 'test' } });
    closers.push(() => socket.disconnect());
    await once(socket, 'connect');
    if (hasBody) socket.emit('poses-on');
    return socket;
  };
}

const once = (socket, event) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`${event} never came`)), 3000);
  socket.once(event, (data) => {
    clearTimeout(timer);
    resolve(data);
  });
});

const room = {
  async create(socket, options) {
    socket.emit('create', { nickname: 'Ann', ...options });
    return (await once(socket, 'waiting')).code;
  },
  async join(socket, code) {
    socket.emit('join', { code, nickname: 'Ben' });
    await once(socket, 'waiting');
  },
  plain: ({ p, id }) => [p, id],
};

const GAMES = {
  Hokm: { path: '/hokm', start: createHokmServer, ...room, options: { teams: true } },
  Pasur: { path: '/pasur', start: createPasurServer, ...room, options: { players: 4 } },
  '7 Khabis': { path: '/khabis', start: createKhabisServer, ...room, options: { size: 4 } },
  'Tien Len': {
    path: '', start: createGameServer,
    async create(socket) {
      socket.emit('create-room', { nickname: 'Ann', maxPlayers: 4 });
      const made = await once(socket, 'room-created');
      this.first = made.you;
      return made.roomCode;
    },
    async join(socket, roomCode) {
    socket.emit('join-room', { roomCode, nickname: 'Ben' });
      await once(socket, 'player-joined');
    },
    plain({ from, emoteId }) { return [from === this.first ? 0 : null, emoteId]; },
  },
};

for (const [name, game] of Object.entries(GAMES)) {
  test(`players slap and point at each other in ${name}`, async () => {
    const sit = await listen((io) => game.start(io, deps));
    const ann = await sit(game.path, 'ann');
    const code = await game.create(ann, { ...game.options });
    const ben = await sit(game.path, 'ben');
    await game.join(ben, code);
    const cat = await sit(game.path, 'cat', { hasBody: false });
    await game.join(cat, code);
    const seen = Promise.all([once(ann, 'slap'), once(ben, 'slap')]);
    assert.equal(await ann.emitWithAck('slap', 1), 'ok');
    assert.deepEqual(await seen, [[0, 1], [0, 1]]);
    const { wait } = await ann.emitWithAck('slap', 1);
    assert.ok(wait > 4000 && wait <= 5000, String(wait));
    const pointed = Promise.all([once(ann, 'body-emote'), once(ben, 'body-emote'), once(cat, 'emote')]);
    assert.equal(await ann.emitWithAck('point', 1), 'ok');
    const [a, b, plain] = await pointed;
    assert.deepEqual([a, b], [[0, 'point', 1], [0, 'point', 1]]);
    assert.deepEqual(game.plain(plain), [0, '👉']);
    for (const to of [0, 3, -1, null, 'x']) assert.deepEqual([await ann.emitWithAck('slap', to), await ann.emitWithAck('point', to)], ['no', 'no']);
    ben.emit('slaps', false);
    cat.emit('poses-on');
    await ben.emitWithAck('point', 1);
    assert.equal(await cat.emitWithAck('slap', 1), 'off');
  });
}

test('someone who comes back on a new connection still has to wait', async () => {
  const table = { seats: [] };
  const sit = await listen((io) => {
    io.use((socket, next) => { socket.data.key = socket.handshake.auth.key; next(); });
    createSlaps({ now: () => 0 }).attach(io.of('/'), () => table);
  });
  const ann = await sit('', 'ann');
  const ben = await sit('', 'ben');
  table.seats.push({ socketId: ann.id }, { socketId: ben.id });
  assert.equal(await ann.emitWithAck('slap', 1), 'ok');
  assert.equal(await ann.emitWithAck('point', 1), 'ok');
  ann.disconnect();
  const again = await sit('', 'ann');
  table.seats[0].socketId = again.id;
  assert.deepEqual(await again.emitWithAck('slap', 1), { wait: 5000 });
  assert.deepEqual(await again.emitWithAck('point', 1), { wait: 10000 });
});
