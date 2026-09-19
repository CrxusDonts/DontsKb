import { describe, expect, it, vi } from 'vitest';
import { createAuthSession } from '../../../../src/features/auth/auth-session';
import { createAuthenticatedFetch } from '../../../../src/features/auth/authenticated-fetch';

const key = 'dontskb:auth:refresh:v1';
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
  const queues = new Map<string, Promise<void>>();
  const lock = async <T>(run: () => Promise<T>, scope = 'refresh'): Promise<T> => {
    const previous = queues.get(scope) ?? Promise.resolve();
    let release = () => {};
    queues.set(
      scope,
      new Promise<void>(resolve => {
        release = resolve;
      }),
    );
    await previous;
    try {
      return await run();
    } finally {
      release();
    }
  };
  let refreshes = 0;
  let currentRefresh = '';
  let now = Date.parse('2026-09-06T00:00:00Z');
  let networkFailure = false;
  let status = 200;
  const requests: Request[] = [];
  const pair = () => ({
    tokenType: 'Bearer',
    accessToken: `access-${refreshes}`,
    expiresIn: 900,
    refreshToken: (currentRefresh = `refresh-${refreshes}`),
    refreshExpiresAt: '2026-10-06T00:00:00Z',
  });
  const transport: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    requests.push(request.clone());
    if (networkFailure) throw new TypeError('offline');
    if (request.url.endsWith('/login')) return Response.json(pair());
    if (request.url.endsWith('/refresh')) {
      if (request.headers.get('Authorization') !== `Bearer ${currentRefresh}`)
        return new Response(null, { status: 401 });
      refreshes++;
      return Response.json(pair());
    }
    if (request.url.endsWith('/logout')) return new Response(null, { status: 204 });
    return new Response(await request.text(), { status });
  };
  const dependencies = { storage, lock, fetch: transport, now: () => now, apiOrigin: 'https://kb.test' };
  return {
    storage,
    dependencies,
    requests,
    refreshes: () => refreshes,
    fail: () => {
      networkFailure = true;
    },
    status: (value: number) => {
      status = value;
    },
    expire: () => {
      now += 900_000;
    },
  };
}

