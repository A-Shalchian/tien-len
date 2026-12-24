import express from 'express';
import { gzipSync } from 'zlib';
import { listReplays, loadReplay } from './replays.js';

const CODE = /^[\w-]{16}$/;

export function createReplayRouter({ getUser, hasAcceptedTerms, load = loadReplay, list = listReplays }) {
  const router = express.Router();

  const signedIn = (fn) => (req, res) => (async () => {
    res.set('Cache-Control', 'private, no-store');
    const user = await getUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in with Google to continue.', signIn: true });
    if (!(await hasAcceptedTerms(user.id))) {
      return res.status(403).json({ error: 'Accept the terms and privacy policy to continue.', needsConsent: true });
    }
    return fn(req, res, user);
  })().catch((err) => {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server. Try again.' });
  });

  router.get('/', signedIn(async (req, res, user) => res.json(await list(user.id))));

  router.get('/:id', signedIn(async (req, res, user) => {
    const replay = CODE.test(req.params.id) ? await load(req.params.id, user.id) : null;
    if (!replay) return res.status(404).json({ error: 'This replay does not exist. Replays are kept for 90 days.' });
    const body = JSON.stringify(replay);
    res.vary('Accept-Encoding').type('json');
    if (!req.acceptsEncodings('gzip')) return res.send(body);
    return res.set('Content-Encoding', 'gzip').send(gzipSync(body));
  }));

  return router;
}
