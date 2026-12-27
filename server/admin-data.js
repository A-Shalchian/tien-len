import { ERROR_DAYS } from './stats.js';
import { PAGES } from '../client/src/utils/pages.js';

const GB = 1e9;
const HOUR = 3600;
export const LIMITS = { data: 5 * GB, database: 1 * GB, awake: 750 };
const CHART_DAYS = 30;
const FARM = { days: 30, hands: 5, share: 0.8, chips: 500 };

const iso = (date) => date.toISOString().slice(0, 10);

function lastDays(n, now = new Date()) {
  return Array.from({ length: n }, (_, i) => iso(new Date(now.getTime() - (n - 1 - i) * 86400000)));
}

function series(days, rows, kinds) {
  const found = new Map(rows.map((r) => [`${r.day}|${r.kind}`, Number(r.count)]));
  return days.map((day) => ({ day, counts: kinds.map((kind) => found.get(`${day}|${kind}`) || 0) }));
}

function periods(counted, days, prefix) {
  const found = {};
  for (const { day, name, count } of counted) {
    if (!name.startsWith(prefix) || day < days[0]) continue;
    const entry = (found[name.slice(prefix.length)] ||= { today: 0, week: 0, month: 0 });
    if (day === days.at(-1)) entry.today += Number(count);
    if (day >= days.at(-7)) entry.week += Number(count);
    entry.month += Number(count);
  }
  return found;
}

export function levelOf(used, limit) {
  const share = used / limit;
  return share >= 0.9 ? 'high' : share >= 0.7 ? 'warn' : 'ok';
}

const meter = (used, limit, estimate) => ({ used, limit, estimate, level: levelOf(used, limit) });

const one = async (db, sql, params) => (await db.query(sql, params)).rows[0];
const all = async (db, sql, params) => (await db.query(sql, params)).rows;

async function players(db, days) {
  const [users, active, signups] = await Promise.all([
    one(db, `select count(*)::int as total,
                    count(*) filter (where "createdAt" > now() - interval '1 day')::int as today,
                    count(*) filter (where "createdAt" > now() - interval '7 days')::int as week
             from "user"`),
    one(db, `select count(distinct "userId") filter (where "updatedAt" > now() - interval '1 day')::int as today,
                    count(distinct "userId") filter (where "updatedAt" > now() - interval '7 days')::int as week
             from "session"`),
    all(db, `select ("createdAt" at time zone 'utc')::date::text as day, 'new' as kind, count(*) as count
             from "user" where "createdAt" > now() - interval '31 days' group by 1`),
  ]);
  return { ...users, activeToday: active.today, activeWeek: active.week, signups: series(days, signups, ['new']) };
}

async function games(db, days, counted) {
  const [quick, quickDays, totals, tracker, trackerDays] = await Promise.all([
    one(db, 'select count(*)::int as total from online_hands'),
    all(db, `select (created_at at time zone 'utc')::date::text as day, 'quick' as kind, count(*) as count
             from online_hands where created_at > now() - interval '31 days' group by 1`),
    all(db, `select name, sum(count)::bigint as total from site_counts
             where name in ('tienlen:room', 'hokm:duel', 'hokm:teams', 'hokm:chaos', 'pasur:2', 'pasur:3', 'pasur:4',
               'khabis:2', 'khabis:3', 'khabis:4', 'khabis:5', 'khabis:6', 'khabis:7', 'khabis:8',
               'solitaire:daily', 'solitaire:random', 'solitaire:won',
               'klondike:daily', 'klondike:random', 'klondike:won') group by name`),
    all(db, `select case when s.rules ->> 'game' = 'hokm' then 'hokm' else 'tienlen' end as game, count(*)::int as sessions,
                    coalesce(sum(g.games), 0)::int as games, coalesce(sum(g.week), 0)::int as games_week
             from tracker_sessions s
             left join (
               select session_id, count(*) as games, count(*) filter (where created_at > now() - interval '7 days') as week
               from games where undone_by is null group by session_id
             ) g on g.session_id = s.id
             group by 1`),
    all(db, `select (g.created_at at time zone 'utc')::date::text as day,
                    case when s.rules ->> 'game' = 'hokm' then 'hokm' else 'tienlen' end as kind,
                    count(distinct g.session_id) as count
             from games g join tracker_sessions s on s.id = g.session_id
             where g.undone_by is null and g.created_at > now() - interval '31 days' group by 1, 2`),
  ]);
  const total = Object.fromEntries(totals.map((r) => [r.name, Number(r.total)]));
  const none = { sessions: 0, games: 0, gamesWeek: 0 };
  const sessions = (game) => {
    const row = tracker.find((r) => r.game === game);
    return row ? { sessions: row.sessions, games: row.games, gamesWeek: row.games_week } : none;
  };
  const kinds = counted.map((r) => ({ day: r.day, kind: r.name, count: r.count }));
  const dealt = (game) => ({
    days: series(days, kinds, [`${game}:daily`, `${game}:random`]),
    totals: ['daily', 'random'].map((kind) => total[`${game}:${kind}`] || 0),
    won: total[`${game}:won`] || 0,
  });
  return {
    tienlen: {
      days: series(days, [...quickDays, ...kinds], ['quick', 'tienlen:room']),
      totals: [quick.total, total['tienlen:room'] || 0],
    },
    hokm: {
      days: series(days, kinds, ['hokm:duel', 'hokm:teams', 'hokm:chaos']),
      totals: ['duel', 'teams', 'chaos'].map((kind) => total[`hokm:${kind}`] || 0),
    },
    pasur: {
      days: series(days, kinds, ['pasur:2', 'pasur:3', 'pasur:4']),
      totals: [2, 3, 4].map((players) => total[`pasur:${players}`] || 0),
    },
    khabis: {
      days: series(days, kinds, ['khabis:2', 'khabis:3', 'khabis:4', 'khabis:5', 'khabis:6', 'khabis:7', 'khabis:8']),
      totals: [2, 3, 4, 5, 6, 7, 8].map((players) => total[`khabis:${players}`] || 0),
    },
    solitaire: dealt('solitaire'),
    klondike: dealt('klondike'),
    tracker: {
      days: series(days, trackerDays, ['tienlen', 'hokm']),
      tienlen: sessions('tienlen'),
      hokm: sessions('hokm'),
    },
  };
}

