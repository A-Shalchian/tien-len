import express from 'express';
import { pool, transaction } from './db.js';
import { getSession, isAdmin } from './auth.js';
import { getBalance } from './chips.js';
import { overview, listPlayers, playerDetails } from './admin-data.js';

const MAX_ADJUSTMENT = 100000;
const FRESH_SIGN_IN_MS = 24 * 60 * 60 * 1000;
const STALE_SIGN_IN = 'Sign in again to change chips. Your last sign-in was more than a day ago.';
const OVERVIEW_TTL_MS = 55000;
const FAILED = 'Something went wrong on the server. Try again.';

function logAction(db, admin, action, target, details) {
  return db.query(
    'insert into admin_log (admin_id, admin_email, action, target, details) values ($1, $2, $3, $4, $5)',
    [admin.id, admin.email, action, target, details],
  );
}

function fromOurSite(req) {
  const origin = req.get('origin');
  const base = process.env.BETTER_AUTH_URL?.trim();
  return Boolean(req.is('application/json')) && (!origin || !base || origin === new URL(base).origin);
}

const handle = (fn) => (req, res) => fn(req, res).catch((err) => {
  console.error(err);
  res.status(500).json({ error: FAILED });
});

export function createAdminRouter({ live, close, emotes, saveCounts }) {
  const router = express.Router();
  const cache = { at: 0, data: null };

  function freshOverview() {
    if (cache.data && Date.now() - cache.at < OVERVIEW_TTL_MS) return cache.data;
    cache.at = Date.now();
    cache.data = saveCounts()
      .catch((err) => console.error('Could not save the counts', err))
      .then(() => overview(pool));
    cache.data.catch(() => { cache.data = null; });
    return cache.data;
  }

  async function change(work) {
    const result = await transaction(work);
    cache.data = null;
    return result;
  }

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    getSession(req).then((found) => {
      if (!isAdmin(found?.user)) return res.status(404).json({ error: 'Not found' });
      req.admin = found.user;
      req.signedInAt = new Date(found.session.createdAt).getTime();
      next();
    }).catch((err) => {
      console.error(err);
      res.status(500).json({ error: FAILED });
    });
  });
  router.use((req, res, next) => {
    if (req.method !== 'GET' && !fromOurSite(req)) return res.status(403).json({ error: 'Not allowed' });
    next();
  });
  router.use(express.json({ limit: '10kb' }));

  router.get('/live', (req, res) => {
    res.json(live());
  });

  router.get('/overview', handle(async (req, res) => {
    res.json(await freshOverview());
  }));

  router.get('/users', handle(async (req, res) => {
    res.json(await listPlayers(pool, req.query.q, req.query.skip));
  }));

  router.get('/users/:id', handle(async (req, res) => {
    const player = await playerDetails(pool, req.params.id);
    if (!player) return res.status(404).json({ error: 'That user does not exist.' });
    res.json(player);
  }));

  router.post('/chips', handle(async (req, res) => {
    const userId = typeof req.body?.userId === 'string' ? req.body.userId : '';
    const amount = req.body?.amount;
    if (!userId || !Number.isInteger(amount) || amount === 0 || Math.abs(amount) > MAX_ADJUSTMENT) {
      return res.status(400).json({ error: `Enter a whole number of chips between -${MAX_ADJUSTMENT} and ${MAX_ADJUSTMENT}.` });
    }
    if (!(Date.now() - req.signedInAt < FRESH_SIGN_IN_MS)) {
      return res.status(403).json({ error: STALE_SIGN_IN, reauth: true });
    }
    const result = await change(async (tx) => {
      const found = await tx.query('select id from "user" where id = $1 for update', [userId]);
      if (!found.rows.length) return { status: 404, error: 'That user does not exist.' };
      const balance = await getBalance(userId, tx);
      if (balance + amount < 0) return { status: 400, error: 'That would put the balance below zero.' };
      await tx.query(`insert into chip_ledger (user_id, amount, reason) values ($1, $2, 'admin')`, [userId, amount]);
      await logAction(tx, req.admin, 'chips', userId, { amount, balance: balance + amount });
      return { balance: balance + amount };
    });
    if (result.error) return res.status(result.status).json({ error: result.error });
    res.json(result);
  }));

  const closeRoute = (game, action) => handle(async (req, res) => {
    const code = String(req.params.code).toUpperCase().slice(0, 8);
    const open = live()[game].rooms.some((room) => room.code === code);
    if (!open) return res.status(404).json({ error: 'That room is already closed.' });
    await change(async (tx) => {
      await logAction(tx, req.admin, action, code, null);
      close[game](code);
    });
    res.json({ ok: true });
  });

  router.post('/rooms/:code/close', closeRoute('tienlen', 'close-room'));
  router.post('/hokm/:code/close', closeRoute('hokm', 'close-hokm'));
  router.post('/pasur/:code/close', closeRoute('pasur', 'close-pasur'));
  router.post('/khabis/:code/close', closeRoute('khabis', 'close-khabis'));

  router.get('/emotes', (req, res) => {
    res.json(emotes.list());
  });

  router.post('/emotes/:id', handle(async (req, res) => {
    const status = req.body?.status;
    const saved = await change(async (tx) => {
      const ok = await emotes.setStatus(req.params.id, status, req.admin.id, tx);
      if (ok) await logAction(tx, req.admin, 'emote', req.params.id, { status });
      return ok;
    });
    if (!saved) return res.status(400).json({ error: 'That emote or status does not exist.' });
    res.json(emotes.list().find((e) => e.id === req.params.id));
  }));

  router.use((req, res) => res.status(404).json({ error: 'Not found' }));

  return router;
}
