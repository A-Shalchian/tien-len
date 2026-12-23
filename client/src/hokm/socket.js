import { io } from 'socket.io-client';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || window.location.origin;

const fresh = () => globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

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

export function connectHokm() {
  return io(`${SERVER_URL}/hokm`, {
    auth: { key: stored('localStorage', 'tienlen-player-key'), tab: stored('sessionStorage', 'hokm-tab') },
    reconnectionDelay: 500,
    reconnectionDelayMax: 4000,
  });
}
