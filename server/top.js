import crypto from 'crypto';
import express from 'express';
import { pool, transaction } from './db.js';
import { cleanImage, publicName } from './names.js';
import { addDays, dayOf, startOf } from './solitaire/day.js';

export const TOP_GAMES = ['hokm', 'hokm4', 'pasur', 'khabis', 'tienlen'];
export const TOP_SIZE = 50;
const PERIODS = ['week', 'all'];
const KEPT_MS = 10 * 60000;
const SAVE_AGAIN_MS = [0, 1000, 5000, 20000];

const boards = new Map();
let changes = 0;
const saving = new Set();

export function forgetTop() {
  changes += 1;
  boards.clear();
}

export function counts(seats) {
  const ids = new Set(seats.map((s) => s.userId));
  return ids.size === seats.length && new Set(seats.map((s) => s.side)).size > 1;
}

export async function saveMatch({ id, game, seats }, run = transaction) {
  const people = seats.filter((s) => s.userId);
  if (!counts(people)) return false;
  const saved = await run(async (db) => {
    const { rows } = await db.query(
      `select u.id from "user" u join profiles pr on pr.user_id = u.id
       where u.id = any($1) and pr.terms_accepted_at is not null for key share of u`,
      [people.map((s) => s.userId)],
    );
    const known = new Set(rows.map((r) => r.id));
    const players = people.filter((s) => known.has(s.userId));
    if (!counts(players)) return false;
    const { rowCount } = await db.query('insert into match_results (id, game) values ($1, $2) on conflict (id) do nothing', [id, game]);
    if (!rowCount) return false;
    await db.query(
      `insert into match_players (match_id, user_id, side, won)
       select $1, * from unnest($2::text[], $3::int[], $4::boolean[])`,
      [id, players.map((s) => s.userId), players.map((s) => s.side), players.map((s) => s.won)],
    );
    return true;
  });
  if (saved) forgetTop();
  return saved;
}

async function keepTrying(match, save, waits) {
  for (const [i, ms] of waits.entries()) {
    if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
    try {
      return await save(match);
    } catch (err) {
      if (i === waits.length - 1) throw err;
    }
  }
  return false;
}

export function recordMatch({ id = crypto.randomUUID(), game, seats }, save = saveMatch, waits = SAVE_AGAIN_MS) {
  if (!counts(seats.filter((s) => s.userId))) return;
  const job = keepTrying({ id, game, seats }, save, waits)
    .catch((err) => console.error('Could not save a match result', err))
    .finally(() => saving.delete(job));
  saving.add(job);
}

export const resultsSaved = () => Promise.allSettled([...saving]);

export function weekStart(now) {
  const day = dayOf(now);
  const sinceMonday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return startOf(addDays(day, -sinceMonday));
}

const PERSON = 'u.id, u.name as google_name, u.image, pr.display_name, pr.hide_avatar, pr.private_profile, pr.hide_from_leaderboard';

const person = (r) => ({
  id: r.private_profile ? null : r.id,
  name: publicName(r.display_name, r.google_name),
  image: r.hide_avatar ? null : cleanImage(r.image),
});

export function rank(rows) {
  let place = 0;
  return rows.map((row, i) => {
    const before = rows[i - 1];
    if (!before || before.wins !== row.wins || before.losses !== row.losses) place = i + 1;
    return { ...row, place };
  });
}

export function createTop(db = pool, { clock = Date.now } = {}) {
  const since = (period) => (period === 'week' ? weekStart(clock()) : 0);

  async function load(game, from) {
    const { rows } = await db.query(
      `select ${PERSON}, count(*) filter (where p.won)::int as wins, count(*) filter (where not p.won)::int as losses
       from match_players p join match_results m on m.id = p.match_id
       join "user" u on u.id = p.user_id join profiles pr on pr.user_id = u.id
       where m.game = $1 and m.played_at >= $2 and pr.terms_accepted_at is not null
       group by u.id, pr.user_id order by wins desc, losses, max(m.played_at), u.id`,
      [game, new Date(from)],
    );
    return {
      ranked: rank(rows.filter((r) => !r.hide_from_leaderboard)),
      hidden: new Map(rows.filter((r) => r.hide_from_leaderboard).map((r) => [r.id, r])),
    };
  }

  async function boardOf(game, period) {
    const from = since(period);
    const key = `${game}|${from}`;
    const kept = boards.get(key);
    if (kept && clock() - kept.at < KEPT_MS) return kept.board;
    const seen = changes;
    const board = await load(game, from);
    if (seen === changes) {
      for (const [old, { at }] of boards) if (clock() - at >= KEPT_MS) boards.delete(old);
      boards.set(key, { at: clock(), board });
    }
    return board;
  }

  return {
    async list(game, period, userId = null) {
      const { ranked, hidden } = await boardOf(game, period);
      const out = (r) => ({ place: r.place, ...person(r), wins: r.wins, losses: r.losses, isMe: r.id === userId });
      const mine = userId && (ranked.find((r) => r.id === userId) ?? hidden.get(userId));
      return {
        rows: ranked.slice(0, TOP_SIZE).map(out),
        me: mine ? { place: mine.place ?? null, wins: mine.wins, losses: mine.losses, hidden: Boolean(mine.hide_from_leaderboard) } : null,
      };
    },

    async friends(game, period, userId) {
      const { rows } = await db.query(
        `select ${PERSON}, count(*)::int as games,
                count(*) filter (where p.side <> me.side and me.won)::int as won,
                count(*) filter (where p.side <> me.side and p.won)::int as lost,
                count(*) filter (where p.side = me.side)::int as together,
                count(*) filter (where p.side = me.side and me.won)::int as together_won
         from match_players me join match_results m on m.id = me.match_id
         join match_players p on p.match_id = me.match_id and p.user_id <> me.user_id
         join "user" u on u.id = p.user_id join profiles pr on pr.user_id = u.id
         where me.user_id = $1 and m.game = $2 and m.played_at >= $3
           and pr.terms_accepted_at is not null and not pr.hide_from_leaderboard
         group by u.id, pr.user_id order by games desc, max(m.played_at) desc, u.id limit $4`,
        [userId, game, new Date(since(period)), TOP_SIZE],
      );
      return rows.map((r) => ({ ...person(r), games: r.games, won: r.won, lost: r.lost, together: r.together, togetherWon: r.together_won }));
    },
  };
}

export async function listMatches(userId, db = pool) {
  const { rows } = await db.query(
    `select m.game, m.played_at as at, p.won from match_players p join match_results m on m.id = p.match_id
     where p.user_id = $1 order by m.played_at`,
    [userId],
  );
  return rows;
}

export function createTopRouter({ top, getUser }) {
  const router = express.Router();

  const handle = (fn) => (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const { game, period = 'all' } = req.query;
    if (!TOP_GAMES.includes(game) || !PERIODS.includes(period)) return res.status(400).json({ error: 'That request is not valid.' });
    return fn(req, res, game, period).catch((err) => {
      console.error(err);
      res.status(500).json({ error: 'Something went wrong on the server. Try again.' });
    });
  };

  router.get('/', handle(async (req, res, game, period) => {
    const user = await getUser(req);
    res.json(await top.list(game, period, user?.id ?? null));
  }));

  router.get('/friends', handle(async (req, res, game, period) => {
    const user = await getUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in with Google to continue.', signIn: true });
    return res.json({ rows: await top.friends(game, period, user.id) });
  }));

  return router;
}
