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

  it('redacts an extra persisted access credential from failure diagnostics', () => {
    const origins = validOrigins();
    origins[0]!.localStorage[0]!.value = JSON.stringify({
      refreshToken: refreshSentinel,
      refreshExpiresAt: '2026-10-06T12:34:56.000Z',
      accessToken: accessSentinel,
    });

    const message = expectSafeFailure(
      () => expectRefreshOnlyStorage(origins, origin, 'different-access-token'),
      [accessSentinel, refreshSentinel],
    );
    expect(message).toContain('exact refresh credential fields');
  });

  it('redacts an access JWT found anywhere in persisted origins', () => {
    const origins = validOrigins();
    origins[0]!.origin = `${origin}/${accessSentinel}`;

    const message = expectSafeFailure(
      () => expectRefreshOnlyStorage(origins, origin, accessSentinel),
      [accessSentinel, refreshSentinel],
    );
    expect(message).toContain('must not contain the access JWT');
  });

  it('redacts a refresh credential when logout storage was not cleared', () => {
    const message = expectSafeFailure(() => expectRefreshStorageValueCleared(refreshSentinel), [refreshSentinel]);
    expect(message).toContain('must be cleared after logout');
  });

  it('redacts malformed refresh storage instead of exposing a parse error value', () => {
    const origins = validOrigins();
    origins[0]!.localStorage[0]!.value = `{"refreshToken":"${refreshSentinel}`;

    const message = expectSafeFailure(
      () => expectRefreshOnlyStorage(origins, origin, accessSentinel),
      [accessSentinel, refreshSentinel],
    );
    expect(message).toContain('must be valid JSON');
  });

  it('redacts stored cookies from zero-cookie failures', () => {
    const message = expectSafeFailure(
      () => expectNoStoredAuthCookies([{ name: 'session', value: cookieSentinel }]),
      [cookieSentinel],
    );
    expect(message).toContain('must not contain cookies');
  });

  it('redacts malformed Authorization and Cookie request headers', () => {
    const authorizationMessage = expectSafeFailure(
      () => expectBearerWithoutCookie({ authorization: accessSentinel }),
      [accessSentinel, cookieSentinel],
    );
    expect(authorizationMessage).toContain('must use Bearer authorization');

    const cookieMessage = expectSafeFailure(
      () =>
        expectBearerWithoutCookie({
          authorization: 'Bearer access-token',
          cookie: cookieSentinel,
        }),
      [accessSentinel, cookieSentinel],
    );
    expect(cookieMessage).toContain('must not send cookies');
  });

  it('redacts refresh credentials found in an uncleared origins snapshot', () => {
    const origins = validOrigins();
    origins[0]!.localStorage[0]!.value = JSON.stringify({
      refreshToken: refreshSentinel,
      refreshExpiresAt: '2026-10-06T12:34:56.000Z',
    });

    const message = expectSafeFailure(() => expectRefreshStorageCleared(origins, origin), [refreshSentinel]);
    expect(message).toContain('must be absent after logout');
  });
});
