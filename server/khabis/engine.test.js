import test from 'node:test';
import assert from 'node:assert/strict';
import {
  act, call, canDraw, catchOut, createDeck, createMatch, eventFor, legalCards, restoreMatch, shuffle, startHand, startMatch, viewFor, WATCHER,
} from './engine.js';
import { botAction } from './bot.js';
import { cleanOptions, DEFAULTS, handWorth } from '../../client/src/khabis/options.js';

const card = (id) => ({ id, rank: id.replace(/[SHCD]\d?$/, ''), suit: id.match(/[SHCD]/)[0] });
const cards = (text) => (text ? text.split(' ').map(card) : []);

function table(hands, { top = '5S', stock = '3C 4C 6C 9C QC KC 3D 4D 6D 9D', options, turn = 0, dir = 1 } = {}) {
  const match = createMatch(hands.length, options);
  Object.assign(match, { phase: 'play', turn, dir, starter: turn, hands: hands.map(cards), stock: cards(stock), pile: cards(top), suit: card(top.split(' ').at(-1)).suit });
  return match;
}

const ids = (list) => list.map((c) => c.id).join(' ');
const play = (match, id, more = {}) => {
  const outcome = act(match, match.turn, { type: 'play', id, ...more });
  assert.equal(outcome.error, undefined);
  return outcome.events;
};
const draw = (match) => {
  const outcome = act(match, match.turn, { type: 'draw' });
  assert.equal(outcome.error, undefined);
  return outcome.events;
};
const names = (events) => events.map((e) => e.t).join(' ');

test('one deck up to 5 players, two decks for 6, every card once', () => {
  assert.equal(createDeck(5).length, 52);
  assert.equal(createDeck(6).length, 104);
  assert.equal(createDeck(3, { plus: 'on' }).length, 52);
  assert.equal(createDeck(4, { plus: 'on' }).length, 104);
  assert.equal(new Set(createDeck(6).map((c) => c.id)).size, 104);
});

test('unknown options fall back to the usual rules', () => {
  assert.deepEqual(cleanOptions({ cards: 40, end: 100, two: null, eight: 'win', extra: 1 }), { ...DEFAULTS, eight: 'win' });
  assert.deepEqual(cleanOptions(null), DEFAULTS);
});

test('everyone gets 7 cards and a special first card goes back in the deck', () => {
  const plain = createDeck(3).filter((c) => !['7S', 'JH', '9D'].includes(c.id));
  const deck = [...plain.slice(0, 21), card('7S'), card('JH'), card('9D'), ...plain.slice(21)];
  const match = createMatch(3);
  const events = startMatch(match, deck, 2);
  assert.equal(names(events), 'shuffle deal open');
  assert.deepEqual(match.hands.map((h) => h.length), [7, 7, 7]);
  assert.equal(ids(match.pile), '9D');
  assert.equal(ids(events[2].buried), '7S JH');
  assert.equal(match.turn, 2);
  assert.equal(match.stock.length, 30);
  assert.ok(match.stock.some((c) => c.id === '7S') && match.stock.some((c) => c.id === 'JH'));
});

test('a card has to match the suit or the number, and a jack goes on anything', () => {
  const match = table(['5H 9S 9H JD 7C', '3H']);
  assert.equal(ids(legalCards(match, 0)), '5H 9S JD');
  assert.deepEqual(legalCards(match, 1), []);
  assert.equal(act(match, 0, { type: 'play', id: '9H' }).error, 'Match the suit or the number');
  assert.equal(act(match, 0, { type: 'play', id: 'KS' }).error, 'That card is not in your hand');
  assert.equal(act(match, 1, { type: 'play', id: '3H' }).error, 'Not your turn');
});

test('you only draw when nothing fits, and a drawn card that fits has to be played', () => {
  const match = table(['9H 3D', '3H 4H'], { stock: '6S 6D' });
  assert.equal(canDraw(match, 0), true);
  assert.equal(draw(match)[0].plays, true);
  assert.equal(match.turn, 0);
  assert.equal(ids(legalCards(match, 0)), '6S');
  assert.equal(act(match, 0, { type: 'draw' }).error, 'You have a card you can play');
  play(match, '6S');
  assert.equal(match.turn, 1);
  assert.equal(draw(match)[0].plays, true);
});