describe('persistent authentication', () => {
  it('restores a new manager without storing an access JWT or using cookies', async () => {
    const f = fixture();
    await createAuthSession(f.dependencies).signIn('owner@example.test', 'password');
    expect(await createAuthSession(f.dependencies).hasSession()).toBe(true);
    expect(JSON.parse(f.storage.getItem(key)!)).toEqual({
      refreshToken: 'refresh-1',
      refreshExpiresAt: '2026-10-06T00:00:00Z',
      sessionId: expect.any(String),
    });
    expect(f.requests.every(request => request.credentials === 'omit')).toBe(true);
  });
  it('singleflights one page and serializes rotation across two pages with reread inside lock', async () => {
    const f = fixture();
    await createAuthSession(f.dependencies).signIn('owner@example.test', 'password');
    const a = createAuthSession(f.dependencies);
    const b = createAuthSession(f.dependencies);
    expect(await Promise.all([a.hasSession(), a.hasSession(), b.hasSession(), b.hasSession()])).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(f.refreshes()).toBe(2);
    expect(await a.hasSession()).toBe(true);
  });
  it('keeps refresh credentials on network failure and rejects unsupported locks explicitly', async () => {
    const f = fixture();
    await createAuthSession(f.dependencies).signIn('owner@example.test', 'password');
    const saved = f.storage.getItem(key);
    f.fail();
    await expect(createAuthSession(f.dependencies).hasSession()).rejects.toThrow();
    expect(f.storage.getItem(key)).toBe(saved);
    await expect(createAuthSession({ ...f.dependencies, lock: undefined }).hasSession()).rejects.toThrow(
      /无法安全协调登录状态/,
    );
    expect(
      (await createAuthSession({ ...f.dependencies, lock: undefined }).signIn('owner@example.test', 'password')).error,
    ).toMatch(/无法安全协调登录状态/);
  });
  it('does not resurrect from refresh response arriving after logout', async () => {
    const f = fixture();
    await createAuthSession(f.dependencies).signIn('owner@example.test', 'password');
    let release = () => {};
    let started = () => {};
    const entered = new Promise<void>(resolve => {
      started = resolve;
    });
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const session = createAuthSession({
      ...f.dependencies,
      fetch: async (input, init) => {
        const response = await f.dependencies.fetch(input, init);
        if (String(input).endsWith('/refresh')) {
          started();
          await gate;
        }
        return response;
      },
    });
    const restoring = session.hasSession();
    await entered;
    const logout = session.logout();
    expect(await logout).toEqual({ remoteRevoked: true });
    expect(await session.getAccessToken()).toBeNull();
    release();
    expect(await restoring).toBe(false);
    expect(f.storage.getItem(key)).toBeNull();
    expect(await session.hasSession()).toBe(false);
  });
  it('reports local-only logout on network failure and removes credentials', async () => {
    const f = fixture();
    const session = createAuthSession(f.dependencies);
    await session.signIn('owner@example.test', 'password');
    f.fail();
    expect(await session.logout()).toEqual({ remoteRevoked: false });
    expect(f.storage.getItem(key)).toBeNull();
  });
  it('fences late login completion after logout and keeps another newer stored login intact', async () => {
    const f = fixture();
    let release = () => {};
    let started = () => {};
    const entered = new Promise<void>(resolve => {
      started = resolve;
    });
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const session = createAuthSession({
      ...f.dependencies,
      fetch: async (input, init) => {
        const response = await f.dependencies.fetch(input, init);
        if (String(input).endsWith('/login')) {
          started();
          await gate;
        }
        return response;
      },
    });
    const signingIn = session.signIn('owner@example.test', 'password');
    await entered;
    await session.logout();
    f.storage.setItem(key, JSON.stringify({ refreshToken: 'newer-login', refreshExpiresAt: '2026-10-06T00:00:00Z' }));
    session.handleStorageChange();
    release();
    expect((await signingIn).error).not.toBeNull();
    expect(JSON.parse(f.storage.getItem(key)!).refreshToken).toBe('newer-login');
  });
  it('expires persisted sessions and clears an explicit rejected refresh but preserves credentials on 5xx', async () => {
    const f = fixture();
    const session = createAuthSession(f.dependencies);
    await session.signIn('owner@example.test', 'password');
    f.expire();
    expect(await session.hasSession()).toBe(true);
    expect(f.refreshes()).toBe(1);
    const saved = f.storage.getItem(key);
    const unavailable = createAuthSession({
      ...f.dependencies,
      fetch: async () => new Response(null, { status: 503 }),
    });
    await expect(unavailable.hasSession()).rejects.toThrow();
    expect(f.storage.getItem(key)).toBe(saved);
    f.storage.setItem(key, JSON.stringify({ refreshToken: 'invalid', refreshExpiresAt: '2026-10-06T00:00:00Z' }));
    expect(await createAuthSession(f.dependencies).hasSession()).toBe(false);
    expect(f.storage.getItem(key)).toBeNull();
    f.storage.setItem(key, JSON.stringify({ refreshToken: 'expired', refreshExpiresAt: '2026-09-05T00:00:00Z' }));
    expect(await createAuthSession(f.dependencies).hasSession()).toBe(false);
    expect(f.storage.getItem(key)).toBeNull();
  });
  it('clears cached access after cross-tab logout without removing a later login on delayed notification', async () => {
    const f = fixture();
    const a = createAuthSession(f.dependencies);
    await a.signIn('owner@example.test', 'password');
    const b = createAuthSession(f.dependencies);
    await b.hasSession();
    await a.logout();
    b.handleStorageChange();
    expect(await b.getAccessToken()).toBeNull();
    await a.signIn('owner@example.test', 'password');
    const saved = f.storage.getItem(key);
    b.handleStorageChange();
    expect(f.storage.getItem(key)).toBe(saved);
    expect(await b.hasSession()).toBe(false);
    expect(await createAuthSession(f.dependencies).hasSession()).toBe(true);
  });
  it('fences private requests and old access when another tab directly replaces the login', async () => {
    const f = fixture();
    const a = createAuthSession(f.dependencies);
    await a.signIn('a@example.test', 'password');
    const events: string[] = [];
    a.subscribe(event => events.push(event));
    const send = createAuthenticatedFetch({
      session: a,
      apiOrigin: 'https://kb.test',
      fetch: async () => new Response(new ReadableStream()),
    });
    const response = await send('/api/v1/documents');
    const b = createAuthSession(f.dependencies);
    await b.signIn('b@example.test', 'password');
    a.handleStorageChange();
    expect(events).toContain('signed-out');
    await expect(response.text()).rejects.toMatchObject({ name: 'AbortError' });
    expect(await a.getAccessToken()).toBeNull();
    expect(await b.getAccessToken()).not.toBeNull();
  });
  it('detects replacement before serving cached access even when the storage event is delayed', async () => {
    const f = fixture();
    const a = createAuthSession(f.dependencies);
    await a.signIn('a@example.test', 'password');
    await createAuthSession(f.dependencies).signIn('b@example.test', 'password');
    expect(await a.getAccessToken()).toBeNull();
  });
  it('preserves the stable login boundary during ordinary refresh rotation', async () => {
    const f = fixture();
    const a = createAuthSession(f.dependencies);
    await a.signIn('a@example.test', 'password');
    const original = JSON.parse(f.storage.getItem(key)!);
    const events: string[] = [];
    a.subscribe(event => events.push(event));
    const b = createAuthSession(f.dependencies);
    await b.hasSession();
    a.handleStorageChange();
    expect(events).not.toContain('signed-out');
    expect(JSON.parse(f.storage.getItem(key)!).sessionId).toBe(original.sessionId);
    expect(original.sessionId).toEqual(expect.any(String));
    expect(await a.getAccessToken()).toBe('access-0');
  });
  it.each(['concurrent', 'delayed-event'] as const)(
    'migrates a legacy credential without signing out either new tab (%s)',
    async timing => {
      const f = fixture();
      await createAuthSession(f.dependencies).signIn('a@example.test', 'password');
      const { sessionId: _sessionId, ...legacy } = JSON.parse(f.storage.getItem(key)!);
      f.storage.setItem(key, JSON.stringify(legacy));
      const a = createAuthSession(f.dependencies);
      const b = createAuthSession(f.dependencies);
      const events: string[] = [];
      a.subscribe(event => events.push(event));
      b.subscribe(event => events.push(event));
      if (timing === 'concurrent') {
        expect(await Promise.all([a.hasSession(), b.hasSession()])).toEqual([true, true]);
      } else {
        expect(await a.hasSession()).toBe(true);
        const migrated = JSON.parse(f.storage.getItem(key)!);
        expect(migrated.refreshToken).not.toBe(legacy.refreshToken);
        b.handleStorageChange();
        expect(await b.hasSession()).toBe(true);
      }
      a.handleStorageChange();
      b.handleStorageChange();
      expect(await a.hasSession()).toBe(true);
      expect(await b.hasSession()).toBe(true);
      expect(events).not.toContain('signed-out');
      expect(f.refreshes()).toBe(2);
      expect(JSON.parse(f.storage.getItem(key)!).sessionId).toEqual(expect.any(String));
    },
  );
  it('never treats an explicit replacement login as migration of an observed legacy session', async () => {
    const f = fixture();
    await createAuthSession(f.dependencies).signIn('a@example.test', 'password');
    const { sessionId: _sessionId, ...legacy } = JSON.parse(f.storage.getItem(key)!);
    f.storage.setItem(key, JSON.stringify(legacy));
    const a = createAuthSession(f.dependencies);
    const events: string[] = [];
    a.subscribe(event => events.push(event));
    const b = createAuthSession(f.dependencies);
    await b.signIn('b@example.test', 'password');
    // The fixture deliberately returns the same opaque token for both logins;
    // only a verified migration boundary may bypass the account-switch fence.
    expect(JSON.parse(f.storage.getItem(key)!).refreshToken).toBe(legacy.refreshToken);
    a.handleStorageChange();
    expect(await a.getAccessToken()).toBeNull();
    expect(events).toContain('signed-out');
    expect(await b.hasSession()).toBe(true);
  });
  it('does not return a replacement account to a token request waiting for legacy migration', async () => {
    const f = fixture();
    await createAuthSession(f.dependencies).signIn('a@example.test', 'password');
    const { sessionId: _sessionId, ...legacy } = JSON.parse(f.storage.getItem(key)!);
    f.storage.setItem(key, JSON.stringify(legacy));
    const session = createAuthSession(f.dependencies);
    const pending = session.getAccessToken();
    expect((await session.signIn('b@example.test', 'password')).error).toBeNull();
    expect(await pending).toBeNull();
    expect(await session.hasSession()).toBe(true);
    expect(session.createSessionGuard()()).toBe(true);
  });
  it('serializes logout storage removal before a newer login commit without waiting on network locks', async () => {
    const f = fixture();
    const a = createAuthSession(f.dependencies);
    const b = createAuthSession(f.dependencies);
    await a.signIn('owner@example.test', 'password');
    const saved = f.storage.getItem(key);
    let release = () => {};
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const storageBusy = f.dependencies.lock(async () => {
      await gate;
    }, 'storage');
    const loggingOut = a.logout();
    const loggingIn = b.signIn('owner@example.test', 'password');
    expect(await a.getAccessToken()).toBeNull();
    expect(f.storage.getItem(key)).toBe(saved);
    release();
    await storageBusy;
    expect(await loggingOut).toEqual({ remoteRevoked: true });
    expect((await loggingIn).error).toBeNull();
    expect(f.storage.getItem(key)).not.toBeNull();
    expect(await b.hasSession()).toBe(true);
  });
});

