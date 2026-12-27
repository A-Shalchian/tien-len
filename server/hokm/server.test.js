import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { io as connect } from 'socket.io-client';
import { errors, sockets, listen, client as connectTo, until, memoryStore, wait, closeAll } from './testing.js';
import { pageVersion } from './version.js';
import { CHAT_KEPT, MAX_CHAT_CHARS, isBigEmoji } from '../../client/src/hokm/chat.js';
import { MAX_MESSAGE_BYTES } from '../game-server.js';

let url;
const client = (target = url, ...rest) => connectTo(target, ...rest);

async function table(target = url, options = {}) {
  const a = await client(target);
  const b = await client(target);
  a.emit('create', { nickname: 'Ana', target: 3, ...options });
  const { code } = await until(a, 'waiting');
  const started = [until(a, 'update'), until(b, 'update')];
  b.emit('join', { code: code.toLowerCase(), nickname: 'Ben' });
  const [forA, forB] = await Promise.all(started);
  return { a, b, code, forA, forB };
}

async function pickBoth({ a, b, forA, forB }, wanted = null) {
  const choose = ({ offers }) => (offers.includes(wanted) ? [wanted, ...offers.filter((id) => id !== wanted)] : offers).slice(0, 2);
  const started = [a, b].map((s) => until(s, 'update', (u) => u.view.phase === 'trump'));
  a.emit('pick', { ids: choose(forA.view) });
  b.emit('pick', { ids: choose(forB.view) });
  return Promise.all(started);
}

before(async () => {
  ({ url } = await listen());
});

after(closeAll);

