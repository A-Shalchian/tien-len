import { randomInt } from 'crypto';
import { teamOf, partnerOf } from '../../client/src/hokm/seats.js';

export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const OPENING_CARDS = 6;
export const TEAM_OPENING_CARDS = 5;
export const KEEP_COUNT = 3;
export const TRICKS_TO_WIN = 7;
export const TARGETS = [3, 5, 7];
export const KOT_POINTS = 2;
export const ABILITIES = ['swap', 'rescue', 'spy', 'fog', 'hurry', 'foresee', 'blind', 'chain', 'reroll', 'double'];
export const ABILITIES_PER_HAND = 2;
export const OFFERS_PER_HAND = 4;
export const REROLL_CARDS = 2;
export const LASTS = { fog: 2, hurry: 3, foresee: 5, blind: 2, chain: 4 };
export const RESCUE_FROM = 3;
export const CHAINED_CARDS = 2;

const PRIVATE_FIELDS = {
  keep: ['kept', 'tossed'],
  peek: ['card', 'next'],
  draw: ['first', 'next'],
  spy: ['hand'],
  clear: ['hand'],
  rescue: ['got', 'lost'],
  reroll: ['got', 'lost'],
  foresee: ['next'],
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

export const cardWorth = (card, trump) => rankValue(card) + (card.suit === trump ? RANKS.length : 0);
export const other = (p) => 1 - p;
export { teamOf };
export const nextSeat = (match, p) => (p + 1) % match.players;
const perSeat = (players, make) => Array.from({ length: players }, make);

function chaosState(players) {
  const none = () => perSeat(players, () => 0);
  return {
    offers: perSeat(players, () => []),
    abilities: perSeat(players, () => []),
    fog: perSeat(players, () => null),
    fogLeft: none(),
    hurry: none(),
    foresee: none(),
    blind: none(),
    lock: perSeat(players, () => null),
    seen: perSeat(players, () => []),
    thrown: perSeat(players, () => []),
    double: false,
    piles: [0, 0],
  };
}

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
    ...chaosState(players),
    result: null,
  };
}

