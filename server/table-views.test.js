import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { createGameServer } from './game-server.js';
import { findBotPlay } from './game/bot.js';
import { identifyCombo } from './game/validator.js';
import { alertsMe, mergeChat, placesOf, readMessage } from '../client/src/tienlen/views.js';

const closers = [];
after(() => closers.forEach((close) => close()));

async function table(players) {
  const http = createServer();
  const io = new Server(http);
  createGameServer(io, {
    animationMs: 0, version: 'now', botDelay: () => 1, nextHandMs: 30,
    getUser: async () => null, loadPlayer: async () => null, getBalance: async () => 0, recordOnlineHand: async () => {},
    limits: { events: 1e6, rooms: 1e6, addressRooms: 1e6, openRooms: 1e6, connections: 1e6 },
  });
  await new Promise((resolve) => http.listen(0, resolve));
  const socket = connect(`http://localhost:${http.address().port}`, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { key: `views-key-${players}`, version: 'now' } });
  closers.push(() => { socket.close(); io.close(); http.close(); });
  await new Promise((resolve) => socket.once('connect', resolve));
  return socket;
}

function applyEvents(shown, events) {
  for (const e of events) {
    if (e.t === 'deal') {
      for (const p of shown.players) shown.counts[p] = e.hand.length;
      shown.table = [];
    }
    if (e.t === 'play') {
      shown.counts[e.p] -= e.cards.length;
      shown.table = e.cards.map((c) => c.id);
    }
    if (e.t === 'clear') shown.table = [];
  }
}

for (const players of [2, 3, 4]) {
  test(`what a player sees adds up over whole hands with ${players} players`, async () => {
    const socket = await table(players);
    const seen = { hands: 0, plays: 0, places: 0 };
    let view = null;
    const shown = { counts: {}, table: [], players: [] };
    await new Promise((resolve, reject) => {
      socket.onAny((event, data) => {
        try {
          const step = readMessage(view, event, data);
          if (!step) return;
          const before = view;
          view = step.view;
          shown.players = view.players;
          applyEvents(shown, step.events);
          assert.deepEqual(shown.counts, view.counts, `${event} counts`);
          if (view.phase === 'play') assert.deepEqual(shown.table, view.table?.cards.map((c) => c.id) ?? [], `${event} table`);
          assert.equal(view.hand.length, view.counts[view.you]);
          assert.equal(Object.keys(view.seats).length, players);
          seen.plays += step.events.filter((e) => e.t === 'play').length;
          seen.places += step.events.filter((e) => e.place).length;
          if (event === 'hand-over') {
            seen.hands += 1;
            assert.equal(view.result, data);
            assert.equal(step.events.filter((e) => e.t === 'reveal').length, 1);
            if (seen.hands === 6) resolve();
            else setTimeout(() => socket.emit('new-hand'), 5);
            return;
          }
          if (view.turn !== view.you || view.phase !== 'play') return;
          assert.equal(alertsMe(null, view, step.events), true);
          assert.equal(alertsMe(before && { ...before, turn: view.you, phase: 'play' }, view, []), !before);
          const choice = findBotPlay(view.hand, view.table && identifyCombo(view.table.cards), { mustPlay3S: view.mustPlay3S, opponents: [5] });
          if (choice) socket.emit('play-cards', { cardIds: choice.cards.map((c) => c.id) });
          else if (view.table) socket.emit('pass');
          else socket.emit('play-cards', { cardIds: [view.hand[0].id] });
        } catch (err) {
          reject(err);
        }
      });
      socket.emit('create-room', { nickname: 'Me', maxPlayers: players, stake: 1, start: true });
    });
    assert.ok(seen.plays > 20);
    assert.ok(seen.places >= players - 1);
  });
}

test('seats go around the table from the bottom', () => {
  assert.deepEqual(placesOf({ players: ['a', 'b', 'c', 'd'], you: 'c' }), { a: 'them', b: 'left', c: 'me', d: 'right' });
  assert.deepEqual(placesOf({ players: ['a', 'b', 'c'], you: 'b' }), { a: 'left', b: 'me', c: 'right' });
  assert.deepEqual(placesOf({ players: ['a', 'b'], you: 'b' }), { a: 'them', b: 'me' });
  assert.deepEqual(placesOf({ players: ['b'], you: 'b' }), { b: 'me' });
});

test('an empty chat log after an update keeps the messages on the page', () => {
  const kept = [{ id: 1, text: 'hi' }, { id: 5, text: 'yo' }];
  assert.deepEqual(mergeChat(kept, []), kept);
  assert.deepEqual(mergeChat(kept, [{ id: 3, text: 'x' }, { id: 5, text: 'yo' }]).map((m) => m.id), [1, 3, 5]);
});
