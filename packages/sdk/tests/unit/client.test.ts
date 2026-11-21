import { describe, expect, it, vi } from 'vitest';
import { createClient, type SessionRecord, type SessionStore } from '../../src/client.js';

function store(initial: SessionRecord | null = null): SessionStore {
  let record = initial;
  return {
    read: async () => record,
    write: async value => {
      record = value;
    },
    clear: async () => {
      record = null;
    },
    withExclusiveLock: async action => action(),
  };
}
const ok = (data: unknown) => Response.json({ code: 'success', desc: '成功', data });
const login = {
  token: 'opaque-java-token',
  tokenType: 'Bearer' as const,
  expiresAt: '2099-11-07T00:00:00Z',
  user: { id: 'user-a', username: 'alice' },
};

describe('Java SDK protocol', () => {
  it('persists an explicit opaque Java session and sends only Bearer to real Java routes', async () => {
    const persistence = store();
    const calls: Request[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      calls.push(request);
      return request.url.endsWith('/auth/login') ? ok(login) : ok([]);
    });
    const sdk = createClient({ baseUrl: 'https://java.example', sessionStore: persistence, fetch: fetcher });
    expect(await sdk.auth.login({ username: 'alice', password: 'not-logged' })).toEqual(login.user);
    await sdk.documents.tree();
    expect(calls.map(item => new URL(item.url).pathname)).toEqual(['/api/v1/auth/login', '/api/v1/document-tree']);
    expect(calls[0]?.headers.has('Authorization')).toBe(false);
    expect(calls[1]?.headers.get('Authorization')).toBe('Bearer opaque-java-token');
    expect(calls[1]?.credentials).toBe('omit');
    expect(await persistence.read()).toEqual({
      version: 1,
      protocol: 'java-opaque-v1',
      origin: 'https://java.example',
      state: 'active',
      ...login,
    });
    expect(JSON.stringify(await persistence.read())).not.toMatch(/refreshToken|workspaceId|password/);
  });
  it('rejects legacy persisted data without sending it or silently refreshing', async () => {
    const fetcher = vi.fn();
    const persistence = store({
      version: 1,
      state: 'active',
      origin: 'https://java.example',
      refreshToken: 'legacy-secret',
    } as unknown as SessionRecord);
    const sdk = createClient({ baseUrl: 'https://java.example', sessionStore: persistence, fetch: fetcher });
    await expect(sdk.documents.tree()).rejects.toMatchObject({ kind: 'session_required' });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('clears expired/401 credentials and never retries a write with a fabricated refresh', async () => {
    const persistence = store({
      version: 1,
      protocol: 'java-opaque-v1',
      origin: 'https://java.example',
      state: 'active',
      ...login,
    });
    const fetcher = vi.fn(async () =>
      Response.json({ code: 'unauthorized', desc: '需要登录', data: null }, { status: 401 }),
    );
    const sdk = createClient({ baseUrl: 'https://java.example', sessionStore: persistence, fetch: fetcher });
    await expect(
      sdk.captures.create({ clientOperationId: crypto.randomUUID(), rawText: 'save', source: 'cli', assetIds: [] }),
    ).rejects.toMatchObject({ status: 401, code: 'unauthorized' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(await persistence.read()).toBeNull();
  });
  it('uses real envelope data and preserves CAS errors without exposing input or credentials', async () => {
    const persistence = store({
      version: 1,
      protocol: 'java-opaque-v1',
      origin: 'https://java.example',
      state: 'active',
      ...login,
    });
    const fetcher = vi.fn(async () =>
      Response.json({ code: 'revision_conflict', desc: '修订冲突', data: null }, { status: 409 }),
    );
    const sdk = createClient({ baseUrl: 'https://java.example', sessionStore: persistence, fetch: fetcher });
    await expect(sdk.documents.trash('doc-a', { baseRevision: 2 })).rejects.toMatchObject({
      kind: 'revision_conflict',
      code: 'revision_conflict',
      status: 409,
    });
  });
  it('downloads private bytes through the authenticated Java origin, never object grants', async () => {
    const persistence = store({
      version: 1,
      protocol: 'java-opaque-v1',
      origin: 'https://java.example',
      state: 'active',
      ...login,
    });
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      expect(request.url).toBe('https://java.example/api/v1/assets/private-id/content');
      expect(request.headers.get('Authorization')).toBe('Bearer opaque-java-token');
      return new Response(new Uint8Array([0, 255, 17]));
    });
    const sdk = createClient({ baseUrl: 'https://java.example', sessionStore: persistence, fetch: fetcher });
    expect(await sdk.assets.download('private-id')).toEqual(new Uint8Array([0, 255, 17]));
  });
});

it('polls generated device API anonymously, honors pending/slow Retry-After, and adopts only opaque credentials', async () => {
  const persistence = store();
  const grant = {
    deviceCode: 'd'.repeat(43),
    userCode: 'ABCD-EFGH',
    verificationUri: 'https://java.example/authorize-device',
    verificationUriComplete: 'https://java.example/authorize-device?user_code=ABCD-EFGH',
    expiresIn: 600 as const,
    interval: 5 as const,
  };
  const responses = [
    ok(grant),
    Response.json(
      { code: 'authorization_pending', desc: '等待授权', data: null },
      { status: 428, headers: { 'Retry-After': '5' } },
    ),
    Response.json({ code: 'slow_down', desc: '请等待', data: null }, { status: 429, headers: { 'Retry-After': '7' } }),
    ok(login),
  ];
  const requests: Request[] = [];
  const sdk = createClient({
    baseUrl: 'https://java.example',
    sessionStore: persistence,
    fetch: async (input, init) => {
      const request = new Request(input, init);
      requests.push(request);
      return responses.shift()!;
    },
  });
  expect(await sdk.auth.device.start('CLI')).toEqual(grant);
  await expect(sdk.auth.device.pollOnce(grant)).rejects.toMatchObject({
    code: 'authorization_pending',
    retryAfterMs: 5000,
  });
  await expect(sdk.auth.device.pollOnce(grant)).rejects.toMatchObject({ code: 'slow_down', retryAfterMs: 7000 });
  expect(await sdk.auth.device.pollOnce(grant)).toEqual(login.user);
  for (const request of requests) expect(request.headers.has('Authorization')).toBe(false);
  expect(await requests[1]?.json()).toEqual({ deviceCode: grant.deviceCode });
  expect(requests.map(request => request.url).join('')).not.toContain(grant.deviceCode);
  expect(await persistence.read()).toMatchObject({ token: login.token, protocol: 'java-opaque-v1' });
});
it('does not adopt a late device response after local logout', async () => {
  const persistence = store();
  let finish!: (response: Response) => void;
  const sdk = createClient({
    baseUrl: 'https://java.example',
    sessionStore: persistence,
    fetch: () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  });
  const grant = {
    deviceCode: 'd'.repeat(43),
    userCode: 'ABCD-EFGH',
    verificationUri: 'https://java.example/authorize-device',
    verificationUriComplete: 'https://java.example/authorize-device?user_code=ABCD-EFGH',
    expiresIn: 600 as const,
    interval: 5 as const,
  };
  const pending = sdk.auth.device.pollOnce(grant);
  await vi.waitFor(() => expect(finish).toBeDefined());
  await sdk.auth.logout();
  finish(ok(login));
  await expect(pending).rejects.toMatchObject({ kind: 'abort' });
  expect(await persistence.read()).toBeNull();
});
it('uses frozen workflow digests and real multipart exchange without legacy endpoints', async () => {
  const persistence = store({
    version: 1,
    protocol: 'java-opaque-v1',
    origin: 'https://java.example',
    state: 'active',
    ...login,
  });
  const requests: Request[] = [];
  const sdk = createClient({
    baseUrl: 'https://java.example',
    sessionStore: persistence,
    fetch: async (input, init) => {
      const request = new Request(input, init);
      requests.push(request);
      return request.url.endsWith('/exports')
        ? new Response(new Uint8Array([80, 75, 3, 4]))
        : ok({ id: 'preview', digest: 'digest' });
    },
  });
  await sdk.captures.previewDocument({
    clientOperationId: crypto.randomUUID(),
    mode: 'create',
    title: '材料',
    items: [{ id: 'card', baseRevision: 1 }],
  });
  await sdk.captures.confirmDocument('preview', 'digest');
  await sdk.exchange.preview([
    { filename: 'note.md', mimeType: 'text/markdown', bytes: new TextEncoder().encode('# material') },
  ]);
  expect(await sdk.exchange.export({ documentIds: ['doc'], includeDescendants: false })).toEqual(
    new Uint8Array([80, 75, 3, 4]),
  );
  expect(await requests[1]?.json()).toEqual({ digest: 'digest' });
  expect(requests[2]?.headers.get('content-type')).toMatch(/^multipart\/form-data; boundary=/);
  expect((await requests[2]?.formData())?.get('files')).toBeInstanceOf(File);
});
it('does not clear or replace a valid Java session belonging to another configured server', async () => {
  const previous: SessionRecord = {
    version: 1,
    protocol: 'java-opaque-v1',
    origin: 'https://other.example',
    state: 'active',
    ...login,
  };
  const persistence = store(previous);
  const fetcher = vi.fn(async () => ok(login));
  const sdk = createClient({ baseUrl: 'https://java.example', sessionStore: persistence, fetch: fetcher });
  await expect(sdk.auth.logout()).rejects.toMatchObject({ kind: 'session_required' });
  expect(await persistence.read()).toEqual(previous);
  expect(fetcher).not.toHaveBeenCalled();
  await expect(sdk.auth.adopt(login)).rejects.toMatchObject({ kind: 'session_required' });
  expect(await persistence.read()).toEqual(previous);
});
it('silently extends persisted expiresAt when server returns X-Session-Expires-At', async () => {
  const initial: SessionRecord = {
    version: 1,
    protocol: 'java-opaque-v1',
    origin: 'https://java.example',
    state: 'active',
    ...login,
    expiresAt: '2099-01-01T00:00:00Z',
  };
  const persistence = store(initial);
  const renewedAt = '2099-02-01T00:00:00Z';
  const fetcher = vi.fn(async () =>
    Response.json({ code: 'success', desc: '成功', data: [] }, { headers: { 'X-Session-Expires-At': renewedAt } }),
  );
  const sdk = createClient({ baseUrl: 'https://java.example', sessionStore: persistence, fetch: fetcher });
  await sdk.documents.tree();
  expect(await persistence.read()).toEqual({ ...initial, expiresAt: renewedAt });
});
