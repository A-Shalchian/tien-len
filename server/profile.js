import express from 'express';
import { pool, transaction } from './db.js';
import { getUser, isAdmin, cleanImage, cleanName, publicName } from './auth.js';
import { stripControls } from './names.js';
import { createQuota, SLOW_DOWN } from './security.js';
import { rememberFormerAccount } from './former-accounts.js';
import { getBalance, chipClaims, claimDaily, claimRefill } from './chips.js';
import { gameChips } from './game/payout.js';
import { listSolitaire } from './solitaire/daily.js';
import { KLONDIKE } from './solitaire/klondike.js';
import { leaveReplays, listReplays } from './hokm/replays.js';
import { forgetTop, listMatches } from './top.js';
import {
  gameDeltas, describeChop, describeStuckLast, ordinal, renamePlayers,
} from '../client/src/utils/scoring.js';

export async function hasAcceptedTerms(userId) {
  const { rows } = await pool.query('select terms_accepted_at from profiles where user_id = $1', [userId]);
  return Boolean(rows[0]?.terms_accepted_at);
}

export async function loadProfile(userId) {
  const { rows } = await pool.query(
    `select u.id, u.name as google_name, u.email, u.image as google_image, u."createdAt" as created_at,
            pr.display_name, coalesce(pr.hide_avatar, false) as hide_avatar,
            coalesce(pr.hide_from_leaderboard, false) as hide_from_leaderboard,
            coalesce(pr.private_profile, false) as private_profile, pr.terms_accepted_at
     from "user" u left join profiles pr on pr.user_id = u.id where u.id = $1`,
    [userId],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    name: r.display_name || cleanName(r.google_name),
    googleName: cleanName(r.google_name),
    email: r.email,
    image: r.hide_avatar ? null : cleanImage(r.google_image),
    googleImage: cleanImage(r.google_image),
    createdAt: r.created_at,
    displayName: r.display_name,
    hideAvatar: r.hide_avatar,
    hideFromLeaderboard: r.hide_from_leaderboard,
    privateProfile: r.private_profile,
    termsAcceptedAt: r.terms_accepted_at,
  };
}

function describeEvents(data) {
  const events = [];
  if (data.kot) events.push(`${data.winners.join(' and ')} won 7 to 0 (kot)`);
  if (data.instantWin) events.push(`${data.instantWin} won instantly`);
  if (data.threeSpadeWin) events.push(`${data.order[0]} won with the 3♠ as the last card`);
  if (data.stuckLast) events.push(describeStuckLast(data));
  for (const [p, n] of Object.entries(data.stuckTwos || {})) events.push(`${p} was stuck with ${n} × 2`);
  for (const p of data.cong || []) events.push(`${p} never played a card (cóng)`);
  for (const c of data.chops || []) events.push(describeChop(c));
  return events;
}

function placeOf(data, name) {
  if (data.winners) return data.winners.includes(name) ? 1 : null;
  if (data.instantWin) return name === data.instantWin ? 1 : null;
  return data.order.indexOf(name) + 1 || null;
}

function gameView(g, seats, userId, nameOf) {
  const names = seats.map((p) => p.name);
  const deltas = gameDeltas(g.data, names, g.rules);
  const chips = gameChips(deltas, g.chip_rate);
  return {
    id: g.id,
    at: g.created_at,
    recordedBy: nameOf[g.recorded_by] || 'a deleted account',
    undoneAt: g.undone_at,
    undoneBy: g.undone_at ? nameOf[g.undone_by] || 'a deleted account' : null,
    players: seats.map((p) => {
      const place = placeOf(g.data, p.name);
      return {
        name: p.name,
        userId: p.user_id,
        isMe: p.user_id === userId,
        place,
        placeLabel: place ? ordinal(place) : null,
        points: deltas[p.name] || 0,
        chips: g.chip_rate ? chips[p.name] : null,
      };
    }),
    events: describeEvents(g.data),
    data: g.data,
  };
}

function summarize(games) {
  const stats = { games: 0, wins: 0, points: 0, chips: 0 };
  for (const g of games) {
    const me = g.players.find((p) => p.isMe);
    if (g.undoneAt || !me) continue;
    stats.games += 1;
    if (me.place === 1) stats.wins += 1;
    stats.points += me.points;
    stats.chips += me.chips || 0;
  }
  return stats;
}

