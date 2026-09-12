// @vitest-environment jsdom
import {
  expectBearerWithoutCookie,
  expectNoStoredAuthCookies,
  expectRefreshOnlyStorage,
  expectRefreshStorageCleared,
  expectRefreshStorageValueCleared,
  type BrowserStorageOrigin,
} from '../../e2e/support/credential-safe-assertions';

const origin = 'https://kb.example.test';
const storageKey = 'dontskb:auth:refresh:v1';
const accessSentinel = 'ACCESS.JWT.SENTINEL';
const refreshSentinel = 'REFRESH_CREDENTIAL_SENTINEL';
const cookieSentinel = 'COOKIE_CREDENTIAL_SENTINEL';

function validOrigins(): BrowserStorageOrigin[] {
  return [
    {
      origin,
      localStorage: [
        {
          name: storageKey,
          value: JSON.stringify({
            refreshToken: 'valid-refresh-value',
            refreshExpiresAt: '2026-10-06T12:34:56.000Z',
          }),
        },
      ],
    },
  ];
}

function failureMessage(run: () => void): string {
  try {
    run();
  } catch (error) {
    if (error instanceof Error) return error.message;
    throw new Error('Credential-safe assertion threw a non-Error value.');
  }
  throw new Error('Expected credential-safe assertion to fail.');
}

function expectSafeFailure(run: () => void, sentinels: string[]): string {
  const message = failureMessage(run);
  expect(sentinels.every(sentinel => !message.includes(sentinel))).toBe(true);
  return message;
}

describe('credential-safe Playwright assertions', () => {
  it('accepts valid refresh-only state and Bearer requests without cookies', () => {
    const origins = validOrigins();

    expectNoStoredAuthCookies([]);
    expectRefreshOnlyStorage(origins, origin, accessSentinel);
    expectBearerWithoutCookie({ authorization: 'Bearer access-token' });
    expectRefreshStorageValueCleared(null);
    expectRefreshStorageCleared([{ origin, localStorage: [] }], origin);
  });

  const redactionCases: Array<[string, () => void, string[], string]> = [
    [
      'redacts an extra persisted access credential from failure diagnostics',
      () => {
        const origins = validOrigins();
        origins[0]!.localStorage[0]!.value = JSON.stringify({
          refreshToken: refreshSentinel,
          refreshExpiresAt: '2026-10-06T12:34:56.000Z',
          accessToken: accessSentinel,
        });
        expectRefreshOnlyStorage(origins, origin, 'different-access-token');
      },
      [accessSentinel, refreshSentinel],
      'exact refresh credential fields',
    ],
    [
      'redacts an access JWT found anywhere in persisted origins',
      () => {
        const origins = validOrigins();
        origins[0]!.origin = `${origin}/${accessSentinel}`;
        expectRefreshOnlyStorage(origins, origin, accessSentinel);
      },
      [accessSentinel, refreshSentinel],
      'must not contain the access JWT',
    ],
    [
      'redacts a refresh credential when logout storage was not cleared',
      () => expectRefreshStorageValueCleared(refreshSentinel),
      [refreshSentinel],
      'must be cleared after logout',
    ],
    [
      'redacts malformed refresh storage instead of exposing a parse error value',
      () => {
        const origins = validOrigins();
        origins[0]!.localStorage[0]!.value = `{"refreshToken":"${refreshSentinel}`;
        expectRefreshOnlyStorage(origins, origin, accessSentinel);
      },
      [accessSentinel, refreshSentinel],
      'must be valid JSON',
    ],
    [
      'redacts stored cookies from zero-cookie failures',
      () => expectNoStoredAuthCookies([{ name: 'session', value: cookieSentinel }]),
      [cookieSentinel],
      'must not contain cookies',
    ],
    [
      'redacts a malformed Authorization header from Bearer request failures',
      () => expectBearerWithoutCookie({ authorization: accessSentinel }),
      [accessSentinel, cookieSentinel],
      'must use Bearer authorization',
    ],
    [
      'redacts a Cookie header from Bearer request failures',
      () => expectBearerWithoutCookie({ authorization: 'Bearer access-token', cookie: cookieSentinel }),
      [accessSentinel, cookieSentinel],
      'must not send cookies',
    ],
    [
      'redacts refresh credentials found in an uncleared origins snapshot',
      () => {
        const origins = validOrigins();
        origins[0]!.localStorage[0]!.value = JSON.stringify({
          refreshToken: refreshSentinel,
          refreshExpiresAt: '2026-10-06T12:34:56.000Z',
        });
        expectRefreshStorageCleared(origins, origin);
      },
      [refreshSentinel],
      'must be absent after logout',
    ],
  ];

  it.each(redactionCases)('%s', (_name, run, sentinels, fragment) => {
    const message = expectSafeFailure(run, sentinels);
    expect(message).toContain(fragment);
  });
});
