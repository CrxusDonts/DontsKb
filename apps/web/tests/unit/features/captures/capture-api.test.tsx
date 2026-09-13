import { createApiClient } from '@dontskb/api-client';
import { expect, it, vi } from 'vitest';
import { createCaptureApi } from '../../../../src/features/captures/capture-api';

it('uses the generated collection path and forwards filters, cursor and cancellation', async () => {
  const transport = vi.fn<typeof fetch>(async () => Response.json({ items: [], nextCursor: null }));
  const api = createCaptureApi(createApiClient('https://kb.test', transport));
  const controller = new AbortController();
  await api.list(
    { query: '链接', kind: 'link', source: 'cli', trashed: false, cursor: 'opaque', limit: 20 },
    controller.signal,
  );
  const request = transport.mock.calls[0]?.[0] as Request;
  const url = new URL(request.url);
  expect(url.pathname).toBe('/api/v1/captures');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    query: '链接',
    kind: 'link',
    source: 'cli',
    trashed: 'false',
    cursor: 'opaque',
    limit: '20',
  });
  controller.abort();
  expect(request.signal.aborted).toBe(true);
});

it('distinguishes authoritative validation rejection from unknown server outcomes', async () => {
  const { createCaptureWriterApi, CaptureRejectedError, UnknownOutcomeError } = await import(
    '../../../../src/features/captures/capture-api'
  );
  const body = { clientOperationId: 'op', rawText: 'text', source: 'web' as const };
  for (const status of [400, 403, 413, 422]) {
    const api = createCaptureWriterApi(
      createApiClient('https://kb.test', async () => Response.json({ detail: '请修改输入' }, { status })),
    );
    await expect(api.create(body)).rejects.toBeInstanceOf(CaptureRejectedError);
  }
  for (const status of [409, 500, 503]) {
    const api = createCaptureWriterApi(
      createApiClient('https://kb.test', async () => Response.json({ detail: 'failed' }, { status })),
    );
    await expect(api.create(body)).rejects.toBeInstanceOf(UnknownOutcomeError);
  }
});

it('uses public mutation receipts, revision bodies and classifies revision conflicts', async () => {
  const { createCaptureDetailApi, CaptureRevisionConflictError } = await import(
    '../../../../src/features/captures/capture-api'
  );
  const receipt = {
    captureId: 'one',
    revision: 2,
    previewStatus: 'ready',
    duplicateUrl: false,
    webPath: '/captures/one',
  };
  const requests: Request[] = [];
  const api = createCaptureDetailApi(
    createApiClient('https://kb.test', async input => {
      requests.push(input as Request);
      return Response.json(receipt);
    }),
  );
  expect(await api.update('one', { baseRevision: 1, note: 'local' })).toEqual(receipt);
  await api.trash('one', 2);
  await api.restore('one', 3);
  expect(await requests[0]!.json()).toEqual({ baseRevision: 1, note: 'local' });
  expect(await requests[1]!.json()).toEqual({ baseRevision: 2 });
  expect(await requests[2]!.json()).toEqual({ baseRevision: 3 });
  expect(requests.map(request => [request.method, new URL(request.url).pathname])).toEqual([
    ['PATCH', '/api/v1/captures/one'],
    ['POST', '/api/v1/captures/one/trash'],
    ['POST', '/api/v1/captures/one/restore'],
  ]);
  const conflict = createCaptureDetailApi(
    createApiClient('https://kb.test', async () => Response.json({}, { status: 409 })),
  );
  await expect(conflict.update('one', { baseRevision: 1 })).rejects.toBeInstanceOf(CaptureRevisionConflictError);
});

it('recognizes only the proven asset-not-found Problem Details 404 as pre-write rejection', async () => {
  const { createCaptureWriterApi, CaptureRejectedError, UnknownOutcomeError } = await import(
    '../../../../src/features/captures/capture-api'
  );
  for (const code of ['ASSET_NOT_FOUND', 'CAPTURE_NOT_FOUND', undefined]) {
    const api = createCaptureWriterApi(
      createApiClient(
        'https://kb.test',
        async () =>
          new Response(
            JSON.stringify({
              type: 'about:blank',
              title: 'Not Found',
              status: 404,
              detail: 'Asset is unavailable',
              code,
            }),
            { status: 404, headers: { 'Content-Type': 'application/problem+json' } },
          ),
      ),
    );
    await expect(api.create({ clientOperationId: 'op', rawText: 'text', source: 'web' })).rejects.toBeInstanceOf(
      code === 'ASSET_NOT_FOUND' ? CaptureRejectedError : UnknownOutcomeError,
    );
  }
});
