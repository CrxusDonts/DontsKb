// @vitest-environment jsdom
import { createApiClient } from '@dontskb/api-client';
import { createEmptyDocument } from '@dontskb/editor';
import { describe, expect, it } from 'vitest';

import { DocumentConflictError } from '../../../../src/features/documents/save-controller';
import { createDocumentVersionApi } from '../../../../src/features/documents/use-document-versions';

const documentId = '00000000-0000-4000-8000-000000000001';
const versionId = '00000000-0000-4000-8000-000000000002';

describe('createDocumentVersionApi', () => {
  it('uses generated list, snapshot, checkpoint and restore routes', async () => {
    const requests: Array<{ method: string; url: string; body?: unknown }> = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      requests.push({
        method: request.method,
        url: request.url,
        ...(request.method === 'GET' ? {} : { body: await request.clone().json() }),
      });
      const metadata = {
        id: versionId,
        documentId,
        revision: 3,
        contentSchemaVersion: 1,
        title: 'Version A',
        actorId: '00000000-0000-4000-8000-000000000003',
        source: 'web',
        reason: 'checkpoint',
        summary: 'Version A',
        createdAt: '2026-09-05T00:00:00.000Z',
      };
      if (request.method === 'GET' && request.url.endsWith(`/${versionId}`)) {
        return Response.json({ ...metadata, content: createEmptyDocument('version-block') });
      }
      if (request.method === 'GET') return Response.json({ items: [metadata], nextCursor: 'next-page' });
      if (request.url.endsWith('/restore')) {
        return Response.json({
          id: documentId,
          workspaceId: 'workspace-1',
          title: 'Version A',
          parentId: null,
          sortOrder: 'a0',
          content: createEmptyDocument('version-block'),
          contentSchemaVersion: 1,
          revision: 4,
          status: 'active',
          createdAt: '2026-09-05T00:00:00.000Z',
          updatedAt: '2026-09-05T00:01:00.000Z',
        });
      }
      return Response.json(metadata, { status: 201 });
    };
    const api = createDocumentVersionApi(createApiClient('https://api.example.test', fetch));

    await api.list(documentId, { cursor: 'cursor-a', limit: 20 });
    await api.get(documentId, versionId);
    await api.checkpoint(documentId, 3);
    await expect(api.restore(documentId, versionId, 3)).resolves.toMatchObject({
      revision: 4,
      content: createEmptyDocument('version-block'),
    });

    expect(requests).toEqual([
      {
        method: 'GET',
        url: `https://api.example.test/api/v1/documents/${documentId}/versions?limit=20&cursor=cursor-a`,
      },
      { method: 'GET', url: `https://api.example.test/api/v1/documents/${documentId}/versions/${versionId}` },
      {
        method: 'POST',
        url: `https://api.example.test/api/v1/documents/${documentId}/versions`,
        body: { baseRevision: 3 },
      },
      {
        method: 'POST',
        url: `https://api.example.test/api/v1/documents/${documentId}/versions/${versionId}/restore`,
        body: { baseRevision: 3 },
      },
    ]);
  });

  it('maps a stale restore to the shared document conflict boundary', async () => {
    const fetch: typeof globalThis.fetch = async () => Response.json({ detail: 'stale' }, { status: 409 });
    const api = createDocumentVersionApi(createApiClient('https://api.example.test', fetch));

    await expect(api.restore(documentId, versionId, 2)).rejects.toBeInstanceOf(DocumentConflictError);
  });

  it('validates a historical snapshot against its stored content version', async () => {
    const fetch: typeof globalThis.fetch = async () =>
      Response.json({
        id: versionId,
        documentId,
        revision: 1,
        contentSchemaVersion: 1,
        title: 'Impossible legacy callout',
        actorId: '00000000-0000-4000-8000-000000000003',
        source: 'web',
        reason: 'initial',
        summary: 'Impossible legacy callout',
        createdAt: '2026-09-05T00:00:00.000Z',
        content: {
          type: 'doc',
          content: [
            {
              type: 'callout',
              attrs: { blockId: 'legacy-callout', kind: 'note' },
              content: [{ type: 'paragraph', attrs: { blockId: 'legacy-paragraph' } }],
            },
          ],
        },
      });
    const api = createDocumentVersionApi(createApiClient('https://api.example.test', fetch));

    await expect(api.get(documentId, versionId)).rejects.toThrow(/unknown node type.*callout/);
  });
});
