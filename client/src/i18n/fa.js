import common from './fa/common.js';
import landing from './fa/landing.js';
import rules from './fa/rules.js';
import legal from './fa/legal.js';
import tracker from './fa/tracker.js';
import profile from './fa/profile.js';
import game from './fa/game.js';
import admin from './fa/admin.js';
import hokm from './fa/hokm.js';
import pasur from './fa/pasur.js';
import tienlen from './fa/tienlen.js';
import khabis from './fa/khabis.js';
import solitaire from './fa/solitaire.js';
import board from './fa/board.js';
import server, { patterns as serverPatterns } from './fa/server.js';
import { keepCardsReadable } from './digits.js';

export const patterns = serverPatterns.map(([pattern, line]) => [pattern, keepCardsReadable(line)]);

const lines = {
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

export default Object.fromEntries(Object.entries(lines).map(([text, line]) => [text, keepCardsReadable(line)]));
