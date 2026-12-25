import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { errors, listen, client, until, memoryStore, wait, closeAll } from './testing.js';
import { client as screenClient } from '../hokm/testing.js';
import { capturesOf, sideOf } from '../../client/src/pasur/rules.js';

after(() => {
  closeAll();
  assert.deepEqual(errors, []);
});

function playItself(socket, seen = []) {
  socket.on('update', ({ view, events }) => {
    seen.push({ view, events });
    if (view.phase === 'handOver') socket.emit('ready');
    if (view.phase !== 'play' || view.turn !== view.you) return;
    const [card] = view.hand;
    socket.emit('act', { type: 'play', id: card.id, take: capturesOf(card, view.table)[0]?.map((c) => c.id) });
  });
  socket.on('rejected', ({ error }) => seen.push({ error }));
  return seen;
}

async function seated(url, players, options = {}) {
  const people = [];
  for (let i = 0; i < players; i++) people.push(await client(url));
  people[0].emit('create', { nickname: 'Host', players, ...options });
  const { code } = await until(people[0], 'waiting');
  for (let i = 1; i < players; i++) {
    const waiting = until(people[0], players === 2 ? 'update' : 'waiting');
    people[i].emit('join', { code, nickname: `Guest ${i}` });
    await waiting;
  }
  return { code, people };
}

for (const players of [2, 3, 4]) {
  test(`${players} people play a match to the end and nobody sees hidden cards`, async () => {
    const { url } = await listen();
    const people = [];
    for (let i = 0; i < players; i++) people.push(await client(url));
    const logs = people.map((socket) => playItself(socket));
    const over = people.map((socket) => until(socket, 'update', ({ view }) => view.phase === 'matchOver', 30000));
    people[0].emit('create', { nickname: 'Host', players });
    const { code } = await until(people[0], 'waiting');
    for (const socket of people.slice(1)) {
      socket.emit('join', { code, nickname: 'Guest' });
      if (players > 2) await until(socket, 'waiting');
    }
    if (players > 2) people[0].emit('start');
    const results = await Promise.all(over);
    for (const { view } of results) {
      assert.equal(view.scores.length, players === 4 ? 2 : players);
      assert.ok(Math.max(...view.scores) >= 62);
      assert.equal(view.scores[view.result.winner], Math.max(...view.scores));
    }
    assert.deepEqual(logs.map((log) => log[0].view.you).sort(), [...people.keys()]);
    for (const log of logs) {
      assert.ok(log.every(({ error }) => !error));
      for (const { view, events } of log) {
        assert.equal(view.you, log[0].view.you);
        assert.equal(typeof view.stock, 'number');
        assert.ok(view.piles.every(Number.isInteger));
        assert.equal(view.hands, undefined);
        for (const e of events) if (e.t === 'deal') e.hands.forEach((hand, seat) => assert.equal(hand === null, seat !== view.you));
      }
    }
  });
}

test('bots fill the free seats and play to the end', async () => {
  const { url } = await listen();
  await Promise.all([2, 3, 4].map(async (players) => {
    const me = await client(url);
    playItself(me);
    const over = until(me, 'update', ({ view }) => view.phase === 'matchOver', 30000);
    me.emit('create', { nickname: 'Me', players, bot: true, target: 100 });
    const { seats, view } = await over;
    assert.deepEqual(seats.map((s) => s.isBot), Array.from({ length: players }, (_, p) => p > 0));
    assert.ok(Math.max(...view.scores) >= 100);
    me.emit('ready');
    const again = await until(me, 'update', ({ view: next }) => next.phase === 'play');
    assert.ok(again.view.scores.every((score) => score === 0));
  }));
});


