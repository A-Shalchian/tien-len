import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { client, closeAll, deal, errors, listen, memoryStore, until, wait } from './testing.js';

after(closeAll);
afterEach(() => assert.deepEqual(errors.splice(0), []));

const REAL = { callSafeMs: undefined, catchMs: undefined, botCallChance: 0, botCatchChance: 0 };
const TOO_SOON = 'Give them a moment to say it.';
const TOO_LATE = 'Too late for that';

const saw = (type) => ({ events }) => events.some((e) => e.t === type);
const events = (socket, type) => socket.seen.filter(([name]) => name === 'update').flatMap(([, { events: list }]) => list).filter((e) => e.t === type);

async function downToOne(hands = ['3S 9H', '4S 6H KH', '6S QH KS'], options = {}) {
  const table = await deal(hands, { ...REAL, ...options });
  const [first] = table.people;
  const told = until(first, 'update', saw('play'));
  first.emit('act', { type: 'play', id: hands[0].split(' ')[0] });
  const { view, calls } = await told;
  return { ...table, at: Date.now(), view, calls };
}

async function tryCatch(socket) {
  const answer = Promise.race([until(socket, 'rejected'), until(socket, 'update', saw('caught'))]);
  socket.emit('catch', { p: 0 });
  return (await answer).error ?? 'caught';
}

test('nobody can catch a player in the first 1.5 seconds, and anyone can after that', async () => {
  const { people, view, calls, at } = await downToOne();
  assert.deepEqual(view.silent, [0]);
  assert.ok(calls[0].msLeft > 1400 && calls[0].msLeft <= 1500);
  assert.equal(await tryCatch(people[1]), TOO_SOON);
  await wait(1350 - (Date.now() - at));
  assert.equal(await tryCatch(people[1]), TOO_SOON);
  await wait(1550 - (Date.now() - at));
  assert.equal(await tryCatch(people[2]), 'caught');
  const [caught] = events(people[2], 'caught');
  assert.deepEqual({ p: caught.p, by: caught.by, n: caught.n }, { p: 0, by: 2, n: 1 });
});

test('the 1.5 seconds start when the card animation is over', async () => {
  const { people, calls } = await downToOne(undefined, { animationMs: (list) => (list.some((e) => e.t === 'play') ? 500 : 0) });
  assert.ok(calls[0].msLeft > 1900 && calls[0].msLeft <= 2000);
  await wait(1700);
  assert.equal(await tryCatch(people[1]), TOO_SOON);
  await wait(350);
  assert.equal(await tryCatch(people[1]), 'caught');
});

test('when two people catch at once only the first one counts', async () => {
  const { people } = await downToOne(undefined, { callSafeMs: 50 });
  await wait(80);
  const caught = until(people[0], 'update', saw('caught'));
  const refused = Promise.race([until(people[1], 'rejected'), until(people[2], 'rejected')]);
  people[1].emit('catch', { p: 0 });
  people[2].emit('catch', { p: 0 });
  assert.equal((await caught).view.hand.length, 2);
  assert.equal((await refused).error, TOO_LATE);
  assert.equal(events(people[0], 'caught').length, 1);
});

test('a player who says it first cannot be caught, before or after the 1.5 seconds', async () => {
  for (const pause of [0, 80]) {
    const { people } = await downToOne(undefined, { callSafeMs: 50 });
    await wait(pause);
    const called = until(people[1], 'update', saw('call'));
    people[0].emit('call');
    await called;
    assert.equal(await tryCatch(people[1]), TOO_LATE);
  }
});

test('a quick next move does not close the chance to catch before 2 seconds', async () => {
  const { people, at } = await downToOne();
  people[1].emit('act', { type: 'play', id: '4S' });
  await until(people[1], 'update', saw('play'));
  await wait(3300 - (Date.now() - at));
  assert.equal(events(people[1], 'safe').length, 0);
  assert.equal(await tryCatch(people[1]), 'caught');
});

test('2 seconds after a quick next move the chance is over', async () => {
  const { people, at } = await downToOne();
  people[1].emit('act', { type: 'play', id: '4S' });
  await until(people[1], 'update', saw('safe'));
  assert.ok(Date.now() - at >= 3450 && Date.now() - at < 3800);
  assert.equal(await tryCatch(people[1]), TOO_LATE);
  assert.equal(events(people[0], 'caught').length, 0);
});

test('without a next move the chance stays open, then the next move ends it', async () => {
  const { people } = await downToOne(undefined, { callSafeMs: 30, catchMs: 30 });
  await wait(250);
  assert.equal(events(people[1], 'safe').length, 0);
  const moved = until(people[2], 'update', saw('play'));
  people[1].emit('act', { type: 'play', id: '4S' });
  assert.deepEqual((await moved).events.map((e) => e.t), ['play', 'safe']);
  assert.equal(await tryCatch(people[2]), TOO_LATE);
});

test('with 2 players an ace leaves you on turn, and finishing first leaves nothing to catch', async () => {
  const { people, view } = await downToOne(['AS 3S', '4S 6H KH'], { callSafeMs: 30 });
  assert.equal(view.turn, 0);
  await wait(50);
  const over = until(people[1], 'update', saw('hand'));
  people[0].emit('act', { type: 'play', id: '3S' });
  await over;
  assert.equal(await tryCatch(people[1]), TOO_LATE);
});

