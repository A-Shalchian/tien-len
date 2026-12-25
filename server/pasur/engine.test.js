import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, countPiles, createDeck, createMatch, eventFor, eventsForWatchers, randomAction, restoreMatch, shuffle, startHand, startMatch, viewFor, viewForWatchers } from './engine.js';
import { botAction } from './bot.js';
import { capturesOf } from '../../client/src/pasur/rules.js';

const deck = new Map(createDeck().map((c) => [c.id, c]));
const cards = (text) => text.split(' ').filter(Boolean).map((id) => deck.get(id));
const ids = (list) => list.map((c) => c.id).sort().join(' ');
const options = (card, table) => capturesOf(deck.get(card), cards(table)).map(ids).sort();
const stacked = (first) => {
  const top = cards(first);
  return [...top, ...[...deck.values()].filter((c) => !top.includes(c))];
};

function position({ players = 2, hands, table = '', stock = 'KH KD QH QD 9S 9H 9D 8S', ...rest }) {
  const match = createMatch(62, players);
  return Object.assign(match, {
    dealer: players - 1, phase: 'play', turn: 0, round: 1, hands: hands.map(cards), table: cards(table), stock: cards(stock), ...rest,
  });
}

const play = (match, p, id, take) => {
  const { events, error } = act(match, p, { type: 'play', id, take: take?.split(' ') });
  assert.equal(error, undefined);
  return events;
};

test('number cards take every way to make 11', () => {
  assert.deepEqual(options('5S', 'AH 2S 4D 5C'), ['2S 4D', '5C AH']);
  assert.deepEqual(options('AS', '10D 9C AC'), ['10D', '9C AC']);
  assert.deepEqual(options('4S', '7D 7C 3H'), ['7C', '7D']);
  assert.deepEqual(options('4S', 'KS QH JD 6S'), []);
  assert.deepEqual(options('10S', 'AS AH'), ['AH', 'AS']);
});

test('a king takes one king and a queen one queen', () => {
  assert.deepEqual(options('KS', 'KH KC QS 5D'), ['KC', 'KH']);
  assert.deepEqual(options('QS', 'KH QD'), ['QD']);
  assert.deepEqual(options('QS', 'KH JD 10S'), []);
});

test('a jack takes every number card and jack but no king or queen', () => {
  assert.deepEqual(options('JS', '5S JH KD QC 10D'), ['10D 5S JH']);
  assert.deepEqual(options('JS', 'KD QC'), []);
  assert.deepEqual(options('JS', ''), []);
});

test('a card that takes nothing stays on the table', () => {
  const match = position({ hands: ['JS 3C', '4S 5S'], table: 'KD QC' });
  const [event] = play(match, 0, 'JS');
  assert.deepEqual(event.taken, []);
  assert.equal(ids(match.table), 'JS KD QC');
  assert.equal(match.turn, 1);
});

test('a card that can take has to take, and the player says which cards', () => {
  const match = position({ hands: ['5S 3C', '4S 5D'], table: 'AH 2S 4D 5C' });
  for (const take of [undefined, [], ['AH'], ['5C', 'AH', '2S'], 'x', [{}, null]]) {
    assert.equal(act(match, 0, { type: 'play', id: '5S', take }).error, 'Choose which cards to take');
  }
  play(match, 0, '5S', '5C AH');
  assert.equal(ids(match.table), '2S 4D');
  assert.equal(ids(match.piles[0]), '5C 5S AH');
  const only = position({ hands: ['7S 3C', '4S 5D'], table: '4D' });
  play(only, 0, '7S');
  assert.equal(ids(only.piles[0]), '4D 7S');
});

test('wrong turns, unknown cards and broken actions change nothing', () => {
  const match = position({ hands: ['5S', '4S'], table: '' });
  const before = JSON.stringify(match);
  for (const [p, action] of [[1, { type: 'play', id: '4S' }], [0, { type: 'play', id: '4S' }], [0, { type: 'play' }], [0, { type: 'draw', id: '5S' }], [-1, { type: 'play', id: '5S' }], [0, {}]]) {
    assert.ok(act(match, p, action).error);
  }
  assert.equal(JSON.stringify(match), before);
});

test('clearing the table is a sur, also with a king, but never with a jack', () => {
  const number = position({ hands: ['6S 3C', '4S 5D'], table: '2H 3D' });
  assert.deepEqual(play(number, 0, '6S')[0].sur, { side: 0, count: 1 });
  const king = position({ hands: ['KS 3C', '4S 5D'], table: 'KC' });
  assert.deepEqual(play(king, 0, 'KS')[0].sur, { side: 0, count: 1 });
  const jack = position({ hands: ['JS 3C', '4S 5D'], table: '2H 3D' });
  const [swept] = play(jack, 0, 'JS');
  assert.equal(swept.cleared, true);
  assert.equal(swept.sur, undefined);
  assert.equal(jack.surs, null);
});

