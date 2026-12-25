import { io } from 'socket.io-client';
import { pageVersion, stored } from '../hokm/socket.js';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || globalThis.location?.origin;

export function connectKhabis() {
  return io(`${SERVER_URL}/khabis`, {
    auth: { key: stored('localStorage', 'tienlen-player-key'), tab: stored('sessionStorage', 'khabis-tab'), version: pageVersion() },
    reconnectionDelay: 500,
    reconnectionDelayMax: 4000,
  });
}
