import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDeck, createMatch, startMatch, startHand, act, randomAction, legalCards, viewFor, eventFor, teamOf, restoreMatch,
} from './engine.js';
import { botAction } from './bot.js';
import { errors, listen, client, until, memoryStore, wait, closeAll } from './testing.js';

after(closeAll);

const SEATS = [0, 1, 2, 3];
const card = (id) => ({ id, rank: id.slice(0, -1), suit: id.slice(-1) });
const ids = (cards) => cards.map((c) => c.id).sort();
const rigged = (list) => [...list.map(card), ...createDeck().filter((c) => !list.includes(c.id))];
const spread = (hands, first) => hands[0].flatMap((_, i) => SEATS.map((k) => hands[(first + k) % 4][i]));

function teamMatch(hakem = 0) {
  const match = createMatch(7, false, 4);
  match.hakem = hakem;
  return match;
}

test('four seats: the first ace makes hakem, who names hokm from 5 cards, then everyone holds 13', () => {
  const match = createMatch(7, false, 4);
  const events = startMatch(match, rigged(['2S', '3S', 'AH']), 1);
  assert.equal(events.find((e) => e.t === 'ace').hakem, 3);
  assert.deepEqual([match.hakem, match.turn, match.phase], [3, 3, 'trump']);
  assert.deepEqual(match.hands.map((h) => h.length), [5, 5, 5, 5]);
  const opening = match.hands.map(ids);
  const { events: [named, rest] } = act(match, 3, { type: 'trump', suit: 'H' });
  assert.deepEqual([named.t, rest.t], ['trump', 'rest']);
  assert.deepEqual([match.phase, match.turn, match.stock.length], ['play', 3, 0]);
  assert.deepEqual(match.hands.map((h) => h.length), [13, 13, 13, 13]);
  assert.equal(new Set(match.hands.flat().map((c) => c.id)).size, 52);
  opening.forEach((five, p) => assert.ok(five.every((id) => match.hands[p].some((c) => c.id === id))));
});

test('the draw goes on without hakem, and the next ace is the partner, seated opposite', () => {
  const drawn = (others, last) => startMatch(createMatch(7, false, 4), rigged(['2S', 'AH', ...others, last]), 0).find((e) => e.t === 'mate');
  const second = drawn([], 'AS');
  assert.deepEqual([second.hakem, second.mate, second.from], [1, 3, [0, 1, 3, 2]]);
  assert.deepEqual(second.cards.map((c) => c.id), ['AS']);
  assert.deepEqual(drawn(['3S'], 'AS').from, [0, 1, 2, 3]);
  assert.deepEqual(drawn(['3S', '4S'], 'AS').from, [3, 1, 2, 0]);
  assert.deepEqual(drawn(['3S', '4S', '5S'], 'AS').from, [0, 1, 3, 2]);
});

test('over many draws hakem never draws the partner card and every seat can be the partner', () => {
  const found = [0, 0, 0, 0];
  for (let i = 0; i < 2000; i++) {
    const match = createMatch(7, false, 4);
    const events = startMatch(match);
    assert.deepEqual(events.slice(0, 3).map((e) => e.t), ['shuffle', 'ace', 'mate']);
    const [, ace, { hakem, mate, cards, from }] = events;
    const seen = [...ace.cards, ...cards].map((c) => c.id);
    assert.equal(new Set(seen).size, seen.length);
    assert.equal(seen.filter((id) => id.startsWith('A')).length, 2);
    assert.equal(cards.at(-1).rank, 'A');
    assert.deepEqual([...from].sort(), SEATS);
    assert.deepEqual([ace.hakem, match.hakem, from[hakem], mate], [hakem, hakem, hakem, (hakem + 2) % 4]);
    assert.notEqual(from[mate], hakem);
    const inDraw = [1, 2, 3].map((k) => (hakem + k) % 4);
    assert.equal(from[mate], inDraw[(cards.length - 1) % 3]);
    found[(from[mate] - hakem + 4) % 4]++;
  }
  assert.equal(found[0], 0);
  assert.ok(Math.min(...found.slice(1)) > 400, found.join());
});

