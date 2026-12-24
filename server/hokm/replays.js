import { promisify } from 'util';
import { gzip, gunzip } from 'zlib';
import { pool, transaction } from '../db.js';

const squeeze = promisify(gzip);
const expand = promisify(gunzip);

export const REPLAY_VERSION = 1;
const KEPT_FOR = '90 days';
const A_DAY = 50;
const LISTED = 200;

const fresh = `played_at > now() - interval '${KEPT_FOR}'`;

export function eraseOldReplays(db = pool) {
  return db.query(`delete from hokm_replays where not (${fresh})`);
}

async function withRoom(db, userIds) {
  const { rows } = await db.query(
    `select u.id, (select count(*) from hokm_replay_players p join hokm_replays r on r.id = p.replay_id
                   where p.user_id = u.id and r.played_at > now() - interval '1 day')::int as today
     from "user" u where u.id = any($1) for key share of u`,
    [userIds],
  );
  return { open: rows.some((r) => r.today < A_DAY), known: new Set(rows.map((r) => r.id)) };
}

export async function saveReplay({ id, seats, target, chaos, scores, text }, run = transaction) {
  const data = await squeeze(text);
  return run(async (db) => {
    const owners = seats.map((seat, p) => ({ p, userId: seat.userId })).filter((o) => o.userId);
    const { open, known } = await withRoom(db, owners.map((o) => o.userId));
    if (!open) return false;
    const shown = seats.map(({ name, isBot, userId }) => ({ name: userId && !known.has(userId) ? null : name, isBot }));
    await db.query(
      `insert into hokm_replays (id, version, target, chaos, scores, seats, data) values ($1, $2, $3, $4, $5, $6, $7) on conflict (id) do nothing`,
      [id, REPLAY_VERSION, target, chaos, JSON.stringify(scores), JSON.stringify(shown), data],
    );
    for (const { p, userId } of owners) {
      if (known.has(userId)) await db.query('insert into hokm_replay_players (replay_id, seat, user_id) values ($1, $2, $3) on conflict do nothing', [id, p, userId]);
    }
    return true;
  });
}

export async function loadReplay(id, userId, db = pool) {
  const { rows } = await db.query(
    `select version, target, chaos, seats, data, played_at,
            (select min(seat) from hokm_replay_players p where p.replay_id = r.id and p.user_id = $2) as you
     from hokm_replays r where id = $1 and ${fresh}`,
    [id, userId],
  );
  if (!rows[0]) return null;
  const { data, played_at: at, seats, ...rest } = rows[0];
  return { ...rest, at, seats, players: seats.length, match: JSON.parse(await expand(data)) };
}

export async function listReplays(userId, db = pool, limit = LISTED) {
  const { rows } = await db.query(
    `select r.id, r.played_at as at, r.target, r.chaos, r.scores, r.seats, mine.seat as you
     from (select replay_id, min(seat) as seat from hokm_replay_players where user_id = $1 group by replay_id) mine
     join hokm_replays r on r.id = mine.replay_id
     where ${fresh} order by r.played_at desc limit $2`,
    [userId, limit],
  );
  return rows;
}

export async function leaveReplays(db, userId) {
  await db.query(
    `update hokm_replays r
     set seats = (select jsonb_agg(case when mine.seat is null then s.seat else s.seat || '{"name": null}' end order by s.n)
                  from jsonb_array_elements(r.seats) with ordinality s(seat, n)
                  left join hokm_replay_players mine on mine.replay_id = r.id and mine.user_id = $1 and mine.seat = s.n - 1)
     where r.id in (select replay_id from hokm_replay_players where user_id = $1)`,
    [userId],
  );
  await db.query(
    `delete from hokm_replays r
     where exists (select 1 from hokm_replay_players p where p.replay_id = r.id and p.user_id = $1)
       and not exists (select 1 from hokm_replay_players p where p.replay_id = r.id and p.user_id <> $1)`,
    [userId],
  );
  await db.query('delete from hokm_replay_players where user_id = $1', [userId]);
}
