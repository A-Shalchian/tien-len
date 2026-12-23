import path from 'path';

function originOf(value) {
  const text = value?.trim();
  return text && URL.canParse(text) ? new URL(text).origin : null;
}

export function oldAddress(env = process.env) {
  const site = originOf(env.BETTER_AUTH_URL);
  const old = originOf(env.RENDER_EXTERNAL_URL);
  return site?.startsWith('https://') && old && old !== site ? { old, site } : null;
}

export function isOldAddress(origin, move = oldAddress()) {
  return Boolean(move && origin === move.old);
}

export function sendToNewAddress(move = oldAddress()) {
  if (!move) return (req, res, next) => next();
  const { host } = new URL(move.old);
  return (req, res, next) => {
    const page = (req.method === 'GET' || req.method === 'HEAD')
      && req.headers.host === host
      && !path.posix.extname(req.path)
      && !/^\/(api|socket\.io|assets|healthz)(\/|$)/.test(req.path);
    if (!page) return next();
    res.set('Cache-Control', 'public, max-age=3600');
    return res.redirect(301, move.site + req.originalUrl);
  };
}
