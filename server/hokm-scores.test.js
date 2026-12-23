import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOKM_DEFAULTS, hokmTally } from '../client/src/utils/hokmScoring.js';
import { gameDeltas } from '../client/src/utils/scoring.js';

process.env.BETTER_AUTH_SECRET ||= 'test-secret-for-hokm-scores-00001';
const { cleanRules, validateGame } = await import('./scores.js');

const four = ['Ann', 'Ben', 'Cam', 'Dee'];
const hand = (id, winners, kot = false) => ({ id, winners, kot });

test('hokm rules keep only allowed values and stay hokm when edited', () => {
  assert.deepEqual(cleanRules({ game: 'hokm', target: 5, kot: 3, cong: 9 }, 4), { game: 'hokm', target: 5, kot: 3 });
  assert.deepEqual(cleanRules({ game: 'hokm', target: 4, kot: 500 }, 4), { game: 'hokm', target: 7, kot: 9 });
  assert.deepEqual(cleanRules({ place: [1, 0], target: 3 }, 2, HOKM_DEFAULTS), { game: 'hokm', target: 3, kot: 2 });
  assert.equal(cleanRules({ game: 'other' }, 2).game, undefined);
});

test('a Tiến Lên session cannot be turned into hokm by editing it', () => {
  const rules = cleanRules({}, 2);
  assert.deepEqual(cleanRules({ game: 'hokm', target: 3 }, 2, rules), rules);
});

test('a hokm hand is won by one whole side', () => {
  assert.deepEqual(validateGame(four, HOKM_DEFAULTS, { winners: ['Dee', 'Cam'], kot: 1 }).game, { winners: ['Cam', 'Dee'], kot: true });
  for (const winners of [undefined, [], ['Ann'], ['Ann', 'Cam'], ['Ann', 'Ann'], four]) {
    assert.equal(validateGame(four, HOKM_DEFAULTS, { winners }).error, 'Pick the side that won');
  }
  assert.deepEqual(validateGame(['Ann', 'Ben'], HOKM_DEFAULTS, { winners: ['Ben'] }).game, { winners: ['Ben'], kot: false });
});

test('both partners get the points of a hand', () => {
  assert.deepEqual(gameDeltas(hand('1', ['Ann', 'Ben'], true), four, HOKM_DEFAULTS), { Ann: 2, Ben: 2, Cam: 0, Dee: 0 });
});

test('reaching the target wins the match and starts a new one', () => {
  const rules = { game: 'hokm', target: 3, kot: 2 };
  const tally = hokmTally({
    players: ['Ann', 'Ben'],
    rules,
    games: [hand('1', ['Ann'], true), hand('2', ['Ben']), hand('3', ['Ann']), hand('4', ['Ben'])],
  });
  assert.deepEqual(tally.after['3'], { score: [3, 1], wonMatch: true });
  assert.deepEqual(tally.score, [0, 1]);
  assert.deepEqual(tally.matches, [1, 0]);
  assert.deepEqual(tally.hands, [2, 2]);
  assert.deepEqual(tally.kots, [1, 0]);
});