async function plan(db, counted) {
  const month = iso(new Date()).slice(0, 7);
  const sum = (name) => counted.filter((r) => r.name === name && r.day.startsWith(month)).reduce((n, r) => n + Number(r.count), 0);
  const [size, first] = await Promise.all([
    one(db, 'select pg_database_size(current_database())::bigint as bytes'),
    one(db, `select min(day)::text as day from site_counts where name = 'awake'`),
  ]);
  return {
    data: meter(sum('bytes'), LIMITS.data, true),
    database: meter(Number(size.bytes), LIMITS.database, false),
    awake: meter(sum('awake') / HOUR, LIMITS.awake, true),
    since: first.day && first.day > `${month}-01` ? first.day : null,
  };
}

async function health(db, counted, days) {
  const errors = await all(db, `
    select message, place, version, count, first_at, last_at from site_errors
    where last_at > now() - make_interval(days => $1) order by last_at desc limit 30`, [ERROR_DAYS]);
  const recent = await one(db, `select count(*)::int as kinds from site_errors where last_at > now() - interval '1 day'`);
  return {
    errorsToday: recent.kinds,
    errors: errors.map((e) => ({ message: e.message, place: e.place, version: e.version, count: e.count, firstAt: e.first_at, lastAt: e.last_at })),
    blocked: periods(counted, days, 'limit:'),
  };
}

async function visits(db, counted, days) {
  const first = await one(db, `select min(day)::text as day from site_counts where name = 'visitors:all'`);
  const none = { today: 0, week: 0, month: 0 };
  const views = periods(counted, days, 'views:');
  const visitors = periods(counted, days, 'visitors:');
  const chart = (rows) => {
    const byDay = new Map();
    for (const { day, count } of rows) byDay.set(day, (byDay.get(day) || 0) + Number(count));
    return days.map((day) => ({ day, counts: [byDay.get(day) || 0] }));
  };
  const total = (key) => Object.values(views).reduce((sum, v) => sum + v[key], 0);
  return {
    since: first.day,
    views: { today: total('today'), week: total('week'), month: total('month') },
    visitors: visitors.all || none,
    pages: Object.keys(PAGES).map((page) => ({ page, views: views[page] || none, visitors: visitors[page] || none })),
    sources: Object.entries(periods(counted, days, 'from:'))
      .map(([site, seen]) => ({ site, ...seen }))
      .sort((a, b) => b.month - a.month)
      .slice(0, 30),
    viewDays: chart(counted.filter((r) => r.name.startsWith('views:'))),
    visitorDays: chart(counted.filter((r) => r.name === 'visitors:all')),
  };
}

const NAME = 'coalesce(pr.display_name, u.name) as name';

