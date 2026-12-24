import test from 'node:test';
import assert from 'node:assert/strict';
import { sortHand, SUITS, RANKS, createMatch, startHand, useAbility, viewFor } from './engine.js';
import { LAYOUT, orderHand, readLayout } from '../../client/src/hokm/layout.js';

const card = (id) => ({ id, rank: id.slice(0, -1), suit: id.at(-1) });
const hand = sortHand(['2S', 'KS', '9H', 'AH', '3H', '10D', '4C', 'JC'].map(card));
const ids = (cards) => cards.map((c) => c.id);

test('hokm goes to the chosen end, best first, and the other suits keep their order', () => {
  for (const suit of SUITS) {
    const hokm = hand.filter((c) => c.suit === suit);
    const rest = hand.filter((c) => c.suit !== suit);
    assert.deepEqual(orderHand(hand, suit, 'left'), [...hokm, ...rest]);
    assert.deepEqual(orderHand(hand, suit, 'right'), [...rest, ...hokm]);
    assert.deepEqual(orderHand(hand, suit, 'suit'), hand);
  }
  assert.deepEqual(ids(orderHand(hand, 'H', 'left')).slice(0, 3), ['AH', '9H', '3H']);
});

test('a hand keeps every card, and the one passed in is not changed', () => {
  const full = sortHand(SUITS.flatMap((suit) => RANKS.filter((_, i) => i % 4 === 0).map((rank) => card(rank + suit)))).slice(0, 13);
  const before = ids(full);
  for (const place of ['left', 'right', 'suit']) assert.deepEqual(ids(orderHand(full, 'D', place)).sort(), [...before].sort());
  assert.deepEqual(ids(full), before);
});

test('before hokm is named, and with no hokm or only hokm in hand, the order stays', () => {
  const clubs = hand.filter((c) => c.suit === 'C');
  for (const place of ['left', 'right']) {
    assert.deepEqual(orderHand(hand, null, place), hand);
    assert.deepEqual(orderHand(clubs, 'C', place), clubs);
    assert.deepEqual(orderHand(clubs, 'H', place), clubs);
    assert.deepEqual(orderHand([], 'H', place), []);
  }
});

test('a hand with even one hidden card is never reordered', () => {
  const down = [{ id: 'down0' }, { id: 'down1' }];
  const mixed = [card('2S'), { id: 'fog1' }, card('AH')];
  for (const place of ['left', 'right']) {
    assert.deepEqual(orderHand(down, 'H', place), down);
    assert.deepEqual(orderHand(mixed, 'H', place), mixed);
    assert.deepEqual(orderHand([{ face: card('2S') }, { face: null }, { face: card('AH') }], 'H', place, (c) => c.face).map((c) => c.face?.id), ['2S', undefined, 'AH']);
  }
});

test('a fogged hand from the server stays in the order it was sent', () => {
  const match = createMatch(7, true);
  startHand(match);
  Object.assign(match, { phase: 'play', trump: 'H', turn: 0, offers: [[], []] });
  match.hands = [0, 1].map((q) => sortHand(SUITS.flatMap((suit) => RANKS.map((rank) => card(rank + suit))).filter((_, i) => i % 4 === q)));
  match.abilities[0] = [{ id: 'fog', used: false }];
  assert.equal(useAbility(match, 0, 'fog').events[0].t, 'fog');
  const { hand: fogged, trump } = viewFor(match, 1);
  assert.equal(trump, 'H');
  assert.deepEqual(ids(fogged), match.fog[1].map((_, i) => `fog${i}`));
  for (const place of ['left', 'right']) assert.equal(orderHand(fogged, trump, place), fogged);
  const clear = viewFor(match, 0);
  assert.ok(orderHand(clear.hand, trump, 'left').slice(0, 3).every((c) => c.suit === 'H'));
});

test('a saved layout keeps good choices and drops the rest', () => {
  assert.deepEqual(readLayout(null), LAYOUT);
  assert.deepEqual(readLayout('not json'), LAYOUT);
  assert.deepEqual(readLayout('"left"'), LAYOUT);
  assert.deepEqual(readLayout('{"sign":"middle","cards":"left","tools":"up","extra":1}'), { ...LAYOUT, sign: 'middle', cards: 'left' });
  assert.deepEqual(readLayout(JSON.stringify({ sign: 'left', cards: 'right', tools: 'left', powers: 'right' })), { sign: 'left', cards: 'right', tools: 'left', powers: 'right' });
});
