import { randomInt } from 'crypto';

export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const OPENING_CARDS = 6;
export const KEEP_COUNT = 3;
export const TRICKS_TO_WIN = 7;
export const TARGETS = [3, 5, 7];

const PRIVATE_FIELDS = {
  keep: ['kept', 'tossed'],
  peek: ['card'],
  draw: ['next'],
};

export function createDeck() {
  return SUITS.flatMap((suit) => RANKS.map((rank) => ({ id: `${rank}${suit}`, rank, suit })));
}

export function shuffle(cards) {
  const a = [...cards];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function rankValue(card) {
  return RANKS.indexOf(card.rank);
}

export function sortHand(cards) {
  return [...cards].sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || rankValue(b) - rankValue(a));
}

export const other = (p) => 1 - p;

export function createMatch(target = 7) {
  return {
    target,
    scores: [0, 0],
    hakem: null,
    phase: 'idle',
    turn: null,
    hands: [[], []],
    stock: [],
    discards: [],
    drawn: null,
    trump: null,
    trick: [],
    tricks: [0, 0],
    result: null,
  };
}

export function startMatch(match, deck = shuffle(createDeck()), first = randomInt(2)) {
  const cards = deck.slice(0, deck.findIndex((c) => c.rank === 'A') + 1);
  match.scores = [0, 0];
  match.hakem = (first + cards.length - 1) % 2;
  const reveal = [{ t: 'shuffle' }, { t: 'ace', first, cards, hakem: match.hakem }];
  return [...reveal, ...startHand(match)];
}

export function startHand(match, deck = shuffle(createDeck())) {
  const opening = [[], []];
  for (let i = 0; i < OPENING_CARDS * 2; i++) opening[(match.hakem + i) % 2].push(deck[i]);
  Object.assign(match, {
    phase: 'keep',
    turn: match.hakem,
    hands: opening.map(sortHand),
    stock: deck.slice(OPENING_CARDS * 2),
    discards: [],
    drawn: null,
    trump: null,
    trick: [],
    tricks: [0, 0],
    result: null,
  });
  return [{ t: 'shuffle' }, { t: 'deal', first: match.hakem, hands: [...match.hands] }];
}

function peek(match, p) {
  match.phase = 'draw';
  match.turn = p;
  match.drawn = match.stock.shift();
  return { t: 'peek', p, card: match.drawn };
}

function keep(match, p, ids) {
  const hand = match.hands[p];
  const wanted = new Set(Array.isArray(ids) ? ids : []);
  const kept = hand.filter((c) => wanted.has(c.id));
  if (wanted.size !== KEEP_COUNT || kept.length !== KEEP_COUNT) return { error: 'Pick exactly 3 cards to keep' };
  const tossed = hand.filter((c) => !wanted.has(c.id));
  match.hands[p] = kept;
  match.discards.push(...tossed);
  const events = [{ t: 'keep', p, kept, tossed }];
  if (p === match.hakem) match.phase = 'trump';
  else events.push(peek(match, match.hakem));
  return { events };
}

function chooseTrump(match, p, suit) {
  if (!SUITS.includes(suit)) return { error: 'Pick a suit' };
  match.trump = suit;
  match.phase = 'keep';
  match.turn = other(p);
  return { events: [{ t: 'trump', p, suit }] };
}

function draw(match, p, take) {
  if (typeof take !== 'boolean') return { error: 'Take it or throw it' };
  const first = match.drawn;
  const next = match.stock.shift();
  match.drawn = null;
  match.hands[p] = sortHand([...match.hands[p], take ? first : next]);
  match.discards.push(take ? next : first);
  const events = [{ t: 'draw', p, take, next }];
  if (match.stock.length > 0) {
    events.push(peek(match, other(p)));
  } else {
    match.phase = 'play';
    match.turn = match.hakem;
    events.push({ t: 'arrange' });
  }
  return { events };
}

