import test from 'node:test';
import assert from 'node:assert/strict';
import { isNewTurn } from '../../client/src/hokm/turns.js';

const mine = { you: 0, turn: 0 };
const theirs = { you: 0, turn: 1 };
const nobody = { you: 0, turn: null };

test('the turn alert goes off once when the move comes to you', () => {
  assert.equal(isNewTurn(theirs, mine, [{ t: 'play' }]), true);
  assert.equal(isNewTurn(mine, mine, [{ t: 'keep' }]), false);
  assert.equal(isNewTurn(mine, theirs, [{ t: 'play' }]), false);
  assert.equal(isNewTurn(nobody, mine, [{ t: 'shuffle' }, { t: 'deal' }]), true);
});

test('a new deal is a new turn even for the player who already had the move', () => {
  assert.equal(isNewTurn(mine, mine, [{ t: 'shuffle' }, { t: 'deal' }]), true);
});

test('choosing modifiers counts as a turn, and naming hokm right after it is a new one', () => {
  const picking = { you: 0, turn: null, phase: 'pick', offers: ['fog'] };
  const picked = { ...picking, offers: [] };
  assert.equal(isNewTurn(nobody, picking, [{ t: 'shuffle' }, { t: 'deal' }]), true);
  assert.equal(isNewTurn(picking, picked, []), false);
  assert.equal(isNewTurn(picked, mine, [{ t: 'picked' }]), true);
  assert.equal(isNewTurn(picking, mine, [{ t: 'picked' }]), true);
  assert.equal(isNewTurn(picked, theirs, [{ t: 'picked' }]), false);
});

test('opening the page again on your turn stays quiet, the first deal does not', () => {
  assert.equal(isNewTurn(null, mine, []), false);
  assert.equal(isNewTurn(null, mine, [{ t: 'shuffle' }, { t: 'ace' }, { t: 'deal' }]), true);
  assert.equal(isNewTurn(mine, mine, []), false);
});
