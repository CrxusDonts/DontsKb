import { createBackendClient } from '@dontskb/api-client';
import { expect, it, vi } from 'vitest';
import {
  CaptureAssetRejectedError,
  CaptureOperationConflictError,
  CaptureRejectedError,
  CaptureRevisionConflictError,
  createCaptureApi,
  createCaptureWriterApi,
  UnknownOutcomeError,
} from '../../../../src/features/captures/capture-api';
import { captureDetailFixture, captureFixture } from './capture-fixture';

function jsonSuccess<T>(data: T, status = 200) {
  return Response.json({ code: 'success', desc: '成功', data }, { status });
}

it('forwards v2 list filters, cursor pagination, tags and stats queries cleanly', async () => {
  const fetchSpy = vi.fn<typeof fetch>(async input => {
    const url = new URL((input as Request).url);
    if (url.pathname === '/api/v1/captures/tags') {
      return jsonSuccess({ items: [{ name: '阅读', count: 5 }] });
    }
    if (url.pathname === '/api/v1/captures/stats') {
      return jsonSuccess({ total: 12, pinned: 3, archived: 4, trashed: 1 });
    }
    return jsonSuccess({ items: [captureFixture()], nextCursor: 'cursor-2' });
  });
  const api = createCaptureApi(createBackendClient('https://kb.test', fetchSpy));

  const page = await api.list({ view: 'pinned', kind: 'link', tag: '阅读', q: '设计', cursor: 'c1', limit: 24 });
  expect(page.items).toHaveLength(1);
  expect(page.nextCursor).toBe('cursor-2');

  const listUrl = new URL((fetchSpy.mock.calls[0]![0] as Request).url);
  expect(listUrl.pathname).toBe('/api/v1/captures');
  expect(listUrl.searchParams.get('view')).toBe('pinned');
  expect(listUrl.searchParams.get('kind')).toBe('link');
  expect(listUrl.searchParams.get('tag')).toBe('阅读');
  expect(listUrl.searchParams.get('q')).toBe('设计');
  expect(listUrl.searchParams.get('cursor')).toBe('c1');
  expect(listUrl.searchParams.get('limit')).toBe('24');

  expect(await api.listTags()).toEqual([{ name: '阅读', count: 5 }]);
  expect(await api.getStats()).toEqual({ total: 12, pinned: 3, archived: 4, trashed: 1 });
});

it('handles create rejection, asset expiry and unknown network outcomes cleanly', async () => {
  const fetchSpy = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'not_found', desc: 'Asset not found', data: null }), {
        status: 404,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'invalid_input', desc: '正文不能为空', data: null }), {
        status: 400,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
    )
    .mockRejectedValueOnce(new Error('network lost'));

  const writer = createCaptureWriterApi(createBackendClient('https://kb.test', fetchSpy));
  await expect(writer.create({ clientOperationId: 'op-1', assetIds: ['missing'] })).rejects.toBeInstanceOf(
    CaptureAssetRejectedError,
  );
  await expect(writer.create({ clientOperationId: 'op-2', rawText: '' })).rejects.toBeInstanceOf(CaptureRejectedError);
  await expect(writer.create({ clientOperationId: 'op-3', rawText: 'hello' })).rejects.toBeInstanceOf(
    UnknownOutcomeError,
  );
});

it('does not accept a success envelope with an unusable promotion receipt', async () => {
  for (const receipt of [
    null,
    {},
    { documentId: 'bad', title: '文章' },
    { documentId: crypto.randomUUID(), title: '' },
  ]) {
    const api = createCaptureApi(createBackendClient('https://kb.test', async () => jsonSuccess(receipt, 201)));
    await expect(api.promoteToDocument('cap-9', { clientOperationId: crypto.randomUUID() })).rejects.toBeInstanceOf(
      UnknownOutcomeError,
    );
  }
});