test('a weak first 5 cards at any seat is dealt again', () => {
  const strong = [['AS', '2S', '3S', '4S', '5S'], ['AH', '2H', '3H', '4H', '5H'], ['AC', '2C', '3C', '4C', '5C'], ['AD', '2D', '3D', '4D', '5D']];
  for (const p of SEATS) {
    const weak = strong.map((hand, q) => (q === p ? ['6S', '7S', '8S', '9S', '10S'] : hand));
    const match = teamMatch(2);
    const events = startHand(match, rigged(spread(weak, 2)), () => rigged(spread(strong, 2)));
    assert.deepEqual(events.map((e) => e.weak), [undefined, undefined, [p], undefined]);
    assert.deepEqual(match.hands.map(ids), strong.map((hand) => ids(hand.map(card))));
  }
});

test('the best of four cards takes the trick for its side and leads next', () => {
  const match = teamMatch(1);
  Object.assign(match, {
    phase: 'play', turn: 1, trump: 'H',
    hands: [[card('3S'), card('4C')], [card('9S'), card('5C')], [card('KS'), card('2H')], [card('QS'), card('6C')]],
  });
  act(match, 1, { type: 'play', id: '9S' });
  assert.match(act(match, 2, { type: 'play', id: '2H' }).error, /follow suit/);
  assert.match(act(match, 3, { type: 'play', id: 'QS' }).error, /turn/);
  act(match, 2, { type: 'play', id: 'KS' });
  act(match, 3, { type: 'play', id: 'QS' });
  const { events } = act(match, 0, { type: 'play', id: '3S' });
  assert.deepEqual(events[1], { t: 'trick', winner: 2, cut: false, tricks: [1, 0] });
  assert.equal(match.turn, 2);
  act(match, 2, { type: 'play', id: '2H' });
  act(match, 3, { type: 'play', id: '6C' });
  act(match, 0, { type: 'play', id: '4C' });
  const last = act(match, 1, { type: 'play', id: '5C' });
  assert.deepEqual(last.events[1].tricks, [2, 0]);
});

test('hakem stays while their side wins, else the next seat is hakem, and a kot is worth 2', () => {
  const finish = (hakem, winner, lost) => {
    const match = teamMatch(hakem);
    const tricks = [lost, lost];
    tricks[teamOf(winner)] = 6;
    Object.assign(match, { phase: 'play', turn: winner, trump: 'H', tricks, hands: SEATS.map((p) => [card(p === winner ? 'AS' : `${p + 2}S`)]) });
    for (let i = 0; i < 4; i++) act(match, match.turn, { type: 'play', id: match.hands[match.turn][0].id });
    return match;
  };
  assert.deepEqual([finish(0, 2, 3).hakem, finish(0, 2, 3).scores], [0, [1, 0]]);
  assert.deepEqual([finish(2, 0, 0).hakem, finish(2, 0, 0).scores], [2, [2, 0]]);
  assert.deepEqual([finish(0, 1, 3).hakem, finish(3, 0, 3).hakem], [1, 0]);
  assert.deepEqual([finish(1, 2, 0).hakem, finish(1, 2, 0).scores], [2, [2, 0]]);
});

test('no seat is ever sent a card it should not see, partner included', () => {
  for (let round = 0; round < 40; round++) {
    const match = createMatch(3, false, 4);
    const played = new Set();
    let events = startMatch(match);
    let steps = 0;
    while (match.phase !== 'matchOver') {
      for (const e of events) {
        if (e.t === 'shuffle') played.clear();
        if (e.t === 'play') played.add(e.card.id);
      }
      for (const viewer of SEATS) {
        const shown = events.filter((e) => !['ace', 'mate'].includes(e.t)).map((e) => eventFor(e, viewer));
        const seen = JSON.stringify([viewFor(match, viewer), shown]);
        const deals = events.filter((e) => e.t === 'deal');
        const own = match.phase === 'trump' && viewer !== match.hakem ? [] : [match.hands[viewer], ...deals.map((e) => e.hands[viewer])].flat();
        const allowed = new Set([...played, ...own.map((c) => c.id)]);
        for (const [, id] of seen.matchAll(/"id":"([^"]+)"/g)) assert.ok(allowed.has(id) || /^down\d$/.test(id), `seat ${viewer} saw ${id}`);
      }
      if (match.phase === 'handOver') events = startHand(match);
      else ({ events } = act(match, match.turn, match.turn % 2 ? randomAction(match) : botAction(match)));
      assert.ok(events && steps++ < 2000);
    }
    assert.ok(Math.max(...match.scores) >= 3);
  }
});

