import { sideOf } from './rules.js';

export const partnerOf = (p) => (p + 2) % 4;

export function sideName(t, { side, seats, you }) {
  const players = seats.length;
  if (you !== null && side === sideOf(you, players)) return players === 4 ? t('Us') : t('You');
  if (players !== 4) return seats[side].name;
  return you === null ? t('{a} and {b}', { a: seats[side].name, b: seats[side + 2].name }) : t('Them');
}
