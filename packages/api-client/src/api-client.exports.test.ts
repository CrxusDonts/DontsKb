import { describe, expect, expectTypeOf, it } from 'vitest';

import { createApiClient } from '@dontskb/api-client';
import type { components, operations } from '@dontskb/api-client';

describe('@dontskb/api-client', () => {
  it('exports its configured client factory by package name', () => {
    const client = createApiClient('https://api.example.test');

    expect(client.GET).toBeTypeOf('function');
  });

  it('types parent-aware creation and its documented responses', () => {
    expectTypeOf<components['schemas']['CreateDocumentDto']['parentId']>()
      .toEqualTypeOf<string | null | undefined>();
    expectTypeOf<keyof operations['DocumentController_create']['responses']>()
      .toEqualTypeOf<201 | 400 | 404>();
  });

  it('exposes typed document tree and move operations', async () => {
    const documentId = '00000000-0000-4000-8000-000000000001';
    const workspaceId = '00000000-0000-4000-8000-000000000002';
    const requests: Array<{ method: string; url: string }> = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      requests.push({ method: request.method, url: request.url });
      const isTree = request.url.endsWith('/api/v1/documents/tree');
      return Response.json(isTree
        ? {
            items: [{
              id: documentId,
              workspaceId,
              title: 'Page',
              parentId: null,
              sortOrder: 'a0',
              revision: 1,
              status: 'active',
              updatedAt: '2026-09-05T00:00:00.000Z',
            }],
          }
        : {
            id: documentId,
            workspaceId,
            title: 'Page',
            parentId: null,
            sortOrder: 'a0',
            content: { type: 'doc', content: [] },
            contentSchemaVersion: 1,
            revision: 2,
            status: 'active',
            createdAt: '2026-09-05T00:00:00.000Z',
            updatedAt: '2026-09-05T00:01:00.000Z',
          });
    };
    const client = createApiClient('https://api.example.test', fetch);

    const tree = await client.GET('/api/v1/documents/tree');
    const moved = await client.POST('/api/v1/documents/{id}/move', {
      params: { path: { id: documentId } },
      body: { baseRevision: 1, targetParentId: null, beforeDocumentId: null },
    });

    expect(tree.data?.items).toEqual([
      expect.objectContaining({ id: documentId, workspaceId, parentId: null }),
    ]);
    expect(moved.data).toEqual(expect.objectContaining({ id: documentId, revision: 2 }));
    expect(requests).toEqual([
      { method: 'GET', url: 'https://api.example.test/api/v1/documents/tree' },
      { method: 'POST', url: `https://api.example.test/api/v1/documents/${documentId}/move` },
    ]);
  });
});
