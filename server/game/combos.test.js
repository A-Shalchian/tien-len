import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDeck, shuffle } from './deck.js';
import { identifyCombo, canBeat } from './validator.js';
import * as page from '../../client/src/tienlen/combos.js';

function subsets(cards) {
  const all = [];
  for (let bits = 1; bits < 1 << cards.length; bits++) all.push(cards.filter((_, i) => bits & (1 << i)));
  return all;
}

const plays = (hand) => subsets(hand).map((cards) => identifyCombo(cards)).filter(Boolean);

function crowded(size) {
  const deck = createDeck().filter((c) => ['8', '9', '10', 'J', 'Q', 'K', 'A', '2'].includes(c.rank));
  return shuffle(deck).slice(0, size);
}

test('the page names every set of cards like the server does', () => {
  for (let round = 0; round < 12; round++) {
    const hand = crowded(12);
    for (const cards of subsets(hand)) {
      const ours = page.identify(cards);
      const theirs = identifyCombo(cards);
      assert.equal(ours?.type ?? null, theirs?.type ?? null, cards.map((c) => c.id).join(' '));
      if (ours) assert.equal(ours.high.id, theirs.high.id);
    }
  }
});

test('the page agrees with the server on what beats what', () => {
  for (let round = 0; round < 12; round++) {
    const mine = plays(crowded(10));
    const tables = plays(crowded(10));
    for (const play of mine) {
      for (const table of tables) {
        assert.equal(page.canBeat(page.identify(play.cards), page.identify(table.cards)), canBeat(play, table), `${play.cards.map((c) => c.id)} on ${table.cards.map((c) => c.id)}`);
      }
    }
  }
});

test('the cards that light up are exactly the ones some legal play uses', () => {
  for (let round = 0; round < 250; round++) {
    const hand = crowded(11);
    const mine = plays(hand);
    const tables = [null, ...plays(crowded(7))];
    const table = tables[Math.floor(Math.random() * tables.length)];
    const legal = new Set(mine.filter((play) => canBeat(play, table)).flatMap((play) => play.cards.map((c) => c.id)));
    const lit = page.playable(hand, table && page.identify(table.cards));
    assert.deepEqual([...lit].sort(), [...legal].sort(), `${hand.map((c) => c.id)} on ${table?.cards.map((c) => c.id)}`);
  }
});

test('the opening play lights up only cards that go with the 3 of spades', () => {
  const ids = ['3S', '3H', '4C', '5D', '7S', '9H'];
  const hand = createDeck().filter((c) => ids.includes(c.id));
  assert.deepEqual([...page.playable(hand, null, true)].sort(), ['3H', '3S', '4C', '5D']);
});

test('every way of sorting keeps every card', () => {
  for (let round = 0; round < 40; round++) {
    const hand = shuffle(createDeck()).slice(0, 13);
    for (const sort of Object.values(page.SORTS)) assert.deepEqual(sort(hand).map((c) => c.id).sort(), hand.map((c) => c.id).sort());
  }
});
