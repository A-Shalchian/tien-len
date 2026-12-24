import { DEFAULT_DECK, isDeck } from './decks.js';
import { readLayout } from './layout.js';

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
    return true;
  } catch {
    return false;
  }
}

export function savedSeen(code) {
  try {
    const [table, id] = sessionStorage.getItem('hokm-chat-seen').split(':');
    return table === code ? Number(id) : 0;
  } catch {
    return 0;
  }
}

export function saveSeen(code, id) {
  try {
    sessionStorage.setItem('hokm-chat-seen', `${code}:${id}`);
  } catch {
    return;
  }
}

export const savedDeck = () => (isDeck(read('hokm-deck')) ? read('hokm-deck') : DEFAULT_DECK);
export const saveDeck = (id) => write('hokm-deck', id);
export const savedLayout = () => readLayout(read('hokm-layout'));
export const saveLayout = (layout) => write('hokm-layout', JSON.stringify(layout));
export const savedChaos = () => read('hokm-chaos') === 'true';
export const savedTeams = () => read('hokm-teams') === 'true';
export const saveTeams = (on) => write('hokm-teams', String(on));
export const saveChaos = (on) => write('hokm-chaos', String(on));
