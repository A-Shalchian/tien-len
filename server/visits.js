import { createHash, randomBytes } from 'node:crypto';
import { PAGES } from '../client/src/utils/pages.js';
import { allowedOrigins, clientIp } from './security.js';
import { oldAddress } from './old-address.js';
import { count, today } from './stats.js';

const LIMITS = { visitors: 20000, sources: 30, visitorViews: 200, networkViews: 1000, networkVisitors: 50 };
const BOTS = /(?<!cu)bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|monitor|uptime|scan|fetch|curl|wget|python|java\/|okhttp|axios|node|go-http|phantom|selenium|playwright|puppeteer/i;
const DOMAIN = /^(?=.{4,60}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;
const SIGN_IN = /^accounts\.google\./;

function ownHosts() {
  const old = oldAddress()?.old;
  return [...allowedOrigins(), ...(old ? [old] : [])].map((origin) => new URL(origin).hostname);
}

export function sourceOf(from) {
  if (typeof from !== 'string') return null;
  const domain = from.toLowerCase().replace(/^www\./, '');
  return DOMAIN.test(domain) && !SIGN_IN.test(domain) && !ownHosts().includes(domain) ? domain : null;
}

export function createVisits({ limits = LIMITS, day = today, add = count } = {}) {
  let current = null;

  function rotate() {
    const date = day();
    if (current?.date !== date) current = { date, salt: randomBytes(32), visitors: new Map(), networks: new Map(), sources: new Set() };
    return current;
  }

  return function visit({ page, from, ip, agent }) {
    if (!Object.hasOwn(PAGES, page) || !agent || BOTS.test(agent)) return false;
    const { salt, visitors, networks, sources } = rotate();
    const mix = (...parts) => createHash('sha256').update(salt).update(JSON.stringify(parts)).digest('base64').slice(0, 16);

    const networkKey = mix(ip);
    const visitorKey = mix(ip, agent);
    const network = networks.get(networkKey) ?? { views: 0, visitors: 0 };
    const known = visitors.get(visitorKey);
    if (network.views >= limits.networkViews || known?.views >= limits.visitorViews) return false;
    if (!known && (network.visitors >= limits.networkVisitors || visitors.size >= limits.visitors)) return false;

    const visitor = known ?? { views: 0, pages: new Set() };
    if (!known) {
      visitors.set(visitorKey, visitor);
      network.visitors += 1;
      add('visitors:all');
    }
    networks.set(networkKey, network);
    network.views += 1;
    visitor.views += 1;
    add(`views:${page}`);
    if (!visitor.pages.has(page)) {
      visitor.pages.add(page);
      add(`visitors:${page}`);
    }

    const source = sourceOf(from);
    if (source) {
      if (sources.size < limits.sources) sources.add(source);
      add(`from:${sources.has(source) ? source : 'other'}`);
    }
    return true;
  };
}

export function visitRoute(visit) {
  return (req, res) => {
    const origin = req.get('origin');
    if (origin && allowedOrigins().includes(origin)) {
      visit({ page: req.body?.page, from: req.body?.from, ip: clientIp(req.headers, req.ip), agent: req.get('user-agent') });
    }
    res.status(204).end();
  };
}
