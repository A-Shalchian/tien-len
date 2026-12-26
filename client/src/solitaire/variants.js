import { firstOpen } from './klondike.js';
import { readFaces, saveGame, saveKlondike, savedGame, savedKlondike, writeFaces } from './prefs.js';

const NEW = { moves: '', hints: 0, playedMs: 0, won: false, by: null };
const facesFrom = (seen) => writeFaces(Array.from({ length: 52 }, (_, id) => seen[id] ?? ''));
const samePart = (faces, seen) => firstOpen().every((id) => readFaces(faces)[id] === seen[id]);

export const VARIANTS = {
  klondike: {
    id: 'klondike',
    name: 'Klondike',
    path: '/solitaire/klondike',
    rules: '/solitaire/klondike/rules',
    api: '/solitaire/klondike',
    text: 'Turn over the hidden cards. This is the solitaire most people know.',
    lead: 'One Klondike deal a day, the same for everyone. It can always be won.',
    draws: [1, 3],
    howTo: [
      'Turn over all the face-down cards and build four piles from ace to king, one for each suit, at the top right.',
      'In the columns, a card goes on a card one higher in the other color. A red 6 goes on a black 7.',
      'When you move the last open card of a column, the card under it turns over.',
      'Tap the deck for a new card. You can go through the deck as often as you like.',
      'Only a king goes in an empty column.',
      'Tap a card to send it to a good place, or drag it where you want.',
    ],
    saved: savedKlondike,
    save: saveKlondike,
    isSame: (old, data) => old.day === data.day && samePart(old.faces, data.seen),
    daily: (data) => ({ ...NEW, kind: 'daily', day: data.day, draw: 1, faces: facesFrom(data.seen) }),
    random: (data, draw = 1) => ({ ...NEW, kind: 'free', token: data.token, draw, faces: facesFrom(data.seen) }),
  },
  freecell: {
    id: 'freecell',
    name: 'FreeCell',
    path: '/solitaire/freecell',
    rules: '/solitaire/freecell/rules',
    api: '/solitaire',
    text: 'Every card is face up from the start, and four free cells help you sort them.',
    lead: 'One FreeCell deal a day, the same for everyone. It can always be won.',
    howTo: [
      'Build four piles from ace to king, one for each suit, at the top right.',
      'In the columns, a card goes on a card one higher in the other color. A red 6 goes on a black 7.',
      'The four cells at the top left hold one card each. Any card can go in an empty column.',
      'The more cells and columns are empty, the more cards you can move at once.',
      'Tap a card to send it to a good place, or drag it where you want.',
    ],
    saved: savedGame,
    save: saveGame,
    isSame: (old, data) => old.day === data.day && old.deal === data.deal,
    daily: (data) => ({ ...NEW, kind: 'daily', day: data.day, deal: data.deal }),
    random: (data) => ({ ...NEW, kind: 'free', deal: data.deal }),
  },
};