test('two players share a table and neither is sent the other hand', async () => {
  const { forA, forB, code } = await table();
  assert.equal(forA.code, code);
  assert.deepEqual(forA.seats.map((s) => s.name), ['Ana', 'Ben']);
  assert.equal(forA.view.you, 0);
  assert.equal(forB.view.you, 1);
  assert.equal(forA.view.hakem, forB.view.hakem);
  const deals = forA.events.filter((e) => e.t === 'deal');
  assert.ok(deals.every((e) => e.hands[1] === null));
  const deal = deals.at(-1);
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
  const junk = [undefined, { id: 'spy' }, { id: {} }, { deck: '__proto__' }, { deck: {} }, null, 1, 'x', [], [null], {}, { type: '__proto__' }, { type: 'constructor' }, { type: 'keep', ids: 5 },
    { type: 'keep', ids: [null, {}, 3] }, { type: 'trump', suit: {} }, { type: 'draw', take: 'yes' }, { type: 'play', id: {} }, { code: {} }, { target: 'x' }];
  for (const event of ['act', 'ready', 'rejoin', 'join', 'ability', 'pick', 'deck', 'emote', 'pause', 'resume']) for (const data of junk) a.emit(event, data);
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

test('either player can pause and resume, and nothing moves while paused', async () => {
  const { url: target } = await listen({ turnMs: 300, resumeMs: 200 });
  const { a, b, forA } = await table(target);
  const mover = forA.view.turn === 0 ? a : b;
  const moves = [];
  a.on('update', (u) => moves.push(Date.now()));
  const paused = [until(a, 'paused'), until(b, 'paused')];
  a.emit('pause');
  assert.deepEqual(await Promise.all(paused), [{ by: 0 }, { by: 0 }]);
  const refused = until(mover, 'rejected');
  mover.emit('act', { type: 'trump', suit: 'H' });
  const state = await refused;
  assert.match(state.error, /paused/);
  assert.deepEqual(state.paused, { by: 0 });
  assert.equal(state.msLeft, null);
  await wait(700);
  assert.equal(moves.length, 0);
  const resumed = until(a, 'resumed');
  const moved = until(a, 'update', (u) => u.events[0]?.auto);
  const from = Date.now();
  b.emit('resume');
  const clock = await resumed;
  assert.equal(clock.waitMs, 200);
  assert.ok(clock.msLeft > 200 && clock.msLeft <= 500);
  await moved;
  assert.ok(Date.now() - from >= 190);
});

test('a player who drops during a pause comes back to a paused table', async () => {
  const { url: target } = await listen({ botTakeoverMs: 20, emptyRoomMs: 60, resumeMs: 0 });
  const { a, b, code } = await table(target);
  const paused = until(b, 'paused');
  a.emit('pause');
  await paused;
  const { key } = a.auth;
  a.disconnect();
  b.disconnect();
  await wait(250);
  const back = await client(target, key);
  const state = until(back, 'update');
  back.emit('rejoin');
  assert.equal((await state).code, code);
  assert.deepEqual((await state).paused, { by: 0 });
  const resumed = until(back, 'resumed');
  back.emit('resume');
  await resumed;
});

test('an emote reaches both players, a new deck reaches nobody else, and bad ones are ignored', async () => {
  const { a, b, forA } = await table(url, { deck: 'neon' });
  assert.equal(forA.deck, 'neon');
  const looks = [];
  for (const s of [a, b]) s.on('deck', (data) => looks.push(data));
  b.emit('deck', { deck: 'nope' });
  b.emit('deck', { deck: 'carpet' });
  a.emit('deck', { deck: 'carpet' });
  const emotes = [until(a, 'emote'), until(b, 'emote')];
  a.emit('emote', { id: '<b>hi</b>' });
  a.emit('emote', { id: '🔥' });
  a.emit('emote', { id: '😂' });
  assert.deepEqual(await Promise.all(emotes), [{ p: 0, id: '🔥' }, { p: 0, id: '🔥' }]);
  assert.deepEqual(looks, []);
});

test('hurry up cuts the next moves to 3 seconds and spends the modifier', async () => {
  const { url: target } = await listen({ turnMs: 60000, hurryMs: 3000 });
  for (let tries = 0; tries < 40; tries++) {
    const dealt = await table(target, { chaos: true });
    const { a, b } = dealt;
    assert.equal(dealt.forA.view.chaos, true);
    const seats = [a, b];
    const mine = dealt.forA.view.hakem;
    if (![dealt.forA, dealt.forB][mine].view.offers.includes('hurry')) {
      a.emit('leave');
      b.emit('leave');
      continue;
    }
    const hands = await pickBoth(dealt, 'hurry');
    const me = seats[mine];
    const them = seats[1 - mine];
    const early = until(me, 'rejected');
    me.emit('ability', { id: 'hurry' });
    await early;
    const theirs = until(them, 'update', (u) => u.view.phase === 'keep' && u.view.turn === 1 - mine);
    me.emit('act', { type: 'trump', suit: 'S' });
    me.emit('act', { type: 'keep', ids: hands[mine].view.hand.slice(0, 3).map((c) => c.id) });
    const { view } = await theirs;
    const draw = until(me, 'update', (u) => u.view.phase === 'draw');
    them.emit('act', { type: 'keep', ids: view.hand.slice(0, 3).map((c) => c.id) });
    await draw;
    const used = until(me, 'update', (u) => u.events[0]?.t === 'hurry');
    me.emit('ability', { id: 'hurry' });
    const after = await used;
    assert.equal(after.view.turn, mine);
    assert.ok(after.msLeft <= 60000 && after.msLeft > 50000);
    assert.equal(after.view.abilities.find((x) => x.id === 'hurry').used, true);
    const rushed = until(them, 'update', (u) => u.view.turn === 1 - mine);
    me.emit('act', { type: 'draw', take: true });
    const next = await rushed;
    assert.equal(next.budget, 3000);
    assert.ok(next.msLeft <= 3000);
    assert.deepEqual(next.view.effects, [{ id: 'hurry', left: 3 }]);
    return;
  }
  assert.fail('hurry was never offered to hakem');
});

test('both players pick modifiers at once and neither sees what the other was offered or took', async () => {
  const { a, b, forA, forB } = await table(url, { chaos: true });
  assert.equal(forA.view.phase, 'pick');
  assert.equal(forA.budget, 15000);
  assert.equal(forA.view.offers.length, 4);
  assert.ok(!JSON.stringify(forB).includes('abilities":[{'));
  for (const junk of [undefined, null, 7, 'swap', [], {}, { ids: 'swap' }, { ids: [1, 2] }, { ids: ['nothing', 'swap'] }, { ids: [{}, []] }]) a.emit('pick', junk);
  await until(a, 'rejected');
  const told = until(b, 'seats', (d) => d.seats[0].picked);
  const mine = until(a, 'update', (u) => u.view.abilities.length === 2);
  a.emit('pick', { ids: forA.view.offers.slice(0, 2) });
  assert.deepEqual((await told).seats.map((s) => s.picked), [true, false]);
  assert.equal((await mine).view.phase, 'pick');
  const early = until(a, 'rejected', (u) => /late/.test(u.error));
  a.emit('pick', { ids: forA.view.offers.slice(2) });
  await early;
  const both = [a, b].map((s) => until(s, 'update', (u) => u.view.phase === 'trump'));
  b.emit('pick', { ids: forB.view.offers.slice(1, 3) });
  const [goA, goB] = await Promise.all(both);
  assert.deepEqual(goA.view.abilities.map((x) => x.id), forA.view.offers.slice(0, 2));
  assert.deepEqual(goB.view.abilities.map((x) => x.id), forB.view.offers.slice(1, 3));
  assert.equal(goA.view.theirAbilities, 2);
  assert.deepEqual(goA.view.hand, forA.view.hand);
  assert.ok(goA.msLeft > 59000);
  assert.deepEqual(errors, []);
});

test('picks are made for players who run out of time, and at once when nobody else is left to pick', async () => {
  const { url: target } = await listen({ pickMs: 150 });
  const slow = await table(target, { chaos: true });
  slow.a.emit('pick', { ids: slow.forA.view.offers.slice(0, 2) });
  const { view } = await until(slow.b, 'update', (u) => u.view.phase === 'trump');
  assert.ok(view.abilities.length === 2 && view.abilities.every((x) => slow.forB.view.offers.includes(x.id)));

  const solo = await client();
  const first = until(solo, 'update');
  solo.emit('create', { nickname: 'Solo', bot: true, chaos: true });
  const { view: dealt } = await first;
  const started = until(solo, 'update', (u) => u.view.phase === 'trump', 1000);
  solo.emit('pick', { ids: dealt.offers.slice(0, 2) });
  await started;

  const left = await table(url, { chaos: true });
  left.a.emit('pick', { ids: left.forA.view.offers.slice(0, 2) });
  const goesOn = until(left.a, 'update', (u) => u.view.phase === 'trump', 1000);
  left.b.emit('leave');
  await goesOn;
  assert.deepEqual(errors, []);
});

test('a pause or a refused reset stops the pick clock, an agreed reset gives new offers', async () => {
  const { url: target } = await listen({ pickMs: 400, resumeMs: 0, askAgainMs: 0 });
  const { a, b, forA } = await table(target, { chaos: true });
  for (const [ask, answer] of [['pause', 'resume'], ['reset', 'resume']]) {
    const stopped = until(b, 'paused');
    a.emit(ask);
    await stopped;
    const refused = until(a, 'rejected');
    a.emit('pick', { ids: forA.view.offers.slice(0, 2) });
    assert.equal((await refused).view.phase, 'pick');
    await wait(500);
    const resumed = until(a, 'resumed');
    b.emit(answer);
    const { msLeft } = await resumed;
    assert.ok(msLeft > 0 && msLeft <= 400);
  }
  const asked = until(b, 'paused');
  a.emit('reset');
  await asked;
  const again = until(a, 'update', (u) => u.events[0]?.reset);
  b.emit('reset', { agree: true });
  const { view } = await again;
  assert.equal(view.phase, 'pick');
  assert.equal(view.offers.length, 4);
  await until(a, 'update', (u) => u.view.phase === 'trump');
  assert.deepEqual(errors, []);
});

test('coming back during the pick shows your own offers, or the picks you already made', async () => {
  const { a, b, forA, forB } = await table(url, { chaos: true });
  const saved = until(a, 'update');
  a.emit('pick', { ids: forA.view.offers.slice(0, 2) });
  await saved;
  a.disconnect();
  b.disconnect();
  const [againA, againB] = await Promise.all([client(url, a.auth.key), client(url, b.auth.key)]);
  const states = [until(againA, 'update'), until(againB, 'update')];
  againA.emit('rejoin', { playing: true });
  againB.emit('rejoin', { playing: true });
  const [stateA, stateB] = await Promise.all(states);
  assert.deepEqual(stateA.view.offers, []);
  assert.deepEqual(stateA.view.abilities.map((x) => x.id), forA.view.offers.slice(0, 2));
  assert.deepEqual(stateB.view.offers, forB.view.offers);
  assert.equal(stateB.seats[0].picked, true);
});

test('an update in the middle of the pick keeps the offers, the pick made and the clock', async () => {
  const store = memoryStore();
  const old = await listen({ store, claimEveryMs: 20 });
  const { a, b, forA, forB } = await table(old.url, { chaos: true });
  const saved = until(a, 'update');
  a.emit('pick', { ids: forA.view.offers.slice(0, 2) });
  await saved;
  const fresh = await listen({ store, claimEveryMs: 20, resumeMs: 0 });
  await old.hokm.handOff(1000);
  const [againA, againB] = await Promise.all([client(fresh.url, a.auth.key), client(fresh.url, b.auth.key)]);
  const state = until(againB, 'update');
  const going = until(againB, 'resumed');
  againA.emit('rejoin', { playing: true });
  againB.emit('rejoin', { playing: true });
  assert.deepEqual((await state).view.offers, forB.view.offers);
  const { msLeft } = await going;
  assert.ok(msLeft > 10000 && msLeft <= 15000);
  const started = until(againA, 'update', (u) => u.view.phase === 'trump');
  againB.emit('pick', { ids: forB.view.offers.slice(0, 2) });
  assert.deepEqual((await started).view.abilities.map((x) => x.id), forA.view.offers.slice(0, 2));
  assert.deepEqual(errors, []);
});

test('pages from before an update are told to refresh', async () => {
  const { url: target } = await listen({ version: '/assets/index-new.js' });
  const ancient = await client(target);
  const refused = until(ancient, 'problem');
  ancient.emit('create', { nickname: 'Old' });
  assert.match((await refused).error, /out of date/);

  const stale = connect(`${target}/hokm`, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { version: '/assets/index-old.js' } });
  sockets.push(stale);
  await until(stale, 'outdated');

  const current = await client(target, 'current-player', { version: '/assets/index-new.js' });
  const waiting = until(current, 'waiting');
  current.on('outdated', () => assert.fail('a current page was told to refresh'));
  current.emit('create', { nickname: 'New' });
  assert.ok((await waiting).code);
});

test('the page version is the script the built page loads', () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'hokm-dist-'));
  assert.equal(pageVersion(dist), null);
  fs.writeFileSync(path.join(dist, 'index.html'), '<script type="module" crossorigin src="/assets/index-Ab_1-c.js"></script>');
  assert.equal(pageVersion(dist), '/assets/index-Ab_1-c.js');
  fs.rmSync(dist, { recursive: true });
});

