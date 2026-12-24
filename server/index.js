import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import { toNodeHandler } from 'better-auth/node';
import scoresRouter from './scores.js';
import profileRouter, { deleteAccount, loadProfile } from './profile.js';
import { createAdminRouter } from './admin.js';
import { auth, getUserFromHeaders, publicName } from './auth.js';
import { getBalance, recordOnlineHand } from './chips.js';
import { createGameServer, MAX_MESSAGE_BYTES } from './game-server.js';
import { createHokmServer } from './hokm/server.js';
import { pageVersion } from './hokm/version.js';
import { createTableStore } from './table-store.js';
import { createEmoteStore } from './emotes.js';
import { createCleanup } from './cleanup.js';
import { pool } from './db.js';
import {
  clientIp, securityHeaders, allowedOrigins, isAllowedOrigin, limitOpenConnections, smallJson, authLimiter, inviteLimiter, apiLimiter, pageLimiter,
} from './security.js';
import { createSeo } from './seo.js';
import { createTraffic } from './traffic.js';
import { isOldAddress, sendToNewAddress } from './old-address.js';
import { migrate } from './migrate.js';

import { fileURLToPath } from 'url';
import path from 'path';

process.on('unhandledRejection', (err) => console.error('Unhandled promise rejection', err));
process.on('uncaughtException', (err) => console.error('Uncaught exception', err));

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.join(__dirname, '..', 'client', 'dist');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(securityHeaders());
app.use(cors({ origin: allowedOrigins() }));
app.get('/healthz', (req, res) => res.json({ ok: true }));
const traffic = createTraffic();
app.use(traffic.pages, pageLimiter);
app.use(sendToNewAddress());
app.use(createSeo(clientDist));
app.use(express.static(clientDist, { index: false }));
const cleanup = createCleanup();
app.use('/api/auth', authLimiter, smallJson, cleanup.afterRequest);
app.use('/api/join', inviteLimiter);
app.use('/api', apiLimiter);
app.all('/api/auth/*', toNodeHandler(auth));

const httpServer = createServer(app);
const io = new Server(httpServer, {
  maxHttpBufferSize: MAX_MESSAGE_BYTES,
  cors: {
    origin: allowedOrigins(),
    methods: ['GET', 'POST'],
  },
  allowRequest: (req, callback) => callback(null, (isAllowedOrigin(req.headers.origin) || isOldAddress(req.headers.origin))
    && !traffic.isUsedUp(clientIp(req.headers, req.socket.remoteAddress))),
});
limitOpenConnections(io);
traffic.sockets(io);

async function loadPlayer(userId) {
  const profile = await loadProfile(userId);
  if (!profile) return null;
  return { userId: profile.id, name: publicName(profile.displayName, profile.googleName), termsAccepted: !!profile.termsAcceptedAt };
}

const emotes = createEmoteStore(pool);

let game;
app.use('/api/admin', createAdminRouter({
  live: () => game.live(),
  closeRoom: (code) => game.closeRoomFor(code, 'An admin closed this room.'),
  emotes,
}));
app.get('/api/emotes', (req, res) => res.json({ enabled: emotes.enabledIds(), hokm: emotes.hokmIds() }));
app.delete('/api/me', express.json(), deleteAccount({
  closeAccount: (id) => game.closeAccount(id),
  reopenAccount: (id) => game.reopenAccount(id),
}));
app.use('/api', profileRouter);
app.use('/api', scoresRouter);

app.get('*', (req, res) => {
  res.sendFile(path.join(clientDist, 'index.html'));
});

const PORT = process.env.PORT || 3001;
await migrate();
await emotes.load();
await cleanup.run();
cleanup.start();
const site = process.env.RENDER_SERVICE_ID || 'local';
game = createGameServer(io, {
  getUser: getUserFromHeaders,
  loadPlayer,
  getBalance,
  recordOnlineHand,
  isEmoteEnabled: (id) => emotes.isEnabled(id),
  version: pageVersion(clientDist),
  store: createTableStore(pool, 'tienlen_tables', site),
});
const hokm = createHokmServer(io, {
  getUser: getUserFromHeaders,
  loadPlayer,
  isEmoteEnabled: (id) => emotes.isHokmEnabled(id),
  version: pageVersion(clientDist),
  store: createTableStore(pool, 'hokm_tables', site),
});
let shuttingDown = false;
process.on('SIGTERM', () => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('SIGTERM received, saving tables for the next server');
  Promise.all([game.handOff(290000), hokm.handOff(290000)])
    .then(([tienLen, hokmRooms]) => console.log(`Shutting down with ${tienLen.unfinished + hokmRooms.unfinished} unfinished hands`))
    .catch((err) => console.error('Drain failed', err))
    .finally(() => process.exit(0));
});

httpServer.on('error', (err) => {
  console.error('Server could not start', err);
  process.exit(1);
});
httpServer.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