async function sessionHistory(userId) {
  const { rows: sessions } = await pool.query(
    `select s.id, s.name, s.created_at, s.chip_rate,
            (s.leader_id = $1 or exists (select 1 from session_members m where m.session_id = s.id and m.user_id = $1)) as can_open
     from tracker_sessions s
     where exists (select 1 from session_players p where p.session_id = s.id and p.user_id = $1)`,
    [userId],
  );
  if (!sessions.length) return [];

  const ids = sessions.map((s) => s.id);
  const [players, games] = await Promise.all([
    pool.query(
      'select session_id, name, user_id from session_players where session_id = any($1) order by position',
      [ids],
    ),
    pool.query(
      `select id, session_id, data, rules, chip_rate, created_at, undone_at, recorded_by, undone_by
       from games where session_id = any($1) order by created_at desc`,
      [ids],
    ),
  ]);
  const peopleIds = [...new Set(games.rows.flatMap((g) => [g.recorded_by, g.undone_by]).filter(Boolean))];
  const people = await pool.query(
    `select u.id, coalesce(pr.display_name, u.name) as name from "user" u left join profiles pr on pr.user_id = u.id
     where u.id = any($1)`,
    [peopleIds],
  );

  const nameOf = Object.fromEntries(people.rows.map((p) => [p.id, p.name]));
  const seatsBySession = {};
  for (const p of players.rows) (seatsBySession[p.session_id] ||= []).push(p);
  const gamesBySession = {};
  for (const g of games.rows) (gamesBySession[g.session_id] ||= []).push(g);

  return sessions
    .map((s) => {
      const seats = seatsBySession[s.id] || [];
      const list = (gamesBySession[s.id] || []).map((g) => gameView(g, seats, userId, nameOf));
      return {
        id: s.id,
        name: s.name,
        createdAt: s.created_at,
        canOpen: s.can_open,
        chipRate: s.chip_rate,
        lastPlayedAt: list[0]?.at || null,
        players: seats.map((p) => p.name),
        stats: summarize(list),
        games: list,
      };
    })
    .sort((a, b) => new Date(b.lastPlayedAt || b.createdAt) - new Date(a.lastPlayedAt || a.createdAt));
}

async function onlineStats(userId) {
  const { rows } = await pool.query(
    `select count(*)::int as hands, count(*) filter (where place = 1)::int as wins,
            coalesce(sum(chips), 0)::int as chips
     from online_hand_players where user_id = $1`,
    [userId],
  );
  return rows[0];
}

async function onlineHistory(userId, limit = 50) {
  const { rows: hands } = await pool.query(
    `select h.id, h.stake, h.data, h.created_at from online_hands h
     where exists (select 1 from online_hand_players p where p.hand_id = h.id and p.user_id = $1)
     order by h.created_at desc limit $2`,
    [userId, limit],
  );
  if (!hands.length) return [];
  const { rows: players } = await pool.query(
    `select hand_id, seat, user_id, name, place, points, chips from online_hand_players
     where hand_id = any($1) order by seat`,
    [hands.map((h) => h.id)],
  );
  const byHand = {};
  for (const p of players) (byHand[p.hand_id] ||= []).push(p);
  return hands.map((h) => {
    const seats = byHand[h.id] || [];
    const names = Object.fromEntries(seats.map((p) => [String(p.seat), p.name]));
    const data = renamePlayers(h.data, (seat) => names[seat] || 'Player');
    return {
      id: h.id,
      at: h.created_at,
      stake: h.stake,
      players: seats
        .map((p) => ({
          name: p.name,
          isMe: p.user_id === userId,
          place: p.place,
          placeLabel: p.place ? ordinal(p.place) : null,
          points: p.points,
          chips: p.chips,
        }))
        .sort((a, b) => (a.place || 99) - (b.place || 99)),
      events: describeEvents(data),
      data,
    };
  });
}

const router = express.Router();
router.use(express.json());

const handle = (fn) => (req, res) => fn(req, res).catch((err) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server. Try again.' });
});

router.get('/me', handle(async (req, res) => {
  const user = await getUser(req);
  if (!user) return res.json({ user: null });
  const profile = await loadProfile(user.id);
  const needsConsent = !profile.termsAcceptedAt;
  const [balance, claims] = await Promise.all([
    getBalance(user.id),
    needsConsent ? null : chipClaims(user.id),
  ]);
  res.json({
    user: { id: profile.id, name: profile.name, email: profile.email, image: profile.image },
    profile,
    needsConsent,
    balance,
    claims,
    isAdmin: isAdmin(user),
  });
}));

const claimRoute = (grant, notReady) => handle(async (req, res) => {
  const user = await getUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in with Google to continue.' });
  if (!(await hasAcceptedTerms(user.id))) {
    return res.status(403).json({ error: 'Accept the terms to get chips.' });
  }
  const granted = await grant(user.id);
  const [balance, claims] = await Promise.all([getBalance(user.id), chipClaims(user.id)]);
  if (granted) leaderboard.rows = null;
  res.status(granted ? 200 : 409).json({ balance, claims, ...(granted ? {} : { error: notReady }) });
});

