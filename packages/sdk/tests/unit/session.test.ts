import { describe, expect, it } from 'vitest';
import { SessionManager, type SessionRecord, type SessionStore } from '../../src/session.js';
function store(): SessionStore {
  let record: SessionRecord | null = null;
  let tail = Promise.resolve();
  return {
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
  };
}
const pair = (n: number) => ({
  tokenType: 'Bearer',
  accessToken: `access-${n}`,
  expiresIn: 900,
  refreshToken: `refresh-${n}`,
  refreshExpiresAt: '2099-01-01T00:00:00Z',
});
const identity = { userId: 'user', workspaceId: 'workspace' };
function setup(shared = store()) {
  let rotations = 0;
  const used: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/login')) return Response.json(pair(0));
    if (url.endsWith('/me')) return Response.json(identity);
    if (url.endsWith('/logout')) return new Response(null, { status: 204 });
    used.push(new Headers(init?.headers).get('Authorization')!);
    return Response.json(pair(++rotations));
  };
  return {
    shared,
    used,
    fetcher,
    make: () => new SessionManager('https://kb.test', fetcher, { timeoutMs: 1000, store: shared }),
  };
}
describe('session coordination', () => {
  it('serializes shared rotation and persists no access token', async () => {
    const s = setup();
    const a = s.make();
    await a.login({ email: 'e', password: 'secret' });
    const b = s.make();
    const c = s.make();
    await Promise.all([b.getAccessToken(), c.getAccessToken()]);
    expect(s.used).toEqual(['Bearer refresh-0', 'Bearer refresh-1']);
    expect(JSON.stringify(await s.shared.read())).not.toContain('access');
  });
  it('singleflights refresh and avoids refreshing a replaced rejected token', async () => {
    const s = setup();
    const a = s.make();
    await a.login({ email: 'e', password: 'p' });
    expect(await Promise.all([a.getAccessToken('access-0'), a.getAccessToken('access-0')])).toEqual([
      'access-1',
      'access-1',
    ]);
    expect(await a.getAccessToken('access-0')).toBe('access-1');
    expect(s.used).toHaveLength(1);
  });
  it('does not replay an ambiguous refresh', async () => {
    const s = setup();
    await s.make().login({ email: 'e', password: 'p' });
    let calls = 0;
    const a = new SessionManager(
      'https://kb.test',
      async () => {
        calls++;
        throw new Error('secret');
      },
      { timeoutMs: 1000, store: s.shared },
    );
    await expect(a.getAccessToken()).rejects.toMatchObject({ kind: 'session_recovery_required' });
    await expect(a.getAccessToken()).rejects.toMatchObject({ kind: 'session_recovery_required' });
    expect(calls).toBe(1);
    expect(await s.shared.read()).toMatchObject({ state: 'recovery_required' });
  });
  it('cancels a waiter without canceling shared rotation', async () => {
    const s = setup();
    await s.make().login({ email: 'e', password: 'p' });
    let finish!: (r: Response) => void;
    const a = new SessionManager(
      'https://kb.test',
      () =>
        new Promise(r => {
          finish = r;
        }),
      { timeoutMs: 1000, store: s.shared },
    );
    const controller = new AbortController();
    const first = a.getAccessToken(undefined, controller.signal);
    const second = a.getAccessToken();
    await new Promise(r => setTimeout(r, 0));
    controller.abort();
    await expect(first).rejects.toMatchObject({ kind: 'abort' });
    finish(Response.json(pair(1)));
    expect(await second).toBe('access-1');
  });
  it('does not resurrect a logged out session from a late response', async () => {
    const s = setup();
    await s.make().login({ email: 'e', password: 'p' });
    let finish!: (r: Response) => void;
    const a = new SessionManager(
      'https://kb.test',
      () =>
        new Promise(r => {
          finish = r;
        }),
      { timeoutMs: 1000, store: s.shared },
    );
    const refresh = a.getAccessToken();
    const failure = expect(refresh).rejects.toMatchObject({ kind: 'abort' });
    await new Promise(r => setTimeout(r, 0));
    const logout = a.logout();
    finish(Response.json(pair(1)));
    await failure;
    await logout;
    expect(a.identity()).toBeNull();
    expect(await s.shared.read()).toBeNull();
  });
  it('keeps a durable recovery marker when rotated credentials cannot be saved', async () => {
    const s = setup();
    await s.make().login({ email: 'e', password: 'p' });
    const original = s.shared.write;
    s.shared.write = async record => {
      if (record.state === 'active') throw new Error('private store path');
      await original(record);
    };
    const a = s.make();
    await expect(a.getAccessToken()).rejects.toMatchObject({ kind: 'session_recovery_required' });
    await expect(s.make().getAccessToken()).rejects.toMatchObject({ kind: 'session_recovery_required' });
    expect(s.used).toHaveLength(1);
  });
  it('rejects another origin without sending its refresh credential', async () => {
    const s = setup();
    await s.make().login({ email: 'e', password: 'p' });
    const a = new SessionManager('https://other.test', s.fetcher, { timeoutMs: 1000, store: s.shared });
    await expect(a.getAccessToken()).rejects.toMatchObject({ kind: 'session_required' });
    expect(s.used).toEqual([]);
  });
  it('reports server logout failure after local state is canceled and cleared', async () => {
    const s = setup();
    await s.make().login({ email: 'e', password: 'p' });
    const a = new SessionManager('https://kb.test', async () => new Response(null, { status: 503 }), {
      timeoutMs: 1000,
      store: s.shared,
    });
    await expect(a.logout()).rejects.toMatchObject({ status: 503 });
    expect(a.signal.aborted).toBe(true);
    expect(await s.shared.read()).toBeNull();
  });
});