test('a drawn card that does not fit is kept and the turn passes', () => {
  const match = table(['9H 3D', '3H 4H'], { stock: '6D' });
  assert.equal(draw(match)[0].plays, false);
  assert.equal(match.turn, 1);
  assert.equal(ids(match.hands[0]), '9H 3D 6D');
});

test('sevens add up, only a 7 answers, and whoever pays loses the turn', () => {
  const match = table(['7S 3S', '7H JS 7C', 'JD KS', '9D 9H']);
  assert.deepEqual(play(match, '7S').at(-1), { t: 'seven', p: 0, to: 1, due: 2 });
  assert.equal(ids(legalCards(match, 1)), '7H 7C');
  assert.equal(act(match, 1, { type: 'play', id: 'JS', suit: 'H' }).error, 'Play a 7 or take the cards');
  assert.equal(canDraw(match, 1), true);
  play(match, '7H');
  assert.equal(match.due, 4);
  assert.deepEqual(legalCards(match, 2), []);
  const [paid] = draw(match);
  assert.equal(paid.t, 'pay');
  assert.equal(paid.n, 4);
  assert.equal(match.hands[2].length, 6);
  assert.equal(match.due, 0);
  assert.equal(match.turn, 3);
  assert.equal(ids(legalCards(match, 3)), '9H');
});

test('a jack can go on a 7 that was already paid', () => {
  const match = table(['7S 3S', '9H', 'JD KC 4C']);
  play(match, '7S');
  draw(match);
  assert.equal(ids(legalCards(match, 2)), 'JD');
});

test('a jack needs a suit and the next player has to follow it', () => {
  const match = table(['JD 3S', '5H 9C', '4H']);
  assert.equal(act(match, 0, { type: 'play', id: 'JD' }).error, 'Pick a suit');
  assert.equal(match.hands[0].length, 2);
  assert.equal(names(play(match, 'JD', { suit: 'C' })), 'play suit');
  assert.equal(ids(legalCards(match, 1)), '9C');
});

test('an ace skips the next player, and with 2 players you go again', () => {
  const three = table(['AS 3S', '5H', '4H']);
  assert.equal(play(three, 'AS').at(-1).skipped, 1);
  assert.equal(three.turn, 2);
  const two = table(['AS 3S', '5H']);
  play(two, 'AS');
  assert.equal(two.turn, 0);
});

test('a 10 turns the direction and does nothing to the order of 2 players', () => {
  const four = table(['10S 3S', '5H', '4H', '4D']);
  play(four, '10S');
  assert.equal(four.dir, -1);
  assert.equal(four.turn, 3);
  const two = table(['10S 3S', '5H']);
  play(two, '10S');
  assert.equal(two.turn, 1);
});

test('a 2 makes the chosen player take a card from the deck', () => {
  const match = table(['2S 3S 4S', '5H', '4H'], { stock: '9C 6C' });
  assert.equal(act(match, 0, { type: 'play', id: '2S' }).error, 'Pick a player');
  assert.equal(act(match, 0, { type: 'play', id: '2S', target: 0 }).error, 'Pick a player');
  assert.equal(act(match, 0, { type: 'play', id: '2S', target: 9 }).error, 'Pick a player');
  const events = play(match, '2S', { target: 2 });
  assert.equal(events.at(-1).from, 'deck');
  assert.equal(ids(match.hands[2]), '4H 9C');
  assert.equal(match.turn, 1);
});

test('with the hand option a 2 gives away one of your cards, but never your last one', () => {
  const options = { two: 'hand' };
  const match = table(['2S 3S 4S', '5H'], { options });
  const [, gift] = play(match, '2S');
  assert.equal(gift.from, 'hand');
  assert.equal(match.hands[0].length, 1);
  assert.equal(match.hands[1].length, 2);
  assert.deepEqual(match.silent, [0]);
  const last = table(['2S 3S', '5H'], { options });
  assert.equal(play(last, '2S')[1].from, 'deck');
  assert.equal(last.hands[0].length, 1);
});

