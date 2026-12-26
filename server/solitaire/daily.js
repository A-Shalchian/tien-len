import { randomInt } from 'node:crypto';
import { cleanImage, publicName } from '../names.js';
import { replay, shuffledDeal, start } from '../../client/src/solitaire/rules.js';
import { createSearch } from '../../client/src/solitaire/solver.js';
import { addDays, dayOf, startOf } from './day.js';

export const FASTEST_WIN = 15;
export const BOARD_SIZE = 20;
const SEARCH_LIMIT = 6000;
const STEPS_AT_ONCE = 40;

const breathe = () => new Promise((done) => setImmediate(done));

export const randomDeal = () => shuffledDeal(randomInt);

export async function winnableDeal(next = randomDeal) {
  for (;;) {
    const cards = next();
    const search = createSearch(start(cards).state, { limit: SEARCH_LIMIT });
    let result = search.run(STEPS_AT_ONCE);
    while (!result) {
      await breathe();
      result = search.run(STEPS_AT_ONCE);
    }
    if (result.status === 'won') return cards;
  }
}

export const FREECELL = { days: 'solitaire_days', plays: 'solitaire_plays', makeDeal: winnableDeal, replay };

const peopleIn = (plays) => `${plays} s join "user" u on u.id = s.user_id join profiles pr on pr.user_id = u.id
  where s.day = $1::date and s.seconds is not null and pr.terms_accepted_at is not null and not pr.hide_from_leaderboard`;

export function createDaily(db, { clock = Date.now, game = FREECELL, makeDeal = game.makeDeal } = {}) {
  const { days, plays } = game;
  const PEOPLE = peopleIn(plays);
  const known = new Map();
  const today = () => dayOf(clock());

  const find = async (day) => (await db.query(`select deal from ${days} where day = $1::date`, [day])).rows[0]?.deal;

  async function load(day) {
    const found = await find(day);
    if (found) return found;
    await db.query(`insert into ${days} (day, deal) values ($1::date, $2) on conflict (day) do nothing`, [day, await makeDeal()]);
    return find(day);
  }

  function dealOf(day) {
    if (!known.has(day)) {
      const deal = load(day);
      known.set(day, deal);
      for (const old of known.keys()) if (old < addDays(day, -2)) known.delete(old);
      deal.catch(() => {
        if (known.get(day) === deal) known.delete(day);
      });
    }
    return known.get(day);
  }

  async function playOf(userId, day) {
    const { rows } = await db.query(
      `select started_at, won_at, seconds, moves from ${plays} where day = $1::date and user_id = $2`,
      [day, userId],
    );
    return rows[0] ?? null;
  }

  async function streakOf(userId, day) {
    const { rows } = await db.query(
      `select max(day)::text as last, count(*)::int as days from (
         select day, day - (row_number() over (order by day))::int as run
         from ${plays} where user_id = $1 and seconds is not null
       ) wins group by run order by last desc limit 1`,
      [userId],
    );
    return rows[0] && rows[0].last >= addDays(day, -1) ? rows[0].days : 0;
  }

  async function board(day, size = BOARD_SIZE) {
    const { rows } = await db.query(
      `select u.id, u.name as google_name, u.image, pr.display_name, pr.hide_avatar, pr.private_profile, s.seconds, s.moves
       from ${PEOPLE} order by s.seconds, s.moves, s.won_at, u.id limit $2`,
      [day, size],
    );
    return rows.map((r) => ({
      userId: r.id,
      row: {
        id: r.private_profile ? null : r.id,
        name: publicName(r.display_name, r.google_name),
        image: r.hide_avatar ? null : cleanImage(r.image),
        seconds: r.seconds,
        moves: r.moves,
      },
    }));
  }

  async function standing(userId, day) {
    const [play, streak, settings] = await Promise.all([
      playOf(userId, day),
      streakOf(userId, day),
      db.query('select hide_from_leaderboard as hidden from profiles where user_id = $1', [userId]),
    ]);
    const hidden = Boolean(settings.rows[0]?.hidden);
    const result = { streak, hidden, opened: Boolean(play), win: null };
    if (!play) return result;
    if (play.seconds === null) return { ...result, elapsedMs: Math.max(0, clock() - play.started_at) };
    let place = null;
    if (!hidden) {
      const { rows } = await db.query(
        `select count(*)::int as ahead from ${PEOPLE} and (s.seconds, s.moves, s.won_at, u.id) < ($2::int, $3::int, $4::timestamptz, $5::text)`,
        [day, play.seconds, play.moves, play.won_at, userId],
      );
      place = rows[0].ahead + 1;
    }
    return { ...result, win: { seconds: play.seconds, moves: play.moves, place } };
  }

  return {
    today,
    dayAt: dayOf,
    dealOf,

    async dealInPlay(day) {
      const now = today();
      if (day === now) return dealOf(now);
      return day === addDays(now, -1) ? await (known.get(day) ?? find(day)) ?? null : null;
    },

    async prepare() {
      const day = today();
      await dealOf(day);
      await dealOf(addDays(day, 1));
    },

    async overview(userId) {
      const day = today();
      const [wins, before, me] = await Promise.all([board(day), board(addDays(day, -1), 1), userId ? standing(userId, day) : null]);
      return {
        day,
        board: wins.map(({ row, userId: winner }) => ({ ...row, isMe: winner === userId })),
        yesterday: before[0]?.row ?? null,
        me,
      };
    },

    async open(userId, openedAt) {
      const day = today();
      const deal = await dealOf(day);
      const now = clock();
      const from = openedAt >= startOf(day) && openedAt < now ? openedAt : now;
      const { rowCount } = await db.query(
        `insert into ${plays} (day, user_id, started_at) values ($1::date, $2, $3::timestamptz)
         on conflict (day, user_id) do nothing`,
        [day, userId, new Date(from)],
      );
      return { day, deal, first: rowCount > 0, me: await standing(userId, day) };
    },

    async win(userId, day, text) {
      if (day !== today()) return { status: 409, body: { error: 'This deal closed at midnight, so this win does not count.', closed: true } };
      const play = await playOf(userId, day);
      if (!play) return { status: 409, body: { error: "Open today's deal first." } };
      if (play.seconds !== null) return { status: 200, body: { counted: false, me: await standing(userId, day) } };
      const now = clock();
      const seconds = Math.floor((now - play.started_at) / 1000);
      const result = game.replay(await dealOf(day), text);
      if (!result?.won) return { status: 400, body: { error: 'The server could not follow these moves, so this win does not count.' } };
      if (seconds < FASTEST_WIN) return { status: 400, body: { error: 'That was too fast to count.' } };
      const { rowCount } = await db.query(
        `update ${plays} set won_at = $3::timestamptz, seconds = $4, moves = $5
         where day = $1::date and user_id = $2 and seconds is null`,
        [day, userId, new Date(now), seconds, result.moves],
      );
      return { status: 200, body: { counted: rowCount > 0, me: await standing(userId, day) } };
    },
  };
}

export async function listSolitaire(userId, db, { plays } = FREECELL) {
  const { rows } = await db.query(
    `select day::text as day, started_at as "startedAt", won_at as "wonAt", seconds, moves
     from ${plays} where user_id = $1 order by day`,
    [userId],
  );
  return rows;
}
