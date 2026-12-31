import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync, statSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import express from 'express';
import { createSeo } from './seo.js';

const ORIGIN = 'https://tienlen.example';
const TEMPLATE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta name="viewport" content="width=device-width, user-scalable=no" />
  <title>Default</title>
  <meta name="description" content="Default description" />
  <meta property="og:site_name" content="Tiến Lên" />
  <meta property="og:locale" content="en_US" />
  <meta property="og:locale:alternate" content="vi_VN" />
  <meta property="og:locale:alternate" content="fa_IR" />
  <meta property="og:image:alt" content="Default alt" />
  <meta name="theme-color" content="#2a0907" />
</head>
<body><div id="root"></div></body>
</html>`;

let dist;
let pages;
let server;
let base;

before(async () => {
  dist = mkdtempSync(path.join(tmpdir(), 'seo-test-'));
  pages = mkdtempSync(path.join(tmpdir(), 'seo-pages-'));
  writeFileSync(path.join(dist, 'index.html'), TEMPLATE);
  writeFileSync(path.join(dist, 'sw.js'), 'self');
  mkdirSync(path.join(dist, 'assets'));
  writeFileSync(path.join(dist, 'assets', 'index-abc.js'), 'console');

  const app = express();
  app.use(createSeo(dist, { origin: ORIGIN, pagesDir: pages }));
  app.use(express.static(dist, { index: false }));
  app.get('/api/thing', (req, res) => res.json({ ok: true }));
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  rmSync(dist, { recursive: true, force: true });
  rmSync(pages, { recursive: true, force: true });
});

const get = (p) => fetch(base + p, { redirect: 'manual' });
const ld = (html) => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const PERSON = 'https://itsarash.dev/#person';

test('home page gets its own title, canonical, social tags and JSON-LD', async () => {
  const res = await get('/');
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-robots-tag'), null);
  assert.equal(res.headers.get('cache-control'), 'no-cache');
  assert.match(html, /<title>Tiến Lên \(Tien Len\) and Hokm online \| Free card games<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/tienlen\.example\/" \/>/);
  assert.match(html, /<meta property="og:image" content="https:\/\/tienlen\.example\/og-image\.png" \/>/);
  assert.match(html, /<script type="application\/ld\+json">/);
  assert.equal(html.match(/name="description"/g).length, 1);
  assert.doesNotMatch(html, /Default (description|<)/);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/);
});

test('each public page has a unique title and a self canonical', async () => {
  const titles = new Set();
  for (const p of ['/tien-len', '/scores', '/tien-len/rules', '/hokm/rules', '/tv', '/privacy', '/terms']) {
    const res = await get(p);
    const html = await res.text();
    assert.equal(res.status, 200, p);
    assert.equal(res.headers.get('x-robots-tag'), null, p);
    assert.ok(html.includes(`<link rel="canonical" href="${ORIGIN}${p}" />`), p);
    assert.equal(html.includes('VideoGame'), p === '/tien-len', p);
    titles.add(html.match(/<title>(.*?)<\/title>/)[1]);
  }
  assert.equal(titles.size, 7);
});

test('game pages keep zoom locked and use the dark theme color', async () => {
  const html = await (await get('/tien-len')).text();
  assert.match(html, /user-scalable=no/);
  assert.match(html, /<meta name="theme-color" content="#1a1a1a"/);
});

test('private pages are noindex with no canonical', async () => {
  for (const p of ['/profile', '/u/abc_123', '/scores/abc123', '/scores/join/abc123', '/tien-len/ABCD', '/hokm/ABCD', '/hokm/abcd', '/hokm/replay/abcdefgh-_123456', '/pasur/ABCD', '/pasur/abcd', '/khabis/ABCD', '/tv/ABCD', '/admin', '/admin/emotes']) {
    const res = await get(p);
    const html = await res.text();
    assert.equal(res.status, 200, p);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex', p);
    assert.match(html, /<meta name="robots" content="noindex" \/>/, p);
    assert.doesNotMatch(html, /rel="canonical"/, p);
  }
  assert.equal((await get('/scores')).headers.get('x-robots-tag'), null);
});

test('room invite links get a preview that names the room', async () => {
  const html = await (await get('/tien-len/abcd')).text();
  assert.match(html, /<title>Join room ABCD \| Tiến Lên<\/title>/);
  assert.match(html, /<meta property="og:url" content="https:\/\/tienlen\.example\/tien-len\/abcd" \/>/);
});

test('unknown pages return 404 with noindex', async () => {
  for (const p of ['/nope', '/scoresxyz', '/tien-len/TOOLONG', '/u/bad.name']) {
    const res = await get(p);
    assert.equal(res.status, 404, p);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex', p);
  }
  const html = await (await get('/nope')).text();
  assert.match(html, /<title>Page not found \| Tiến Lên<\/title>/);
});

test('missing files return 404 instead of the app shell', async () => {
  const res = await get('/assets/index-old.js');
  assert.equal(res.status, 404);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(await res.text(), 'Not found');
});

test('trailing slashes and duplicate slashes redirect with a 301', async () => {
  const cases = [
    ['/privacy/', '/privacy'],
    ['/privacy/?ref=x', '/privacy?ref=x'],
    ['/scores//', '/scores'],
    ['//evil.example/', '/evil.example'],
    ['/index.html', '/'],
  ];
  for (const [from, to] of cases) {
    const res = await get(from);
    assert.equal(res.status, 301, from);
    assert.equal(res.headers.get('location'), to, from);
  }
});

test('hashed assets cache for a year and the service worker never caches', async () => {
  const asset = await get('/assets/index-abc.js');
  assert.equal(asset.status, 200);
  assert.equal(asset.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  const sw = await get('/sw.js');
  assert.equal(sw.status, 200);
  assert.equal(sw.headers.get('cache-control'), 'no-cache');
});

test('robots.txt and sitemap.xml use the configured origin', async () => {
  const robots = await get('/robots.txt');
  const robotsText = await robots.text();
  assert.match(robots.headers.get('content-type'), /text\/plain/);
  assert.match(robotsText, /^User-agent: \*$/m);
  assert.match(robotsText, /^Disallow: \/admin$/m);
  assert.doesNotMatch(robotsText, /Disallow: \/api/);
  for (const bot of ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended']) {
    assert.match(robotsText, new RegExp(`^User-agent: ${bot}$`, 'm'), bot);
  }
  assert.equal(robotsText.match(/^Disallow: \/admin$/gm).length, 2);
  assert.match(robotsText, /^Sitemap: https:\/\/tienlen\.example\/sitemap\.xml$/m);

  const sitemap = await get('/sitemap.xml');
  const xml = await sitemap.text();
  assert.match(sitemap.headers.get('content-type'), /application\/xml/);
  const locs = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs, [
    '/', '/tien-len', '/scores', '/tien-len/rules', '/hokm', '/hokm/rules', '/pasur', '/pasur/rules', '/khabis', '/khabis/rules', '/solitaire', '/solitaire/klondike', '/solitaire/klondike/rules', '/solitaire/freecell', '/solitaire/freecell/rules', '/games', '/3d', '/leaderboard', '/tv', '/privacy', '/terms',
  ].flatMap((p) => (p === '/' ? ['/', '/vi', '/fa'] : [p, `/vi${p}`, `/fa${p}`])).map((p) => ORIGIN + p));
});

test('vietnamese pages have their own URL, title, language and canonical', async () => {
  for (const p of ['/vi', '/vi/tien-len', '/vi/scores', '/vi/tien-len/rules', '/vi/hokm', '/vi/hokm/rules', '/vi/pasur', '/vi/pasur/rules', '/vi/khabis', '/vi/khabis/rules', '/vi/solitaire', '/vi/solitaire/klondike', '/vi/solitaire/klondike/rules', '/vi/solitaire/freecell', '/vi/solitaire/freecell/rules', '/vi/privacy', '/vi/terms']) {
    const res = await get(p);
    const html = await res.text();
    assert.equal(res.status, 200, p);
    assert.match(html, /<html lang="vi" dir="ltr">/, p);
    assert.ok(html.includes(`<link rel="canonical" href="${ORIGIN}${p}" />`), p);
    assert.match(html, /<meta property="og:locale" content="vi_VN" \/>/, p);
    assert.match(html, /<meta property="og:locale:alternate" content="en_US" \/>/, p);
  }
  const home = await (await get('/vi')).text();
  assert.match(home, /<title>Tiến Lên và Hokm online \| Chơi bài miễn phí với bạn bè<\/title>/);
  assert.match(home, /ld\+json/);
  assert.match(await (await get('/')).text(), /<html lang="en">/);
});

test('persian pages have their own URL, title, direction and canonical', async () => {
  const titles = new Set();
  for (const p of ['/fa', '/fa/tien-len', '/fa/scores', '/fa/tien-len/rules', '/fa/hokm', '/fa/hokm/rules', '/fa/tv', '/fa/privacy', '/fa/terms']) {
    const res = await get(p);
    const html = await res.text();
    assert.equal(res.status, 200, p);
    assert.match(html, /<html lang="fa" dir="rtl">/, p);
    assert.ok(html.includes(`<link rel="canonical" href="${ORIGIN}${p}" />`), p);
    assert.match(html, /<meta property="og:locale" content="fa_IR" \/>/, p);
    assert.deepEqual([...html.matchAll(/og:locale:alternate" content="(\w+)"/g)].map((m) => m[1]), ['en_US', 'vi_VN'], p);
    const title = html.match(/<title>(.*?)<\/title>/)[1];
    assert.match(title, /[\u0600-\u06ff]/, p);
    titles.add(title);
  }
  assert.equal(titles.size, 9);
  const [crumbs] = ld(await (await get('/fa/hokm/rules')).text());
  assert.deepEqual(crumbs.itemListElement.map((i) => i.item), ['/fa', '/fa/hokm', '/fa/hokm/rules'].map((p) => ORIGIN + p));
  assert.equal((await get('/fa/profile')).status, 404);
});

test('public pages link every language with hreflang and x-default', async () => {
  const cases = [['/', '/vi'], ['/vi', '/vi'], ['/tien-len', '/vi/tien-len'], ['/hokm', '/vi/hokm'], ['/vi/hokm/rules', '/vi/hokm/rules'], ['/vi/terms', '/vi/terms']];
  for (const [p, vi] of cases) {
    const html = await (await get(p)).text();
    const en = vi === '/vi' ? '/' : vi.replace(/^\/vi/, '');
    assert.ok(html.includes(`<link rel="alternate" hreflang="en" href="${ORIGIN}${en}" />`), p);
    assert.ok(html.includes(`<link rel="alternate" hreflang="vi" href="${ORIGIN}${vi}" />`), p);
    assert.ok(html.includes(`<link rel="alternate" hreflang="fa" href="${ORIGIN}${vi.replace('/vi', '/fa')}" />`), p);
    assert.ok(html.includes(`<link rel="alternate" hreflang="x-default" href="${ORIGIN}${en}" />`), p);
  }
  assert.doesNotMatch(await (await get('/tien-len/ABCD')).text(), /hreflang/);
});

test('vietnamese prefixes only exist for public pages', async () => {
  for (const p of ['/vi/tien-len/ABCD', '/vi/hokm/ABCD', '/vi/profile', '/vi/u/abc', '/vi/nope', '/vietnam']) {
    const res = await get(p);
    assert.equal(res.status, 404, p);
  }
  assert.match(await (await get('/vi/nope')).text(), /<title>Không tìm thấy trang \| Tiến Lên<\/title>/);
  const slash = await get('/vi/');
  assert.equal(slash.status, 301);
  assert.equal(slash.headers.get('location'), '/vi');
});

test('llms.txt lists the main pages in every language', async () => {
  const res = await get('/llms.txt');
  const text = await res.text();
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/plain/);
  assert.match(text, /^# Tiến Lên$/m);
  assert.match(text, /^> /m);
  for (const p of ['/', '/tien-len/rules', '/tien-len', '/hokm', '/hokm/rules', '/scores', '/vi', '/vi/tien-len/rules', '/vi/hokm/rules', '/fa', '/fa/hokm']) {
    assert.ok(text.includes(`](${ORIGIN}${p})`), p);
  }
});

test('hokm pages are indexable with their own preview image', async () => {
  for (const p of ['/hokm', '/vi/hokm', '/hokm/rules']) {
    const res = await get(p);
    const html = await res.text();
    assert.equal(res.status, 200, p);
    assert.equal(res.headers.get('x-robots-tag'), null, p);
    assert.doesNotMatch(html, /noindex/, p);
    assert.match(html, /حکم/, p);
    assert.ok(html.includes(`<meta property="og:image" content="${ORIGIN}/og-hokm.png" />`), p);
    assert.match(html, /<meta property="og:site_name" content="Hokm" \/>/, p);
  }
  assert.match(await (await get('/hokm')).text(), /user-scalable=no/);
  assert.doesNotMatch(await (await get('/hokm/rules')).text(), /user-scalable=no/);
});

test('hokm table links get a preview that names the table', async () => {
  const html = await (await get('/hokm/abcd')).text();
  assert.match(html, /<title>Join Hokm table ABCD<\/title>/);
  assert.ok(html.includes(`<meta property="og:image" content="${ORIGIN}/og-hokm.png" />`));
  assert.match(html, /<meta property="og:image:alt" content="Hokm title/);
  assert.equal(ld(html).length, 0);
});

test('7 khabis pages and table links have their own title and preview image', async () => {
  for (const p of ['/khabis', '/vi/khabis', '/fa/khabis', '/khabis/rules', '/vi/khabis/rules', '/fa/khabis/rules']) {
    const res = await get(p);
    const html = await res.text();
    assert.equal(res.status, 200, p);
    assert.equal(res.headers.get('x-robots-tag'), null, p);
    assert.ok(html.includes(`<meta property="og:image" content="${ORIGIN}/og-khabis.png" />`), p);
    assert.match(html, /<meta property="og:site_name" content="7 Khabis" \/>/, p);
  }
  const table = await (await get('/khabis/abcd')).text();
  assert.match(table, /<title>Join 7 Khabis table ABCD<\/title>/);
  const [, khabis] = ld(await (await get('/khabis')).text());
  assert.ok(khabis['@graph'][2].alternateName.includes('Haft Khabis'));
});

test('pasur pages and table links have their own title and preview image', async () => {
  for (const p of ['/pasur', '/vi/pasur', '/fa/pasur', '/pasur/rules', '/vi/pasur/rules', '/fa/pasur/rules']) {
    const html = await (await get(p)).text();
    assert.doesNotMatch(html, /noindex/, p);
    assert.match(html, /<title>[^<]*پاسور/, p);
    assert.ok(html.includes(`<meta property="og:image" content="${ORIGIN}/og-pasur.png" />`), p);
    assert.match(html, /<meta property="og:site_name" content="Pasur" \/>/, p);
  }
  const table = await (await get('/pasur/abcd')).text();
  assert.match(table, /<title>Join Pasur table ABCD<\/title>/);
  assert.ok(table.includes(`<meta property="og:image" content="${ORIGIN}/og-pasur.png" />`));
  const [, pasur] = ld(await (await get('/pasur')).text());
  assert.ok(pasur['@graph'][2].alternateName.includes('Chahar Barg'));
  assert.match(await (await get('/llms.txt')).text(), /\/pasur\/rules\)/);
});

test('solitaire pages have their own title and preview image', async () => {
  const titles = new Set();
  for (const lang of ['', '/vi', '/fa']) {
    for (const [p, image] of [['', 'solitaire'], ['/klondike', 'klondike'], ['/klondike/rules', 'klondike'], ['/freecell', 'freecell'], ['/freecell/rules', 'freecell']]) {
      const res = await get(`${lang}/solitaire${p}`);
      const html = await res.text();
      assert.equal(res.status, 200, p);
      assert.doesNotMatch(html, /noindex/, p);
      assert.ok(html.includes(`<meta property="og:image" content="${ORIGIN}/og-${image}.png" />`), p);
      titles.add(html.match(/<title>(.*?)<\/title>/)[1]);
    }
  }
  assert.equal(titles.size, 15);
  const [crumbs] = ld(await (await get('/solitaire/klondike/rules')).text());
  assert.deepEqual(crumbs.itemListElement.map((i) => i.item), ['/', '/solitaire', '/solitaire/klondike', '/solitaire/klondike/rules'].map((p) => ORIGIN + p));
  const [, game] = ld(await (await get('/solitaire/klondike')).text());
  assert.equal(game['@graph'][2].playMode, 'SinglePlayer');
  assert.match(await (await get('/llms.txt')).text(), /\/solitaire\/klondike\/rules\)/);
});

test('the old solitaire rules address leads to the freecell rules', async () => {
  for (const lang of ['', '/vi', '/fa']) {
    const res = await get(`${lang}/solitaire/rules?from=x`);
    assert.equal(res.status, 301);
    assert.equal(res.headers.get('location'), `${lang}/solitaire/freecell/rules?from=x`);
  }
});

test('one person is the author of the site and its games', async () => {
  const [home] = ld(await (await get('/')).text());
  const people = home['@graph'].filter((node) => node['@type'] === 'Person');
  assert.equal(people.length, 1);
  assert.equal(people[0]['@id'], PERSON);
  assert.equal(people[0].name, 'Arash Shalchian');
  assert.deepEqual(people[0].sameAs, [
    'https://itsarash.dev/', 'https://github.com/A-Shalchian', 'https://www.linkedin.com/in/a-shalchian',
  ]);
  const authored = home['@graph'].filter((node) => ['WebSite', 'VideoGame'].includes(node['@type']));
  assert.deepEqual(authored.map((node) => node['@id']), [`${ORIGIN}/#website`, `${ORIGIN}/#game`, `${ORIGIN}/hokm#game`, `${ORIGIN}/pasur#game`, `${ORIGIN}/khabis#game`, `${ORIGIN}/solitaire/klondike#game`, `${ORIGIN}/solitaire/freecell#game`]);
  for (const node of authored) assert.deepEqual(node.author, { '@id': PERSON }, node['@id']);

  const [crumbs, hokm] = ld(await (await get('/hokm')).text());
  assert.equal(crumbs['@type'], 'BreadcrumbList');
  assert.deepEqual(hokm['@graph'].map((node) => node['@type']), ['Person', 'WebSite', 'VideoGame']);
  assert.ok(hokm['@graph'][2].alternateName.includes('Court Piece'));
  assert.deepEqual(hokm['@graph'][2].numberOfPlayers.map((n) => n.value), [2, 4]);
});