test('there is no sur in the last round', () => {
  const match = position({ hands: ['6S 3C', '4S 5D'], table: '2H 3D', round: 6, stock: '' });
  assert.deepEqual(play(match, 0, '6S')[0].sur, { missed: 'last' });
  assert.equal(match.surs, null);
});

test('from 50 points a side can neither score nor cancel a sur, unless the table turned that off', () => {
  const at = (extra) => position({ hands: ['6S 3C', '4S 5D'], table: '2H 3D', scores: [50, 0], surs: { side: 1, count: 1 }, ...extra });
  const limited = at();
  assert.deepEqual(play(limited, 0, '6S')[0].sur, { missed: 'limit' });
  assert.deepEqual(limited.surs, { side: 1, count: 1 });
  const free = at({ surLimit: false });
  assert.deepEqual(play(free, 0, '6S')[0].sur, { side: 0, cancels: 1, count: 0 });
  assert.equal(free.surs, null);
  assert.deepEqual(play(at({ scores: [49, 60] }), 0, '6S')[0].sur, { side: 0, cancels: 1, count: 0 });
});

test('surs cancel in the order they are made, as in the pagat examples', () => {
  const run = (order) => {
    const match = position({ players: 3, hands: ['', '', ''] });
    for (const p of order) {
      Object.assign(match, { turn: p, table: cards('2H'), stock: cards('KH'), hands: [0, 1, 2].map((q) => cards(q === p ? '9S 3S' : '4S')) });
      play(match, p, '9S');
    }
    return match.surs;
  };
  assert.deepEqual(run([0, 1, 1, 0, 2]), { side: 2, count: 1 });
  assert.deepEqual(run([0, 2, 1, 0, 1]), { side: 1, count: 1 });
  assert.deepEqual(run([0, 0, 1]), { side: 0, count: 1 });
});

test('the last player to take gets the cards left on the table', () => {
  const match = position({ hands: ['7S', '9D'], table: '4D KS', round: 6, stock: '' });
  play(match, 0, '7S');
  const [, rest, hand] = play(match, 1, '9D');
  assert.deepEqual([rest.t, rest.p, ids(rest.cards)], ['rest', 0, '9D KS']);
  assert.equal(match.piles[0].length, 4);
  assert.equal(hand.t, 'hand');
  assert.equal(match.phase, 'handOver');
});

test('a hand counts 7 for clubs, 3 for the ten, 2 for the two, 1 for aces and jacks and 5 a sur', () => {
  const [mine, theirs] = countPiles([cards('2C 3C 4C 5C 6C 7C 8C 10D AS JS JH'), cards('9C 10C JC QC KC AC AH AD JD 2D')], { side: 1, count: 2 });
  assert.deepEqual(mine, { clubs: 7, clubPoints: 7, surs: 0, ten: 3, two: 2, aces: 1, jacks: 2, total: 15 });
  assert.deepEqual(theirs, { clubs: 6, clubPoints: 0, surs: 2, ten: 0, two: 0, aces: 3, jacks: 2, total: 15 });
});

test('with three players the most clubs win, and a tie gives the points to the third', () => {
  const points = (...piles) => countPiles(piles.map(cards), null).map((row) => row.clubPoints);
  assert.deepEqual(points('2C 3C 4C 5C 6C', '7C 8C 9C 10C', 'JC QC KC AC'), [7, 0, 0]);
  assert.deepEqual(points('2C 3C 4C 5C 6C', '7C 8C 9C 10C JC', 'QC KC AC'), [0, 0, 7]);
  assert.deepEqual(points('2C 3C 4C 5C 6C', 'QC KC AC', '7C 8C 9C 10C JC'), [0, 7, 0]);
});

test('one jack in the first four cards goes back into the pack', () => {
  const match = createMatch(62, 2);
  const events = startMatch(match, stacked('2S JH 4S 5S 9C'), 0);
  assert.deepEqual(events.map((e) => e.t), ['shuffle', 'table', 'bury', 'deal']);
  assert.equal(events[2].card.id, '9C');
  assert.equal(ids(match.table), '2S 4S 5S 9C');
  assert.equal([...match.stock, ...match.hands.flat()].filter((c) => c.id === 'JH').length, 1);
  assert.equal(new Set([...match.table, ...match.stock, ...match.hands.flat()].map((c) => c.id)).size, 52);
});