async function chips(db) {
  const [total, reasons, top, movers, farms] = await Promise.all([
    one(db, 'select coalesce(sum(balance), 0)::bigint as circulation from user_balances'),
    all(db, `select reason, coalesce(sum(amount), 0)::bigint as total,
                    coalesce(sum(amount) filter (where created_at > now() - interval '7 days'), 0)::bigint as week
             from chip_ledger group by reason order by total desc`),
    all(db, `select u.id, ${NAME}, b.balance from user_balances b
             join "user" u on u.id = b.user_id left join profiles pr on pr.user_id = u.id
             order by b.balance desc limit 10`),
    all(db, `with moved as (
               select user_id, sum(amount)::int as change, count(*)::int as hands from chip_ledger
               where reason = 'online' and created_at > now() - interval '7 days' group by user_id
             ), ranked as (
               select *, row_number() over (order by change desc) as up, row_number() over (order by change) as down from moved
             )
             select u.id, ${NAME}, r.change, r.hands from ranked r
             join "user" u on u.id = r.user_id left join profiles pr on pr.user_id = u.id
             where (r.up <= 5 and r.change > 0) or (r.down <= 5 and r.change < 0)
             order by r.change desc`),
    all(db, `with seats as (
               select p.hand_id, p.user_id, p.chips, sum(greatest(p.chips, 0)) over (partition by p.hand_id) as won
               from online_hand_players p join online_hands h on h.id = p.hand_id
               where h.created_at > now() - make_interval(days => $1)
             ), pairs as (
               select a.user_id as winner, b.user_id as loser, count(*)::int as hands,
                      count(*) filter (where a.chips > 0 and b.chips < 0)::int as lost,
                      sum(case when a.chips > 0 and b.chips < 0 then -b.chips * a.chips / a.won
                               when a.chips < 0 and b.chips > 0 then a.chips * b.chips / a.won
                               else 0 end)::int as chips
               from seats a join seats b on b.hand_id = a.hand_id and b.user_id <> a.user_id
               group by 1, 2
             )
             select w.id as winner_id, coalesce(wp.display_name, w.name) as winner, l.id as loser_id,
                    coalesce(lp.display_name, l.name) as loser, l."createdAt" as loser_joined, x.hands, x.lost, x.chips
             from pairs x
             join "user" w on w.id = x.winner left join profiles wp on wp.user_id = w.id
             join "user" l on l.id = x.loser left join profiles lp on lp.user_id = l.id
             where x.hands >= $2 and x.lost >= x.hands * $3::numeric and x.chips >= $4
             order by x.chips desc limit 10`, [FARM.days, FARM.hands, FARM.share, FARM.chips]),
  ]);
  return {
    circulation: Number(total.circulation),
    reasons: reasons.map((r) => ({ reason: r.reason, total: Number(r.total), week: Number(r.week) })),
    top,
    movers,
    farms: farms.map((f) => ({
      winner: { id: f.winner_id, name: f.winner },
      loser: { id: f.loser_id, name: f.loser, joinedAt: f.loser_joined },
      hands: f.hands,
      lost: f.lost,
      chips: f.chips,
    })),
    rule: FARM,
  };
}

async function history(db) {
  const rows = await all(db, `
    select a.id, a.action, a.target, a.details, a.created_at, a.admin_email, ${NAME}
    from admin_log a
    left join "user" u on a.action = 'chips' and u.id = a.target
    left join profiles pr on pr.user_id = u.id
    order by a.created_at desc limit 100`);
  return rows.map((r) => ({
    id: String(r.id), action: r.action, target: r.target, targetName: r.name, details: r.details, at: r.created_at, by: r.admin_email,
  }));
}

export async function overview(db) {
  const days = lastDays(CHART_DAYS);
  const from = [days[0], `${iso(new Date()).slice(0, 7)}-01`].sort()[0];
  const counted = await all(db, 'select day::text as day, name, count from site_counts where day >= $1::date', [from]);
  const [people, played, limits, state, money, actions, seen] = await Promise.all([
    players(db, days), games(db, days, counted), plan(db, counted), health(db, counted, days), chips(db), history(db), visits(db, counted, days),
  ]);
  return { players: people, games: played, plan: limits, health: state, chips: money, actions, visits: seen, at: new Date().toISOString() };
}

export const PLAYERS_PER_PAGE = 50;

const LAST_SEEN = `greatest(u."createdAt", (select max(s."updatedAt") from "session" s where s."userId" = u.id),
  (select max(l.created_at) from chip_ledger l where l.user_id = u.id and l.reason <> 'admin')) as last_seen`;