test('the server refuses bad plays and asks which cards to take', async () => {
  const { url } = await listen();
  const { people } = await seated(url, 2);
  const views = [];
  people.forEach((socket, p) => socket.on('update', ({ view }) => { views[p] = view; }));
  await wait(30);
  let asked = 0;
  for (let i = 0; i < 400 && asked < 3; i++) {
    const states = await Promise.all(people.map((socket) => new Promise((resolve) => {
      socket.once('rejected', resolve);
      socket.emit('act', { type: 'play', id: 'nope' });
    })));
    const turn = states[0].view.turn;
    if (turn === null) {
      people.forEach((socket) => socket.emit('ready'));
      await wait(20);
      continue;
    }
    assert.equal(states[1 - turn].error, 'Not your turn');
    assert.equal(states[turn].error, 'That card is not in your hand');
    const { hand, table } = states[turn].view;
    const other = states[1 - turn].view.hand[0];
    const card = hand.find((c) => capturesOf(c, table).length > 1) ?? hand[0];
    const options = capturesOf(card, table);
    if (options.length > 1) {
      asked += 1;
      for (const take of [undefined, [], [other?.id], 'x', [table[0].id, 'zz']]) {
        const refused = until(people[turn], 'rejected');
        people[turn].emit('act', { type: 'play', id: card.id, take });
        assert.equal((await refused).error, 'Choose which cards to take');
      }
    }
    const next = until(people[0], 'update');
    people[turn].emit('act', { type: 'play', id: card.id, take: options.at(-1)?.map((c) => c.id) });
    const { events: [event] } = await next;
    assert.deepEqual(event.taken.map((c) => c.id).sort(), (options.at(-1) ?? []).map((c) => c.id).sort());
  }
  assert.equal(asked, 3);
});

test('the host picks the partner, who sits across', async () => {
  const { url } = await listen();
  const { people } = await seated(url, 4);
  people[1].emit('partner', { seat: 2 });
  people[0].emit('partner', { seat: 9 });
  people[0].emit('partner', { seat: 3 });
  const waiting = await until(people[0], 'waiting', ({ partner }) => partner === 3);
  assert.equal(waiting.seats[waiting.partner].name, 'Guest 3');
  people[0].emit('start');
  const { seats, view } = await until(people[3], 'update');
  assert.equal(view.you, 2);
  assert.deepEqual([seats[0].name, seats[2].name], ['Host', 'Guest 3']);
  assert.equal(sideOf(0, 4), sideOf(2, 4));
});

test('the partner stays the partner when someone leaves the waiting room', async () => {
  const { url } = await listen();
  const { people } = await seated(url, 4);
  people[0].emit('partner', { seat: 3 });
  await until(people[0], 'waiting', ({ partner }) => partner === 3);
  people[1].emit('leave');
  const { seats, partner } = await until(people[0], 'waiting', ({ seats: now }) => now.length === 3);
  assert.equal(seats[partner].name, 'Guest 3');
  people[3].emit('leave');
  assert.equal((await until(people[0], 'waiting', ({ seats: now }) => now.length === 2)).partner, 1);
});

test('only the host starts, and free seats get bots', async () => {
  const { url } = await listen();
  const people = [await client(url), await client(url)];
  people[0].emit('create', { nickname: 'Host', players: 4 });
  const { code } = await until(people[0], 'waiting');
  people[1].emit('join', { code, nickname: 'Friend' });
  await until(people[0], 'waiting', ({ seats }) => seats.length === 2);
  let started = false;
  people[1].on('update', () => { started = true; });
  people[1].emit('start');
  await wait(60);
  assert.equal(started, false);
  people[0].emit('start');
  const { seats, view } = await until(people[1], 'update');
  assert.equal(view.you, 2);
  assert.deepEqual(seats.map((s) => s.isBot), [false, true, false, true]);
});

test('open tables are listed, start when full, and leave the list', async () => {
  const { url } = await listen({ listEveryMs: 5 });
  const watcher = await client(url);
  const host = await client(url);
  const lists = [];
  watcher.on('room-list', (list) => lists.push(list));
  watcher.emit('watch-rooms');
  host.emit('create', { nickname: 'Host', players: 3, isPublic: true });
  const { code } = await until(host, 'waiting');
  await wait(50);
  assert.deepEqual(lists.at(-1), [{ code, host: 'Host', players: 1, size: 3, target: 62 }]);
  for (const name of ['A', 'B']) {
    const guest = await client(url);
    guest.emit('join', { code, nickname: name });
    await wait(20);
  }
  await wait(50);
  assert.deepEqual(lists.at(-1), []);
});

