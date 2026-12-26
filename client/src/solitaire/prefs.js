import { CARDS, isDeal, replay } from './rules.js';
import { DRAWS, firstOpen, rebuild } from './klondike.js';
import { DECK_IDS, DEFAULT_DECK } from './faces.js';

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    return;
  }
}

export const savedDeck = () => (DECK_IDS.includes(read('solitaire-deck')) ? read('solitaire-deck') : DEFAULT_DECK);
export const saveDeck = (id) => write('solitaire-deck', id);

export function savedGame(kind) {
  try {
    const game = JSON.parse(read(`solitaire-${kind}`));
    if (!isDeal(game?.deal) || !replay(game.deal, game.moves)) return null;
    return { ...game, kind, playedMs: Number(game.playedMs) || 0, hints: Number(game.hints) || 0 };
  } catch {
    return null;
  }
}

export const saveGame = (game) => write(`solitaire-${game.kind}`, JSON.stringify(game));

export const readFaces = (text) => (typeof text === 'string' && text.length === 52 ? [...text].map((card) => (CARDS.includes(card) ? card : '')) : null);
export const writeFaces = (faces) => faces.map((card) => card || '.').join('');

export function savedKlondike(kind) {
  try {
    const game = JSON.parse(read(`klondike-${kind}`));
    const faces = readFaces(game?.faces);
    if (!faces || !DRAWS.includes(game.draw) || firstOpen().some((id) => !faces[id]) || !rebuild(faces, game.draw, game.moves)) return null;
    if (kind === 'daily' ? typeof game.day !== 'string' : typeof game.token !== 'string') return null;
    return { ...game, kind, playedMs: Number(game.playedMs) || 0, hints: Number(game.hints) || 0 };
  } catch {
    return null;
  }
}

export const saveKlondike = (game) => write(`klondike-${game.kind}`, JSON.stringify(game));
export const dropKlondike = (kind) => write(`klondike-${kind}`, null);

const OPEN = { freecell: 'solitaire-open', klondike: 'klondike-open' };
export const savedOpen = (game = 'freecell') => (['daily', 'free'].includes(read(OPEN[game])) ? read(OPEN[game]) : null);
export const saveOpen = (kind, game = 'freecell') => write(OPEN[game], kind);
