import { clientIp } from './security.js';
import { count } from './stats.js';

const HOUR = 3600000;
const DAY = 24 * HOUR;
const OVERHEAD_BYTES = 500;
const USED_UP = 'Your network has downloaded too much from this site. Try again later.';

const sizeOf = (chunk) => {
  if (typeof chunk === 'string') return Buffer.byteLength(chunk);
  return chunk?.byteLength ?? 0;
};

export function createTraffic({ perHour = 100e6, perDay = 250e6, now = Date.now } = {}) {
  const networks = new Map();
  const limits = [[perHour, HOUR], [perDay, DAY]];

  function usage(ip) {
    const at = now();
    const windows = networks.get(ip) ?? limits.map(() => ({ bytes: 0, reset: 0 }));
    windows.forEach((w, i) => {
      if (at >= w.reset) Object.assign(w, { bytes: 0, reset: at + limits[i][1] });
    });
    return windows;
  }

  function add(ip, bytes) {
    if (networks.size > 5000 && !networks.has(ip)) {
      const at = now();
      for (const [key, [, day]] of networks) if (at >= day.reset) networks.delete(key);
    }
    const windows = usage(ip);
    for (const w of windows) w.bytes += bytes;
    networks.set(ip, windows);
  }

  const isUsedUp = (ip) => networks.has(ip) && usage(ip).some((w, i) => w.bytes >= limits[i][0]);

  function pages(req, res, next) {
    if (!req.headers['cf-connecting-ip']) return next();
    const ip = clientIp(req.headers, req.ip);
    if (isUsedUp(ip)) {
      count('limit:download');
      return res.status(429).set('Cache-Control', 'no-store').json({ error: USED_UP });
    }
    add(ip, OVERHEAD_BYTES);
    if (req.method !== 'HEAD') {
      const { write, end } = res;
      res.write = (chunk, ...rest) => {
        add(ip, sizeOf(chunk));
        return write.call(res, chunk, ...rest);
      };
      res.end = (chunk, ...rest) => {
        res.write = write;
        add(ip, sizeOf(chunk));
        return end.call(res, chunk, ...rest);
      };
    }
    return next();
  }

  function sockets(io) {
    io.engine.on('connection', (conn) => {
      const ip = clientIp(conn.request.headers, conn.remoteAddress);
      conn.on('packetCreate', ({ data }) => {
        add(ip, sizeOf(data));
        if (isUsedUp(ip)) {
          count('limit:download');
          conn.close();
        }
      });
    });
  }

  return { pages, sockets, isUsedUp };
}
