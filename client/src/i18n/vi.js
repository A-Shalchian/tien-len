import common from './vi/common.js';
import landing from './vi/landing.js';
import rules from './vi/rules.js';
import legal from './vi/legal.js';
import tracker from './vi/tracker.js';
import profile from './vi/profile.js';
import game from './vi/game.js';
import admin from './vi/admin.js';
import hokm from './vi/hokm.js';
import tienlen from './vi/tienlen.js';
import server, { patterns } from './vi/server.js';

export const viPatterns = patterns;

export default {
  ...hokm,
  ...tienlen,
  ...server,
  ...landing,
  ...rules,
  ...legal,
  ...tracker,
  ...profile,
  ...game,
  ...admin,
  ...common,
};
