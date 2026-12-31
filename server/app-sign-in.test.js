import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createServer, request } from 'node:http';
import express from 'express';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import { appSignIn } from './app-sign-in.js';
import { appSignInLimiter, smallJson } from './security.js';

const closers = [];
after(() => closers.forEach((close) => close()));

const secret = () => randomBytes(32).toString('base64url');
const hash = (text) => createHash('sha256').update(text).digest('base64url');
const cookieOf = (headers) => (headers['set-cookie'] ?? []).map((line) => line.split(';')[0]).join('; ');

async function listen(options = {}, { limited = false } = {}) {
  const app = express();
  const http = createServer(app);
  await new Promise((done) => http.listen(0, '127.0.0.1', done));
  closers.push(() => http.close());
  const url = `http://127.0.0.1:${http.address().port}`;
  const accepted = new Set();
  const db = { user: [], session: [], account: [], verification: [] };
  const auth = betterAuth({
    database: memoryAdapter(db),
    secret: secret(),
    baseURL: url,
    trustedOrigins: [url],
    emailAndPassword: { enabled: true },
    logger: { disabled: true },
    advanced: { disableOriginCheck: false, disableCSRFCheck: false },
    plugins: [appSignIn({ hasAcceptedTerms: async (id) => accepted.has(id), ...options })],
  });
  if (limited) app.use('/api/auth/app', appSignInLimiter);
  app.use('/api/auth', smallJson);
  app.all('/api/auth/*', toNodeHandler(auth));

  const ask = (path, { method = 'POST', body = {}, headers = {} } = {}) => new Promise((done, fail) => {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    const req = request(`${url}/api/auth${path}`, { method, headers: { ...(method === 'POST' && { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) }), ...headers } }, (res) => {
      let said = '';
      res.on('data', (part) => { said += part; });
      res.on('end', () => {
        let data = null;
        try { data = JSON.parse(said); } catch { data = null; }
        done({ status: res.statusCode, headers: res.headers, data, said });
      });
    });
    req.on('error', fail);
    req.end(method === 'POST' ? text : undefined);
  });

  async function person(name, { terms = true } = {}) {
    const { headers, data } = await ask('/sign-up/email', { body: { name, email: `${name}@example.test`, password: secret() }, headers: { origin: url } });
    if (terms) accepted.add(data.user.id);
    const cookie = cookieOf(headers);
    return {
      id: data.user.id,
      cookie,
      approve: (challenge, more = {}) => ask('/app/approve', { body: { challenge }, headers: { cookie, origin: url, 'sec-fetch-site': 'same-origin', ...more } }),
    };
  }
  const whoIs = async (cookie) => (await auth.api.getSession({ headers: fromNodeHeaders({ cookie }) }))?.user.id ?? null;
  const exchange = (code, verifier, headers) => ask('/app/session', { body: { code, verifier }, headers });
  return { url, ask, person, exchange, whoIs, db, auth };
}

async function approved(site, person) {
  const verifier = secret();
  const { data } = await person.approve(hash(verifier));
  return { verifier, code: data.code };
}

test('an approved code gives the app its own session, and signing out ends only that one', async () => {
  const site = await listen();
  const ana = await site.person('ana');
  const { code, verifier } = await approved(site, ana);
  assert.match(code, /^[\w-]{43}$/);
  const { status, headers, said } = await site.exchange(code, verifier);
  assert.equal(status, 200);
  const cookie = cookieOf(headers);
  assert.equal(await site.whoIs(cookie), ana.id);
  assert.notEqual(cookie, ana.cookie);
  assert.equal(said, '{"ok":true}');
  await site.ask('/sign-out', { headers: { cookie, origin: site.url } });
  assert.equal(await site.whoIs(cookie), null);
  assert.equal(await site.whoIs(ana.cookie), ana.id);
});

test('a stolen code is worth nothing without the secret, and a wrong secret uses it up', async () => {
  const site = await listen();
  const ana = await site.person('ana');
  const { code, verifier } = await approved(site, ana);
  assert.equal((await site.exchange(code, secret())).status, 400);
  assert.equal((await site.exchange(code, verifier)).status, 400);
  assert.equal((await site.exchange(code, hash(verifier))).status, 400);
  assert.equal(site.db.session.length, 1);
});

test('a code works once, and using it again ends the session it gave', async () => {
  const site = await listen();
  const ana = await site.person('ana');
  const { code, verifier } = await approved(site, ana);
  const cookie = cookieOf((await site.exchange(code, verifier)).headers);
  assert.equal(await site.whoIs(cookie), ana.id);
  const again = await site.exchange(code, verifier);
  assert.equal(again.status, 400);
  assert.equal(again.headers['set-cookie'], undefined);
  assert.equal(await site.whoIs(cookie), null);
  assert.equal(await site.whoIs(ana.cookie), ana.id);
});