test('the bot keeps its good cards when its partner already has the trick', () => {
  const match = teamMatch(0);
  Object.assign(match, {
    phase: 'play', turn: 2, trump: 'H', trick: [{ p: 0, card: card('AS') }, { p: 1, card: card('4S') }],
    hands: [[], [], [card('KS'), card('2S')], [card('5S')]],
  });
  assert.equal(botAction(match).id, '2S');
  Object.assign(match, { hands: [[], [], [card('5H'), card('KD'), card('3C')], [card('5S')]] });
  assert.equal(botAction(match).id, '3C');
});

test('two bots together beat two random players in most hands', () => {
  const wins = [0, 0];
  for (let i = 0; i < 400; i++) {
    const match = teamMatch(i % 4);
    startHand(match);
    while (match.turn !== null) assert.equal(act(match, match.turn, teamOf(match.turn) === 0 ? botAction(match) : randomAction(match)).error, undefined);
    wins[match.result.winner]++;
  }
  assert.ok(wins[0] > 300, `${wins[0]} of 400`);
});

async function friends(target, names = ['Ana', 'Ben', 'Cy', 'Dee']) {
  const players = await Promise.all(names.map(() => client(target)));
  players[0].emit('create', { nickname: names[0], teams: true, target: 3, chaos: true });
  const { code } = await until(players[0], 'waiting');
  for (let i = 1; i < players.length; i++) {
    const seated = until(players[0], 'waiting', (w) => w.seats.length === i + 1);
    players[i].emit('join', { code, nickname: names[i] });
    await seated;
  }
  return { players, code };
}

async function begin(target, names = ['Ana', 'Ben', 'Cy', 'Dee']) {
  const { players, code } = await friends(target, names);
  const started = players.map((s) => until(s, 'update'));
  players[0].emit('start');
  const states = await Promise.all(started);
  const seats = [];
  states.forEach((state, i) => {
    assert.equal(state.seats[state.view.you].name, names[i]);
    seats[state.view.you] = { socket: players[i], state };
  });
  return { players, code, states, seats };
}

const leaks = (seats, update, you) => {
  const text = JSON.stringify({ ...update, events: update.events.filter((e) => !['ace', 'mate'].includes(e.t)) });
  return seats.flatMap((s, p) => (p === you ? [] : s.state.view.hand)).filter((c) => c.rank && text.includes(`"${c.id}"`));
};

test('the cards pick the teams: the host starts, everyone keeps their own seat, partners sit opposite', async () => {
  const { url } = await listen();
  const { players: [ana, ben, cy, dee], code } = await friends(url);
  const early = [];
  ana.on('update', (u) => early.push(u));
  ben.emit('side');
  ben.emit('start');
  await wait(60);
  assert.equal(early.length, 0);
  const started = [ana, ben, cy, dee].map((s) => until(s, 'update'));
  ana.emit('start');
  const views = await Promise.all(started);
  const joined = ['Ana', 'Ben', 'Cy', 'Dee'];
  const { hakem, mate, from } = views[0].events.find((e) => e.t === 'mate');
  assert.deepEqual(views[0].seats.map((s) => s.name), from.map((p) => joined[p]));
  assert.deepEqual(views.map((u) => u.seats[u.view.you].name), joined);
  assert.equal(new Set(views.map((u) => u.view.you)).size, 4);
  assert.equal(teamOf(hakem), teamOf(mate));
  for (const u of views) {
    assert.deepEqual([u.events.find((e) => e.t === 'mate').from, u.view.hakem], [from, hakem]);
    assert.ok(u.view.hand.every((c) => Boolean(c.rank) === (u.view.you === hakem)));
  }
  assert.equal(views[0].view.chaos, false);
  const fifth = await client(url);
  fifth.emit('join', { code });
  assert.equal((await until(fifth, 'problem')).error, 'Room is full');
  assert.deepEqual(errors, []);
});

