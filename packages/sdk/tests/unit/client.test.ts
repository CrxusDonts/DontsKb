import { describe, expect, it, vi } from 'vitest';
import { createClient, normalizeBaseUrl, type SessionRecord, type SessionStore } from '../../src/index.js';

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
      sdk.captures.create({ clientOperationId: crypto.randomUUID(), rawText: 'save', assetIds: [] }),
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
it('supports full capture v2 endpoints and real multipart exchange without legacy capture routes', async () => {
  const persistence = store({
    version: 1,
    protocol: 'java-opaque-v1',
    origin: 'https://java.example',
    state: 'active',
    ...login,
  });
  const requests: { method: string; url: string; body: unknown }[] = [];
  const sdk = createClient({
    baseUrl: 'https://java.example',
    sessionStore: persistence,
    fetch: async (input, init) => {
      const request = new Request(input, init);
      const clone = request.clone();
      const contentType = request.headers.get('content-type') ?? '';
      const body =
        request.method === 'GET' || request.method === 'DELETE'
          ? undefined
          : contentType.startsWith('multipart/form-data')
            ? await clone.formData()
            : await clone.text();
      requests.push({
        method: request.method,
        url: request.url,
        body: typeof body === 'string' ? (body ? JSON.parse(body) : undefined) : body,
      });
      if (request.url.endsWith('/promote-document')) return ok({ documentId: crypto.randomUUID(), title: '文章' });
      if (request.url.endsWith('/exports')) return new Response(new Uint8Array([80, 75, 3, 4]));
      if (request.method === 'DELETE' && /\/api\/v1\/captures\/cap-1$/.test(new URL(request.url).pathname))
        return ok(null);
      return ok({ id: 'cap-1', revision: 1 });
    },
  });
  const opId = crypto.randomUUID();
  await sdk.captures.create({
    clientOperationId: opId,
    rawText: '摘录',
    sourceUrl: 'https://example.com/a',
    title: '自定义标题',
    entry: '初始追记',
    tags: ['系统设计'],
    clientSnapshot: {
      title: '网页标题',
      description: '简介',
      siteName: 'Example',
      author: 'Alice',
      coverImageUrl: 'https://example.com/cover.png',
      readableMarkdown: '# 正文\n\n内容。',
    },
  });
  await sdk.captures.list({ view: 'random', kind: 'quote', tag: '系统设计', q: '摘录', cursor: 'cur-1', limit: 12 });
  await sdk.captures.get('cap-1');
  await sdk.captures.patch('cap-1', { pinned: true, archived: false, clearTitle: true, baseRevision: 1 });
  await sdk.captures.addTag('cap-1', '架构');
  await sdk.captures.removeTag('cap-1', '系统设计');
  await sdk.captures.addEntry('cap-1', '第二条追记');
  await sdk.captures.updateEntry('cap-1', 'entry-1', '修订追记');
  await sdk.captures.deleteEntry('cap-1', 'entry-1');
  await sdk.captures.refreshSnapshot('cap-1');
  await sdk.captures.reEnrich('cap-1');
  await sdk.captures.promoteToDocument('cap-1', { title: '正式文档', position: 0 });
  await sdk.captures.promoteToDocument('cap-1');
  await sdk.captures.listTags();
  await sdk.captures.stats();
  await sdk.captures.trash('cap-1');
  await sdk.captures.restore('cap-1');
  expect(await sdk.captures.deletePermanently('cap-1')).toBeNull();
  await sdk.exchange.preview([
    { filename: 'note.md', mimeType: 'text/markdown', bytes: new TextEncoder().encode('# material') },
  ]);
  expect(await sdk.exchange.export({ documentIds: ['doc'], includeDescendants: false })).toEqual(
    new Uint8Array([80, 75, 3, 4]),
  );

  expect(requests[0]).toMatchObject({
    method: 'POST',
    url: 'https://java.example/api/v1/captures',
    body: {
      clientOperationId: opId,
      rawText: '摘录',
      sourceUrl: 'https://example.com/a',
      title: '自定义标题',
      entry: '初始追记',
      tags: ['系统设计'],
      clientSnapshot: {
        title: '网页标题',
        description: '简介',
        siteName: 'Example',
        author: 'Alice',
        coverImageUrl: 'https://example.com/cover.png',
        readableMarkdown: '# 正文\n\n内容。',
      },
    },
  });
  expect(requests[0]?.body).not.toHaveProperty('source');
  expect(requests[0]?.body).not.toHaveProperty('note');
  expect(requests[1]?.url).toBe(
    'https://java.example/api/v1/captures?view=random&kind=quote&tag=%E7%B3%BB%E7%BB%9F%E8%AE%BE%E8%AE%A1&q=%E6%91%98%E5%BD%95&cursor=cur-1&limit=12',
  );
  expect(requests[3]).toEqual({
    method: 'PATCH',
    url: 'https://java.example/api/v1/captures/cap-1',
    body: { pinned: true, archived: false, clearTitle: true, baseRevision: 1 },
  });
  expect(requests[4]).toEqual({
    method: 'POST',
    url: 'https://java.example/api/v1/captures/cap-1/tags',
    body: { name: '架构' },
  });
  expect(requests[5]?.url).toBe('https://java.example/api/v1/captures/cap-1/tags/%E7%B3%BB%E7%BB%9F%E8%AE%BE%E8%AE%A1');
  expect(requests[5]?.method).toBe('DELETE');
  expect(requests[6]).toEqual({
    method: 'POST',
    url: 'https://java.example/api/v1/captures/cap-1/entries',
    body: { body: '第二条追记' },
  });
  expect(requests[7]).toEqual({
    method: 'PATCH',
    url: 'https://java.example/api/v1/captures/cap-1/entries/entry-1',
    body: { body: '修订追记' },
  });
  expect(requests[8]?.method).toBe('DELETE');
  expect(requests[9]?.url).toBe('https://java.example/api/v1/captures/cap-1/refresh-snapshot');
  expect(requests[10]?.url).toBe('https://java.example/api/v1/captures/cap-1/re-enrich');
  expect(requests[11]).toEqual({
    method: 'POST',
    url: 'https://java.example/api/v1/captures/cap-1/promote-document',
    body: { title: '正式文档', position: 0 },
  });
  expect(requests[12]).toEqual({
    method: 'POST',
    url: 'https://java.example/api/v1/captures/cap-1/promote-document',
    body: undefined,
  });
  expect(requests[13]?.url).toBe('https://java.example/api/v1/captures/tags');
  expect(requests[14]?.url).toBe('https://java.example/api/v1/captures/stats');
  expect(requests[15]?.url).toBe('https://java.example/api/v1/captures/cap-1/trash');
  expect(requests[16]?.url).toBe('https://java.example/api/v1/captures/cap-1/restore');
  expect(requests[17]).toMatchObject({ method: 'DELETE', url: 'https://java.example/api/v1/captures/cap-1' });
  expect(requests[18]?.body).toBeInstanceOf(FormData);
  expect((requests[18]?.body as FormData).get('files')).toBeInstanceOf(File);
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

it('classifies transport, 5xx, post-send timeout/abort and malformed 2xx on committing routes as unknown_outcome', async () => {
  const authedStore = () =>
    store({
      version: 1,
      protocol: 'java-opaque-v1',
      origin: 'https://java.example',
      state: 'active',
      ...login,
    });
  const opId = '11111111-1111-4111-8111-111111111111';
  const digest = 'a'.repeat(64);
  const uploadFile = { filename: 'note.md', mimeType: 'text/markdown', bytes: new TextEncoder().encode('# hi') };
  const docContent = { schemaVersion: 4 as const, editor: { type: 'doc' as const, content: [] } };
  const cases = [
    {
      name: 'captures.create',
      replayable: true,
      hint: 'operationId',
      call: (sdk: ReturnType<typeof createClient>, signal?: AbortSignal) =>
        sdk.captures.create({ clientOperationId: opId, rawText: 'hello' }, { signal }),
    },
    {
      name: 'captures.addEntry',
      replayable: false,
      hint: '核对追记',
      call: (sdk: ReturnType<typeof createClient>, signal?: AbortSignal) =>
        sdk.captures.addEntry('cap-1', 'note', { signal }),
    },
    {
      name: 'captures.promoteToDocument',
      replayable: true,
      hint: 'clientOperationId',
      call: (sdk: ReturnType<typeof createClient>, signal?: AbortSignal) =>
        sdk.captures.promoteToDocument('cap-1', { clientOperationId: opId }, { signal }),
    },
    {
      name: 'captures.promoteToDocument without an operation ID',
      replayable: false,
      hint: '是否已经转正',
      call: (sdk: ReturnType<typeof createClient>, signal?: AbortSignal) =>
        sdk.captures.promoteToDocument('cap-1', { title: 'same' }, { signal }),
    },
    {
      name: 'documents.create without an operation ID',
      replayable: false,
      hint: '先查询目标',
      call: (sdk: ReturnType<typeof createClient>) => sdk.documents.create({ title: 'Title', content: docContent }),
    },
    {
      name: 'documents.create',
      replayable: true,
      hint: '文档内容',
      call: (sdk: ReturnType<typeof createClient>) =>
        sdk.documents.create({ title: 'Title', content: docContent, operationId: opId }),
    },
    {
      name: 'exchange.confirm',
      replayable: true,
      hint: '摘要和文件',
      call: (sdk: ReturnType<typeof createClient>) => sdk.exchange.confirm([uploadFile], digest, opId),
    },
  ];

  for (const scenario of cases) {
    for (const failure of ['network', 'server', 'malformed'] as const) {
      const fetcher = vi.fn(async () => {
        if (failure === 'network') throw new TypeError('socket hang up');
        if (failure === 'server')
          return Response.json({ code: 'internal_error', desc: 'busy', data: null }, { status: 503 });
        return new Response('not-json', { status: 200 });
      });
      const sdk = createClient({ baseUrl: 'https://java.example', sessionStore: authedStore(), fetch: fetcher });
      await expect(scenario.call(sdk)).rejects.toMatchObject({
        kind: 'unknown_outcome',
        code: 'outcome_unknown',
        message: expect.stringContaining(scenario.hint),
        recovery: {
          retryable: scenario.replayable,
          nextAction: expect.stringContaining(scenario.hint),
        },
      });
      expect(fetcher).toHaveBeenCalledTimes(1);
    }

    const timeoutSdk = createClient({
      baseUrl: 'https://java.example',
      timeoutMs: 5,
      sessionStore: authedStore(),
      fetch: async (input, init) => {
        const request = input instanceof Request && init === undefined ? input : new Request(input, init);
        return new Promise((_resolve, reject) =>
          request.signal.addEventListener('abort', () => reject(new DOMException('timed out', 'TimeoutError')), {
            once: true,
          }),
        );
      },
    });
    await expect(scenario.call(timeoutSdk)).rejects.toMatchObject({
      kind: 'unknown_outcome',
      code: 'outcome_unknown',
    });
  }

  const incomplete = createClient({
    baseUrl: 'https://java.example',
    sessionStore: authedStore(),
    fetch: async () => ok({ documentId: crypto.randomUUID() }),
  });
  await expect(incomplete.captures.promoteToDocument('cap-1', { clientOperationId: opId })).rejects.toMatchObject({
    kind: 'unknown_outcome',
    recovery: { retryable: true },
  });

  // Pre-aborted signal rejects before network without turning into unknown_outcome, while post-send abort is unknown_outcome.
  const preAborted = new AbortController();
  preAborted.abort();
  const neverCalled = vi.fn();
  const preSdk = createClient({ baseUrl: 'https://java.example', sessionStore: authedStore(), fetch: neverCalled });
  await expect(cases[0]!.call(preSdk, preAborted.signal)).rejects.toMatchObject({ kind: 'abort' });
  await expect(cases[1]!.call(preSdk, preAborted.signal)).rejects.toMatchObject({ kind: 'abort' });
  expect(neverCalled).not.toHaveBeenCalled();

  const postController = new AbortController();
  const postSdk = createClient({
    baseUrl: 'https://java.example',
    sessionStore: authedStore(),
    fetch: async (input, init) => {
      const request = input instanceof Request && init === undefined ? input : new Request(input, init);
      return new Promise((_resolve, reject) => {
        request.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), {
          once: true,
        });
        postController.abort();
      });
    },
  });
  await expect(cases[0]!.call(postSdk, postController.signal)).rejects.toMatchObject({
    kind: 'unknown_outcome',
    code: 'outcome_unknown',
  });

  // Deterministic 4xx remains http / idempotency_conflict.
  const conflictSdk = createClient({
    baseUrl: 'https://java.example',
    sessionStore: authedStore(),
    fetch: async () => Response.json({ code: 'operation_conflict', desc: '冲突', data: null }, { status: 409 }),
  });
  await expect(cases[0]!.call(conflictSdk)).rejects.toMatchObject({ kind: 'idempotency_conflict', status: 409 });
});

