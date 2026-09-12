import { describe, expect, it, vi } from 'vitest';
import { createContext } from '../../src/transport.js';
import type { SessionManager } from '../../src/session.js';
function setup(fetcher: typeof fetch) {
  const session = {
    signal: new AbortController().signal,
    getAccessToken: vi.fn(async (rejected?: string) => (rejected ? 'fresh' : 'access')),
  };
  return {
    session,
    ctx: createContext('https://kb.example', fetcher, session as unknown as SessionManager, 2000, fetcher),
  };
}
const read = (ctx: ReturnType<typeof setup>['ctx'], retry: 'safe' | 'never' = 'safe') =>
  ctx.call(api => api.GET('/api/v1/documents/tree'), { retry });
describe('transport', () => {
  it('retries a read after response loss with credentials confined to API', async () => {
    const requests: Request[] = [];
    const { ctx } = setup(async input => {
      requests.push(input as Request);
      if (requests.length === 1) throw new Error('secret diagnostic');
      return Response.json({ items: [] });
    });
    expect(await read(ctx)).toEqual({ items: [] });
    expect(requests).toHaveLength(2);
    expect(requests[0]!.headers.get('Authorization')).toBe('Bearer access');
    expect(requests[0]!.credentials).toBe('omit');
    expect(requests[0]!.redirect).toBe('error');
  });
  it('refreshes once on 401 but not on 403', async () => {
    let count = 0;
    const { ctx, session } = setup(async () =>
      ++count === 1 ? Response.json({}, { status: 401 }) : Response.json({ items: [] }),
    );
    await read(ctx);
    expect(session.getAccessToken).toHaveBeenCalledWith('access', expect.any(AbortSignal));
    const denied = setup(async () => Response.json({}, { status: 403 }));
    await expect(read(denied.ctx)).rejects.toMatchObject({ kind: 'http', status: 403 });
    expect(denied.session.getAccessToken).toHaveBeenCalledTimes(1);
  });
  it('never blindly retries ambiguous writes or exposes raw fetch errors', async () => {
    const fetcher = vi.fn(async () => {
      throw new Error('sensitive');
    });
    const { ctx } = setup(fetcher);
    await expect(read(ctx, 'never')).rejects.toMatchObject({ kind: 'unknown_outcome' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    try {
      await read(ctx, 'never');
    } catch (error) {
      expect(JSON.stringify(error)).not.toContain('sensitive');
    }
  });
  it('bounds hanging fetch and body reads with one deadline', async () => {
    const { ctx } = setup(async () => new Response(new ReadableStream({ start() {} })));
    ctx.timeoutMs = 15;
    await expect(read(ctx)).rejects.toMatchObject({ kind: 'timeout' });
  });
  it('rejects a pre-canceled call without sending', async () => {
    const fetcher = vi.fn(async () => Response.json({ items: [] }));
    const { ctx } = setup(fetcher);
    await expect(
      ctx.call(api => api.GET('/api/v1/documents/tree'), { signal: AbortSignal.abort() }),
    ).rejects.toMatchObject({ kind: 'abort' });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('preserves structured revision errors and does not retry conflict', async () => {
    const fetcher = vi.fn(async () =>
      Response.json({ code: 'DOCUMENT_REVISION_CONFLICT', detail: 'hidden' }, { status: 409 }),
    );
    const { ctx } = setup(fetcher);
    await expect(read(ctx)).rejects.toMatchObject({ kind: 'revision_conflict', code: 'DOCUMENT_REVISION_CONFLICT' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('distinguishes an idempotency conflict from an ordinary HTTP failure', async () => {
    const fetcher = vi.fn(async () =>
      Response.json({ code: 'IDEMPOTENCY_CONFLICT', detail: 'hidden' }, { status: 409 }),
    );
    const { ctx } = setup(fetcher);
    await expect(read(ctx)).rejects.toMatchObject({ kind: 'idempotency_conflict', code: 'IDEMPOTENCY_CONFLICT' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

it('keeps uncertain gateway writes distinct and retries idempotent writes only within budget', async () => {
  const fetcher = vi.fn(async () => Response.json({}, { status: 502, headers: { 'Retry-After': '0' } }));
  const { ctx } = setup(fetcher);
  await expect(read(ctx, 'never')).rejects.toMatchObject({ kind: 'unknown_outcome', status: 502 });
  expect(fetcher).toHaveBeenCalledTimes(1);
  await expect(ctx.call(api => api.GET('/api/v1/documents/tree'), { retry: 'idempotent' })).rejects.toMatchObject({
    kind: 'unknown_outcome',
    status: 502,
  });
  expect(fetcher).toHaveBeenCalledTimes(4);
});
it('bounds Retry-After HTTP dates by the total deadline', async () => {
  const fetcher = vi.fn(async () =>
    Response.json({}, { status: 429, headers: { 'Retry-After': new Date(Date.now() + 60_000).toUTCString() } }),
  );
  const { ctx } = setup(fetcher);
  ctx.timeoutMs = 15;
  await expect(read(ctx)).rejects.toMatchObject({ kind: 'timeout' });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('preserves uncertainty from an earlier lost write when later attempts are denied', async () => {
  let calls = 0;
  const { ctx } = setup(async () => {
    if (++calls === 1) throw new Error('lost success');
    return Response.json({}, { status: 403 });
  });
  await expect(ctx.call(api => api.GET('/api/v1/documents/tree'), { retry: 'idempotent' })).rejects.toMatchObject({
    kind: 'unknown_outcome',
    reason: 'http',
    status: 403,
  });
  expect(calls).toBe(2);
});

it('observes an already rejected session promise when cancellation precedes the call', async () => {
  const { ctx, session } = setup(async () => Response.json({}));
  session.getAccessToken.mockRejectedValue(new Error('canceled session'));
  await expect(
    ctx.call(api => api.GET('/api/v1/documents/tree'), { signal: AbortSignal.abort() }),
  ).rejects.toMatchObject({ kind: 'abort' });
  await new Promise(resolve => setTimeout(resolve, 0));
});
