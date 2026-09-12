// @vitest-environment jsdom
import { createApiClient } from '@dontskb/api-client';
import { createEmptyDocument } from '@dontskb/editor';
import { describe, expect, it } from 'vitest';

import { DocumentConflictError } from '../../../../src/features/documents/save-controller';
import {
  createDocumentApi,
  DocumentMoveConflictError,
  DocumentNotFoundError,
} from '../../../../src/features/documents/use-document';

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
  it('forwards cancellation to an in-flight HTTP request', async () => {
    const controller = new AbortController();
    let started!: () => void;
    const ready = new Promise<void>(resolve => {
      started = resolve;
    });
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      return new Promise<Response>((_resolve, reject) => {
        request.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')));
        started();
      });
    };
    const api = createDocumentApi(createApiClient('https://api.example.test', fetch));
    const request = api.getDocument('doc-1', controller.signal);
    const assertion = expect(request).rejects.toMatchObject({ name: 'AbortError' });
    await ready;
    controller.abort();
    await assertion;
  });

  it('uses the generated versioned path and returns canonical editor content', async () => {
    const requestedUrls: string[] = [];
    const fetch: typeof globalThis.fetch = async input => {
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
    expect(document.contentSchemaVersion).toBe(1);
  });

  it('maps a generated-client 409 response to the controller conflict boundary', async () => {
    const fetch: typeof globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          type: 'https://dontskb.local/problems/document-revision-conflict',
          title: 'Document revision conflict',
          status: 409,
          code: 'DOCUMENT_REVISION_CONFLICT',
          detail: 'The document changed after revision 3.',
        }),
        {
          status: 409,
          headers: { 'content-type': 'application/problem+json' },
        },
      );
    const api = createDocumentApi(createApiClient('https://api.example.test', fetch));

    await expect(
      api.updateDocument({
        documentId: 'doc-1',
        baseRevision: 3,
        content: createEmptyDocument('block-1'),
      }),
    ).rejects.toBeInstanceOf(DocumentConflictError);
  });

  it('maps a missing document response so cached content cannot remain editable', async () => {
    const fetch: typeof globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          status: 404,
          code: 'DOCUMENT_NOT_FOUND',
          detail: 'The document was not found.',
        }),
        {
          status: 404,
          headers: { 'content-type': 'application/problem+json' },
        },
      );
    const api = createDocumentApi(createApiClient('https://api.example.test', fetch));

    await expect(api.getDocument('doc-1')).rejects.toBeInstanceOf(DocumentNotFoundError);
  });

  it('lists the generated document tree and keeps the workspace boundary on each item', async () => {
    const requestedUrls: string[] = [];
    const response = documentResponse();
    const fetch: typeof globalThis.fetch = async input => {
      requestedUrls.push(input instanceof Request ? input.url : String(input));
      return new Response(JSON.stringify({ items: [response] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const api = createDocumentApi(createApiClient('https://api.example.test', fetch));

    await expect(api.listDocumentTree()).resolves.toEqual([
      {
        id: 'doc-1',
        workspaceId: 'workspace-1',
        title: 'Today',
        parentId: null,
        sortOrder: 'a0',
        revision: 3,
      },
    ]);
    expect(requestedUrls).toEqual(['https://api.example.test/api/v1/documents/tree']);
  });

  it('sends parent-aware creates through the generated request body', async () => {
    let requestBody: unknown;
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      requestBody = await request.clone().json();
      return new Response(JSON.stringify(documentResponse(1)), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    };
    const api = createDocumentApi(createApiClient('https://api.example.test', fetch));

    await api.createDocument({
      title: 'Nested page',
      content: createEmptyDocument('block-1'),
      parentId: 'parent-1',
    });

    expect(requestBody).toEqual({
      title: 'Nested page',
      content: createEmptyDocument('block-1'),
      contentSchemaVersion: 7,
      parentId: 'parent-1',
    });
  });

  it('moves a document through the generated endpoint and maps move conflicts', async () => {
    const requests: Array<{ url: string; body: unknown }> = [];
    let conflict = false;
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      requests.push({
        url: request.url,
        body: await request.clone().json(),
      });
      if (conflict) {
        return new Response(
          JSON.stringify({
            type: 'https://dontskb.local/problems/document-revision-conflict',
            title: 'Document revision conflict',
            status: 409,
            code: 'DOCUMENT_REVISION_CONFLICT',
            detail: 'The document changed after revision 3.',
          }),
          {
            status: 409,
            headers: { 'content-type': 'application/problem+json' },
          },
        );
      }
      return new Response(
        JSON.stringify({
          ...documentResponse(4),
          title: 'Moved server title',
          content: createEmptyDocument('moved-server-block'),
          updatedAt: '2026-09-05T00:01:00.000Z',
          parentId: 'parent-1',
          sortOrder: 'b0',
        }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        },
      );
    };
    const api = createDocumentApi(createApiClient('https://api.example.test', fetch));
    const input = {
      documentId: 'doc-1',
      baseRevision: 3,
      targetParentId: 'parent-1',
      beforeDocumentId: null,
    };

    await expect(api.moveDocument(input)).resolves.toEqual({
      id: 'doc-1',
      workspaceId: 'workspace-1',
      title: 'Moved server title',
      content: createEmptyDocument('moved-server-block'),
      contentSchemaVersion: 1,
      updatedAt: '2026-09-05T00:01:00.000Z',
      parentId: 'parent-1',
      sortOrder: 'b0',
      revision: 4,
    });
    expect(requests[0]).toEqual({
      url: 'https://api.example.test/api/v1/documents/doc-1/move',
      body: { baseRevision: 3, targetParentId: 'parent-1', beforeDocumentId: null },
    });

    conflict = true;
    await expect(api.moveDocument(input)).rejects.toBeInstanceOf(DocumentMoveConflictError);
  });
});
