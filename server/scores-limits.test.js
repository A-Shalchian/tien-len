import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'http';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';

const SECRET = 'test-secret-for-session-limits-000001';
Object.assign(process.env, { BETTER_AUTH_SECRET: SECRET, BETTER_AUTH_URL: 'http://localhost:3001' });
const { pool } = await import('./db.js');
const { default: scoresRouter, cleanRules } = await import('./scores.js');
const { migrate } = await import('./migrate.js');
const { default: profileRouter } = await import('./profile.js');

const pg = new PGlite();
let http;
let url;

async function query(sql, params) {
  const { rows, affectedRows } = params?.length ? await pg.query(sql, params) : (await pg.exec(sql)).at(-1);
  return { rows, rowCount: affectedRows || rows.length };
}

async function person(id) {
  await query('insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") values ($1, $1, $2, true, now(), now())', [id, `${id}@test.local`]);
  await query('insert into profiles (user_id, terms_accepted_at) values ($1, now())', [id]);
  const token = `token-${id}-0123456789`;
  await query(`insert into "session" (id, token, "userId", "expiresAt", "createdAt", "updatedAt") values ($1, $2, $1, now() + interval '1 day', now(), now())`, [id, token]);
  const cookie = `better-auth.session_token=${encodeURIComponent(`${token}.${createHmac('sha256', SECRET).update(token).digest('base64')}`)}`;
  return async (method, path, body) => {
    const res = await fetch(url + path, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
}

before(async () => {
  pool.query = query;
  pool.connect = async () => ({ query, release() {} });
  await migrate();
  const app = express();
  app.use(profileRouter, scoresRouter);
  http = createServer(app);
  await new Promise((resolve) => http.listen(0, resolve));
  url = `http://localhost:${http.address().port}`;
});

after(async () => {
  http.close();
  await pg.close();
});

test('a session holds at most 1000 games and an account leads at most 200 sessions', async () => {
  const ask = await person('leader');
  const made = await ask('POST', '/sessions', { players: ['Ann\u202e', 'Ben'], name: '\u200bFriday' });
  assert.equal(made.status, 201);
  assert.deepEqual([made.body.name, made.body.players], ['Friday', ['Ann', 'Ben']]);
  const { id } = made.body;
  const save = () => ask('POST', `/sessions/${id}/games`, { order: ['Ann', 'Ben'] });

  await query(`insert into games (id, session_id, data, rules) select 'g' || n, $1, '{"order":["Ann","Ben"]}', $2 from generate_series(1, 999) n`, [id, made.body.rules]);
  assert.equal((await save()).status, 201);
  const full = await save();
  assert.equal(full.status, 409);
  assert.match(full.body.error, /This session is full/);

  await query(`insert into tracker_sessions (id, name, leader_id, rules, invite_code) select 's' || n, 'x', 'leader', '{}', 'code' || n from generate_series(1, 199) n`);
  assert.equal((await ask('POST', '/sessions', { players: ['Ann', 'Ben'] })).status, 409);
});

test('one account cannot open sessions or download its data without end, others still can', async () => {
  const greedy = await person('greedy');
  const statuses = [];
  for (let i = 0; i < 51; i++) statuses.push((await greedy('POST', '/sessions', { players: ['Ann', 'Ben'] })).status);
  assert.deepEqual([statuses.filter((s) => s === 201).length, statuses.at(-1)], [50, 429]);
  const downloads = [];
  for (let i = 0; i < 11; i++) downloads.push((await greedy('GET', '/me/export')).status);
  assert.deepEqual([downloads.filter((s) => s === 200).length, downloads.at(-1)], [10, 429]);
  const calm = await person('calm');
  assert.equal((await calm('POST', '/sessions', { players: ['Ann', 'Ben'] })).status, 201);
  assert.equal((await calm('GET', '/me/export')).status, 200);
});

test('house rule points stay inside a sane range', () => {
  const rules = cleanRules({ place: [1e300, -1e300], cong: 1e300 }, 2);
  assert.deepEqual(rules.place, [100000, -100000]);
  assert.equal(rules.cong, 100000);
  assert.deepEqual(cleanRules({ place: [3, -3] }, 2).place, [3, -3]);
});
