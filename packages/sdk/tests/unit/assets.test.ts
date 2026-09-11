import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from '@dontskb/api-client';
import { createAssets } from '../../src/assets.js';
import type { SdkContext, RequestOptions } from '../../src/context.js';

const metadata = (id: string) => ({
  id,
  filename: 'a.png',
  mimeType: 'image/png',
  size: 1,
  sha256: 'hash',
  createdAt: '2026-09-09T00:00:00Z',
});
function fixture(handler: (request: Request) => Response | Promise<Response>, objectFetch: typeof fetch = vi.fn()) {
  const policies: RequestOptions[] = [];
  const api = createApiClient('https://kb.example', async input => handler(input as Request));
  const context = {
    baseUrl: 'https://kb.example',
    timeoutMs: 1000,
    objectFetch,
    session: { signal: new AbortController().signal },
    async call(
      operation: (api: unknown) => Promise<{ data?: unknown; response: Response }>,
      options: RequestOptions = {},
    ) {
      policies.push(options);
      const result = await operation(api);
      if (!result.response.ok) throw new Error('failed');
      return result.data;
    },
  } as unknown as SdkContext;
  return { assets: createAssets(context), policies };
}
const json = (data: unknown, status = 200) => Response.json(data, { status });
const input = { filename: 'a.png', mimeType: 'image/png', bytes: new Uint8Array([1]) };
describe('assets', () => {
  it('uploads with conditional object PUT without application credentials and completes idempotently', async () => {
    const objectFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 412 }));
    const { assets, policies } = fixture(request => {
      if (request.url.endsWith('/config')) return json({ directUpload: true });
      if (request.url.endsWith('/uploads'))
        return json({
          assetId: 'one',
          uploadUrl: 'https://objects.example/signed',
          method: 'PUT',
          headers: { 'If-None-Match': '*' },
          expiresAt: new Date(Date.now() + 60000).toISOString(),
        });
      return json(metadata('one'));
    }, objectFetch);
    expect(await assets.upload(input)).toEqual(metadata('one'));
    const init = objectFetch.mock.calls[0]![1]!;
    expect(init.credentials).toBe('omit');
    expect(init.redirect).toBe('error');
    expect(new Headers(init.headers).has('authorization')).toBe(false);
    expect(policies.map(value => value.retry)).toEqual(['safe', 'never', 'idempotent']);
  });
  it('retains successful diagram source when preview fails', async () => {
    let uploads = 0;
    const { assets } = fixture(request => {
      if (request.url.endsWith('/config')) return json({ directUpload: false });
      uploads++;
      return uploads === 2 ? json({}, 500) : json(metadata(String(uploads)));
    });
    const task = assets.createDiagramUpload({ source: input, preview: input });
    await expect(task.run()).rejects.toThrow();
    expect(await task.run()).toEqual({ source: metadata('1'), preview: metadata('3') });
    expect(uploads).toBe(3);
  });
  it('downloads cross-origin bytes anonymously', async () => {
    const objectFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response(new Uint8Array([4])));
    const { assets } = fixture(
      () =>
        json({
          assets: [
            { id: 'one', url: 'https://objects.example/signed', expiresAt: new Date(Date.now() + 60000).toISOString() },
          ],
        }),
      objectFetch,
    );
    expect(await assets.download('one')).toEqual(new Uint8Array([4]));
    expect(objectFetch.mock.calls[0]![1]).toMatchObject({ credentials: 'omit', redirect: 'error' });
  });
  it('rejects cancelled upload before requesting a grant', async () => {
    const handler = vi.fn(() => json({ directUpload: false }));
    const { assets } = fixture(handler);
    await expect(assets.upload(input, { signal: AbortSignal.abort() })).rejects.toMatchObject({ kind: 'abort' });
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('object upload failure boundaries', () => {
  const grant = (headers = { 'If-None-Match': '*' }) => ({
    assetId: 'one',
    uploadUrl: 'https://objects.example/secret-signature',
    method: 'PUT',
    headers,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  });
  it('retries the same conditional grant after uncertain PUT and never requests a replacement', async () => {
    const requests: string[] = [];
    const objectFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue(new Response());
    const { assets } = fixture(request => {
      requests.push(request.url);
      if (request.url.endsWith('/config')) return json({ directUpload: true });
      if (request.url.endsWith('/uploads')) return json(grant());
      return json(metadata('one'));
    }, objectFetch);
    await assets.upload(input);
    expect(requests.filter(url => url.endsWith('/uploads'))).toHaveLength(1);
    expect(objectFetch.mock.calls[0]![0]).toBe(objectFetch.mock.calls[1]![0]);
  });
  it('rejects a grant carrying application authorization without exposing its URL', async () => {
    const objectFetch = vi.fn<typeof fetch>();
    const { assets } = fixture(
      request =>
        request.url.endsWith('/config')
          ? json({ directUpload: true })
          : json(grant({ 'If-None-Match': '*', Authorization: 'private' } as never)),
      objectFetch,
    );
    await expect(assets.upload(input)).rejects.toMatchObject({ kind: 'invalid_input' });
    expect(objectFetch).not.toHaveBeenCalled();
  });
  it('uses authenticated API for a known local content path', async () => {
    const objectFetch = vi.fn<typeof fetch>();
    const { assets } = fixture(
      request =>
        request.url.endsWith('/access')
          ? json({
              assets: [
                { id: 'one', url: '/api/v1/assets/one/content', expiresAt: new Date(Date.now() + 60000).toISOString() },
              ],
            })
          : new Response(new Uint8Array([8])),
      objectFetch,
    );
    expect(await assets.download('one')).toEqual(new Uint8Array([8]));
    expect(objectFetch).not.toHaveBeenCalled();
  });
  it('does not retry local multipart writes at the transport layer', async () => {
    const { assets, policies } = fixture(request =>
      request.url.endsWith('/config') ? json({ directUpload: false }) : json(metadata('one')),
    );
    await assets.upload(input);
    expect(policies.map(value => value.retry)).toEqual(['safe', 'never']);
  });
});

describe('asset cancellation', () => {
  it('bounds an object response body even when injected fetch ignores the signal', async () => {
    const controller = new AbortController();
    const objectFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response(new ReadableStream({ start() {} })));
    const { assets } = fixture(
      () =>
        json({
          assets: [
            { id: 'one', url: 'https://objects.example/signed', expiresAt: new Date(Date.now() + 60000).toISOString() },
          ],
        }),
      objectFetch,
    );
    const pending = assets.download('one', { signal: controller.signal });
    await vi.waitFor(() => expect(objectFetch).toHaveBeenCalled());
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: 'abort' });
  });
});
