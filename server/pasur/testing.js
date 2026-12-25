import { createServer } from 'http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { createHokmServer } from '../hokm/server.js';
import { createScreens } from '../screens.js';
import { createPasurServer } from './server.js';

export const errors = [];
export const sockets = [];
const servers = [];

export async function listen(deps = {}) {
  const http = createServer();
  const io = new Server(http);
  const screens = createScreens(io);
  createHokmServer(io, { screens });
  const pasur = createPasurServer(io, {
    screens,
    onError: (err, where) => errors.push(`${where}: ${err.stack}`),
    limits: { events: 1e6, rooms: 1e6, addressRooms: 1e6, wrongCodes: 1e6, connections: 1e6 },
    animationMs: () => 0,
    botThinkMs: () => 1,
    turnMs: 60000,
    timeoutSlackMs: 0,
    nextHandMs: 5,
    ...deps,
  });
  await new Promise((resolve) => http.listen(0, resolve));
  servers.push(() => { io.close(); http.close(); });
  return { pasur, url: `http://localhost:${http.address().port}` };
}

export function client(target, id = `player-${sockets.length}-key`, auth = {}) {
  const socket = connect(`${target}/pasur`, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { key: id, tab: id, ...auth } });
  sockets.push(socket);
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

export function until(socket, event, matches = () => true, ms = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event} within ${ms} ms`)), ms);
    timer.unref();
    const listener = (data) => {
      if (!matches(data)) return;
      clearTimeout(timer);
      socket.off(event, listener);
      resolve(data);
    };
    socket.on(event, listener);
  });
}

export function memoryStore() {
  let saved = [];
  return {
    save: async (tables) => { saved.push(...JSON.parse(JSON.stringify(tables))); },
    claim: async () => saved.splice(0),
  };
}

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function closeAll() {
  for (const socket of sockets) socket.disconnect();
  for (const close of servers) close();
}