test('open tables limit pauses and chat like the other games', async () => {
  const { url } = await listen({ limits: { events: 1e6, rooms: 1e6, addressRooms: 1e6, wrongCodes: 1e6, connections: 1e6, openRooms: 1e6, chats: 2 }, resumeMs: 5 });
  const { people } = await seated(url, 2, { isPublic: true });
  for (let i = 0; i < 3; i++) people[0].emit('chat', { text: `hello ${i}`, ref: `message-${i}-ref` });
  await until(people[0], 'notice');
  people[0].emit('pause');
  assert.ok((await until(people[1], 'paused')).msLeft > 0);
  people[0].emit('resume');
  await until(people[0], 'resumed');
});

test('a player who reloads gets the same seat, cards and chat back', async () => {
  const { url } = await listen();
  const { people, code } = await seated(url, 2);
  people[1].emit('chat', { text: 'salam', ref: 'message-1-ref' });
  await until(people[0], 'chat');
  const state = until(people[1], 'rejected');
  people[1].emit('act', {});
  const { view } = await state;
  const { key, tab } = people[1].auth;
  people[1].disconnect();
  await until(people[0], 'seats', ({ seats }) => seats[1].away);
  const back = await client(url, key, { tab });
  back.emit('rejoin', {});
  const again = await until(back, 'update');
  assert.equal(again.code, code);
  assert.deepEqual(again.view.hand, view.hand);
  assert.equal(again.chat[0].text, 'salam');
});

test('a late player is played for, and gets less time after two missed turns', async () => {
  const { url } = await listen({ turnMs: 80, idleTurnMs: 30 });
  const me = await client(url);
  const budgets = [];
  me.on('update', ({ view, budget, events }) => {
    if (view.turn === 0) budgets.push(budget);
    for (const e of events) if (e.t === 'play' && e.p === 0) assert.equal(e.auto, true);
  });
  me.emit('create', { nickname: 'Me', bot: true });
  await until(me, 'update', () => budgets.length >= 4);
  assert.deepEqual(budgets.slice(0, 4), [80, 80, 30, 30]);
  me.off('update');
  const mine = await until(me, 'update', ({ view }) => view.turn === 0);
  const next = until(me, 'update', ({ view, events }) => view.turn === 0 && !events.some((e) => e.p === 0));
  const [card] = mine.view.hand;
  me.emit('act', { type: 'play', id: card.id, take: capturesOf(card, mine.view.table)[0]?.map((c) => c.id) });
  assert.equal((await next).budget, 80);
});

test('pause stops the clock and bots until someone resumes', async () => {
  const { url } = await listen({ resumeMs: 10 });
  const me = await client(url);
  me.emit('create', { nickname: 'Me', bot: true, players: 3 });
  await until(me, 'update', ({ view }) => view.turn === 0);
  me.emit('pause');
  await until(me, 'paused');
  const refused = until(me, 'rejected');
  me.emit('act', { type: 'play', id: 'AS' });
  assert.equal((await refused).error, 'The game is paused');
  me.emit('resume');
  assert.ok((await until(me, 'resumed')).msLeft > 1000);
});

test('a hand is dealt again only when everyone agrees', async () => {
  const { url } = await listen({ resumeMs: 5, askAgainMs: 0 });
  const { people } = await seated(url, 3);
  people[0].emit('start');
  const { view } = await until(people[2], 'update');
  people[1].emit('reset', {});
  assert.equal((await until(people[0], 'paused')).vote, true);
  people[0].emit('resume');
  await until(people[0], 'resumed');
  people[1].emit('reset', {});
  await until(people[2], 'paused');
  people[0].emit('reset', { agree: true });
  await until(people[2], 'agreed');
  people[2].emit('reset', { agree: true });
  const again = await until(people[2], 'update');
  assert.equal(again.events[0].reset, true);
  assert.equal(again.view.dealer, view.dealer);
  assert.equal(again.view.round, 1);
});

