import { describe, expect, it, vi } from 'vitest';
import {
  createCaptureClient,
  type SessionRecord,
  type SessionAccessRecord,
  type SessionStore,
} from '../../src/browser.js';
function store() {
  let record: SessionRecord | null = null;
  let access: SessionAccessRecord | null = null;
  let tail = Promise.resolve();
  const value: SessionStore = {
    read: async () => record,
    write: async next => {
      record = next;
    },
    clear: async () => {
      record = null;
    },
    readAccess: async () => access,
    writeAccess: async next => {
      access = next;
    },
    clearAccess: async () => {
      access = null;
    },
    withExclusiveLock(action) {
      const result = tail.then(action);
      tail = result.then(
        () => {},
        () => {},
      );
      return result;
    },
  };
  return value;
}
const grant = {
  deviceCode: 'a'.repeat(43),
  userCode: 'ABCD-EFGH',
  verificationUri: 'https://kb.example/authorize-device',
  verificationUriComplete: 'https://kb.example/authorize-device?user_code=ABCD-EFGH',
  expiresIn: 600,
  interval: 5,
};
const pair = {
  accessToken: 'access-secret',
  refreshToken: 'refresh-secret',
  expiresIn: 900,
  refreshExpiresAt: '2099-01-01T00:00:00Z',
};
const identity = { userId: 'user', workspaceId: 'workspace' };
const response = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
describe('browser SDK session continuation', () => {
  it('performs one pending step without a loop then adopts approval and reuses volatile access after restart', async () => {
    const persisted = store();
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockResolvedValueOnce(response({ code: 'AUTHORIZATION_PENDING' }, 400));
    const first = createCaptureClient({ baseUrl: 'https://kb.example', sessionStore: persisted, fetch: fetcher });
    await expect(first.auth.device.pollOnce(grant)).rejects.toMatchObject({ code: 'AUTHORIZATION_PENDING' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    fetcher.mockResolvedValueOnce(response(pair)).mockResolvedValueOnce(response(identity));
    await first.auth.device.pollOnce(grant);
    expect(await persisted.readAccess?.()).toMatchObject({ token: pair.accessToken });
    fetcher.mockResolvedValueOnce(response(identity));
    const restarted = createCaptureClient({ baseUrl: 'https://kb.example', sessionStore: persisted, fetch: fetcher });
    await restarted.auth.me();
    expect(fetcher.mock.calls.map(call => String(call[0]))).not.toContain('https://kb.example/api/v1/auth/refresh');
    fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await restarted.auth.logout();
    expect(await persisted.read()).toBeNull();
    expect(await persisted.readAccess?.()).toBeNull();
  });
  it('does not use an access cache belonging to an older refresh credential', async () => {
    const persisted = store();
    await persisted.write({
      version: 1,
      origin: 'https://kb.example',
      state: 'active',
      identity,
      refreshToken: 'current',
      refreshExpiresAt: pair.refreshExpiresAt,
    });
    await persisted.writeAccess?.({ token: 'stale-access', until: Date.now() + 100000, refreshToken: 'old' });
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(pair))
      .mockResolvedValueOnce(response(identity));
    await createCaptureClient({ baseUrl: 'https://kb.example', sessionStore: persisted, fetch: fetcher }).auth.me();
    expect(String(fetcher.mock.calls[0]?.[0])).toContain('/refresh');
    expect(fetcher.mock.calls[0]?.[1]?.headers).toEqual({ Authorization: 'Bearer current' });
  });
  it('concurrent restarted clients refresh once under shared locks', async () => {
    const persisted = store();
    await persisted.write({
      version: 1,
      origin: 'https://kb.example',
      state: 'active',
      identity,
      refreshToken: 'current',
      refreshExpiresAt: pair.refreshExpiresAt,
    });
    const fetcher = vi.fn<typeof fetch>(async url => response(String(url).endsWith('/refresh') ? pair : identity));
    await Promise.all(
      [1, 2].map(() =>
        createCaptureClient({ baseUrl: 'https://kb.example', sessionStore: persisted, fetch: fetcher }).auth.me(),
      ),
    );
    expect(fetcher.mock.calls.filter(call => String(call[0]).endsWith('/refresh'))).toHaveLength(1);
  });
});

it('binds default native browser fetch to its global receiver for session and transport methods', async () => {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async function (this: unknown, input: RequestInfo | URL) {
    if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
    const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
    calls.push(path);
    if (path.endsWith('/device/token'))
      return Response.json({
        accessToken: 'fixture-access',
        refreshToken: 'fixture-refresh',
        expiresIn: 900,
        refreshExpiresAt: '2099-01-01T00:00:00Z',
      });
    if (path.endsWith('/auth/me')) return Response.json({ userId: 'u', workspaceId: 'w' });
    return Response.json({
      captureId: 'c',
      revision: 1,
      previewStatus: 'pending',
      duplicateUrl: false,
      webPath: '/captures/c',
    });
  });
  try {
    const client = createCaptureClient({ baseUrl: 'https://kb.example' });
    await client.auth.device.pollOnce({
      deviceCode: 'd'.repeat(43),
      userCode: 'ABCD-2345',
      verificationUri: 'https://kb.example/authorize-device',
      verificationUriComplete: 'https://kb.example/authorize-device?user_code=ABCD-2345',
      expiresIn: 600,
      interval: 5,
    });
    expect(
      await client.captures.create({ clientOperationId: crypto.randomUUID(), rawText: 'idea', source: 'extension' }),
    ).toMatchObject({ captureId: 'c' });
    expect(calls).toContain('/api/v1/auth/me');
    expect(calls).toContain('/api/v1/captures');
  } finally {
    vi.unstubAllGlobals();
  }
});
