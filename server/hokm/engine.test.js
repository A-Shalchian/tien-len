import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDeck, shuffle, createMatch, startMatch, startHand, act, randomAction, legalCards, beats, eventFor, viewFor, other,
  usableAbilities, useAbility, ABILITIES,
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

const WEAK = ['2S', '3S', '4S', '5S', '6S', '10S'];
const PLAIN = ['2H', '3H', '4H', '5H', '6H', 'JH'];
const STRONG = ['2C', '3C', '4C', '5C', '6C', 'AC'];

function dealFrom(hakem, ...deals) {
  const decks = deals.map((hands) => rigged(hands[hakem].flatMap((id, i) => [id, hands[other(hakem)][i]])));
  const match = createMatch(7, true);
  match.hakem = hakem;
  match.scores = [2, 1];
  const events = startHand(match, decks.shift(), () => decks.shift());
  assert.equal(decks.length, 0);
  return { match, events };
}

const ids = (cards) => cards.map((c) => c.id).sort();

test('a hand with nothing above 10 is dealt again, on either side and as often as it takes', () => {
  for (const hakem of [0, 1]) {
    const { match, events } = dealFrom(hakem, [WEAK, STRONG], [STRONG, WEAK], [WEAK, ['7D', '8D', '9D', '10D', '2D', '3D']], [PLAIN, STRONG]);
    assert.deepEqual(events.map((e) => e.t), ['shuffle', 'deal', 'shuffle', 'deal', 'shuffle', 'deal', 'shuffle', 'deal']);
    assert.deepEqual(events.filter((e) => e.t === 'shuffle').map((e) => e.weak), [undefined, [0], [1], [0, 1]]);
    assert.deepEqual(match.hands.map(ids), [ids(PLAIN.map(card)), ids(STRONG.map(card))]);
    assert.equal(match.hakem, hakem);
    assert.equal(match.turn, hakem);
    assert.equal(match.phase, 'trump');
    assert.deepEqual(match.scores, [2, 1]);
    assert.deepEqual(match.abilities.map((own) => own.length), [2, 2]);
    assert.equal(new Set(ownedCards(match).map((c) => c.id)).size, 52);
  }
});

test('one jack is enough to keep the deal', () => {
  const { events } = dealFrom(0, [PLAIN, STRONG]);
  assert.deepEqual(events.map((e) => e.t), ['shuffle', 'deal']);
});

test('a new deal never shows the other hand', () => {
  const { events } = dealFrom(0, [WEAK, STRONG], [STRONG, WEAK], [PLAIN, STRONG]);
  const seen = (viewer) => events.map((e) => eventFor(e, viewer)).filter((e) => e.t === 'deal').map((e) => e.hands.map((h) => h && ids(h)));
  const [weak, plain, strong] = [WEAK, PLAIN, STRONG].map((hand) => ids(hand.map(card)));
  assert.deepEqual(seen(0), [[weak, null], [strong, null], [plain, null]]);
  assert.deepEqual(seen(1), [[null, strong], [null, weak], [null, strong]]);
});

