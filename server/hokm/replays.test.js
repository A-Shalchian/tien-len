import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'http';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { act, createMatch, finishPicks, randomAction, startHand, startMatch, useAbility, viewFor } from './engine.js';
import { botAction, botPower } from './bot.js';
import { newRecord, recordEvents, recordText } from './recorder.js';
import { eraseOldReplays, leaveReplays, listReplays, loadReplay, saveReplay } from './replays.js';
import { createReplayRouter } from './replay-routes.js';
import { errors, listen, client, until, memoryStore, wait, closeAll } from './testing.js';
import { readReplay } from '../../client/src/hokm/replay.js';

const pg = new PGlite();
const adapt = (db) => ({
  query: async (sql, params) => {
    const { rows, affectedRows } = await db.query(sql, params);
    return { rows, rowCount: affectedRows || rows.length };
  },
});
const db = adapt(pg);
const run = (fn) => pg.transaction((tx) => fn(adapt(tx)));
const save = (replay) => saveReplay(replay, run);
const erase = (userId) => run(async (tx) => {
  await leaveReplays(tx, userId);
  await tx.query('delete from "user" where id = $1', [userId]);
});
const code = (n) => String(n).padStart(16, 'x');
const seat = (name, userId = null, isBot = false) => ({ name, userId, isBot });
const small = { target: 3, chaos: false, scores: [3, 1], text: '{"intro":[],"hands":[]}' };

before(async () => {
  await pg.exec(`
    create table "user" (id text primary key, email text);
    create table "session" (id text primary key, "userId" text references "user"(id));
    create table "account" (id text primary key, "accountId" text, "providerId" text, "userId" text references "user"(id));
  `);
  await pg.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  for (const id of ['ana', 'ben', 'cam', 'dee', 'eve']) await db.query('insert into "user" (id) values ($1)', [id]);
});

after(closeAll);

function playMatch(players, chaos) {
  const match = createMatch(3, chaos, players);
  const record = newRecord();
  const seen = [];
  const note = (events) => {
    recordEvents(record, match, events);
    seen.push(JSON.parse(JSON.stringify({ match, turnView: match.turn === null ? null : viewFor(match, match.turn), hakem: viewFor(match, 0).hakem })));
  };
  note(startMatch(match));
  while (match.phase !== 'matchOver') {
    if (match.phase === 'handOver') note(startHand(match));
    else if (match.phase === 'pick') note(finishPicks(match));
    else {
      const power = Math.random() < 0.7 ? botPower(match) : null;
      const { id, ...choice } = power || {};
      note(power ? useAbility(match, match.turn, id, choice).events : act(match, match.turn, Math.random() < 0.5 ? randomAction(match) : botAction(match)).events);
    }
  }
  return { record, seen, match };
}

const replayOf = (record, { players, chaos }) => ({ version: 1, target: 3, chaos, players, match: JSON.parse(recordText(record)) });
const ids = (cards) => cards.map((c) => c.id).sort();

test('a recorded match read back has the same cards, score and turn after every move', () => {
  const used = new Set();
  for (const [players, chaos, rounds] of [[2, false, 15], [4, false, 15], [2, true, 60]]) {
    for (let round = 0; round < rounds; round++) {
      const { record, seen, match } = playMatch(players, chaos);
      const { steps } = readReplay(replayOf(record, match));
      assert.equal(steps.length, seen.length);
      steps.forEach(({ view, events }, i) => {
        const { match: real, turnView, hakem } = seen[i];
        for (const e of events) if (view.abilities.flat().some((a) => a.id === e.t)) used.add(e.t);
        assert.deepEqual(view.hands.map(ids), real.hands.map(ids), `hands after ${JSON.stringify(events)}`);
        for (const key of ['scores', 'phase', 'turn', 'trump', 'tricks', 'piles', 'trick', 'double', 'drawn']) assert.deepEqual(view[key], real[key], `${key} after ${JSON.stringify(events)}`);
        assert.deepEqual(view.abilities, real.abilities);
        assert.equal(view.stock, real.stock.length);
        assert.equal(view.discards, real.discards.length);
        assert.equal(view.hakem, hakem);
        if (real.phase === 'draw' && real.blind[real.turn] === 0) assert.deepEqual(view.next, turnView.next);
      });
    }
  }
  assert.equal(used.size, 10, [...used].join());
});

