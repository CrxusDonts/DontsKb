import { createApiClient } from '@dontskb/api-client';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  type CaptureDetail,
  type CaptureListQuery,
  type CapturePage,
  type CaptureReceipt,
  type CreateCaptureInput,
  createCaptures,
  type UpdateCaptureInput,
} from '../../src/captures.js';
import { createDontsKbClient } from '../../src/client.js';
import type { SdkContext } from '../../src/context.js';
import { SdkError } from '../../src/errors.js';

const receipt: CaptureReceipt = {
  captureId: '11111111-1111-4111-8111-111111111111',
  revision: 1,
  previewStatus: 'pending',
  duplicateUrl: false,
  webPath: '/captures/11111111-1111-4111-8111-111111111111',
};

function fixture(response: unknown = receipt) {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(response));
  const api = createApiClient('https://kb.example/prefix', fetcher);
  const call: SdkContext['call'] = async operation => (await operation(api)).data!;
  const ctx = { call: vi.fn(call) } as unknown as SdkContext;
  return { captures: createCaptures(ctx), ctx, fetcher };
}

describe('capture endpoints', () => {
  it('posts the generated create contract with cancellation and idempotent retry', async () => {
    const { captures, ctx, fetcher } = fixture();
    const signal = new AbortController().signal;
    const input: CreateCaptureInput = {
      clientOperationId: '22222222-2222-4222-8222-222222222222',
      rawText: 'https://example.com/a?x=1&y=中文',
      sourceUrl: 'https://example.com/a?x=1&y=中文',
      source: 'cli',
      note: '参考',
      browserPreview: { title: '标题' },
    };

    expect(await captures.create(input, { signal })).toEqual(receipt);
    const request = fetcher.mock.calls[0]?.[0] as Request;
    expect(new URL(request.url).pathname).toBe('/prefix/api/v1/captures');
    expect(request.method).toBe('POST');
    expect(await request.json()).toEqual(input);
    expect(ctx.call).toHaveBeenCalledWith(expect.any(Function), { signal, retry: 'idempotent' });
  });

  it('encodes list filters and cursor while keeping generated query types', async () => {
    const page: CapturePage = { items: [], nextCursor: 'opaque+/=' };
    const { captures, ctx, fetcher } = fixture(page);
    const query: CaptureListQuery = {
      limit: 20,
      cursor: 'opaque+/=',
      query: '中文 + & /',
      source: 'extension',
      kind: 'link',
      trashed: true,
    };

    expect(await captures.list(query)).toEqual(page);
    const url = new URL((fetcher.mock.calls[0]?.[0] as Request).url);
    expect(url.pathname).toBe('/prefix/api/v1/captures');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      limit: '20',
      cursor: 'opaque+/=',
      query: '中文 + & /',
      source: 'extension',
      kind: 'link',
      trashed: 'true',
    });
    expectTypeOf(query.limit).toEqualTypeOf<number | undefined>();
    expect(ctx.call).toHaveBeenCalledWith(expect.any(Function), { retry: 'safe' });
  });

  it('routes detail and revision writes without exposing responses or retrying unsafe writes', async () => {
    const detail = { id: 'card' } as CaptureDetail;
    const { captures, ctx, fetcher } = fixture(detail);
    const signal = new AbortController().signal;
    expect(await captures.get('card +/&', { signal })).toEqual(detail);

    const update: UpdateCaptureInput = { baseRevision: 3, userTitle: null, note: '保留' };
    await captures.update('card +/&', update);
    await captures.trash('card +/&', { baseRevision: 4 });
    await captures.restore('card +/&', { baseRevision: 5 });

    const requests = fetcher.mock.calls.map(([input]) => input as Request);
    expect(requests.map(request => [new URL(request.url).pathname, request.method])).toEqual([
      ['/prefix/api/v1/captures/card%20%2B%2F%26', 'GET'],
      ['/prefix/api/v1/captures/card%20%2B%2F%26', 'PATCH'],
      ['/prefix/api/v1/captures/card%20%2B%2F%26/trash', 'POST'],
      ['/prefix/api/v1/captures/card%20%2B%2F%26/restore', 'POST'],
    ]);
    expect(await requests[1]!.json()).toEqual(update);
    expect(await requests[2]!.json()).toEqual({ baseRevision: 4 });
    expect(await requests[3]!.json()).toEqual({ baseRevision: 5 });
    expect(vi.mocked(ctx.call).mock.calls.map(([, options]) => options)).toEqual([
      { signal, retry: 'safe' },
      { retry: 'never' },
      { retry: 'never' },
      { retry: 'never' },
    ]);
  });
});

