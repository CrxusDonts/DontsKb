import { createBackendClient } from '@dontskb/api-client';
import { expect, it } from 'vitest';
import {
  createCaptureDocumentApi,
  DocumentCreateUnknown,
} from '../../../../src/features/captures/workflow/capture-document-api';
import { createCaptureWorkflowApi } from '../../../../src/features/captures/workflow/capture-workflow-api';

const content = {
  schemaVersion: 4,
  editor: {
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId: 'material' }, content: [{ type: 'text', text: '# 原始文字' }] }],
  },
};
const frozen = {
  id: 'op',
  mode: 'create',
  title: '材料',
  parentId: null,
  position: null,
  targetDocumentId: null,
  targetBaseRevision: null,
  items: [{ id: 'capture', baseRevision: 2 }],
  content,
  digest: 'a'.repeat(64),
  expiresAt: '2026-11-07T12:00:00Z',
};
const ok = (data: unknown) => Response.json({ code: 'success', desc: '成功', data });
it('previews native material then confirms only its frozen identity and digest; lost receipt retries the same operation', async () => {
  const requests: Request[] = [];
  const api = createCaptureDocumentApi(
    createBackendClient('https://kb.test', async input => {
      const request = input as Request;
      requests.push(request.clone());
      if (requests.length === 1) return ok(frozen);
      if (requests.length === 2) throw new TypeError('lost receipt');
      return ok({
        documentId: 'document',
        revision: 1,
        items: [{ id: 'capture', revision: 3, organizationState: 'organized', trashedAt: null }],
      });
    }),
  );
  const preview = await api.preview('capture', { baseRevision: 2, title: '材料', parentId: null });
  expect(preview.content).toEqual(content.editor);
  expect(await requests[0]!.json()).toMatchObject({
    items: [{ id: 'capture', baseRevision: 2 }],
    mode: 'create',
    title: '材料',
    parentId: null,
  });
  await expect(api.create('capture', preview)).rejects.toBeInstanceOf(DocumentCreateUnknown);
  const receipt = await api.create('capture', preview);
  expect(requests[1]!.url).toBe(requests[2]!.url);
  expect(await requests[2]!.json()).toEqual({ digest: frozen.digest });
  expect(receipt).toMatchObject({ documentId: 'document', captureRevision: 3, webPath: '/documents/document' });
});
it('adding or removing a link uses the latest full association set and its revision, retaining owned trashed links', async () => {
  const requests: Request[] = [];
  const existing = [
    { id: 'trashed', title: '旧页面', revision: 1, trashed: true },
    { id: 'remove', title: '取消', revision: 1, trashed: false },
  ];
  const api = createCaptureDocumentApi(
    createBackendClient('https://kb.test', async input => {
      const request = input as Request;
      requests.push(request.clone());
      return ok({ revision: 8, linkedDocuments: request.method === 'GET' ? existing : [existing[0]] });
    }),
  );
  const links = await api.unlink('capture', 'remove');
  expect(await requests[1]!.json()).toEqual({ baseRevision: 8, documentIds: ['trashed'] });
  expect(links).toEqual([{ documentId: 'trashed', title: '旧页面', status: 'trashed' }]);
});
it('uses truthful batch add semantics and maps a UI return-from-archive operation to unarchive', async () => {
  const requests: Request[] = [];
  const api = createCaptureWorkflowApi(
    createBackendClient('https://kb.test', async input => {
      requests.push((input as Request).clone());
      return ok({ clientOperationId: 'op', action: 'unarchive', items: [] });
    }),
  );
  await api.batch({ clientOperationId: 'op', items: [{ id: 'capture', baseRevision: 2 }], action: 'restore' });
  expect(await requests[0]!.json()).toEqual({
    clientOperationId: 'op',
    items: [{ id: 'capture', baseRevision: 2 }],
    action: 'unarchive',
  });
  await api.batch({
    clientOperationId: 'op2',
    items: [{ id: 'capture', baseRevision: 2 }],
    action: 'link',
    documentId: 'document',
  });
  expect(await requests[1]!.json()).toEqual({
    clientOperationId: 'op2',
    items: [{ id: 'capture', baseRevision: 2 }],
    action: 'link',
    documentIds: ['document'],
  });
});
it('freezes an append against the actual saved target revision without serializing a replacement title or parent', async () => {
  const requests: Request[] = [];
  const api = createCaptureWorkflowApi(
    createBackendClient('https://kb.test', async input => {
      const request = input as Request;
      requests.push(request.clone());
      return request.method === 'GET'
        ? ok({ revision: 9 })
        : ok({ ...frozen, mode: 'append', title: '保留原标题', targetDocumentId: 'target', targetBaseRevision: 9 });
    }),
  );
  const value = await api.appendPreview!({
    clientOperationId: 'op',
    items: [{ id: 'capture', baseRevision: 2 }],
    targetDocumentId: 'target',
  });
  expect(await requests[1]!.json()).toEqual({
    clientOperationId: 'op',
    items: [{ id: 'capture', baseRevision: 2 }],
    mode: 'append',
    targetDocumentId: 'target',
    targetBaseRevision: 9,
  });
  expect(value).toMatchObject({ mode: 'append', title: '保留原标题', content: content.editor });
});

it('confirms a batch preview using only the server id and digest, retaining both on lost response', async () => {
  const requests: Request[] = [];
  const api = createCaptureWorkflowApi(
    createBackendClient('https://kb.test', async input => {
      requests.push((input as Request).clone());
      if (requests.length === 1) throw new TypeError('lost response');
      return ok({ documentId: 'doc', items: [] });
    }),
  );
  const preview = {
    clientOperationId: 'server-preview-id',
    digest: 'frozen-digest',
    items: [{ id: 'capture', baseRevision: 4 }],
    title: '原文',
    parentId: null,
  };
  await expect(api.confirm(preview)).rejects.toThrow('lost response');
  await api.confirm(preview);
  expect(requests.map(request => new URL(request.url).pathname)).toEqual([
    '/api/v1/captures/document-previews/server-preview-id/confirm',
    '/api/v1/captures/document-previews/server-preview-id/confirm',
  ]);
  expect(await requests[0]!.json()).toEqual({ digest: 'frozen-digest' });
  expect(await requests[1]!.json()).toEqual({ digest: 'frozen-digest' });
});

it('restores trashed selections with the native batch restore contract and unchanged operation identity', async () => {
  const requests: Request[] = [];
  const api = createCaptureWorkflowApi(
    createBackendClient('https://kb.test', async input => {
      requests.push((input as Request).clone());
      return ok({ clientOperationId: 'trash-restore-op', action: 'restore', items: [] });
    }),
    true,
  );
  const input = {
    clientOperationId: 'trash-restore-op',
    items: [{ id: 'capture', baseRevision: 4 }],
    action: 'restore' as const,
  };
  await api.batch(input);
  await api.batch(input);
  expect(await requests[0]!.json()).toEqual({ ...input, action: 'restore' });
  expect(await requests[1]!.json()).toEqual({ ...input, action: 'restore' });
});