test('an 8 gives another turn, and you draw when nothing goes on it', () => {
  const match = table(['8S 3S 9H', '5H', '4H'], { stock: '6D' });
  assert.equal(play(match, '8S').at(-1).t, 'again');
  assert.equal(match.turn, 0);
  play(match, '3S');
  assert.equal(match.turn, 1);
  const stuck = table(['8S 3H 9H', '5H', '4H'], { stock: '6D' });
  play(stuck, '8S');
  draw(stuck);
  assert.equal(stuck.turn, 1);
  assert.equal(stuck.again, false);
});

test('you cannot finish on an 8 unless the table allows it', () => {
  const match = table(['8S', '5H', '4H'], { stock: '6D 6S' });
  play(match, '8S');
  assert.equal(match.phase, 'play');
  assert.equal(canDraw(match, 0), true);
  draw(match);
  assert.equal(match.turn, 1);
  assert.deepEqual(match.silent, [0]);
  const lucky = table(['8S', '5H', '4H'], { stock: '6S 6D' });
  play(lucky, '8S');
  draw(lucky);
  play(lucky, '6S');
  assert.equal(lucky.phase, 'handOver');
  const loose = table(['8S', '5H'], { options: { eight: 'win' } });
  assert.equal(play(loose, '8S').at(-1).t, 'hand');
});

test('points: face value, 7 is 0, jack 20, ace 11, queen 3, king 4', () => {
  assert.equal(handWorth(cards('2S 7H 10D JC QC KC AC')), 2 + 0 + 10 + 20 + 3 + 4 + 11);
  const match = table(['5H', 'JC 7D', '10H AH']);
  const end = play(match, '5H').at(-1);
  assert.deepEqual(end.points, [0, 20, 21]);
  assert.deepEqual(match.scores, [0, 20, 21]);
  assert.equal(match.phase, 'handOver');
  assert.equal(match.starter, 0);
  startHand(match);
  assert.equal(match.turn, 0);
  assert.deepEqual(match.scores, [0, 20, 21]);
});

test('finishing on a jack doubles the points of the others and needs no suit', () => {
  const match = table(['JH', '10C', '3H']);
  const end = play(match, 'JH').at(-1);
  assert.equal(end.doubled, true);
  assert.deepEqual(end.points, [0, 20, 6]);
});

test('the match ends at the limit and the lowest total wins', () => {
  const match = table(['5H', 'JC', '3H']);
  match.scores = [40, 85, 12];
  const end = play(match, '5H').at(-1);
  assert.equal(end.matchOver, true);
  assert.equal(match.phase, 'matchOver');
  assert.deepEqual(end.order, [2, 0, 1]);
});

test('until one is left: players drop out in order and effects skip them', () => {
  const match = table(['AS', '5H 5C', '4H 9S', '4D KD'], { options: { end: 'last' } });
  const events = play(match, 'AS');
  assert.equal(names(events), 'play out skip');
  assert.equal(match.turn, 2);
  play(match, '9S');
  assert.equal(match.turn, 3);
  draw(match);
  assert.equal(match.turn, 1);
  match.hands[1] = cards('9H');
  play(match, '9H');
  assert.deepEqual(match.out, [0, 1]);
  assert.equal(match.turn, 2);
  const end = play(match, '4H').at(-1);
  assert.deepEqual(end.order, [0, 1, 2, 3]);
  assert.equal(match.phase, 'matchOver');
});

test('until one is left: a jack that empties a hand still names a suit, and a last 7 still has to be paid', () => {
  const jack = table(['JS', '5H 5C', '4H 9C'], { options: { end: 'last' } });
  assert.equal(act(jack, 0, { type: 'play', id: 'JS' }).error, 'Pick a suit');
  play(jack, 'JS', { suit: 'C' });
  assert.equal(ids(legalCards(jack, 1)), '5C');
  const seven = table(['7S', '5H 5C', '4H 9C'], { options: { end: 'last' } });
  play(seven, '7S');
  assert.equal(seven.due, 2);
  assert.equal(seven.turn, 1);
});

