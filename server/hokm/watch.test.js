import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { act, createMatch, finishPicks, startHand, startMatch, useAbility } from './engine.js';
import { botAction, botPower } from './bot.js';
import { eventsForWatchers, viewForWatchers } from './watch.js';
import { client, closeAll, errors, listen, memoryStore, until, wait } from './testing.js';

after(closeAll);

const cardsIn = (value) => new Set([...JSON.stringify(value).matchAll(/"((?:10|[2-9JQKA])[SHCD])"/g)].map(([, id]) => id));
const VIEW = ['abilities', 'chaos', 'counts', 'discards', 'double', 'hakem', 'phase', 'piles', 'result', 'scores', 'stock', 'target', 'trick', 'tricks', 'trump', 'turn', 'you'];
const POWERS = ['swap', 'rescue', 'spy', 'fog', 'hurry', 'foresee', 'blind', 'chain', 'reroll', 'double'];

function playMatch(players, chaos, onStep) {
  const match = createMatch(3, chaos, players);
  onStep(match, startMatch(match));
  while (match.phase !== 'matchOver') {
    if (match.phase === 'handOver') onStep(match, startHand(match));
    else if (match.phase === 'pick') onStep(match, finishPicks(match));
    else {
      const power = Math.random() < 0.8 ? botPower(match) : null;
      const { id, ...choice } = power || {};
      onStep(match, power ? useAbility(match, match.turn, id, choice).events : act(match, match.turn, botAction(match)).events);
    }
  }
}

test('watchers only get cards that lie face up on the table, over random matches of every kind', () => {
  const cast = new Set();
  let checked = 0;
  for (let round = 0; round < 40; round++) {
    for (const [players, chaos] of [[2, false], [2, true], [4, false]]) {
      let open = new Set();
      let used = [];
      playMatch(players, chaos, (match, events) => {
        const shown = { view: viewForWatchers(match), events: eventsForWatchers(match, events) };
        const before = open;
        if (events.some((e) => e.t === 'deal')) {
          open = new Set();
          used = [];
        }
        for (const e of events) {
          if (e.t === 'play') open.add(e.card.id);
          if (POWERS.includes(e.t)) used.push(`${e.p}${e.t}`);
          if (POWERS.includes(e.t)) cast.add(e.t);
        }
        const faceUp = new Set([...open, ...cardsIn(events.filter((e) => e.t === 'ace' || e.t === 'mate')), ...(match.result ? cardsIn(match.hands) : [])]);
        for (const id of cardsIn(shown)) assert.ok(faceUp.has(id), `${id} was sent after ${events.map((e) => e.t)} with ${before.size} cards played`);
        assert.deepEqual(Object.keys(shown.view).sort(), [...VIEW, ...(match.result ? ['hands'] : [])].sort());
        if (!match.result) assert.deepEqual(shown.view.abilities.flatMap((own, p) => own.map((a) => `${p}${a.id}`)).sort(), [...used].sort());
        assert.deepEqual(shown.view.counts, match.hands.map((h) => h.length));
        checked += 1;
      });
    }
  }
  assert.deepEqual([...cast].sort(), [...POWERS].sort());
  assert.ok(checked > 5000);
});

test('hands open for watchers when the hand ends, and close again at the next deal', () => {
  playMatch(2, false, (match, events) => {
    const [view, shown] = [viewForWatchers(match), eventsForWatchers(match, events)];
    assert.equal('hands' in view, Boolean(match.result));
    const end = shown.find((e) => e.t === 'hand');
    if (end) assert.deepEqual(end.hands, match.hands);
    for (const e of shown) if (e.t === 'deal') assert.deepEqual(e.hands, [null, null]);
  });
});

const screen = (url) => client(url, undefined, { key: null, tab: null });

async function table(url, options = {}) {
  const host = await client(url);
  host.emit('create', { nickname: 'Ana', target: 3, bot: true, ...options });
  const { code } = await until(host, 'update');
  return { host, code };
}

async function watch(url, code) {
  const tv = await screen(url);
  tv.seen = [];
  tv.onAny((event, data) => tv.seen.push([event, data]));
  tv.emit('watch', { code });
  return { tv, first: await until(tv, 'watch') };
}

test('a screen sees the table wait, start, play and go on to the next match', async () => {
  const { url } = await listen({ turnMs: 1, hurryMs: 1, pickMs: 1 });
  const host = await client(url);
  host.emit('create', { nickname: 'Ana', target: 3 });
  const { code } = await until(host, 'waiting');
  const { tv, first } = await watch(url, code.toLowerCase());
  assert.equal(first.code, code);
  assert.equal(first.view, undefined);
  assert.deepEqual(first.seats.map((s) => s.name), ['Ana']);
  const started = until(tv, 'watch', (d) => d.view);
  const guest = await client(url);
  guest.emit('join', { code, nickname: 'Ben' });
  assert.equal((await started).events[0].t, 'shuffle');
  const over = await until(tv, 'watch', (d) => d.view?.phase === 'matchOver', 20000);
  assert.equal(over.view.hands.length, 2);
  const again = until(tv, 'watch', (d) => d.view.phase !== 'matchOver');
  for (const socket of [host, guest]) socket.emit('ready');
  assert.deepEqual((await again).view.scores, [0, 0]);
  assert.ok(!JSON.stringify(tv.seen).includes('-key'));
});

