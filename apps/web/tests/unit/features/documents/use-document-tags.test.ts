// @vitest-environment jsdom
import { createApiClient } from '@dontskb/api-client';
import { describe, expect, it } from 'vitest';

import { createDocumentTagsApi } from '../../../../src/features/documents/use-document-tags';

describe('document tags API', () => {
  it('uses the generated workspace and document tag endpoints', async () => {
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
            id: '00000000-0000-4000-8000-000000000001',
            name: 'TypeScript',
            normalizedName: 'typescript',
          },
        ],
      });
    };
    const api = createDocumentTagsApi(createApiClient('https://api.example.test', fetch));

    await expect(api.listWorkspaceTags('type')).resolves.toEqual([
      { name: 'TypeScript', normalizedName: 'typescript' },
    ]);
    await expect(api.listDocumentTags('document-1')).resolves.toEqual([
      { name: 'TypeScript', normalizedName: 'typescript' },
    ]);
    await expect(api.replaceDocumentTags('document-1', ['TypeScript'])).resolves.toEqual([
      { name: 'TypeScript', normalizedName: 'typescript' },
    ]);
    expect(requests).toEqual([
      { method: 'GET', url: 'https://api.example.test/api/v1/tags?q=type', body: undefined },
      { method: 'GET', url: 'https://api.example.test/api/v1/documents/document-1/tags', body: undefined },
      {
        method: 'PUT',
        url: 'https://api.example.test/api/v1/documents/document-1/tags',
        body: { names: ['TypeScript'] },
      },
    ]);
  });

  it('omits an empty workspace tag query and surfaces problem details', async () => {
    const requestedUrls: string[] = [];
    const fetch: typeof globalThis.fetch = async input => {
      const request = input instanceof Request ? input : new Request(input);
      requestedUrls.push(request.url);
      return Response.json(
        {
          type: 'https://dontskb.local/problems/document-not-found',
          title: 'Document not found',
          status: 404,
          code: 'DOCUMENT_NOT_FOUND',
          detail: 'Document missing was not found.',
        },
        { status: 404 },
      );
    };
    const api = createDocumentTagsApi(createApiClient('https://api.example.test', fetch));

    await expect(api.listWorkspaceTags()).rejects.toThrow('Document missing was not found.');
    expect(requestedUrls).toEqual(['https://api.example.test/api/v1/tags']);
  });
});
