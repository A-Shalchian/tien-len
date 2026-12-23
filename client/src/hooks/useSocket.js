import { io } from 'socket.io-client';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || '';
const KEY_NAME = 'tienlen-player-key';

function stored(storage, name) {
  const fresh = () => globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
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

const socket = io(SERVER_URL || window.location.origin, {
  auth: { key: stored('localStorage', KEY_NAME), tab: stored('sessionStorage', 'tienlen-tab') },
  autoConnect: true,
  reconnection: true,
  reconnectionAttempts: 10,
  reconnectionDelay: 1000,
});

socket.on('server-moved', () => socket.io.engine.close());

export function useSocket() {
  return socket;
}