export async function listPlayers(db, query, skip) {
  const q = String(query || '').trim().slice(0, 60);
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const from = Math.min(Math.max(0, Number.parseInt(skip, 10) || 0), 1000000);
  const rows = await all(db, `
    with found as (
      select u.id, count(*) over ()::int as total from "user" u left join profiles pr on pr.user_id = u.id
      where $1::text = '' or u.name ilike $2 or u.email ilike $2 or pr.display_name ilike $2
      order by u."createdAt" desc, u.id limit ${PLAYERS_PER_PAGE} offset $3
    )
    select u.id, ${NAME}, u.email, u."createdAt" as joined_at, f.total, ${LAST_SEEN},
           coalesce((select b.balance from user_balances b where b.user_id = u.id), 0)::int as balance,
           (select count(*) from online_hand_players p where p.user_id = u.id)::int as hands,
           coalesce((select m.matches from hokm_player_matches m where m.user_id = u.id), 0)::int as matches
    from found f join "user" u on u.id = f.id left join profiles pr on pr.user_id = u.id
    order by u."createdAt" desc, u.id`, [q, like, from]);
  return {
    total: rows[0]?.total ?? from,
    players: rows.map((r) => ({
      id: r.id, name: r.name, email: r.email, joinedAt: r.joined_at, lastSeen: r.last_seen, balance: r.balance, hands: r.hands, hokmMatches: r.matches,
    })),
  };
}

const SYSTEMS = [[/iphone|ipad/i, 'iOS'], [/android/i, 'Android'], [/windows/i, 'Windows'], [/mac os/i, 'macOS'], [/cros/i, 'ChromeOS'], [/linux/i, 'Linux']];
const BROWSERS = [[/edg/i, 'Edge'], [/opr|opera/i, 'Opera'], [/samsungbrowser/i, 'Samsung Internet'], [/firefox|fxios/i, 'Firefox'], [/chrome|crios/i, 'Chrome'], [/safari/i, 'Safari']];

export function deviceOf(userAgent) {
  const named = (list) => list.find(([pattern]) => pattern.test(userAgent || ''))?.[1];
  return { browser: named(BROWSERS) || null, system: named(SYSTEMS) || null };
}

export async function playerDetails(db, id) {
  const user = await one(db, `
    select u.id, ${NAME}, u.email, u."createdAt" as joined_at, pr.terms_accepted_at, ${LAST_SEEN},
           coalesce((select b.balance from user_balances b where b.user_id = u.id), 0)::int as balance,
           coalesce((select m.matches from hokm_player_matches m where m.user_id = u.id), 0)::int as hokm_matches,
           (select count(*) from tracker_sessions s where s.leader_id = u.id
              or exists (select 1 from session_members m where m.session_id = s.id and m.user_id = u.id)
              or exists (select 1 from session_players p where p.session_id = s.id and p.user_id = u.id))::int as tracker_sessions
    from "user" u left join profiles pr on pr.user_id = u.id where u.id = $1`, [id]);
  if (!user) return null;
  const [signIns, ledger, sources, hands] = await Promise.all([
    all(db, `select "createdAt" as at, "updatedAt" as last_at, "userAgent" as agent from "session"
             where "userId" = $1 order by "updatedAt" desc limit 10`, [id]),
    all(db, `select amount, reason, created_at as at from chip_ledger
             where user_id = $1 and amount <> 0 order by created_at desc, id desc limit 100`, [id]),
    all(db, `select reason, sum(amount)::int as total from chip_ledger
             where user_id = $1 and amount <> 0 group by reason order by reason`, [id]),
    one(db, `select count(*)::int as total, count(*) filter (where p.place = 1)::int as wins,
                    count(*) filter (where h.created_at > now() - interval '7 days')::int as week
             from online_hand_players p join online_hands h on h.id = p.hand_id where p.user_id = $1`, [id]),
  ]);
  let balance = user.balance;
  const chipHistory = ledger.map((entry) => {
    const after = balance;
    balance -= entry.amount;
    return { ...entry, balance: after };
  });
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    joinedAt: user.joined_at,
    acceptedTerms: Boolean(user.terms_accepted_at),
    lastSeen: user.last_seen,
    balance: user.balance,
    hands,
    hokmMatches: user.hokm_matches,
    trackerSessions: user.tracker_sessions,
    signIns: signIns.map((s) => ({ at: s.at, lastAt: s.last_at, ...deviceOf(s.agent) })),
    chipHistory,
    sources,
  };
}

const MEMORY_LIMIT = 512 * 1024 * 1024;

export function liveView({ game, hokm, pasur, khabis, version }) {
  const { rooms, queues, connections } = game.live();
  const seated = (list) => list.flatMap((room) => room.players).filter((p) => !p.isBot && !p.away).length;
  const listed = (tables) => ({ rooms: tables, people: seated(tables) });
  const { rss } = process.memoryUsage();
  return {
    at: new Date().toISOString(),
    connections,
    tienlen: { rooms, queues, people: seated(rooms) },
    hokm: listed(hokm.live()),
    pasur: listed(pasur.live()),
    khabis: listed(khabis.live()),
    server: {
      version,
      startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
      memory: meter(rss, MEMORY_LIMIT, false),
    },
  };
}
