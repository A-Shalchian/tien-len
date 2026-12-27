import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  rooms, createRoom, startManually, joinRoom, rejoinSeat, leaveSeat, closeIfAbandoned, dropAwayPlayers,
  joinMatchmaking, leaveMatchmaking, requestNewHand, busyReason, STILL_FINISHING, roomsHostedBy, MAX_ROOMS, REJOIN_GRACE_MS,
} from './rooms.js';
import { playCards, pass, mustPlay3S, dealHand } from './game/engine.js';
import { findBotPlay } from './game/bot.js';

function playOut(game) {
  for (let step = 0; step < 600 && !game.handOver; step++) {
    const id = game.turn;
    const table = game.table ? game.table.combo : null;
    const choice = findBotPlay(game.hands[id], table, { mustPlay3S: mustPlay3S(game, id) });
    let result = choice ? playCards(game, id, choice.cards.map((c) => c.id)) : null;
    if (!result || result.error) result = table ? pass(game, id) : playCards(game, id, [game.hands[id][0].id]);
    assert.equal(result.error, undefined, result.error);
  }
  assert.ok(game.handOver, 'hand never finished');
}

test('a dropped player keeps their seat until the hand ends, then the room closes', () => {
  const code = createRoom({ socketId: 'sock-1', key: 'key-1', nickname: 'Linh' }, 10, 4, true, false);
  const { room } = startManually('sock-1');
  while (room.game.handOver) dealHand(room.game);
  const seat = room.players.find((p) => !p.isBot);

  const out = leaveSeat('sock-1', { left: false });
  assert.equal(out.away, true);
  seat.awaySince = Date.now() - REJOIN_GRACE_MS - 1000;

  assert.equal(closeIfAbandoned(room), false);
  assert.ok(room.game.players.includes(seat.id));
  assert.ok(Array.isArray(room.game.hands[seat.id]));

  playOut(room.game);
  assert.equal(closeIfAbandoned(room), true);
  assert.equal(rooms.has(code), false);
});

test('leaving a Quick Match keeps you busy until that hand is over', () => {
  joinMatchmaking({ socketId: 'q-1', userId: 'user-a', nickname: 'A' }, 10, 2, 1000);
  const { room } = joinMatchmaking({ socketId: 'q-2', userId: 'user-b', nickname: 'B' }, 10, 2, 1000);
  while (room.game.handOver) dealHand(room.game);

  leaveSeat('q-1', { left: true });
  assert.equal(busyReason('user-a'), STILL_FINISHING);

  playOut(room.game);
  dropAwayPlayers(room);
  assert.equal(busyReason('user-a'), null);
});

test('a friendly table keeps the seat of a player who left between hands', () => {
  const code = createRoom({ socketId: 'stay-1', key: 'stay-1', nickname: 'A' }, 10, 2);
  const { room } = joinRoom(code, { socketId: 'stay-2', key: 'stay-2', nickname: 'B' });
  while (room.game.handOver) dealHand(room.game);
  playOut(room.game);
  const seat = room.players[1];
  const chips = room.game.balances[seat.id];

  leaveSeat('stay-2', { left: true });
  seat.awaySince = Date.now() - REJOIN_GRACE_MS - 1000;
  assert.equal(closeIfAbandoned(room), false);
  assert.ok(requestNewHand('stay-1').deal);
  assert.ok(room.game.players.includes(seat.id));

  assert.equal(rejoinSeat('stay-3', { key: 'stay-2' }), null);
  assert.equal(rejoinSeat('stay-3', { key: 'someone' }, code, true), null);
  assert.equal(rejoinSeat('stay-3', { key: 'stay-2' }, code, true).seat, seat);
  assert.equal(seat.left, false);
  if (!room.game.handOver) assert.equal(room.game.balances[seat.id], chips);

  leaveSeat('stay-3', { left: true });
  leaveSeat('stay-1', { left: true });
  if (!room.game.handOver) playOut(room.game);
  assert.equal(closeIfAbandoned(room), true);
});

test('a friendly table never removes anyone for low chips and buys back in at 0', () => {
  const code = createRoom({ socketId: 'buy-1', key: 'buy-1', nickname: 'A' }, 100, 4, true, false);
  const { room } = startManually('buy-1');
  while (room.game.handOver) dealHand(room.game);
  playOut(room.game);
  const [me, low, broke, rich] = room.players.map((p) => p.id);
  Object.assign(room.game.balances, { [me]: 0, [low]: 5, [broke]: 0, [rich]: 3995 });

  const next = requestNewHand('buy-1');
  assert.deepEqual(next.kicked, []);
  assert.deepEqual(next.boughtIn, [me, broke]);
  assert.equal(room.players.length, 4);
  assert.deepEqual([me, low, broke, rich].map((id) => next.deal.balances[id]), [1000, 5, 1000, 3995]);
  rooms.delete(code);
});

test('a quick match still removes a player who cannot cover the stake', () => {
  joinMatchmaking({ socketId: 'low-1', userId: 'low-a', nickname: 'A', ip: '3.1.1.1' }, 50, 2, 1000);
  const { room } = joinMatchmaking({ socketId: 'low-2', userId: 'low-b', nickname: 'B', ip: '3.2.2.2' }, 50, 2, 1000);
  while (room.game.handOver) dealHand(room.game);
  playOut(room.game);
  Object.assign(room.game.balances, { [room.players[0].id]: 0, [room.players[1].id]: 2000 });
  requestNewHand('low-1');
  const result = requestNewHand('low-2');
  assert.equal(result.type, 'game-over');
  assert.deepEqual(result.kicked.map((k) => k.nickname), ['A']);
  rooms.delete(room.code);
});

test('quick match never seats two players from the same network', () => {
  const first = joinMatchmaking({ socketId: 'ip-1', userId: 'ip-user-a', nickname: 'A', ip: '1.1.1.1' }, 25, 2, 1000);
  const second = joinMatchmaking({ socketId: 'ip-2', userId: 'ip-user-b', nickname: 'B', ip: '1.1.1.1' }, 25, 2, 1000);
  assert.equal(first.queued, true);
  assert.equal(second.queued, true);
  assert.equal(second.position, 1);

  const { room } = joinMatchmaking({ socketId: 'ip-3', userId: 'ip-user-c', nickname: 'C', ip: '2.2.2.2' }, 25, 2, 1000);
  assert.deepEqual(room.players.map((p) => p.socketId), ['ip-1', 'ip-3']);
  assert.equal(leaveMatchmaking('ip-2'), true);
  rooms.delete(room.code);
});

test('rooms are tracked by the account or browser that created them', () => {
  const signedIn = createRoom({ socketId: 'h-1', userId: 'user-host', nickname: 'Host' });
  const guest = createRoom({ socketId: 'h-2', key: 'guest-key-1', nickname: 'Guest' });

  assert.deepEqual(roomsHostedBy({ socketId: 'other-tab', userId: 'user-host' }).map((r) => r.code), [signedIn]);
  assert.deepEqual(roomsHostedBy({ socketId: 'other-tab', key: 'guest-key-1' }).map((r) => r.code), [guest]);
  assert.equal(roomsHostedBy({ socketId: 'someone-else' }).length, 0);

  rooms.delete(signedIn);
  rooms.delete(guest);
});

test('no new rooms open once the cap is reached', () => {
  const made = [];
  while (rooms.size < MAX_ROOMS) made.push(createRoom({ socketId: `cap-${made.length}`, nickname: 'P' }));
  assert.equal(createRoom({ socketId: 'cap-over', nickname: 'P' }), null);
  for (const code of made) rooms.delete(code);
});
