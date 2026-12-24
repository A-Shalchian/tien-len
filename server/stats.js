const TICK_MS = 5 * 60000;
const WAKE_AFTER_MS = 15 * 60000;
const PENDING_ERRORS = 50;
export const ERRORS_KEPT = 100;
export const ERROR_DAYS = 14;
const PASSIVE = /^(bytes$|awake$|views:|visitors:|from:)/;
export const SOURCE_DAYS = 90;

let counts = new Map();
let matches = new Map();
let errors = new Map();

const add = (map, key, by) => map.set(key, (map.get(key) || 0) + by);
export const today = () => new Date().toISOString().slice(0, 10);

export function count(name, by = 1) {
  if (by > 0) add(counts, `${today()}|${name}`, by);
}

export function countMatch(kind, userIds = []) {
  count(`hokm:${kind}`);
  for (const id of new Set(userIds)) add(matches, id, 1);
}

const SECRETS = [
  [/\u001b\[[0-9;]*m/g, ''],
  [/\(reading '(\w{1,40})'\)/g, '(reading $1)'],
  [/".*"/g, '[text]'],
  [/`.*`/g, '[text]'],
  [/'.*'/g, '[text]'],
  [/["`].*$/g, '[text]'],
  [/[a-z][\w+.-]*:\/\/\S+/gi, '[address]'],
  [/[^\s@]+@[^\s@]+/g, '[email]'],
  [/(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?/g, '[ip]'],
  [/(?:[0-9a-f]{0,4}:){2,}[0-9a-f.]*/gi, '[ip]'],
  [/[\w+/=.~-]{24,}/g, '[id]'],
  [/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{10,}/gi, '[id]'],
  [/\broom [A-Z0-9]{4}\b/g, 'room [code]'],
];

export function cleanMessage(text) {
  const line = String(text).split(/[\r\n]/, 1)[0].slice(0, 2000);
  return SECRETS.reduce((out, [pattern, safe]) => out.replace(pattern, safe), line).trim().slice(0, 200);
}

function placeOf(err) {
  for (const line of String(err?.stack || '').split('\n')) {
    if (line.includes('node_modules')) continue;
    const found = line.replaceAll('\\', '/').match(/\/((?:server|client)\/[\w./-]+\.jsx?:\d+)/);
    if (found) return found[1];
  }
  return '';
}

const plain = (value) => (typeof value === 'string' && /^[\w-]{1,60}$/.test(value) ? value : null);

function describe(args) {
  const err = args.find((a) => a instanceof Error);
  const parts = args.filter((a) => typeof a === 'string').map(cleanMessage);
  if (err) {
    parts.push([plain(err.name), plain(err.code), cleanMessage(err.message)].filter(Boolean).join(' '));
    if (plain(err.constraint)) parts.push(`constraint ${err.constraint}`);
  }
  return { message: parts.filter(Boolean).join(': ').slice(0, 300) || 'Unknown error', place: placeOf(err) };
}

export function recordError(...args) {
  const { message, place } = describe(args);
  const key = `${message}|${place}`;
  const now = new Date();
  const known = errors.get(key);
  if (known) {
    known.count += 1;
    known.lastAt = now;
  } else if (errors.size < PENDING_ERRORS) {
    errors.set(key, { message, place, count: 1, firstAt: now, lastAt: now });
  }
}

export function captureErrors(target = console) {
  const print = target.error.bind(target);
  target.error = (...args) => {
    print(...args);
    recordError(...args);
  };
}

export function measureTraffic(server) {
  const open = new Map();
  let closed = 0;
  server.on('connection', (socket) => {
    open.set(socket, 0);
    socket.once('close', () => {
      closed += socket.bytesWritten - open.get(socket);
      open.delete(socket);
    });
  });
  return () => {
    let sent = closed;
    closed = 0;
    for (const [socket, counted] of open) {
      sent += socket.bytesWritten - counted;
      open.set(socket, socket.bytesWritten);
    }
    return sent;
  };
}

async function save(db, saving, version) {
  const names = [...saving.counts.keys()].map((key) => key.split('|'));
  if (names.length > 0) {
    await db.query(
      `insert into site_counts (day, name, count)
       select * from unnest($1::date[], $2::text[], $3::bigint[])
       on conflict (day, name) do update set count = site_counts.count + excluded.count`,
      [names.map(([day]) => day), names.map(([, name]) => name), [...saving.counts.values()]],
    );
  }
  if (saving.matches.size > 0) {
    await db.query(
      `insert into hokm_player_matches (user_id, matches)
       select u.id, m.matches from unnest($1::text[], $2::int[]) m (id, matches) join "user" u on u.id = m.id
       on conflict (user_id) do update set matches = hokm_player_matches.matches + excluded.matches`,
      [[...saving.matches.keys()], [...saving.matches.values()]],
    );
  }
  for (const e of saving.errors.values()) {
    await db.query(
      `insert into site_errors (message, place, version, count, first_at, last_at) values ($1, $2, $3, $4, $5, $6)
       on conflict (message, place) do update
         set count = site_errors.count + excluded.count, last_at = excluded.last_at, version = excluded.version`,
      [e.message, e.place, version, e.count, e.firstAt, e.lastAt],
    );
  }
  await db.query(
    `delete from site_counts where name like 'from:%' and day < current_date - $1::int`,
    [SOURCE_DAYS],
  );
  await db.query(
    `delete from site_errors where last_at < now() - make_interval(days => $1)
       or (message, place) not in (select message, place from site_errors order by last_at desc limit $2)`,
    [ERROR_DAYS, ERRORS_KEPT],
  );
}

function putBack(saving) {
  for (const [key, n] of saving.counts) add(counts, key, n);
  for (const [key, n] of saving.matches) add(matches, key, n);
  for (const [key, e] of saving.errors) {
    const newer = errors.get(key);
    errors.set(key, newer ? { ...newer, count: newer.count + e.count, firstAt: e.firstAt } : e);
  }
}

export function createStats({ run, traffic = () => 0, version = null, clock = Date.now }) {
  let countedTo = clock();
  let savedAt = clock();
  let databaseUsed = false;
  let saving = null;

  function measure() {
    const now = clock();
    count('awake', Math.round((now - countedTo) / 1000));
    countedTo = now;
    count('bytes', traffic());
  }

  async function write() {
    measure();
    const pending = { counts, matches, errors };
    counts = new Map();
    matches = new Map();
    errors = new Map();
    try {
      await run((db) => save(db, pending, version));
      savedAt = clock();
    } catch (err) {
      putBack(pending);
      throw err;
    } finally {
      databaseUsed = false;
    }
  }

  function flush() {
    saving ||= write().finally(() => { saving = null; });
    return saving;
  }

  function worthWaking() {
    return errors.size > 0 || matches.size > 0 || [...counts.keys()].some((key) => !PASSIVE.test(key.split('|')[1]));
  }

  async function tick() {
    measure();
    if (databaseUsed || (worthWaking() && clock() - savedAt >= WAKE_AFTER_MS)) await flush();
  }

  return {
    flush,
    tick,
    usedDatabase() {
      if (!saving) databaseUsed = true;
    },
    start() {
      const timer = setInterval(() => tick().catch((err) => console.error('Could not save the counts', err)), TICK_MS);
      timer.unref();
    },
  };
}