test('a reset hand is left out of the replay and the first draw stays in', () => {
  const match = createMatch(3, false, 4);
  const record = newRecord();
  recordEvents(record, match, startMatch(match));
  recordEvents(record, match, act(match, match.turn, { type: 'trump', suit: 'H' }).events);
  const again = startHand(match);
  again[0].reset = true;
  recordEvents(record, match, again);
  assert.equal(record.hands.length, 1);
  const { steps } = readReplay(replayOf(record, match));
  assert.equal(steps.length, 1);
  assert.deepEqual(steps[0].events.filter((e) => e.t !== 'shuffle' && e.t !== 'deal').map((e) => e.t), ['ace', 'mate']);
  assert.deepEqual(steps[0].view.hands.map(ids), match.hands.map(ids));
});

test('a replay from an unknown version is refused', () => {
  assert.throws(() => readReplay({ version: 99 }), /Refresh/);
});

test('a saved match comes back whole and small, and only its players list it', async () => {
  const { record, match } = playMatch(2, true);
  const text = recordText(record);
  assert.equal(await save({ id: code(1), seats: [seat('Ana', 'ana'), seat('Guest')], target: 3, chaos: true, scores: match.scores, text }), true);
  const { rows } = await db.query('select length(data) as bytes from hokm_replays where id = $1', [code(1)]);
  assert.ok(rows[0].bytes < 9000, `${rows[0].bytes} bytes`);
  const loaded = await loadReplay(code(1), 'ben', db);
  assert.deepEqual(loaded.match, JSON.parse(text));
  assert.equal(loaded.you, null);
  assert.equal((await loadReplay(code(1), 'ana', db)).you, 0);
  assert.deepEqual((await listReplays('ana', db)).map((r) => [r.id, r.you, r.scores]), [[code(1), 0, match.scores]]);
  assert.deepEqual(await listReplays('ben', db), []);
  assert.ok(!JSON.stringify(loaded.seats).includes('userId'));
});

test('replays go after 90 days', async () => {
  await save({ ...small, id: code(2), seats: [seat('Cam', 'cam'), seat('Guest')] });
  await db.query("update hokm_replays set played_at = now() - interval '89 days' where id = $1", [code(2)]);
  await eraseOldReplays(db);
  assert.equal((await listReplays('cam', db)).length, 1);
  await db.query("update hokm_replays set played_at = now() - interval '91 days' where id = $1", [code(2)]);
  assert.equal(await loadReplay(code(2), 'cam', db), null);
  assert.deepEqual(await listReplays('cam', db), []);
  await eraseOldReplays(db);
  assert.equal((await db.query('select count(*)::int as n from hokm_replays where id = $1', [code(2)])).rows[0].n, 0);
  assert.equal((await db.query('select count(*)::int as n from hokm_replay_players where replay_id = $1', [code(2)])).rows[0].n, 0);
});

test('deleting an account takes the name and the link out, and the replay goes with its last player', async () => {
  await save({ ...small, id: code(3), seats: [seat('Dee', 'dee'), seat('Bot', null, true), seat('Dee', null), seat('Eve', 'eve')] });
  await save({ ...small, id: code(4), seats: [seat('Dee', 'dee'), seat('Guest')] });
  await erase('dee');
  assert.deepEqual((await loadReplay(code(3), 'eve', db)).seats.map((s) => s.name), [null, 'Bot', 'Dee', 'Eve']);
  assert.equal(await loadReplay(code(4), 'eve', db), null);
  assert.equal((await listReplays('eve', db)).length, 1);
  await erase('eve');
  assert.equal(await loadReplay(code(3), 'ana', db), null);
});

