import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, act, viewFor } from './engine.js';
import { litCards, matesOf } from '../../client/src/khabis/views.js';
import { cardText } from '../../client/src/khabis/texts.js';
import { cleanOptions } from '../../client/src/khabis/options.js';

const card = (id) => ({ id, rank: id.replace(/[SHCD]\d?$/, ''), suit: id.match(/[SHCD]/)[0] });
const cards = (text) => text.split(' ').map(card);

function table(hands, { top = '5S', stock = '3C 4C 6C', due = 0 } = {}) {
  const match = createMatch(hands.length);
  Object.assign(match, { phase: 'play', turn: 0, starter: 0, hands: hands.map(cards), stock: cards(stock), pile: cards(top), suit: card(top).suit, due });
  return match;
}

test('on your turn the cards that fit are lit, and the deck when you may draw', () => {
  const match = table(['5H 9S KD', '3H 4H']);
  assert.deepEqual(litCards(viewFor(match, 0), true), [['5H', '9S'], false]);
  assert.deepEqual(litCards(viewFor(match, 1), false), [null, false]);
  assert.deepEqual(litCards(viewFor(table(['9H KD', '3H']), 0), true), [[], true]);
});

test('a 7 that can answer a waiting 7 is lit next to the deck', () => {
  const match = table(['7H 9S JD', '3H 4H'], { top: '7S', due: 2 });
  assert.deepEqual(litCards(viewFor(match, 0), true), [['7H'], true]);
});

test('only the card you just drew is lit, and after an 8 what goes on it', () => {
  const drew = table(['9H KD', '3H 4H'], { stock: '9S 4C' });
  act(drew, 0, { type: 'draw' });
  assert.deepEqual(litCards(viewFor(drew, 0), true), [['9S'], false]);
  const again = table(['8S 9H 8D 4S', '3H 4H']);
  act(again, 0, { type: 'play', id: '8S' });
  assert.deepEqual(litCards(viewFor(again, 0), true), [['8D', '4S'], false]);
});

test('after one card of a pair is pressed, only its pair is lit', () => {
  const match = table(['9S 9H 5H KD', '3H 4H']);
  const view = viewFor(match, 0);
  assert.deepEqual(litCards(view, true), [['9S', '5H'], false]);
  assert.deepEqual(litCards(view, true, card('9S')), [['9S', '9H'], false]);
  assert.deepEqual(matesOf(view, card('9H')).map((c) => c.id), ['9S']);
  assert.deepEqual(matesOf(view, card('KD')), []);
  assert.deepEqual(matesOf(viewFor(table(['9D 9H', '3H']), 0), card('9D')), []);
});

test('card hints follow the rules of the table and the number of players', () => {
  const usual = cleanOptions();
  assert.match(cardText('8', usual, 4), /cannot finish/);
  assert.match(cardText('8', { ...usual, eight: 'win' }, 4), /can finish/);
  assert.match(cardText('2', { ...usual, two: 'hand' }, 2), /from your hand/);
  assert.match(cardText('A', usual, 2), /play again/);
  assert.match(cardText('A', usual, 3), /next player is skipped/);
  assert.equal(cardText('9', usual, 4), undefined);
});

test('a played special card is named once, with whom it hits', () => {
  const match = table(['AS 4H', '3H 4C', '6H 6C']);
  const { events } = act(match, 0, { type: 'play', id: 'AS' });
  assert.deepEqual(events.map((e) => e.t), ['play', 'skip', ...events.slice(2).map((e) => e.t)]);
  assert.equal(events[1].skipped, 1);
  const two = table(['10S 4H 5H', '3H 4C']);
  assert.equal(act(two, 0, { type: 'play', id: '10S' }).events.find((e) => e.t === 'turn').two, true);
});
