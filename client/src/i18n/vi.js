import common from './vi/common.js';
import landing from './vi/landing.js';
import rules from './vi/rules.js';
import legal from './vi/legal.js';
import tracker from './vi/tracker.js';
import profile from './vi/profile.js';
import game from './vi/game.js';
import admin from './vi/admin.js';
import hokm from './vi/hokm.js';
import pasur from './vi/pasur.js';
import tienlen from './vi/tienlen.js';
import khabis from './vi/khabis.js';
import solitaire from './vi/solitaire.js';
import board from './vi/board.js';
import server, { patterns } from './vi/server.js';

export { patterns };

export default {
  ...hokm,
  ...pasur,
  ...tienlen,
  ...khabis,
  ...solitaire,
  ...board,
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
