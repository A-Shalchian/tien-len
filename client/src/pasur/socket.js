import { io } from 'socket.io-client';
import { pageVersion, stored } from '../hokm/socket.js';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || globalThis.location?.origin;

export function connectPasur() {
  return io(`${SERVER_URL}/pasur`, {
    auth: { key: stored('localStorage', 'tienlen-player-key'), tab: stored('sessionStorage', 'pasur-tab'), version: pageVersion() },
    reconnectionDelay: 500,
    reconnectionDelayMax: 4000,
  });
}
