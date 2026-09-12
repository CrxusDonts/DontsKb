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
