import { isDeal, replay } from './rules.js';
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
export const savedOpen = () => (['daily', 'free'].includes(read('solitaire-open')) ? read('solitaire-open') : null);
export const saveOpen = (kind) => write('solitaire-open', kind);
