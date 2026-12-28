import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { client, closeAll, errors, listen, memoryStore, until, wait } from './testing.js';

after(closeAll);
afterEach(() => assert.deepEqual(errors.splice(0), []));

const ON = { cards: 7, end: '100', two: 'deck', eight: 'more', call: 'on', plus: 'off' };

function playAlong(socket) {
  const move = ({ view, paused }) => {
    if (paused || view.phase !== 'play' || view.turn !== view.you) return;
    if (view.legal.length === 0) socket.emit('act', { type: 'draw' });
    else {
      const target = view.counts.findIndex((_, p) => p !== view.you && !view.out.includes(p));
      socket.emit('act', { type: 'play', id: view.legal[0], suit: 'S', target });
    }
  };
  socket.on('update', (data) => {
    if (data.events.length === 0 || data.events.some((e) => !['call', 'caught', 'safe', 'refill'].includes(e.t))) move(data);
  });
  socket.on('rejected', (data) => {
    if (data.error === 'You have a card you can play') move(data);
  });
}

async function table(url, names, options = {}, ids = []) {
  const people = [];
  for (const [i, name] of names.entries()) {
    const socket = await client(url, ids[i]);
    if (i === 0) {
      socket.emit('create', { nickname: name, size: names.length, ...options });
      const { code } = await until(socket, 'waiting');
      socket.code = code;
    } else {
      const told = [people[0], socket].map((s) => until(s, names.length === 2 ? 'update' : 'waiting'));
      socket.emit('join', { code: people[0].code, nickname: name });
      await Promise.all(told);
    }
    people.push(socket);
  }
  if (names.length === 2) return people;
  const dealt = Promise.all(people.map((s) => until(s, 'update')));
  people[0].emit('start');
  await dealt;
  return people;
}

const lastUpdate = (socket) => socket.seen.filter(([event]) => event === 'update').at(-1)[1];
const onTurn = (people) => people.find((s) => { const { view } = lastUpdate(s); return view.turn === view.you; });

test('one person plays a whole match against bots at every table size', async () => {
  const { url, khabis } = await listen();
  await Promise.all([2, 3, 4, 5, 6, 7, 8].map(async (size) => {
    const me = await client(url);
    playAlong(me);
    const over = until(me, 'update', ({ view }) => view.phase === 'matchOver', 30000);
    me.emit('create', { nickname: 'Me', size, bots: true });
    const { view, seats } = await over;
    assert.equal(seats.length, size);
    assert.equal(seats.filter((s) => s.isBot).length, size - 1);
    assert.equal(new Set(seats.map((s) => s.name)).size, size);
    assert.ok(Math.max(...view.scores) >= 100);
    assert.ok(me.seen.every(([event, { error }]) => event !== 'rejected' || error === 'You have a card you can play'));
  }));
  assert.equal(khabis.live().every((room) => room.status === 'over' && room.players.length === room.size), true);
});

test('playing until one is left goes to the end with bots', async () => {
  const { url } = await listen();
  const me = await client(url);
  playAlong(me);
  const over = until(me, 'update', ({ view }) => view.phase === 'matchOver', 30000);
  me.emit('create', { nickname: 'Me', size: 5, bots: true, options: { end: 'last', two: 'hand', eight: 'win' } });
  const { view } = await over;
  assert.equal(new Set(view.result.order).size, 5);
});

test('nobody is told the cards of others, and nobody the draw pile', async () => {
  const { url } = await listen();
  const people = await table(url, ['Ana', 'Ben', 'Cam']);
  people.forEach(playAlong);
  const others = people.map((s) => until(s, 'update', ({ view }) => view.phase !== 'play', 20000));
  onTurn(people).emit('act', { type: 'draw' });
  await Promise.all(others);
  for (const socket of people) {
    for (const [event, data] of socket.seen) {
      if (!['update', 'rejected'].includes(event)) continue;
      const { you } = data.view;
      assert.equal(typeof data.view.stock, 'number');
      assert.ok(!('hands' in data.view));
      assert.equal(data.view.hand.length, data.view.counts[you]);
      for (const e of data.events) {
        if (e.t === 'deal') e.hands.forEach((hand, p) => assert.equal(typeof hand, p === you ? 'object' : 'number'));
        if (['draw', 'pay', 'caught'].includes(e.t)) assert.equal('cards' in e, e.p === you);
        if (e.t === 'give') assert.equal('cards' in e, e.to === you);
      }
      assert.ok(!JSON.stringify(data).includes('-key'));
    }
  }
});