export function restoreMatch(saved) {
  const deck = new Map(createDeck().map((c) => [c.id, c]));
  const same = (c) => deck.get(c.id);
  return {
    ...createMatch(saved.target, saved.chaos, saved.players),
    piles: [...saved.tricks],
    fogLeft: saved.fog.map((order) => (order ? 1 : 0)),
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
  const cards = untilAce(deck);
  match.scores = [0, 0];
  match.hakem = (first + cards.length - 1) % match.players;
  const reveal = [{ t: 'shuffle' }, { t: 'ace', first, cards, hakem: match.hakem }];
  if (match.players === 4) reveal.push(drawMate(match, deck.slice(cards.length)));
  return [...reveal, ...startHand(match)];
}

const untilAce = (deck) => deck.slice(0, deck.findIndex((c) => c.rank === 'A') + 1);

function drawMate({ hakem }, deck) {
  const cards = untilAce(deck);
  const found = (hakem + 1 + ((cards.length - 1) % 3)) % 4;
  const mate = partnerOf(hakem);
  const from = [0, 1, 2, 3];
  from[mate] = found;
  from[found] = mate;
  return { t: 'mate', hakem, mate, cards, from };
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
  Object.assign(match, chaosState(match.players), {
    phase: match.chaos ? 'pick' : 'trump',
    turn: match.chaos ? null : match.hakem,
    hands: [...hands],
    stock: deck.slice(openingCards(match)),
    discards: [],
    drawn: null,
    trump: null,
    trick: [],
    tricks: [0, 0],
    result: null,
  });
  if (match.chaos) match.offers = match.offers.map(() => shuffle(ABILITIES).slice(0, OFFERS_PER_HAND));
  return events;
}

export const hasPicked = (match, p) => match.abilities[p].length > 0;

export function pickAbilities(match, p, ids) {
  if (match.phase !== 'pick' || hasPicked(match, p)) return { error: 'Too late for that' };
  const wanted = new Set(Array.isArray(ids) ? ids : []);
  if (wanted.size !== ABILITIES_PER_HAND || ![...wanted].every((id) => match.offers[p].includes(id))) return { error: 'Pick 2 modifiers' };
  match.abilities[p] = [...wanted].map((id) => ({ id, used: false }));
  if (!match.abilities.every((own) => own.length > 0)) return { events: [] };
  match.phase = 'trump';
  match.turn = match.hakem;
  return { events: [{ t: 'picked' }] };
}

export const randomPicks = (match, p) => shuffle(match.offers[p]).slice(0, ABILITIES_PER_HAND);

export function finishPicks(match, choose = randomPicks) {
  const open = [...match.abilities.keys()].filter((p) => !hasPicked(match, p));
  return open.flatMap((p) => pickAbilities(match, p, choose(match, p)).events);
}

function peek(match, p) {
  match.phase = 'draw';
  match.turn = p;
  match.drawn = match.stock.shift();
  if (match.blind[p] > 0) return { t: 'peek', p, dark: true };
  return { t: 'peek', p, card: match.drawn, ...(match.foresee[p] > 0 && { next: match.stock[0] }) };
}

function keep(match, p, ids) {
  const hand = match.hands[p];
  const wanted = new Set(Array.isArray(ids) ? ids : []);
  const kept = hand.filter((c) => wanted.has(c.id));
  if (wanted.size !== KEEP_COUNT || kept.length !== KEEP_COUNT) return { error: 'Pick exactly 3 cards to keep' };
  const tossed = hand.filter((c) => !wanted.has(c.id));
  match.hands[p] = kept;
  match.discards.push(...tossed);
  match.thrown[p].push(...tossed.map((c) => c.id));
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
  match.thrown[p].push((take ? next : first).id);
  const events = [{ t: 'draw', p, take, next, ...(match.blind[p] > 0 && { first }) }];
  if (match.blind[p] > 0) match.blind[p] -= 1;
  else if (match.foresee[p] > 0) match.foresee[p] -= 1;
  if (match.stock.length > 0) {
    events.push(peek(match, other(p)));
  } else {
    match.phase = 'play';
    match.turn = match.hakem;
    events.push({ t: 'arrange' });
  }
  return { events };
}

const isLocked = (match, p, card) => Boolean(match.lock[p]?.ids.includes(card.id));

function unlock(match, p, card) {
  const ids = match.lock[p]?.ids.filter((id) => id !== card.id);
  if (ids) match.lock[p] = ids.length > 0 ? { ...match.lock[p], ids } : null;
}

export function legalCards(match, p) {
  if (match.phase !== 'play' || match.turn !== p) return [];
  const hand = match.hands[p];
  const led = match.trick[0]?.card.suit;
  const following = hand.filter((c) => c.suit === led);
  const options = following.length > 0 ? following : hand;
  const free = options.filter((c) => !isLocked(match, p, c));
  return free.length > 0 ? free : options;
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
  match.lock = match.lock.map(() => null);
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
  if (!legalCards(match, p).includes(card)) return { error: isLocked(match, p, card) ? 'That card is locked' : 'You have to follow suit' };
  match.hands[p] = match.hands[p].filter((c) => c !== card);
  unlock(match, p, card);
  if (match.lock[p]) match.lock[p] = match.lock[p].left > 1 ? { ...match.lock[p], left: match.lock[p].left - 1 } : null;
  match.trick.push({ p, card });
  const events = [{ t: 'play', p, card }];
  if (fogged) {
    events[0].slot = id;
    match.fogLeft[p] -= 1;
    match.fog[p] = match.fogLeft[p] > 0 ? shuffle(match.hands[p]) : null;
  }
  const cleared = match.fog[p] ? { t: 'mist', p } : { t: 'clear', p, hand: match.hands[p] };
  if (match.trick.length < match.players) {
    match.turn = nextSeat(match, p);
    if (fogged) events.push(cleared);
    return { events };
  }
  const best = bestOf(match.trick, match.trump);
  const winner = best.p;
  const team = teamOf(winner);
  const cut = best.card.suit === match.trump && match.trick[0].card.suit !== match.trump;
  const worth = match.double === true ? 2 : 1;
  match.tricks[team] = Math.min(TRICKS_TO_WIN, match.tricks[team] + worth);
  match.piles[team] += 1;
  match.double = match.double === 'next';
  match.trick = [];
  match.turn = winner;
  events.push({ t: 'trick', winner, cut, tricks: [...match.tricks], ...(worth > 1 && { worth }) });
  if (match.tricks[team] === TRICKS_TO_WIN) events.push(finishHand(match, team));
  else if (fogged) events.push(cleared);
  return { events };
}

function replaceCard(match, p, lost, got) {
  match.hands[p] = sortHand(match.hands[p].map((c) => (c === lost ? got : c)));
  match.discards = match.discards.map((c) => (c === got ? lost : c));
  match.thrown = match.thrown.map((ids, q) => [...ids.filter((id) => id !== got.id), ...(q === p ? [lost.id] : [])]);
  unlock(match, p, lost);
}

const lastThrown = (match, p) => match.thrown[p].slice(-RESCUE_FROM);
const holdsUnused = (match, p, id) => match.abilities[p].some((a) => a.id === id && !a.used);

const POWERS = {
  spy(match, p) {
    match.seen[p] = match.hands[other(p)].map((c) => c.id);
    return { t: 'spy', p, hand: match.hands[other(p)] };
  },
  rescue(match, p, { take, give }) {
    const got = match.discards.find((c) => c.id === take && lastThrown(match, p).includes(c.id));
    const lost = match.hands[p].find((c) => c.id === give);
    if (!got || !lost) return { error: 'Pick a card to take back and one to throw' };
    replaceCard(match, p, lost, got);
    return { t: 'rescue', p, got, lost };
  },
  reroll(match, p, { ids }) {
    const wanted = new Set(Array.isArray(ids) ? ids : []);
    const lost = match.hands[p].filter((c) => wanted.has(c.id));
    if (wanted.size !== REROLL_CARDS || lost.length !== REROLL_CARDS) return { error: 'Pick 2 cards to swap out' };
    const watched = holdsUnused(match, other(p), 'rescue') ? match.thrown[other(p)] : [];
    const got = shuffle(match.discards.filter((c) => !watched.includes(c.id))).slice(0, REROLL_CARDS);
    lost.forEach((card, i) => replaceCard(match, p, card, got[i]));
    return { t: 'reroll', p, got, lost };
  },
  foresee(match, p) {
    match.foresee[p] = LASTS.foresee;
    return { t: 'foresee', p, ...(match.blind[p] === 0 && { next: match.stock[0] }) };
  },
  blind(match, p) {
    match.blind[other(p)] = LASTS.blind;
    return { t: 'blind', p };
  },
  chain(match, p) {
    const q = other(p);
    const best = [...match.hands[q]].sort((a, b) => cardWorth(b, match.trump) - cardWorth(a, match.trump)).slice(0, CHAINED_CARDS);
    match.lock[q] = { ids: best.map((c) => c.id), left: LASTS.chain };
    return { t: 'chain', p, ...(!match.fog[q] && { cards: best }) };
  },
  double(match, p) {
    match.double = 'next';
    return { t: 'double', p };
  },
  swap(match, p) {
    const cards = match.hands.map((hand) => hand[randomInt(hand.length)]);
    const event = { t: 'swap', p, cards, blind: match.fog.map(Boolean) };
    match.hands = match.hands.map((hand, q) => sortHand(hand.map((c) => (c === cards[q] ? cards[other(q)] : c))));
    match.fog = match.fog.map((order, q) => order && order.map((c) => (c === cards[q] ? cards[other(q)] : c)));
    cards.forEach((card, q) => unlock(match, q, card));
    return event;
  },
  hurry(match, p) {
    match.hurry[other(p)] = LASTS.hurry;
    return { t: 'hurry', p };
  },
  fog(match, p) {
    match.fog[other(p)] = shuffle(match.hands[other(p)]);
    match.fogLeft[other(p)] = LASTS.fog;
    return { t: 'fog', p };
  },
};

const drawing = ({ phase }) => phase === 'draw';
const playing = ({ phase }) => phase === 'play';
const FULL_HAND = 13;

const WHEN = {
  rescue: (match, p) => match.thrown[p].length > 0 && !match.fog[p] && (drawing(match) || (playing(match) && match.hands[p].length === FULL_HAND)),
  foresee: drawing,
  blind: (match) => drawing(match) && match.stock.length > 1,
  fog: playing,
  chain: playing,
  reroll: (match, p) => playing(match) && match.hands[p].length >= REROLL_CARDS && !match.fog[p],
  double: playing,
};

const MISSED = {
  rescue: (match, p) => playing(match) && match.hands[p].length < FULL_HAND,
  foresee: playing,
  blind: playing,
};

function canUse(match, p, id) {
  if (match.turn !== p || match.hands.some((hand) => hand.length === 0)) return false;
  return WHEN[id] ? WHEN[id](match, p) : playing(match) || drawing(match);
}

export function usableAbilities(match, p) {
  return match.abilities[p].filter((a) => !a.used && canUse(match, p, a.id)).map((a) => a.id);
}

export function useAbility(match, p, id, choice = {}) {
  if (!usableAbilities(match, p).includes(id)) return { error: 'You cannot use that now' };
  const event = POWERS[id](match, p, choice);
  if (event.error) return event;
  match.abilities[p].find((a) => a.id === id).used = true;
  return { events: [event] };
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
  if (!outcome.error) match.hurry[p] = Math.max(0, match.hurry[p] - 1);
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
  if (event.t === 'chain' && event.p === viewer) return { t: event.t, p: event.p };
  const hidden = PRIVATE_FIELDS[event.t];
  if (!hidden || event.p === viewer) return event;
  return Object.fromEntries(Object.entries(event).filter(([key]) => !hidden.includes(key)));
}

function handFor(match, viewer) {
  if (match.players === 4 && match.phase === 'trump' && viewer !== match.hakem) return match.hands[viewer].map((_, i) => ({ id: `down${i}` }));
  return match.fog[viewer] ? match.fog[viewer].map((c) => ({ id: shownId(match, viewer, c) })) : match.hands[viewer];
}

function drawnFor(match, viewer) {
  if (match.phase !== 'draw' || match.turn !== viewer) return { drawn: null, next: null };
  if (match.blind[viewer] > 0) return { drawn: { id: 'blind' }, next: null };
  return { drawn: match.drawn, next: match.foresee[viewer] > 0 ? match.stock[0] : null };
}

function effectsOn(match, viewer) {
  const lasting = [
    { id: 'fog', left: match.fog[viewer] ? match.fogLeft[viewer] : 0 },
    { id: 'hurry', left: Number(match.hurry[viewer]) },
    { id: 'chain', left: match.lock[viewer]?.left ?? 0 },
    { id: 'blind', left: match.blind[viewer] },
    { id: 'foresee', left: match.foresee[viewer] },
  ];
  return match.turn === null ? [] : lasting.filter((e) => e.left > 0);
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
    ...drawnFor(match, viewer),
    trick: match.trick,
    tricks: match.tricks,
    piles: match.piles,
    legal: legalCards(match, viewer).map((c) => shownId(match, viewer, c)),
    chaos: match.chaos,
    offers: match.phase === 'pick' && !hasPicked(match, viewer) ? match.offers[viewer] : [],
    abilities: match.abilities[viewer].map((a) => ({
      ...a, ready: !a.used && canUse(match, viewer, a.id), missed: !a.used && Boolean(MISSED[a.id]?.(match, viewer)),
    })),
    theirAbilities: match.phase === 'pick' ? 0 : match.abilities[nextSeat(match, viewer)].filter((a) => !a.used).length,
    thrown: holdsUnused(match, viewer, 'rescue') ? sortHand(match.discards.filter((c) => lastThrown(match, viewer).includes(c.id))) : [],
    effects: effectsOn(match, viewer),
    locked: match.fog[viewer] ? [] : match.lock[viewer]?.ids ?? [],
    double: match.double,
    result: match.result,
  };
}
