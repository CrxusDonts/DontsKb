// @vitest-environment jsdom
import { createApiClient } from '@dontskb/api-client';
import { describe, expect, it, vi } from 'vitest';
import { createAssetApi } from '../../../../src/features/assets/asset-api';
import { configurePlatform, getPlatform } from '../../../../src/platform/runtime';

describe('AssetApi', () => {
  it('uploads the selected file as authenticated same-origin multipart data', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      if (request.method === 'GET')
        return new Response(JSON.stringify({ directUpload: false }), {
          headers: { 'content-type': 'application/json' },
        });
      expect(request.method).toBe('POST');
      const multipartBody = await request.clone().text();
      expect(multipartBody).toContain('name="file"');
      expect(request.headers.get('content-type')).toContain('multipart/form-data; boundary=');
      expect(request.signal.aborted).toBe(false);
      return new Response(
        JSON.stringify({
          id: '11111111-1111-4111-8111-111111111111',
          filename: '示意图.png',
          mimeType: 'image/png',
          size: 8,
          sha256: 'asset-sha',
          createdAt: '2026-09-05T00:00:00.000Z',
        }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      );
    });
    const file = new File(['png-data'], '示意图.png', { type: 'image/png' });
    const signal = new AbortController().signal;
    const api = createAssetApi(createApiClient('https://dontskb.local', fetch));

    const result = await api.upload(file, signal);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(new URL((fetch.mock.calls[1]?.[0] as Request).url).pathname).toBe('/api/v1/assets');
    expect(result.filename).toBe('示意图.png');
  });

  it('surfaces the server problem detail when upload fails', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async input =>
      new URL((input as Request).url).pathname.endsWith('/config')
        ? new Response(JSON.stringify({ directUpload: false }), { headers: { 'content-type': 'application/json' } })
        : new Response(
            JSON.stringify({
              type: 'about:blank',
              title: 'Payload Too Large',
              status: 413,
              code: 'ASSET_TOO_LARGE',
              detail: 'Files must be at most 20 MiB.',
            }),
            { status: 413, headers: { 'content-type': 'application/problem+json' } },
          ),
    );
    const api = createAssetApi(createApiClient('https://dontskb.local', fetch));

    await expect(api.upload(new File(['x'], 'large.zip', { type: 'application/zip' }))).rejects.toThrow(
      'Files must be at most 20 MiB.',
    );
  });
});

const completed = {
  id: '11111111-1111-4111-8111-111111111111',
  filename: 'notes.txt',
  mimeType: 'text/plain',
  size: 5,
  sha256: 'hash',
  createdAt: '2026-09-06T00:00:00Z',
};
const json = (value: unknown) =>
  new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
function directFixture() {
  const paths: string[] = [];
  let grants = 0;
  const authenticated = vi.fn<typeof fetch>(async input => {
    const request = input as Request;
    const path = new URL(request.url).pathname;
    paths.push(path);
    if (path.endsWith('/config')) return json({ directUpload: true });
    if (path.endsWith('/uploads'))
      return json({
        assetId: completed.id,
        uploadUrl: `https://private.storage.test/object-${++grants}?signed=synthetic`,
        method: 'PUT',
        headers: { 'Content-Type': 'text/plain', 'If-None-Match': '*' },
        expiresAt: '2099-01-01T00:00:00Z',
      });
    if (path.endsWith('/complete')) return json(completed);
    return new Response(null, { status: 500 });
  });
  const raw = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }));
  return {
    paths,
    authenticated,
    raw,
    api: createAssetApi(createApiClient('https://dontskb.local', authenticated), { fetch: raw }),
  };
}