test('bots fill the empty seats and take part in the draw', async () => {
  const { url } = await listen({ turnMs: 10 });
  const partners = new Set();
  for (let i = 0; i < 25; i++) {
    const solo = await client(url);
    const started = until(solo, 'update');
    solo.emit('create', { nickname: 'Solo', teams: true, bot: true, target: 3 });
    const { seats, view, events } = await started;
    assert.deepEqual([seats[view.you].name, seats.filter((s) => s.isBot).length], ['Solo', 3]);
    assert.equal(new Set(seats.map((s) => s.name)).size, 4);
    partners.add(events.find((e) => e.t === 'mate').from[(view.you + 2) % 4]);
    if (i === 24) assert.equal(Math.max(...(await until(solo, 'update', (u) => u.view.result)).view.tricks), 7);
    solo.emit('leave');
  }
  assert.ok(partners.size > 1);
  const { states } = await begin(url, ['Ana', 'Ben']);
  assert.equal(states[0].seats.filter((s) => s.isBot).length, 2);
});

test('play again draws hakem and teams again, and seats, hands and chat stay with their person', async () => {
  const names = ['Ana', 'Ben', 'Cy', 'Dee'];
  let moved = 0;
  for (let round = 0; round < 8 && moved < 1; round++) {
    const { url, hokm } = await listen({ turnMs: 3, limits: { events: 1e6, rooms: 1e6, addressRooms: 1e6, wrongCodes: 1e6, connections: 1e6 } });
    const { players } = await begin(url);
    const ends = players.map((s) => until(s, 'update', (u) => u.view.phase === 'matchOver', 20000));
    const heard = players.map((s) => until(s, 'chat', (m) => m.text === 'from Dee'));
    for (const [i, s] of players.entries()) s.emit('chat', { text: `from ${names[i]}` });
    await Promise.all([...ends, ...heard]);
    const again = players.map((s) => until(s, 'update', (u) => u.events.some((e) => e.t === 'mate')));
    const next = players.map((s) => until(s, 'update', (u) => u.events.some((e) => e.t === 'rest')));
    players.forEach((s) => s.emit('ready'));
    const states = await Promise.all(again);
    const { from, hakem } = states[0].events.find((e) => e.t === 'mate');
    if (from.some((seat, p) => seat !== p)) moved++;
    states.forEach((u, i) => {
      assert.equal(u.seats[u.view.you].name, names[i]);
      assert.deepEqual([u.view.scores, u.view.hakem], [[0, 0], hakem]);
      assert.deepEqual(u.chat.map((m) => m.text), u.chat.map((m) => `from ${u.seats[m.p].name}`));
      assert.equal(u.chat.length, 4);
    });
    const hands = await Promise.all(next);
    assert.equal(new Set(hands.flatMap((u) => u.view.hand.map((c) => c.id))).size, 52);
    players.forEach((s) => s.disconnect());
    await hokm.drain(0);
  }
  assert.ok(moved > 0);
  assert.deepEqual(errors, []);
});

test('leaving, dropping out or an update in the middle of the draw keeps every person in their seat', async () => {
  const store = memoryStore();
  const slow = { store, claimEveryMs: 20, animationMs: () => 20000 };
  const old = await listen(slow);
  const { players: [ana, ben, cy, dee], states } = await begin(old.url);
  const left = until(ana, 'seats', (d) => d.seats.some((s) => s.away));
  dee.emit('leave');
  assert.deepEqual((await left).seats.filter((s) => s.away).map((s) => s.name), ['Dee']);
  ben.disconnect();
  await old.hokm.handOff(1000);
  const fresh = await listen(slow);
  for (const [i, socket] of [ana, ben, cy].entries()) {
    const back = await client(fresh.url, socket.auth.key);
    const update = until(back, 'update');
    back.emit('rejoin', { playing: true });
    const { view, seats, events } = await update;
    assert.deepEqual([view.you, seats[view.you].name, view.hand, events], [states[i].view.you, ['Ana', 'Ben', 'Cy'][i], states[i].view.hand, []]);
  }
  assert.deepEqual(errors, []);
});

