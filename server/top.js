import crypto from 'crypto';
import express from 'express';
import { pool, transaction } from './db.js';
import { cleanImage, publicName } from './names.js';
import { addDays, dayOf, startOf } from './solitaire/day.js';

export const TOP_GAMES = ['hokm', 'hokm4', 'pasur', 'khabis', 'tienlen'];
export const TOP_SIZE = 50;
export const RECENT_SIZE = 20;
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

export async function saveMatch({ id, game, seats, scores = null }, run = transaction) {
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
    const shown = seats.map(({ userId, isBot, side, won }) => ({ kind: isBot ? 'bot' : known.has(userId) ? 'user' : 'guest', side, won }));
    const { rowCount } = await db.query(
      'insert into match_results (id, game, seats, scores) values ($1, $2, $3, $4) on conflict (id) do nothing',
      [id, game, JSON.stringify(shown), scores && JSON.stringify(scores)],
    );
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

export function recordMatch({ id = crypto.randomUUID(), game, seats, scores }, save = saveMatch, waits = SAVE_AGAIN_MS) {
  if (!counts(seats.filter((s) => s.userId))) return;
  const job = keepTrying({ id, game, seats, scores }, save, waits)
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

export function sidesOf({ seats, scores, players }) {
  const sides = new Map();
  const waiting = [...players];
  for (const { kind = 'user', side, won } of seats ?? players) {
    if (!sides.has(side)) sides.set(side, { won, score: scores?.[side] ?? null, players: [] });
    const at = kind === 'user' ? waiting.findIndex((p) => p.side === side) : -1;
    sides.get(side).players.push(at >= 0 ? { ...waiting.splice(at, 1)[0], kind } : { kind: kind === 'user' ? 'deleted' : kind });
  }
  return [...sides.values()].sort((a, b) => b.won - a.won);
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

  async function loadRecent(game) {
    const { rows } = await db.query(
      `select m.played_at as at, m.seats, m.scores,
              json_agg(json_build_object('side', p.side, 'won', p.won, 'id', u.id, 'google_name', u.name, 'image', u.image, 'display_name', pr.display_name,
                'hide_avatar', pr.hide_avatar, 'private_profile', pr.private_profile, 'hide_from_leaderboard', pr.hide_from_leaderboard) order by p.side, u.id) as players
       from (select * from match_results where game = $1 order by played_at desc, id limit $2) m
       join match_players p on p.match_id = m.id
       join "user" u on u.id = p.user_id join profiles pr on pr.user_id = u.id
       group by m.id, m.played_at, m.seats, m.scores order by m.played_at desc, m.id`,
      [game, RECENT_SIZE],
    );
    return rows;
  }

  async function boardOf(game, period) {
    const from = since(period);
    return keep(`${game}|${from}`, () => load(game, from));
  }

  async function keep(key, read) {
    const kept = boards.get(key);
    if (kept && clock() - kept.at < KEPT_MS) return kept.board;
    const seen = changes;
    const board = await read();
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

    async recent(game, userId = null) {
      const rows = await keep(`recent|${game}`, () => loadRecent(game));
      return rows.map(({ at, seats, scores, players }) => ({
        at,
        sides: sidesOf({ seats, scores, players }).map((side) => ({
          ...side,
          players: side.players.map((p) => {
            if (p.kind !== 'user') return { kind: p.kind };
            const isMe = p.id === userId;
            return p.hide_from_leaderboard && !isMe ? { kind: 'hidden' } : { kind: 'user', id: person(p).id, name: person(p).name, isMe };
          }),
        })),
      }));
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

  router.get('/recent', handle(async (req, res, game) => {
    const user = await getUser(req);
    res.json({ rows: await top.recent(game, user?.id ?? null) });
  }));

  router.get('/friends', handle(async (req, res, game, period) => {
    const user = await getUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in with Google to continue.', signIn: true });
    return res.json({ rows: await top.friends(game, period, user.id) });
  }));

  return router;
}