test('the host sets the seats and starts with bots in the free ones', async () => {
  const { url } = await listen();
  const host = await client(url);
  host.emit('create', { nickname: 'Host', size: 4, options: { cards: 5, end: 'nonsense' } });
  const made = await until(host, 'waiting');
  assert.deepEqual(made.options, { ...ON, cards: 5 });
  const guest = await client(url);
  guest.emit('join', { code: made.code.toLowerCase(), nickname: 'Guest' });
  await until(guest, 'waiting');
  guest.emit('size', { size: 6 });
  guest.emit('start');
  host.emit('size', { size: 1 });
  host.emit('size', { size: 99 });
  host.emit('size', { size: 5 });
  assert.equal((await until(guest, 'waiting')).size, 5);
  assert.ok(!guest.seen.some(([event]) => event === 'update'));
  host.emit('start');
  const { seats, view } = await until(guest, 'update');
  assert.deepEqual(seats.map((s) => s.isBot), [false, false, true, true, true]);
  assert.equal(view.hand.length, 5);
  const late = await client(url);
  late.emit('join', { code: made.code, nickname: 'Late' });
  assert.equal((await until(late, 'problem')).error, 'Room is full');
});

test('only the player on turn can act, with a card that fits', async () => {
  const { url } = await listen();
  const people = await table(url, ['Ana', 'Ben']);
  const mover = onTurn(people);
  const other = people.find((s) => s !== mover);
  other.emit('act', { type: 'draw' });
  assert.equal((await until(other, 'rejected')).error, 'Not your turn');
  mover.emit('act', { type: 'play', id: '9Z' });
  assert.equal((await until(mover, 'rejected')).error, 'That card is not in your hand');
  mover.emit('act', null);
  assert.ok((await until(mover, 'rejected')).view);
});

test('missing two turns puts a bot in the seat until the player is back', async () => {
  const { url } = await listen({ turnMs: 15 });
  const people = await table(url, ['Ana', 'Ben', 'Cam']);
  const { view } = lastUpdate(people[0]);
  const idle = await until(people[1], 'update', ({ seats }) => seats[0].idle, 10000);
  assert.equal(idle.seats[0].away, false);
  assert.ok(view.phase === 'play');
  people[0].emit('back');
  const back = await until(people[0], 'seats', ({ seats }) => !seats[0].idle);
  assert.equal(back.seats[0].idle, false);
  assert.ok(people[1].seen.some(([event, data]) => event === 'update' && data.events[0]?.auto));
});

test('a last card nobody named can be caught, but not right away', async () => {
  const { url } = await listen({ callSafeMs: 150, botCallChance: 0, botCatchChance: 0 });
  let caught = false;
  for (let round = 0; round < 10 && !caught; round++) {
    const people = await table(url, ['Ana', 'Ben']);
    people.forEach((s) => s.on('update', ({ view }) => {
      if (view.silent.length > 0 || view.phase !== 'play' || view.turn !== view.you) return;
      if (view.legal.length === 0) s.emit('act', { type: 'draw' });
      else s.emit('act', { type: 'play', id: view.legal[0], suit: 'S' });
    }));
    const quiet = until(people[0], 'update', ({ view }) => view.silent.length > 0 || view.phase !== 'play', 10000);
    const start = onTurn(people);
    const { view } = lastUpdate(start);
    if (view.legal.length === 0) start.emit('act', { type: 'draw' });
    else start.emit('act', { type: 'play', id: view.legal[0], suit: 'S' });
    const told = await quiet;
    if (told.view.silent.length === 0) continue;
    const [p] = told.view.silent;
    assert.ok(told.calls[0].msLeft > 0);
    const other = people[1 - p];
    other.emit('catch', { p });
    assert.equal((await until(other, 'rejected')).error, 'Give them a moment to say it.');
    await wait(170);
    const seen = until(people[p], 'update', ({ events }) => events.at(-1)?.t === 'caught');
    other.emit('catch', { p });
    const { view: after, events } = await seen;
    assert.equal(after.hand.length, 2);
    assert.equal(events.at(-1).cards.length, 1);
    caught = true;
  }
  assert.ok(caught);
});

test('saying last card in time ends the danger', async () => {
  const { url } = await listen({ callSafeMs: 5000, botCallChance: 1 });
  const me = await client(url);
  playAlong(me);
  me.on('update', ({ view }) => {
    if (view.silent.includes(view.you)) me.emit('call');
    if (view.phase === 'matchOver') me.emit('ready');
  });
  const called = until(me, 'update', ({ events }) => events.some((e) => e.t === 'call' && e.p === 0), 30000);
  me.emit('create', { nickname: 'Me', size: 2, bots: true });
  assert.ok(!(await called).view.silent.includes(0));
});

