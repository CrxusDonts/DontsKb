import { createBackendClient } from '@dontskb/api-client';
import { expect, it } from 'vitest';
import {
  CaptureRejectedError,
  CaptureRevisionConflictError,
  createCaptureApi,
  createCaptureDetailApi,
  createCaptureWriterApi,
  UnknownOutcomeError,
} from '../../../../src/features/captures/capture-api';

const capture = {
  id: 'one',
  kind: 'link',
  source: 'web',
  rawText: '  https://example.test/a\n原文  ',
  sourceUrl: 'https://example.test/a',
  userTitle: null,
  note: null,
  displayTitle: 'Original',
  assetIds: [],
  organizationState: 'organized',
  archivedFrom: null,
  revision: 4,
  trashedAt: null,
  createdAt: '2026-11-07T00:00:00Z',
  updatedAt: '2026-11-07T00:00:00Z',
  linkedDocuments: [{ id: 'doc-1', title: 'Own page', revision: 2, trashed: false }],
};
const success = (data: unknown, status = 200) => Response.json({ code: 'success', desc: '成功', data }, { status });
it('adapts real server totals into client next-page state and preserves actual raw material and links', async () => {
  const requests: Request[] = [];
  const api = createCaptureApi(
    createBackendClient('https://kb.test', async input => {
      requests.push(input as Request);
      return success({ items: [capture], total: 41, page: 2, pageSize: 20 });
    }),
  );
  const controller = new AbortController();
  const page = await api.list(
    { query: '材料', kind: 'link', source: 'web', cursor: '2', limit: 20 },
    controller.signal,
  );
  expect(page.nextCursor).toBe('3');
  expect(page.items[0]!.rawText).toBe(capture.rawText);
  expect(page.items[0]!.documentLinks).toEqual([{ documentId: 'doc-1', title: 'Own page', status: 'active' }]);
  expect(page.items[0]).not.toHaveProperty('workspaceId');
  expect(page.items[0]).not.toHaveProperty('previewStatus');
  expect(Object.fromEntries(new URL(requests[0]!.url).searchParams)).toEqual({
    q: '材料',
    kind: 'link',
    source: 'web',
    page: '2',
    pageSize: '20',
  });
  controller.abort();
  expect(requests[0]!.signal.aborted).toBe(true);
});
it('sends the persisted create operation and clears nullable edit fields using the actual full snapshot acknowledgement', async () => {
  const requests: Request[] = [];
  const client = createBackendClient('https://kb.test', async input => {
    requests.push((input as Request).clone());
    return success(capture, (input as Request).method === 'POST' ? 201 : 200);
  });
  const writer = createCaptureWriterApi(client);
  const receipt = await writer.create({
    clientOperationId: 'operation-1',
    rawText: capture.rawText,
    source: 'web',
    assetIds: [],
  });
  expect(receipt.captureId).toBe('one');
  expect(receipt.capture!.displayTitle).toBe('Original');
  expect(await requests[0]!.json()).toEqual({
    clientOperationId: 'operation-1',
    rawText: capture.rawText,
    source: 'web',
    assetIds: [],
    tags: [],
  });
  const api = createCaptureDetailApi(client);
  const changed = await api.update('one', { baseRevision: 3, userTitle: null, note: null });
  expect(changed.capture!.revision).toBe(4);
  expect(await requests[1]!.json()).toEqual({ baseRevision: 3, userTitle: null, note: null });
  expect(requests[1]!.method).toBe('PATCH');
  await api.trash('one', 4);
  await api.restore('one', 5);
  expect(requests.slice(2).map(request => new URL(request.url).pathname)).toEqual([
    '/api/v1/captures/one/trash',
    '/api/v1/captures/one/restore',
  ]);
});
it('distinguishes a definite create refusal from uncertain network or server outcomes and preserves edit CAS conflicts', async () => {
  const input = { clientOperationId: 'operation-1', rawText: 'Original', source: 'web' as const };
  for (const status of [400, 401, 403, 404, 409, 413, 422]) {
    const writer = createCaptureWriterApi(
      createBackendClient('https://kb.test', async () =>
        Response.json({ code: 'operation_conflict', desc: '被拒绝', data: null }, { status }),
      ),
    );
    await expect(writer.create(input)).rejects.toBeInstanceOf(CaptureRejectedError);
  }
  for (const status of [408, 429, 500, 503]) {
    const writer = createCaptureWriterApi(
      createBackendClient('https://kb.test', async () =>
        Response.json({ code: 'unavailable', desc: '稍后重试', data: null }, { status }),
      ),
    );
    await expect(writer.create(input)).rejects.toBeInstanceOf(UnknownOutcomeError);
  }
  const api = createCaptureDetailApi(
    createBackendClient('https://kb.test', async () =>
      Response.json({ code: 'revision_conflict', desc: '已变化', data: null }, { status: 409 }),
    ),
  );
  await expect(api.update('one', { baseRevision: 1, note: 'new' })).rejects.toBeInstanceOf(
    CaptureRevisionConflictError,
  );
});
