// @vitest-environment jsdom
import { createBackendClient } from '@dontskb/api-client';
import { describe, expect, it } from 'vitest';
import { createDocumentTagsApi } from '../../../../src/features/documents/tags/use-document-tags';

const tag = { id: 'tag-1', ownerId: 'alice', name: 'TypeScript', createdAt: '2026-11-07T00:00:00Z' };
const success = (data: unknown, status = 200) => Response.json({ code: 'success', desc: '成功', data }, { status });
const missing = () => Response.json({ code: 'not_found', desc: '不存在', data: null }, { status: 404 });
describe('Java document tags adapter', () => {
  it('replaces tags using actual owned IDs, including an exact tag outside the suggestion limit', async () => {
    const requests: Request[] = [];
    const api = createDocumentTagsApi(
      createBackendClient('https://kb.test', async input => {
        const request = input as Request;
        requests.push(request.clone());
        if (request.url.includes('/tags/by-name')) return success(tag);
        if (request.url.endsWith('/tags?limit=100')) {
          return success(Array.from({ length: 100 }, (_, i) => ({ ...tag, id: 'known-' + i, name: 'A' + i })));
        }
        return success([tag]);
      }),
    );
    expect(await api.listWorkspaceTags('TypeScript')).toEqual([
      { id: tag.id, name: tag.name, normalizedName: 'typescript' },
    ]);
    expect(await api.replaceDocumentTags('doc-1', ['TypeScript'])).toEqual([
      { id: tag.id, name: tag.name, normalizedName: 'typescript' },
    ]);
    expect(await requests.at(-1)!.json()).toEqual({ tagIds: ['tag-1'] });
    expect(requests.at(-1)!.url).toBe('https://kb.test/api/v1/documents/doc-1/tags');
  });
  it('keeps already assigned identities without looking up or re-creating their previous names', async () => {
    const requests: Request[] = [];
    const api = createDocumentTagsApi(
      createBackendClient('https://kb.test', async input => {
        const request = input as Request;
        requests.push(request.clone());
        if (request.method === 'GET') return success(tag);
        return success([tag]);
      }),
    );
    const known = Array.from({ length: 19 }, (_, i) => ({
      id: 'id-' + i,
      name: '标签' + i,
      normalizedName: '标签' + i,
    }));
    await api.replaceDocumentTags(
      'doc-1',
      known.map(item => item.name),
      known,
    );
    expect(requests.map(request => request.method)).toEqual(['PUT']);
    expect(await requests[0]!.json()).toEqual({ tagIds: known.map(item => item.id) });
  });

  it('resolves a concurrent tag creation collision instead of inventing or dropping a tag', async () => {
    let reads = 0;
    const writes: unknown[] = [];
    const api = createDocumentTagsApi(
      createBackendClient('https://kb.test', async input => {
        const request = input as Request;
        if (request.url.includes('/tags/by-name')) return ++reads === 1 ? missing() : success(tag);
        writes.push(await request.json());
        return request.method === 'POST'
          ? Response.json({ code: 'tag_exists', desc: '已存在', data: null }, { status: 409 })
          : success([tag]);
      }),
    );
    expect((await api.replaceDocumentTags('doc-1', [' TypeScript ']))[0]!.id).toBe('tag-1');
    expect(writes).toEqual([{ name: 'TypeScript' }, { tagIds: ['tag-1'] }]);
  });
  it('keeps server rejection visible and never sends a replacement after resolution failed', async () => {
    let calls = 0;
    const api = createDocumentTagsApi(
      createBackendClient('https://kb.test', async () => {
        calls += 1;
        return Response.json({ code: 'unavailable', desc: '暂时不可用', data: null }, { status: 503 });
      }),
    );
    await expect(api.replaceDocumentTags('doc-1', ['TypeScript'])).rejects.toThrow('暂时不可用');
    expect(calls).toBe(1);
  });
});