describe('asynchronous refresh persistence', () => {
  function persistence() {
    let release = () => {};
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    let entered = false;
    let durable: string | null = null;
    const persistRefresh = async (value: string | null) => {
      entered = true;
      await gate;
      durable = value;
    };
    return { persistRefresh, release, entered: () => entered, durable: () => durable };
  }

  it.each([false, true])(
    'publishes storage and the login boundary in one turn (async persistence: %s)',
    async persistent => {
      const f = fixture();
      let validBoundary: boolean | undefined;
      const session = createAuthSession({
        ...f.dependencies,
        ...(persistent ? { persistRefresh: async () => {} } : {}),
        storage: {
          ...f.storage,
          setItem: (key, value) => {
            f.storage.setItem(key, value);
            queueMicrotask(() => {
              validBoundary = session.createSessionGuard()();
            });
          },
        },
      });
      expect(await session.signIn('owner@example.test', 'password')).toEqual({ error: null });
      expect(validBoundary).toBe(true);
      expect(await session.getAccessToken()).toBe('access-0');
    },
  );

  it.each(['login', 'refresh'] as const)(
    'waits for durable %s before publishing credentials or access',
    async operation => {
      const f = fixture();
      if (operation === 'refresh') await createAuthSession(f.dependencies).signIn('owner@example.test', 'password');
      const previous = f.storage.getItem(key);
      const disk = persistence();
      const session = createAuthSession({ ...f.dependencies, persistRefresh: disk.persistRefresh });
      const events: string[] = [];
      session.subscribe(event => events.push(event));
      let finished = false;
      const pending = (
        operation === 'login' ? session.signIn('owner@example.test', 'password') : session.getAccessToken()
      ).finally(() => {
        finished = true;
      });
      await vi.waitFor(() => expect(disk.entered()).toBe(true));
      expect(finished).toBe(false);
      expect(f.storage.getItem(key)).toBe(previous);
      expect(events).toEqual([]);
      disk.release();
      await pending;
      expect(events).toContain('signed-in');
      expect(f.storage.getItem(key)).toBe(disk.durable());
      expect(await session.getAccessToken()).toBe(operation === 'login' ? 'access-0' : 'access-1');
    },
  );

  it.each(['login', 'refresh'] as const)(
    'keeps old credentials and denies new access when durable %s fails',
    async operation => {
      const f = fixture();
      await createAuthSession(f.dependencies).signIn('owner@example.test', 'password');
      const previous = f.storage.getItem(key);
      const session = createAuthSession({
        ...f.dependencies,
        persistRefresh: async () => {
          throw new Error('keychain unavailable');
        },
      });
      const events: string[] = [];
      session.subscribe(event => events.push(event));
      await expect(
        operation === 'login' ? session.signIn('next@example.test', 'password') : session.getAccessToken(),
      ).rejects.toThrow('keychain unavailable');
      expect(f.storage.getItem(key)).toBe(previous);
      expect(events).toEqual([]);
      await expect(session.getAccessToken()).rejects.toThrow();
    },
  );

  it('fences access immediately but waits for durable removal before logout succeeds', async () => {
    const f = fixture();
    await createAuthSession(f.dependencies).signIn('owner@example.test', 'password');
    const previous = f.storage.getItem(key);
    const disk = persistence();
    const session = createAuthSession({ ...f.dependencies, persistRefresh: disk.persistRefresh });
    let finished = false;
    const pending = session.logout().finally(() => {
      finished = true;
    });
    expect(await session.getAccessToken()).toBeNull();
    await vi.waitFor(() => expect(disk.entered()).toBe(true));
    expect(finished).toBe(false);
    expect(f.storage.getItem(key)).toBe(previous);
    disk.release();
    expect(await pending).toEqual({ remoteRevoked: true });
    expect(f.storage.getItem(key)).toBeNull();
    expect(disk.durable()).toBeNull();
  });

  it('rejects failed logout removal while keeping the request fence and stored credential', async () => {
    const f = fixture();
    await createAuthSession(f.dependencies).signIn('owner@example.test', 'password');
    const previous = f.storage.getItem(key);
    const session = createAuthSession({
      ...f.dependencies,
      persistRefresh: async () => {
        throw new Error('keychain unavailable');
      },
    });
    await expect(session.logout()).rejects.toThrow('keychain unavailable');
    expect(f.storage.getItem(key)).toBe(previous);
    expect(await session.getAccessToken()).toBeNull();
  });

  it.each(['login', 'refresh'] as const)(
    'does not resurrect access when logout interrupts durable %s',
    async operation => {
      const f = fixture();
      if (operation === 'refresh') await createAuthSession(f.dependencies).signIn('owner@example.test', 'password');
      const disk = persistence();
      const session = createAuthSession({ ...f.dependencies, persistRefresh: disk.persistRefresh });
      const events: string[] = [];
      session.subscribe(event => events.push(event));
      const pending =
        operation === 'login' ? session.signIn('owner@example.test', 'password') : session.getAccessToken();
      await vi.waitFor(() => expect(disk.entered()).toBe(true));
      const loggingOut = session.logout();
      expect(await session.getAccessToken()).toBeNull();
      disk.release();
      const result = await pending;
      if (operation === 'login') expect(result).toMatchObject({ error: expect.any(String) });
      else expect(result).toBeNull();
      expect(await loggingOut).toEqual({ remoteRevoked: true });
      expect(events).not.toContain('signed-in');
      expect(await session.getAccessToken()).toBeNull();
      expect(f.storage.getItem(key)).toBeNull();
      expect(disk.durable()).toBeNull();
    },
  );
});

