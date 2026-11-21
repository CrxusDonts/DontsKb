import { describe, expect, it, vi } from 'vitest';
import { createAuthSession } from '../../../../src/features/auth/auth-session';
import { sessionStorageKey } from '../../../../src/features/auth/auth-storage';
import { createAuthenticatedFetch } from '../../../../src/features/auth/authenticated-fetch';

const origin = 'https://kb.test';
const key = sessionStorageKey(origin);
function deferred() {
  let release = () => {};
  const promise = new Promise<void>(resolve => {
    release = resolve;
  });
  return { promise, release };
}
function fixture() {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
  const tails = new Map<string, Promise<unknown>>();
  const lock = <T>(run: () => Promise<T>, scope = 'session') => {
    const pending = (tails.get(scope) ?? Promise.resolve()).then(run);
    tails.set(
      scope,
      pending.catch(() => {}),
    );
    return pending;
  };
  let sequence = 0;
  let now = Date.parse('2026-11-07T00:00:00Z');
  let offline = false;
  let status = 200;
  const requests: Request[] = [];
  const transport: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    requests.push(request.clone());
    if (offline) throw new TypeError('offline');
    if (request.url.endsWith('/login')) {
      const body = await request.json();
      sequence++;
      return Response.json({
        code: 'success',
        desc: '成功',
        data: {
          token: `opaque-${sequence}`,
          tokenType: 'Bearer',
          expiresAt: '2026-11-07T12:00:00Z',
          user: { id: body.username, username: body.username },
        },
      });
    }
    if (request.url.endsWith('/logout')) return Response.json({ code: 'success', desc: '成功', data: null });
    return Response.json(
      {
        code: status === 200 ? 'success' : 'unauthenticated',
        desc: '结果',
        data: status === 200 ? { id: 'alice', username: 'alice' } : null,
      },
      { status },
    );
  };
  return {
    data,
    storage,
    requests,
    dependencies: { apiOrigin: origin, storage, lock, fetch: transport, now: () => now },
    offline: () => {
      offline = true;
    },
    status: (value: number) => {
      status = value;
    },
    expire: () => {
      now += 43_200_001;
    },
  };
}

