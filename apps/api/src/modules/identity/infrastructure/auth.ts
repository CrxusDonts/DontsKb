import type { DatabaseClient } from '../../../db/client';
import * as schema from '../../../db/schema';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';

const DEVELOPMENT_SECRET = 'dontskb-local-development-secret-change-before-production';

export const AUTH_INSTANCE = Symbol('AUTH_INSTANCE');

function resolveAppOrigin(isProduction: boolean): string {
  const configuredOrigin = process.env.APP_ORIGIN;
  if (configuredOrigin === undefined) {
    if (isProduction) {
      throw new Error('APP_ORIGIN is required in production.');
    }
    return 'http://localhost:3000';
  }

  let url: URL;
  try {
    url = new URL(configuredOrigin);
  } catch {
    throw new Error('APP_ORIGIN must be an absolute HTTP(S) URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('APP_ORIGIN must be an absolute HTTP(S) URL.');
  }
  return url.origin;
}

export function createAuth(
  database: DatabaseClient,
  options: { allowSignUp?: boolean } = {},
) {
  const isProduction = process.env.NODE_ENV === 'production';
  const appOrigin = resolveAppOrigin(isProduction);
  const secret = process.env.BETTER_AUTH_SECRET ?? (isProduction ? undefined : DEVELOPMENT_SECRET);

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
      useSecureCookies: isProduction,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProduction,
      },
      database: {
        generateId: 'uuid',
      },
    },
  });
}

export type AppAuth = ReturnType<typeof createAuth>;