it('covers patch, tags, entries, trash/restore/delete, snapshot/enrichment and promote endpoints', async () => {
  const detail = captureDetailFixture({ id: 'cap-9', revision: 4 });
  const fetchSpy = vi.fn<typeof fetch>(async input => {
    const req = input as Request;
    const url = new URL(req.url);
    if (req.method === 'DELETE' && url.pathname === '/api/v1/captures/cap-9') {
      return jsonSuccess(null);
    }
    if (url.pathname.endsWith('/promote-document')) {
      return jsonSuccess({ documentId: 'a0000000-0000-4000-8000-000000000099', title: '转正文章' }, 201);
    }
    return jsonSuccess(detail);
  });
  const api = createCaptureApi(createBackendClient('https://kb.test', fetchSpy));

  expect((await api.patch('cap-9', { title: '新标题', pinned: true, baseRevision: 3 })).id).toBe('cap-9');
  expect((await api.addTag('cap-9', '方法论')).id).toBe('cap-9');
  expect((await api.removeTag('cap-9', '方法论')).id).toBe('cap-9');
  expect((await api.addEntry('cap-9', '第一条追记')).id).toBe('cap-9');
  expect((await api.updateEntry('cap-9', 'e-1', '改写追记')).id).toBe('cap-9');
  expect((await api.deleteEntry('cap-9', 'e-1')).id).toBe('cap-9');
  expect((await api.trash('cap-9')).id).toBe('cap-9');
  expect((await api.restore('cap-9')).id).toBe('cap-9');
  expect((await api.refreshSnapshot('cap-9')).id).toBe('cap-9');
  expect((await api.reEnrich('cap-9')).id).toBe('cap-9');
  expect(await api.promoteToDocument('cap-9', { clientOperationId: 'promote-1' })).toEqual({
    documentId: 'a0000000-0000-4000-8000-000000000099',
    title: '转正文章',
  });
  await expect(api.deletePermanently('cap-9')).resolves.toBeUndefined();

  const paths = fetchSpy.mock.calls.map(
    ([input]) => `${(input as Request).method} ${new URL((input as Request).url).pathname}`,
  );
  expect(paths).toEqual([
    'PATCH /api/v1/captures/cap-9',
    'POST /api/v1/captures/cap-9/tags',
    'DELETE /api/v1/captures/cap-9/tags/%E6%96%B9%E6%B3%95%E8%AE%BA',
    'POST /api/v1/captures/cap-9/entries',
    'PATCH /api/v1/captures/cap-9/entries/e-1',
    'DELETE /api/v1/captures/cap-9/entries/e-1',
    'POST /api/v1/captures/cap-9/trash',
    'POST /api/v1/captures/cap-9/restore',
    'POST /api/v1/captures/cap-9/refresh-snapshot',
    'POST /api/v1/captures/cap-9/re-enrich',
    'POST /api/v1/captures/cap-9/promote-document',
    'DELETE /api/v1/captures/cap-9',
  ]);
});

it('maps 409 conflicts to typed revision and operation errors', async () => {
  const fetchSpy = vi.fn<typeof fetch>(
    async () =>
      new Response(JSON.stringify({ code: 'conflict', desc: 'conflict', data: null }), {
        status: 409,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
  );
  const api = createCaptureApi(createBackendClient('https://kb.test', fetchSpy));
  await expect(api.patch('cap-1', { title: 'x', baseRevision: 1 })).rejects.toBeInstanceOf(
    CaptureRevisionConflictError,
  );
  await expect(api.refreshSnapshot('cap-1')).rejects.toBeInstanceOf(CaptureOperationConflictError);
  await expect(api.reEnrich('cap-1')).rejects.toBeInstanceOf(CaptureOperationConflictError);
});

it('excludes 401/403 and asset-less 404 from CaptureRejectedError and forwards signal in writer get', async () => {
  const signals: (AbortSignal | undefined)[] = [];
  const fetchSpy = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'unauthenticated', desc: '请先登录', data: null }), {
        status: 401,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'forbidden', desc: 'Forbidden', data: null }), {
        status: 403,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'not_found', desc: 'Endpoint missing', data: null }), {
        status: 404,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
    )
    .mockImplementationOnce(async input => {
      signals.push((input as Request).signal);
      return jsonSuccess(captureDetailFixture({ id: 'cap-signal' }));
    });

  const writer = createCaptureWriterApi(createBackendClient('https://kb.test', fetchSpy));
  const auth401 = await writer.create({ clientOperationId: 'op-401', rawText: 'hello' }).catch(e => e);
  expect(auth401).toBeInstanceOf(UnknownOutcomeError);
  expect(auth401).not.toBeInstanceOf(CaptureRejectedError);

  const auth403 = await writer.create({ clientOperationId: 'op-403', rawText: 'hello' }).catch(e => e);
  expect(auth403).toBeInstanceOf(UnknownOutcomeError);
  expect(auth403).not.toBeInstanceOf(CaptureRejectedError);

  const missingEndpoint404 = await writer.create({ clientOperationId: 'op-404', rawText: 'hello' }).catch(e => e);
  expect(missingEndpoint404).toBeInstanceOf(UnknownOutcomeError);
  expect(missingEndpoint404).not.toBeInstanceOf(CaptureAssetRejectedError);
  expect(missingEndpoint404).not.toBeInstanceOf(CaptureRejectedError);

  const controller = new AbortController();
  const detail = await writer.get('cap-signal', controller.signal);
  expect(detail.id).toBe('cap-signal');
  expect(signals[0]).toBeDefined();
  expect(signals[0]?.aborted).toBe(false);
  controller.abort();
  expect(signals[0]?.aborted).toBe(true);
});