it('propagates optional AbortSignal across every captures method', async () => {
  const persistence = store({
    version: 1,
    protocol: 'java-opaque-v1',
    origin: 'https://java.example',
    state: 'active',
    ...login,
  });
  const preAborted = new AbortController();
  preAborted.abort();
  const fetcher = vi.fn();
  const sdk = createClient({ baseUrl: 'https://java.example', sessionStore: persistence, fetch: fetcher });

  const calls: Array<() => Promise<unknown>> = [
    () => sdk.captures.create({ clientOperationId: crypto.randomUUID(), rawText: 'a' }, { signal: preAborted.signal }),
    () => sdk.captures.list({}, { signal: preAborted.signal }),
    () => sdk.captures.get('cap-1', { signal: preAborted.signal }),
    () => sdk.captures.patch('cap-1', { pinned: true }, { signal: preAborted.signal }),
    () => sdk.captures.addTag('cap-1', 'ai', { signal: preAborted.signal }),
    () => sdk.captures.removeTag('cap-1', 'ai', { signal: preAborted.signal }),
    () => sdk.captures.addEntry('cap-1', 'note', { signal: preAborted.signal }),
    () => sdk.captures.updateEntry('cap-1', 'entry-1', 'note', { signal: preAborted.signal }),
    () => sdk.captures.deleteEntry('cap-1', 'entry-1', { signal: preAborted.signal }),
    () => sdk.captures.trash('cap-1', { signal: preAborted.signal }),
    () => sdk.captures.restore('cap-1', { signal: preAborted.signal }),
    () => sdk.captures.deletePermanently('cap-1', { signal: preAborted.signal }),
    () => sdk.captures.refreshSnapshot('cap-1', { signal: preAborted.signal }),
    () => sdk.captures.reEnrich('cap-1', { signal: preAborted.signal }),
    () => sdk.captures.promoteToDocument('cap-1', undefined, { signal: preAborted.signal }),
    () => sdk.captures.listTags({ signal: preAborted.signal }),
    () => sdk.captures.stats({ signal: preAborted.signal }),
  ];
  for (const invoke of calls) await expect(invoke()).rejects.toMatchObject({ kind: 'abort' });
  expect(fetcher).not.toHaveBeenCalled();

  const inFlight = new AbortController();
  const abortingSdk = createClient({
    baseUrl: 'https://java.example',
    sessionStore: persistence,
    fetch: async (input, init) => {
      const request = input instanceof Request && init === undefined ? input : new Request(input, init);
      return new Promise((_resolve, reject) => {
        request.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), {
          once: true,
        });
        inFlight.abort();
      });
    },
  });
  await expect(abortingSdk.captures.get('cap-1', { signal: inFlight.signal })).rejects.toMatchObject({ kind: 'abort' });
});

it('normalizes base URLs cleanly and rejects credentials, queries, fragments, or unsupported schemes', () => {
  expect(normalizeBaseUrl('  https://kb.example/sub/  ')).toBe('https://kb.example/sub');
  expect(normalizeBaseUrl('http://127.0.0.1:8080/')).toBe('http://127.0.0.1:8080');
  for (const invalid of [
    '',
    'ftp://kb.example',
    'https://user:secret@kb.example',
    'https://kb.example/?a=1',
    'https://kb.example/#frag',
  ]) {
    expect(() => normalizeBaseUrl(invalid)).toThrow();
  }
});