test('an account deleted before the match ends leaves no name or link', async () => {
  await save({ ...small, id: code(5), seats: [seat('Gone', 'gone'), seat('Ben', 'ben')] });
  assert.deepEqual((await loadReplay(code(5), 'ben', db)).seats.map((s) => s.name), [null, 'Ben']);
  assert.equal(await save({ ...small, id: code(6), seats: [seat('Gone', 'gone'), seat('Guest')] }), false);
});

test('one account cannot fill the database', async () => {
  let saved = 0;
  for (let i = 0; i < 60; i++) saved += Number(await save({ ...small, id: code(100 + i), seats: [seat('Cam', 'cam'), seat('Guest')] }));
  assert.equal(saved, 50);
  assert.equal(await save({ ...small, id: code(200), seats: [seat('Cam', 'cam'), seat('Ben', 'ben')] }), true);
});

test('the api asks for a sign in, then the terms, and hides bad codes', async () => {
  const app = express();
  const users = { ana: { id: 'ana' }, ben: { id: 'ben' } };
  app.use('/replays', createReplayRouter({
    getUser: async (req) => users[req.headers['x-user']] ?? null,
    hasAcceptedTerms: async (id) => id === 'ana',
    load: (id, userId) => loadReplay(id, userId, db),
    list: (userId) => listReplays(userId, db),
  }));
  const http = createServer(app);
  await new Promise((resolve) => http.listen(0, resolve));
  const ask = async (path, user) => {
    const res = await fetch(`http://localhost:${http.address().port}/replays${path}`, { headers: user ? { 'x-user': user } : {} });
    return { status: res.status, body: await res.json(), cache: res.headers.get('cache-control') };
  };
  assert.equal((await ask(`/${code(1)}`)).status, 401);
  assert.equal((await ask('/')).status, 401);
  assert.equal((await ask(`/${code(1)}`, 'ben')).body.needsConsent, true);
  const good = await ask(`/${code(1)}`, 'ana');
  assert.equal(good.status, 200);
  assert.equal(good.body.version, 1);
  assert.match(good.cache, /no-store/);
  for (const bad of [code(999), 'short', '%00%00%00%00%00%00%00%00%00%00%00%00%00%00%00%00', `${code(1)}%27`]) assert.equal((await ask(`/${bad}`, 'ana')).status, 404, bad);
  assert.equal((await ask('/', 'ana')).body.length, 1);
  http.close();
});

const accounts = { ana: 'Ana Real', ben: 'Ben Real', cam: 'Cam Real' };
const people = {
  getUser: async (headers) => (accounts[headers['x-user']] ? { id: headers['x-user'] } : null),
  loadPlayer: async (id) => ({ userId: id, name: accounts[id], termsAccepted: id !== 'cam' }),
};

async function server(extra = {}) {
  const replays = [];
  const { url, hokm } = await listen({
    ...people, turnMs: 2, pickMs: 3, botThinkMs: () => 0, nextHandMs: 1, saveAgainMs: [0, 5, 5], saveReplay: async (r) => { replays.push(r); return true; }, ...extra,
  });
  return { url, hokm, replays };
}

const over = (u) => u.view.phase === 'matchOver';
const signedIn = async (url, user, id) => {
  const { io } = await import('socket.io-client');
  const socket = io(`${url}/hokm`, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { key: id, tab: id }, extraHeaders: user ? { 'x-user': user } : {} });
  await until(socket, 'connect');
  return socket;
};

