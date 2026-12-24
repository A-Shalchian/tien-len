import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'http';
import express from 'express';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { createGameServer } from './game-server.js';
import { createHokmServer } from './hokm/server.js';
import { cleanName, shortText } from './names.js';
import { sanitizeNickname } from './rooms.js';
import { createQuota, limitOpenConnections, refuseBrokenAddress, SLOW_DOWN } from './security.js';
import { cleanChat } from '../client/src/hokm/chat.js';
import { createTraffic } from './traffic.js';

const closers = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

after(() => closers.forEach((close) => close()));

async function listen(app, prepare = () => {}) {
  const http = createServer(app);
  const io = new Server(http);
  prepare(io);
  await new Promise((resolve) => http.listen(0, resolve));
  closers.unshift(() => { io.close(); http.close(); });
  return `http://localhost:${http.address().port}`;
}

const bothGames = () => listen(undefined, (io) => {
  createGameServer(io, { getUser: async () => null, loadPlayer: async () => null, getBalance: async () => 0, recordOnlineHand: async () => {} });
  createHokmServer(io);
});

let people = 0;
async function join(url, ip) {
  people += 1;
  const id = `abuse-person-${people}`;
  const socket = connect(url, { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: { 'cf-connecting-ip': ip }, auth: { key: id, tab: id } });
  closers.unshift(() => socket.disconnect());
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return socket;
}

const next = (socket, event) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`no ${event}`)), 5000);
  timer.unref();
  socket.once(event, (data) => { clearTimeout(timer); resolve(data); });
});

const GAMES = [
  { name: 'Tiến Lên', path: '', open: 'create-room', opened: 'room-created', codeOf: (d) => d.roomCode, enter: 'join-room', code: 'roomCode', entered: 'player-joined', refused: 'join-error' },
  { name: 'Hokm', path: '/hokm', open: 'create', opened: 'waiting', codeOf: (d) => d.code, enter: 'join', code: 'code', entered: 'waiting', refused: 'problem' },
];

for (const game of GAMES) {
  test(`${game.name}: four people on one Wi-Fi can mistype the code and still join one table`, async () => {
    const url = await bothGames();
    const [host, ...friends] = await Promise.all([1, 2, 3, 4].map(() => join(url + game.path, '10.1.0.1')));
    const opened = next(host, game.opened);
    host.emit(game.open, { nickname: 'Host', maxPlayers: 4, teams: true });
    const code = game.codeOf(await opened);
    for (const friend of friends) {
      for (let i = 0; i < 2; i++) {
        const answer = next(friend, game.refused);
        friend.emit(game.enter, { [game.code]: 'ZZZZ' });
        assert.equal((await answer).error, 'Room not found');
      }
    }
    for (const friend of friends) {
      const seated = Promise.race([next(friend, game.entered), next(friend, 'game-start')]);
      friend.emit(game.enter, { [game.code]: code, nickname: 'Friend' });
      await seated;
    }
  });

  test(`${game.name}: after ten wrong codes a network gets no more answers, even with new connections`, async () => {
    const url = await bothGames();
    const host = await join(url + game.path, '10.2.0.1');
    const opened = next(host, game.opened);
    host.emit(game.open, { maxPlayers: 4, teams: true });
    const code = game.codeOf(await opened);
    const guess = async (ip, value) => {
      const socket = await join(url + game.path, ip);
      const answer = Promise.race([next(socket, game.refused), next(socket, game.entered)]);
      socket.emit(game.enter, { [game.code]: value });
      return (await answer).error;
    };
    for (let i = 0; i < 10; i++) assert.equal(await guess('10.2.0.2', 'ZZZZ'), 'Room not found');
    assert.equal(await guess('10.2.0.2', 'ZZZZ'), SLOW_DOWN);
    assert.equal(await guess('10.2.0.2', code), SLOW_DOWN);
    assert.equal(await guess('10.2.0.3', code), undefined);
  });
}