test('subpages carry breadcrumbs and the home page names an organization', async () => {
  const [crumbs] = ld(await (await get('/vi/terms')).text());
  assert.equal(crumbs['@type'], 'BreadcrumbList');
  assert.deepEqual(crumbs.itemListElement.map((i) => [i.name, i.item]), [
    ['Tiến Lên', `${ORIGIN}/vi`],
    ['Điều khoản sử dụng', `${ORIGIN}/vi/terms`],
  ]);
  const [nested] = ld(await (await get('/hokm/rules')).text());
  assert.deepEqual(nested.itemListElement.map((i) => i.item), [`${ORIGIN}/`, `${ORIGIN}/hokm`, `${ORIGIN}/hokm/rules`]);
  const [home] = ld(await (await get('/')).text());
  const byType = Object.fromEntries(home['@graph'].map((node) => [node['@type'], node]));
  assert.equal(byType.Organization['@id'], `${ORIGIN}/#organization`);
  assert.equal(byType.Organization.logo.url, `${ORIGIN}/icon-512.png`);
  assert.deepEqual(byType.Organization.founder, { '@id': PERSON });
  assert.equal(ld(await (await get('/tien-len/ABCD')).text()).length, 0);
});

test('a rebuilt index.html is picked up without a restart', async () => {
  const file = path.join(dist, 'index.html');
  await get('/');
  writeFileSync(file, TEMPLATE.replace('<body>', '<body data-build="2">'));
  const later = new Date(Date.now() + 5000);
  utimesSync(file, later, later);
  assert.match(await (await get('/')).text(), /data-build="2"/);
  writeFileSync(file, TEMPLATE);
});