test('last card: say it, or get caught and take one', () => {
  const match = table(['5H 3S', '9H 4H', '4C KH'], { stock: '6D 6S 6H' });
  play(match, '5H');
  assert.deepEqual(match.silent, [0]);
  assert.equal(catchOut(match, 0, 0).error, 'Too late for that');
  const { events } = catchOut(match, 2, 0);
  assert.equal(events[0].t, 'caught');
  assert.equal(match.hands[0].length, 2);
  assert.equal(match.turn, 1);
  assert.equal(catchOut(match, 2, 0).error, 'Too late for that');
  play(match, '9H');
  assert.equal(call(match, 1).events[0].t, 'call');
  assert.equal(catchOut(match, 2, 1).error, 'Too late for that');
  assert.equal(call(match, 1).error, 'Too late for that');
  const off = table(['5H 3S', '9H 4H'], { options: { call: 'off' } });
  play(off, '5H');
  assert.deepEqual(off.silent, []);
});

test('finishing before anyone notices costs nothing, and a card from a 2 ends the call', () => {
  const quick = table(['8S 5S', '9H 4H']);
  play(quick, '8S');
  assert.deepEqual(quick.silent, [0]);
  assert.equal(play(quick, '5S').at(-1).t, 'hand');
  const helped = table(['5H 3S', '2H 4H 4C', '4C KH']);
  play(helped, '5H');
  play(helped, '2H', { target: 0 });
  assert.deepEqual(helped.silent, []);
});

test('an empty deck is refilled from the played cards and the top card stays', () => {
  const match = table(['9H', '3H 4H', '3C'], { top: 'KH QH 5S', stock: '' });
  const events = draw(match);
  assert.equal(names(events), 'refill draw');
  assert.equal(ids(match.pile), '5S');
  assert.equal(match.stock.length, 1);
  const none = table(['9H', '3H 4H'], { stock: '' });
  assert.equal(draw(none)[0].n, 0);
  assert.equal(none.turn, 1);
});

test('nobody is sent the hands of others, the deck or what others draw', () => {
  const match = createMatch(6, { two: 'hand' });
  const all = startMatch(match);
  const secret = (viewer) => [...match.stock, ...match.hands.flatMap((hand, p) => (p === viewer ? [] : hand))].map((c) => `"${c.id}"`);
  const check = (events) => {
    for (const viewer of [WATCHER, 0, 1, 2, 3, 4, 5]) {
      const text = JSON.stringify([viewFor(match, viewer), events.filter((e) => e.t !== 'open').map((e) => eventFor(e, viewer))]);
      const known = events.filter((e) => e.t === 'give' && e.from === 'hand' && e.p === viewer).flatMap((e) => e.cards.map((c) => `"${c.id}"`));
      for (const id of secret(viewer)) if (!known.includes(id)) assert.ok(!text.includes(id), `${viewer} sees ${id}`);
    }
  };
  check(all);
  for (let i = 0; i < 300 && match.phase === 'play'; i++) {
    const { events } = act(match, match.turn, botAction(match));
    if (match.phase === 'play' && !events.some((e) => e.t === 'refill')) check(events);
  }
});

test('2000 bot games of every kind end, with every card accounted for', () => {
  const kinds = [{}, { end: 'last' }, { cards: 5, two: 'hand' }, { eight: 'win', end: '200' }, { end: 'last', two: 'hand', call: 'off' }, { plus: 'on' }, { plus: 'on', end: 'last', cards: 5 }];
  let turns = 0;
  for (let game = 0; game < 2000; game++) {
    const players = 2 + (game % 7);
    let match = createMatch(players, kinds[game % kinds.length]);
    const deck = createDeck(players, match.options);
    startMatch(match, shuffle(deck));
    let hands = 0;
    while (match.phase !== 'matchOver') {
      if (match.phase === 'handOver') {
        if (++hands > 2) break;
        startHand(match);
      }
      if (game % 50 === 0) match = restoreMatch(JSON.parse(JSON.stringify(match)));
      const { error } = act(match, match.turn, botAction(match));
      assert.equal(error, undefined);
      const all = [...match.hands.flat(), ...match.stock, ...match.pile];
      assert.equal(all.length, deck.length);
      if (turns % 97 === 0) assert.equal(new Set(all.map((c) => c.id)).size, all.length);
      assert.ok(match.phase !== 'play' || !match.out.includes(match.turn));
      turns += 1;
      assert.ok(turns < 3e6);
    }
  }
});