test('no seat is sent another hand at the start, on the way back in or after an update', async () => {
  const store = memoryStore();
  const old = await listen({ store, claimEveryMs: 20 });
  const { seats, code } = await begin(old.url);
  const { hakem } = seats[0].state.view;
  for (const [p, { state }] of seats.entries()) assert.ok(state.view.hand.every((c) => Boolean(c.rank) === (p === hakem)));
  const dealt = seats.map((s) => until(s.socket, 'update'));
  seats[hakem].socket.emit('act', { type: 'trump', suit: 'H' });
  (await Promise.all(dealt)).forEach((state, p) => { seats[p].state = state; });
  assert.equal(new Set(seats.flatMap((s) => s.state.view.hand.map((c) => c.id))).size, 52);
  seats.forEach(({ state }, p) => assert.deepEqual(leaks(seats, state, p), []));

  const back = async (target, p) => {
    const socket = await client(target, seats[p].socket.auth.key);
    const update = until(socket, 'update');
    socket.emit('rejoin', { playing: true });
    const state = await update;
    assert.deepEqual([state.code, state.view.you], [code, p]);
    assert.deepEqual(state.view.hand, seats[p].state.view.hand);
    assert.deepEqual(leaks(seats, state, p), []);
    return socket;
  };
  for (const p of SEATS) {
    seats[p].socket.disconnect();
    seats[p].socket = await back(old.url, p);
  }
  const fresh = await listen({ store, claimEveryMs: 20, resumeMs: 0 });
  await old.hokm.handOff(1000);
  for (const p of SEATS) seats[p].socket = await back(fresh.url, p);
  const { legal } = seats[hakem].state.view;
  const next = until(seats[(hakem + 1) % 4].socket, 'update', (u) => u.events[0]?.t === 'play');
  seats[hakem].socket.emit('act', { type: 'play', id: legal[0] });
  assert.equal((await next).view.turn, (hakem + 1) % 4);
  assert.deepEqual(errors, []);
});

test('a waiting table saved with sides opens, and the cards pick the teams there too', async () => {
  const store = memoryStore();
  const { save } = store;
  store.save = (tables) => save(tables.map((room) => ({ ...room, seats: room.seats.map((seat) => ({ ...seat, side: 1 })) })));
  const old = await listen({ store, claimEveryMs: 20 });
  const { players: [ana, ben, cy] } = await friends(old.url, ['Ana', 'Ben', 'Cy']);
  const fresh = await listen({ store, claimEveryMs: 20 });
  await old.hokm.handOff(1000);
  const a = await client(fresh.url, ana.auth.key);
  a.emit('rejoin', {});
  await until(a, 'waiting');
  const b = await client(fresh.url, ben.auth.key);
  const c = await client(fresh.url, cy.auth.key);
  const all = until(a, 'waiting', (w) => w.seats.every((s) => !s.away));
  b.emit('rejoin', {});
  c.emit('rejoin', {});
  assert.deepEqual((await all).seats.map((s) => s.name), ['Ana', 'Ben', 'Cy']);
  const started = [a, b, c].map((s) => until(s, 'update'));
  a.emit('start');
  assert.deepEqual((await Promise.all(started)).map((u) => u.seats[u.view.you].name), ['Ana', 'Ben', 'Cy']);
});

test('when one player leaves, a bot takes the seat and the other three play on', async () => {
  const { url } = await listen({ turnMs: 15 });
  const { players, states } = await begin(url);
  const over = players.slice(1).map((s) => until(s, 'update', (u) => u.view.result));
  players[1].on('closed', () => assert.fail('the table closed'));
  players[0].emit('leave');
  const [state] = await Promise.all(over);
  assert.equal(state.seats[states[0].view.you].away, true);
  assert.equal(Math.max(...state.view.tricks), 7);
});