test('tables move to the next server with their cards, surs and settings', async () => {
  const store = memoryStore();
  const first = await listen({ store, claimEveryMs: 10 });
  const { people, code } = await seated(first.url, 4, { surLimit: false, target: 100 });
  people[0].emit('start');
  const { view } = await until(people[1], 'update');
  const { key, tab } = people[1].auth;
  await first.pasur.handOff(1000);
  const second = await listen({ store, claimEveryMs: 10, holdMs: 30, resumeMs: 5 });
  const back = await client(second.url, key, { tab });
  back.emit('rejoin', { playing: true });
  const again = await until(back, 'update');
  assert.equal(again.code, code);
  assert.deepEqual(again.view, view);
  assert.equal(again.view.surLimit, false);
});

test('a waiting table also moves to the next server', async () => {
  const store = memoryStore();
  const first = await listen({ store, claimEveryMs: 10 });
  const { people } = await seated(first.url, 4);
  people[0].emit('partner', { seat: 2 });
  await until(people[0], 'waiting', ({ partner }) => partner === 2);
  const { key, tab } = people[0].auth;
  await first.pasur.handOff(1000);
  const second = await listen({ store, claimEveryMs: 10 });
  const back = await client(second.url, key, { tab });
  back.emit('rejoin', { playing: true });
  const waiting = await until(back, 'waiting');
  assert.equal(waiting.partner, 2);
  assert.equal(waiting.seats.length, 4);
});

test('a TV gets the table without any hand or the stock', async () => {
  const { url } = await listen();
  const { people, code } = await seated(url, 3);
  const tv = await screenClient(url, undefined, { version: 'now' });
  const seen = [];
  tv.on('watch', (data) => seen.push(data));
  tv.emit('watch', { code });
  await until(tv, 'watch');
  people.forEach((socket) => playItself(socket));
  people[0].emit('start');
  await until(tv, 'watch', ({ view }) => view?.phase === 'matchOver', 30000);
  assert.equal(seen[0].game, 'pasur');
  for (const { view, events } of seen.slice(1)) {
    assert.equal(view.hand, undefined);
    assert.equal(view.hands, undefined);
    assert.equal(typeof view.stock, 'number');
    for (const e of events) if (e.t === 'deal') assert.deepEqual(e.hands, [null, null, null]);
  }
});

test('when someone leaves, a bot plays on for them', async () => {
  const { url } = await listen();
  const { people } = await seated(url, 2);
  playItself(people[0]);
  const over = until(people[0], 'update', ({ view }) => view.phase === 'matchOver', 30000);
  people[1].emit('leave');
  people[0].emit('act', {});
  const kick = await until(people[0], 'rejected');
  if (kick.view.turn === 0) {
    const [card] = kick.view.hand;
    people[0].emit('act', { type: 'play', id: card.id, take: capturesOf(card, kick.view.table)[0]?.map((c) => c.id) });
  }
  assert.ok((await over).seats[1].away);
});

test('odd messages do not break a table', async () => {
  const { url } = await listen();
  const me = await client(url);
  me.emit('create', { nickname: 'Me', bot: true, players: 99, target: 'x', deck: 5 });
  const { view } = await until(me, 'update');
  assert.deepEqual([view.players, view.target], [2, 62]);
  for (const bad of [null, 5, [], { type: 'play' }, { type: 'play', id: {} }, { type: 'x', id: 'AS' }]) me.emit('act', bad);
  for (const event of ['partner', 'start', 'tv', 'reset', 'deck', 'emote', 'chat', 'join', 'rejoin']) for (const bad of [null, 'x', { seat: -1 }]) me.emit(event, bad);
  await wait(50);
  assert.equal(me.connected, true);
});
