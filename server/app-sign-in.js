import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { APIError, createAuthEndpoint, sessionMiddleware } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { createQuota, SLOW_DOWN } from './security.js';

export const CODE_MS = 60000;
const SECRET = /^[\w-]{43}$/;
const BROWSER_HEADERS = ['origin', 'cookie', 'sec-fetch-site', 'sec-fetch-mode'];
const NOT_VALID = 'That sign-in is not valid any more. Start again in the game.';

const hashOf = (text) => createHash('sha256').update(text).digest('base64url');
const isSecret = (value) => typeof value === 'string' && SECRET.test(value);
const isSame = (one, other) => timingSafeEqual(Buffer.from(one), Buffer.from(other));
const refuse = (status, message) => new APIError(status, { message });

function isOurPage(ctx) {
  const site = ctx.headers?.get('sec-fetch-site');
  return ctx.headers?.get('origin') === new URL(ctx.context.baseURL).origin && (!site || site === 'same-origin');
}

export function appSignIn({ hasAcceptedTerms, isOn = () => true, codeMs = CODE_MS, approvals = 10 }) {
  const codes = new Map();
  const mayApprove = createQuota(approvals, 60000);

  function forget(userId) {
    const now = Date.now();
    for (const [id, code] of codes) if (now >= code.until || (code.userId === userId && !code.isUsed)) codes.delete(id);
  }

  return {
    id: 'app-sign-in',
    endpoints: {
      appOffer: createAuthEndpoint('/app/offer', { method: 'GET' }, async (ctx) => ctx.json({ signIn: isOn() })),

      appApprove: createAuthEndpoint('/app/approve', { method: 'POST', use: [sessionMiddleware] }, async (ctx) => {
        if (!isOn() || !isOurPage(ctx)) throw refuse('FORBIDDEN', NOT_VALID);
        const challenge = ctx.body?.challenge;
        if (!isSecret(challenge)) throw refuse('BAD_REQUEST', NOT_VALID);
        const { user } = ctx.context.session;
        if (!mayApprove(user.id)) throw refuse('TOO_MANY_REQUESTS', SLOW_DOWN);
        if (!(await hasAcceptedTerms(user.id))) throw refuse('FORBIDDEN', 'Accept the terms and privacy policy to continue.');
        forget(user.id);
        const code = randomBytes(32).toString('base64url');
        codes.set(hashOf(code), { userId: user.id, challenge, until: Date.now() + codeMs, isUsed: false, token: null });
        return ctx.json({ code });
      }),

      appSession: createAuthEndpoint('/app/session', { method: 'POST' }, async (ctx) => {
        if (!isOn() || BROWSER_HEADERS.some((name) => ctx.headers?.has(name))) throw refuse('FORBIDDEN', NOT_VALID);
        const { code, verifier } = ctx.body ?? {};
        if (!isSecret(code) || !isSecret(verifier)) throw refuse('BAD_REQUEST', NOT_VALID);
        const id = hashOf(code);
        const found = codes.get(id);
        const { internalAdapter } = ctx.context;
        if (!found || Date.now() >= found.until) throw refuse('BAD_REQUEST', NOT_VALID);
        if (found.isUsed) {
          codes.delete(id);
          if (found.token) await internalAdapter.deleteSession(found.token);
          throw refuse('BAD_REQUEST', NOT_VALID);
        }
        found.isUsed = true;
        if (!isSame(hashOf(verifier), found.challenge)) {
          codes.delete(id);
          throw refuse('BAD_REQUEST', NOT_VALID);
        }
        const user = await internalAdapter.findUserById(found.userId);
        if (!user) throw refuse('BAD_REQUEST', NOT_VALID);
        const session = await internalAdapter.createSession(user.id);
        found.token = session.token;
        if (codes.get(id) !== found) {
          await internalAdapter.deleteSession(session.token);
          throw refuse('BAD_REQUEST', NOT_VALID);
        }
        await setSessionCookie(ctx, { session, user });
        return ctx.json({ ok: true });
      }),
    },
  };
}