test('an update moves a running game to the new server with the same cards', async () => {
  const store = memoryStore();
  const old = await listen({ store, claimEveryMs: 20 });
  const dealt = await table(old.url, { chaos: true, deck: 'neon' });
  const { a, b, code } = dealt;
  const [forA, forB] = await pickBoth(dealt);
  const hakem = forA.view.turn === 0 ? a : b;
  const named = [until(a, 'update'), until(b, 'update')];
  hakem.emit('act', { type: 'trump', suit: 'H' });
  await Promise.all(named);

  const fresh = await listen({ store, claimEveryMs: 20, resumeMs: 50 });
  const dropped = [until(a, 'disconnect'), until(b, 'disconnect')];
  const early = await client(fresh.url, a.auth.key);
  early.on('rejoin-none', () => assert.fail('a player was told the table is gone while it was moving'));
  const backA = until(early, 'update');
  early.emit('rejoin', { playing: true });
  await wait(60);
  assert.deepEqual(await old.hokm.handOff(1000), { unfinished: 0, handedOver: 1 });
  assert.deepEqual(await Promise.all(dropped), ['transport close', 'transport close']);

  const stateA = await backA;
  assert.equal(stateA.code, code);
  assert.equal(stateA.deck, 'neon');
  assert.equal(stateA.view.trump, 'H');
  assert.equal(stateA.view.phase, 'keep');
  assert.equal(stateA.msLeft, null);
  assert.deepEqual(stateA.view.hand, forA.view.hand);
  assert.deepEqual(stateA.view.abilities, forA.view.abilities);

  const late = await client(fresh.url, b.auth.key);
  const backB = until(late, 'update');
  const going = until(early, 'resumed');
  late.emit('rejoin', { playing: true });
  assert.deepEqual((await backB).view.hand, forB.view.hand);
  assert.ok((await going).msLeft > 50000);

  const seats = [early, late];
  const mover = forA.view.hakem;
  const moved = until(seats[1 - mover], 'update', (u) => u.events[0]?.t === 'keep');
  seats[mover].emit('act', { type: 'keep', ids: [forA, forB][mover].view.hand.slice(0, 3).map((c) => c.id) });
  await moved;
  assert.deepEqual(errors, []);
});

