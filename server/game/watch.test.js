import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, dealHand, mustPlay3S, pass, playCards } from './engine.js';
import { findBotPlay } from './bot.js';
import { dealEvents, overEvents, turnEvents, viewForWatchers } from './watch.js';

const VIEW = ['balances', 'counts', 'finished', 'hand', 'passed', 'phase', 'players', 'ranked', 'result', 'stake', 'table', 'turn', 'you'];
const EVENTS = { deal: ['hand', 'reset'], play: ['cards', 'chop', 'p', 'place', 'type'], pass: ['p'], clear: [] };
const cardsIn = (value) => new Set([...JSON.stringify(value).matchAll(/"((?:10|[2-9JQKA])[SHCD])"/g)].map(([, id]) => id));
const sent = (value) => JSON.parse(JSON.stringify(value));
const lastOf = ({ combo, playedBy, chop, finishedPlace }) => combo && { cards: combo.cards, type: combo.type, playedBy, chop, place: finishedPlace };

function playHand(room, onUpdate) {
  const { game } = room;
  room.lastResult = null;
  const deal = dealHand(game);
  onUpdate(sent({ view: viewForWatchers(room, deal.balances), events: dealEvents(false) }), false);
  let result = deal.result;
  while (!result) {
    const { turn, table } = game;
    const choice = findBotPlay(game.hands[turn], table?.combo ?? null, { mustPlay3S: mustPlay3S(game, turn), opponents: [5] });
    const cards = choice?.cards ?? (table ? null : [game.hands[turn][0]]);
    const move = cards ? playCards(game, turn, cards.map((c) => c.id)) : pass(game, turn);
    assert.equal(move.error, undefined);
    if (move.type === 'hand-over') result = move;
    else onUpdate(sent({ view: viewForWatchers(room), events: turnEvents({ last: lastOf(move), passedBy: move.passedBy, newRound: move.type === 'new-round' || move.newRound }) }), false, cards);
  }
  room.lastResult = { ...result, players: [...game.players], nicknames: {} };
  onUpdate(sent({ view: viewForWatchers(room), events: overEvents(lastOf(result), result) }), true);
  return result;
}

const newRoom = (players) => ({ game: createGame(Array.from({ length: players }, (_, i) => `p_${i}`), 1), stake: 1, ranked: false, lastResult: null });

for (const players of [2, 3, 4]) {
  test(`a screen gets only cards that were played until the hand ends, with ${players} players`, () => {
    let checked = 0;
    for (let round = 0; round < 300; round++) {
      const room = newRoom(players);
      const played = new Set();
      playHand(room, (update, over, cards) => {
        for (const c of cards ?? []) played.add(c.id);
        assert.deepEqual(Object.keys(update.view).sort(), VIEW);
        assert.deepEqual(update.view.hand, []);
        assert.equal(update.view.phase, over ? 'over' : 'play');
        assert.deepEqual(Object.keys(update.view.counts), room.game.players);
        checked += 1;
        if (over) {
          assert.deepEqual(update.view.result.hands, sent(room.game.hands));
          return;
        }
        assert.equal(update.view.result, null);
        for (const id of cardsIn(update)) assert.ok(played.has(id), `${id} was sent before it was played`);
        for (const { t, ...rest } of update.events) for (const key of Object.keys(rest)) assert.ok(EVENTS[t].includes(key), `${t} sent ${key}`);
      });
    }
    assert.ok(checked > 3000);
  });
}

test('an instant win shows no cards and moves no chips before the hand ends', () => {
  for (let round = 0, found = 0; found < 3; round++) {
    assert.ok(round < 20000);
    const seen = [];
    const updates = [];
    const result = playHand(newRoom(4), (update) => {
      updates.push(update);
      seen.push(update.view.balances);
    });
    if (!result.data.instantWin) continue;
    found += 1;
    assert.equal(updates.length, 2);
    assert.equal(cardsIn(updates[0]).size, 0);
    assert.deepEqual(Object.values(seen[0]), [1000, 1000, 1000, 1000]);
    assert.deepEqual(seen[1], result.balances);
  }
});

test('a finished hand keeps its seat order after a player leaves the table', () => {
  const room = newRoom(3);
  playHand(room, () => {});
  room.game.players = room.game.players.slice(1);
  delete room.game.hands.p_0;
  const view = viewForWatchers(room);
  assert.deepEqual(view.players, ['p_0', 'p_1', 'p_2']);
  assert.ok(Number.isInteger(view.counts.p_0));
});