test('a network that downloads too much is stopped for pages and sockets, others are not', async () => {
  let clock = 0;
  const traffic = createTraffic({ perHour: 50000, perDay: 120000, now: () => clock });
  const app = express();
  app.use(traffic.pages);
  app.get('/', (req, res) => res.send('x'.repeat(20000)));
  const url = await listen(app, (io) => {
    traffic.sockets(io);
    io.on('connection', (socket) => socket.on('more', () => socket.emit('data', 'x'.repeat(20000))));
  });
  const visit = async (ip) => (await fetch(url, { headers: { 'cf-connecting-ip': ip } })).status;

  assert.deepEqual([await visit('1.1.1.1'), await visit('1.1.1.1'), await visit('1.1.1.1'), await visit('1.1.1.1')], [200, 200, 200, 429]);
  assert.equal(await visit('1.1.1.2'), 200);
  for (let i = 0; i < 6; i++) assert.equal((await fetch(url)).status, 200, 'health checks from the host are never blocked');

  const player = await join(url, '1.1.1.3');
  const dropped = next(player, 'disconnect');
  for (let i = 0; i < 3; i++) player.emit('more');
  await dropped;
  assert.equal(traffic.isUsedUp('1.1.1.3'), true);
  assert.equal(await visit('1.1.1.3'), 429);

  clock = 3600001;
  assert.equal(await visit('1.1.1.1'), 200);
  assert.equal(await visit('1.1.1.1'), 200);
  assert.equal(await visit('1.1.1.1'), 200);
  clock = 2 * 3600001;
  assert.equal(await visit('1.1.1.1'), 429);
  clock = 25 * 3600001;
  assert.equal(await visit('1.1.1.1'), 200);
});

test('a connection that floods messages is closed, and the whole server has a ceiling', async () => {
  const url = await listen(undefined, (io) => limitOpenConnections(io, 100, { total: 2, messages: 50, windowMs: 60000 }));
  const flooder = await join(url, '10.3.0.1');
  const calm = await join(url, '10.3.0.2');
  await assert.rejects(Promise.race([join(url, '10.3.0.3'), sleep(500).then(() => { throw new Error('refused'); })]));
  const closed = next(flooder, 'disconnect');
  for (let i = 0; i < 60; i++) flooder.emit('nothing-listens-to-this');
  await closed;
  assert.equal(calm.connected, true);
});

test('an address the database cannot read is refused before it gets there', async () => {
  const app = express();
  app.use(refuseBrokenAddress);
  app.get('*', (req, res) => res.send('ok'));
  const url = await listen(app);
  for (const [path, status] of [['/api/users/x%00', 400], ['/api/users?q=%00', 400], ['/api/users/x%2500', 200], ['/hokm', 200]]) {
    assert.equal((await fetch(url + path)).status, status, path);
  }
});

test('chat cannot be stacked with marks or look empty, and real messages stay as written', () => {
  assert.equal(cleanChat(`a${'\u0301'.repeat(1000)}`), `a${'\u0301'.repeat(4)}`);
  for (const text of ['\u200b', '\u202e\u2066', '\u3164', '\u2800 \u2800', '\u0301\u0301', ' \n ', null]) assert.equal(cleanChat(text), '');
  for (const text of ['Nguyễn'.normalize('NFD'), 'می\u200cخواهم برم', 'مُحَمَّدٌ', '👨\u200d👩\u200d👧', '❤\ufe0f', '1\ufe0f\u20e3', '?!', 'one\ntwo', '<b>hi</b>']) assert.equal(cleanChat(text), text);
});

test('a quota counts per person and starts again after its time', async () => {
  const may = createQuota(2, 40);
  assert.deepEqual([may('a'), may('a'), may('a'), may('b')], [true, true, false, true]);
  await sleep(60);
  assert.equal(may('a'), true);
});

test('names cannot be empty looking, stacked with marks or hide text, and real names stay', () => {
  for (const name of ['\u200b\u200b', '\u3164', '\u2800\u2800', '\u200c\u200d', '\u202e']) {
    assert.equal(cleanName(name), 'Player');
    assert.equal(sanitizeNickname(name), 'Player');
  }
  assert.equal(shortText(`a${'\u0301'.repeat(50)}`, 40), `a${'\u0301'.repeat(4)}`);
  assert.equal(shortText('Ann\u{e0041}\u{e0042}', 40), 'Ann');
  assert.equal(shortText(`${'a'.repeat(19)}😀`, 20), 'a'.repeat(19));
  assert.equal(shortText(undefined, 20), '');
  for (const name of ['Nguyễn Văn Đức', 'Nguyễn'.normalize('NFD'), 'می\u200cخواهم', 'مُحَمَّد', '👨\u200d👩\u200d👧', '❤\ufe0f']) {
    assert.equal(shortText(name, 40), name);
  }
});
