import { limitOf } from './options.js';

export const OPTION_TEXTS = {
  end: { title: 'The game ends', labels: { 100: 'At 100 points', 200: 'At 200 points', last: 'One player left' } },
  cards: { title: 'Cards at the start', labels: { 7: '7 cards', 5: '5 cards' } },
  two: { title: 'A 2 gives a card from', labels: { deck: 'The deck', hand: 'Your hand' } },
  eight: { title: 'Last card is an 8', labels: { more: 'Play on', win: 'You win' } },
  call: { title: 'Say "tak barg" on your last card', labels: { on: 'Yes', off: 'No' } },
};

export const isPlus = (options) => options.plus === 'on';
export const nameText = (t, options) => (isPlus(options) ? t('7 Khabis +') : null);
export const endText = (t, options) => (options.end === 'last' ? t('Until one player is left') : t('To {n} points', { n: limitOf(options) }));
export const goalText = (t, options) => [nameText(t, options), endText(t, options)].filter(Boolean).join(' · ');

export const CARD_TEXTS = [
  ['7', 'The next player takes 2 cards, or plays a 7 and passes it on. Every 7 adds 2 more cards.'],
  ['2', 'Pick a player. They take 1 card.'],
  ['8', 'You play again. You cannot finish on an 8.'],
  ['10', 'The direction turns around.'],
  ['A', 'The next player is skipped.'],
  ['J', 'Goes on any card except a waiting 7. You name the suit.'],
];

export const PLAIN_RANKS = ['3', '4', '5', '6', '9', 'Q', 'K'];

const HOUSE_TEXTS = {
  2: ({ two }) => two === 'hand' && 'Pick a player. They get 1 card from your hand.',
  8: ({ eight }) => eight === 'win' && 'You play again. You can finish on an 8.',
};
const DUEL_TEXTS = {
  A: 'The other player is skipped, so you play again.',
  10: 'The direction turns around. With 2 players that changes nothing.',
};

export const cardText = (rank, options, playing) => (playing === 2 && DUEL_TEXTS[rank]) || HOUSE_TEXTS[rank]?.(options) || CARD_TEXTS.find(([known]) => known === rank)?.[1];

const HOW_TO = [
  'Everyone gets 7 cards. Play a card with the same suit or the same number as the top card.',
  'Nothing fits? Take a card. If it fits, play it. If not, the next player goes.',
  'Two cards with the same number? Press both to play them together.',
  'Down to 1 card? Tap "Tak barg!" within 1.5 seconds. After that the others can catch you, and you take 1 more.',
  'First to play every card wins the hand. The others count the points left in their hand.',
  'When someone reaches 100 points the game ends. The lowest score wins.',
];

const DRAW_TEXT = 'Nothing fits? Take a card. If it fits, play it. If not, the next player goes.';
export const PLUS_TEXT = 'Nothing fits? Keep taking cards until one fits, then play it.';
export const howTo = (options) => (isPlus(options) ? HOW_TO.map((line) => (line === DRAW_TEXT ? PLUS_TEXT : line)) : HOW_TO);
