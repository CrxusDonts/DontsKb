import { expect, it, vi } from 'vitest';
import { createClient } from '../../src/client.js';

const plan = {
  operationId: '00000000-0000-4000-8000-000000000001',
  baseRevision: 3,
  operations: [
    { type: 'replace_text' as const, blockId: 'p', text: 'old', replacement: 'new', expectedOccurrences: 1 },
  ],
};
async function client(fetcher: typeof fetch) {
  const sdk = createClient({ baseUrl: 'https://java.example', fetch: fetcher });
  await sdk.auth.adopt({
    token: 'opaque',
    tokenType: 'Bearer',
    expiresAt: '2099-01-01T00:00:00Z',
    user: { id: 'u', username: 'u' },
  });
  return sdk;
}
it('uses bounded reads, exact native blocks, and the same frozen plan for preview and commit', async () => {
  const requests: Request[] = [];
  const sdk = await client(async (input, init) => {
    requests.push(new Request(input, init));
    return Response.json({ code: 'success', desc: 'ok', data: { digest: 'a'.repeat(64) } });
  });
  await sdk.content.read('doc', { view: 'outline', blockId: 'p', limit: 256, cursor: 'opaque' });
  await sdk.content.block('doc', 'p');
  await sdk.edits.preview('doc', plan);
  await sdk.edits.commit('doc', { plan, digest: 'a'.repeat(64) });
  expect(new URL(requests[0]!.url).searchParams.get('limit')).toBe('256');
  expect(new URL(requests[1]!.url).pathname).toBe('/api/v1/documents/doc/blocks/p');
  expect(await requests[2]!.json()).toEqual(plan);
  expect(await requests[3]!.json()).toEqual({ plan, digest: 'a'.repeat(64) });
});
it.each(['network', 'server'] as const)(
  'marks a sent commit %s failure unknown and never retries automatically',
  async kind => {
    const fetcher = vi.fn(async () => {
      if (kind === 'network') throw new TypeError('fetch failed');
      return Response.json({ code: 'internal_error', desc: 'busy', data: null }, { status: 503 });
    });
    const sdk = await client(fetcher);
    await expect(sdk.edits.commit('doc', { plan, digest: 'a'.repeat(64) })).rejects.toMatchObject({
      kind: 'unknown_outcome',
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  },
);
it('does not label pre-send missing authentication as an unknown write', async () => {
  const fetcher = vi.fn();
  const sdk = createClient({ baseUrl: 'https://java.example', fetch: fetcher });
  await expect(sdk.edits.commit('doc', { plan, digest: 'a'.repeat(64) })).rejects.toMatchObject({
    kind: 'session_required',
  });
  expect(fetcher).not.toHaveBeenCalled();
});
it('distinguishes pre-aborted requests from cancellation after sending commit', async () => {
  const cancelled = new AbortController();
  cancelled.abort();
  const fetcher = vi.fn();
  const first = await client(fetcher);
  await expect(
    first.edits.commit('doc', { plan, digest: 'a'.repeat(64) }, { signal: cancelled.signal }),
  ).rejects.toMatchObject({ kind: 'abort' });
  expect(fetcher).not.toHaveBeenCalled();
  const controller = new AbortController();
  const second = await client(async (input, init) => {
    const request = input instanceof Request && init === undefined ? input : new Request(input, init);
    return new Promise((_resolve, reject) => {
      request.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
      controller.abort();
    });
  });
  await expect(
    second.edits.commit('doc', { plan, digest: 'a'.repeat(64) }, { signal: controller.signal }),
  ).rejects.toMatchObject({ kind: 'unknown_outcome' });
});
it('treats timeout or an invalid successful response as unknown after sending', async () => {
  const sdk = createClient({
    baseUrl: 'https://java.example',
    timeoutMs: 5,
    fetch: async (input, init) => {
      const request = input instanceof Request && init === undefined ? input : new Request(input, init);
      return new Promise((_resolve, reject) =>
        request.signal.addEventListener('abort', () => reject(new DOMException('timed out', 'TimeoutError')), {
          once: true,
        }),
      );
    },
  });
  await sdk.auth.adopt({
    token: 'opaque',
    tokenType: 'Bearer',
    expiresAt: '2099-01-01T00:00:00Z',
    user: { id: 'u', username: 'u' },
  });
  await expect(sdk.edits.commit('doc', { plan, digest: 'a'.repeat(64) })).rejects.toMatchObject({
    kind: 'unknown_outcome',
  });
  const invalid = await client(async () => new Response('not json', { status: 200 }));
  await expect(invalid.edits.commit('doc', { plan, digest: 'a'.repeat(64) })).rejects.toMatchObject({
    kind: 'unknown_outcome',
  });
});
