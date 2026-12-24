import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { cleanMessage, count, captureErrors, createStats, measureTraffic, recordError, ERRORS_KEPT } from './stats.js';

const pg = new PGlite();
const run = (fn) => pg.transaction((tx) => fn(tx));
const MINUTE = 60000;
let now = Date.now();
const saves = [];
const stats = createStats({
  run: (fn) => {
    saves.push(now);
    return run(fn);
  },
  clock: () => now,
});
const total = async (name) => Number((await pg.query('select sum(count) as n from site_counts where name = $1', [name])).rows[0].n);

before(async () => {
  await pg.exec('create table "user" (id text primary key)');
  await pg.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
});
after(() => pg.close());

test('an idle server and page views do not wake the database on their own', async () => {
  count('views:home');
  count('visitors:all');
  count('from:reddit.com');
  for (let i = 0; i < 24; i++) {
    now += 5 * MINUTE;
    await stats.tick();
  }
  assert.deepEqual(saves, []);
  stats.usedDatabase();
  await stats.tick();
  assert.equal(saves.length, 1);
  assert.equal(await total('awake'), 2 * 3600);
  await stats.tick();
  assert.equal(saves.length, 1);
});

test('games wait up to 15 minutes when nothing else uses the database', async () => {
  count('hokm:duel');
  now += 5 * MINUTE;
  await stats.tick();
  assert.equal(saves.length, 1);
  now += 10 * MINUTE;
  await stats.tick();
  assert.equal(saves.length, 2);
  assert.equal(await total('hokm:duel'), 1);
});

test('counts survive a failed save', async () => {
  let broken = true;
  const shaky = createStats({ run: (fn) => (broken ? Promise.reject(new Error('down')) : run(fn)) });
  count('hokm:teams', 2);
  await assert.rejects(shaky.flush());
  count('hokm:teams');
  broken = false;
  await shaky.flush();
  assert.equal(await total('hokm:teams'), 3);
});

test('error text loses addresses, tokens and anything quoted', () => {
  const cases = {
    'no user someone@example.com here': 'no user [email] here',
    'connect ECONNREFUSED 203.0.113.9:5432': 'connect ECONNREFUSED [ip]',
    'blocked 2001:db8:1:2::/64': 'blocked [ip]/64',
    'bad postgresql://me:pass@db.example.com/x now': 'bad [address] now',
    'Unexpected token \'h\', "hello "my" friend" is not valid JSON': 'Unexpected token [text], [text] is not valid JSON',
    'token abcDEF1234567890abcDEF1234567890': 'token [id]',
    "Cannot read properties of undefined (reading 'hands')": 'Cannot read properties of undefined (reading hands)',
    'bot turn in room ABCD': 'bot turn in room [code]',
    'first line\nsecond someone': 'first line',
  };
  for (const [text, safe] of Object.entries(cases)) assert.equal(cleanMessage(text), safe);
  assert.ok(cleanMessage('x '.repeat(500)).length <= 200);
});

test('console errors are printed as before and kept without their details', async () => {
  const printed = [];
  const fake = { error: (...args) => printed.push(args) };
  captureErrors(fake);
  const err = Object.assign(new Error('duplicate key value violates unique constraint "user_email_key"'), {
    code: '23505', constraint: 'user_email_key', detail: 'Key (email)=(someone@example.com) already exists.',
  });
  fake.error('Save failed', err, { chat: 'hello friend' });
  fake.error('Save failed', err);
  assert.equal(printed.length, 2);
  await stats.flush();
  const { rows } = await pg.query(`select * from site_errors where message like 'Save failed%'`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].count, 2);
  assert.equal(rows[0].message, 'Save failed: Error 23505 duplicate key value violates unique constraint [text]: constraint user_email_key');
  assert.ok(!JSON.stringify(rows).includes('example.com') && !JSON.stringify(rows).includes('hello'));
});

test('errors are limited in number and age', async () => {
  await pg.query(`insert into site_errors (message, place, last_at) values ('old', '', now() - interval '15 days')`);
  await pg.query(`insert into site_errors (message, place) select 'error ' || n, '' from generate_series(1, 150) n`);
  for (let i = 0; i < 500; i++) recordError(`kind ${'x'.repeat((i % 20) + 1)} ${i}`);
  await stats.flush();
  const { rows } = await pg.query(`select count(*)::int as n, count(*) filter (where message = 'old')::int as old from site_errors`);
  assert.deepEqual(rows[0], { n: ERRORS_KEPT, old: 0 });
});

test('sent data is measured once for each connection', async () => {
  const http = createServer((req, res) => res.end('x'.repeat(5000)));
  const sent = measureTraffic(http);
  await new Promise((resolve) => http.listen(0, resolve));
  await new Promise((resolve) => {
    request({ port: http.address().port, agent: false }, (res) => res.resume().on('close', resolve)).end();
  });
  await new Promise((resolve) => setTimeout(resolve, 100));
  const bytes = sent();
  assert.ok(bytes > 5000 && bytes < 6000, String(bytes));
  assert.equal(sent(), 0);
  http.close();
});
