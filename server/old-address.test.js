import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'http';
import express from 'express';
import { isOldAddress, oldAddress, sendToNewAddress } from './old-address.js';

const OLD = 'https://old.example';
const NEW = 'https://cards.example';
const moved = { BETTER_AUTH_URL: ` ${NEW}/ `, RENDER_EXTERNAL_URL: OLD };

async function ask(env, host, url, method = 'GET') {
  const app = express();
  app.use(sendToNewAddress(oldAddress(env)));
  app.use((req, res) => res.send('served'));
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    return await new Promise((resolve, reject) => {
      const req = request({ port: server.address().port, host: '127.0.0.1', path: url, method, headers: { host } }, (res) => {
        res.resume();
        resolve({ status: res.statusCode, location: res.headers.location, cache: res.headers['cache-control'] });
      });
      req.on('error', reject);
      req.end();
    });
  } finally {
    server.close();
  }
}

test('nothing moves while the site still uses its Render address', async () => {
  assert.equal(oldAddress({ BETTER_AUTH_URL: OLD, RENDER_EXTERNAL_URL: OLD }), null);
  assert.equal(oldAddress({ BETTER_AUTH_URL: 'http://localhost:3001', RENDER_EXTERNAL_URL: OLD }), null);
  assert.equal(oldAddress({ BETTER_AUTH_URL: NEW }), null);
  assert.equal(oldAddress({ BETTER_AUTH_URL: 'not an address', RENDER_EXTERNAL_URL: OLD }), null);
  assert.equal((await ask({ BETTER_AUTH_URL: OLD, RENDER_EXTERNAL_URL: OLD }, 'old.example', '/play')).status, 200);
});

test('pages on the old address go to the same page on the new one', async () => {
  for (const url of ['/', '/vi/hokm', '/room/AB12', '/hokm/AB12?from=chat']) {
    const reply = await ask(moved, 'old.example', url);
    assert.equal(reply.status, 301, url);
    assert.equal(reply.location, NEW + url);
    assert.equal(reply.cache, 'public, max-age=3600');
  }
});

test('a redirect never leaves the new address', async () => {
  const reply = await ask(moved, 'old.example', '//evil.example/x');
  assert.equal(new URL(reply.location).origin, NEW);
});

test('open games, files and health checks keep working on the old address', async () => {
  for (const url of ['/api/me', '/socket.io/', '/assets/index-abc.js', '/healthz', '/google5dd2bd58f174af30.html', '/robots.txt', '/sw.js']) {
    assert.equal((await ask(moved, 'old.example', url)).status, 200, url);
  }
  assert.equal((await ask(moved, 'old.example', '/play', 'POST')).status, 200);
});

test('the new address is never redirected', async () => {
  assert.equal((await ask(moved, 'cards.example', '/play')).status, 200);
});

test('only the old address is let in beside the new one', () => {
  const move = oldAddress(moved);
  assert.equal(isOldAddress(OLD, move), true);
  assert.equal(isOldAddress('https://evil.example', move), false);
  assert.equal(isOldAddress(undefined, move), false);
  assert.equal(isOldAddress(OLD, null), false);
});