test('games moved again and again still play to the end', async () => {
  const store = memoryStore();
  const options = { store, claimEveryMs: 5, resumeMs: 0, turnMs: 20, pickMs: 20, holdMs: 20 };
  let server = await listen(options);
  let { a, b } = await table(server.url, { chaos: true });
  let over = null;
  for (let moves = 0; moves < 60 && !over; moves++) {
    const watch = (u) => { if (u.view.phase === 'matchOver') over = u; };
    a.on('update', watch);
    await wait(120);
    if (over) break;
    const next = await listen(options);
    await server.hokm.handOff(1000);
    const keys = [a.auth.key, b.auth.key];
    server = next;
    [a, b] = await Promise.all(keys.map((key) => client(server.url, key)));
    a.on('update', watch);
    const back = [until(a, 'update'), until(b, 'update')];
    a.emit('rejoin', { playing: true });
    b.emit('rejoin', { playing: true });
    const [state] = await Promise.all(back);
    const { hand, you, counts } = state.view;
    if (counts) assert.equal(hand.length, counts[you]);
  }
  assert.ok(over, 'the match never finished');
  assert.ok(Math.max(...over.view.scores) >= 3);
  assert.deepEqual(errors, []);
});

test('a paused game stays paused and a waiting table keeps its code through an update', async () => {
  const store = memoryStore();
  const old = await listen({ store, claimEveryMs: 20 });
  const { a, b, code } = await table(old.url);
  const paused = until(b, 'paused');
  a.emit('pause');
  await paused;
  const host = await client(old.url);
  host.emit('create', { nickname: 'Host' });
  const { code: open } = await until(host, 'waiting');
  const fresh = await listen({ store, claimEveryMs: 20, resumeMs: 0 });
  await old.hokm.handOff(1000);

  const again = await client(fresh.url, a.auth.key);
  const state = until(again, 'update');
  again.emit('rejoin', { playing: true });
  assert.equal((await state).code, code);
  assert.deepEqual((await state).paused, { by: 0 });

  const hostAgain = await client(fresh.url, host.auth.key);
  const waiting = until(hostAgain, 'waiting');
  hostAgain.emit('rejoin', { playing: false });
  assert.equal((await waiting).code, open);
  const guest = await client(fresh.url);
  const started = until(hostAgain, 'update');
  guest.emit('join', { code: open, nickname: 'Guest' });
  assert.equal((await started).view.you, 0);
});

