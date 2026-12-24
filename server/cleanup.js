import { pool } from './db.js';
import { eraseOldFormerAccounts } from './former-accounts.js';
import { eraseOldReplays } from './hokm/replays.js';

const SIX_HOURS = 6 * 3600000;
const TEN_MINUTES = 600000;

export function eraseUnfinishedSignIns(db = pool) {
  return db.query('delete from "verification" where "expiresAt" < now()');
}

export function createCleanup(jobs = [eraseUnfinishedSignIns, eraseOldFormerAccounts, eraseOldReplays], everyMs = TEN_MINUTES) {
  let last = -Infinity;
  const run = async () => {
    last = Date.now();
    for (const job of jobs) await job();
  };
  const runQuietly = () => run().catch((err) => console.error('Cleanup failed', err));
  return {
    run,
    start: () => setInterval(runQuietly, SIX_HOURS).unref(),
    afterRequest: (req, res, next) => {
      if (req.method === 'POST' && Date.now() - last >= everyMs) res.once('finish', runQuietly);
      next();
    },
  };
}