describe('opaque Bearer sessions', () => {
  it('logs in with username and restores only the new origin-scoped opaque session', async () => {
    const f = fixture();
    const session = createAuthSession(f.dependencies);
    expect(await session.signIn('alice', 'test-only')).toEqual({ error: null });
    expect(await f.requests[0]!.json()).toEqual({ username: 'alice', password: 'test-only' });
    expect(JSON.parse(f.data.get(key)!)).toMatchObject({
      protocol: 'opaque-bearer-v1',
      origin,
      token: 'opaque-1',
      user: { id: 'alice', username: 'alice' },
      sessionId: expect.any(String),
    });
    expect(await createAuthSession(f.dependencies).getAccessToken()).toBe('opaque-1');
    expect(f.requests).toHaveLength(1);
    expect(await createAuthSession({ ...f.dependencies, apiOrigin: 'https://other.test' }).hasSession()).toBe(false);
    expect(f.requests.every(request => request.credentials === 'omit' && request.redirect === 'error')).toBe(true);
  });
  it('never reads or adopts the old refresh namespace', async () => {
    const f = fixture();
    f.data.set('dontskb:auth:refresh:v1', JSON.stringify({ refreshToken: 'old', refreshExpiresAt: '2099-01-01' }));
    expect(await createAuthSession(f.dependencies).hasSession()).toBe(false);
    expect(f.requests).toHaveLength(0);
    expect(f.data.has('dontskb:auth:refresh:v1')).toBe(true);
  });
  it('publishes a login only after durable persistence and leaves storage unchanged on failure', async () => {
    const f = fixture();
    const entered = deferred();
    const gate = deferred();
    const session = createAuthSession({
      ...f.dependencies,
      persistSession: async () => {
        entered.release();
        await gate.promise;
      },
    });
    const events = vi.fn();
    session.subscribe(events);
    const signingIn = session.signIn('alice', 'test-only');
    await entered.promise;
    expect(f.data.has(key)).toBe(false);
    expect(events).not.toHaveBeenCalled();
    gate.release();
    await signingIn;
    expect(events).toHaveBeenCalledWith('signed-in');
    const before = f.data.get(key);
    const failed = createAuthSession({
      ...f.dependencies,
      persistSession: async () => {
        throw new Error('disk denied');
      },
    });
    await expect(failed.signIn('bob', 'test-only')).rejects.toThrow();
    expect(f.data.get(key)).toBe(before);
  });
  it('fences a pending login when logout starts and removes its delayed persistent write', async () => {
    const f = fixture();
    const entered = deferred();
    const gate = deferred();
    const session = createAuthSession({
      ...f.dependencies,
      persistSession: async value => {
        if (value !== null) {
          entered.release();
          await gate.promise;
        }
      },
    });
    const login = session.signIn('alice', 'test-only');
    await entered.promise;
    const logout = session.logout();
    expect(await session.getAccessToken()).toBeNull();
    gate.release();
    await login;
    await logout;
    expect(f.data.has(key)).toBe(false);
    expect(await session.hasSession()).toBe(false);
  });
  it('does not silently adopt another tab login and keeps account guards fenced', async () => {
    const f = fixture();
    await createAuthSession(f.dependencies).signIn('alice', 'test-only');
    const old = createAuthSession(f.dependencies);
    expect(await old.hasSession()).toBe(true);
    const guard = old.createSessionGuard();
    await createAuthSession(f.dependencies).signIn('bob', 'test-only');
    old.handleStorageChange();
    expect(guard()).toBe(false);
    expect(await old.getAccessToken()).toBeNull();
    expect(await createAuthSession(f.dependencies).getAccessToken()).toBe('opaque-2');
    await old.logout();
    expect(f.requests.at(-1)!.headers.get('Authorization')).toBe('Bearer opaque-1');
    expect(JSON.parse(f.data.get(key)!).user.id).toBe('bob');
  });
  it('expires without refresh requests and supports honest local-only logout', async () => {
    const f = fixture();
    const session = createAuthSession(f.dependencies);
    await session.signIn('alice', 'test-only');
    f.expire();
    expect(await session.hasSession()).toBe(false);
    expect(f.data.has(key)).toBe(false);
    expect(f.requests).toHaveLength(1);
    const active = fixture();
    const second = createAuthSession(active.dependencies);
    await second.signIn('alice', 'test-only');
    active.offline();
    expect(await second.logout()).toEqual({ remoteRevoked: false });
    expect(active.data.has(key)).toBe(false);
  });
  it('keeps private access blocked when persistent deletion fails and permits an explicit retry', async () => {
    const f = fixture();
    let reject = false;
    const session = createAuthSession({
      ...f.dependencies,
      persistSession: async value => {
        if (value === null && reject) throw new Error('disk');
      },
    });
    await session.signIn('alice', 'test-only');
    reject = true;
    await expect(session.logout()).rejects.toThrow('disk');
    expect(await session.getAccessToken()).toBeNull();
    reject = false;
    expect(await session.logout()).toEqual({ remoteRevoked: true });
    expect(f.data.has(key)).toBe(false);
  });
  it('revokes on 401 without refresh or retry and strips credentials outside the configured API', async () => {
    const f = fixture();
    const session = createAuthSession(f.dependencies);
    await session.signIn('alice', 'test-only');
    const fetch = createAuthenticatedFetch({ session, fetch: f.dependencies.fetch, apiOrigin: origin });
    await fetch('https://storage.test/file', { headers: { Authorization: 'private' } });
    expect(f.requests.at(-1)!.headers.has('Authorization')).toBe(false);
    f.status(401);
    expect((await fetch(`${origin}/api/v1/documents`)).status).toBe(401);
    expect(await session.getAccessToken()).toBeNull();
    expect(f.data.has(key)).toBe(false);
    expect(f.requests.filter(request => request.url.endsWith('/documents'))).toHaveLength(1);
    expect(f.requests.some(request => request.url.endsWith('/refresh'))).toBe(false);
  });
  it('aborts another private request on logout and never forwards cookies', async () => {
    const f = fixture();
    const session = createAuthSession(f.dependencies);
    await session.signIn('alice', 'test-only');
    let signal: AbortSignal | undefined;
    const transport: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      signal = request.signal;
      expect(request.headers.has('Cookie')).toBe(false);
      return new Response('private bytes');
    };
    const fetch = createAuthenticatedFetch({ session, fetch: transport, apiOrigin: origin });
    const response = await fetch(`${origin}/api/v1/documents`, { headers: { Cookie: 'forbidden' } });
    await session.logout();
    expect(signal?.aborted).toBe(true);
    await expect(response.text()).rejects.toThrow();
  });
  it('silently extends stored expiresAt when server returns X-Session-Expires-At without firing auth transitions', async () => {
    const f = fixture();
    const session = createAuthSession(f.dependencies);
    await session.signIn('alice', 'test-only');
    const before = JSON.parse(f.data.get(key)!);
    const events = vi.fn();
    session.subscribe(events);
    const renewedAt = '2026-12-07T00:00:00Z';
    const transport: typeof fetch = async () =>
      Response.json({ code: 'success', desc: '成功', data: [] }, { headers: { 'X-Session-Expires-At': renewedAt } });
    const authedFetch = createAuthenticatedFetch({ session, fetch: transport, apiOrigin: origin });
    expect((await authedFetch(`${origin}/api/v1/documents`)).status).toBe(200);
    await Promise.resolve();
    await Promise.resolve();
    const after = JSON.parse(f.data.get(key)!);
    expect(after.expiresAt).toBe(renewedAt);
    expect(after.token).toBe(before.token);
    expect(after.sessionId).toBe(before.sessionId);
    expect(events).not.toHaveBeenCalled();
    f.expire();
    expect(await session.getAccessToken()).toBe(before.token);
  });
});
