import { createApiClient } from '@dontskb/api-client';
import { createEmptyDocument } from '@dontskb/editor';
import { describe, expect, it } from 'vitest';

import { DocumentConflictError } from './save-controller';
import { createDocumentApi } from './use-document';

function documentResponse(revision = 3) {
  return {
    id: 'doc-1',
    workspaceId: 'workspace-1',
    title: 'Today',
    parentId: null,
    sortOrder: 'a0',
    content: createEmptyDocument('block-1'),
    contentSchemaVersion: 1,
    revision,
    status: 'active',
    createdAt: '2026-09-05T00:00:00.000Z',
    updatedAt: '2026-09-05T00:00:00.000Z',
  };
}

describe('createDocumentApi', () => {
  it('uses the generated versioned path and returns canonical editor content', async () => {
    const requestedUrls: string[] = [];
    const fetch: typeof globalThis.fetch = async (input) => {
      requestedUrls.push(input instanceof Request ? input.url : String(input));
      return new Response(JSON.stringify(documentResponse()), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const api = createDocumentApi(createApiClient('https://api.example.test', fetch));

    const document = await api.getDocument('doc-1');

    expect(requestedUrls).toEqual(['https://api.example.test/api/v1/documents/doc-1']);
    expect(document.content).toEqual(createEmptyDocument('block-1'));
  });

  it('maps a generated-client 409 response to the controller conflict boundary', async () => {
    const fetch: typeof globalThis.fetch = async () => new Response(JSON.stringify({
      type: 'https://dontskb.local/problems/document-revision-conflict',
      title: 'Document revision conflict',
      status: 409,
      code: 'DOCUMENT_REVISION_CONFLICT',
      detail: 'The document changed after revision 3.',
    }), {
      status: 409,
      headers: { 'content-type': 'application/problem+json' },
    });
    const api = createDocumentApi(createApiClient('https://api.example.test', fetch));

    await expect(api.updateDocument({
      documentId: 'doc-1',
      baseRevision: 3,
      content: createEmptyDocument('block-1'),
    })).rejects.toBeInstanceOf(DocumentConflictError);
  });
});
