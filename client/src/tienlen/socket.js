import { io } from 'socket.io-client';
import { pageVersion, stored } from '../hokm/socket.js';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || globalThis.location?.origin;

export function connectTienLen() {
  return io(SERVER_URL, {
    auth: { key: stored('localStorage', 'tienlen-player-key'), tab: stored('sessionStorage', 'tienlen-tab'), version: pageVersion() },
    reconnectionDelay: 500,
    reconnectionDelayMax: 4000,
  });
}

const TABLE_EVENTS = [
  'game-start', 'rejoined', 'game-state', 'hand-over', 'paused', 'unpaused', 'agreed', 'notice', 'tv', 'deck', 'cloth', 'emote', 'chat',
  'invalid-play', 'turn-timeout', 'player-away', 'player-back', 'player-kicked', 'bought-in', 'waiting-for-opponent', 'next-hand-timer',
  'server-update', 'kicked-low-balance', 'game-over-insufficient',
];

export function createFeed(socket) {
  let listener = null;
  let kept = [];
  const push = (event, data = {}) => {
    const message = { event, data, at: Date.now() };
    if (listener) listener(message);
    else kept = event === 'game-start' || event === 'rejoined' ? [message] : [...kept, message].slice(-60);
  };
  for (const event of TABLE_EVENTS) socket.on(event, (data) => push(event, data));
  return {
    push,
    detach() {
      listener = null;
      kept = [];
    },
    listen(fn) {
      listener = fn;
      const waiting = kept;
      kept = [];
      waiting.forEach(fn);
      return () => {
        if (listener === fn) listener = null;
      };
    },
  };
}
