import { afterEach, describe, expect, it } from 'vitest';

import type { DatabaseClient } from '../../../../../src/db/client';
import { createAuth, resolveAuthOrigin } from '../../../../../src/modules/identity/infrastructure/auth';

const originalEnvironment = {
  NODE_ENV: process.env.NODE_ENV,
  APP_ORIGIN: process.env.APP_ORIGIN,
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
};

function setEnvironment(name: keyof typeof originalEnvironment, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

afterEach(() => {
  for (const [name, value] of Object.entries(originalEnvironment)) {
    setEnvironment(name as keyof typeof originalEnvironment, value);
  }
});

describe('Better Auth environment configuration', () => {
  const database = {} as DatabaseClient;

  it.each([
    ['http://localhost:8080', false],
    ['https://kb.example.test', true],
  ] as const)('sets browser Cookie security from public origin %s, not the HTTP origin server', (origin, secure) => {
    setEnvironment('NODE_ENV', 'production');
    setEnvironment('APP_ORIGIN', origin);
    setEnvironment('BETTER_AUTH_SECRET', 'test-secret-with-at-least-32-characters');

    const auth = createAuth(database);
    expect(auth.options.baseURL).toBe(origin);
    expect(auth.options.advanced?.useSecureCookies).toBe(secure);
    expect(auth.options.advanced?.defaultCookieAttributes).toMatchObject({
      secure, httpOnly: true, sameSite: 'lax',
    });
  });

  it('requires APP_ORIGIN in production', () => {
    setEnvironment('NODE_ENV', 'production');
    setEnvironment('APP_ORIGIN', undefined);
    setEnvironment('BETTER_AUTH_SECRET', 'test-secret-with-at-least-32-characters');

    expect(() => createAuth(database)).toThrow('APP_ORIGIN is required in production.');
  });

  it.each([
    'localhost:5173',
    'ftp://example.test',
  ])('rejects invalid production APP_ORIGIN %s', (appOrigin) => {
    expect(() => resolveAuthOrigin({
      nodeEnv: 'production',
      appOrigin,
    })).toThrow('APP_ORIGIN must be an absolute HTTP(S) URL.');
  });

  it('uses the exact localhost fallback only outside production', () => {
    expect(resolveAuthOrigin({
      nodeEnv: 'development',
      appOrigin: undefined,
    })).toBe('http://localhost:3000');
  });

  it('canonicalizes a configured HTTP origin', () => {
    expect(resolveAuthOrigin({
      nodeEnv: 'production',
      appOrigin: 'https://kb.example.test/application/path',
    })).toBe('https://kb.example.test');
  });
});
