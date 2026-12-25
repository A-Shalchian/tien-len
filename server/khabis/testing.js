import { createServer } from 'http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { createScreens } from '../screens.js';
import { createKhabisServer } from './server.js';

export const errors = [];
export const sockets = [];
const servers = [];

export async function listen(deps = {}) {
  const http = createServer();
  const io = new Server(http);
  const onError = (err, where) => errors.push(`${where}: ${err.stack}`);
  const screens = createScreens(io);
  const khabis = createKhabisServer(io, {
    onError,
    screens,
    limits: { events: 1e6, rooms: 1e6, addressRooms: 1e6, wrongCodes: 1e6, connections: 1e6 },
    animationMs: () => 0,
    botThinkMs: () => 1,
    botCallMs: () => 1,
    botCatchMs: () => 1,
    callGraceMs: 0,
    turnMs: 60000,
    timeoutSlackMs: 0,
    nextHandMs: 5,
    resumeMs: 5,
    claimEveryMs: 20,
    ...deps,
  });
  await new Promise((resolve) => http.listen(0, resolve));
  servers.push(() => { io.close(); http.close(); });
  return { khabis, screens, url: `http://localhost:${http.address().port}` };
}

export function client(target, id = `player-${sockets.length}-key`, auth = {}) {
  const socket = connect(`${target}/khabis`, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { key: id, tab: id, ...auth } });
  socket.seen = [];
  socket.onAny((event, data) => socket.seen.push([event, data]));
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
  const saved = [];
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
