import { SUITS, KEEP_COUNT, rankValue, legalCards, beats, randomAction } from './engine.js';

const JACK = 9;

function suitStrength(hand, suit) {
  return hand.filter((c) => c.suit === suit).reduce((sum, c) => sum + 5 + rankValue(c), 0);
}

function bestSuit(hand) {
  return [...SUITS].sort((a, b) => suitStrength(hand, b) - suitStrength(hand, a))[0];
}

function worth(card, trump) {
  return rankValue(card) + (card.suit === trump ? 13 : 0);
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

export function botAction(match) {
  const p = match.turn;
  if (match.fog[p] || match.hurry[p]) return randomAction(match);
  const hand = match.hands[p];
  if (match.phase === 'keep') return { type: 'keep', ids: chooseKeep(hand, match.trump) };
  if (match.phase === 'trump') return { type: 'trump', suit: bestSuit(hand) };
  if (match.phase === 'draw') {
    const { drawn, trump } = match;
    return { type: 'draw', take: drawn.suit === trump || rankValue(drawn) >= JACK };
  }
  return { type: 'play', id: choosePlay(match, p).id };
}