test('a jack that replaces a jack goes back too', () => {
  const match = createMatch(62, 2);
  const events = startMatch(match, stacked('2S JH 4S 5S JC 9C'), 0);
  assert.ok(events.filter((e) => e.t === 'bury').length >= 2);
  assert.ok(match.table.every((c) => c.rank !== 'J'));
});

test('two jacks, three kings or three queens in the first four cards mean a new deal', () => {
  for (const top of ['JS JH 4S 5S', 'KS KH KD 5S', 'QS QH 2S QC']) {
    const match = createMatch(62, 2);
    const events = startMatch(match, stacked(top), 0);
    assert.equal(events[1].again, true);
    assert.equal(match.table.length, 4);
    assert.ok(match.table.every((c) => c.rank !== 'J'));
  }
  const match = createMatch(62, 2);
  assert.equal(startMatch(match, stacked('KS KH QS QC'), 0)[1].again, undefined);
});

test('the player after the dealer starts and the deal moves on', () => {
  const match = createMatch(62, 3);
  startMatch(match, undefined, 1);
  assert.deepEqual([match.dealer, match.turn], [1, 2]);
  startHand(match);
  assert.deepEqual([match.dealer, match.turn], [2, 0]);
  startHand(match, undefined, true);
  assert.equal(match.dealer, 2);
});

test('the higher score wins when both pass the target and a tie plays on', () => {
  const end = (scores) => {
    const match = position({ hands: ['', '9D'], table: '2H', round: 6, stock: '', turn: 1, scores });
    match.piles = [cards('AS'), cards('AH AD')];
    play(match, 1, '9D');
    return match;
  };
  const won = end([64, 61]);
  assert.deepEqual([won.scores, won.phase, won.result.winner], [[65, 63], 'matchOver', 0]);
  const tied = end([62, 61]);
  assert.deepEqual([tied.scores, tied.phase, tied.result.winner, tied.result.tied], [[63, 63], 'handOver', null, true]);
  assert.equal(end([10, 20]).phase, 'handOver');
});

for (const players of [2, 3, 4]) {
  test(`full matches with ${players} players always add up`, () => {
    for (let game = 0; game < 40; game++) {
      let match = createMatch(62, players, game % 2 === 0);
      startMatch(match);
      let steps = 0;
      while (match.phase !== 'matchOver') {
        assert.ok(++steps < 5000);
        if (match.phase === 'handOver') {
          const total = match.result.rows.reduce((sum, row) => sum + row.total - row.surs * 5, 0);
          assert.equal(total, 20);
          assert.equal(match.result.rows.reduce((sum, row) => sum + row.clubs, 0), 13);
          startHand(match);
        }
        const all = [...match.table, ...match.stock, ...match.hands.flat(), ...match.piles.flat()];
        assert.equal(new Set(all.map((c) => c.id)).size, 52);
        const p = match.turn;
        const { error } = act(match, p, steps % 3 ? botAction(match) : randomAction(match));
        assert.equal(error, undefined);
        if (steps % 50 === 0) match = restoreMatch(JSON.parse(JSON.stringify(match)));
      }
    }
  });
}

test('nobody is sent another hand, the pack or where a jack went', () => {
  const match = createMatch(62, 4);
  const events = startMatch(match, stacked('2S JH 4S 5S 9C'), 0);
  const secret = (viewer) => [...match.stock, ...match.hands.filter((_, p) => p !== viewer).flat()].filter((c) => c.id !== 'JH');
  for (const viewer of [0, 1, 2, 3, null]) {
    const sent = viewer === null
      ? JSON.stringify([viewForWatchers(match), eventsForWatchers(events)])
      : JSON.stringify([viewFor(match, viewer), events.map((e) => eventFor(e, viewer))]);
    for (const card of secret(viewer)) assert.ok(!sent.includes(`"${card.id}"`), `${viewer} saw ${card.id}`);
    assert.ok(!sent.includes('lastTaker'));
  }
});

test('the bot beats random play and takes a sur when it can', () => {
  let bots = 0;
  for (let game = 0; game < 60; game++) {
    const match = createMatch(62, 2);
    startMatch(match);
    while (match.phase !== 'matchOver') {
      if (match.phase === 'handOver') startHand(match);
      act(match, match.turn, match.turn === game % 2 ? botAction(match) : randomAction(match));
    }
    if (match.result.winner === game % 2) bots += 1;
  }
  assert.ok(bots > 50, `the bot won ${bots} of 60`);
  const match = position({ hands: ['6S 3C KS JH', '4S 5D 7D 8D'], table: '2H 3D' });
  assert.equal(botAction(match).id, '6S');
});
