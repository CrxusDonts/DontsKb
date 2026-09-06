import { expect } from '@playwright/test';

const refreshStorageKey = 'dontskb:auth:refresh:v1';

export type BrowserStorageOrigin = {
  origin: string;
  localStorage: Array<{ name: string; value: string }>;
};

function expectSafe(condition: boolean, diagnostic: string): void {
  expect(condition, diagnostic).toBe(true);
}

function storedRefresh(origins: BrowserStorageOrigin[], origin: string) {
  return origins.find(item => item.origin === origin)?.localStorage
    .find(item => item.name === refreshStorageKey);
}

export function expectNoStoredAuthCookies(cookies: readonly unknown[]): void {
  expectSafe(cookies.length === 0, 'Authentication storage state must not contain cookies.');
}

export function expectRefreshOnlyStorage(
  origins: BrowserStorageOrigin[],
  origin: string,
  accessToken: string,
): void {
  expectSafe(accessToken.length > 0, 'Observed access JWT must be non-empty.');
  let serializedOrigins: string;
  try {
    serializedOrigins = JSON.stringify(origins);
  } catch {
    expectSafe(false, 'Persisted browser origins must be serializable.');
    return;
  }
  const containsAccessToken = serializedOrigins.includes(accessToken);
  expectSafe(!containsAccessToken, 'Persisted browser origins must not contain the access JWT.');

  const stored = storedRefresh(origins, origin);
  expectSafe(stored !== undefined, 'Refresh credential storage must be present after login.');

  let parsed: unknown;
  try {
    parsed = JSON.parse(stored!.value) as unknown;
  } catch {
    expectSafe(false, 'Refresh credential storage must be valid JSON.');
    return;
  }

  const isObject = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
  expectSafe(isObject, 'Refresh credential storage must be a JSON object.');
  const record = parsed as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  expectSafe(
    keys.length === 2 && keys[0] === 'refreshExpiresAt' && keys[1] === 'refreshToken',
    'Refresh credential storage must contain the exact refresh credential fields.',
  );
  expectSafe(
    typeof record.refreshToken === 'string' && record.refreshToken.length > 0,
    'Stored refresh credential must be a non-empty string.',
  );
  expectSafe(
    typeof record.refreshExpiresAt === 'string'
      && /^\d{4}-\d{2}-\d{2}T/.test(record.refreshExpiresAt)
      && Number.isFinite(Date.parse(record.refreshExpiresAt)),
    'Stored refresh expiry must be a valid ISO timestamp.',
  );
}

export function expectRefreshStorageValueCleared(value: string | null): void {
  expectSafe(value === null, 'Refresh credential storage must be cleared after logout.');
}

export function expectRefreshStorageCleared(origins: BrowserStorageOrigin[], origin: string): void {
  expectSafe(
    storedRefresh(origins, origin) === undefined,
    'Refresh credential storage must be absent after logout.',
  );
}

export function expectBearerWithoutCookie(headers: Record<string, string | undefined>): void {
  const authorization = headers.authorization ?? headers.Authorization;
  const cookie = headers.cookie ?? headers.Cookie;
  expectSafe(
    typeof authorization === 'string' && /^Bearer \S+$/.test(authorization),
    'Protected request must use Bearer authorization.',
  );
  expectSafe(cookie === undefined, 'Protected request must not send cookies.');
}
