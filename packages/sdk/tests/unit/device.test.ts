import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDontsKbClient } from '../../src/client.js';
import type { SessionRecord, SessionStore } from '../../src/session.js';

function store() {
  let record: SessionRecord | null = null;
  let tail = Promise.resolve();
  const shared: SessionStore & { current: () => SessionRecord | null } = {
    async read() {
      return record;
    },
    async write(value) {
      record = value;
    },
    async clear() {
      record = null;
    },
    withExclusiveLock(action) {
      const result = tail.then(action);
      tail = result.then(
        () => {},
        () => {},
      );
      return result;
    },
    current: () => record,
  };
  return shared;
}
const pair = (n: number) => ({
  tokenType: 'Bearer',
  accessToken: `access-${n}`,
  expiresIn: 900,
  refreshToken: `refresh-${n}`,
  refreshExpiresAt: '2099-01-01T00:00:00Z',
});
const identity = { userId: 'user', workspaceId: 'workspace' };
const grant = () => ({
  deviceCode: 'd'.repeat(43),
  userCode: 'ABCD-2345',
  verificationUri: 'https://kb.test/authorize-device',
  verificationUriComplete: 'https://kb.test/authorize-device?userCode=ABCD-2345',
  expiresIn: 600,
  interval: 5,
});
const problem = (code: string) =>
  Response.json({ type: 'about:blank', title: code, status: 400, code, detail: code }, { status: 400 });
let calls: Array<{ url: string; auth: string | null; body: unknown }> = [];
let tokenResponses: Array<() => Response | Promise<Response>> = [];
let tokenCalls = 0;

function deviceFetcher(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  calls.push({
    url,
    auth: new Headers(init?.headers).get('Authorization'),
    body: JSON.parse(String(init?.body ?? 'null')),
  });
  if (url.endsWith('/auth/device/authorize')) return Promise.resolve(Response.json(grant()));
  if (url.endsWith('/auth/device/token')) {
    tokenCalls += 1;
    const next = tokenResponses.shift();
    if (!next) return Promise.reject(new Error('unexpected extra token poll'));
    return Promise.resolve(next());
  }
  if (url.endsWith('/me')) return Promise.resolve(Response.json(identity));
  return Promise.reject(new Error(`unexpected ${url}`));
}
function client() {
  return createDontsKbClient({ baseUrl: 'https://kb.test', fetch: deviceFetcher, sessionStore: store() });
}

describe('device authorization client', () => {
  beforeEach(() => {
    calls = [];
    tokenResponses = [];
    tokenCalls = 0;
  });
  it('requests device authorization anonymously', async () => {
    const started = await client().auth.device.start('My Agent');
    expect(started).toMatchObject({ userCode: 'ABCD-2345', deviceCode: 'd'.repeat(43) });
    expect(calls[0]).toMatchObject({ auth: null, body: { displayName: 'My Agent' } });
  });
  it('rejects an out-of-range display name locally', async () => {
    await expect(client().auth.device.start('x'.repeat(101))).rejects.toMatchObject({ kind: 'invalid_input' });
    expect(calls).toHaveLength(0);
  });
  it('polls through pending and slow-down, then adopts the approved pair', async () => {
    vi.useFakeTimers();
    try {
      tokenResponses = [
        () => problem('AUTHORIZATION_PENDING'),
        () => problem('SLOW_DOWN'),
        () => Response.json(pair(3)),
      ];
      const attempts: number[] = [];
      const approval = client().auth.device.awaitApproval(grant(), {
        intervalMs: 1,
        onPoll: attempt => attempts.push(attempt),
      });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await approval).toEqual(identity);
      expect(tokenCalls).toBe(3);
      expect(attempts).toEqual([0, 1, 2]);
      const tokenCallsRecorded = calls.filter(call => call.url.endsWith('/auth/device/token'));
      expect(tokenCallsRecorded.map(call => call.auth)).toEqual([null, null, null]);
      expect(tokenCallsRecorded.at(-1)).toMatchObject({ body: { deviceCode: 'd'.repeat(43) } });
    } finally {
      vi.useRealTimers();
    }
  });
  it('persists the adopted session without storing the access token', async () => {
    tokenResponses = [() => Response.json(pair(4))];
    const shared = store();
    const session = createDontsKbClient({ baseUrl: 'https://kb.test', fetch: deviceFetcher, sessionStore: shared });
    await session.auth.device.awaitApproval(grant(), { intervalMs: 1 });
    const record = JSON.stringify(shared.current());
    expect(record).not.toContain('access-4');
    expect(record).toContain('"state":"active"');
    expect(session.auth.identity()).toEqual(identity);
  });
  it('surfaces denial without adopting anything', async () => {
    tokenResponses = [() => problem('ACCESS_DENIED')];
    const session = client();
    await expect(session.auth.device.awaitApproval(grant(), { intervalMs: 1 })).rejects.toMatchObject({
      code: 'ACCESS_DENIED',
    });
    expect(session.auth.identity()).toBeNull();
  });
  it('surfaces server-side consumption', async () => {
    tokenResponses = [() => problem('DEVICE_AUTHORIZATION_CONSUMED')];
    await expect(client().auth.device.awaitApproval(grant(), { intervalMs: 1 })).rejects.toMatchObject({
      code: 'DEVICE_AUTHORIZATION_CONSUMED',
    });
  });
  it('retries transient transport failures while waiting', async () => {
    tokenResponses = [
      () => {
        throw new TypeError('offline');
      },
      () => {
        throw new TypeError('offline');
      },
      () => Response.json(pair(5)),
    ];
    await expect(client().auth.device.awaitApproval(grant(), { intervalMs: 1 })).resolves.toEqual(identity);
    expect(tokenCalls).toBe(3);
  });
  it('gives up after repeated transport failures', async () => {
    tokenResponses = Array.from({ length: 5 }, () => () => {
      throw new TypeError('offline');
    });
    await expect(client().auth.device.awaitApproval(grant(), { intervalMs: 1 })).rejects.toMatchObject({
      kind: 'transport',
    });
    expect(tokenCalls).toBe(3);
  });
  it('stops polling a grant that expired locally', async () => {
    tokenResponses = [() => problem('AUTHORIZATION_PENDING')];
    await expect(
      client().auth.device.awaitApproval({ ...grant(), expiresIn: 0.001 }, { intervalMs: 1 }),
    ).rejects.toMatchObject({ code: 'EXPIRED_TOKEN' });
    expect(tokenCalls).toBe(1);
  });
  it('rejects a malformed grant shape', async () => {
    const fetcher: typeof fetch = async () => Response.json({ ...grant(), deviceCode: 'short' });
    const session = createDontsKbClient({ baseUrl: 'https://kb.test', fetch: fetcher, sessionStore: store() });
    await expect(session.auth.device.start('My Agent')).rejects.toMatchObject({ kind: 'transport' });
  });
});