test('two cards with the same number go together when one of them fits', () => {
  const match = table(['9S 9H 4C KD', '3H 4H']);
  const events = play(match, '9S', { mate: '9H' });
  assert.deepEqual(events, [{ t: 'play', p: 0, card: card('9S'), left: 3, more: true }, { t: 'play', p: 0, card: card('9H'), left: 2 }]);
  assert.equal(ids(match.pile), '5S 9S 9H');
  assert.equal(match.suit, 'H');
  assert.equal(match.turn, 1);
});

test('a pair is refused when the numbers differ, the first card does not fit or it is not there', () => {
  const match = table(['9S 9H 4S', '3H 4H']);
  const tries = [['9S', '4S'], ['9S', '9S'], ['9S', '9D'], ['9S', null], ['9S', { id: '9H' }], ['9H', '9S']];
  for (const [id, mate] of tries) assert.ok(act(match, 0, { type: 'play', id, mate }).error, `${id} ${mate}`);
  assert.equal(match.hands[0].length, 3);
  assert.equal(match.turn, 0);
});

test('both cards of a special pair count', () => {
  const seven = table(['7S 7H 4C', '3H', '4H']);
  assert.deepEqual(play(seven, '7S', { mate: '7H' }).at(-1), { t: 'seven', p: 0, to: 1, due: 4, double: true });
  const passed = table(['7S 7H 4C', '3H', '4H']);
  passed.due = 2;
  play(passed, '7S', { mate: '7H' });
  assert.equal(passed.due, 6);
  const ace = table(['AS AH 4C', '3H', '4H', '6H']);
  assert.deepEqual(play(ace, 'AS', { mate: 'AH' }).slice(2).map((e) => e.skipped), [1, 2]);
  assert.equal(ace.turn, 3);
  const duel = table(['AS AH 4C', '3H']);
  play(duel, 'AS', { mate: 'AH' });
  assert.equal(duel.turn, 0);
  const ten = table(['10S 10H 4C', '3H', '4H']);
  assert.equal(names(play(ten, '10S', { mate: '10H' })), 'play play turn turn');
  assert.deepEqual([ten.dir, ten.turn], [1, 1]);
  const eight = table(['8S 8H 4C', '3H']);
  play(eight, '8S', { mate: '8H' });
  assert.deepEqual([eight.turn, eight.again], [0, true]);
  const jack = table(['JS JH 4C', '3H']);
  play(jack, 'JS', { mate: 'JH', suit: 'D' });
  assert.equal(jack.suit, 'D');
});

test('two 2s give 2 cards to one player, from the deck or your hand', () => {
  const deck = table(['2S 2H 4C', '3H', '4H']);
  assert.equal(play(deck, '2S', { mate: '2H', target: 2 }).at(-1).n, 2);
  assert.deepEqual(deck.hands.map((h) => h.length), [1, 1, 3]);
  const own = table(['2S 2H 4C 6C 9D', '3H', '4H'], { options: { two: 'hand' } });
  play(own, '2S', { mate: '2H', target: 1 });
  assert.deepEqual(own.hands.map((h) => h.length), [1, 3, 1]);
  assert.deepEqual(own.silent, [0]);
  const last = table(['2S 2H 4C 6C', '3H', '4H'], { options: { two: 'hand' } });
  assert.deepEqual(play(last, '2S', { mate: '2H', target: 1 }).slice(2).map((e) => [e.from, e.n]), [['hand', 1], ['deck', 1]]);
  assert.deepEqual(last.hands.map((h) => h.length), [1, 3, 1]);
});

test('a pair can end the hand, but not with 8s, and going down to 1 card needs the call', () => {
  const win = table(['9S 9H', '3H 4H']);
  assert.equal(names(play(win, '9S', { mate: '9H' })), 'play play hand');
  assert.equal(win.result.winner, 0);
  const jacks = table(['JS JH', '3H 4H']);
  play(jacks, 'JS', { mate: 'JH' });
  assert.equal(jacks.result.doubled, true);
  const eights = table(['8S 8H', '3H 4H']);
  play(eights, '8S', { mate: '8H' });
  assert.deepEqual([eights.phase, eights.turn], ['play', 0]);
  const one = table(['9S 9H 4C', '3H 4H']);
  play(one, '9S', { mate: '9H' });
  assert.deepEqual(one.silent, [0]);
});

