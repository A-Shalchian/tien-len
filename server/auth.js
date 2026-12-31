import { betterAuth } from 'better-auth';
import { fromNodeHeaders } from 'better-auth/node';
import { pool } from './db.js';
import { giveStartingChips } from './former-accounts.js';
import { appSignIn } from './app-sign-in.js';
import { hasAcceptedTerms } from './terms.js';
export { cleanImage, cleanName, publicName } from './names.js';

const env = (name) => process.env[name]?.trim();
const baseURL = env('BETTER_AUTH_URL');

const UNUSED_AUTH_PATHS = [
  '/update-user', '/change-email', '/change-password', '/set-password', '/delete-user',
  '/link-social', '/unlink-account', '/list-accounts', '/get-access-token', '/refresh-token', '/account-info',
  '/sign-up/email', '/sign-in/email', '/request-password-reset', '/reset-password',
  '/send-verification-email', '/verify-email', '/verify-password', '/update-session', '/list-sessions',
];

export const auth = betterAuth({
  database: pool,
  secret: env('BETTER_AUTH_SECRET'),
  baseURL,
  trustedOrigins: [baseURL],
  disabledPaths: UNUSED_AUTH_PATHS,
  plugins: [appSignIn({ hasAcceptedTerms, isOn: () => Boolean(env('GOOGLE_CLIENT_ID') && env('GOOGLE_CLIENT_SECRET')) })],
  socialProviders: {
    google: {
      clientId: env('GOOGLE_CLIENT_ID'),
      clientSecret: env('GOOGLE_CLIENT_SECRET'),
    },
  },
  advanced: {
    ipAddress: { ipAddressHeaders: ['cf-connecting-ip', 'x-forwarded-for'] },
  },
  rateLimit: {
    customRules: { '/sign-in/social': { window: 60, max: 20 } },
  },
  account: {
    encryptOAuthTokens: true,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 60,
    updateAge: 60 * 60 * 24,
  },
  databaseHooks: {
    account: {
      create: {
        after: (account) => giveStartingChips(account),
      },
    },
  },
});

export function isAdmin(user) {
  const emails = (env('ADMIN_EMAILS') || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  return Boolean(user?.email && user.emailVerified && emails.includes(user.email.toLowerCase()));
}

export async function getUser(req) {
  return getUserFromHeaders(req.headers);
}

export async function getSession(req) {
  return auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
}

export async function getUserFromHeaders(headers) {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(headers) });
  return session?.user || null;
}
