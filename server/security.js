import { isIPv6 } from 'net';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { count as tally } from './stats.js';

export const SLOW_DOWN = 'Too many requests. Try again in a minute.';

const DEV_ORIGINS = ['http://localhost:5173', 'http://localhost:3001'];
const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), usb=()';

function siteOrigin() {
  const base = process.env.BETTER_AUTH_URL?.trim();
  try {
    return base ? new URL(base).origin : null;
  } catch {
    return null;
  }
}

export function allowedOrigins() {
  const site = siteOrigin();
  const local = !site || site.startsWith('http://');
  const origins = [site, ...(local ? DEV_ORIGINS : [])];
  return [...new Set(origins.filter(Boolean))];
}

export function isAllowedOrigin(origin) {
  return !origin || allowedOrigins().includes(origin);
}

export function securityHeaders() {
  const origin = siteOrigin();
  const secure = origin?.startsWith('https://');
  const socketOrigin = origin ? origin.replace(/^http/, 'ws') : null;
  const headers = helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://lh3.googleusercontent.com'],
        connectSrc: ["'self'", ...(socketOrigin ? [socketOrigin] : [])],
        manifestSrc: ["'self'"],
        workerSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        ...(secure ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    strictTransportSecurity: secure ? { maxAge: 31536000, includeSubDomains: true } : false,
  });
  const permissions = (req, res, next) => {
    res.setHeader('Permissions-Policy', PERMISSIONS_POLICY);
    next();
  };
  return [headers, permissions];
}

function homeNetwork(address) {
  const ip = address.replace(/^::ffff:(?=\d+\.)/i, '').replace(/%.*$/, '');
  if (!isIPv6(ip)) return ip;
  const [head, tail] = new URL(`http://[${ip}]`).hostname.slice(1, -1).split('::').map((half) => half.split(':').filter(Boolean));
  const zeros = tail ? Array(8 - head.length - tail.length).fill('0') : [];
  return `${[...head, ...zeros, ...(tail ?? [])].slice(0, 4).join(':')}::/64`;
}

export function clientIp(headers, fallback) {
  const cf = headers['cf-connecting-ip'];
  return homeNetwork(typeof cf === 'string' && cf ? cf : fallback || 'unknown');
}

export function limitOpenConnections(io, max = 100, { total = 2000, messages = 200, windowMs = 5000 } = {}) {
  const open = new Map();
  io.engine.on('connection', (conn) => {
    let received = 0;
    let since = Date.now();
    conn.on('packet', () => {
      if (Date.now() - since >= windowMs) {
        received = 0;
        since = Date.now();
      }
      received += 1;
      if (received > messages) {
        tally('limit:events');
        conn.close();
      }
    });
    const ip = clientIp(conn.request.headers, conn.remoteAddress);
    const count = (open.get(ip) ?? 0) + 1;
    open.set(ip, count);
    conn.once('close', () => {
      const left = open.get(ip) - 1;
      if (left > 0) open.set(ip, left);
      else open.delete(ip);
    });
    if (count > max || io.engine.clientsCount > total) {
      tally('limit:open');
      conn.close();
    }
  });
}

const parseSmallJson = express.json({ limit: '8kb', type: () => true });

export function smallJson(req, res, next) {
  parseSmallJson(req, res, (err) => {
    if (err) res.status(err.status || 400).json({ error: 'That request is not valid.' });
    else next();
  });
}

export function refuseBrokenAddress(req, res, next) {
  if (/%00/.test(req.url)) res.status(400).json({ error: 'That request is not valid.' });
  else next();
}

function limiter(name, limit, options) {
  return rateLimit({
    windowMs: 60000,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => clientIp(req.headers, req.ip),
    handler: (req, res) => {
      tally(`limit:${name}`);
      res.status(429).json({ error: SLOW_DOWN });
    },
    validate: false,
    ...options,
  });
}

export function createQuota(limit, windowMs) {
  const users = new Map();
  return (userId) => {
    const now = Date.now();
    if (users.size > 5000) for (const [id, use] of users) if (now >= use.reset) users.delete(id);
    const use = users.get(userId);
    if (!use || now >= use.reset) {
      users.set(userId, { count: 1, reset: now + windowMs });
      return true;
    }
    use.count += 1;
    if (use.count > limit) tally('limit:account');
    return use.count <= limit;
  };
}

export const authLimiter = limiter('sign-in', 30);
export const appSignInLimiter = limiter('sign-in', 20);
export const inviteLimiter = limiter('invite', 40);
export const apiLimiter = limiter('api', 300);
export const solitaireLimiter = limiter('solitaire', 90);
export const klondikeLimiter = limiter('klondike', 240);
export const pageLimiter = limiter('page', 1200, { standardHeaders: false });