test('a match with one signed in player is saved once, and only that player gets the link', async () => {
  const { url, replays } = await server();
  const a = await signedIn(url, 'ana', 'replay-ana-1');
  const b = await signedIn(url, null, 'replay-guest-1');
  a.emit('create', { nickname: 'x', target: 3 });
  const { code: table } = await until(a, 'waiting');
  const links = [until(a, 'replay', () => true, 30000), until(b, 'replay', () => true, 30000)];
  const done = [until(a, 'update', over, 30000), until(b, 'update', over, 30000)];
  b.emit('join', { code: table, nickname: 'Guest' });
  const [forA, forB] = await Promise.all(done);
  assert.deepEqual([forA.signedIn, forB.signedIn], [true, false]);
  const [linkA, linkB] = await Promise.all(links);
  assert.equal(replays.length, 1);
  assert.match(linkA.id, /^[\w-]{16}$/);
  assert.equal(linkA.id, replays[0].id);
  assert.equal(linkB.id, null);
  assert.deepEqual(replays[0].seats, [{ name: 'Ana Real', isBot: false, userId: 'ana' }, { name: 'Guest', isBot: false, userId: null }]);
  const { steps } = readReplay({ version: 1, target: 3, chaos: false, players: 2, match: JSON.parse(replays[0].text) });
  assert.deepEqual(steps.at(-1).view.scores, forA.view.scores);
  a.disconnect();
  const back = await signedIn(url, 'ana', 'replay-ana-1');
  const again = until(back, 'update');
  back.emit('rejoin', {});
  assert.equal((await again).replay, linkA.id);
});

test('nothing is saved for guests, or for an account that has not accepted the terms', async () => {
  const { url, replays } = await server();
  const guest = await signedIn(url, null, 'replay-guest-2');
  const cam = await signedIn(url, 'cam', 'replay-cam-2');
  const done = [guest, cam].map((s) => until(s, 'update', over, 30000));
  for (const s of [guest, cam]) s.emit('create', { nickname: 'x', target: 3, bot: true, chaos: true });
  await Promise.all(done);
  await wait(30);
  assert.equal(replays.length, 0);
});

test('a guest who signs in during the match keeps the replay', async () => {
  const { url, replays } = await server({ turnMs: 15 });
  const guest = await signedIn(url, null, 'replay-late-3');
  guest.emit('create', { nickname: 'Late', target: 3, bot: true });
  await until(guest, 'update');
  guest.disconnect();
  const back = await signedIn(url, 'ben', 'replay-late-3');
  const link = until(back, 'replay', () => true, 40000);
  back.emit('rejoin', {});
  await link;
  assert.equal(replays[0].seats[0].userId, 'ben');
});

test('a match that moves to a new server keeps its earlier part', async () => {
  const store = memoryStore();
  const first = await server({ store, turnMs: 5 });
  const ana = await signedIn(first.url, 'ana', 'replay-move-4');
  ana.emit('create', { nickname: 'x', target: 3, chaos: true, bot: true });
  await until(ana, 'update', (u) => u.view.phase === 'handOver', 30000);
  await wait(20);
  await first.hokm.handOff(1000);
  const second = await server({ store, claimEveryMs: 10, turnMs: 5 });
  const back = await signedIn(second.url, 'ana', 'replay-move-4');
  const link = until(back, 'replay', () => true, 40000);
  const end = until(back, 'update', over, 40000);
  back.emit('rejoin', { playing: true });
  const last = await end;
  await link;
  const { steps } = readReplay({ version: 1, target: 3, chaos: true, players: 2, match: JSON.parse(second.replays[0].text) });
  assert.equal(steps[0].events[1].t, 'ace');
  assert.ok(steps.at(-1).hand >= 1);
  assert.deepEqual(steps.at(-1).view.scores, last.view.scores);
  assert.equal(first.replays.length, 0);
});

test('a save that fails is tried again, and the server waits for it before it stops', async () => {
  let tries = 0;
  const kept = [];
  const { url, hokm } = await server({ store: memoryStore(), saveReplay: async (r) => { if (tries++ < 2) throw new Error('asleep'); await wait(20); kept.push(r); return true; }, saveAgainMs: [0, 30, 30] });
  const ana = await signedIn(url, 'ana', 'replay-again-5');
  const end = until(ana, 'update', over, 30000);
  ana.emit('create', { nickname: 'x', target: 3, bot: true });
  await end;
  await hokm.handOff(1000);
  assert.equal(kept.length, 1);
  assert.equal(errors.splice(0).filter((e) => e.startsWith('save replay')).length, 2);
});

test('no server error happened along the way', () => {
  assert.deepEqual(errors, []);
});
