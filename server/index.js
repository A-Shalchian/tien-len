import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import { toNodeHandler } from 'better-auth/node';
import scoresRouter from './scores.js';
import profileRouter, { deleteAccount, loadProfile } from './profile.js';
import { hasAcceptedTerms } from './terms.js';
import { createAdminRouter } from './admin.js';
import { liveView } from './admin-data.js';
import { auth, getUser, getUserFromHeaders, publicName } from './auth.js';
import { getBalance, recordOnlineHand } from './chips.js';
import { createGameServer, MAX_MESSAGE_BYTES } from './game-server.js';
import { createHokmServer } from './hokm/server.js';
import { createPasurServer } from './pasur/server.js';
import { createKhabisServer } from './khabis/server.js';
import { createDaily } from './solitaire/daily.js';
import { KLONDIKE } from './solitaire/klondike.js';
import { createKlondikeRouter, createSolitaireRouter } from './solitaire/routes.js';
import { createScreens } from './screens.js';
import { createReplayRouter } from './hokm/replay-routes.js';
import { saveReplay } from './hokm/replays.js';
import { pageVersion } from './hokm/version.js';
import { createTableStore } from './table-store.js';
import { createEmoteStore } from './emotes.js';
import { createCleanup } from './cleanup.js';
import { pool, transaction } from './db.js';
import { captureErrors, createStats, measureTraffic } from './stats.js';
import { createVisits, visitRoute } from './visits.js';
import { createTop, createTopRouter, recordMatch, resultsSaved } from './top.js';
import {
  clientIp, securityHeaders, allowedOrigins, isAllowedOrigin, limitOpenConnections, smallJson, refuseBrokenAddress, authLimiter, appSignInLimiter, inviteLimiter, apiLimiter, pageLimiter,
} from './security.js';
import { createSeo } from './seo.js';
import { createTraffic } from './traffic.js';
import { isOldAddress, sendToNewAddress } from './old-address.js';
import { migrate } from './migrate.js';

import { fileURLToPath } from 'url';
import path from 'path';

captureErrors();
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
app.use(traffic.pages, pageLimiter, refuseBrokenAddress);
app.use(sendToNewAddress());
app.use(createSeo(clientDist));
app.use(express.static(clientDist, { index: false }));
const cleanup = createCleanup();
app.use('/api/auth/app', appSignInLimiter);
app.use('/api/auth', authLimiter, smallJson, cleanup.afterRequest);
app.use('/api/join', inviteLimiter);
app.use('/api', apiLimiter);
app.post('/api/opened', smallJson, visitRoute(createVisits()));
app.all('/api/auth/*', toNodeHandler(auth));

const httpServer = createServer(app);
const version = process.env.RENDER_GIT_COMMIT?.slice(0, 7) || null;
const stats = createStats({ run: transaction, traffic: measureTraffic(httpServer), version });
const saveCounts = process.env.RENDER_SERVICE_ID ? stats.flush : async () => {};
pool.on('acquire', stats.usedDatabase);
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

const CLOSED_BY_ADMIN = 'An admin closed this room.';
let game;
let hokm;
let pasur;
let khabis;
app.use('/api/admin', createAdminRouter({
  live: () => liveView({ game, hokm, pasur, khabis, version }),
  close: {
    tienlen: (code) => game.closeRoomFor(code, CLOSED_BY_ADMIN),
    hokm: (code) => hokm.closeRoomFor(code, CLOSED_BY_ADMIN),
    pasur: (code) => pasur.closeRoomFor(code, CLOSED_BY_ADMIN),
    khabis: (code) => khabis.closeRoomFor(code, CLOSED_BY_ADMIN),
  },
  saveCounts,
  emotes,
}));
app.get('/api/emotes', (req, res) => res.json({ enabled: emotes.enabledIds(), hokm: emotes.hokmIds() }));
app.delete('/api/me', express.json(), deleteAccount({
  closeAccount: (id) => game.closeAccount(id),
  reopenAccount: (id) => game.reopenAccount(id),
}));
app.use('/api/hokm/replays', createReplayRouter({ getUser, hasAcceptedTerms }));
const daily = createDaily(pool);
const klondike = createDaily(pool, { game: KLONDIKE });
app.use('/api/solitaire/klondike', createKlondikeRouter({ daily: klondike, getUser, hasAcceptedTerms }));
app.use('/api/solitaire', createSolitaireRouter({ daily, getUser, hasAcceptedTerms }));
app.use('/api/top', createTopRouter({ top: createTop(), getUser }));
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
daily.dealOf(daily.today()).catch((err) => console.error('Could not deal the daily solitaire', err));
const prepareKlondike = () => klondike.prepare().catch((err) => console.error('Could not deal the daily klondike', err));
prepareKlondike();
setInterval(prepareKlondike, 3600000).unref();
const site = process.env.RENDER_SERVICE_ID || 'local';
const screens = createScreens(io);
game = createGameServer(io, {
  getUser: getUserFromHeaders,
  loadPlayer,
  getBalance,
  recordOnlineHand,
  isEmoteEnabled: (id) => emotes.isEnabled(id),
  version: pageVersion(clientDist),
  store: createTableStore(pool, 'tienlen_tables', site),
  screens,
  recordMatch,
});
hokm = createHokmServer(io, {
  getUser: getUserFromHeaders,
  loadPlayer,
  isEmoteEnabled: (id) => emotes.isHokmEnabled(id),
  version: pageVersion(clientDist),
  store: createTableStore(pool, 'hokm_tables', site),
  screens,
  recordMatch,
  saveReplay,
});
pasur = createPasurServer(io, {
  getUser: getUserFromHeaders,
  loadPlayer,
  isEmoteEnabled: (id) => emotes.isHokmEnabled(id),
  version: pageVersion(clientDist),
  store: createTableStore(pool, 'pasur_tables', site),
  screens,
  recordMatch,
});
khabis = createKhabisServer(io, {
  getUser: getUserFromHeaders,
  loadPlayer,
  isEmoteEnabled: (id) => emotes.isHokmEnabled(id),
  version: pageVersion(clientDist),
  store: createTableStore(pool, 'khabis_tables', site),
  screens,
  recordMatch,
});
if (process.env.RENDER_SERVICE_ID) stats.start();
let shuttingDown = false;
process.on('SIGTERM', () => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('SIGTERM received, saving tables for the next server');
  Promise.all([game, hokm, pasur, khabis].map((tables) => tables.handOff(290000)))
    .then((all) => console.log(`Shutting down with ${all.reduce((sum, { unfinished }) => sum + unfinished, 0)} unfinished hands`))
    .catch((err) => console.error('Drain failed', err))
    .then(() => Promise.race([resultsSaved(), new Promise((resolve) => setTimeout(resolve, 10000))]))
    .then(() => Promise.race([saveCounts(), new Promise((resolve) => setTimeout(resolve, 10000))]))
    .catch((err) => console.error('Could not save the counts', err))
    .finally(() => process.exit(0));
});

httpServer.on('error', (err) => {
  console.error('Server could not start', err);
  process.exit(1);
});
httpServer.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
