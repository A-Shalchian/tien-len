import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDeck, shuffle, createMatch, startMatch, startHand, act, randomAction, legalCards, beats, eventFor, viewFor, other,
  usableAbilities, useAbility, pickAbilities, finishPicks, hasPicked, restoreMatch, ABILITIES, LASTS,
} from './engine.js';
import { botAction, botPower } from './bot.js';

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

test('a hand with nothing above 10 is dealt again, on either side', () => {
  for (const hakem of [0, 1]) {
    for (const [hands, weak] of [[[WEAK, STRONG], [0]], [[STRONG, WEAK], [1]], [[WEAK, ['7D', '8D', '9D', '10D', '2D', '3D']], [0, 1]]]) {
      const { events } = dealFrom(hakem, hands, [PLAIN, STRONG]);
      assert.deepEqual(events.map((e) => e.t), ['shuffle', 'deal', 'shuffle', 'deal']);
      assert.deepEqual(events.filter((e) => e.t === 'shuffle').map((e) => e.weak), [undefined, weak]);
    }
    const { match } = dealFrom(hakem, [WEAK, STRONG], [PLAIN, STRONG]);
    assert.deepEqual(match.hands.map(ids), [ids(PLAIN.map(card)), ids(STRONG.map(card))]);
    assert.equal(match.hakem, hakem);
    assert.equal(match.turn, null);
    assert.equal(match.phase, 'pick');
    assert.deepEqual(match.scores, [2, 1]);
    assert.deepEqual(match.offers.map((own) => own.length), [4, 4]);
    assert.equal(new Set(ownedCards(match).map((c) => c.id)).size, 52);
  }
});

test('a second weak hand is kept, because the cards are dealt again only once', () => {
  for (const hakem of [0, 1]) {
    const { match, events } = dealFrom(hakem, [WEAK, STRONG], [STRONG, WEAK]);
    assert.deepEqual(events.map((e) => e.t), ['shuffle', 'deal', 'shuffle', 'deal']);
    assert.deepEqual(match.hands.map(ids), [ids(STRONG.map(card)), ids(WEAK.map(card))]);
    assert.equal(match.phase, 'pick');
  }
});

test('one jack is enough to keep the deal', () => {
  const { events } = dealFrom(0, [PLAIN, STRONG]);
  assert.deepEqual(events.map((e) => e.t), ['shuffle', 'deal']);
});

test('a new deal never shows the other hand', () => {
  const { events } = dealFrom(0, [WEAK, STRONG], [PLAIN, STRONG]);
  const seen = (viewer) => events.map((e) => eventFor(e, viewer)).filter((e) => e.t === 'deal').map((e) => e.hands.map((h) => h && ids(h)));
  const [weak, plain, strong] = [WEAK, PLAIN, STRONG].map((hand) => ids(hand.map(card)));
  assert.deepEqual(seen(0), [[weak, null], [plain, null]]);
  assert.deepEqual(seen(1), [[null, strong], [null, strong]]);
});

