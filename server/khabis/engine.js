import { randomInt } from 'crypto';
import { SPECIAL_RANKS, PENALTY, cleanOptions, deckCount, handWorth, limitOf } from '../../client/src/khabis/options.js';

export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const PILE_SHOWN = 6;

export function createDeck(players = 2, options) {
  return Array.from({ length: deckCount(players, options) }, (_, copy) => SUITS.flatMap((suit) => RANKS.map((rank) => ({ id: `${rank}${suit}${copy || ''}`, rank, suit })))).flat();
}

export function shuffle(cards) {
  const a = [...cards];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const seats = (match) => Array.from({ length: match.players }, (_, p) => p);
const top = (match) => match.pile.at(-1);
const isSpecial = (card) => SPECIAL_RANKS.includes(card.rank);
export const inPlay = (match) => seats(match).filter((p) => !match.out.includes(p));

export function createMatch(players = 4, options = {}) {
  return {
    players,
    options: cleanOptions(options),
    scores: Array(players).fill(0),
    phase: 'idle',
    starter: null,
    turn: null,
    dir: 1,
    hands: Array.from({ length: players }, () => []),
    stock: [],
    pile: [],
    suit: null,
    due: 0,
    again: false,
    drawn: null,
    silent: [],
    out: [],
    result: null,
  };
}

export const restoreMatch = (saved) => ({ ...createMatch(saved.players, saved.options), ...saved, options: cleanOptions(saved.options) });

export function startMatch(match, deck, first = randomInt(match.players)) {
  match.scores = match.scores.map(() => 0);
  match.starter = first;
  return startHand(match, deck);
}

export function startHand(match, deck = shuffle(createDeck(match.players, match.options))) {
  const { players, starter, options } = match;
  const stock = [...deck];
  const hands = seats(match).map(() => []);
  for (let i = 0; i < options.cards * players; i++) hands[(starter + i) % players].push(stock.shift());
  const buried = [];
  while (isSpecial(stock[0])) buried.push(stock.shift());
  const first = stock.shift();
  Object.assign(match, {
    phase: 'play',
    turn: starter,
    dir: 1,
    hands,
    stock: buried.length > 0 ? shuffle([...stock, ...buried]) : stock,
    pile: [first],
    suit: first.suit,
    due: 0,
    again: false,
    drawn: null,
    silent: [],
    out: [],
    result: null,
  });
  return [{ t: 'shuffle' }, { t: 'deal', first: starter, hands: hands.map((hand) => [...hand]) }, { t: 'open', buried, card: first }];
}

function after(match, p) {
  let q = p;
  do q = (q + match.dir + match.players) % match.players;
  while (match.out.includes(q));
  return q;
}

export const nextSeat = after;

export const fits = (match, card) => (match.due > 0 ? card.rank === '7' : card.rank === 'J' || card.suit === match.suit || card.rank === top(match).rank);

export function legalCards(match, p) {
  if (match.phase !== 'play' || match.turn !== p) return [];
  if (match.drawn) return match.hands[p].filter((card) => card.id === match.drawn);
  return match.hands[p].filter((card) => fits(match, card));
}

export const canDraw = (match, p) => match.phase === 'play' && match.turn === p && !match.drawn && (match.due > 0 || legalCards(match, p).length === 0);

function pull(match, p, n, events) {
  if (match.stock.length < n && match.pile.length > 1) {
    match.stock.push(...shuffle(match.pile.slice(0, -1)));
    match.pile = match.pile.slice(-1);
    events.push({ t: 'refill', stock: match.stock.length });
  }
  const cards = match.stock.splice(0, n);
  match.hands[p] = [...match.hands[p], ...cards];
  if (cards.length > 0) speak(match, p);
  return cards;
}

function speak(match, p) {
  match.silent = match.silent.filter((q) => q !== p);
}

function pass(match, p) {
  match.again = false;
  match.drawn = null;
  match.turn = after(match, p);
}

function drawOne(match, p, events) {
  const cards = pull(match, p, 1, events);
  const plays = cards.length > 0 && fits(match, cards[0]);
  events.push({ t: 'draw', p, n: cards.length, cards, plays });
  return plays ? cards[0] : null;
}

function drawUntilFit(match, p, events) {
  let taken = [];
  let found = null;
  const show = () => events.push({ t: 'draw', p, n: taken.length, cards: taken, plays: Boolean(found) });
  while (!found) {
    const refills = [];
    const [card] = pull(match, p, 1, refills);
    if (refills.length > 0) {
      if (taken.length > 0) show();
      events.push(...refills);
      taken = [];
    }
    if (!card) break;
    taken.push(card);
    if (fits(match, card)) found = card;
  }
  if (taken.length > 0 || events.length === 0) show();
  return found;
}

function draw(match, p) {
  if (!canDraw(match, p)) return { error: 'You have a card you can play' };
  const events = [];
  const { due } = match;
  const empty = match.hands[p].length === 0;
  if (due > 0) {
    const cards = pull(match, p, due, events);
    match.due = 0;
    events.push({ t: 'pay', p, n: cards.length, cards });
    pass(match, p);
    return { events };
  }
  const found = match.options.plus === 'on' ? drawUntilFit(match, p, events) : drawOne(match, p, events);
  if (found) match.drawn = found.id;
  else {
    if (empty && match.options.call === 'on' && match.hands[p].length === 1) match.silent.push(p);
    pass(match, p);
  }
  return { events };
}

export const targetsOf = (match, p) => inPlay(match).filter((q) => q !== p);

export const endsHand = (match, card, left) => left === 0 && (card.rank !== '8' || match.options.eight === 'win') && (match.options.end !== 'last' || inPlay(match).length === 2);

function give(match, p, to, n, events) {
  const own = match.options.two === 'hand' && match.hands[p].length > 1;
  if (!own) {
    const cards = pull(match, to, n, events);
    events.push({ t: 'give', p, to, from: 'deck', n: cards.length, cards });
    return;
  }
  const card = match.hands[p][randomInt(match.hands[p].length)];
  match.hands[p] = match.hands[p].filter((c) => c !== card);
  match.hands[to] = [...match.hands[to], card];
  speak(match, to);
  events.push({ t: 'give', p, to, from: 'hand', n: 1, cards: [card] });
  if (n > 1) give(match, p, to, n - 1, events);
}

function play(match, p, { id, mate, suit, target }) {
  const card = match.hands[p].find((c) => c.id === id);
  if (!card) return { error: 'That card is not in your hand' };
  const second = mate === undefined ? null : match.hands[p].find((c) => c.id === mate && c !== card && c.rank === card.rank);
  if (second === undefined) return { error: 'Those two cards do not go together' };
  if (!legalCards(match, p).includes(card)) {
    if (match.due > 0) return { error: 'Play a 7 or take the cards' };
    return { error: match.drawn ? 'Play the card you just drew' : 'Match the suit or the number' };
  }
  const played = second ? [card, second] : [card];
  const left = match.hands[p].length - played.length;
  const last = endsHand(match, card, left);
  if (card.rank === 'J' && !last && !SUITS.includes(suit)) return { error: 'Pick a suit' };
  const others = targetsOf(match, p);
  const to = others.length === 1 ? others[0] : target;
  if (card.rank === '2' && !others.includes(to)) return { error: 'Pick a player' };

  match.hands[p] = match.hands[p].filter((c) => !played.includes(c));
  match.pile.push(...played);
  match.suit = card.rank === 'J' && SUITS.includes(suit) ? suit : played.at(-1).suit;
  match.drawn = null;
  match.again = false;
  speak(match, p);
  const events = second ? [{ t: 'play', p, card, left: left + 1, more: true }, { t: 'play', p, card: second, left }] : [{ t: 'play', p, card, left }];
  if (card.rank === 'J' && !last) events.push({ t: 'suit', p, suit: match.suit });
  if (card.rank === '2') give(match, p, to, played.length, events);
  if (match.options.call === 'on' && match.hands[p].length === 1) match.silent.push(p);

  if (left === 0 && (card.rank !== '8' || match.options.eight === 'win')) {
    match.out.push(p);
    if (last) {
      events.push(finishHand(match, p, card));
      return { events };
    }
    events.push({ t: 'out', p, place: match.out.length });
  }
  move(match, p, card, played.length, events);
  return { events };
}

function move(match, p, card, times, events) {
  if (card.rank === '8' && !match.out.includes(p)) {
    match.again = true;
    events.push({ t: 'again', p });
    return;
  }
  if (card.rank === '10') {
    for (let i = 0; i < times; i++) {
      match.dir = -match.dir;
      events.push({ t: 'turn', p, dir: match.dir, two: inPlay(match).length === 2 });
    }
  }
  match.turn = after(match, p);
  if (card.rank === '7') {
    match.due += PENALTY * times;
    events.push({ t: 'seven', p, to: match.turn, due: match.due, ...(times > 1 && { double: true }) });
  }
  if (card.rank === 'A') {
    for (let i = 0; i < times && match.turn !== p; i++) {
      const skipped = match.turn;
      match.turn = after(match, skipped);
      events.push({ t: 'skip', p, skipped });
    }
  }
}

function finishHand(match, winner, card) {
  const before = [...match.scores];
  const hands = match.hands.map((hand) => [...hand]);
  Object.assign(match, { turn: null, due: 0, again: false, drawn: null, silent: [] });
  if (match.options.end === 'last') {
    const order = [...match.out, ...inPlay(match)];
    match.phase = 'matchOver';
    match.result = { winner: order[0], order, points: null, doubled: false, before, hands, matchOver: true };
  } else {
    const doubled = card.rank === 'J';
    const points = hands.map((hand) => handWorth(hand) * (doubled ? 2 : 1));
    match.scores = match.scores.map((score, p) => score + points[p]);
    const matchOver = match.scores.some((score) => score >= limitOf(match.options));
    const order = seats(match).sort((a, b) => match.scores[a] - match.scores[b] || points[a] - points[b]);
    match.phase = matchOver ? 'matchOver' : 'handOver';
    match.starter = winner;
    match.result = { winner, order, points, doubled, before, hands, matchOver };
  }
  return { t: 'hand', ...match.result, scores: [...match.scores] };
}

export function act(match, p, action) {
  if (match.phase !== 'play' || match.turn !== p) return { error: 'Not your turn' };
  if (action.type === 'draw') return draw(match, p);
  if (action.type === 'play') return play(match, p, action);
  return { error: 'Too late for that' };
}

export function call(match, p) {
  if (!match.silent.includes(p)) return { error: 'Too late for that' };
  speak(match, p);
  return { events: [{ t: 'call', p }] };
}

export function catchOut(match, by, p) {
  if (match.phase !== 'play' || by === p || !match.silent.includes(p) || match.out.includes(by)) return { error: 'Too late for that' };
  const events = [];
  const cards = pull(match, p, 1, events);
  speak(match, p);
  events.push({ t: 'caught', p, by, n: cards.length, cards });
  return { events };
}

export function letGo(match, p) {
  speak(match, p);
  return { events: [{ t: 'safe', p }] };
}

const TAKES = ['draw', 'pay', 'give', 'caught'];

function maySee(event, viewer) {
  if (event.t === 'give') return viewer === event.to || (event.from === 'hand' && viewer === event.p);
  return viewer === event.p;
}

export function eventFor(event, viewer) {
  if (event.t === 'deal') return { ...event, hands: event.hands.map((hand, p) => (p === viewer ? hand : hand.length)) };
  if (TAKES.includes(event.t) && !maySee(event, viewer)) {
    const { cards, ...shown } = event;
    return shown;
  }
  return event;
}

export function viewFor(match, viewer) {
  const mine = match.hands[viewer] ?? [];
  return {
    you: viewer,
    players: match.players,
    options: match.options,
    scores: match.scores,
    phase: match.phase,
    turn: match.turn,
    dir: match.dir,
    hand: mine,
    counts: match.hands.map((hand) => hand.length),
    stock: match.stock.length,
    pile: match.pile.slice(-PILE_SHOWN),
    played: match.pile.length,
    suit: match.suit,
    due: match.due,
    again: match.again,
    drawn: match.turn === viewer ? match.drawn : null,
    drew: Boolean(match.drawn),
    legal: legalCards(match, viewer).map((card) => card.id),
    canDraw: canDraw(match, viewer),
    silent: match.silent,
    out: match.out,
    result: match.result,
  };
}

export const WATCHER = -1;
