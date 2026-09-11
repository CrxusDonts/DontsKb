// @vitest-environment jsdom
import { createApiClient } from '@dontskb/api-client';
import { describe, expect, it, vi } from 'vitest';
import { createAssetAccess } from '../../../../src/features/assets/asset-access';
import { createAssetApi } from '../../../../src/features/assets/asset-api';
import { createAssetContent } from '../../../../src/features/assets/asset-content';
import type { AuthEvent } from '../../../../src/features/auth/auth-session';

const assetId = '11111111-1111-4111-8111-111111111111';
const json = (value: unknown) =>
  new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
function fixture() {
  let now = Date.parse('2026-09-06T00:00:00Z');
  let listener: (event: AuthEvent) => void = () => {};
  let direct = true;
  let local = false;
  let serial = 0;
  const authenticated = vi.fn<typeof fetch>(async input => {
    const request = input as Request;
    if (request.url.endsWith('/config')) return json({ directUpload: direct });
    return json({
      assets: [
        {
          id: assetId,
          url: local ? `/api/v1/assets/${assetId}/content` : `https://storage.test/object?grant=${++serial}`,
          expiresAt: new Date(now + 60_000).toISOString(),
        },
      ],
    });
  });
  const raw = vi.fn<typeof fetch>(async () => new Response('exact original bytes'));
  const localFetch = vi.fn<typeof fetch>(async () => new Response('local original bytes'));
  const apiClient = createApiClient('https://app.test', authenticated);
  const subscribe = vi.fn((callback: typeof listener) => {
    listener = callback;
    return vi.fn();
  });
  const access = createAssetAccess({
    apiClient,
    fetch: localFetch,
    rawFetch: raw,
    origin: 'https://app.test',
    now: () => now,
    subscribe,
  });
  return {
    access,
    apiClient,
    authenticated,
    raw,
    localFetch,
    subscribe,
    emit: (event: AuthEvent) => listener(event),
    advance: (ms: number) => {
      now += ms;
    },
    setDirect: (value: boolean) => {
      direct = value;
    },
    setLocal: () => {
      local = true;
    },
  };
}
const signal = () => new AbortController().signal;