describe('session scope and total deadlines', () => {
  it('rejects a different API path on the same origin', async () => {
    const s = setup();
    await s.make().login({ email: 'e', password: 'p' });
    const other = new SessionManager('https://kb.test/other', s.fetcher, { timeoutMs: 100, store: s.shared });
    await expect(other.getAccessToken()).rejects.toMatchObject({ kind: 'session_required' });
    expect(s.used).toHaveLength(0);
  });
  it.each(['login', 'me', 'logout'] as const)('bounds %s lock waits and does not run a late callback', async method => {
    let callback: (() => Promise<unknown>) | undefined;
    let sent = 0;
    const shared = store();
    shared.withExclusiveLock = <T>(action: () => Promise<T>) => {
      callback = action;
      return new Promise<T>(() => {});
    };
    const session = new SessionManager(
      'https://kb.test',
      async () => {
        sent++;
        return Response.json(pair(0));
      },
      { timeoutMs: 20, store: shared },
    );
    const pending = method === 'login' ? session.login({ email: 'e', password: 'p' }) : session[method]();
    await expect(pending).rejects.toMatchObject({ kind: 'timeout' });
    await expect(callback!()).rejects.toBeInstanceOf(Error);
    expect(sent).toBe(0);
    expect(session.identity()).toBeNull();
  });
  it('never activates a login whose persistence completed after its deadline', async () => {
    const s = setup();
    let release!: () => void;
    const write = s.shared.write;
    s.shared.write = async record => {
      await new Promise<void>(resolve => {
        release = resolve;
      });
      await write(record);
    };
    const session = new SessionManager('https://kb.test', s.fetcher, { timeoutMs: 20, store: s.shared });
    await expect(session.login({ email: 'e', password: 'p' })).rejects.toMatchObject({ kind: 'timeout' });
    release();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(session.identity()).toBeNull();
    await expect(session.getAccessToken()).rejects.toMatchObject({ kind: 'session_recovery_required' });
  });
  it('rejects refreshing with another account installed by a shared instance', async () => {
    const shared = store();
    let user = 'a';
    let issued = 0;
    const fetcher: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/login')) {
        user = JSON.parse(String(init?.body)).email;
        return Response.json(pair(++issued));
      }
      if (url.endsWith('/me')) return Response.json({ userId: user, workspaceId: 'workspace' });
      return Response.json(pair(++issued));
    };
    const a = new SessionManager('https://kb.test', fetcher, { timeoutMs: 100, store: shared });
    const b = new SessionManager('https://kb.test', fetcher, { timeoutMs: 100, store: shared });
    await a.login({ email: 'a', password: 'p' });
    await b.login({ email: 'b', password: 'p' });
    await expect(a.getAccessToken('access-1')).rejects.toMatchObject({ kind: 'session_recovery_required' });
    expect(a.identity()).toBeNull();
  });
});

