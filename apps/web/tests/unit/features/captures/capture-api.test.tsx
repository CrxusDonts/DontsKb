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