test('a game goes on without a player who does not come back after an update', async () => {
  const store = memoryStore();
  const old = await listen({ store, claimEveryMs: 20, turnMs: 400 });
  const { a } = await table(old.url);
  const fresh = await listen({ store, claimEveryMs: 20, resumeMs: 0, holdMs: 80, turnMs: 30, botTakeoverMs: 100 });
  await old.hokm.handOff(1000);
  const back = await client(fresh.url, a.auth.key);
  const over = until(back, 'update', (u) => u.view.phase === 'handOver' || u.view.phase === 'matchOver');
  back.emit('rejoin', { playing: true });
  await over;
});

test('if tables cannot be saved, the running hand finishes on the old server', async () => {
  const failures = [];
  const store = { save: async () => { throw new Error('database is down'); }, claim: async () => [] };
  const { hokm, url: target } = await listen({ store, turnMs: 5, resumeMs: 0, claimEveryMs: 20, onError: (err, where) => failures.push(where) });
  const { a } = await table(target);
  const closed = until(a, 'closed', () => true, 15000);
  const done = hokm.handOff(15000);
  assert.match((await closed).reason, /updating/);
  assert.deepEqual(await done, { unfinished: 0 });
  assert.deepEqual(failures, ['save tables']);
});

test('a table that never moves over is reported closed', async () => {
  const { url: target } = await listen({ store: memoryStore(), claimEveryMs: 10, claimForMs: 100 });
  const player = await client(target);
  const gone = until(player, 'rejoin-none');
  player.emit('rejoin', { playing: true });
  await gone;
});

