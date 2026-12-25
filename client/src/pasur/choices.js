import { capturesOf, pointsOf } from './rules.js';

const worth = (cards, table) => cards.reduce((sum, c) => sum + pointsOf(c) + (c.suit === 'C' ? 0.6 : 0) + 0.05, 0) + (cards.length === table.length ? 5 : 0);

export function choicesOf(card, table) {
  return capturesOf(card, table).sort((a, b) => worth(b, table) - worth(a, table));
}

export const fitting = (options, wanted) => options.filter((cards) => wanted.every((id) => cards.some((c) => c.id === id)));

export function aimOf(options, wanted = []) {
  if (options.length === 0) return null;
  const fits = fitting(options, wanted);
  const soft = new Set(fits.flat().map((c) => c.id));
  const strong = new Set(fits.length === 1 ? fits[0].map((c) => c.id) : wanted);
  return { strong, soft };
}
