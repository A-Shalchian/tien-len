import { SUITS, KEEP_COUNT, createDeck, rankValue, legalCards, beats, bestOf, teamOf, randomAction } from './engine.js';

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
  return { type: 'play', id: (match.players === 4 ? chooseTeamPlay(match, p) : choosePlay(match, p)).id };
}