test('two players in one browser get their own seats back, whoever returns first', async () => {
  const store = memoryStore();
  const old = await listen({ store, claimEveryMs: 20 });
  const key = 'shared-browser-key';
  const a = await client(old.url, key, { tab: 'first-tab-id' });
  const b = await client(old.url, key, { tab: 'second-tab-id' });
  a.emit('create', { nickname: 'Ana' });
  const { code } = await until(a, 'waiting');
  const started = until(b, 'update');
  b.emit('join', { code, nickname: 'Ben' });
  const { view } = await started;
  const fresh = await listen({ store, claimEveryMs: 20 });
  await old.hokm.handOff(1000);
  await wait(60);
  const back = await client(fresh.url, key, { tab: 'second-tab-id' });
  const state = until(back, 'update');
  back.emit('rejoin', { playing: true });
  assert.equal((await state).view.you, 1);
  assert.deepEqual((await state).view.hand, view.hand);
});

const say = (socket, text, ref) => socket.emit('chat', { text, ref });
const texts = (update) => update.chat.map((m) => m.text);

test('a chat message reaches both players and names the seat that sent it', async () => {
  const { a, b } = await table();
  const got = [until(a, 'chat'), until(b, 'chat')];
  b.emit('chat', { text: '  <b>salam</b> 😂 ', ref: 'message-one', p: 0, id: 99 });
  const message = { id: 1, p: 1, ref: 'message-one', text: '<b>salam</b> 😂' };
  assert.deepEqual(await Promise.all(got), [message, message]);

  const paused = until(b, 'paused');
  a.emit('pause');
  await paused;
  const next = until(b, 'chat');
  say(b, 'sent twice', 'message-one');
  say(a, 'while paused', 'message-one');
  assert.deepEqual(await next, { id: 2, p: 0, ref: 'message-one', text: 'while paused' });
});

test('chat junk is ignored and long messages are cut below the socket limit', async () => {
  const { a, b } = await table();
  const got = [];
  b.on('chat', (m) => got.push(m));
  for (const junk of [undefined, null, 7, 'text', [], {}, { text: null }, { text: 5 }, { text: {} }, { text: ['x'] }, { text: '' }, { text: ' \n ' }, { text: '\0' }, { text: '\ud83d' }]) a.emit('chat', junk);
  a.emit('chat', { text: 'ok\0\ud83d', ref: { evil: true } });
  const end = until(b, 'chat', (m) => m.id === 2);
  say(a, `${'x'.repeat(MAX_CHAT_CHARS - 1)}😂`);
  await end;
  assert.deepEqual(got.map(({ text, ref }) => ({ text, ref })), [{ text: 'ok', ref: null }, { text: 'x'.repeat(MAX_CHAT_CHARS - 1), ref: null }]);
  const heaviest = JSON.stringify(['chat', { text: '\u0001'.repeat(MAX_CHAT_CHARS), ref: 'r'.repeat(64) }]);
  assert.ok(Buffer.byteLength(heaviest) + 50 < MAX_MESSAGE_BYTES);

  const stranger = await client();
  stranger.on('chat', () => assert.fail('chat left its table'));
  say(stranger, 'no table');
  stranger.emit('create', { nickname: 'Solo', bot: true });
  await until(stranger, 'update');
  say(stranger, 'hello bot');
  await wait(60);
  assert.deepEqual(errors, []);
});

test('a player who reconnects gets the last messages back', async () => {
  const { a, b } = await table();
  const last = until(b, 'chat', (m) => m.id === CHAT_KEPT + 5);
  for (let i = 1; i <= CHAT_KEPT + 5; i++) say(a, `line ${i}`);
  await last;
  b.disconnect();
  const back = await client(url, b.auth.key);
  const state = until(back, 'update');
  back.emit('rejoin', { playing: true });
  const lines = texts(await state);
  assert.equal(lines.length, CHAT_KEPT);
  assert.equal(lines[0], 'line 6');
  assert.equal(lines.at(-1), `line ${CHAT_KEPT + 5}`);
});

test('chat moves to the new server, and tables saved without chat still open', async () => {
  for (const withChat of [true, false]) {
    const store = memoryStore();
    const old = await listen({ store, claimEveryMs: 20 });
    const { a, b } = await table(old.url);
    const heard = until(b, 'chat');
    say(a, 'before the update');
    await heard;
    const { save } = store;
    if (!withChat) store.save = (tables) => save(tables.map(({ chat, ...rest }) => rest));
    await old.hokm.handOff(1000);
    const fresh = await listen({ store, claimEveryMs: 20, resumeMs: 0 });
    const back = await client(fresh.url, b.auth.key);
    const state = until(back, 'update');
    back.emit('rejoin', { playing: true });
    assert.deepEqual(texts(await state), withChat ? ['before the update'] : []);
    const next = until(back, 'chat');
    say(back, 'after it');
    assert.deepEqual(await next, { id: withChat ? 2 : 1, p: 1, ref: null, text: 'after it' });
  }
  assert.deepEqual(errors, []);
});

