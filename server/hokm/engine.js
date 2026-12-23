import { randomInt } from 'crypto';
import { teamOf } from '../../client/src/hokm/seats.js';

export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const OPENING_CARDS = 6;
export const TEAM_OPENING_CARDS = 5;
export const KEEP_COUNT = 3;
export const TRICKS_TO_WIN = 7;
export const TARGETS = [3, 5, 7];
export const KOT_POINTS = 2;
export const ABILITIES = ['spy', 'swap', 'hurry', 'fog'];
export const ABILITIES_PER_HAND = 2;

const PRIVATE_FIELDS = {
  keep: ['kept', 'tossed'],
  peek: ['card'],
  draw: ['next'],
  spy: ['card'],
  clear: ['hand'],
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
export { teamOf };
export const nextSeat = (match, p) => (p + 1) % match.players;
const perSeat = (players, make) => Array.from({ length: players }, make);

export function createMatch(target = 7, chaos = false, players = 2) {
  return {
    players,
    target,
    chaos,
    scores: [0, 0],
    hakem: null,
    phase: 'idle',
    turn: null,
    hands: perSeat(players, () => []),
    stock: [],
    discards: [],
    drawn: null,
    trump: null,
    trick: [],
    tricks: [0, 0],
    abilities: perSeat(players, () => []),
    hurry: perSeat(players, () => false),
    fog: perSeat(players, () => null),
    result: null,
  };
}

export function restoreMatch(saved) {
  const deck = new Map(createDeck().map((c) => [c.id, c]));
  const same = (c) => deck.get(c.id);
  return {
    ...createMatch(),
    ...saved,
    hands: saved.hands.map((hand) => hand.map(same)),
    stock: saved.stock.map(same),
    discards: saved.discards.map(same),
    drawn: saved.drawn && same(saved.drawn),
    trick: saved.trick.map(({ p, card }) => ({ p, card: same(card) })),
    fog: saved.fog.map((order) => order && order.map(same)),
  };
}

export function startMatch(match, deck = shuffle(createDeck()), first = randomInt(match.players)) {
  const cards = deck.slice(0, deck.findIndex((c) => c.rank === 'A') + 1);
  match.scores = [0, 0];
  match.hakem = (first + cards.length - 1) % match.players;
  const reveal = [{ t: 'shuffle' }, { t: 'ace', first, cards, hakem: match.hakem }];
  return [...reveal, ...startHand(match)];
}

const newDeck = () => shuffle(createDeck());
const isWeak = (hand) => hand.every((c) => rankValue(c) <= RANKS.indexOf('10'));

const openingCards = ({ players }) => (players === 4 ? TEAM_OPENING_CARDS : OPENING_CARDS) * players;

function dealRound({ players, hakem }, hands, cards) {
  const dealt = hands.map((hand) => [...hand]);
  cards.forEach((card, i) => dealt[(hakem + i) % players].push(card));
  return dealt.map(sortHand);
}

function openingHands(match, deck) {
  return dealRound(match, perSeat(match.players, () => []), deck.slice(0, openingCards(match)));
}

export function startHand(match, deck = newDeck(), nextDeck = newDeck) {
  const first = match.hakem;
  let hands = openingHands(match, deck);
  const events = [{ t: 'shuffle' }, { t: 'deal', first, hands }];
  while (hands.some(isWeak)) {
    const weak = [...hands.keys()].filter((p) => isWeak(hands[p]));
    deck = nextDeck();
    hands = openingHands(match, deck);
    events.push({ t: 'shuffle', weak }, { t: 'deal', first, hands });
  }
  Object.assign(match, {
    phase: 'trump',
    turn: match.hakem,
    hands: [...hands],
    stock: deck.slice(openingCards(match)),
    discards: [],
    drawn: null,
    trump: null,
    trick: [],
    tricks: [0, 0],
    abilities: perSeat(match.players, () => (match.chaos ? shuffle(ABILITIES).slice(0, ABILITIES_PER_HAND).map((id) => ({ id, used: false })) : [])),
    hurry: perSeat(match.players, () => false),
    fog: perSeat(match.players, () => null),
    result: null,
  });
  return events;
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
  if (p === match.hakem) match.turn = other(p);
  else events.push(peek(match, match.hakem));
  return { events };
}

function chooseTrump(match, p, suit) {
  if (!SUITS.includes(suit)) return { error: 'Pick a suit' };
  match.trump = suit;
  const events = [{ t: 'trump', p, suit }];
  if (match.players === 4) {
    match.hands = dealRound(match, match.hands, match.stock);
    match.stock = [];
    match.phase = 'play';
    events.push({ t: 'rest', first: match.hakem, hands: [...match.hands] });
  } else match.phase = 'keep';
  return { events };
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

export function bestOf(trick, trump) {
  return trick.reduce((best, now) => (beats(now.card, best.card, trump) ? now : best));
}

function finishHand(match, winner) {
  const kot = match.tricks[other(winner)] === 0;
  const points = kot ? KOT_POINTS : 1;
  match.scores[winner] += points;
  match.result = { winner, points, kot, hakem: match.hakem, tricks: [...match.tricks] };
  if (teamOf(match.hakem) !== winner) match.hakem = nextSeat(match, match.hakem);
  match.fog = match.fog.map(() => null);
  match.turn = null;
  match.phase = match.scores[winner] >= match.target ? 'matchOver' : 'handOver';
  return { t: 'hand', ...match.result, matchOver: match.phase === 'matchOver' };
}

function shownId(match, p, card) {
  return match.fog[p] ? `fog${match.fog[p].indexOf(card)}` : card.id;
}

function play(match, p, id) {
  const fogged = Boolean(match.fog[p]);
  const card = match.hands[p].find((c) => shownId(match, p, c) === id);
  if (!card) return { error: 'That card is not in your hand' };
  if (!legalCards(match, p).includes(card)) return { error: 'You have to follow suit' };
  match.hands[p] = match.hands[p].filter((c) => c !== card);
  match.trick.push({ p, card });
  const events = [{ t: 'play', p, card }];
  if (fogged) {
    events[0].slot = id;
    match.fog[p] = null;
  }
  const cleared = { t: 'clear', p, hand: match.hands[p] };
  if (match.trick.length < match.players) {
    match.turn = nextSeat(match, p);
    if (fogged) events.push(cleared);
    return { events };
  }
  const best = bestOf(match.trick, match.trump);
  const winner = best.p;
  const team = teamOf(winner);
  const cut = best.card.suit === match.trump && match.trick[0].card.suit !== match.trump;
  match.tricks[team] += 1;
  match.trick = [];
  match.turn = winner;
  events.push({ t: 'trick', winner, cut, tricks: [...match.tricks] });
  if (match.tricks[team] === TRICKS_TO_WIN) events.push(finishHand(match, team));
  else if (fogged) events.push(cleared);
  return { events };
}

const POWERS = {
  spy(match, p) {
    const theirs = match.hands[other(p)];
    return { t: 'spy', p, card: theirs[randomInt(theirs.length)] };
  },
  swap(match, p) {
    const cards = match.hands.map((hand) => hand[randomInt(hand.length)]);
    const event = { t: 'swap', p, cards, blind: match.fog.map(Boolean) };
    match.hands = match.hands.map((hand, q) => sortHand(hand.map((c) => (c === cards[q] ? cards[other(q)] : c))));
    match.fog = match.fog.map((order, q) => order && order.map((c) => (c === cards[q] ? cards[other(q)] : c)));
    return event;
  },
  hurry(match, p) {
    match.hurry[other(p)] = true;
    return { t: 'hurry', p };
  },
  fog(match, p) {
    match.fog[other(p)] = shuffle(match.hands[other(p)]);
    return { t: 'fog', p };
  },
};

function canUse(match, p, id) {
  if (match.turn !== p || match.hands.some((hand) => hand.length === 0)) return false;
  return match.phase === 'play' || (match.phase === 'draw' && id !== 'fog');
}

export function usableAbilities(match, p) {
  return match.abilities[p].filter((a) => !a.used && canUse(match, p, a.id)).map((a) => a.id);
}

export function useAbility(match, p, id) {
  if (!usableAbilities(match, p).includes(id)) return { error: 'You cannot use that now' };
  match.abilities[p].find((a) => a.id === id).used = true;
  return { events: [POWERS[id](match, p)] };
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
  const outcome = ACTIONS[action.type](match, p, action);
  if (!outcome.error) match.hurry[p] = false;
  return outcome;
}

export function randomAction(match) {
  const p = match.turn;
  const pick = (list) => list[randomInt(list.length)];
  if (match.phase === 'keep') return { type: 'keep', ids: shuffle(match.hands[p]).slice(0, KEEP_COUNT).map((c) => c.id) };
  if (match.phase === 'trump') return { type: 'trump', suit: pick(SUITS) };
  if (match.phase === 'draw') return { type: 'draw', take: randomInt(2) === 1 };
  return { type: 'play', id: shownId(match, p, pick(legalCards(match, p))) };
}

export function eventFor(event, viewer) {
  if (event.t === 'deal' || event.t === 'rest') {
    const closed = event.t === 'deal' && event.hands.length === 4 && viewer !== event.first;
    return { ...event, hands: event.hands.map((h, p) => (p === viewer && !closed ? h : null)) };
  }
  if (event.t === 'swap') {
    const { cards, blind, ...rest } = event;
    return blind[viewer] ? rest : { ...rest, lost: cards[viewer], gained: cards[other(viewer)] };
  }
  const hidden = PRIVATE_FIELDS[event.t];
  if (!hidden || event.p === viewer) return event;
  return Object.fromEntries(Object.entries(event).filter(([key]) => !hidden.includes(key)));
}

function handFor(match, viewer) {
  if (match.players === 4 && match.phase === 'trump' && viewer !== match.hakem) return match.hands[viewer].map((_, i) => ({ id: `down${i}` }));
  return match.fog[viewer] ? match.fog[viewer].map((c) => ({ id: shownId(match, viewer, c) })) : match.hands[viewer];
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
    hand: handFor(match, viewer),
    counts: match.hands.map((h) => h.length),
    stock: match.stock.length,
    discards: match.discards.length,
    drawn: match.phase === 'draw' && match.turn === viewer ? match.drawn : null,
    trick: match.trick,
    tricks: match.tricks,
    legal: legalCards(match, viewer).map((c) => shownId(match, viewer, c)),
    chaos: match.chaos,
    abilities: match.abilities[viewer].map((a) => ({ ...a, ready: !a.used && canUse(match, viewer, a.id) })),
    theirAbilities: match.abilities[nextSeat(match, viewer)].filter((a) => !a.used).length,
    hurry: match.hurry,
    result: match.result,
  };
}
