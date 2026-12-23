import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDeck, shuffle, createMatch, startMatch, startHand, act, randomAction, legalCards, beats, eventFor, viewFor, other,
} from './engine.js';
import { botAction } from './bot.js';

const card = (id) => ({ id, rank: id.slice(0, -1), suit: id.slice(-1) });

function rigged(ids) {
  const rest = createDeck().filter((c) => !ids.includes(c.id));
  return [...ids.map(card), ...rest];
}

function ownedCards(match) {
  return [...match.hands.flat(), ...match.stock, ...match.discards, ...(match.drawn ? [match.drawn] : []), ...match.trick.map((t) => t.card)];
}

function toDraw(match) {
  act(match, match.turn, randomAction(match));
  act(match, match.turn, randomAction(match));
  act(match, match.turn, randomAction(match));
  assert.equal(match.phase, 'draw');
}

test('whoever is dealt the first ace becomes hakem', () => {
  const match = createMatch();
  const events = startMatch(match, rigged(['2S', '3S', 'AH']), 1);
  const ace = events.find((e) => e.t === 'ace');
  assert.deepEqual(ace.cards.map((c) => c.id), ['2S', '3S', 'AH']);
  assert.equal(match.hakem, 1);
  assert.equal(match.turn, 1);
  assert.equal(match.phase, 'trump');
});

test('hakem names hokm with 6 cards in hand, then keeps 3 before the other player does', () => {
  const match = createMatch();
  match.hakem = 0;
  startHand(match);
  assert.equal(match.hands[0].length, 6);
  assert.match(act(match, 1, randomAction(match)).error, /turn/);
  assert.ok(act(match, 0, { type: 'keep', ids: match.hands[0].slice(0, 3).map((c) => c.id) }).error);
  assert.ok(act(match, 0, { type: 'trump', suit: 'X' }).error);
  act(match, 0, { type: 'trump', suit: 'H' });
  assert.equal(match.trump, 'H');
  assert.equal(match.hands[0].length, 6);
  assert.equal(match.phase, 'keep');
  assert.equal(match.turn, 0);
  assert.match(act(match, 0, { type: 'keep', ids: match.hands[0].slice(0, 2).map((c) => c.id) }).error, /3 cards/);
  const id = match.hands[0][0].id;
  assert.match(act(match, 0, { type: 'keep', ids: [id, id, id] }).error, /3 cards/);
  act(match, 0, randomAction(match));
  assert.equal(match.hands[0].length, 3);
  assert.equal(match.phase, 'keep');
  assert.equal(match.turn, 1);
  act(match, 1, randomAction(match));
  assert.equal(match.phase, 'draw');
  assert.equal(match.turn, 0);
});

test('taking the first card throws the next one, throwing it takes the next one', () => {
  const match = createMatch();
  match.hakem = 0;
  startHand(match);
  toDraw(match);
  const first = match.drawn;
  const second = match.stock[0];
  act(match, 0, { type: 'draw', take: true });
  assert.ok(match.hands[0].includes(first));
  assert.equal(match.discards.at(-1), second);
  const third = match.drawn;
  const fourth = match.stock[0];
  act(match, 1, { type: 'draw', take: false });
  assert.ok(match.hands[1].includes(fourth));
  assert.equal(match.discards.at(-1), third);
});

test('the deck runs out with 13 cards each and hakem leading', () => {
  const match = createMatch();
  match.hakem = 1;
  startHand(match);
  toDraw(match);
  while (match.phase === 'draw') act(match, match.turn, randomAction(match));
  assert.deepEqual(match.hands.map((h) => h.length), [13, 13]);
  assert.equal(match.discards.length, 26);
  assert.equal(match.turn, 1);
  assert.equal(new Set(ownedCards(match).map((c) => c.id)).size, 52);
});

test('a player only ever sees their own current card, never the next one early or the other hand', () => {
  const match = createMatch();
  match.hakem = 0;
  const [, deal] = startHand(match);
  assert.equal(eventFor(deal, 0).hands[1], null);
  assert.equal(eventFor(deal, 0).hands[0].length, 6);
  act(match, 0, randomAction(match));
  const { events: [kept] } = act(match, 0, randomAction(match));
  assert.equal(kept.t, 'keep');
  assert.equal(eventFor(kept, 1).kept, undefined);
  assert.equal(eventFor(kept, 1).tossed, undefined);
  const { events } = act(match, 1, randomAction(match));
  const peek = events.at(-1);
  assert.equal(eventFor(peek, 1).card, undefined);
  assert.equal(eventFor(peek, 0).card, match.drawn);
  const upcoming = match.stock[0].id;
  assert.ok(!JSON.stringify([viewFor(match, 0), eventFor(peek, 0)]).includes(`"${upcoming}"`));
  assert.equal(viewFor(match, 1).drawn, null);
  const { events: [drew] } = act(match, 0, { type: 'draw', take: true });
  assert.equal(eventFor(drew, 1).next, undefined);
  assert.equal(eventFor(drew, 0).next.id, upcoming);
});

test('suit must be followed and hokm beats every other suit', () => {
  const match = createMatch();
  Object.assign(match, { phase: 'play', hakem: 0, turn: 0, trump: 'H', hands: [[card('KS'), card('3C')], [card('2S'), card('2H'), card('AD')]] });
  act(match, 0, { type: 'play', id: 'KS' });
  assert.deepEqual(legalCards(match, 1).map((c) => c.id), ['2S']);
  assert.match(act(match, 1, { type: 'play', id: '2H' }).error, /follow suit/);
  act(match, 1, { type: 'play', id: '2S' });
  assert.deepEqual(match.tricks, [1, 0]);
  act(match, 0, { type: 'play', id: '3C' });
  const { events } = act(match, 1, { type: 'play', id: '2H' });
  assert.equal(events[1].cut, true);
  assert.deepEqual(match.tricks, [1, 1]);
  assert.equal(match.turn, 1);
  assert.equal(beats(card('AD'), card('3C'), 'H'), false);
});

test('a hand is worth 1, a kot 2, and a kot against hakem 3', () => {
  const finish = (hakem, winner, loserTricks) => {
    const match = createMatch(7);
    const tricks = [0, 0];
    tricks[winner] = 6;
    tricks[other(winner)] = loserTricks;
    const hands = [[], []];
    hands[winner] = [card('AS')];
    hands[other(winner)] = [card('2S')];
    Object.assign(match, { phase: 'play', hakem, turn: winner, trump: 'H', tricks, hands });
    act(match, winner, { type: 'play', id: 'AS' });
    act(match, other(winner), { type: 'play', id: '2S' });
    return match;
  };
  assert.deepEqual(finish(0, 0, 3).scores, [1, 0]);
  assert.deepEqual(finish(0, 0, 0).scores, [2, 0]);
  assert.deepEqual(finish(0, 1, 0).scores, [0, 3]);
  assert.equal(finish(0, 1, 2).hakem, 1);
  assert.equal(finish(0, 0, 2).hakem, 0);
});

test('random and bot players always finish whole matches with legal moves', () => {
  for (let i = 0; i < 60; i++) {
    const match = createMatch(3);
    startMatch(match, shuffle(createDeck()));
    let steps = 0;
    while (match.phase !== 'matchOver') {
      if (match.phase === 'handOver') startHand(match);
      const { error } = act(match, match.turn, match.turn === 0 ? botAction(match) : randomAction(match));
      assert.equal(error, undefined);
      assert.ok(steps++ < 2000);
    }
    assert.ok(Math.max(...match.scores) >= 3);
  }
});
