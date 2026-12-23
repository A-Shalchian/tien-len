import { createHmac, hkdfSync } from 'crypto';
import { pool, transaction } from './db.js';

export const STARTING_CHIPS = 1000;
const KEPT_FOR = '30 days';

function scrambledId(accountId) {
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (!secret) return null;
  const key = Buffer.from(hkdfSync('sha256', secret, '', 'tien-len former accounts', 32));
  return createHmac('sha256', key).update(`google:${accountId}`).digest('hex');
}

export async function rememberFormerAccount(db, userId, maxChips = STARTING_CHIPS) {
  const { rows } = await db.query(`select "accountId" as id from "account" where "userId" = $1 and "providerId" = 'google'`, [userId]);
  for (const { id } of rows) {
    const scrambled = scrambledId(id);
    if (!scrambled) continue;
    await db.query(
      `insert into former_accounts (scrambled_id, chips, daily_at, refill_at)
       select $2,
              least($3::int, greatest(0, coalesce((select balance from user_balances where user_id = $1), 0))),
              max(created_at) filter (where reason = 'daily' and created_at > now() - interval '24 hours'),
              max(created_at) filter (where reason = 'refill' and created_at > now() - interval '7 days')
       from chip_ledger where user_id = $1
       on conflict (scrambled_id) do update
         set chips = excluded.chips, daily_at = excluded.daily_at, refill_at = excluded.refill_at, deleted_at = now()`,
      [userId, scrambled, maxChips],
    );
  }
}

async function takeFormerAccount(db, accountId) {
  const scrambled = scrambledId(accountId);
  if (!scrambled) return null;
  const { rows } = await db.query(
    `delete from former_accounts where scrambled_id = $1
     returning chips, daily_at, refill_at, deleted_at > now() - $2::interval as fresh`,
    [scrambled, KEPT_FOR],
  );
  return rows[0]?.fresh ? rows[0] : null;
}

export async function giveStartingChips({ userId, providerId, accountId }, run = transaction) {
  await run(async (db) => {
    await db.query('select id from "user" where id = $1 for update', [userId]);
    const { rows } = await db.query('select 1 from chip_ledger where user_id = $1 limit 1', [userId]);
    if (rows.length > 0) return;
    const former = providerId === 'google' ? await takeFormerAccount(db, accountId) : null;
    await db.query(
      `insert into chip_ledger (user_id, amount, reason) values ($1, $2, 'signup')`,
      [userId, former ? former.chips : STARTING_CHIPS],
    );
    for (const [reason, at] of [['daily', former?.daily_at], ['refill', former?.refill_at]]) {
      if (at) await db.query('insert into chip_ledger (user_id, amount, reason, created_at) values ($1, 0, $2, $3)', [userId, reason, at]);
    }
  });
}

export function eraseOldFormerAccounts(db = pool) {
  return db.query('delete from former_accounts where deleted_at <= now() - $1::interval', [KEPT_FOR]);
}