describe('direct upload', () => {
  it('uses the configured desktop transport for direct upload without application credentials', async () => {
    const previous = getPlatform();
    const fixture = directFixture();
    const native = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }));
    const browser = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('browser transport must not be used'));
    configurePlatform({ ...previous, kind: 'desktop', apiOrigin: 'https://server.test', fetch: native });
    try {
      const api = createAssetApi(createApiClient('https://server.test', fixture.authenticated));
      expect(await api.upload(new File(['hello'], 'notes.txt', { type: 'text/plain' }))).toEqual(completed);
      expect(native).toHaveBeenCalledOnce();
      const [url, init] = native.mock.calls[0]!;
      expect(new URL(String(url)).origin).toBe('https://private.storage.test');
      expect(new Headers(init?.headers).has('Authorization')).toBe(false);
      expect(init?.credentials).toBe('omit');
      expect(browser).not.toHaveBeenCalled();
    } finally {
      configurePlatform(previous);
      browser.mockRestore();
    }
  });
  it('PUTs the raw file without app auth/cookies then completes before resolving', async () => {
    const fixture = directFixture();
    let finish!: (response: Response) => void;
    fixture.raw.mockImplementationOnce(
      async () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    const file = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    const controller = new AbortController();
    const pending = fixture.api.upload(file, controller.signal);
    await vi.waitFor(() => expect(fixture.raw).toHaveBeenCalledOnce());
    const [url, init] = fixture.raw.mock.calls[0]!;
    expect(new URL(String(url)).origin).toBe('https://private.storage.test');
    expect(init?.body).toBe(file);
    expect(init?.method).toBe('PUT');
    expect(init?.credentials).toBe('omit');
    expect(init?.redirect).toBe('error');
    const headers = new Headers(init?.headers);
    expect(headers.has('authorization')).toBe(false);
    expect(headers.get('Content-Type')).toBe('text/plain');
    expect(headers.get('If-None-Match')).toBe('*');
    expect(fixture.paths.some(path => path.endsWith('/complete'))).toBe(false);
    finish(new Response(null));
    expect(await pending).toEqual(completed);
    expect(fixture.paths.at(-1)).toBe(`/api/v1/assets/uploads/${completed.id}/complete`);
  });
  it('confirms a conditional PUT 412 and never overwrites it', async () => {
    const fixture = directFixture();
    fixture.raw.mockResolvedValueOnce(new Response(null, { status: 412 }));
    expect(await fixture.api.upload(new File(['hello'], 'notes.txt', { type: 'text/plain' }))).toEqual(completed);
    expect(fixture.raw).toHaveBeenCalledOnce();
  });
  it('uses a fresh grant after failure and never surfaces transport URLs', async () => {
    const fixture = directFixture();
    fixture.raw.mockRejectedValueOnce(new Error('https://private.storage.test/?secret=never-display'));
    const file = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    await expect(fixture.api.upload(file)).rejects.toThrow('文件上传失败，请重试。');
    await fixture.api.upload(file);
    expect(fixture.paths.filter(path => path.endsWith('/uploads'))).toHaveLength(2);
    expect(fixture.paths.filter(path => path.endsWith('/config'))).toHaveLength(1);
    expect(fixture.raw.mock.calls[0]?.[0] === fixture.raw.mock.calls[1]?.[0]).toBe(false);
  });
  it('does not complete after a cancelled PUT returns late', async () => {
    const fixture = directFixture();
    const controller = new AbortController();
    fixture.raw.mockImplementationOnce(async (_input, init) => {
      controller.abort();
      expect(init?.signal?.aborted).toBe(true);
      return new Response(null);
    });
    await expect(fixture.api.upload(new File(['hello'], 'notes.txt'), controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fixture.paths.some(path => path.endsWith('/complete'))).toBe(false);
  });
  it('sanitizes malformed or failed grant API transports as well as S3 errors', async () => {
    const fixture = directFixture();
    fixture.authenticated.mockRejectedValueOnce(new Error('transport included a synthetic signed URL'));
    await expect(fixture.api.upload(new File(['hello'], 'notes.txt'))).rejects.toThrow('文件上传失败，请重试。');
  });
  it('keeps completion pending and refuses insertion after completion is cancelled', async () => {
    const fixture = directFixture();
    const original = fixture.authenticated.getMockImplementation()!;
    let finish!: (response: Response) => void;
    fixture.authenticated.mockImplementation(async (input, init) => {
      if ((input as Request).url.endsWith('/complete'))
        return new Promise(resolve => {
          finish = resolve;
        });
      return original(input, init);
    });
    const controller = new AbortController();
    const inserted = vi.fn();
    const pending = fixture.api.upload(new File(['hello'], 'notes.txt'), controller.signal).then(inserted);
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(finish).toBeDefined());
    expect(inserted).not.toHaveBeenCalled();
    controller.abort();
    finish(json(completed));
    await rejected;
    expect(inserted).not.toHaveBeenCalled();
  });
});

