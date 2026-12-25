import { capturesOf, pointsOf, sideOf, SUR_POINTS, SUR_STOPS_AT } from '../../client/src/pasur/rules.js';
import { createDeck, isLastRound } from './engine.js';

const CLUB_WORTH = 0.7;
const CARD_WORTH = 0.04;
const JACK_KEPT = 1.1;
const REPLY_WEIGHT = 0.85;

const worth = (cards) => cards.reduce((sum, c) => sum + pointsOf(c) + (c.suit === 'C' ? CLUB_WORTH : 0) + CARD_WORTH, 0);

function canSur(match, p) {
  return !isLastRound(match) && !(match.surLimit && match.scores[sideOf(p, match.players)] >= SUR_STOPS_AT);
}

function gainOf(card, taken, table, surs) {
  if (taken.length === 0) return 0;
  const clears = taken.length === table.length && card.rank !== 'J';
  return worth([card, ...taken]) + (clears && surs ? SUR_POINTS : 0);
}

function unseenBy(match, p) {
  const seen = new Set([...match.hands[p], ...match.table, ...match.piles.flat()].map((c) => c.id));
  return createDeck().filter((c) => !seen.has(c.id));
}

function bestReply(table, unseen, held, surs) {
  if (held === 0 || unseen.length === 0) return 0;
  const chance = Math.min(1, held / unseen.length);
  const gains = unseen
    .map((card) => Math.max(0, ...capturesOf(card, table).map((taken) => gainOf(card, taken, table, surs))))
    .sort((a, b) => b - a);
  let left = 1;
  let expected = 0;
  for (const gain of gains) {
    if (gain === 0 || left < 0.001) break;
    expected += gain * left * chance;
    left *= 1 - chance;
  }
  return expected;
}

export function botAction(match) {
  const p = match.turn;
  const next = (p + 1) % match.players;
  const unseen = unseenBy(match, p);
  const held = match.hands[next].length;
  const last = isLastRound(match);
  let best = null;
  for (const card of match.hands[p]) {
    const captures = capturesOf(card, match.table);
    for (const taken of captures.length > 0 ? captures : [[]]) {
      const table = taken.length > 0 ? match.table.filter((c) => !taken.includes(c)) : [...match.table, card];
      const kept = card.rank === 'J' && !last ? JACK_KEPT : 0;
      const score = gainOf(card, taken, match.table, canSur(match, p)) - kept - REPLY_WEIGHT * bestReply(table, unseen, held, canSur(match, next));
      if (!best || score > best.score) best = { score, card, taken };
    }
  }
  return { type: 'play', id: best.card.id, take: best.taken.map((c) => c.id) };
}
