import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSeatAsks, NOBODY_HERE, NO_ANSWER, ONE_AT_A_TIME, OWN_TABLE, SAID_NO, SEAT_TAKEN } from './seat-asks.js';

function setUp({ waitMs = 60000 } = {}) {
  const sent = [];
  const seated = [];
  const seats = [
    { id: 0, name: 'Ana', key: 'ana', socketId: 'ana' },
    { id: 1, name: 'Bo', key: 'bo', socketId: null },
    { id: 2, name: 'Cy', key: 'cy', userId: 'u-cy', socketId: 'cy' },
  ];
  const room = { code: 'ABCD', seats };
  const rooms = new Map([['ABCD', room]]);
  const asks = createSeatAsks({
    emit: (to, event, data) => sent.push([to, event, data]),
    later: (where, fn, ms) => setTimeout(fn, ms),
    find: (code) => rooms.get(code),
    seatsOf: (r) => r.seats,
    whoIs: (socket) => socket.data,
    letIn: (r, id, socket) => seated.push([id, socket.id]),
    waitMs,
  });
  const visitor = (id, data = {}) => ({ id, data: { key: id, ip: id, ...data } });
  const ask = (socket, seat = 1) => {
    asks.offer(socket, room, 'full');
    asks.ask(socket, { seat });
  };
  const last = (to) => sent.filter((m) => m[0] === to).at(-1)?.slice(1);
  const askId = () => sent.filter((m) => m[1] === 'seat-ask').at(-1)[2].id;
  return { sent, seated, seats, room, rooms, asks, visitor, ask, last, askId };
}

test('a yes from someone at the table seats the visitor', () => {
  const { asks, seated, visitor, ask, last, askId } = setUp();
  const v = visitor('v');
  ask(v);
  assert.deepEqual(last('v'), ['seat-asked', { name: 'Bo' }]);
  assert.deepEqual(last('ana'), ['seat-ask', { id: askId(), name: 'Bo' }]);
  asks.answer(v, { id: askId(), yes: true });
  asks.answer(visitor('stranger'), { id: askId(), yes: true });
  assert.deepEqual(seated, []);
  asks.answer({ id: 'cy' }, { id: askId(), yes: true });
  assert.deepEqual(seated, [[1, 'v']]);
  assert.equal(last('ana')[0], 'seat-ask-over');
  asks.answer({ id: 'ana' }, { id: askId(), yes: true });
  assert.equal(seated.length, 1);
});

test('nobody can ask without the code, for a taken seat, or for a second seat', () => {
  const { asks, seats, visitor, ask, last, room } = setUp();
  const blind = visitor('blind');
  asks.ask(blind, { seat: 1 });
  assert.deepEqual(last('blind'), ['seat-answer', { error: SEAT_TAKEN }]);
  ask(visitor('v'), 0);
  assert.deepEqual(last('v'), ['seat-answer', { error: SEAT_TAKEN }]);
  for (const who of [{ key: 'ana' }, { key: 'cy' }, { userId: 'u-cy' }]) {
    ask(visitor('two', who));
    assert.deepEqual(last('two'), ['seat-answer', { error: OWN_TABLE }]);
  }
  seats[1].socketId = 'bo';
  assert.equal(asks.offer(visitor('w'), room, 'full'), 'full');
});

test('only one person asks at a time, and stopping frees the turn', () => {
  const { asks, visitor, ask, last } = setUp();
  const first = visitor('one');
  ask(first);
  ask(visitor('two'));
  assert.deepEqual(last('two'), ['seat-answer', { error: ONE_AT_A_TIME }]);
  asks.cancel(first);
  assert.equal(last('ana')[0], 'seat-ask-over');
  ask(visitor('two'));
  assert.equal(last('two')[0], 'seat-asked');
  asks.close({ code: 'none' });
});

test('two refusals stop that address from asking again', () => {
  const { asks, seated, room, visitor, ask, last, askId } = setUp();
  for (const id of ['a', 'b']) {
    ask(visitor(id, { ip: 'same' }));
    asks.answer({ id: 'ana' }, { id: askId(), yes: false });
    assert.deepEqual(last(id), ['seat-answer', { error: SAID_NO }]);
  }
  assert.equal(asks.offer(visitor('c', { ip: 'same' }), room, 'full'), SAID_NO);
  assert.equal(asks.offer(visitor('d'), room, 'full'), null);
  assert.deepEqual(seated, []);
});

test('the ask ends when the player returns, everyone leaves, the table closes or nobody answers', async () => {
  const { asks, seats, rooms, room, seated, visitor, ask, last, askId } = setUp({ waitMs: 30 });
  ask(visitor('v'));
  seats[1].socketId = 'bo';
  asks.check(room);
  assert.deepEqual(last('v'), ['seat-answer', { error: SEAT_TAKEN }]);
  seats[1].socketId = null;
  ask(visitor('v'));
  seats[0].socketId = null;
  seats[2].socketId = null;
  asks.check(room);
  assert.deepEqual(last('v'), ['seat-answer', { error: NOBODY_HERE }]);
  assert.equal(asks.offer(visitor('v'), room, 'full'), NOBODY_HERE);
  seats[0].socketId = 'ana';
  ask(visitor('v'));
  await new Promise((resolve) => { setTimeout(resolve, 60); });
  assert.deepEqual(last('v'), ['seat-answer', { error: NO_ANSWER }]);
  ask(visitor('v'));
  rooms.clear();
  asks.answer({ id: 'ana' }, { id: askId(), yes: true });
  assert.deepEqual(seated, []);
});