test('a reset needs every person at the table, and one no is enough to stop it', async () => {
  const { url } = await listen({ resumeMs: 0, askAgainMs: 0 });
  const { players: [ana, ben, cy, dee], states } = await begin(url);
  const [a, b, c] = states.map((u) => u.view.you);
  const updates = [];
  ana.on('update', (u) => updates.push(u));
  let asked = until(dee, 'paused');
  ana.emit('reset');
  assert.deepEqual((await asked).agreed, [a]);
  const second = until(dee, 'agreed', (v) => v.agreed.length === 3);
  ben.emit('reset', { agree: true });
  ben.emit('reset', { agree: true });
  cy.emit('reset', { agree: true });
  assert.deepEqual((await second).agreed, [a, b, c]);
  assert.equal(updates.length, 0);
  const no = until(ana, 'resumed');
  dee.emit('resume');
  await no;
  assert.equal(updates.length, 0);
  asked = until(dee, 'paused');
  ben.emit('reset');
  await asked;
  const dealt = until(ana, 'update');
  for (const s of [ana, cy, dee]) s.emit('reset', { agree: true });
  assert.equal((await dealt).events[0].reset, true);
});

test('chat, emotes, the deck and the pause reach all four, and chat stays with bots at the table', async () => {
  const { url } = await listen({ resumeMs: 0 });
  const { players, states } = await begin(url);
  for (const [event, data] of [['chat', { text: 'hi' }], ['emote', { id: '😂' }], ['deck', { deck: 'neon' }]]) {
    const heard = players.map((s) => until(s, event));
    players[2].emit(event, data);
    await Promise.all(heard);
  }
  const paused = players.map((s) => until(s, 'paused'));
  players[3].emit('pause');
  assert.deepEqual((await Promise.all(paused)).map((x) => x.by), SEATS.map(() => states[3].view.you));
  const { players: [ana, ben], states: [first] } = await begin(url, ['Ana', 'Ben']);
  const heard = until(ben, 'chat');
  ana.emit('chat', { text: 'only us and bots' });
  assert.equal((await heard).p, first.view.you);
});

test('a 1 vs 1 table saved before 2 vs 2 existed opens and plays on', async () => {
  const store = memoryStore();
  const { save } = store;
  const only = (from, keys) => Object.fromEntries(keys.map((key) => [key, from[key]]));
  store.save = (tables) => save(tables.map((room) => ({
    ...only(room, ['code', 'target', 'chaos', 'deck', 'budget', 'paused', 'frozen', 'chat']),
    match: only(room.match, ['target', 'chaos', 'scores', 'hakem', 'phase', 'turn', 'hands', 'stock', 'discards', 'drawn', 'trump', 'trick', 'tricks', 'abilities', 'hurry', 'fog', 'result']),
    seats: room.seats.map((seat) => only(seat, ['name', 'key', 'tab', 'isBot', 'left', 'autoplay', 'ready'])),
  })));
  const old = await listen({ store, claimEveryMs: 20, turnMs: 400 });
  const socket = await client(old.url);
  socket.emit('create', { nickname: 'Solo', bot: true, target: 3 });
  const before = await until(socket, 'update');
  await old.hokm.handOff(1000);
  const [table] = await store.claim();
  assert.ok(!('size' in table) && !('players' in table.match) );
  assert.equal(restoreMatch(table.match).players, 2);
  await save([table]);
  const fresh = await listen({ store, claimEveryMs: 20, resumeMs: 0, turnMs: 10 });
  const back = await client(fresh.url, socket.auth.key);
  const over = until(back, 'update', (u) => u.view.result);
  const state = until(back, 'update');
  back.emit('rejoin', { playing: true });
  assert.equal((await state).view.counts.length, 2);
  assert.equal((await state).code, before.code);
  assert.equal(Math.max(...(await over).view.tricks), 7);
  assert.deepEqual(errors, []);
});