test('anyone can pause a table of friends and play goes on where it was', async () => {
  const { url } = await listen();
  const people = await table(url, ['Ana', 'Ben', 'Cam']);
  const seen = until(people[2], 'paused');
  people[1].emit('pause');
  assert.deepEqual(await seen, { by: 1 });
  const mover = onTurn(people);
  mover.emit('act', { type: 'draw' });
  assert.equal((await until(mover, 'rejected')).error, 'The game is paused');
  people[0].emit('resume');
  const { waitMs, msLeft } = await until(people[2], 'resumed');
  assert.equal(waitMs, 5);
  assert.ok(msLeft > 50000);
});

test('a new deal needs a yes from everyone who is here', async () => {
  const { url } = await listen({ resetVoteMs: 60, askAgainMs: 1000 });
  const people = await table(url, ['Ana', 'Ben', 'Cam']);
  const asked = until(people[1], 'paused');
  people[0].emit('reset', {});
  assert.equal((await asked).vote, true);
  const agreed = until(people[0], 'agreed');
  people[1].emit('reset', { agree: true });
  assert.deepEqual((await agreed).agreed, [0, 1]);
  const dealt = until(people[1], 'update');
  people[2].emit('reset', { agree: true });
  assert.equal((await dealt).events[0].reset, true);

  const over = until(people[0], 'resumed');
  people[1].emit('reset', {});
  await over;
  people[1].emit('reset', {});
  assert.match((await until(people[1], 'notice')).text, /Wait a little/);
});

test('a player who drops comes back to the same cards', async () => {
  const { url } = await listen();
  const people = await table(url, ['Ana', 'Ben', 'Cam'], {}, ['back-ana-key', 'back-ben-key', 'back-cam-key']);
  const { view } = lastUpdate(people[1]);
  const gone = until(people[0], 'seats', ({ seats }) => seats[1].away);
  people[1].disconnect();
  await gone;
  const again = await client(url, 'back-ben-key');
  again.emit('rejoin', { playing: true });
  const back = await until(again, 'update');
  assert.deepEqual(back.view.hand, view.hand);
  assert.deepEqual(back.chat, []);
  const stranger = await client(url);
  stranger.emit('rejoin', {});
  await until(stranger, 'rejoin-none');
});

test('a player who leaves is replaced by a bot, and an empty table closes', async () => {
  const { url, khabis } = await listen();
  const people = await table(url, ['Ana', 'Ben', 'Cam']);
  playAlong(people[0]);
  const over = until(people[0], 'update', ({ view }) => view.phase !== 'play', 20000);
  people[1].emit('leave');
  people[2].emit('leave');
  people[0].emit('back');
  const { view } = lastUpdate(people[0]);
  if (view.turn === 0) people[0].emit('act', view.legal.length > 0 ? { type: 'play', id: view.legal[0], suit: 'S', target: 1 } : { type: 'draw' });
  await over;
  people[0].emit('leave');
  await wait(30);
  assert.deepEqual(khabis.live(), []);
});

test('the host leaving before the start closes the room', async () => {
  const { url } = await listen();
  const host = await client(url);
  host.emit('create', { nickname: 'Host', size: 3 });
  const { code } = await until(host, 'waiting');
  const guest = await client(url);
  guest.emit('join', { code, nickname: 'Guest' });
  await until(guest, 'waiting');
  host.emit('leave');
  assert.equal((await until(guest, 'closed')).reason, 'The host closed this room.');
});

test('tables go to the next server with cards, turn and chat', async () => {
  const store = memoryStore();
  const old = await listen({ store });
  const ids = ['move-ana-key', 'move-ben-key', 'move-cam-key'];
  const people = await table(old.url, ['Ana', 'Ben', 'Cam'], {}, ids);
  people[0].emit('chat', { text: 'salam', ref: 'message-1' });
  await until(people[1], 'chat');
  const before = people.map((s) => lastUpdate(s).view);
  const waiting = await client(old.url, 'move-host-key');
  waiting.emit('create', { nickname: 'Host', size: 6 });
  const { code } = await until(waiting, 'waiting');
  assert.deepEqual(await old.khabis.handOff(1000), { unfinished: 0, handedOver: 2 });

  const next = await listen({ store });
  const again = await Promise.all(ids.map((id) => client(next.url, id)));
  const updates = again.map((s) => until(s, 'update'));
  again.forEach((s) => s.emit('rejoin', { playing: true }));
  const after = await Promise.all(updates);
  after.forEach(({ view, chat }, i) => {
    assert.deepEqual(view, before[i]);
    assert.equal(chat[0].text, 'salam');
  });
  const host = await client(next.url, 'move-host-key');
  host.emit('rejoin', { playing: true });
  const room = await until(host, 'waiting');
  assert.equal(room.code, code);
  assert.equal(room.size, 6);
  again.forEach(playAlong);
  const over = until(again[0], 'update', ({ view }) => view.phase !== 'play', 20000);
  const mover = again[after[0].view.turn];
  const { view } = after[after[0].view.turn];
  await wait(30);
  mover.emit('act', view.legal.length > 0 ? { type: 'play', id: view.legal[0], suit: 'S', target: (view.you + 1) % 3 } : { type: 'draw' });
  await over;
});

