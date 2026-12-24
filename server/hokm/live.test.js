import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createStats } from '../stats.js';
import { listen, client, until, wait, errors, closeAll, memoryStore } from './testing.js';

after(closeAll);
afterEach(() => assert.deepEqual(errors.splice(0), []));

async function savedCounts() {
  const saved = [];
  await createStats({ run: (fn) => fn({ query: async (sql, params) => { saved.push([sql, params]); return { rows: [] }; } }) }).flush();
  const of = (table) => saved.find(([sql]) => sql.includes(`insert into ${table}`))?.[1] ?? [[], [], []];
  const [, names, numbers] = of('site_counts');
  const [ids, matches] = of('hokm_player_matches');
  return {
    games: Object.fromEntries(names.map((name, i) => [name, numbers[i]]).filter(([name]) => name.startsWith('hokm:'))),
    players: Object.fromEntries(ids.map((id, i) => [id, matches[i]])),
  };
}

test('live tables show who sits where and never the cards', async () => {
  const { hokm, url } = await listen();
  const host = await client(url);
  host.emit('create', { nickname: 'Host', target: 3 });
  const { code } = await until(host, 'waiting');
  assert.deepEqual(hokm.live().map(({ createdAt, ...room }) => room), [{
    code, size: 2, target: 3, chaos: false, isPublic: false, status: 'waiting', scores: null, players: [{ nickname: 'Host', userId: null, isBot: false, away: false }],
  }]);
  const guest = await client(url);
  guest.emit('join', { code, nickname: 'Guest' });
  await until(guest, 'update');
  const [room] = hokm.live();
  assert.equal(room.status, 'playing');
  assert.ok(Date.now() - room.createdAt < 60000);
  assert.deepEqual(Object.keys(room.players[0]).sort(), ['away', 'isBot', 'nickname', 'userId']);

  const told = [host, guest].map((socket) => until(socket, 'closed'));
  assert.equal(hokm.closeRoomFor(code, 'An admin closed this room.'), true);
  for (const { reason } of await Promise.all(told)) assert.equal(reason, 'An admin closed this room.');
  assert.deepEqual(hokm.live(), []);
  assert.equal(hokm.closeRoomFor(code, 'again'), false);
});

test('a finished match is counted once, also for the player who is signed in', async () => {
  await savedCounts();
  const { hokm, url } = await listen({
    getUser: async () => ({ id: 'someone' }),
    loadPlayer: async (id) => ({ userId: id, name: 'Someone', termsAccepted: true }),
    turnMs: 1,
    hurryMs: 1,
    pickMs: 1,
  });
  for (const [options, kind] of [[{}, 'duel'], [{ chaos: true }, 'chaos'], [{ teams: true }, 'teams']]) {
    const socket = await client(url);
    socket.emit('create', { nickname: 'Me', bot: true, target: 3, ...options });
    await until(socket, 'update', ({ events }) => events.some((e) => e.t === 'hand' && e.matchOver), 20000);
    const over = hokm.live().find((room) => room.status === 'over');
    if (over) hokm.closeRoomFor(over.code);
    assert.deepEqual(await savedCounts(), { games: { [`hokm:${kind}`]: 1 }, players: { someone: 1 } });
  }
});

test('a table keeps its age and signed-in players through an update', async () => {
  const store = memoryStore();
  const signedIn = { getUser: async () => ({ id: 'someone' }), loadPlayer: async (id) => ({ userId: id, name: 'Someone', termsAccepted: true }) };
  const first = await listen({ store, ...signedIn });
  const socket = await client(first.url);
  socket.emit('create', { nickname: 'Me', bot: true });
  await until(socket, 'update');
  const [before] = first.hokm.live();
  await first.hokm.handOff(1000);
  const second = await listen({ store, claimEveryMs: 10, ...signedIn });
  for (let i = 0; i < 100 && second.hokm.live().length === 0; i++) await wait(20);
  const [room] = second.hokm.live();
  assert.equal(room.createdAt, before.createdAt);
  assert.equal(room.players[0].userId, 'someone');
  second.hokm.closeRoomFor(room.code);
});
