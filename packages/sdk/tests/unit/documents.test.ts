import { createApiClient } from '@dontskb/api-client';
import { describe, expect, it, vi } from 'vitest';
import { createDocuments, createSearch } from '../../src/documents.js';
import type { SdkContext } from '../../src/context.js';
import { SdkError } from '../../src/errors.js';
function fixture() {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ items: [], cursor: 'next+/=' }));
  const api = createApiClient('https://kb.example/prefix', fetcher);
  const call: SdkContext['call'] = async operation => (await operation(api)).data!;
  const ctx = { call: vi.fn(call) } as unknown as SdkContext;
  return { ctx, fetcher };
}
describe('document and search endpoints', () => {
  it('encodes query values and preserves returned cursors', async () => {
    const { ctx, fetcher } = fixture();
    const result = await createSearch(ctx).query({ q: '中文 + & /', tag: 'x&y', cursor: 'opaque+/=', limit: 20 });
    const request = fetcher.mock.calls[0]?.[0] as Request;
    const url = new URL(request.url);
    expect(url.pathname).toBe('/prefix/api/v1/search');
    expect(url.searchParams.get('q')).toBe('中文 + & /');
    expect(url.searchParams.get('cursor')).toBe('opaque+/=');
    expect(url.searchParams.get('tag')).toBe('x&y');
    expect(result).toMatchObject({ cursor: 'next+/=' });
    expect(ctx.call).toHaveBeenCalledWith(expect.any(Function), { retry: 'safe' });
  });
  it('routes document, blocks, tree and version reads with cancellation and safe retry', async () => {
    const { ctx, fetcher } = fixture();
    const docs = createDocuments(ctx);
    const signal = new AbortController().signal;
    await docs.get('doc', { signal });
    await docs.tree();
    await docs.blocks('doc', { blockId: '块 +&' });
    await docs.read('doc', { view: 'outline', blockId: '块 +&', cursor: 'opaque+/=' });
    await docs.listVersions('doc', { cursor: 'v+/=', limit: 10 });
    await docs.getVersion('doc', 'version');
    const urls = fetcher.mock.calls.map(([request]) => new URL((request as Request).url));
    expect(urls.map(url => url.pathname)).toEqual([
      '/prefix/api/v1/documents/doc',
      '/prefix/api/v1/documents/tree',
      '/prefix/api/v1/documents/doc/blocks',
      '/prefix/api/v1/documents/doc/content',
      '/prefix/api/v1/documents/doc/versions',
      '/prefix/api/v1/documents/doc/versions/version',
    ]);
    expect(urls[2]?.searchParams.get('blockId')).toBe('块 +&');
    expect(urls[3]?.searchParams.get('view')).toBe('outline');
    expect(urls[3]?.searchParams.get('cursor')).toBe('opaque+/=');
    expect(urls[4]?.searchParams.get('cursor')).toBe('v+/=');
    expect(ctx.call).toHaveBeenCalledWith(expect.any(Function), { signal, retry: 'safe' });
  });
  it('sends lifecycle bodies without enabling unsafe write retries', async () => {
    const { ctx, fetcher } = fixture();
    const docs = createDocuments(ctx);
    await docs.create({ title: 'New' });
    await docs.move('doc', { baseRevision: 3, targetParentId: null, beforeDocumentId: null });
    await docs.trash('doc', { baseRevision: 4 });
    await docs.restore('doc', { baseRevision: 5 });
    await docs.compile('doc', {
      baseRevision: 6,
      title: 'Renamed',
      edits: [{ type: 'replace_text', blockId: 'p1', find: 'a', replace: 'b' }],
    });
    const requests = fetcher.mock.calls.map(([request]) => request as Request);
    expect(requests.map(request => request.method)).toEqual(['POST', 'POST', 'POST', 'POST', 'POST']);
    expect(new URL(requests[4]!.url).pathname).toBe('/prefix/api/v1/documents/doc/edits/compile');
    expect(await requests[4]!.json()).toEqual({
      baseRevision: 6,
      title: 'Renamed',
      edits: [{ type: 'replace_text', blockId: 'p1', find: 'a', replace: 'b' }],
    });
    expect(vi.mocked(ctx.call).mock.calls.every(([, options]) => options?.retry === 'never')).toBe(true);
  });
  it('propagates typed errors unchanged', async () => {
    const { ctx } = fixture();
    const error = new SdkError('revision_conflict', 'Conflict');
    vi.mocked(ctx.call).mockRejectedValue(error);
    await expect(createDocuments(ctx).trash('doc', { baseRevision: 1 })).rejects.toBe(error);
  });
});