test('a server without a place to save lets the hand end and closes', async () => {
  const { url, khabis } = await listen();
  const people = await table(url, ['Ana', 'Ben']);
  people.forEach(playAlong);
  const told = until(people[0], 'notice');
  const done = khabis.drain(100);
  assert.match((await told).text, /updating/);
  await done;
  const other = await client(url);
  other.emit('create', { nickname: 'New' });
  assert.match((await until(other, 'problem')).error, /updat/i);
});

test('open tables are listed until they are full, then start alone', async () => {
  const { url } = await listen();
  const browser = await client(url);
  browser.emit('watch-rooms');
  assert.deepEqual(await until(browser, 'room-list'), []);
  const host = await client(url);
  const listed = until(browser, 'room-list', (list) => list.length === 1);
  host.emit('create', { nickname: 'Host', size: 3, isPublic: true });
  const [{ code, players, size, options }] = await listed;
  assert.deepEqual({ players, size, options }, { players: 1, size: 3, options: ON });
  for (const nickname of ['Ben', 'Cam']) (await client(url)).emit('join', { code, nickname });
  await until(host, 'update');
  await until(browser, 'room-list', (list) => list.length === 0);
  host.emit('pause');
  const { msLeft } = await until(host, 'paused');
  assert.ok(msLeft > 0);
});

test('chat and emotes reach the table, cleaned', async () => {
  const { url } = await listen();
  const people = await table(url, ['Ana', 'Ben', 'Cam']);
  people[0].emit('chat', { text: '   ', ref: 'message-0' });
  people[0].emit('chat', { text: '  hello  ', ref: 'message-1' });
  people[0].emit('chat', { text: 'hello', ref: 'message-1' });
  const message = await until(people[2], 'chat');
  assert.equal(message.text, 'hello');
  people[1].emit('emote', { id: 'not-an-emote' });
  people[1].emit('emote', { id: '😂' });
  assert.deepEqual(await until(people[0], 'emote'), { p: 1, id: '😂' });
  assert.equal(people[2].seen.filter(([event]) => event === 'chat').length, 1);
});

test('admins see tables without cards and can close one', async () => {
  const { url, khabis } = await listen();
  const people = await table(url, ['Ana', 'Ben', 'Cam']);
  const [room] = khabis.live();
  assert.equal(room.status, 'playing');
  assert.equal(room.size, 3);
  assert.ok(!JSON.stringify(room).includes('hand'));
  assert.ok(!JSON.stringify(room).includes('-key'));
  const told = until(people[1], 'closed');
  assert.equal(khabis.closeRoomFor(room.code, 'An admin closed this room.'), true);
  assert.equal((await told).reason, 'An admin closed this room.');
  assert.equal(khabis.closeRoomFor(room.code, 'again'), false);
});

test('+ tables play to the end with bots, are listed as + and survive an update', async () => {
  const store = memoryStore();
  const old = await listen({ store });
  const browser = await client(old.url);
  browser.emit('watch-rooms');
  const listed = until(browser, 'room-list', (list) => list.length === 1);
  const host = await client(old.url);
  host.emit('create', { nickname: 'Host', size: 3, isPublic: true, options: { plus: 'on' } });
  assert.equal((await listed)[0].options.plus, 'on');
  const me = await client(old.url, 'plus-player-key');
  me.emit('create', { nickname: 'Me', size: 4, bots: true, options: { plus: 'on' } });
  await until(me, 'update');
  await old.khabis.handOff(1000);
  const next = await listen({ store });
  const again = await client(next.url, 'plus-player-key');
  playAlong(again);
  const back = until(again, 'update');
  const over = until(again, 'update', ({ view }) => view.phase === 'matchOver', 30000);
  again.emit('rejoin', { playing: true });
  const { view } = await back;
  assert.equal(view.options.plus, 'on');
  await wait(30);
  again.emit('act', view.legal.length > 0 ? { type: 'play', id: view.legal[0], suit: 'S', target: 1 } : { type: 'draw' });
  await over;
});
