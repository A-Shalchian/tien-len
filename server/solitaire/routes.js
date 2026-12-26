import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { replay } from '../../client/src/solitaire/klondike.js';
import { SLOW_DOWN, createQuota, klondikeLimiter, solitaireLimiter } from '../security.js';
import { count } from '../stats.js';
import { randomDeal } from './daily.js';
import { nextMidnight } from './day.js';
import { cardsFor, firstCards, newGame, readGame } from './klondike.js';

const MINUTE = 60000;
const FREECELL = {
  cookie: 'solitaire_opened',
  secret: 'solitaire first opened',
  counts: 'solitaire',
  limiter: solitaireLimiter,
  show: (deal) => ({ deal }),
  random: () => ({ deal: randomDeal() }),
};
const KLONDIKE = {
  cookie: 'klondike_opened',
  secret: 'klondike first opened',
  counts: 'klondike',
  limiter: klondikeLimiter,
  show: (deal) => ({ seen: firstCards(deal) }),
  random: ({ draw } = {}) => {
    const { token, deal } = newGame(draw === 3 ? 3 : 1);
    return { token, seen: firstCards(deal) };
  },
};

function sign(text, game) {
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (!secret) return null;
  const key = Buffer.from(hkdfSync('sha256', secret, '', game.secret, 32));
  return createHmac('sha256', key).update(text).digest('base64url');
}

export function writeOpened(at, game = FREECELL) {
  const signature = sign(String(at), game);
  return signature && `${at}.${signature}`;
}

export function readOpened(header, game = FREECELL) {
  const value = (header ?? '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${game.cookie}=`))?.slice(game.cookie.length + 1);
  const [at, signature] = (value ?? '').split('.');
  const wanted = /^\d{13}$/.test(at) ? sign(at, game) : null;
  if (!wanted || signature?.length !== wanted.length) return null;
  return timingSafeEqual(Buffer.from(signature), Buffer.from(wanted)) ? Number(at) : null;
}

function createRouter(game, { daily, getUser, hasAcceptedTerms, clock = Date.now, limits = { opens: 30, wins: 20, deals: 60 } }, more = () => {}) {
  const router = express.Router();
  const mayOpen = createQuota(limits.opens, MINUTE);
  const mayWin = createQuota(limits.wins, MINUTE);
  const mayDeal = createQuota(limits.deals, MINUTE);

  const handle = (fn) => (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    return fn(req, res).catch((err) => {
      console.error(err);
      res.status(500).json({ error: 'Something went wrong on the server. Try again.' });
    });
  };

  const signedIn = (allowed, fn) => handle(async (req, res) => {
    const user = await getUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in with Google to continue.', signIn: true });
    if (!(await hasAcceptedTerms(user.id))) {
      return res.status(403).json({ error: 'Accept the terms and privacy policy to continue.', needsConsent: true });
    }
    if (!allowed(user.id)) return res.status(429).json({ error: SLOW_DOWN });
    return fn(req, res, user);
  });

  const left = () => ({ endsInMs: nextMidnight(clock()) - clock() });

  router.get('/', handle(async (req, res) => {
    const user = await getUser(req);
    res.json({ ...await daily.overview(user?.id ?? null), ...left() });
  }));

  router.use(game.limiter, express.json({ limit: '16kb' }));

  const openForUser = signedIn(mayOpen, async (req, res, user) => {
    const { first, deal, ...opened } = await daily.open(user.id, readOpened(req.headers.cookie, game));
    if (first) count(`${game.counts}:daily`);
    res.json({ ...game.show(deal), ...opened, ...left() });
  });

  router.post('/daily', handle(async (req, res) => {
    if (await getUser(req)) return openForUser(req, res);
    const day = daily.today();
    const deal = await daily.dealOf(day);
    const openedAt = readOpened(req.headers.cookie, game);
    if (!openedAt || daily.dayAt(openedAt) !== day) {
      count(`${game.counts}:daily`);
      const value = writeOpened(clock(), game);
      if (value) {
        const secure = process.env.BETTER_AUTH_URL?.trim().startsWith('https://');
        res.cookie(game.cookie, value, { httpOnly: true, sameSite: 'lax', secure, path: '/api/solitaire', maxAge: left().endsInMs, encode: String });
      }
    }
    return res.json({ day, ...game.show(deal), me: null, ...left() });
  }));

  router.post('/win', signedIn(mayWin, async (req, res, user) => {
    const { day, moves } = req.body ?? {};
    const { status, body } = await daily.win(user.id, day, moves);
    if (body.counted) count(`${game.counts}:won`);
    res.status(status).json({ ...body, ...left() });
  }));

  router.post('/deal', signedIn(mayDeal, async (req, res) => {
    const dealt = game.random(req.body);
    count(`${game.counts}:random`);
    res.json(dealt);
  }));

  more(router, handle);

  router.use((err, req, res, next) => {
    if (res.headersSent) next(err);
    else res.status(err.status || 400).json({ error: 'That request is not valid.' });
  });

  return router;
}

export const createSolitaireRouter = (options) => createRouter(FREECELL, options);

export const createKlondikeRouter = (options) => createRouter(KLONDIKE, options, (router, handle) => {
  router.post('/turn', handle(async (req, res) => {
    const { day, token, moves } = req.body ?? {};
    let game;
    if (token === undefined) {
      const deal = await options.daily.dealInPlay(day);
      if (!deal) return res.status(409).json({ error: 'This deal closed at midnight. There is a new one now.', closed: true });
      game = { deal, draw: 1 };
    } else {
      game = readGame(token);
      if (!game) return res.status(404).json({ error: 'This game is gone. Start a new one.', gone: true });
    }
    const result = replay(game.deal, game.draw, moves);
    if (!result) return res.status(400).json({ error: 'The server could not follow these moves. Start again.', lost: true });
    return res.json({ seen: cardsFor(game.deal, result.seen) });
  }));
});
