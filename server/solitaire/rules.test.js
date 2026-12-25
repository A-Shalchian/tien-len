import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARDS, canMove, deal, isDeal, isWon, play, rankOf, readMoves, replay, room, settle, shuffledDeal, start, suitOf, writeMoves, SUITS, RANKS } from '../../client/src/solitaire/rules.js';
import { bestPlace, roomFor, tooMany } from '../../client/src/solitaire/moves.js';
import { createSearch, keyOf, movesIn, solve, suggest } from '../../client/src/solitaire/solver.js';

const card = (name) => CARDS[RANKS.indexOf(name.slice(0, -1)) * 4 + SUITS.indexOf(name.at(-1))];
const column = (text) => (text ? text.split(' ').map(card).join('') : '');
const table = (cols, { cells = [], home = [0, 0, 0, 0] } = {}) => ({
  cols: Array.from({ length: 8 }, (_, i) => column(cols[i] ?? '')),
  cells: Array.from({ length: 4 }, (_, i) => (cells[i] ? card(cells[i]) : '')),
  home,
});

function numbers(seed) {
  let x = seed;
  return (n) => {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
    return (x >> 8) % n;
  };
}

const count = (state) => state.cols.join('').length + state.cells.join('').length + state.home.reduce((a, b) => a + b, 0);

test('a deal has all 52 cards in 8 columns', () => {
  const cards = shuffledDeal(numbers(3));
  assert.ok(isDeal(cards));
  assert.deepEqual(deal(cards).cols.map((c) => c.length), [7, 7, 7, 7, 6, 6, 6, 6]);
  assert.equal(isDeal(cards.slice(1)), false);
  assert.equal(isDeal(cards.slice(1) + cards[1]), false);
  assert.equal(isDeal(null), false);
});

test('a card goes on the other color one higher', () => {
  const state = table(['9H', '10S', '10D', '8S', '7C']);
  assert.ok(canMove(state, '0', '1'));
  assert.ok(!canMove(state, '0', '2'));
  assert.ok(!canMove(state, '0', '3'));
  assert.ok(!canMove(state, '0', '0'));
  assert.ok(canMove(state, '3', '0'));
  assert.ok(canMove(state, '0', '7'));
});

test('several cards move by the free space rule', () => {
  const run = 'QS JH 10C 9D 8S 7H';
  const full = (cells, empty) => {
    const cols = [run, 'KD', ...Array(6 - empty).fill('KS')];
    return table(cols, { cells: Array(cells).fill('KC') });
  };
  assert.equal(room(full(4, 0)), 1);
  assert.equal(room(full(2, 0)), 3);
  assert.equal(room(full(0, 0)), 5);
  assert.equal(room(full(0, 1)), 10);
  assert.equal(room(full(0, 1), true), 5);
  assert.ok(!canMove(full(0, 0), '0', '1', 6));
  assert.ok(canMove(full(0, 1), '0', '1', 6));
  assert.ok(!canMove(full(0, 1), '0', '7', 6));
  assert.ok(canMove(full(0, 1), '0', '7', 5));
  assert.ok(!canMove(table(['QS JH 9C', 'KD']), '0', '1', 3));
});

test('cells hold one card and foundations go up in suit', () => {
  const state = table(['3H', 'AS', '5C'], { cells: ['KC'], home: [0, 1, 0, 0] });
  assert.ok(!canMove(state, '0', 'a'));
  assert.ok(canMove(state, '0', 'b'));
  assert.ok(!canMove(state, '0', 'H'));
  assert.ok(canMove(state, '1', 'H'));
  assert.ok(canMove(state, 'a', '7'));
  assert.ok(!canMove(state, 'b', '7'));
  assert.ok(!canMove(state, 'x', '7'));
  assert.ok(!canMove(state, '0', 'x'));
  assert.ok(!canMove(state, '', '7'));
  assert.ok(!canMove(state, '0', ''));
});

test('only cards nobody needs go up on their own', () => {
  const needed = settle(table(['KS 5H', 'KH 4S 2C', '3C KD'], { home: [3, 4, 1, 3] }));
  assert.deepEqual(needed.auto.map((m) => m.card), [card('2C')].concat(card('4S')));
  assert.equal(needed.state.home[1], 4);
});

test('the rest goes up when no card is in the way', () => {
  const { state } = settle(table(['KS QH JS', 'KH QS JH', 'KC QD JC', 'KD QC JD'], { home: [10, 10, 10, 10] }));
  assert.ok(isWon(state));
});