describe('late storage completion', () => {
  it('does not send login after a timed out store read resolves', async () => {
    const shared = store();
    let release!: () => void;
    let sent = 0;
    shared.read = async () => {
      await new Promise<void>(resolve => {
        release = resolve;
      });
      return null;
    };
    const session = new SessionManager(
      'https://kb.test',
      async () => {
        sent++;
        return Response.json(pair(0));
      },
      { timeoutMs: 20, store: shared },
    );
    await expect(session.login({ email: 'e', password: 'p' })).rejects.toMatchObject({ kind: 'timeout' });
    release();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(sent).toBe(0);
    expect(session.identity()).toBeNull();
  });
  it('retains the exclusive lock but does not activate a late rotated credential write', async () => {
    const s = setup();
    const session = s.make();
    await session.login({ email: 'e', password: 'p' });
    const write = s.shared.write;
    let release!: () => void;
    s.shared.write = async record => {
      if (record.state === 'active')
        await new Promise<void>(resolve => {
          release = resolve;
        });
      await write(record);
    };
    const recovering = new SessionManager('https://kb.test', s.fetcher, { timeoutMs: 20, store: s.shared });
    await expect(recovering.getAccessToken()).rejects.toMatchObject({ kind: 'timeout' });
    let nextEntered = false;
    const next = s.shared.withExclusiveLock(async () => {
      nextEntered = true;
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(nextEntered).toBe(false);
    release();
    await next;
    expect(recovering.identity()).toBeNull();
    await expect(recovering.getAccessToken()).rejects.toMatchObject({ kind: 'session_recovery_required' });
  });
});

describe('logout identity isolation', () => {
  it.each([false, true])('does not clear or revoke another account after prior recovery=%s', async recoverFirst => {
    const shared = store();
    let user = 'a';
    let issued = 0;
    let revocations = 0;
    const fetcher: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/login')) {
        user = JSON.parse(String(init?.body)).email;
        return Response.json(pair(++issued));
      }
      if (url.endsWith('/me')) return Response.json({ userId: user, workspaceId: 'workspace' });
      if (url.endsWith('/logout')) {
        revocations++;
        return new Response(null, { status: 204 });
      }
      return Response.json(pair(++issued));
    };
    const a = new SessionManager('https://kb.test', fetcher, { timeoutMs: 100, store: shared });
    const b = new SessionManager('https://kb.test', fetcher, { timeoutMs: 100, store: shared });
    await a.login({ email: 'a', password: 'p' });
    await b.login({ email: 'b', password: 'p' });
    const before = structuredClone(await shared.read());
    if (recoverFirst)
      await expect(a.getAccessToken('access-1')).rejects.toMatchObject({ kind: 'session_recovery_required' });
    await expect(a.logout()).rejects.toMatchObject({ kind: 'session_required' });
    expect(a.identity()).toBeNull();
    expect(a.signal.aborted).toBe(true);
    expect(await shared.read()).toEqual(before);
    expect(revocations).toBe(0);
    expect(b.identity()?.userId).toBe('b');
  });
});
