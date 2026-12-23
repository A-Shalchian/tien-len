import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { createHokmServer } from './server.js';

const errors = [];
const sockets = [];
const servers = [];
let url;

async function listen(deps = {}) {
  const http = createServer();
  const io = new Server(http);
  const hokm = createHokmServer(io, {
    onError: (err, where) => errors.push(`${where}: ${err.stack}`),
    limits: { events: 1e6, rooms: 1e6, connections: 1e6 },
    animationMs: () => 0,
    botThinkMs: () => 1,
    turnMs: 60000,
    timeoutSlackMs: 0,
    nextHandMs: 5,
    ...deps,
  });
  await new Promise((resolve) => http.listen(0, resolve));
  servers.push(() => { io.close(); http.close(); });
  return { hokm, url: `http://localhost:${http.address().port}` };
}

function client(target = url, id = `player-${sockets.length}-key`) {
  const socket = connect(`${target}/hokm`, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { key: id, tab: id } });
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

async function table(target = url) {
  const a = await client(target);
  const b = await client(target);
  a.emit('create', { nickname: 'Ana', target: 3 });
  const { code } = await until(a, 'waiting');
  const started = [until(a, 'update'), until(b, 'update')];
  b.emit('join', { code: code.toLowerCase(), nickname: 'Ben' });
  const [forA, forB] = await Promise.all(started);
  return { a, b, code, forA, forB };
}

before(async () => {
  ({ url } = await listen());
});

after(() => {
  for (const socket of sockets) socket.disconnect();
  for (const close of servers) close();
});

test('two players share a table and neither is sent the other hand', async () => {
  const { forA, forB, code } = await table();
  assert.equal(forA.code, code);
  assert.deepEqual(forA.seats.map((s) => s.name), ['Ana', 'Ben']);
  assert.equal(forA.view.you, 0);
  assert.equal(forB.view.you, 1);
  assert.equal(forA.view.hakem, forB.view.hakem);
  const deal = forA.events.find((e) => e.t === 'deal');
  assert.equal(deal.hands[1], null);
  const { events, ...rest } = forA;
  const hidden = JSON.stringify({ rest, deal });
  for (const card of forB.view.hand) assert.ok(!hidden.includes(`"${card.id}"`));
  const third = await client();
  third.emit('join', { code });
  assert.equal((await until(third, 'problem')).error, 'Room is full');
});

test('the timer plays a random move for a player who does nothing', async () => {
  const { url: fast } = await listen({ turnMs: 15 });
  const { a } = await table(fast);
  const auto = await until(a, 'update', (u) => u.events[0]?.auto);
  assert.equal(auto.events[0].t, 'trump');
  const over = await until(a, 'update', (u) => u.view.phase === 'handOver' || u.view.phase === 'matchOver');
  assert.ok(Math.max(...over.view.scores) >= 1);
});

test('the bot plays its side and moves out of turn are refused', async () => {
  const socket = await client();
  const first = until(socket, 'update');
  const myTurn = until(socket, 'update', (u) => u.view.turn === 0);
  socket.emit('create', { nickname: 'Solo', bot: true });
  let state = await first;
  assert.equal(state.seats[1].isBot, true);
  const refused = until(socket, 'rejected');
  socket.emit('act', { type: 'play', id: 'AS' });
  assert.ok((await refused).error);
  state = await myTurn;
  if (state.view.phase === 'trump') {
    const named = until(socket, 'update', (u) => u.view.phase === 'keep');
    socket.emit('act', { type: 'trump', suit: 'H' });
    state = await named;
    assert.equal(state.view.turn, 0);
    assert.equal(state.view.hand.length, 6);
  }
  assert.equal(state.view.phase, 'keep');
  const next = until(socket, 'update');
  socket.emit('act', { type: 'keep', ids: state.view.hand.slice(0, 3).map((c) => c.id) });
  assert.equal((await next).view.hand.length, 3);
});

test('a dropped player gets the same seat and hand back', async () => {
  const { a, code, forA } = await table();
  const key = a.auth.key;
  a.disconnect();
  const back = await client(url, key);
  const resumed = until(back, 'update');
  back.emit('rejoin');
  const state = await resumed;
  assert.equal(state.code, code);
  assert.equal(state.view.you, 0);
  assert.deepEqual(state.view.hand, forA.view.hand);
  assert.deepEqual(state.events, []);
});

test('the host can leave the page to send the link and the game starts when they come back', async () => {
  const host = await client();
  host.emit('create', { nickname: 'Host' });
  const { code } = await until(host, 'waiting');
  const key = host.auth.key;
  host.disconnect();
  const guest = await client();
  const waiting = until(guest, 'waiting');
  guest.emit('join', { code, nickname: 'Guest' });
  assert.equal((await waiting).seats[0].away, true);
  const started = until(guest, 'update');
  const back = await client(url, key);
  back.emit('join', { code });
  assert.equal((await started).view.you, 1);
});

test('when a player leaves, a bot plays their cards', async () => {
  const { a, b, forB } = await table();
  const seats = until(b, 'seats', (s) => s.seats[0].away);
  const moving = until(b, 'update', (u) => u.events[0]?.p === 0);
  a.emit('leave');
  await seats;
  if (forB.view.turn === 1) {
    b.emit('act', { type: 'trump', suit: 'S' });
    b.emit('act', { type: 'keep', ids: forB.view.hand.slice(0, 3).map((c) => c.id) });
  }
  const moved = await moving;
  assert.equal(moved.events[0].t, forB.view.turn === 1 ? 'keep' : 'trump');
  assert.equal(moved.events[0].auto, undefined);
});

test('junk payloads never throw', async () => {
  const { a } = await table();
  const junk = [undefined, null, 1, 'x', [], [null], {}, { type: '__proto__' }, { type: 'constructor' }, { type: 'keep', ids: 5 },
    { type: 'keep', ids: [null, {}, 3] }, { type: 'trump', suit: {} }, { type: 'draw', take: 'yes' }, { type: 'play', id: {} }, { code: {} }, { target: 'x' }];
  for (const event of ['act', 'ready', 'rejoin', 'join']) for (const data of junk) a.emit(event, data);
  const probe = await client();
  probe.emit('create', { nickname: { a: 1 }, target: 99 });
  assert.equal((await until(probe, 'waiting')).target, 7);
  assert.deepEqual(errors, []);
});

test('a deploy closes idle tables and lets a running hand finish', async () => {
  const { hokm, url: target } = await listen({ turnMs: 5 });
  const waiter = await client(target);
  waiter.emit('create', { nickname: 'W' });
  await until(waiter, 'waiting');
  const { a } = await table(target);
  const closed = until(waiter, 'closed');
  const notice = until(a, 'notice');
  const done = until(a, 'closed', () => true, 15000);
  const drained = hokm.drain(15000);
  assert.match((await closed).reason, /updating/);
  assert.match((await notice).text, /will finish/);
  await done;
  assert.deepEqual(await drained, { unfinished: 0 });
});
