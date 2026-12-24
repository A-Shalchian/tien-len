import { DEFAULT_CLOTH, DEFAULT_DECK, isCloth, isDeck } from './decks.js';
import { isSort } from './combos.js';

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    return;
  }
}

const saved = (key, known, usual) => (known(read(key)) ? read(key) : usual);

export const savedDeck = () => saved('tienlen-deck', isDeck, DEFAULT_DECK);
export const saveDeck = (id) => write('tienlen-deck', id);
export const savedCloth = () => saved('tienlen-cloth', isCloth, DEFAULT_CLOTH);
export const saveCloth = (id) => write('tienlen-cloth', id);
export const savedSort = () => saved('tienlen-sort', isSort, 'rank');
export const saveSort = (id) => write('tienlen-sort', id);
export const savedName = () => read('tienlen-name') || read('hokm-name') || '';
export const saveName = (name) => write('tienlen-name', name);
export const savedPlayers = () => ([2, 3, 4].includes(Number(read('tienlen-players'))) ? Number(read('tienlen-players')) : 4);
export const savePlayers = (n) => write('tienlen-players', String(n));