router.post('/me/claim-daily', claimRoute(claimDaily, 'Your daily chips are not ready yet.'));
router.post('/me/refill', claimRoute(claimRefill, 'You can refill once a week, when you have under 100 chips.'));

router.post('/me/accept', handle(async (req, res) => {
  const user = await getUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in with Google to continue.' });
  if (req.body?.over13 !== true || req.body?.agree !== true) {
    return res.status(400).json({ error: 'Confirm you are 13 or older and agree to the terms to continue.' });
  }
  await pool.query(
    `insert into profiles (user_id, terms_accepted_at) values ($1, now())
     on conflict (user_id) do update set terms_accepted_at = now()`,
    [user.id],
  );
  res.json({ ok: true });
}));

router.patch('/me/settings', handle(async (req, res) => {
  const user = await getUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in with Google to continue.' });
  const current = await loadProfile(user.id);
  const b = req.body || {};
  let displayName = current.displayName;
  if (b.displayName !== undefined) {
    if (b.displayName !== null && typeof b.displayName !== 'string') {
      return res.status(400).json({ error: 'Display name can be at most 30 characters.' });
    }
    const trimmed = stripControls((b.displayName || '').replace(/\s+/g, ' ')).trim();
    if (trimmed.length > 30) return res.status(400).json({ error: 'Display name can be at most 30 characters.' });
    displayName = trimmed || null;
  }
  const flag = (key, fallback) => (typeof b[key] === 'boolean' ? b[key] : fallback);
  await pool.query(
    `insert into profiles (user_id, display_name, hide_avatar, hide_from_leaderboard, private_profile)
     values ($1, $2, $3, $4, $5)
     on conflict (user_id) do update set display_name = $2, hide_avatar = $3, hide_from_leaderboard = $4, private_profile = $5`,
    [
      user.id,
      displayName,
      flag('hideAvatar', current.hideAvatar),
      flag('hideFromLeaderboard', current.hideFromLeaderboard),
      flag('privateProfile', current.privateProfile),
    ],
  );
  leaderboard.rows = null;
  forgetTop();
  res.json({ profile: await loadProfile(user.id) });
}));

const mayExport = createQuota(10, 3600000);

router.get('/me/export', handle(async (req, res) => {
  const user = await getUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in with Google to continue.' });
  if (!mayExport(user.id)) return res.status(429).json({ error: SLOW_DOWN });
  const profile = await loadProfile(user.id);
  const [sessions, ledger, logins, history] = await Promise.all([
    pool.query(
      `select s.id, s.name, s.created_at, (s.leader_id = $1) as is_leader,
              (select name from session_players p where p.session_id = s.id and p.user_id = $1) as your_player
       from tracker_sessions s
       where s.leader_id = $1 or exists (select 1 from session_members m where m.session_id = s.id and m.user_id = $1)
       order by s.created_at`,
      [user.id],
    ),
    pool.query(
      `select amount, reason, session_id, game_id, created_at from chip_ledger where user_id = $1 order by created_at`,
      [user.id],
    ),
    pool.query(
      `select "createdAt" as created_at, "expiresAt" as expires_at, "ipAddress" as ip_address, "userAgent" as user_agent
       from "session" where "userId" = $1 order by "createdAt"`,
      [user.id],
    ),
    sessionHistory(user.id),
  ]);
  const online = await onlineHistory(user.id, 100000);
  const hokm = await pool.query('select matches from hokm_player_matches where user_id = $1', [user.id]);
  const replays = await listReplays(user.id, pool, 100000);
  const data = {
    exportedAt: new Date().toISOString(),
    account: {
      id: profile.id,
      googleName: profile.googleName,
      email: profile.email,
      googleImage: profile.googleImage,
      createdAt: profile.createdAt,
      termsAcceptedAt: profile.termsAcceptedAt,
    },
    settings: {
      displayName: profile.displayName,
      hideAvatar: profile.hideAvatar,
      hideFromLeaderboard: profile.hideFromLeaderboard,
      privateProfile: profile.privateProfile,
    },
    chipBalance: await getBalance(user.id),
    sessions: sessions.rows,
    games: history.flatMap((s) => s.games.map((g) => ({ sessionId: s.id, sessionName: s.name, ...g }))),
    onlineHands: online,
    hokmMatchesFinished: hokm.rows[0]?.matches || 0,
    hokmReplays: replays.map(({ id, you, ...replay }) => ({ ...replay, yourSeat: you, link: `/hokm/replay/${id}` })),
    leaderboardGames: await listMatches(user.id),
    dailySolitaire: await listSolitaire(user.id, pool),
    dailyKlondike: await listSolitaire(user.id, pool, KLONDIKE),
    chipHistory: ledger.rows,
    loginSessions: logins.rows,
  };
  res.setHeader('Content-Disposition', 'attachment; filename="tien-len-my-data.json"');
  res.json(data);
}));