test('a screen cannot play, chat, pause, vote or react, and does not hear the chat', async () => {
  const { url, hokm } = await listen({ turnMs: 60000 });
  const host = await client(url);
  host.emit('create', { nickname: 'Ana' });
  const { code } = await until(host, 'waiting');
  const guest = await client(url);
  guest.emit('join', { code, nickname: 'Ben' });
  await until(guest, 'update');
  const { tv } = await watch(url, code);
  const heard = [];
  for (const socket of [host, guest]) socket.onAny((event) => heard.push(event));
  for (const [event, data] of [['act', { type: 'trump', suit: 'H' }], ['ready'], ['pick', { ids: [] }], ['ability', { id: 'fog' }], ['pause'], ['resume'], ['reset'], ['deck', { deck: 'classic' }], ['emote', { id: '😂' }], ['chat', { text: 'hi', ref: 'reference-1' }], ['tv', { off: true }], ['start'], ['leave']]) tv.emit(event, data ?? {});
  await wait(80);
  assert.deepEqual(heard.filter((event) => event !== 'tv'), []);
  assert.equal(hokm.live()[0].players.length, 2);

  tv.emit('watch', { code });
  await until(tv, 'watch');
  host.emit('chat', { text: 'secret plan', ref: 'reference-2' });
  await until(guest, 'chat');
  const reacted = until(tv, 'emote');
  host.emit('emote', { id: '😂' });
  assert.equal((await reacted).id, '😂');
  assert.ok(!JSON.stringify(tv.seen).includes('secret plan'));
});

test('players see how many screens watch, can turn watching off, and on again', async () => {
  const { url } = await listen();
  const { host, code } = await table(url);
  const counted = until(host, 'tv');
  const { tv } = await watch(url, code);
  assert.deepEqual(await counted, { count: 1, off: false });
  const gone = until(tv, 'watch-over');
  const told = until(host, 'tv', (d) => d.off);
  host.emit('tv', { off: true });
  assert.match((await gone).reason, /Watching is turned off/);
  assert.equal((await told).count, 0);
  const seen = tv.seen.length;
  host.emit('emote', { id: '😂' });
  await until(host, 'emote');
  tv.emit('watch', { code });
  assert.match((await until(tv, 'watch-over')).reason, /Watching is turned off/);
  assert.ok(tv.seen.slice(seen).every(([event]) => event === 'watch-over'));
  const back = until(host, 'tv');
  host.emit('tv', { off: false });
  assert.equal((await back).off, false);
  tv.emit('watch', { code });
  assert.equal((await until(tv, 'watch')).code, code);
  const left = until(host, 'tv', (d) => d.count === 0);
  tv.disconnect();
  assert.equal((await left).count, 0);
});

test('a table takes 10 screens, and one more is turned away', async () => {
  const { url } = await listen();
  const { code } = await table(url);
  const screens = await Promise.all(Array.from({ length: 10 }, () => watch(url, code)));
  assert.equal(screens.length, 10);
  const extra = await screen(url);
  extra.emit('watch', { code });
  assert.match((await until(extra, 'watch-over')).reason, /10 screens/);
  const free = until(screens[0].tv, 'disconnect');
  screens[0].tv.disconnect();
  await free;
  await wait(30);
  extra.emit('watch', { code });
  assert.equal((await until(extra, 'watch')).code, code);
});

test('screens do not keep an empty table open', async () => {
  const { url, hokm } = await listen({ emptyRoomMs: 30, botTakeoverMs: 10 });
  const { host, code } = await table(url);
  const { tv } = await watch(url, code);
  const over = until(tv, 'watch-over');
  host.disconnect();
  assert.match((await over).reason, /closed/);
  assert.deepEqual(hokm.live(), []);
});

test('guessing table codes from a screen runs into the same limit as joining', async () => {
  const { url } = await listen({ limits: { events: 1e6, rooms: 1e6, addressRooms: 1e6, wrongCodes: 3, wrongCodeWindowMs: 60000, connections: 1e6 } });
  const tv = await screen(url);
  const { code } = await table(url);
  for (let i = 0; i < 3; i++) {
    tv.emit('watch', { code: '????' });
    assert.match((await until(tv, 'watch-over')).reason, /not found|exist/i);
  }
  tv.emit('watch', { code });
  assert.doesNotMatch((await until(tv, 'watch-over')).reason, /not found|exist/i);
});

test('a screen finds its table again after a server update, and watching stays off if it was off', async () => {
  const store = memoryStore();
  const first = await listen({ store });
  const [on, off] = [await table(first.url), await table(first.url)];
  off.host.emit('tv', { off: true });
  await until(off.host, 'tv');
  await watch(first.url, on.code);
  const second = await listen({ store, claimEveryMs: 20 });
  const [tv, other] = [await screen(second.url), await screen(second.url)];
  const found = until(tv, 'watch');
  const refused = until(other, 'watch-over');
  tv.emit('watch', { code: on.code });
  other.emit('watch', { code: off.code });
  await wait(60);
  await first.hokm.handOff(1000);
  assert.equal((await found).code, on.code);
  assert.match((await refused).reason, /Watching is turned off/);
});

test('nothing went wrong on the server', () => assert.deepEqual(errors, []));

test('a screen follows the look of whoever opened the table and nobody else', async () => {
  const { url } = await listen();
  const host = await client(url);
  host.emit('create', { nickname: 'Ana', target: 3 });
  const { code } = await until(host, 'waiting');
  const guest = await client(url);
  const started = until(host, 'update');
  guest.emit('join', { code, nickname: 'Ben' });
  await started;
  const { tv } = await watch(url, code);
  guest.emit('deck', { deck: 'neon' });
  await wait(60);
  const changed = until(tv, 'deck');
  host.emit('deck', { deck: 'classic' });
  assert.deepEqual(await changed, { deck: 'classic' });
});