test('only messages of 1 or 2 emojis are drawn large', () => {
  for (const big of ['😂', '😂😂', '😂 🔥', '👍🏽', '👨‍👩‍👧‍👦', '🇮🇷🇻🇳', '❤️', '❤️‍🔥', '🏴󠁧󠁢󠁥󠁮󠁧󠁿', '1️⃣', '👩🏽‍🚀👨🏿‍💻', '♠️']) assert.ok(isBigEmoji(big), big);
  for (const small of ['', 'hi', '1', '12', '😂😂😂', 'lol 😂', '😂!', '🇮', '👨‍👩‍👧‍👦👍🏽🔥']) assert.ok(!isBigEmoji(small), small);
});

async function vote(options = {}) {
  const server = await listen({ resumeMs: 0, askAgainMs: 80, ...options });
  const players = await table(server.url, options.table);
  const asked = [until(players.a, 'paused'), until(players.b, 'paused')];
  players.a.emit('reset');
  const [seen, same] = await Promise.all(asked);
  assert.deepEqual([seen.by, seen.vote, same.by, same.vote], [0, true, 0, true]);
  assert.ok(seen.msLeft > 0 && seen.msLeft <= (options.resetVoteMs ?? 20000));
  return { ...server, ...players };
}

test('the hand is dealt again only when both players agree, and the score stays', async () => {
  const { a, b, forA } = await vote({ table: { chaos: true } });
  const early = [];
  b.on('update', (u) => early.push(u));
  a.emit('reset');
  a.emit('reset', { agree: true });
  const refused = until(a, 'rejected');
  a.emit('act', { type: 'trump', suit: 'H' });
  assert.equal((await refused).paused.vote, true);
  assert.equal(early.length, 0);
  const dealt = [until(a, 'update'), until(b, 'update')];
  b.emit('reset', { agree: true });
  const [again] = await Promise.all(dealt);
  assert.equal(again.events[0].reset, true);
  assert.deepEqual(again.events.slice(0, 2).map((e) => e.t), ['shuffle', 'deal']);
  assert.equal(again.paused, null);
  assert.equal(again.view.phase, 'pick');
  assert.equal(again.view.hakem, forA.view.hakem);
  assert.deepEqual(again.view.scores, forA.view.scores);
  assert.notDeepEqual(again.view.hand, forA.view.hand);
  assert.equal(again.view.offers.length, 4);
  assert.deepEqual(again.view.abilities, []);
  assert.ok(again.msLeft > 14000);
  const [, ownDeal] = await Promise.all(dealt);
  await pickBoth({ a, b, forA: again, forB: ownDeal });
  const next = until(a, 'update', (u) => u.view.phase === 'keep');
  [a, b][again.view.hakem].emit('act', { type: 'trump', suit: 'H' });
  await next;
});

test('a refused, cancelled or unanswered reset goes on with the time that was left', async () => {
  for (const end of ['refuse', 'cancel', 'ignore']) {
    const { a, b, forA } = await vote({ turnMs: 5000, resetVoteMs: end === 'ignore' ? 300 : 20000 });
    const resumed = [until(a, 'resumed'), until(b, 'resumed')];
    await wait(200);
    if (end === 'refuse') b.emit('resume');
    if (end === 'cancel') a.emit('resume');
    const [{ msLeft }] = await Promise.all(resumed);
    assert.ok(msLeft > 4850 && msLeft <= 5000, `${end}: ${msLeft}`);
    const early = until(a, 'notice');
    a.emit('reset');
    assert.match((await early).text, /Wait/);
    b.emit('reset', { agree: true });
    await wait(100);
    const again = until(b, 'paused');
    a.emit('reset');
    assert.equal((await again).by, 0);
    b.emit('resume');
    const moved = until(b, 'update');
    await until(b, 'resumed');
    [a, b][forA.view.hakem].emit('act', { type: 'trump', suit: 'S' });
    assert.equal((await moved).view.trump, 'S');
  }
});

