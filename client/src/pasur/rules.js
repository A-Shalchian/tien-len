export const HAND_CARDS = 4;
export const TABLE_CARDS = 4;
export const TARGETS = [62, 100];
export const SUR_POINTS = 5;
export const SUR_STOPS_AT = 50;
export const CLUB_POINTS = 7;

const ELEVEN = 11;

export const valueOf = ({ rank }) => (rank === 'A' ? 1 : Number(rank) || 0);
export const isRoyal = ({ rank }) => rank === 'K' || rank === 'Q';
export const sidesIn = (players) => (players === 4 ? 2 : players);
export const sideOf = (p, players) => (players === 4 ? p % 2 : p);
export const roundsIn = (players) => (52 - TABLE_CARDS) / (HAND_CARDS * players);

function sumsTo(cards, wanted, from = 0) {
  if (wanted === 0) return [[]];
  const found = [];
  for (let i = from; i < cards.length; i++) {
    const value = valueOf(cards[i]);
    if (value > wanted) continue;
    for (const rest of sumsTo(cards, wanted - value, i + 1)) found.push([cards[i], ...rest]);
  }
  return found;
}

export function capturesOf(card, table) {
  if (card.rank === 'J') {
    const swept = table.filter((c) => !isRoyal(c));
    return swept.length > 0 ? [swept] : [];
  }
  if (isRoyal(card)) return table.filter((c) => c.rank === card.rank).map((c) => [c]);
  return sumsTo(table.filter((c) => valueOf(c) > 0), ELEVEN - valueOf(card));
}

export function pointsOf(card) {
  if (card.id === '10D') return 3;
  if (card.id === '2C') return 2;
  return card.rank === 'A' || card.rank === 'J' ? 1 : 0;
}

export const sameCards = (cards, ids) => Array.isArray(ids) && cards.length === ids.length && cards.every((c) => ids.includes(c.id));
