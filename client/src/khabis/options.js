export const MIN_SEATS = 2;
export const MAX_SEATS = 8;
const TWO_DECKS_FROM = 6;
const PLUS_TWO_DECKS_FROM = 4;
export const SEAT_CHOICES = [2, 3, 4, 5, 6, 7, 8];

export const CHOICES = {
  cards: [7, 5],
  end: ['100', '200', 'last'],
  two: ['deck', 'hand'],
  eight: ['more', 'win'],
  call: ['on', 'off'],
  plus: ['off', 'on'],
};

export const DEFAULTS = { cards: 7, end: '100', two: 'deck', eight: 'more', call: 'on', plus: 'off' };

export function cleanOptions(wanted) {
  const given = wanted && typeof wanted === 'object' ? wanted : {};
  return Object.fromEntries(Object.entries(CHOICES).map(([name, known]) => [name, known.includes(given[name]) ? given[name] : DEFAULTS[name]]));
}

export const isSeats = (n) => SEAT_CHOICES.includes(n);
export const deckCount = (seats, { plus } = DEFAULTS) => (seats >= (plus === 'on' ? PLUS_TWO_DECKS_FROM : TWO_DECKS_FROM) ? 2 : 1);
export const limitOf = ({ end }) => (end === 'last' ? null : Number(end));

const WORTH = { 7: 0, J: 20, Q: 3, K: 4, A: 11 };
export const worthOf = ({ rank }) => WORTH[rank] ?? Number(rank);
export const handWorth = (cards) => cards.reduce((sum, card) => sum + worthOf(card), 0);

export const SPECIAL_RANKS = ['A', '2', '7', '8', '10', 'J'];
export const PENALTY = 2;