test('prerendered pages are served when they are newer than the app shell', async () => {
  const shellTime = statSync(path.join(dist, 'index.html')).mtime.getTime();
  mkdirSync(path.join(pages, 'vi', 'tien-len'), { recursive: true });
  const fresh = path.join(pages, 'vi', 'tien-len', 'rules.html');
  writeFileSync(fresh, TEMPLATE.replace('<div id="root"></div>', '<div id="root" data-prerendered="/vi/tien-len/rules"><h1>Luật</h1></div>'));
  utimesSync(fresh, new Date(shellTime + 10000), new Date(shellTime + 10000));
  const html = await (await get('/vi/tien-len/rules')).text();
  assert.match(html, /data-prerendered="\/vi\/tien-len\/rules"><h1>Luật<\/h1>/);
  assert.match(html, /<title>Luật chơi Tiến Lên miền Nam/);
  assert.match(html, /<html lang="vi" dir="ltr">/);

  const stale = path.join(pages, 'privacy.html');
  writeFileSync(stale, TEMPLATE.replace('<div id="root"></div>', '<div id="root" data-prerendered="/privacy">old</div>'));
  utimesSync(stale, new Date(shellTime - 10000), new Date(shellTime - 10000));
  assert.match(await (await get('/privacy')).text(), /<div id="root"><\/div>/);
});

test('paths with dot segments return 404', async () => {
  for (const p of ['/.vite/manifest.json', '/.env', '/.git/config']) {
    assert.equal((await get(p)).status, 404, p);
  }
});

test('api responses are noindex and pass through untouched', async () => {
  const res = await get('/api/thing');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');
  assert.deepEqual(await res.json(), { ok: true });
});

test('old Tiến Lên addresses go to the new ones', async () => {
  const moves = [
    ['/play', '/tien-len'], ['/vi/play', '/vi/tien-len'], ['/fa/play?from=chat', '/fa/tien-len?from=chat'],
    ['/rules', '/tien-len/rules'], ['/vi/rules', '/vi/tien-len/rules'],
    ['/room/AB12', '/tien-len/AB12'], ['/room/ab12?x=1', '/tien-len/ab12?x=1'],
  ];
  for (const [from, to] of moves) {
    const res = await get(from);
    assert.equal(res.status, 301, from);
    assert.equal(res.headers.get('location'), to, from);
  }
});