export function legalCards(match, p) {
  if (match.phase !== 'play' || match.turn !== p) return [];
  const hand = match.hands[p];
  const led = match.trick[0]?.card.suit;
  const following = hand.filter((c) => c.suit === led);
  return following.length > 0 ? following : hand;
}

export function beats(card, against, trump) {
  if (card.suit === against.suit) return rankValue(card) > rankValue(against);
  return card.suit === trump;
}

function finishHand(match, winner) {
  const kot = match.tricks[other(winner)] === 0;
  const points = kot ? (winner === match.hakem ? 2 : 3) : 1;
  match.scores[winner] += points;
  match.result = { winner, points, kot, hakem: match.hakem, tricks: [...match.tricks] };
  match.hakem = winner;
  match.turn = null;
  match.phase = match.scores[winner] >= match.target ? 'matchOver' : 'handOver';
  return { t: 'hand', ...match.result, matchOver: match.phase === 'matchOver' };
}

function play(match, p, id) {
  const card = match.hands[p].find((c) => c.id === id);
  if (!card) return { error: 'That card is not in your hand' };
  if (!legalCards(match, p).includes(card)) return { error: 'You have to follow suit' };
  match.hands[p] = match.hands[p].filter((c) => c !== card);
  match.trick.push({ p, card });
  const events = [{ t: 'play', p, card }];
  if (match.trick.length < 2) {
    match.turn = other(p);
    return { events };
  }
  const [lead, reply] = match.trick;
  const winner = beats(reply.card, lead.card, match.trump) ? reply.p : lead.p;
  const cut = reply.card.suit === match.trump && lead.card.suit !== match.trump;
  match.tricks[winner] += 1;
  match.trick = [];
  match.turn = winner;
  events.push({ t: 'trick', winner, cut, tricks: [...match.tricks] });
  if (match.tricks[winner] === TRICKS_TO_WIN) events.push(finishHand(match, winner));
  return { events };
}

const ACTIONS = {
  keep: (match, p, a) => keep(match, p, a.ids),
  trump: (match, p, a) => chooseTrump(match, p, a.suit),
  draw: (match, p, a) => draw(match, p, a.take),
  play: (match, p, a) => play(match, p, a.id),
};

export function act(match, p, action) {
  if (match.turn !== p) return { error: 'Not your turn' };
  if (action.type !== match.phase || !Object.hasOwn(ACTIONS, action.type)) return { error: 'Too late for that' };
  return ACTIONS[action.type](match, p, action);
}

export function randomAction(match) {
  const p = match.turn;
  const pick = (list) => list[randomInt(list.length)];
  if (match.phase === 'keep') return { type: 'keep', ids: shuffle(match.hands[p]).slice(0, KEEP_COUNT).map((c) => c.id) };
  if (match.phase === 'trump') return { type: 'trump', suit: pick(SUITS) };
  if (match.phase === 'draw') return { type: 'draw', take: randomInt(2) === 1 };
  return { type: 'play', id: pick(legalCards(match, p)).id };
}

export function eventFor(event, viewer) {
  if (event.t === 'deal') return { ...event, hands: event.hands.map((h, p) => (p === viewer ? h : null)) };
  const hidden = PRIVATE_FIELDS[event.t];
  if (!hidden || event.p === viewer) return event;
  return Object.fromEntries(Object.entries(event).filter(([key]) => !hidden.includes(key)));
}

export function viewFor(match, viewer) {
  return {
    you: viewer,
    target: match.target,
    scores: match.scores,
    hakem: match.result ? match.result.hakem : match.hakem,
    phase: match.phase,
    turn: match.turn,
    trump: match.trump,
    hand: match.hands[viewer],
    counts: match.hands.map((h) => h.length),
    stock: match.stock.length,
    discards: match.discards.length,
    drawn: match.phase === 'draw' && match.turn === viewer ? match.drawn : null,
    trick: match.trick,
    tricks: match.tricks,
    legal: legalCards(match, viewer).map((c) => c.id),
    result: match.result,
  };
}
