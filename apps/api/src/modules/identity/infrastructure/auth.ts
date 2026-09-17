import { resolveAuthOrigin } from '../../../platform/configuration/app-origin';
import type { DatabaseClient } from '../../../db/client';
import * as schema from '../../../db/schema';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';

const DEVELOPMENT_SECRET = 'dontskb-local-development-secret-change-before-production';

export const AUTH_INSTANCE = Symbol('AUTH_INSTANCE');

export { resolveAuthOrigin } from '../../../platform/configuration/app-origin';

export function createAuth(database: DatabaseClient, options: { allowSignUp?: boolean } = {}) {
  const nodeEnv = process.env.NODE_ENV;
  const isProduction = nodeEnv === 'production';
  const appOrigin = resolveAuthOrigin({
    nodeEnv,
    appOrigin: process.env.APP_ORIGIN,
  });
  const secret = process.env.BETTER_AUTH_SECRET ?? (isProduction ? undefined : DEVELOPMENT_SECRET);
  // Cookie security follows the browser-facing origin, including TLS termination at a proxy.
  const useSecureCookies = new URL(appOrigin).protocol === 'https:';

  if (secret === undefined) {
    throw new Error('BETTER_AUTH_SECRET is required in production.');
  }

  return betterAuth({
    appName: 'DontsKb',
    basePath: '/api/auth',
    baseURL: appOrigin,
    secret,
    trustedOrigins: [appOrigin],
    database: drizzleAdapter(database, {
      provider: 'pg',
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: options.allowSignUp !== true,
      autoSignIn: false,
    },
    advanced: {
      useSecureCookies,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: useSecureCookies,
      },
      database: {
        generateId: 'uuid',
      },
    },
  });
}

export type AppAuth = ReturnType<typeof createAuth>;
