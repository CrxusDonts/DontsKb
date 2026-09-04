import { afterEach, describe, expect, it } from 'vitest';

import type { DatabaseClient } from '../../../db/client';
import { createAuth } from './auth';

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

  it('requires APP_ORIGIN in production', () => {
    setEnvironment('NODE_ENV', 'production');
    setEnvironment('APP_ORIGIN', undefined);
    setEnvironment('BETTER_AUTH_SECRET', 'test-secret-with-at-least-32-characters');

    expect(() => createAuth(database)).toThrow('APP_ORIGIN is required in production.');
  });

  it.each([
    'localhost:5173',
    'ftp://example.test',
  ])('rejects invalid APP_ORIGIN %s', (appOrigin) => {
    setEnvironment('NODE_ENV', 'development');
    setEnvironment('APP_ORIGIN', appOrigin);

    expect(() => createAuth(database)).toThrow('APP_ORIGIN must be an absolute HTTP(S) URL.');
  });

  it('defaults APP_ORIGIN only outside production', () => {
    setEnvironment('NODE_ENV', 'development');
    setEnvironment('APP_ORIGIN', undefined);

    expect(() => createAuth(database)).not.toThrow();
  });
});