describe('asset access lifetime', () => {
  it('returns a direct image URL without fetching bytes and refreshes failed or expired grants', async () => {
    const f = fixture();
    const first = await f.access.imageSource(assetId, signal());
    expect(first).toBe('https://storage.test/object?grant=1');
    expect(await f.access.imageSource(assetId, signal())).toBe(first);
    expect(f.authenticated).toHaveBeenCalledOnce();
    expect(f.raw).not.toHaveBeenCalled();
    expect(f.localFetch).not.toHaveBeenCalled();
    expect(await f.access.imageSource(assetId, signal(), true)).toBe('https://storage.test/object?grant=2');
    f.advance(60_000);
    expect(await f.access.imageSource(assetId, signal())).toBe('https://storage.test/object?grant=3');
    f.emit('signed-out');
    await expect(f.access.imageSource(assetId, signal())).rejects.toMatchObject({ name: 'AbortError' });
    f.access.dispose();
  });
  it('keeps local and same-origin image bytes behind credential-controlled fetch', async () => {
    const f = fixture();
    f.setLocal();
    const local = await f.access.imageSource(assetId, signal());
    expect(typeof local).not.toBe('string');
    expect(await (local as Blob).text()).toBe('local original bytes');
    expect(f.raw).not.toHaveBeenCalled();
    f.access.dispose();
    const sameOrigin = fixture();
    sameOrigin.authenticated.mockResolvedValueOnce(
      json({
        assets: [{ id: assetId, url: 'https://app.test/object?grant=synthetic', expiresAt: '2099-01-01T00:00:00Z' }],
      }),
    );
    expect(await ((await sameOrigin.access.imageSource(assetId, signal())) as Blob).text()).toBe(
      'exact original bytes',
    );
    expect(sameOrigin.raw.mock.calls[0]?.[1]?.credentials).toBe('omit');
    sameOrigin.access.dispose();
  });
  it('does not create a Blob URL for a signed image but retains Blob downloads', async () => {
    const f = fixture();
    const createObjectURL = vi.fn(() => 'blob:download');
    const content = createAssetContent({
      access: f.access,
      fetch: f.localFetch,
      createObjectURL,
      revokeObjectURL: vi.fn(),
      subscribe: () => () => {},
    });
    expect((await content.loadImage(assetId, signal())).url).toBe('https://storage.test/object?grant=1');
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(f.raw).not.toHaveBeenCalled();
    expect((await content.load(assetId, signal())).url).toBe('blob:download');
    expect(createObjectURL).toHaveBeenCalledOnce();
    f.access.dispose();
  });
  it('deduplicates grants, preserves original bytes, omits credentials and refreshes before expiry', async () => {
    const f = fixture();
    const blobs = await Promise.all([f.access.load(assetId, signal()), f.access.load(assetId, signal())]);
    expect(await blobs[0]!.text()).toBe('exact original bytes');
    expect(f.authenticated).toHaveBeenCalledOnce();
    expect(f.raw).toHaveBeenCalledTimes(2);
    expect(f.localFetch).not.toHaveBeenCalled();
    for (const [, init] of f.raw.mock.calls) {
      expect(init?.credentials).toBe('omit');
      expect(init?.redirect).toBe('error');
      expect(new Headers(init?.headers).has('authorization')).toBe(false);
    }
    f.advance(49_000);
    await f.access.load(assetId, signal());
    expect(f.authenticated).toHaveBeenCalledOnce();
    f.advance(2_000);
    await f.access.load(assetId, signal());
    expect(f.authenticated).toHaveBeenCalledTimes(2);
    f.access.dispose();
  });
  it('uses authenticated fetch only for the exact relative local content endpoint', async () => {
    const f = fixture();
    f.setLocal();
    expect(await (await f.access.load(assetId, signal())).text()).toBe('local original bytes');
    expect(f.localFetch.mock.calls[0]?.[0]).toBe(`/api/v1/assets/${assetId}/content`);
    expect(f.raw).not.toHaveBeenCalled();
    f.access.dispose();
  });
  it.each([403, 500, 'network', 'body'] as const)(
    'reacquires once on %s with safe errors and no infinite loop',
    async failure => {
      const f = fixture();
      f.raw.mockImplementation(async () => {
        if (failure === 'network') throw new Error('https://storage.test/?secret=synthetic');
        if (failure === 'body')
          return new Response(
            new ReadableStream({
              start(controller) {
                controller.error(new Error('secret'));
              },
            }),
          );
        return new Response(null, { status: failure });
      });
      await expect(f.access.load(assetId, signal())).rejects.toThrow('无法加载文件，请重试。');
      expect(f.raw).toHaveBeenCalledTimes(2);
      expect(f.authenticated).toHaveBeenCalledTimes(2);
      f.access.dispose();
    },
  );
  it('succeeds after expired grant transport failure', async () => {
    const f = fixture();
    f.raw.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect(await (await f.access.load(assetId, signal())).text()).toBe('exact original bytes');
    expect(f.authenticated).toHaveBeenCalledTimes(2);
    expect(f.raw.mock.calls[0]?.[0] === f.raw.mock.calls[1]?.[0]).toBe(false);
    f.access.dispose();
  });
  it('does not retry after a read or grant 401', async () => {
    const f = fixture();
    f.raw.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(f.access.load(assetId, signal())).rejects.toThrow();
    expect(f.raw).toHaveBeenCalledOnce();
    expect(f.authenticated).toHaveBeenCalledOnce();
    f.access.dispose();
    const denied = fixture();
    denied.authenticated.mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 401 }), { status: 401, headers: { 'content-type': 'application/json' } }),
    );
    await expect(denied.access.load(assetId, signal())).rejects.toThrow();
    expect(denied.authenticated).toHaveBeenCalledOnce();
    expect(denied.raw).not.toHaveBeenCalled();
    denied.access.dispose();
  });
  it('keeps a shared pending grant alive for another consumer, then aborts the last consumer', async () => {
    const f = fixture();
    let requestSignal: AbortSignal | undefined;
    f.authenticated.mockImplementation(async input => {
      requestSignal = (input as Request).signal;
      return new Promise(() => {});
    });
    const a = new AbortController();
    const b = new AbortController();
    const first = f.access.load(assetId, a.signal);
    const second = f.access.load(assetId, b.signal);
    const firstError = expect(first).rejects.toMatchObject({ name: 'AbortError' });
    const secondError = expect(second).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(requestSignal).toBeDefined());
    a.abort();
    await firstError;
    expect(requestSignal?.aborted).toBe(false);
    b.abort();
    await secondError;
    expect(requestSignal?.aborted).toBe(true);
    expect(f.raw).not.toHaveBeenCalled();
    f.access.dispose();
  });
  it.each(['load', 'loadImage'] as const)('fences late %s grants across logout/login', async method => {
    const f = fixture();
    let finish!: (response: Response) => void;
    f.authenticated.mockImplementationOnce(
      async () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    const createObjectURL = vi.fn(() => 'blob:private');
    const content = createAssetContent({
      access: f.access,
      fetch: f.localFetch,
      createObjectURL,
      revokeObjectURL: vi.fn(),
      subscribe: () => () => {},
    });
    const pending = content[method](assetId, signal());
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(finish).toBeDefined());
    f.emit('signed-out');
    await rejected;
    await expect(content[method](assetId, signal())).rejects.toMatchObject({ name: 'AbortError' });
    f.emit('signed-in');
    finish(json({ assets: [{ id: assetId, url: 'https://storage.test/old', expiresAt: '2099-01-01T00:00:00Z' }] }));
    const resource = await content[method](assetId, signal());
    expect(resource.url.includes('/old')).toBe(false);
    expect(f.authenticated).toHaveBeenCalledTimes(2);
    expect(createObjectURL).toHaveBeenCalledTimes(method === 'load' ? 1 : 0);
    expect(String(f.raw.mock.calls[0]?.[0]).includes('/old')).toBe(false);
    f.access.dispose();
  });
  it('aborts an active raw read on logout and stops retries even when transport returns late', async () => {
    const f = fixture();
    let finish!: (response: Response) => void;
    let requestSignal: AbortSignal | null | undefined;
    f.raw.mockImplementationOnce(async (_input, init) => {
      requestSignal = init?.signal;
      return new Promise(resolve => {
        finish = resolve;
      });
    });
    const pending = f.access.load(assetId, signal());
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(finish).toBeDefined());
    f.emit('signed-out');
    expect(requestSignal?.aborted).toBe(true);
    finish(new Response(null, { status: 403 }));
    await rejected;
    expect(f.authenticated).toHaveBeenCalledOnce();
    f.access.dispose();
  });
  it('shares capability across adapters without editor listeners and invalidates it on logout', async () => {
    const f = fixture();
    for (let i = 0; i < 10; i++) createAssetApi(f.apiClient, { access: f.access });
    expect(f.subscribe).toHaveBeenCalledOnce();
    expect(await f.access.capability(f.apiClient, f.access.scope())).toBe(true);
    expect(await f.access.capability(f.apiClient, f.access.scope())).toBe(true);
    f.emit('signed-out');
    f.emit('signed-in');
    f.setDirect(false);
    expect(await f.access.capability(f.apiClient, f.access.scope())).toBe(false);
    expect(f.authenticated).toHaveBeenCalledTimes(2);
    f.access.dispose();
  });
  it('discards a grant that failed the last retry before a later user retry', async () => {
    const f = fixture();
    f.raw
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(f.access.load(assetId, signal())).rejects.toThrow();
    await f.access.load(assetId, signal());
    expect(f.authenticated).toHaveBeenCalledTimes(3);
    f.access.dispose();
  });

  it('never attaches app authentication to an arbitrary same-origin grant URL', async () => {
    const f = fixture();
    f.authenticated.mockResolvedValueOnce(
      json({
        assets: [
          { id: assetId, url: 'https://app.test/api/v1/other?grant=synthetic', expiresAt: '2099-01-01T00:00:00Z' },
        ],
      }),
    );
    await f.access.load(assetId, signal());
    expect(f.localFetch).not.toHaveBeenCalled();
    expect(new Headers(f.raw.mock.calls[0]?.[1]?.headers).has('authorization')).toBe(false);
    expect(f.raw.mock.calls[0]?.[1]?.credentials).toBe('omit');
    f.access.dispose();
  });
  it('rejects a late capability response without populating the next signed-in context', async () => {
    const f = fixture();
    let finish!: (response: Response) => void;
    f.authenticated.mockImplementationOnce(
      async () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    const pending = f.access.capability(f.apiClient, f.access.scope());
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(finish).toBeDefined());
    f.emit('signed-out');
    await rejected;
    f.emit('signed-in');
    f.setDirect(false);
    finish(json({ directUpload: true }));
    expect(await f.access.capability(f.apiClient, f.access.scope())).toBe(false);
    expect(f.authenticated).toHaveBeenCalledTimes(2);
    f.access.dispose();
  });
});
