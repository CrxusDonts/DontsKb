// @vitest-environment jsdom
import { createBackendClient } from '@dontskb/api-client';
import { expect, it, vi } from 'vitest';
import { createAssetAccess } from '../../../../src/features/assets/asset-access';
import type { AuthEvent } from '../../../../src/features/auth/auth-session';

it('fetches private bytes only from the authenticated API without grants or object URLs', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(
    async () => new Response('original', { headers: { 'Content-Type': 'application/octet-stream' } }),
  );
  const apiClient = createBackendClient('https://kb.test', async () =>
    Response.json({
      code: 'success',
      desc: '成功',
      data: {
        id: 'owned',
        fileName: 'pixel.png',
        contentType: 'image/png',
        size: 8,
        sha256: 'a'.repeat(64),
        createdAt: '2026-11-07T00:00:00Z',
      },
    }),
  );
  const access = createAssetAccess({ apiClient, fetch, origin: 'https://kb.test', subscribe: () => () => {} });
  const source = await access.imageSource('owned', new AbortController().signal);
  expect(source).toBeInstanceOf(Blob);
  expect(source.type).toBe('image/png');
  expect(await source.text()).toBe('original');
  expect(fetch).toHaveBeenCalledWith(
    'https://kb.test/api/v1/assets/owned/content',
    expect.objectContaining({ cache: 'no-store' }),
  );
  access.dispose();
});
it('cancels private resources on sign-out and rejects executable image metadata', async () => {
  let listener = (_event: AuthEvent) => {};
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response('bytes'));
  const apiClient = createBackendClient('https://kb.test', async () =>
    Response.json({ code: 'success', desc: '成功', data: { id: 'owned', contentType: 'image/svg+xml' } }),
  );
  const access = createAssetAccess({
    apiClient,
    fetch,
    origin: 'https://kb.test',
    subscribe: callback => {
      listener = callback;
      return () => {};
    },
  });
  await expect(access.imageSource('owned', new AbortController().signal)).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  listener('signed-out');
  await expect(access.load('owned', new AbortController().signal)).rejects.toMatchObject({ name: 'AbortError' });
  access.dispose();
});
it('probes authenticated private bytes without buffering the complete attachment', async () => {
  const cancel = vi.fn();
  const fetch = vi.fn<typeof globalThis.fetch>(
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array([1, 2]));
          },
          cancel,
        }),
      ),
  );
  const apiClient = createBackendClient('https://kb.test', fetch);
  const access = createAssetAccess({ apiClient, fetch, origin: 'https://kb.test', subscribe: () => () => {} });
  await access.probe('owned', new AbortController().signal);
  expect(cancel).toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledWith(
    'https://kb.test/api/v1/assets/owned/content',
    expect.objectContaining({
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: expect.any(AbortSignal),
    }),
  );
  access.dispose();
});
it('rejects missing private content and a signed-out probe', async () => {
  let listener = (_event: AuthEvent) => {};
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response('missing', { status: 404 }));
  const access = createAssetAccess({
    apiClient: createBackendClient('https://kb.test', fetch),
    fetch,
    origin: 'https://kb.test',
    subscribe: callback => {
      listener = callback;
      return () => {};
    },
  });
  await expect(access.probe('missing', new AbortController().signal)).rejects.toThrow('无法读取文件');
  listener('signed-out');
  await expect(access.probe('missing', new AbortController().signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch).toHaveBeenCalledTimes(1);
  access.dispose();
});
it('accepts a truly empty attachment but rejects empty content for nonempty metadata', async () => {
  let size = 0;
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 200 }));
  const apiClient = createBackendClient('https://kb.test', async () =>
    Response.json({ code: 'success', desc: '成功', data: { id: 'owned', size } }),
  );
  const access = createAssetAccess({ apiClient, fetch, origin: 'https://kb.test', subscribe: () => () => {} });
  await expect(access.probe('owned', new AbortController().signal)).resolves.toBeUndefined();
  size = 10;
  await expect(access.probe('owned', new AbortController().signal)).rejects.toThrow();
  access.dispose();
});
it('times out a stalled attachment stream and cancels its reader', async () => {
  vi.useFakeTimers();
  try {
    const cancel = vi.fn();
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(new ReadableStream({ cancel })));
    const access = createAssetAccess({
      apiClient: createBackendClient('https://kb.test', fetch),
      fetch,
      origin: 'https://kb.test',
      subscribe: () => () => {},
    });
    const pending = access.probe('owned', new AbortController().signal);
    const result = expect(pending).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(15001);
    await result;
    expect(cancel).toHaveBeenCalled();
    access.dispose();
  } finally {
    vi.useRealTimers();
  }
});