test('nobody else can vote and junk votes do nothing', async () => {
  const { a, url: target, code } = await vote();
  a.on('update', () => assert.fail('an outsider reset the hand'));
  a.on('resumed', () => assert.fail('an outsider ended the vote'));
  const third = await client(target);
  third.emit('join', { code, nickname: 'Third' });
  for (const event of ['reset', 'resume']) for (const junk of [undefined, null, 7, 'yes', [], { agree: true }, { agree: { p: 1 }, p: 1 }]) third.emit(event, junk);
  for (const junk of [null, 7, 'yes', [], { agree: 'yes' }, { agree: true, p: 1, by: 1 }]) a.emit('reset', junk);
  await wait(150);
  assert.deepEqual(errors, []);
});

test('a reset cannot undo a finished hand or start during a pause', async () => {
  const { url: target } = await listen({ turnMs: 15, nextHandMs: 60000 });
  const { a, b } = await table(target);
  const [over] = await Promise.all([a, b].map((s) => until(s, 'update', (u) => u.view.result)));
  for (const s of [a, b]) for (const event of ['paused', 'update']) s.on(event, () => assert.fail('a finished hand was reset'));
  a.emit('reset');
  b.emit('reset');
  await wait(100);
  assert.ok(over.view.result);

  const other = await table();
  const paused = until(other.b, 'paused');
  other.a.emit('pause');
  assert.deepEqual(await paused, { by: 0 });
  for (const s of [other.a, other.b]) s.on('update', () => assert.fail('a paused hand was reset'));
  other.a.emit('reset');
  other.b.emit('reset', { agree: true });
  await wait(100);
});

test('losing or leaving a player during the vote ends it as a no', async () => {
  for (const leaves of [true, false]) {
    const { a, b } = await vote({ turnMs: 5000 });
    a.on('update', (u) => assert.ok(!u.events[0]?.reset));
    const resumed = until(a, 'resumed');
    if (leaves) b.emit('leave');
    else b.disconnect();
    assert.ok((await resumed).msLeft > 4500);
    await wait(100);
    if (leaves) continue;
    const away = until(a, 'notice');
    a.emit('reset');
    assert.match((await away).text, /away/);
  }
  assert.deepEqual(errors, []);
});

test('the bot agrees to a reset at once', async () => {
  const socket = await client();
  const first = until(socket, 'update');
  socket.emit('create', { nickname: 'Solo', bot: true });
  await first;
  const again = until(socket, 'update', (u) => u.events[0]?.reset);
  socket.emit('reset');
  assert.deepEqual((await again).view.scores, [0, 0]);
});

test('an update during the vote ends it as a no and the clock goes on', async () => {
  const store = memoryStore();
  const { a, b, hokm, forA } = await vote({ store, claimEveryMs: 20, turnMs: 5000 });
  await hokm.handOff(1000);
  const fresh = await listen({ store, claimEveryMs: 20, turnMs: 5000, resumeMs: 0 });
  await wait(60);
  const backA = await client(fresh.url, a.auth.key);
  const state = until(backA, 'update');
  backA.emit('rejoin', { playing: true });
  assert.equal((await state).paused, null);
  assert.deepEqual((await state).view.hand, forA.view.hand);
  const going = until(backA, 'resumed');
  const backB = await client(fresh.url, b.auth.key);
  backB.emit('rejoin', { playing: true });
  const { msLeft } = await going;
  assert.ok(msLeft > 4500 && msLeft <= 5000);

  const failing = await vote({ store: { save: async () => { throw new Error('database is down'); }, claim: async () => [] }, onError: () => {}, turnMs: 5 });
  const goesOn = until(failing.a, 'resumed');
  const closed = until(failing.a, 'closed', () => true, 15000);
  assert.deepEqual(await Promise.all([failing.hokm.handOff(15000), goesOn.then(() => null)]), [{ unfinished: 0 }, null]);
  await closed;
});

test('one address can keep only so many tables open', async () => {
  const { url: small } = await listen({ limits: { events: 1e6, rooms: 1e6, addressRooms: 1e6, wrongCodes: 1e6, connections: 1e6, openRooms: 2 } });
  for (let i = 0; i < 2; i++) {
    const socket = await client(small);
    socket.emit('create', {});
    await until(socket, 'waiting');
    socket.disconnect();
  }
  const third = await client(small);
  third.emit('create', {});
  assert.match((await until(third, 'problem')).error, /Too many rooms/);
});