export async function eraseAccount(db, userId, playing = false) {
  await db.query('select id from "user" where id = $1 for update', [userId]);
  await rememberFormerAccount(db, userId, playing ? 0 : undefined);
  const { rows: led } = await db.query('select id from tracker_sessions where leader_id = $1', [userId]);
  for (const { id } of led) {
    const { rows: heirs } = await db.query(
      `select user_id from (
         select user_id, 0 as rank, position as ord from session_players where session_id = $1 and user_id is not null and user_id <> $2
         union all
         select user_id, 1 as rank, 0 as ord from session_members where session_id = $1 and user_id <> $2
       ) c order by rank, ord limit 1`,
      [id, userId],
    );
    if (heirs[0]) {
      await db.query('update tracker_sessions set leader_id = $2 where id = $1', [id, heirs[0].user_id]);
    } else {
      await db.query('delete from tracker_sessions where id = $1', [id]);
    }
  }
  await leaveReplays(db, userId);
  await db.query('update session_players set user_id = null where user_id = $1', [userId]);
  await db.query('delete from session_members where user_id = $1', [userId]);
  await db.query('delete from chip_ledger where user_id = $1', [userId]);
  await db.query('update games set recorded_by = null where recorded_by = $1', [userId]);
  await db.query('update games set undone_by = null where undone_by = $1', [userId]);
  await db.query('delete from profiles where user_id = $1', [userId]);
  await db.query('delete from "session" where "userId" = $1', [userId]);
  await db.query('delete from "account" where "userId" = $1', [userId]);
  await db.query('delete from "user" where id = $1', [userId]);
}

export const deleteAccount = ({ closeAccount, reopenAccount }) => handle(async (req, res) => {
  const user = await getUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in with Google to continue.' });
  if (req.body?.confirm !== 'DELETE') {
    return res.status(400).json({ error: 'Type DELETE to confirm.' });
  }
  const playing = closeAccount(user.id);
  try {
    await transaction((db) => eraseAccount(db, user.id, playing));
  } catch (err) {
    reopenAccount(user.id);
    throw err;
  }
  res.clearCookie('better-auth.session_token');
  leaderboard.rows = null;
  forgetTop();
  res.status(204).end();
});

router.get('/users/:id', handle(async (req, res) => {
  const viewer = await getUser(req);
  const profile = await loadProfile(req.params.id);
  if (!profile) return res.status(404).json({ error: 'This profile does not exist.' });
  const isMe = viewer?.id === profile.id;
  if (profile.privateProfile && !isMe) return res.status(403).json({ error: 'This profile is private.' });
  const showChips = isMe || !profile.hideFromLeaderboard;
  const online = await onlineStats(profile.id);
  const base = {
    id: profile.id,
    name: isMe ? profile.name : publicName(profile.displayName, profile.googleName),
    publicName: publicName(profile.displayName, profile.googleName),
    image: profile.image,
    joinedAt: profile.createdAt,
    isMe,
    balance: showChips ? await getBalance(profile.id) : null,
    online: { hands: online.hands, wins: online.wins, chips: showChips ? online.chips : null },
  };
  if (!isMe) return res.json(base);
  const [sessions, onlineHands, chipHistory] = await Promise.all([
    sessionHistory(profile.id),
    onlineHistory(profile.id),
    pool.query(
      `select amount, reason, created_at from chip_ledger
       where user_id = $1 and amount <> 0 order by created_at desc limit 300`,
      [profile.id],
    ),
  ]);
  res.json({ ...base, sessions, onlineHands, chipHistory: chipHistory.rows });
}));

const LEADERBOARD_TTL_MS = 30000;
const leaderboard = { rows: null, at: 0 };

router.get('/leaderboard', handle(async (req, res) => {
  if (leaderboard.rows && Date.now() - leaderboard.at < LEADERBOARD_TTL_MS) return res.json(leaderboard.rows);
  const { rows } = await pool.query(
    `select u.id, coalesce(pr.display_name, u.name) as name, pr.display_name, u.name as google_name,
            case when pr.hide_avatar then null else u.image end as image,
            coalesce(pr.private_profile, false) as private_profile,
            coalesce(b.balance, 0)::int as balance
     from "user" u
     join profiles pr on pr.user_id = u.id
     left join user_balances b on b.user_id = u.id
     where pr.terms_accepted_at is not null and not pr.hide_from_leaderboard
     order by balance desc, name
     limit 10`,
  );
  leaderboard.rows = rows.map((r) => ({
    id: r.private_profile ? null : r.id,
    name: publicName(r.display_name, r.google_name),
    image: cleanImage(r.image),
    balance: r.balance,
  }));
  leaderboard.at = Date.now();
  res.json(leaderboard.rows);
}));

export default router;