test('a card you just drew can take its pair with it', () => {
  const match = table(['9H KD 4C', '3H 4H'], { stock: '9S 4D' });
  draw(match);
  assert.ok(act(match, 0, { type: 'play', id: '9H', mate: '9S' }).error);
  play(match, '9S', { mate: '9H' });
  assert.equal(ids(match.hands[0]), 'KD 4C');
});

test('bots play pairs and keep their jacks apart until the end', () => {
  assert.equal(botAction(table(['9S 9H 4C', '3H 4H'])).mate, '9H');
  assert.equal(botAction(table(['JS JH 4C', '3H 4H'])).mate, undefined);
  assert.equal(botAction(table(['JS JH', '3H 4H'])).mate, 'JH');
});

const PLUS = { plus: 'on' };

test('+: bots do not pass the jacks around forever when the deck runs out', () => {
  const hands = [
    'KS 4C 2D QC 4D 9C 2C KC 6C 5C QS 2S AD 3D 9D 7C AC 3C 10C 8C',
    'KD 3H QH 2H 3S 4S 6S 10D KH 5D 8D 9H 5S 6H 6D 7H 4H 7S 8S 7D QD 9S 8H 5H AS AH 10H 10S JC',
  ];
  const match = table(hands, { top: 'JS JD JH', stock: '', options: PLUS, turn: 1 });
  match.suit = 'C';
  let turns = 0;
  while (match.phase === 'play' && turns < 20000) {
    assert.equal(act(match, match.turn, botAction(match)).error, undefined);
    turns += 1;
  }
  assert.notEqual(match.phase, 'play');
});

test('+: you take cards until one fits, and have to play that one', () => {
  const match = table(['3H 4H', '6C 9C'], { stock: '3C 4D 6D 9S KC', options: PLUS });
  const [event] = draw(match);
  assert.equal(event.n, 4);
  assert.equal(ids(event.cards), '3C 4D 6D 9S');
  assert.equal(event.plays, true);
  assert.equal(match.turn, 0);
  assert.equal(ids(legalCards(match, 0)), '9S');
  assert.equal(canDraw(match, 0), false);
  assert.equal(eventFor(event, 1).cards, undefined);
  assert.equal(eventFor(event, 1).n, 4);
  play(match, '9S');
  assert.equal(match.turn, 1);
  assert.equal(match.hands[0].length, 5);
});

test('+: a waiting 7 is paid once and the turn is over', () => {
  const match = table(['3H 4H', '6C'], { top: '7S', stock: '3C 4D 6D 9S', options: PLUS });
  match.due = 2;
  assert.equal(names(draw(match)), 'pay');
  assert.equal(match.hands[0].length, 4);
  assert.equal(match.turn, 1);
});

test('+: when the deck runs out the played cards come back and the search goes on', () => {
  const match = table(['3H 4H', '6C'], { top: '9S KS 5S', stock: '3C 4D', options: PLUS });
  const events = draw(match);
  assert.equal(names(events), 'draw refill draw');
  assert.equal(events[0].n, 2);
  assert.equal(events[2].n, 1);
  assert.equal(events[2].plays, true);
  assert.equal(match.turn, 0);
  assert.equal(ids(match.pile), '5S');
});

test('+: with no cards left at all the turn passes', () => {
  const some = table(['3H 4H', '6C'], { stock: '3C 4D', options: PLUS });
  const [event] = draw(some);
  assert.equal(event.n, 2);
  assert.equal(event.plays, false);
  assert.equal(some.turn, 1);
  const none = table(['3H 4H', '6C'], { stock: '', options: PLUS });
  assert.equal(names(draw(none)), 'draw');
  assert.equal(none.turn, 1);
});

test('a table saved before + existed goes on as a normal table', () => {
  const saved = JSON.parse(JSON.stringify(table(['3H 4H', '6C'], { stock: '3C 9S' })));
  delete saved.options.plus;
  const match = restoreMatch(saved);
  assert.equal(match.options.plus, 'off');
  assert.equal(draw(match)[0].n, 1);
  assert.equal(match.turn, 1);
});