describe('authenticated request transport', () => {
  it.each(['initial', 'replay'] as const)(
    'cancels the %s response body when logout happens after headers',
    async phase => {
      const f = fixture();
      const session = createAuthSession(f.dependencies);
      await session.signIn('owner@example.test', 'password');
      let sent = 0;
      let cancelled = false;
      let networkSignal: AbortSignal | undefined;
      const send = createAuthenticatedFetch({
        session,
        apiOrigin: 'https://kb.test',
        fetch: async (input, init) => {
          networkSignal = new Request(input, init).signal;
          if (++sent === 1 && phase === 'replay') return new Response('discarded', { status: 401 });
          return new Response(
            new ReadableStream<Uint8Array>({
              cancel() {
                cancelled = true;
              },
            }),
          );
        },
      });
      const response = await send('/api/v1/documents');
      const body = response.text();
      const rejected = expect(body).rejects.toMatchObject({ name: 'AbortError' });
      await session.logout();
      expect(networkSignal?.aborted).toBe(true);
      await rejected;
      expect(cancelled).toBe(true);
    },
  );

  it.each(['initial', 'replay'] as const)('cancels the %s body on caller abort after headers', async phase => {
    const f = fixture();
    const session = createAuthSession(f.dependencies);
    await session.signIn('owner@example.test', 'password');
    let sent = 0;
    let cancelled = false;
    const send = createAuthenticatedFetch({
      session,
      apiOrigin: 'https://kb.test',
      fetch: async () => {
        if (++sent === 1 && phase === 'replay') return new Response(null, { status: 401 });
        return new Response(
          new ReadableStream<Uint8Array>({
            cancel() {
              cancelled = true;
            },
          }),
        );
      },
    });
    const controller = new AbortController();
    const response = await send('/api/v1/documents', { signal: controller.signal });
    const rejected = expect(response.json()).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await rejected;
    expect(cancelled).toBe(true);
  });

  it.each([204, 205, 304])('accepts native %s responses exposing an empty stream', async status => {
    const f = fixture();
    const session = createAuthSession(f.dependencies);
    await session.signIn('owner@example.test', 'password');
    let listeners = 0;
    const measuredSession = {
      ...session,
      subscribe: (listener: Parameters<typeof session.subscribe>[0]) => {
        listeners++;
        const stop = session.subscribe(listener);
        return () => {
          listeners--;
          stop();
        };
      },
    };
    // Chromium exposes a stream on native no-content responses even though a
    // constructed Response must have a null body for these status codes.
    const native = new Response(
      new ReadableStream({
        start(controller) {
          controller.close();
        },
      }),
    );
    Object.defineProperty(native, 'status', { value: status });
    const send = createAuthenticatedFetch({
      session: measuredSession,
      apiOrigin: 'https://kb.test',
      fetch: async () => native,
    });
    const response = await send('/api/v1/documents/id/favorite', { method: 'PUT' });
    expect(response.status).toBe(status);
    expect(await response.text()).toBe('');
    expect(listeners).toBe(0);
  });

  it.each(['complete', 'error', 'cancel', 'empty', 'closed-unread'] as const)(
    'releases the body-lifetime logout listener after %s',
    async ending => {
      const f = fixture();
      const session = createAuthSession(f.dependencies);
      await session.signIn('owner@example.test', 'password');
      let listeners = 0;
      const measuredSession = {
        ...session,
        subscribe: (listener: Parameters<typeof session.subscribe>[0]) => {
          listeners++;
          const stop = session.subscribe(listener);
          return () => {
            listeners--;
            stop();
          };
        },
      };
      let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
      const send = createAuthenticatedFetch({
        session: measuredSession,
        apiOrigin: 'https://kb.test',
        fetch: async () =>
          ending === 'empty'
            ? new Response(null, { status: 204 })
            : new Response(
                new ReadableStream<Uint8Array>({
                  start(controller) {
                    stream = controller;
                    if (ending === 'closed-unread') controller.close();
                  },
                }),
              ),
      });
      const response = await send('/api/v1/documents');
      if (ending !== 'empty' && ending !== 'closed-unread') expect(listeners).toBe(1);
      if (ending === 'complete') {
        stream!.enqueue(new TextEncoder().encode('private document'));
        stream!.close();
        expect(await response.text()).toBe('private document');
      } else if (ending === 'error') {
        const rejected = expect(response.text()).rejects.toThrow('body failed');
        stream!.error(new Error('body failed'));
        await rejected;
      } else if (ending === 'cancel') {
        await response.body!.cancel();
      }
      expect(listeners).toBe(0);
    },
  );

  it('cancels a discarded 401 body and removes its logout listener when refresh fails', async () => {
    const f = fixture();
    const session = createAuthSession(f.dependencies);
    await session.signIn('owner@example.test', 'password');
    let listeners = 0;
    let cancelled = false;
    const send = createAuthenticatedFetch({
      apiOrigin: 'https://kb.test',
      session: {
        ...session,
        subscribe: listener => {
          listeners++;
          const stop = session.subscribe(listener);
          return () => {
            listeners--;
            stop();
          };
        },
      },
      fetch: async () => {
        f.fail();
        return new Response(
          new ReadableStream({
            cancel() {
              cancelled = true;
            },
          }),
          { status: 401 },
        );
      },
    });
    await expect(send('/api/v1/documents')).rejects.toThrow('offline');
    expect(cancelled).toBe(true);
    expect(listeners).toBe(0);
  });

  it('cancels discarded 401 streams before replay and preserves final response metadata and clone behavior', async () => {
    const f = fixture();
    const session = createAuthSession(f.dependencies);
    await session.signIn('owner@example.test', 'password');
    let sent = 0;
    let discarded = false;
    const send = createAuthenticatedFetch({
      session,
      apiOrigin: 'https://kb.test',
      fetch: async () => {
        if (++sent === 1)
          return new Response(
            new ReadableStream({
              cancel() {
                discarded = true;
              },
            }),
            { status: 401 },
          );
        expect(discarded).toBe(true);
        const response = new Response('exact bytes', {
          status: 206,
          statusText: 'Partial Content',
          headers: { 'X-Content': 'present' },
        });
        Object.defineProperties(response, {
          url: { value: 'https://kb.test/api/v1/documents' },
          type: { value: 'basic' },
          redirected: { value: false },
        });
        return response;
      },
    });
    const response = await send('/api/v1/documents');
    expect(response).toBeInstanceOf(Response);
    expect(response.status).toBe(206);
    expect(response.statusText).toBe('Partial Content');
    expect(response.headers.get('X-Content')).toBe('present');
    expect(response.url).toBe('https://kb.test/api/v1/documents');
    expect(response.type).toBe('basic');
    expect(response.redirected).toBe(false);
    expect(response.bodyUsed).toBe(false);
    const clone = response.clone();
    expect(clone.url).toBe(response.url);
    expect(clone.type).toBe(response.type);
    expect(await response.text()).toBe('exact bytes');
    expect(await clone.text()).toBe('exact bytes');
    expect(response.bodyUsed).toBe(true);
  });

  it('replays once after 401 preserving multipart bytes, headers and credentials policy', async () => {
    const f = fixture();
    const session = createAuthSession(f.dependencies);
    await session.signIn('owner@example.test', 'password');
    f.status(401);
    const send = createAuthenticatedFetch({ session, fetch: f.dependencies.fetch, apiOrigin: 'https://kb.test' });
    const body = new FormData();
    body.append('file', new File(['exact bytes'], 'notes.txt'));
    const response = await send('https://kb.test/api/v1/assets', {
      method: 'POST',
      body,
      headers: { 'X-Test': 'yes' },
    });
    expect(response.status).toBe(401);
    const writes = f.requests.filter(r => r.url.endsWith('/assets'));
    expect(writes).toHaveLength(2);
    expect(await writes[0]!.text()).toBe(await writes[1]!.text());
    expect(writes[1]!.headers.get('X-Test')).toBe('yes');
    expect(writes[1]!.headers.get('Authorization')).toBe('Bearer access-1');
    expect(f.refreshes()).toBe(1);
  });
  it.each([403, 500])('does not refresh for %i', async status => {
    const f = fixture();
    const session = createAuthSession(f.dependencies);
    await session.signIn('owner@example.test', 'password');
    f.status(status);
    const send = createAuthenticatedFetch({ session, fetch: f.dependencies.fetch, apiOrigin: 'https://kb.test' });
    expect((await send('https://kb.test/api/v1/documents')).status).toBe(status);
    expect(f.refreshes()).toBe(0);
  });
  it('never sends credentials to another origin and respects already aborted requests', async () => {
    const f = fixture();
    const session = createAuthSession(f.dependencies);
    await session.signIn('owner@example.test', 'password');
    const send = createAuthenticatedFetch({ session, fetch: f.dependencies.fetch, apiOrigin: 'https://kb.test' });
    await send('https://foreign.test/api/v1/documents', {
      headers: { Authorization: 'Bearer secret' },
      credentials: 'include',
    });
    const foreign = f.requests.at(-1)!;
    expect(foreign.headers.has('Authorization')).toBe(false);
    expect(foreign.credentials).toBe('omit');
    const controller = new AbortController();
    controller.abort();
    await expect(send('https://kb.test/api/v1/documents', { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
  it('aborts promptly while awaiting shared refresh without cancelling the other waiting request', async () => {
    const f = fixture();
    await createAuthSession(f.dependencies).signIn('owner@example.test', 'password');
    let release = () => {};
    let started = () => {};
    const entered = new Promise<void>(resolve => {
      started = resolve;
    });
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const session = createAuthSession({
      ...f.dependencies,
      fetch: async (input, init) => {
        started();
        await gate;
        return f.dependencies.fetch(input, init);
      },
    });
    const send = createAuthenticatedFetch({ session, fetch: f.dependencies.fetch, apiOrigin: 'https://kb.test' });
    const controller = new AbortController();
    const aborted = send('/api/v1/documents', { signal: controller.signal });
    const unaffected = send('/api/v1/documents');
    await entered;
    controller.abort();
    await expect(aborted).rejects.toMatchObject({ name: 'AbortError' });
    release();
    expect((await unaffected).status).toBe(200);
    expect(f.refreshes()).toBe(1);
  });
  it('keeps replay abortable by logout until the replay response completes', async () => {
    const f = fixture();
    const session = createAuthSession(f.dependencies);
    await session.signIn('owner@example.test', 'password');
    let started = () => {};
    const entered = new Promise<void>(resolve => {
      started = resolve;
    });
    let sends = 0;
    const send = createAuthenticatedFetch({
      session,
      apiOrigin: 'https://kb.test',
      fetch: async (input, init) => {
        const request = new Request(input, init);
        if (++sends === 1) return new Response(null, { status: 401 });
        started();
        return new Promise<Response>((_resolve, reject) => {
          request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true });
        });
      },
    });
    const request = send('/api/v1/documents');
    await entered;
    await session.logout();
    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
  });
});
