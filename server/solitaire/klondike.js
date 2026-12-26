import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { shuffledDeal } from '../../client/src/solitaire/rules.js';
import { firstOpen, replay } from '../../client/src/solitaire/klondike.js';
import { randomDeal } from './daily.js';
import { createKlondikeSearch } from './klondike-solver.js';

const SEARCH_LIMIT = 1000;
const STEPS_AT_ONCE = 10;
const RANGE = 2 ** 32;
const TOKEN = /^([13][\w-]{16})\.([\w-]{43})$/;

const breathe = () => new Promise((done) => setImmediate(done));

export async function winnableKlondike(next = randomDeal) {
  for (;;) {
    const cards = next();
    const search = createKlondikeSearch(cards, { limit: SEARCH_LIMIT });
    let result = search.run(STEPS_AT_ONCE);
    while (!result) {
      await breathe();
      result = search.run(STEPS_AT_ONCE);
    }
    if (result.status === 'won') return cards;
    await breathe();
  }
}

export const KLONDIKE = {
  days: 'klondike_days',
  plays: 'klondike_plays',
  makeDeal: winnableKlondike,
  replay: (deal, text) => replay(deal, 1, text),
};

export const cardsFor = (deal, ids) => Object.fromEntries([...ids].map((id) => [id, deal[id]]));
export const firstCards = (deal) => cardsFor(deal, firstOpen());

function keyFor(purpose) {
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (!secret) throw new Error('BETTER_AUTH_SECRET is not set');
  return Buffer.from(hkdfSync('sha256', secret, '', purpose, 32));
}

const signatureOf = (id) => createHmac('sha256', keyFor('klondike game name')).update(id).digest();

function numbersFrom(id) {
  const key = keyFor('klondike random deal');
  let block = Buffer.alloc(0);
  let at = 0;
  let round = 0;
  return (n) => {
    const most = RANGE - (RANGE % n);
    for (;;) {
      if (at === block.length) {
        block = createHmac('sha256', key).update(`${id}:${round}`).digest();
        round += 1;
        at = 0;
      }
      const value = block.readUInt32BE(at);
      at += 4;
      if (value < most) return value % n;
    }
  };
}

const gameOf = (id) => ({ draw: Number(id[0]), deal: shuffledDeal(numbersFrom(id)) });

export function newGame(draw) {
  const id = `${draw}${randomBytes(12).toString('base64url')}`;
  return { token: `${id}.${signatureOf(id).toString('base64url')}`, ...gameOf(id) };
}

export function readGame(token) {
  const [, id, signature] = (typeof token === 'string' && token.match(TOKEN)) || [];
  if (!id) return null;
  const given = Buffer.from(signature, 'base64url');
  const wanted = signatureOf(id);
  return given.length === wanted.length && timingSafeEqual(given, wanted) ? gameOf(id) : null;
}