// A complete acknowledgment may be lost; the retained asset ID avoids another PUT.
it('resumes completion from a durable upload checkpoint without another grant or PUT', async () => {
  const fixture = directFixture();
  const api = createAssetApi(createApiClient('https://dontskb.local', fixture.authenticated), { fetch: fixture.raw });
  await api.upload(new File(['hello'], 'notes.txt', { type: 'text/plain' }), undefined, {
    resumeAssetId: completed.id,
  });
  expect(fixture.raw).not.toHaveBeenCalled();
  expect(fixture.paths).toEqual(['/api/v1/assets/uploads/' + completed.id + '/complete']);
});

it('recovers an HTML CORS failure through authenticated multipart only after completion confirms no upload', async () => {
  const fixture = directFixture();
  const original = fixture.authenticated.getMockImplementation()!;
  const html = { ...completed, filename: 'report.html', mimeType: 'text/html' };
  fixture.authenticated.mockImplementation(async (input, init) => {
    const path = new URL((input as Request).url).pathname;
    if (path.endsWith('/complete')) return new Response(null, { status: 400 });
    if (path === '/api/v1/assets') return json(html);
    return original(input, init);
  });
  fixture.raw.mockRejectedValueOnce(new TypeError('Failed to fetch a synthetic signed URL'));
  expect(await fixture.api.upload(new File(['hello'], 'report.html', { type: 'text/html' }))).toEqual(html);
  expect(fixture.authenticated.mock.calls.map(([input]) => new URL((input as Request).url).pathname)).toEqual([
    '/api/v1/assets/config',
    '/api/v1/assets/uploads',
    `/api/v1/assets/uploads/${completed.id}/complete`,
    '/api/v1/assets',
  ]);
});

it('reuses a completed HTML PUT after a lost transport result without creating a multipart asset', async () => {
  const fixture = directFixture();
  fixture.raw.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  expect(await fixture.api.upload(new File(['hello'], 'report.html', { type: 'text/html' }))).toEqual(completed);
  expect(fixture.paths.filter(path => path === '/api/v1/assets')).toEqual([]);
  expect(fixture.paths.at(-1)).toBe(`/api/v1/assets/uploads/${completed.id}/complete`);
});

it('keeps an unknown HTML completion recoverable and does not fall back after cancellation', async () => {
  const fixture = directFixture();
  const original = fixture.authenticated.getMockImplementation()!;
  fixture.authenticated.mockImplementation(async (input, init) =>
    (input as Request).url.endsWith('/complete') ? new Response(null, { status: 503 }) : original(input, init),
  );
  fixture.raw.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await expect(fixture.api.upload(new File(['hello'], 'report.html', { type: 'text/html' }))).rejects.toThrow(
    '文件上传失败，请重试。',
  );
  expect(fixture.paths.filter(path => path === '/api/v1/assets')).toEqual([]);
  const controller = new AbortController();
  fixture.raw.mockImplementationOnce(async () => {
    controller.abort();
    throw new TypeError('Failed to fetch');
  });
  await expect(
    fixture.api.upload(new File(['hello'], 'report.html', { type: 'text/html' }), controller.signal),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(fixture.paths.filter(path => path === '/api/v1/assets')).toEqual([]);
});