test('random deals are dealt again only when a hand is weak', () => {
  let again = 0;
  for (let i = 0; i < 1000; i++) {
    const match = createMatch();
    match.hakem = i % 2;
    const events = startHand(match);
    assert.ok(events.length <= 4);
    if (events.length > 2) again++;
    else for (const hand of match.hands) assert.ok(hand.some((c) => ['J', 'Q', 'K', 'A'].includes(c.rank)));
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

function chaosPlay(hands, abilities, changes = {}) {
  const match = createMatch(7, true);
  return Object.assign(match, {
    phase: 'play', hakem: 0, turn: 0, trump: 'H', hands: hands.map((h) => h.map(card)),
    abilities: abilities.map((own) => own.map((id) => ({ id, used: false }))),
    ...changes,
  });
}

const cardIds = (data) => new Set(JSON.stringify(data).match(/(?<=")(10|[2-9JQKA])[SHCD](?=")/g) || []);

test('each player picks 2 of 4 modifiers before hokm is named, only in chaos mode', () => {
  const plain = createMatch();
  startMatch(plain);
  assert.equal(plain.phase, 'trump');
  assert.deepEqual(plain.abilities, [[], []]);
  const match = createMatch(7, true);
  startMatch(match);
  assert.equal(match.phase, 'pick');
  for (const own of match.offers) {
    assert.equal(new Set(own).size, 4);
    assert.ok(own.every((id) => ABILITIES.includes(id)));
  }
  assert.ok(act(match, match.hakem, { type: 'trump', suit: 'H' }).error);
  const [mine, theirs] = match.offers;
  const missing = ABILITIES.find((id) => !mine.includes(id));
  for (const bad of [undefined, null, 'swap', [], [mine[0]], [mine[0], mine[0]], mine.slice(0, 3), [mine[0], missing], [mine[0], '__proto__']]) {
    assert.ok(pickAbilities(match, 0, bad).error);
  }
  assert.deepEqual(pickAbilities(match, 0, mine.slice(1, 3)).events, []);
  assert.ok(pickAbilities(match, 0, mine.slice(0, 2)).error);
  assert.equal(match.phase, 'pick');
  assert.deepEqual(viewFor(match, 0).offers, []);
  assert.deepEqual(viewFor(match, 0).abilities.map((a) => a.id), mine.slice(1, 3));
  assert.deepEqual(viewFor(match, 1).offers, theirs);
  assert.equal(viewFor(match, 1).theirAbilities, 0);
  assert.deepEqual(finishPicks(match), [{ t: 'picked' }]);
  assert.ok(hasPicked(match, 1));
  assert.equal(match.phase, 'trump');
  assert.equal(match.turn, match.hakem);
  assert.equal(viewFor(match, 1).theirAbilities, 2);
  assert.deepEqual(usableAbilities(match, match.hakem), []);
});

test('a modifier works once, only on your own turn, and never spends the turn', () => {
  const match = chaosPlay([['KS', '3C'], ['2S', 'AD']], [['spy', 'hurry'], ['hurry']]);
  assert.ok(useAbility(match, 1, 'hurry').error);
  assert.ok(useAbility(match, 0, 'fog').error);
  assert.ok(useAbility(match, 0, '__proto__').error);
  useAbility(match, 0, 'hurry');
  assert.equal(match.turn, 0);
  assert.ok(useAbility(match, 0, 'hurry').error);
});

test('peek shows the whole hand to one player only', () => {
  const match = chaosPlay([['KS', '3C'], ['2S', 'AD']], [['spy'], []]);
  const { events: [spied] } = useAbility(match, 0, 'spy');
  assert.deepEqual(ids(eventFor(spied, 0).hand), ['2S', 'AD']);
  assert.equal(eventFor(spied, 1).hand, undefined);
  assert.equal(cardIds(viewFor(match, 0)).has('AD'), false);
});

test('hurry lasts for the next 3 moves of the other player', () => {
  const match = chaosPlay([['KS', '3C', '4C', '5C'], ['2S', 'AD', '6C', '7C']], [['hurry'], []]);
  useAbility(match, 0, 'hurry');
  const left = [];
  for (let i = 0; i < 7; i++) {
    act(match, match.turn, randomAction(match));
    left.push(match.hurry[1]);
  }
  assert.equal(left[0], 3);
  assert.equal(left.at(-1), 0);
  assert.deepEqual(match.hurry[0], 0);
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

test('fog hides a hand from its own player for 2 cards and shuffles it after each one', () => {
  const match = chaosPlay([['KS', '3C', '4C'], ['2S', 'AS', '7H']], [['fog', 'swap'], []]);
  useAbility(match, 0, 'fog');
  assert.deepEqual([...cardIds(viewFor(match, 1))], []);
  const { events: [swapped] } = useAbility(match, 0, 'swap');
  assert.equal(eventFor(swapped, 1).gained, undefined);
  assert.equal(eventFor(swapped, 1).lost, undefined);
  assert.ok(match.fog[1].every((c) => match.hands[1].includes(c)));
  act(match, 0, { type: 'play', id: match.hands[0][0].id });
  assert.match(act(match, 1, { type: 'play', id: legalCards(match, 1)[0].id }).error, /not in your hand/);
  const { legal } = viewFor(match, 1);
  assert.deepEqual(legal, legalCards(match, 1).map((c) => `fog${match.fog[1].indexOf(c)}`));
  const first = act(match, 1, { type: 'play', id: legal[0] }).events;
  assert.equal(first[0].slot, legal[0]);
  assert.deepEqual(first.at(-1), { t: 'mist', p: 1 });
  assert.deepEqual(ids(match.fog[1]), ids(match.hands[1]));
  assert.deepEqual(viewFor(match, 1).hand, [{ id: 'fog0' }, { id: 'fog1' }]);
  while (match.fog[1]) {
    const mover = match.turn;
    const { events } = act(match, mover, randomAction(match));
    if (mover !== 1) continue;
    const clear = events.find((e) => e.t === 'clear');
    assert.equal(eventFor(clear, 0).hand, undefined);
    assert.deepEqual(eventFor(clear, 1).hand, match.hands[1]);
  }
  assert.deepEqual(viewFor(match, 1).hand, match.hands[1]);
});

test('the fog shuffle after each card is a new random order', () => {
  const stayed = Array.from({ length: 400 }, () => {
    const match = chaosPlay([['KS', '3C', '4C', '5C'], ['2S', 'AD', '7H', '8D']], [['fog'], []]);
    useAbility(match, 0, 'fog');
    act(match, 0, { type: 'play', id: 'KS' });
    const before = match.fog[1].filter((c) => c.id !== '2S').map((c) => c.id).join();
    act(match, 1, randomAction(match));
    return match.fog[1].map((c) => c.id).join() === before;
  }).filter(Boolean).length;
  assert.ok(stayed > 25 && stayed < 125, `${stayed} of 400 kept their order`);
});

test('take back brings back one of the last 3 cards you threw and throws one of yours', () => {
  const thrown = [['5D', 'KS', '2D', '3D'], ['QC']];
  const setUp = () => chaosPlay([['AS', '4C'], ['2S', 'AD']], [['rescue'], []], {
    phase: 'draw', drawn: card('6H'), stock: [card('7H'), card('8H'), card('9H')], discards: thrown.flat().map(card), thrown: thrown.map((own) => [...own]),
  });
  const match = setUp();
  assert.deepEqual(viewFor(match, 0).thrown.map((c) => c.id), ['KS', '3D', '2D']);
  assert.deepEqual(viewFor(match, 1).thrown, []);
  for (const bad of [{}, { take: 'KS' }, { give: '4C' }, { take: '5D', give: '4C' }, { take: 'QC', give: '4C' }, { take: 'KS', give: '2S' }, { take: 'KS', give: 'KS' }, { take: ['KS'], give: '4C' }]) {
    assert.ok(useAbility(match, 0, 'rescue', bad).error);
  }
  assert.deepEqual(match, setUp());
  const { events: [event] } = useAbility(match, 0, 'rescue', { take: 'KS', give: '4C' });
  assert.deepEqual(eventFor(event, 1), { t: 'rescue', p: 0 });
  assert.deepEqual(ids(match.hands[0]), ['AS', 'KS']);
  assert.equal(match.turn, 0);
  assert.equal(match.stock.length, 3);
  assert.equal(match.discards.length, 5);
  assert.ok(match.discards.some((c) => c.id === '4C') && !match.discards.some((c) => c.id === 'KS'));
});

test('take back still works after the draw until you play your first card', () => {
  const full = createDeck().slice(0, 13).map((c) => c.id);
  const match = chaosPlay([full, ['KH']], [['rescue'], []], { discards: [card('AD')], thrown: [['AD'], []] });
  assert.deepEqual(usableAbilities(match, 0), ['rescue']);
  match.hands[0].pop();
  assert.deepEqual(usableAbilities(match, 0), []);
  assert.equal(viewFor(match, 0).abilities[0].missed, true);
});

test('reroll trades 2 chosen cards for 2 thrown ones and shows them to nobody else', () => {
  const setUp = (theirs = []) => chaosPlay([['AS', '4C', '5C'], ['2S', 'AD', '3S']], [['reroll'], theirs], {
    discards: ['KD', 'QD', '9D', '8D'].map(card), thrown: [['KD', 'QD'], ['9D', '8D']],
  });
  const match = setUp();
  for (const bad of [{}, { ids: '4C' }, { ids: ['4C'] }, { ids: ['4C', '4C'] }, { ids: ['4C', '2S'] }, { ids: ['4C', '5C', 'AS'] }]) {
    assert.ok(useAbility(match, 0, 'reroll', bad).error);
  }
  const { events: [event] } = useAbility(match, 0, 'reroll', { ids: ['4C', '5C'] });
  assert.deepEqual(eventFor(event, 1), { t: 'reroll', p: 0 });
  assert.equal(match.hands[0].length, 3);
  assert.deepEqual(ids([...match.hands[0], ...match.discards]), ['4C', '5C', '8D', '9D', 'AS', 'KD', 'QD']);
  for (let i = 0; i < 40; i++) {
    const watched = setUp(['rescue']);
    useAbility(watched, 0, 'reroll', { ids: ['4C', '5C'] });
    assert.deepEqual(ids(watched.hands[0]), ['AS', 'KD', 'QD']);
  }
});

test('foresight shows both cards of a draw, blindfold hides them, and only the drawing player learns anything', () => {
  const match = createMatch(7, true);
  match.hakem = 0;
  startHand(match);
  finishPicks(match);
  match.abilities = [[{ id: 'foresee', used: false }], [{ id: 'blind', used: false }]];
  toDraw(match);
  const { events: [seen] } = useAbility(match, 0, 'foresee');
  assert.equal(eventFor(seen, 0).next, match.stock[0]);
  assert.equal(eventFor(seen, 1).next, undefined);
  assert.equal(viewFor(match, 0).next, match.stock[0]);
  assert.equal(viewFor(match, 1).next, null);
  act(match, 0, { type: 'draw', take: true });
  useAbility(match, 1, 'blind');
  for (let turns = 0; turns < LASTS.blind; turns++) {
    const { events } = act(match, 1, { type: 'draw', take: true });
    const peeked = events.at(-1);
    assert.deepEqual([...cardIds([eventFor(peeked, 0), eventFor(peeked, 1), viewFor(match, 0).drawn, viewFor(match, 0).next])], []);
    const first = match.drawn;
    const { events: [drew] } = act(match, 0, { type: 'draw', take: false });
    assert.equal(eventFor(drew, 0).first, first);
    assert.equal(eventFor(drew, 1).first, undefined);
  }
  assert.equal(match.foresee[0], LASTS.foresee - 1);
  act(match, 1, { type: 'draw', take: true });
  assert.equal(viewFor(match, 0).next, match.stock[0]);
});

test('chain locks the 2 best cards but never blocks following suit', () => {
  const match = chaosPlay([['KD', '3S', '4S', '5S', '6S'], ['2C', 'AC', 'AD', '2H', '4C']], [['chain'], []]);
  const { events: [event] } = useAbility(match, 0, 'chain');
  assert.deepEqual(eventFor(event, 0), { t: 'chain', p: 0 });
  assert.deepEqual(ids(eventFor(event, 1).cards), ['2H', 'AC']);
  assert.deepEqual(viewFor(match, 1).locked, ['2H', 'AC']);
  assert.deepEqual(viewFor(match, 0).locked, []);
  act(match, 0, { type: 'play', id: '3S' });
  assert.match(act(match, 1, { type: 'play', id: 'AC' }).error, /locked/);
  assert.deepEqual(ids(legalCards(match, 1)), ['2C', '4C', 'AD']);

  const forced = chaosPlay([['3H', '4S'], ['2H', '4C']], [['chain'], []]);
  useAbility(forced, 0, 'chain');
  act(forced, 0, { type: 'play', id: '3H' });
  assert.deepEqual(ids(legalCards(forced, 1)), ['2H']);
  assert.equal(act(forced, 1, { type: 'play', id: '2H' }).error, undefined);

  const swapped = chaosPlay([['3H'], ['AH']], [['chain', 'swap'], []]);
  useAbility(swapped, 0, 'chain');
  useAbility(swapped, 0, 'swap');
  assert.equal(swapped.lock[1], null);
});

test('double up makes the trick after this one count as 2, and a hand still ends at 7', () => {
  const match = chaosPlay([['AS', 'AC', '2C'], ['2S', '3C', '4C']], [['double'], []], { tricks: [4, 0] });
  useAbility(match, 0, 'double');
  act(match, 0, { type: 'play', id: 'AS' });
  assert.equal(act(match, 1, { type: 'play', id: '2S' }).events[1].worth, undefined);
  assert.deepEqual(match.tricks, [5, 0]);
  assert.equal(viewFor(match, 1).double, true);
  act(match, 0, { type: 'play', id: 'AC' });
  assert.equal(act(match, 1, { type: 'play', id: '3C' }).events[1].worth, 2);
  assert.deepEqual(match.tricks, [7, 0]);
  assert.deepEqual(match.piles, [2, 0]);
  assert.equal(match.result.kot, true);

  const last = chaosPlay([['AS', 'AC'], ['2S', '3C']], [['double'], []], { tricks: [5, 3] });
  useAbility(last, 0, 'double');
  for (const id of ['AS', '2S', 'AC', '3C']) act(last, last.turn, { type: 'play', id });
  assert.deepEqual(last.result.tricks, [7, 3]);
});

function allowedIds(match, viewer, before, events) {
  const seen = new Set(events.filter((e) => e.t === 'play').map((e) => e.card.id));
  const add = (cards) => cards.forEach((c) => seen.add(c.id));
  add(match.trick.map((t) => t.card));
  if (!before.fogged) add(before.hand);
  if (!match.fog[viewer]) add(match.hands[viewer]);
  if (!match.fog[viewer]) add(match.discards.filter((c) => match.thrown[viewer].includes(c.id)));
  if (match.turn === viewer && match.phase === 'draw' && match.blind[viewer] === 0) {
    add([match.drawn]);
    if (match.foresee[viewer] > 0) add([match.stock[0]]);
  }
  for (const e of events) if (e.t === 'spy' && e.p === viewer) add(match.hands[other(viewer)]);
  return seen;
}

test('in random chaos matches all 52 cards are accounted for and nothing hidden is sent, after every step', () => {
  const spent = new Set();
  for (let i = 0; i < 150; i++) {
    let match = createMatch(3, true);
    startMatch(match);
    let played = [];
    let steps = 0;
    const check = (events) => {
      played.push(...events.filter((e) => e.t === 'play').map((e) => e.card));
      const cards = [...ownedCards(match), ...played.filter((c) => !match.trick.some((x) => x.card.id === c.id))];
      assert.equal(cards.length, 52);
      assert.equal(new Set(cards.map((c) => c.id)).size, 52);
      if (match.phase !== 'play') return;
      assert.ok(Math.abs(match.hands[0].length - match.hands[1].length) <= 1);
      assert.equal(match.discards.length, 26);
    };
    while (match.phase !== 'matchOver') {
      if (match.phase === 'handOver') {
        startHand(match);
        played = [];
      }
      finishPicks(match);
      if (steps % 7 === 0) match = restoreMatch(JSON.parse(JSON.stringify(match)));
      const p = match.turn;
      const before = match.hands.map((hand, q) => ({ hand: [...hand], fogged: Boolean(match.fog[q]) }));
      const [power] = usableAbilities(match, p);
      let done = null;
      if (power && steps % 3 === 0) {
        const hand = shuffle(match.hands[p]).map((c) => c.id);
        const choice = { take: match.thrown[p].at(-1), give: hand[0], ids: hand.slice(0, 2) };
        done = useAbility(match, p, power, choice);
        spent.add(power);
      } else done = act(match, p, i % 2 && p === 0 ? botAction(match) : randomAction(match));
      assert.equal(done.error, undefined);
      check(done.events);
      for (const viewer of [0, 1]) {
        const allowed = allowedIds(match, viewer, before[viewer], done.events);
        for (const id of cardIds([viewFor(match, viewer), done.events.map((e) => eventFor(e, viewer))])) {
          assert.ok(allowed.has(id), `player ${viewer} was sent ${id} by ${JSON.stringify(done.events.map((e) => e.t))}`);
        }
      }
      assert.ok(steps++ < 3000);
    }
  }
  assert.deepEqual([...spent].sort(), [...ABILITIES].sort());
});

test('the bot uses every modifier with a valid choice', () => {
  const spent = new Set();
  for (let i = 0; i < 250; i++) {
    const match = createMatch(7, true);
    match.hakem = i % 2;
    startHand(match);
    finishPicks(match);
    while (match.turn !== null) {
      const p = match.turn;
      const power = botPower(match);
      if (power) {
        assert.equal(useAbility(match, p, power.id, power).error, undefined);
        spent.add(power.id);
      }
      assert.equal(act(match, p, botAction(match)).error, undefined);
    }
  }
  assert.deepEqual([...spent].sort(), [...ABILITIES].sort());
});

test('a chaos hand saved before modifiers could be picked goes on with what it had', () => {
  const match = chaosPlay([['KS', '3C', '5C'], ['2S', 'AD', '6C']], [['spy', 'fog'], ['hurry']]);
  useAbility(match, 0, 'fog');
  const saved = JSON.parse(JSON.stringify(match));
  for (const key of ['offers', 'fogLeft', 'foresee', 'blind', 'lock', 'seen', 'thrown', 'double', 'piles', 'players']) delete saved[key];
  saved.hurry = [false, true];
  const back = restoreMatch(saved);
  assert.deepEqual(back.fogLeft, [0, 1]);
  assert.equal(viewFor(back, 1).effects.length, 2);
  act(back, 0, { type: 'play', id: 'KS' });
  act(back, 1, { type: 'play', id: viewFor(back, 1).legal[0] });
  assert.equal(back.fog[1], null);
  assert.equal(back.hurry[1], 0);
  while (back.turn !== null && back.hands[back.turn].length > 0) assert.equal(act(back, back.turn, randomAction(back)).error, undefined);
});
