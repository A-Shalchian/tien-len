import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { SLOW_DOWN, createQuota, solitaireLimiter } from '../security.js';
import { count } from '../stats.js';
import { randomDeal } from './daily.js';
import { nextMidnight } from './day.js';

const COOKIE = 'solitaire_opened';
const MINUTE = 60000;

function sign(text) {
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (!secret) return null;
  const key = Buffer.from(hkdfSync('sha256', secret, '', 'solitaire first opened', 32));
  return createHmac('sha256', key).update(text).digest('base64url');
}

export function writeOpened(at) {
  const signature = sign(String(at));
  return signature && `${at}.${signature}`;
}

export function readOpened(header) {
  const value = (header ?? '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const [at, signature] = (value ?? '').split('.');
  const wanted = /^\d{13}$/.test(at) ? sign(at) : null;
  if (!wanted || signature?.length !== wanted.length) return null;
  return timingSafeEqual(Buffer.from(signature), Buffer.from(wanted)) ? Number(at) : null;
}

export function createSolitaireRouter({ daily, getUser, hasAcceptedTerms, clock = Date.now, limits = { opens: 30, wins: 20, deals: 60 } }) {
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

  router.use(solitaireLimiter, express.json({ limit: '8kb' }));

  const openForUser = signedIn(mayOpen, async (req, res, user) => {
    const { first, ...opened } = await daily.open(user.id, readOpened(req.headers.cookie));
    if (first) count('solitaire:daily');
    res.json({ ...opened, ...left() });
  });

  router.post('/daily', handle(async (req, res) => {
    if (await getUser(req)) return openForUser(req, res);
    const day = daily.today();
    const deal = await daily.dealOf(day);
    const openedAt = readOpened(req.headers.cookie);
    if (!openedAt || daily.dayAt(openedAt) !== day) {
      count('solitaire:daily');
      const value = writeOpened(clock());
      if (value) {
        const secure = process.env.BETTER_AUTH_URL?.trim().startsWith('https://');
        res.cookie(COOKIE, value, { httpOnly: true, sameSite: 'lax', secure, path: '/api/solitaire', maxAge: left().endsInMs, encode: String });
      }
    }
    return res.json({ day, deal, me: null, ...left() });
  }));

  router.post('/win', signedIn(mayWin, async (req, res, user) => {
    const { day, moves } = req.body ?? {};
    const { status, body } = await daily.win(user.id, day, moves);
    if (body.counted) count('solitaire:won');
    res.status(status).json({ ...body, ...left() });
  }));

  router.post('/deal', signedIn(mayDeal, async (req, res) => {
    count('solitaire:random');
    res.json({ deal: randomDeal() });
  }));

  router.use((err, req, res, next) => {
    if (res.headersSent) next(err);
    else res.status(err.status || 400).json({ error: 'That request is not valid.' });
  });

  return router;
}
