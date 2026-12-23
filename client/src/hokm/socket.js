import { io } from 'socket.io-client';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || window.location.origin;

export const fresh = () => globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

function stored(storage, name) {
  try {
    let value = window[storage].getItem(name);
    if (!value) {
      value = fresh();
      window[storage].setItem(name, value);
    }
    return value;
  } catch {
    return fresh();
  }
}

export function pageVersion() {
  return document.querySelector('script[type="module"][src^="/assets/"]')?.getAttribute('src') || 'dev';
}

export function reloadOnce() {
  const version = pageVersion();
  try {
    if (sessionStorage.getItem('hokm-reloaded') === version) return;
    sessionStorage.setItem('hokm-reloaded', version);
  } catch {
    return;
  }
  window.location.reload();
}

export function connectHokm() {
  const socket = io(`${SERVER_URL}/hokm`, {
    auth: { key: stored('localStorage', 'tienlen-player-key'), tab: stored('sessionStorage', 'hokm-tab'), version: pageVersion() },
    reconnectionDelay: 500,
    reconnectionDelayMax: 4000,
  });
  socket.on('server-moved', () => socket.io.engine.close());
  return socket;
}
