import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import express from 'express';

process.env.BETTER_AUTH_URL = 'https://cards.test';
process.env.RENDER_EXTERNAL_URL = 'https://old-cards.test';
const { createVisits, visitRoute, sourceOf } = await import('./visits.js');
const { smallJson } = await import('./security.js');
const { pageOf } = await import('../client/src/utils/pages.js');

const CHROME = 'Mozilla/5.0 (Windows NT 10.0) Chrome/143.0 Safari/537.36';
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19) Version/19.0 Mobile Safari/604.1';

function counter(options) {
  const totals = {};
  const add = (name) => { totals[name] = (totals[name] || 0) + 1; };
  return { totals, visit: createVisits({ add, ...options }) };
}

test('pages are grouped, in both languages, and the admin page is left out', () => {
  const groups = {
    '/': 'home', '/vi': 'home', '/games': 'games', '/fa/games': 'games', '/3d': 'game3d', '/vi/3d': 'game3d', '/play': 'tienlen', '/tien-len': 'tienlen', '/tien-len/ABCD': 'tienlen', '/vi/tien-len/rules': 'rules', '/room/ABCD': 'tienlen', '/vi/play': 'tienlen', '/hokm': 'hokm', '/hokm/ABCD': 'hokm',
    '/hokm/replay/abcdefghijklmnop': 'hokm', '/hokm/rules': 'rules', '/vi/rules': 'rules', '/scores/ab12': 'scores', '/tv/ABCD': 'tv',
    '/profile': 'other', '/privacy': 'other', '/nothing': 'other', '/admin': null, '/admin/emotes': null,
  };
  for (const [path, page] of Object.entries(groups)) assert.equal(pageOf(path), page, path);
});

test('views add up while a visitor counts once a day', () => {
  let date = '2026-12-24';
  const { totals, visit } = counter({ day: () => date });
  for (const page of ['home', 'hokm', 'hokm', 'home']) visit({ page, ip: '203.0.113.1', agent: CHROME });
  visit({ page: 'home', ip: '203.0.113.1', agent: PHONE });
  visit({ page: 'home', ip: '203.0.113.2', agent: CHROME });
  assert.deepEqual(totals, { 'visitors:all': 3, 'views:home': 4, 'visitors:home': 3, 'views:hokm': 2, 'visitors:hokm': 1 });
  date = '2026-12-25';
  visit({ page: 'home', ip: '203.0.113.1', agent: CHROME });
  assert.equal(totals['visitors:all'], 4);
});

test('bots, empty browsers and unknown pages are left out', () => {
  const { totals, visit } = counter();
  for (const agent of [undefined, '', 'curl/8.0', 'Mozilla/5.0 (compatible; Googlebot/2.1)', 'Mozilla/5.0 HeadlessChrome/143.0', 'python-requests/2.32']) {
    assert.equal(visit({ page: 'home', ip: '203.0.113.1', agent }), false);
  }
  for (const page of ['constructor', 'made-up', null, undefined, {}]) assert.equal(visit({ page, ip: '203.0.113.1', agent: CHROME }), false);
  assert.deepEqual(totals, {});
});

test('a script cannot run up the numbers or the list of websites', () => {
  const { totals, visit } = counter();
  for (let i = 0; i < 5000; i++) visit({ page: 'home', from: `site-${i}.test`, ip: '203.0.113.1', agent: CHROME });
  assert.equal(totals['views:home'], 200);
  for (let i = 0; i < 5000; i++) visit({ page: 'home', from: `more-${i}.test`, ip: '203.0.113.1', agent: `${CHROME} ${i}` });
  assert.equal(totals['views:home'], 249);
  assert.equal(totals['visitors:all'], 50);
  assert.equal(Object.keys(totals).filter((name) => name.startsWith('from:')).length, 31);
  for (let i = 0; i < 60; i++) for (let v = 0; v < 200; v++) visit({ page: 'tv', ip: '203.0.113.9', agent: `${CHROME} ${i}` });
  assert.equal(totals['views:tv'], 1000);
});

test('only the domain of another website is kept', () => {
  assert.equal(sourceOf('www.Reddit.com'), 'reddit.com');
  assert.equal(sourceOf('l.instagram.com'), 'l.instagram.com');
  for (const from of [undefined, null, 5, {}, '', 'localhost', '203.0.113.4', '[2001:db8::1]', 'a b.com', 'reddit.com/r/x', 'x|y.com', '<b>.com', `${'a'.repeat(70)}.com`]) {
    assert.equal(sourceOf(from), null, String(from));
  }
  for (const from of ['cards.test', 'old-cards.test', 'accounts.google.com', 'accounts.google.ca']) assert.equal(sourceOf(from), null, from);
});

test('the address answers without a cookie and counts only calls from the site', async () => {
  const seen = [];
  const app = express();
  app.post('/api/opened', smallJson, visitRoute((v) => seen.push(v)));
  const http = createServer(app);
  after(() => http.close());
  await new Promise((resolve) => http.listen(0, resolve));
  const send = (headers, body = '{"page":"home","from":"reddit.com"}') => fetch(`http://localhost:${http.address().port}/api/opened`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': CHROME, 'cf-connecting-ip': '203.0.113.7', ...headers }, body,
  });
  const res = await send({ origin: 'https://cards.test' });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('set-cookie'), null);
  assert.deepEqual(seen, [{ page: 'home', from: 'reddit.com', ip: '203.0.113.7', agent: CHROME }]);
  await send({});
  await send({ origin: 'https://evil.test' });
  assert.equal((await send({ origin: 'https://cards.test' }, '{broken')).status, 400);
  assert.equal(seen.length, 1);
});
