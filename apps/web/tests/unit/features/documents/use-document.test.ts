// @vitest-environment jsdom
import { createBackendClient } from '@dontskb/api-client';
import { CURRENT_CONTENT_SCHEMA_VERSION, createEmptyDocument } from '@dontskb/editor';
import { describe, expect, it } from 'vitest';
import { DocumentConflictError } from '../../../../src/features/documents/editing/save-controller';
import { createDocumentApi, DocumentNotFoundError } from '../../../../src/features/documents/use-document';

const body = createEmptyDocument('block-1');
const snapshot = {
  id: 'doc-1',
  ownerId: 'alice',
  title: 'Title',
  content: { schemaVersion: 4, editor: body },
  revision: 3,
  createdAt: '2026-11-07T00:00:00Z',
  updatedAt: '2026-11-07T00:00:00Z',
};
const success = (data: unknown, status = 200) => Response.json({ code: 'success', desc: '成功', data }, { status });

describe('Java document adapter', () => {
  it('restores native editor JSON without fabricated workspace fields', async () => {
    const api = createDocumentApi(createBackendClient('https://kb.test', async () => success(snapshot)));
    const document = await api.getDocument('doc-1');
    expect(document.content).toEqual(body);
    expect(document.ownerId).toBe('alice');
    expect(document).not.toHaveProperty('workspaceId');
    expect(document.contentSchemaVersion).toBe(CURRENT_CONTENT_SCHEMA_VERSION);
  });
  it('sends a full native snapshot and preserves idempotent creation input', async () => {
    const requests: Request[] = [];
    const api = createDocumentApi(
      createBackendClient('https://kb.test', async input => {
        const request = input as Request;
        requests.push(request.clone());
        return success(snapshot, request.method === 'POST' ? 201 : 200);
      }),
    );
    await api.updateDocument({ documentId: 'doc-1', title: 'Title', content: body, baseRevision: 3 });
    expect(requests[0]!.method).toBe('PUT');
    expect(await requests[0]!.json()).toEqual({
      title: 'Title',
      content: { schemaVersion: 4, editor: body },
      baseRevision: 3,
    });
    await api.createDocument({
      operationId: '11111111-1111-4111-8111-111111111111',
      title: 'Title',
      content: body,
      parentId: null,
    });
    expect(await requests[1]!.json()).toEqual({
      operationId: '11111111-1111-4111-8111-111111111111',
      title: 'Title',
      content: { schemaVersion: 4, editor: body },
      parentId: null,
    });
  });
  it('maps revision rejection and hides missing documents', async () => {
    let status = 409;
    const api = createDocumentApi(
      createBackendClient('https://kb.test', async () =>
        Response.json({ code: 'revision_conflict', desc: '冲突', data: null }, { status }),
      ),
    );
    await expect(
      api.updateDocument({ documentId: 'doc-1', title: 'Title', content: body, baseRevision: 3 }),
    ).rejects.toBeInstanceOf(DocumentConflictError);
    status = 404;
    await expect(api.getDocument('doc-1')).rejects.toBeInstanceOf(DocumentNotFoundError);
  });
  it('moves using an integer sibling position and returns navigation without body revisions', async () => {
    const requests: Request[] = [];
    const nodes = [
      { id: 'doc-1', title: 'One', parentId: null, position: 0 },
      { id: 'doc-2', title: 'Two', parentId: null, position: 1 },
    ];
    const api = createDocumentApi(
      createBackendClient('https://kb.test', async input => {
        requests.push((input as Request).clone());
        return success(nodes);
      }),
    );
    const tree = await api.listDocumentTree();
    expect(tree[0]).not.toHaveProperty('revision');
    const moved = await api.moveDocument({ documentId: 'doc-2', targetParentId: null, beforeDocumentId: 'doc-1' });
    expect(moved).toHaveLength(2);
    expect(requests.at(-1)!.url).toBe('https://kb.test/api/v1/document-tree/doc-2/position');
    expect(await requests.at(-1)!.json()).toEqual({ parentId: null, position: 0 });
  });
  it('forwards request cancellation and rejects legacy body versions rather than dropping nodes', async () => {
    const controller = new AbortController();
    const transport: typeof fetch = async input => {
      const signal = (input as Request).signal;
      signal.throwIfAborted();
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')));
      });
    };
    const api = createDocumentApi(createBackendClient('https://kb.test', transport));
    const request = api.getDocument('doc-1', controller.signal);
    const assertion = expect(request).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await assertion;
    const old = createDocumentApi(
      createBackendClient('https://kb.test', async () =>
        success({ ...snapshot, content: { schemaVersion: 1, root: body } }),
      ),
    );
    await expect(old.getDocument('doc-1')).rejects.toThrow(/版本/);
  });
});
