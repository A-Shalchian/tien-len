import { randomInt } from 'crypto';
import { worthOf } from '../../client/src/khabis/options.js';
import { SUITS, inPlay, legalCards, nextSeat, targetsOf } from './engine.js';

const CLOSE = 2;
const FEW_LEFT = 8;

function bestSuit(hand, fallback) {
  const count = (suit) => hand.filter((card) => card.suit === suit && card.rank !== 'J').length;
  const best = SUITS.reduce((a, b) => (count(b) > count(a) ? b : a));
  return count(best) > 0 ? best : fallback;
}

function pickSuit(match, p, card) {
  if (match.stock.length + match.pile.length < FEW_LEFT) return SUITS[randomInt(SUITS.length)];
  return bestSuit(match.hands[p].filter((c) => c !== card), card.suit);
}

function victim(match, p) {
  const others = targetsOf(match, p);
  const fewest = Math.min(...others.map((q) => match.hands[q].length));
  const close = others.filter((q) => match.hands[q].length === fewest);
  return close[randomInt(close.length)];
}

function rate(match, p, card) {
  const rest = match.hands[p].filter((c) => c !== card);
  const danger = match.hands[nextSeat(match, p)].length <= CLOSE;
  const follows = rest.filter((c) => c.rank === 'J' || c.suit === card.suit || c.rank === card.rank).length;
  let score = worthOf(card) + follows * 1.5;
  if (card.rank === 'J') score = rest.length <= 2 || danger ? 9 : -12;
  if (card.rank === '7') score += danger ? 26 : 3;
  if (card.rank === 'A' || card.rank === '10') score += danger && inPlay(match).length > 2 ? 14 : 0;
  if (card.rank === '2') score += Math.min(...targetsOf(match, p).map((q) => match.hands[q].length)) <= CLOSE ? 16 : 2;
  if (card.rank === '8') score += follows > 0 ? 8 : -14;
  return score;
}

function mateOf(match, p, card) {
  const hand = match.hands[p];
  if (card.rank === 'J' && hand.length > 2) return null;
  const follows = (mate) => hand.filter((c) => c !== card && c !== mate && c.suit === mate.suit).length;
  return hand.filter((c) => c !== card && c.rank === card.rank).sort((a, b) => follows(b) - follows(a))[0];
}

export function botAction(match) {
  const p = match.turn;
  const legal = legalCards(match, p);
  if (legal.length === 0) return { type: 'draw' };
  const card = legal.map((c) => [rate(match, p, c), c]).sort((a, b) => b[0] - a[0])[0][1];
  const action = { type: 'play', id: card.id };
  const mate = mateOf(match, p, card);
  if (mate) action.mate = mate.id;
  if (card.rank === 'J') action.suit = pickSuit(match, p, card);
  if (card.rank === '2') action.target = victim(match, p);
  return action;
}
