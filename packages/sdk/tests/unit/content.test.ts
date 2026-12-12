import { expect, it, vi } from 'vitest';
import { createClient } from '../../src/client.js';

const plan = {
  operationId: '00000000-0000-4000-8000-000000000001',
  baseRevision: 3,
  operations: [
    { type: 'replace_text' as const, blockId: 'p', text: 'old', replacement: 'new', expectedOccurrences: 1 },
  ],
};
const evidence = {
  documentId: 'doc',
  operationId: plan.operationId,
  baseRevision: plan.baseRevision,
  resultHash: 'b'.repeat(64),
  changedBlockIds: ['p'],
  changedBlockCount: 1,
  truncated: false,
};
const preview = { ...evidence, title: 'Title', digest: 'a'.repeat(64), warnings: [] };
const receipt = { ...evidence, revision: 4, replayed: false };
const ok = (data: unknown) => Response.json({ code: 'success', desc: 'ok', data });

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
    return ok(requests.length === 4 ? receipt : preview);
  });
  await sdk.content.read('doc', { view: 'outline', blockId: 'p', limit: 256, cursor: 'opaque' });
  await sdk.content.block('doc', 'p');
  await sdk.edits.preview('doc', plan);
  await sdk.edits.commit('doc', { plan, preview });
  expect(new URL(requests[0]!.url).searchParams.get('limit')).toBe('256');
  expect(new URL(requests[1]!.url).pathname).toBe('/api/v1/documents/doc/blocks/p');
  expect(await requests[2]!.json()).toEqual(plan);
  expect(await requests[3]!.json()).toEqual({ plan, digest: preview.digest });
});
it.each(['network', 'server'] as const)(
  'marks a sent commit %s failure unknown and never retries automatically',
  async kind => {
    const fetcher = vi.fn(async () => {
      if (kind === 'network') throw new TypeError('fetch failed');
      return Response.json({ code: 'internal_error', desc: 'busy', data: null }, { status: 503 });
    });
    const sdk = await client(fetcher);
    await expect(sdk.edits.commit('doc', { plan, preview })).rejects.toMatchObject({
      kind: 'unknown_outcome',
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  },
);
it('does not label pre-send missing authentication as an unknown write', async () => {
  const fetcher = vi.fn();
  const sdk = createClient({ baseUrl: 'https://java.example', fetch: fetcher });
  await expect(sdk.edits.commit('doc', { plan, preview })).rejects.toMatchObject({
    kind: 'session_required',
  });
  expect(fetcher).not.toHaveBeenCalled();
});
it('distinguishes pre-aborted requests from cancellation after sending commit', async () => {
  const cancelled = new AbortController();
  cancelled.abort();
  const fetcher = vi.fn();
  const first = await client(fetcher);
  await expect(first.edits.commit('doc', { plan, preview }, { signal: cancelled.signal })).rejects.toMatchObject({
    kind: 'abort',
  });
  expect(fetcher).not.toHaveBeenCalled();
  const controller = new AbortController();
  const second = await client(async (input, init) => {
    const request = input instanceof Request && init === undefined ? input : new Request(input, init);
    return new Promise((_resolve, reject) => {
      request.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
      controller.abort();
    });
  });
  await expect(second.edits.commit('doc', { plan, preview }, { signal: controller.signal })).rejects.toMatchObject({
    kind: 'unknown_outcome',
  });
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
  await expect(sdk.edits.commit('doc', { plan, preview })).rejects.toMatchObject({
    kind: 'unknown_outcome',
  });
  const invalid = await client(async () => new Response('not json', { status: 200 }));
  await expect(invalid.edits.commit('doc', { plan, preview })).rejects.toMatchObject({
    kind: 'unknown_outcome',
  });
});

it.each([
  null,
  { documentId: 'doc', revision: 4 },
  ...Object.entries({
    documentId: 'other',
    operationId: 'other',
    baseRevision: 2,
    revision: 5,
    replayed: 'yes',
    resultHash: 'c'.repeat(64),
    changedBlockIds: ['other'],
    changedBlockCount: 2,
    truncated: true,
  }).map(([key, value]) => ({ ...receipt, [key]: value })),
])('treats an unverifiable edit receipt as unknown without replaying it (%#)', async data => {
  const fetcher = vi.fn(async () => ok(data));
  const sdk = await client(fetcher);
  await expect(sdk.edits.commit('doc', { plan, preview })).rejects.toMatchObject({
    kind: 'unknown_outcome',
    code: 'outcome_unknown',
    recovery: { retryable: true },
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('rejects unrelated or inconsistent previews before dispatch', async () => {
  const fetcher = vi.fn();
  const sdk = await client(fetcher);
  for (const change of [
    { documentId: 'other' },
    { operationId: 'other' },
    { baseRevision: 7 },
    { truncated: true },
    { changedBlockCount: 2 },
    { resultHash: 'unusable' },
    { digest: '' },
  ]) {
    await expect(sdk.edits.commit('doc', { plan, preview: { ...preview, ...change } })).rejects.toMatchObject({
      kind: 'invalid_input',
    });
  }
  expect(fetcher).not.toHaveBeenCalled();
});

it('uses a snapshot of the plan and preview even when the caller mutates them during replay', async () => {
  const frozen = structuredClone({ plan, preview });
  const sdk = await client(async () => ok({ ...receipt, replayed: true }));
  const pending = sdk.edits.commit('doc', frozen);
  frozen.plan.baseRevision++;
  frozen.preview.changedBlockIds[0] = 'different';
  await expect(pending).resolves.toEqual({ ...receipt, replayed: true });
});

it.each([null, { ...preview, operationId: 'other' }, { ...preview, changedBlockIds: [] }])(
  'rejects an unrelated server preview as a read failure (%#)',
  async data => {
    const sdk = await client(async () => ok(data));
    await expect(sdk.edits.preview('doc', plan)).rejects.toMatchObject({ kind: 'transport' });
  },
);

it.each([0, 200, 201])('accepts a bounded change list for %i changed blocks', async count => {
  const delta = {
    changedBlockIds: Array.from({ length: Math.min(count, 200) }, (_, index) => 'b-' + index),
    changedBlockCount: count,
    truncated: count > 200,
  };
  const result = { ...receipt, ...delta };
  const sdk = await client(async () => ok(result));
  await expect(sdk.edits.commit('doc', { plan, preview: { ...preview, ...delta } })).resolves.toEqual(result);
});