test('a player who takes a card again is no longer in danger', async () => {
  const { people } = await downToOne(['AS 3H', '4S 6H KH'], { callSafeMs: 30 });
  await wait(50);
  const took = until(people[1], 'update', saw('draw'));
  people[0].emit('act', { type: 'draw' });
  assert.deepEqual((await took).view.silent, []);
  assert.equal(await tryCatch(people[1]), TOO_LATE);
});

test('a pause in the middle uses up neither the 1.5 seconds nor the 2 seconds', async () => {
  const { people } = await downToOne(undefined, { callSafeMs: 400, catchMs: 400 });
  people[1].emit('act', { type: 'play', id: '4S' });
  await wait(100);
  people[2].emit('pause');
  await until(people[2], 'paused');
  await wait(900);
  assert.equal(events(people[1], 'safe').length, 0);
  const resumed = until(people[1], 'resumed');
  people[2].emit('resume');
  const { calls } = await resumed;
  assert.ok(calls[0].msLeft > 200 && calls[0].msLeft <= 320);
  assert.equal(await tryCatch(people[1]), TOO_SOON);
  await wait(500);
  assert.equal(events(people[1], 'safe').length, 0);
  assert.equal(await tryCatch(people[1]), 'caught');
});

test('a player who loses the connection gets the 1.5 seconds when they are back, once', async () => {
  const { people, url } = await downToOne(undefined, { callSafeMs: 300 });
  people[0].disconnect();
  await wait(500);
  assert.equal(await tryCatch(people[1]), TOO_SOON);
  const again = await client(url, 'dealt-player-0');
  const told = until(people[1], 'calls');
  again.emit('rejoin', { playing: true });
  assert.ok((await told).calls[0].msLeft > 700);
  again.disconnect();
  await wait(1000);
  assert.equal(await tryCatch(people[1]), 'caught');
});

test('the only other player losing the connection does not lose the chance to catch', async () => {
  const { people, url } = await downToOne(['3S 9H', '4S 6H KH'], { callSafeMs: 30, catchMs: 150 });
  people[1].emit('act', { type: 'play', id: '4S' });
  await until(people[1], 'update', saw('play'));
  people[1].disconnect();
  await wait(500);
  assert.equal(events(people[0], 'safe').length, 0);
  const again = await client(url, 'dealt-player-1');
  again.emit('rejoin', { playing: true });
  await until(again, 'update');
  await wait(300);
  assert.equal(await tryCatch(again), 'caught');
});

test('a server update keeps the call and its times', async () => {
  const { people, khabis, store } = await downToOne(undefined, { callSafeMs: 600 });
  await wait(100);
  await khabis.handOff(1000);
  const next = await listen({ store, ...REAL, callSafeMs: 600 });
  const back = await Promise.all([0, 1, 2].map((p) => client(next.url, `dealt-player-${p}`)));
  const ready = back.map((s) => until(s, 'resumed'));
  back.forEach((s) => s.emit('rejoin', { playing: true }));
  await Promise.all(ready);
  assert.equal(await tryCatch(back[1]), TOO_SOON);
  await wait(1300);
  assert.equal(await tryCatch(back[1]), 'caught');
  assert.equal(events(people[1], 'caught').length, 0);
});

test('a table saved before this change with a silent player gives them a fresh 1.5 seconds', async () => {
  const { people } = await deal(['3S', '4S 6H'], { ...REAL, turn: 1, match: { silent: [0] } });
  assert.equal(await tryCatch(people[1]), TOO_SOON);
  await wait(2300);
  assert.equal(await tryCatch(people[1]), 'caught');
});

test('bots say it for themselves, and catch only after the 1.5 seconds', async () => {
  const says = await deal(['3S 9H', '4S 6H KH'], { ...REAL, bots: [0], callSafeMs: 300, botCallChance: 1, botCallMs: () => 200, room: { frozen: { pending: { task: 'bot turn', left: 100 }, deadline: null } } });
  await until(says.people[1], 'update', saw('call'));
  const { people, at } = await downToOne(['3S 9H', '4S 6H KH', '6S QH KS'], { bots: [2], callSafeMs: 300, botCatchChance: 1 });
  const { events: [caught] } = await until(people[0], 'update', saw('caught'));
  assert.equal(caught.by, 2);
  assert.ok(Date.now() - at >= 290);
});

test('with calls turned off nobody is ever in danger', async () => {
  const { view, calls } = await downToOne(undefined, { room: { options: { call: 'off' } }, match: { options: { call: 'off' } } });
  assert.deepEqual([view.silent, calls], [[], []]);
});

test('tables are kept in the store in a form an empty call list also loads', async () => {
  const store = memoryStore();
  const old = await listen({ store });
  const me = await client(old.url, 'plain-player-key');
  me.emit('create', { nickname: 'Me', size: 3, bots: true });
  await until(me, 'update');
  await old.khabis.handOff(1000);
  const [saved] = await store.claim();
  assert.deepEqual(saved.callsLeft, []);
  assert.equal(saved.calls, undefined);
});