test('many uses of one code at the same moment never leave more than one session', async () => {
  const site = await listen();
  const ana = await site.person('ana');
  const { code, verifier } = await approved(site, ana);
  await Promise.all(Array.from({ length: 12 }, () => site.exchange(code, verifier)));
  assert.ok(site.db.session.length <= 2);
});

test('a code ends after its time, and a new one replaces the old one', async () => {
  const site = await listen({ codeMs: 60 });
  const ana = await site.person('ana');
  const late = await approved(site, ana);
  await new Promise((done) => setTimeout(done, 90));
  assert.equal((await site.exchange(late.code, late.verifier)).status, 400);
  const slow = await listen();
  const ben = await slow.person('ben');
  const first = await approved(slow, ben);
  const second = await approved(slow, ben);
  assert.equal((await slow.exchange(first.code, first.verifier)).status, 400);
  assert.equal((await slow.exchange(second.code, second.verifier)).status, 200);
});

test('no page but ours can approve, and nobody without a session or the terms', async () => {
  const site = await listen();
  const ana = await site.person('ana');
  const challenge = hash(secret());
  for (const more of [{ origin: 'https://evil.example' }, { origin: 'null' }, { origin: '' }, { origin: `${site.url}.evil.example` }, { origin: 'http://127.0.0.1:1' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }]) {
    const { status, data } = await ana.approve(challenge, more);
    assert.equal(status, 403, JSON.stringify(more));
    assert.equal(data?.code?.length === 43, false);
  }
  assert.equal((await site.ask('/app/approve', { body: { challenge }, headers: { cookie: ana.cookie } })).status, 403);
  assert.equal((await site.ask('/app/approve', { body: { challenge }, headers: { cookie: ana.cookie, referer: `${site.url}/` } })).status, 403);
  assert.equal((await site.ask('/app/approve', { body: { challenge }, headers: { origin: site.url } })).status, 401);
  assert.equal((await site.ask('/app/approve', { method: 'GET', headers: { cookie: ana.cookie, origin: site.url } })).status, 404);
  const ben = await site.person('ben', { terms: false });
  assert.equal((await ben.approve(challenge)).status, 403);
});

test('a browser can never use a code, so no site can sign a visitor in to another account', async () => {
  const site = await listen();
  const eve = await site.person('eve');
  for (const headers of [{ origin: 'https://evil.example' }, { origin: site.url }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-mode': 'navigate' }, { cookie: 'a=b', origin: site.url }, { origin: 'https://evil.example', 'content-type': 'text/plain' }]) {
    const { code, verifier } = await approved(site, eve);
    const answer = await site.exchange(code, verifier, headers);
    assert.ok([403, 415].includes(answer.status), JSON.stringify(headers));
    assert.equal(answer.headers['set-cookie'], undefined);
  }
});

test('strange values are refused', async () => {
  const site = await listen({ approvals: 1000 });
  const ana = await site.person('ana');
  for (const challenge of [undefined, null, 7, '', 'x', [hash('a')], { a: 1 }, 'a'.repeat(44), `${'a'.repeat(42)}+`, `${'a'.repeat(43)}\n`]) assert.equal((await ana.approve(challenge)).status, 400, JSON.stringify(challenge));
  const { code, verifier } = await approved(site, ana);
  for (const [one, other] of [[null, verifier], [code, null], [[code], verifier], [code, [verifier]], [{}, {}], ['__proto__', verifier], [code, `${verifier}=`]]) assert.equal((await site.exchange(one, other)).status, 400);
  assert.equal((await site.ask('/app/session', { body: 'nonsense' })).status, 400);
  assert.equal((await site.exchange(code, verifier)).status, 200);
});

test('approvals per account and tries per address are limited', async () => {
  const site = await listen({ approvals: 3 });
  const ana = await site.person('ana');
  const seen = [];
  for (let i = 0; i < 5; i++) seen.push((await ana.approve(hash(secret()))).status);
  assert.deepEqual(seen, [200, 200, 200, 429, 429]);
  const guarded = await listen({}, { limited: true });
  const tries = await Promise.all(Array.from({ length: 30 }, () => guarded.exchange(secret(), secret(), { 'cf-connecting-ip': '10.9.9.9' })));
  assert.equal(tries.filter(({ status }) => status === 400).length, 20);
  assert.equal(tries.filter(({ status }) => status === 429).length, 10);
});

test('a deleted account gets no session, and the offer follows the setting', async () => {
  const site = await listen();
  const ana = await site.person('ana');
  const { code, verifier } = await approved(site, ana);
  site.db.user.splice(0);
  assert.equal((await site.exchange(code, verifier)).status, 400);
  assert.deepEqual((await site.ask('/app/offer', { method: 'GET' })).data, { signIn: true });
  const off = await listen({ isOn: () => false });
  const ben = await off.person('ben');
  assert.deepEqual((await off.ask('/app/offer', { method: 'GET' })).data, { signIn: false });
  assert.equal((await ben.approve(hash(secret()))).status, 403);
  assert.equal((await off.exchange(secret(), secret())).status, 403);
});