test('moves survive being written down, and broken ones are refused', () => {
  const moves = [{ from: '0', to: 'a', n: 1 }, { from: '3', to: '7', n: 13 }];
  assert.deepEqual(readMoves(writeMoves(moves)), moves);
  for (const bad of [null, 5, 'ab', '0'.repeat(9000), undefined, {}]) assert.equal(readMoves(bad), null);
  const cards = shuffledDeal(numbers(5));
  for (const bad of ['zzz', '000', '0?1', '0H9', '880', ' a1', '0a0']) assert.equal(replay(cards, bad), null, bad);
  assert.equal(replay('nope', ''), null);
});

test('the solver wins random deals with moves the rules accept', () => {
  const random = numbers(11);
  let won = 0;
  for (let i = 0; i < 40; i++) {
    const cards = shuffledDeal(random);
    const result = solve(start(cards).state, { limit: 6000 });
    if (result.status !== 'won') continue;
    won += 1;
    const text = writeMoves(result.moves);
    assert.equal(replay(cards, text).won, true);
    assert.equal(replay(cards, text).moves, result.moves.length);
    assert.equal(replay(cards, text.slice(0, -3)).won, false);
    assert.equal(replay(cards, `${text}0a1`), null);
  }
  assert.ok(won >= 36, `${won} of 40`);
});

test('random play never loses a card', () => {
  const random = numbers(23);
  for (let round = 0; round < 20; round++) {
    let { state } = start(shuffledDeal(random));
    for (let i = 0; i < 80; i++) {
      const moves = movesIn(state);
      if (!moves.length) break;
      state = play(state, moves[random(moves.length)]).state;
      assert.equal(count(state), 52);
      const seen = [...state.cols.join(''), ...state.cells.join('')];
      assert.equal(new Set(seen).size, seen.length);
      for (const c of seen) assert.ok(rankOf(c) > state.home[suitOf(c)]);
    }
  }
});

test('the solver knows when a game is lost', () => {
  const lost = table(['AS KS', 'AH KH', 'AC KC', 'AD KD', '2S QS', '2H QH', '2C QC', '2D QD'], { cells: ['10S', '10H', '10C', '10D'] });
  assert.deepEqual(solve(lost), { status: 'lost' });
  assert.ok(movesIn(lost).length > 0);
  const stuck = table(['AS KS', 'AH KH', 'AC KC', 'AD KD', '2S JS', '2H JH', '2C JC', '2D JD'], { cells: ['9S', '9H', '9C', '9D'] });
  assert.deepEqual(movesIn(stuck), []);
  assert.equal(suggest(stuck), null);
});

test('the solver can work in small steps', () => {
  const search = createSearch(start(shuffledDeal(numbers(11))).state);
  let result = null;
  let rounds = 0;
  while (!result) {
    result = search.run(5);
    rounds += 1;
  }
  assert.equal(result.status, 'won');
  assert.ok(rounds > 1);
});

test('a suggested move is allowed and avoids positions already seen', () => {
  const { state } = start(shuffledDeal(numbers(9)));
  const first = suggest(state);
  assert.ok(canMove(state, first.from, first.to, first.n));
  const next = play(state, first).state;
  const second = suggest(next, new Set([keyOf(state), keyOf(next)]));
  assert.notEqual(keyOf(play(next, second).state), keyOf(state));
});

test('a tap finds a good place', () => {
  const state = table(['5C 9H', '10S', 'AS', '8S', 'KD QS', 'JH'], { cells: ['4D'] });
  assert.equal(bestPlace(state, '2', 1), 'H');
  assert.equal(bestPlace(state, '0', 1), '1');
  assert.equal(bestPlace(state, '3', 1), '0');
  assert.equal(bestPlace(state, 'a', 1), '6');
  assert.equal(bestPlace(state, '4', 1), 'b');
  assert.equal(bestPlace(state, '5', 1), '4');
});

test('a tap never moves a whole column to an empty one', () => {
  const state = table(['KD'], { cells: ['4D', '5D', '6D', '7D'] });
  assert.equal(bestPlace(state, '0', 1), null);
});

test('the game can say how many cards fit', () => {
  const full = table(['QS JH 10C', 'KD', '2S', '2H', '2C', '2D', '3S', '3H'], { cells: ['KC', 'KS', 'KH'] });
  assert.equal(roomFor(full, '0', '1', 3), 2);
  assert.equal(roomFor(full, '0', '2', 3), null);
  assert.equal(roomFor(full, '0', '1', 1), null);
  assert.equal(tooMany(full, '0', 3), 2);
});
