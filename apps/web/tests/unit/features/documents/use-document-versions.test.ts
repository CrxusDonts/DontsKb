// @vitest-environment jsdom
import { createBackendClient } from '@dontskb/api-client';
import { createEmptyDocument } from '@dontskb/editor';
import { describe, expect, it } from 'vitest';
import { DocumentConflictError } from '../../../../src/features/documents/editing/save-controller';
import { createDocumentVersionApi } from '../../../../src/features/documents/history/use-document-versions';

const body = createEmptyDocument('history-block');
const entry = {
  revision: 3,
  title: 'Historical title',
  contentSchemaVersion: 4,
  savedAt: '2026-11-07T00:00:00Z',
  checkpointedAt: '2026-11-07T00:00:01Z',
  summary: 'Before rewrite',
};
const success = (data: unknown, status = 200) => Response.json({ code: 'success', desc: '成功', data }, { status });
describe('Java history adapter', () => {
  it('uses revision paths and real cursor/checkpoint metadata without inventing version identities', async () => {
    const requests: Request[] = [];
    const api = createDocumentVersionApi(
      createBackendClient('https://kb.test', async input => {
        const request = input as Request;
        requests.push(request.clone());
        if (request.url.endsWith('/restore'))
          return success({
            id: 'doc-1',
            ownerId: 'alice',
            title: entry.title,
            content: { schemaVersion: 4, editor: body },
            revision: 8,
            createdAt: entry.savedAt,
            updatedAt: entry.savedAt,
          });
        if (request.method === 'POST') return success(entry, 201);
        if (request.url.endsWith('/3'))
          return success({
            documentId: 'doc-1',
            revision: 3,
            title: entry.title,
            content: { schemaVersion: 4, editor: body },
            savedAt: entry.savedAt,
          });
        return success({ items: [entry], nextCursor: '2' });
      }),
    );
    const list = await api.list('doc-1', { cursor: '4', limit: 20 });
    expect(list.items[0]).toMatchObject(entry);
    expect(list.items[0]).not.toHaveProperty('id');
    expect(list.items[0]).not.toHaveProperty('actorId');
    expect(list.nextCursor).toBe('2');
    const snapshot = await api.get('doc-1', '3');
    expect(snapshot.content).toEqual(body);
    expect(snapshot.documentId).toBe('doc-1');
    await api.checkpoint('doc-1', 7);
    expect(await requests[2]!.json()).toEqual({ baseRevision: 7 });
    expect((await api.restore('doc-1', '3', 7)).revision).toBe(8);
    expect(requests.map(request => request.url)).toEqual([
      'https://kb.test/api/v1/documents/doc-1/versions?limit=20&cursor=4',
      'https://kb.test/api/v1/documents/doc-1/versions/3',
      'https://kb.test/api/v1/documents/doc-1/versions',
      'https://kb.test/api/v1/documents/doc-1/versions/3/restore',
    ]);
  });
  it('preserves conflict boundaries and rejects nonrevision UI keys without sending a request', async () => {
    let calls = 0;
    const api = createDocumentVersionApi(
      createBackendClient('https://kb.test', async () => {
        calls += 1;
        return Response.json({ code: 'revision_conflict', desc: '冲突', data: null }, { status: 409 });
      }),
    );
    await expect(api.restore('doc-1', '3', 7)).rejects.toBeInstanceOf(DocumentConflictError);
    await expect(api.checkpoint('doc-1', 7)).rejects.toBeInstanceOf(DocumentConflictError);
    await expect(api.get('doc-1', 'version-uuid')).rejects.toThrow(/修订/);
    expect(calls).toBe(2);
  });
  it('rejects unsupported body envelopes without silently losing historical content', async () => {
    const api = createDocumentVersionApi(
      createBackendClient('https://kb.test', async () =>
        success({ documentId: 'doc-1', ...entry, content: { schemaVersion: 2, root: {} } }),
      ),
    );
    await expect(api.get('doc-1', '3')).rejects.toThrow(/版本/);
  });
});
