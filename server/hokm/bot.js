import {
  SUITS, KEEP_COUNT, REROLL_CARDS, RESCUE_FROM, createDeck, rankValue, cardWorth as worth, legalCards, beats, bestOf, teamOf, other, act, restoreMatch, randomAction, usableAbilities,
} from './engine.js';

const JACK = 9;

function suitStrength(hand, suit) {
  return hand.filter((c) => c.suit === suit).reduce((sum, c) => sum + 5 + rankValue(c), 0);
}

function bestSuit(hand) {
  return [...SUITS].sort((a, b) => suitStrength(hand, b) - suitStrength(hand, a))[0];
}

const cheapest = (cards, trump) => [...cards].sort((a, b) => worth(a, trump) - worth(b, trump))[0];
const strongest = (cards, trump) => [...cards].sort((a, b) => worth(b, trump) - worth(a, trump))[0];

function chooseKeep(hand, trump) {
  const suit = trump || bestSuit(hand);
  return [...hand].sort((a, b) => worth(b, suit) - worth(a, suit)).slice(0, KEEP_COUNT).map((c) => c.id);
}

function choosePlay(match, p) {
  const { trump } = match;
  const legal = legalCards(match, p);
  const lead = match.trick[0]?.card;
  if (lead) {
    const winners = legal.filter((c) => beats(c, lead, trump));
    return cheapest(winners.length > 0 ? winners : legal, trump);
  }
  const aces = legal.filter((c) => c.rank === 'A' && c.suit !== trump);
  if (aces.length > 0) return aces[0];
  const trumps = legal.filter((c) => c.suit === trump);
  if (trumps.length >= 5) return strongest(trumps, trump);
  const side = legal.filter((c) => c.suit !== trump);
  if (side.length === 0) return strongest(trumps, trump);
  const kings = side.filter((c) => c.rank === 'K' || c.rank === 'Q');
  return kings[0] || cheapest(side, trump);
}

const seesAll = (match, p) => match.seen[p].length > 0 && match.hands[other(p)].every((c) => match.seen[p].includes(c.id));

function playOut(match, p, id) {
  const copy = restoreMatch(structuredClone(match));
  const before = copy.tricks[p] - copy.tricks[other(p)];
  act(copy, p, { type: 'play', id });
  while (copy.turn !== null) act(copy, copy.turn, { type: 'play', id: choosePlay(copy, copy.turn).id });
  return copy.tricks[p] - copy.tricks[other(p)] - before + (copy.result.winner === p ? 20 : 0);
}

function chooseKnowing(match, p) {
  const open = { ...match, fog: match.fog.map(() => null), chaos: false };
  const scored = legalCards(match, p).map((card) => ({ card, score: playOut(open, p, card.id) - worth(card, match.trump) / 100 }));
  return scored.reduce((best, now) => (now.score > best.score ? now : best)).card;
}

function stillOut(match, p) {
  const others = new Set(match.hands.flatMap((hand, q) => (q === p ? [] : hand.map((c) => c.id))));
  return createDeck().filter((c) => others.has(c.id));
}

function chooseLead(match, p, legal) {
  const { trump } = match;
  const out = stillOut(match, p);
  const unbeaten = (card) => !out.some((c) => c.suit === card.suit && rankValue(c) > rankValue(card));
  const side = legal.filter((c) => c.suit !== trump);
  const trumps = legal.filter((c) => c.suit === trump);
  const sure = side.filter((c) => unbeaten(c) && out.some((o) => o.suit === c.suit));
  const trumpsOut = out.filter((c) => c.suit === trump).length;
  const best = strongest(trumps, trump);
  if (best && trumpsOut > 0 && unbeaten(best) && teamOf(match.hakem) === teamOf(p) && trumps.length >= 3) return best;
  if (sure.length > 0) return sure[0];
  if (side.length === 0) return unbeaten(best) ? best : cheapest(trumps, trump);
  const length = (card) => side.filter((c) => c.suit === card.suit).length;
  return [...side].sort((a, b) => rankValue(a) - rankValue(b) || length(b) - length(a))[0];
}

function chooseTeamPlay(match, p) {
  const { trump, trick } = match;
  const legal = legalCards(match, p);
  if (trick.length === 0) return chooseLead(match, p, legal);
  const best = bestOf(trick, trump);
  const winners = legal.filter((c) => beats(c, best.card, trump));
  const last = trick.length === match.players - 1;
  const out = stillOut(match, p);
  const unbeaten = (card) => !out.some((c) => c.suit === card.suit && rankValue(c) > rankValue(card));
  if (winners.length === 0) return cheapest(legal, trump);
  if (teamOf(best.p) === teamOf(p)) {
    if (last || unbeaten(best.card)) return cheapest(legal, trump);
    return winners.find((c) => c.suit === best.card.suit && unbeaten(c)) || cheapest(legal, trump);
  }
  if (last || winners[0].suit !== trick[0].card.suit) return cheapest(winners, trump);
  const sure = winners.filter(unbeaten);
  if (sure.length > 0) return cheapest(sure, trump);
  return trick.length === 1 ? cheapest(legal, trump) : strongest(winners, trump);
}

const BOT_POWERS = {
  rescue(match, p) {
    if (match.phase !== 'play') return null;
    const take = strongest(match.discards.filter((c) => match.thrown[p].slice(-RESCUE_FROM).includes(c.id)), match.trump);
    const give = cheapest(match.hands[p], match.trump);
    return worth(take, match.trump) > worth(give, match.trump) ? { take: take.id, give: give.id } : null;
  },
  reroll(match, p) {
    const ids = [...match.hands[p]].sort((a, b) => worth(a, match.trump) - worth(b, match.trump)).slice(0, REROLL_CARDS).map((c) => c.id);
    return { ids };
  },
  spy: (match) => (match.phase === 'play' ? {} : null),
  swap(match, p) {
    const strength = match.hands[p].reduce((sum, c) => sum + worth(c, match.trump), 0) / match.hands[p].length;
    return match.phase === 'play' && strength < 10 ? {} : null;
  },
  hurry: (match) => (match.phase === 'play' ? {} : null),
  double(match, p) {
    const card = choosePlay(match, p);
    const led = match.trick[0]?.card;
    const winsNow = led ? beats(card, led, match.trump) : card.rank === 'A';
    return winsNow && match.hands[p].some((c) => c !== card && c.rank === 'A') ? {} : null;
  },
};

export function botPower(match) {
  const p = match.turn;
  for (const id of usableAbilities(match, p)) {
    const choice = BOT_POWERS[id] ? BOT_POWERS[id](match, p) : {};
    if (choice) return { id, ...choice };
  }
  return null;
}

export function botAction(match) {
  const p = match.turn;
  if (match.fog[p] || match.blind[p] || (match.hurry[p] && Math.random() < 0.4)) return randomAction(match);
  const hand = match.hands[p];
  if (match.phase === 'keep') return { type: 'keep', ids: chooseKeep(hand, match.trump) };
  if (match.phase === 'trump') return { type: 'trump', suit: bestSuit(hand) };
  if (match.phase === 'draw') {
    const { drawn, trump } = match;
    if (match.foresee[p] > 0) return { type: 'draw', take: worth(drawn, trump) >= worth(match.stock[0], trump) };
    return { type: 'draw', take: drawn.suit === trump || rankValue(drawn) >= JACK };
  }
  if (match.players === 4) return { type: 'play', id: chooseTeamPlay(match, p).id };
  return { type: 'play', id: (seesAll(match, p) ? chooseKnowing(match, p) : choosePlay(match, p)).id };
}