test('random deals always end with a card above 10 on both sides', () => {
  let again = 0;
  for (let i = 0; i < 1000; i++) {
    const match = createMatch();
    match.hakem = i % 2;
    if (startHand(match).length > 2) again++;
    for (const hand of match.hands) assert.ok(hand.some((c) => ['J', 'Q', 'K', 'A'].includes(c.rank)));
  }
  assert.ok(again > 120 && again < 260, `${again} of 1000 were dealt again`);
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

test('a hand is worth 1 and a kot is worth 2 for either player', () => {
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
  assert.deepEqual(finish(0, 1, 0).scores, [0, 2]);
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

function chaosPlay(hands, abilities) {
  const match = createMatch(7, true);
  Object.assign(match, {
    phase: 'play', hakem: 0, turn: 0, trump: 'H', hands: hands.map((h) => h.map(card)),
    abilities: abilities.map((ids) => ids.map((id) => ({ id, used: false }))),
  });
  return match;
}

test('abilities are dealt only in chaos mode, two different ones each', () => {
  const plain = createMatch();
  startMatch(plain);
  assert.deepEqual(plain.abilities, [[], []]);
  const match = createMatch(7, true);
  startMatch(match);
  for (const own of match.abilities) {
    assert.equal(new Set(own.map((a) => a.id)).size, 2);
    assert.ok(own.every((a) => ABILITIES.includes(a.id) && !a.used));
  }
  assert.deepEqual(usableAbilities(match, match.hakem), []);
  const view = viewFor(match, 0);
  assert.equal(view.theirAbilities, 2);
  assert.deepEqual(view.abilities.map((a) => a.id), match.abilities[0].map((a) => a.id));
});

test('an ability works once, only on your own turn, and never spends the turn', () => {
  const match = chaosPlay([['KS', '3C'], ['2S', 'AD']], [['spy', 'hurry'], ['hurry']]);
  assert.ok(useAbility(match, 1, 'hurry').error);
  assert.ok(useAbility(match, 0, 'fog').error);
  assert.ok(useAbility(match, 0, '__proto__').error);
  const { events: [spied] } = useAbility(match, 0, 'spy');
  assert.ok(match.hands[1].includes(eventFor(spied, 0).card));
  assert.equal(eventFor(spied, 1).card, undefined);
  assert.equal(match.turn, 0);
  assert.ok(useAbility(match, 0, 'spy').error);
});

test('hurry lasts until the other player moves', () => {
  const match = chaosPlay([['KS', '3C'], ['2S', 'AD']], [['hurry'], []]);
  useAbility(match, 0, 'hurry');
  act(match, 0, { type: 'play', id: 'KS' });
  assert.deepEqual(match.hurry, [false, true]);
  act(match, 1, { type: 'play', id: 'AD' });
  assert.deepEqual(match.hurry, [false, true]);
  act(match, 1, { type: 'play', id: '2S' });
  assert.deepEqual(match.hurry, [false, false]);
});

test('a swap trades one card each and tells both sides what moved', () => {
  const match = chaosPlay([['KS', '3C'], ['2S', 'AD']], [['swap'], []]);
  const before = match.hands.map((h) => h.map((c) => c.id));
  const { events: [swapped] } = useAbility(match, 0, 'swap');
  const mine = eventFor(swapped, 0);
  const theirs = eventFor(swapped, 1);
  assert.equal(mine.cards, undefined);
  assert.equal(mine.lost, theirs.gained);
  assert.equal(mine.gained, theirs.lost);
  assert.ok(before[0].includes(mine.lost.id) && before[1].includes(mine.gained.id));
  assert.ok(match.hands[0].includes(mine.gained) && match.hands[1].includes(mine.lost));
  assert.deepEqual(match.hands.map((h) => h.length), [2, 2]);
});

test('fog hides a hand from its own player until they play one card', () => {
  const match = chaosPlay([['KS', '3C', '4C'], ['2S', 'AD', '7H']], [['fog', 'swap'], []]);
  useAbility(match, 0, 'fog');
  const secret = () => JSON.stringify(viewFor(match, 1));
  for (const id of ['2S', 'AD', '7H']) assert.ok(!secret().includes(`"${id}"`));
  const { events: [swapped] } = useAbility(match, 0, 'swap');
  assert.equal(eventFor(swapped, 1).gained, undefined);
  assert.equal(eventFor(swapped, 1).lost, undefined);
  assert.ok(match.fog[1].every((c) => match.hands[1].includes(c)));
  act(match, 0, { type: 'play', id: match.hands[0][0].id });
  const { legal } = viewFor(match, 1);
  assert.match(act(match, 1, { type: 'play', id: legalCards(match, 1)[0].id }).error, /not in your hand/);
  const expected = legalCards(match, 1).map((c) => match.fog[1].indexOf(c));
  assert.deepEqual(legal, expected.map((i) => `fog${i}`));
  const { events } = act(match, 1, { type: 'play', id: legal[0] });
  assert.equal(events[0].slot, legal[0]);
  assert.equal(events.at(-1).t, 'clear');
  assert.equal(eventFor(events.at(-1), 0).hand, undefined);
  assert.deepEqual(eventFor(events.at(-1), 1).hand, match.hands[1]);
  assert.deepEqual(viewFor(match, 1).hand, match.hands[1]);
});

test('chaos matches always finish and never lose or copy a card', () => {
  for (let i = 0; i < 60; i++) {
    const match = createMatch(3, true);
    startMatch(match);
    let steps = 0;
    let used = 0;
    while (match.phase !== 'matchOver') {
      if (match.phase === 'handOver') startHand(match);
      const [power] = usableAbilities(match, match.turn);
      if (power && steps % 3 === 0) {
        assert.equal(useAbility(match, match.turn, power).error, undefined);
        used++;
      }
      if (match.phase === 'play') {
        const cards = ownedCards(match).map((c) => c.id);
        assert.equal(new Set(cards).size, cards.length);
        assert.ok(Math.abs(match.hands[0].length - match.hands[1].length) <= 1);
      }
      const { error } = act(match, match.turn, match.turn === 0 ? botAction(match) : randomAction(match));
      assert.equal(error, undefined);
      assert.ok(steps++ < 2000);
    }
    assert.ok(used > 0);
  }
});