describe('capture client transport integration', () => {
  function client(captureResponse: (request: Request) => Response | Promise<Response>) {
    const captureFetch = vi.fn(captureResponse);
    const fetcher = vi.fn<typeof fetch>(async input => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.pathname.endsWith('/auth/login')) {
        return Response.json({
          accessToken: 'access',
          refreshToken: 'refresh',
          tokenType: 'Bearer',
          expiresIn: 900,
          refreshExpiresAt: '2099-01-01T00:00:00Z',
        });
      }
      if (url.pathname.endsWith('/auth/me')) return Response.json({ userId: 'user', workspaceId: 'workspace' });
      return captureFetch(input as Request);
    });
    return { kb: createDontsKbClient({ baseUrl: 'https://kb.example', fetch: fetcher }), captureFetch };
  }

  it('uses the shared Problem Details mapping for capture conflicts', async () => {
    const { kb } = client(request => {
      expect(request.headers.get('Authorization')).toBe('Bearer access');
      expect(request.credentials).toBe('omit');
      return Response.json({ code: 'CAPTURE_REVISION_CONFLICT', detail: 'private' }, { status: 409 });
    });
    await kb.auth.login({ email: 'sdk@example.test', password: 'test-only' });
    await expect(kb.captures.update('card', { baseRevision: 1, note: 'new' })).rejects.toMatchObject({
      kind: 'revision_conflict',
      code: 'CAPTURE_REVISION_CONFLICT',
      status: 409,
    });
  });

  it('maps a reused operation ID with a different payload as an idempotency conflict', async () => {
    const { kb } = client(() =>
      Response.json({ code: 'CAPTURE_OPERATION_CONFLICT', detail: 'private' }, { status: 409 }),
    );
    await kb.auth.login({ email: 'sdk@example.test', password: 'test-only' });
    await expect(
      kb.captures.create({
        clientOperationId: '22222222-2222-4222-8222-222222222222',
        rawText: 'changed',
        source: 'cli',
      }),
    ).rejects.toMatchObject({
      kind: 'idempotency_conflict',
      code: 'CAPTURE_OPERATION_CONFLICT',
      status: 409,
    });
  });

  it('keeps the create payload byte-stable across an idempotent retry', async () => {
    const bodies: string[] = [];
    const input: CreateCaptureInput = {
      clientOperationId: '22222222-2222-4222-8222-222222222222',
      rawText: 'original',
      source: 'cli',
      note: 'original note',
    };
    let attempts = 0;
    const { kb } = client(async request => {
      bodies.push(await request.clone().text());
      if (++attempts === 1) {
        input.note = 'mutated after send';
        return Response.json({}, { status: 502, headers: { 'Retry-After': '0' } });
      }
      return Response.json(receipt);
    });
    await kb.auth.login({ email: 'sdk@example.test', password: 'test-only' });

    expect(await kb.captures.create(input)).toEqual(receipt);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toBe(bodies[0]);
    expect(JSON.parse(bodies[1]!)).toMatchObject({ note: 'original note' });
  });

  it('honors a pre-cancelled signal before sending a capture request', async () => {
    const { kb, captureFetch } = client(() => Response.json(receipt));
    await kb.auth.login({ email: 'sdk@example.test', password: 'test-only' });
    await expect(
      kb.captures.create(
        {
          clientOperationId: '22222222-2222-4222-8222-222222222222',
          rawText: '稍后阅读',
          source: 'cli',
        },
        { signal: AbortSignal.abort() },
      ),
    ).rejects.toMatchObject({ kind: 'abort' });
    expect(captureFetch).not.toHaveBeenCalled();
  });

  it('keeps SdkError instances from the shared transport', async () => {
    const error = new SdkError('http', 'failed');
    const { captures, ctx } = fixture();
    vi.mocked(ctx.call).mockRejectedValue(error);
    await expect(captures.get('card')).rejects.toBe(error);
  });
});

it('routes reviewed capture document operations and freezes the commit request across retries', async () => {
  const { captures, ctx, fetcher } = fixture({ documentId: 'new' });
  const input = {
    baseRevision: 1,
    title: 'Reviewed',
    markdown: 'original',
    parentId: null,
    digest: 'a'.repeat(64),
    clientOperationId: 'op',
  };
  await captures.linkDocument('capture', ['page']);
  await captures.unlinkDocument('capture', 'page');
  await captures.previewDocument('capture', { baseRevision: 1, parentId: null });
  const pending = captures.createDocument('capture', input);
  input.markdown = 'mutated';
  await pending;
  const requests = fetcher.mock.calls.map(([request]) => request as Request);
  expect(requests.map(request => [new URL(request.url).pathname, request.method])).toEqual([
    ['/prefix/api/v1/captures/capture/document-links', 'POST'],
    ['/prefix/api/v1/captures/capture/document-links/page', 'DELETE'],
    ['/prefix/api/v1/captures/capture/document-preview', 'POST'],
    ['/prefix/api/v1/captures/capture/create-document', 'POST'],
  ]);
  expect(await requests[3]!.json()).toMatchObject({
    markdown: 'original',
    digest: 'a'.repeat(64),
    clientOperationId: 'op',
  });
  expect(ctx.call).toHaveBeenLastCalledWith(expect.any(Function), { retry: 'idempotent' });
});
