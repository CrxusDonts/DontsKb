import { describe, expect, expectTypeOf, it } from 'vitest';

import { createApiClient } from '@dontskb/api-client';
import type { components, operations, paths } from '@dontskb/api-client';

describe('@dontskb/api-client', () => {
  it('types parent-aware creation and its documented responses', () => {
    expectTypeOf<components['schemas']['CreateDocumentDto']['parentId']>().toEqualTypeOf<string | null | undefined>();
    expectTypeOf<components['schemas']['CreateDocumentDto']['operationId']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<keyof operations['DocumentController_create']['responses']>().toEqualTypeOf<201 | 400 | 404 | 409>();
  });

  it('exposes typed document tree and move operations', async () => {
    const documentId = '00000000-0000-4000-8000-000000000001';
    const workspaceId = '00000000-0000-4000-8000-000000000002';
    const requests: Array<{ method: string; url: string }> = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      requests.push({ method: request.method, url: request.url });
      const isTree = request.url.endsWith('/api/v1/documents/tree');
      return Response.json(
        isTree
          ? {
              items: [
                {
                  id: documentId,
                  workspaceId,
                  title: 'Page',
                  parentId: null,
                  sortOrder: 'a0',
                  revision: 1,
                  status: 'active',
                  updatedAt: '2026-09-05T00:00:00.000Z',
                },
              ],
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
            },
      );
    };
    const client = createApiClient('https://api.example.test', fetch);

    const tree = await client.GET('/api/v1/documents/tree');
    const moved = await client.POST('/api/v1/documents/{id}/move', {
      params: { path: { id: documentId } },
      body: { baseRevision: 1, targetParentId: null, beforeDocumentId: null },
    });

    expect(tree.data?.items).toEqual([expect.objectContaining({ id: documentId, workspaceId, parentId: null })]);
    expect(moved.data).toEqual(expect.objectContaining({ id: documentId, revision: 2 }));
    expect(requests).toEqual([
      { method: 'GET', url: 'https://api.example.test/api/v1/documents/tree' },
      { method: 'POST', url: `https://api.example.test/api/v1/documents/${documentId}/move` },
    ]);
  });

  it('exposes typed workspace and document tag operations', async () => {
    expectTypeOf<paths['/api/v1/tags']['get']>().not.toBeNever();
    expectTypeOf<paths['/api/v1/documents/{id}/tags']['get']>().not.toBeNever();
    expectTypeOf<paths['/api/v1/documents/{id}/tags']['put']>().not.toBeNever();

    const documentId = '00000000-0000-4000-8000-000000000001';
    const requests: Array<{ method: string; url: string; body: unknown }> = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      requests.push({
        method: request.method,
        url: request.url,
        body: request.method === 'PUT' ? await request.clone().json() : undefined,
      });
      return Response.json({
        items: [
          {
            id: '00000000-0000-4000-8000-000000000002',
            name: 'TypeScript',
            normalizedName: 'typescript',
          },
        ],
      });
    };
    const client = createApiClient('https://api.example.test', fetch);

    const workspaceTags = await client.GET('/api/v1/tags', {
      params: { query: { q: 'type' } },
    });
    const documentTags = await client.GET('/api/v1/documents/{id}/tags', {
      params: { path: { id: documentId } },
    });
    const replacedTags = await client.PUT('/api/v1/documents/{id}/tags', {
      params: { path: { id: documentId } },
      body: { names: ['TypeScript'] },
    });

    expect(workspaceTags.data?.items[0]?.normalizedName).toBe('typescript');
    expect(documentTags.data?.items[0]?.name).toBe('TypeScript');
    expect(replacedTags.data?.items[0]?.id).toBe('00000000-0000-4000-8000-000000000002');
    expect(requests).toEqual([
      { method: 'GET', url: 'https://api.example.test/api/v1/tags?q=type', body: undefined },
      { method: 'GET', url: `https://api.example.test/api/v1/documents/${documentId}/tags`, body: undefined },
      {
        method: 'PUT',
        url: `https://api.example.test/api/v1/documents/${documentId}/tags`,
        body: { names: ['TypeScript'] },
      },
    ]);
  });

  it('exposes the typed ranked search operation and serializes its cursor parameters', async () => {
    expectTypeOf<paths['/api/v1/search']['get']>().not.toBeNever();
    expectTypeOf<components['schemas']['SearchResultDto']['matchedBy']>().toEqualTypeOf<'title' | 'tag' | 'body'>();

    const cursor = 'opaque-cursor';
    const requests: string[] = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      requests.push(request.url);
      return Response.json({
        items: [
          {
            documentId: '00000000-0000-4000-8000-000000000001',
            title: 'Architecture',
            snippet: 'Architecture result',
            sourceBlockId: 'architecture-block',
            matchedBy: 'title',
            score: 1000,
            updatedAt: '2026-09-05T04:00:00.000Z',
          },
        ],
        nextCursor: null,
      });
    };
    const client = createApiClient('https://api.example.test', fetch);

    const response = await client.GET('/api/v1/search', {
      params: { query: { q: 'architecture', cursor, limit: 20 } },
    });

    expect(response.data?.items[0]).toMatchObject({
      sourceBlockId: 'architecture-block',
      matchedBy: 'title',
      score: 1000,
    });
    expect(requests).toEqual(['https://api.example.test/api/v1/search?q=architecture&cursor=opaque-cursor&limit=20']);
  });

  it('exposes the authenticated selected-document ZIP operation with its request body', async () => {
    expectTypeOf<paths['/api/v1/exports/documents']['post']>().not.toBeNever();
    const bytes = Uint8Array.of(0x50, 0x4b, 0x05, 0x06);
    const selection = {
      documentIds: ['00000000-0000-4000-8000-000000000001'],
      includeDescendants: true,
    };
    let requestView: { method: string; url: string; body: unknown } | undefined;
    const client = createApiClient('https://api.example.test', async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      requestView = {
        method: request.method,
        url: request.url,
        body: await request.clone().json(),
      };
      return new Response(bytes, {
        headers: {
          'content-type': 'application/zip',
          'content-disposition': 'attachment; filename="dontskb-export-2026-09-07.zip"',
        },
      });
    });

    const response = await client.POST('/api/v1/exports/documents', {
      body: selection,
      parseAs: 'blob',
    });

    expect(requestView).toEqual({
      method: 'POST',
      url: 'https://api.example.test/api/v1/exports/documents',
      body: selection,
    });
    expect(response.data).toBeInstanceOf(Blob);
    expect(new Uint8Array(await (response.data as unknown as Blob).arrayBuffer())).toEqual(bytes);
    expect(response.response.headers.get('content-disposition')).toContain('dontskb-export-2026-09-07.zip');
  });
});
