import { expect, it, vi } from 'vitest';
import { createJavaClient } from '../../src/java.js';

const asset = {
  id: 'upload-a',
  fileName: 'hello.txt',
  contentType: 'text/plain',
  size: 5,
  sha256: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
  createdAt: '2026-11-08T00:00:00Z',
};
const ticket = {
  asset,
  status: 'pending',
  method: 'PUT',
  url: 'https://s3.test/private',
  headers: { 'Content-Type': 'text/plain', 'If-None-Match': '*' },
  expiresAt: '2099-01-01T00:00:00Z',
};
const ok = (data: unknown) => Response.json({ code: 'success', desc: '成功', data });
const login = {
  token: 'private-token',
  tokenType: 'Bearer' as const,
  expiresAt: '2099-01-01T00:00:00Z',
  user: { id: 'owner', username: 'owner' },
};
const file = { filename: 'hello.txt', mimeType: 'text/plain', bytes: new TextEncoder().encode('hello') };

it('uses shared JSON prepare / raw S3 PUT / JSON complete protocol without bearer on S3', async () => {
  const requests: Request[] = [];
  const sdk = createJavaClient({
    baseUrl: 'https://kb.test',
    fetch: async (input, init) => {
      const request = new Request(input, init);
      requests.push(request);
      if (request.url.startsWith('https://s3.test')) {
        expect(request.credentials).toBe('omit');
        expect(request.redirect).toBe('error');
        expect(request.referrerPolicy).toBe('no-referrer');
        expect(request.headers.get('Authorization')).toBeNull();
        expect(await request.text()).toBe('hello');
        return new Response();
      }
      expect(request.headers.get('Authorization')).toBe('Bearer private-token');
      return ok(request.url.endsWith('/complete') ? asset : ticket);
    },
  });
  await sdk.auth.adopt(login);
  expect(await sdk.assets.upload(file)).toEqual(asset);
  expect(requests.map(request => new URL(request.url).pathname)).toEqual([
    '/api/v1/assets/uploads',
    '/private',
    '/api/v1/assets/uploads/upload-a/complete',
  ]);
  expect(await requests[0]!.json()).toMatchObject({ sha256: asset.sha256, size: 5 });
});

it('cancels raw S3 upload on logout and does not publish a late completion', async () => {
  let began!: () => void;
  const started = new Promise<void>(resolve => {
    began = resolve;
  });
  const paths: string[] = [];
  const sdk = createJavaClient({
    baseUrl: 'https://kb.test',
    fetch: async (input, init) => {
      const request = new Request(input, init);
      paths.push(new URL(request.url).pathname);
      if (request.url.startsWith('https://s3.test')) {
        began();
        return new Promise<Response>((_resolve, reject) =>
          request.signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), {
            once: true,
          }),
        );
      }
      return ok(request.url.endsWith('/logout') ? null : ticket);
    },
  });
  await sdk.auth.adopt(login);
  const uploading = sdk.assets.upload(file);
  const rejected = expect(uploading).rejects.toMatchObject({ kind: 'abort' });
  await started;
  await sdk.auth.logout();
  await rejected;
  expect(paths.some(path => path.endsWith('/complete'))).toBe(false);
});

it('wraps oversized upload input as invalid_input without any network call', async () => {
  const fetcher = vi.fn();
  const sdk = createJavaClient({ baseUrl: 'https://kb.test', fetch: fetcher });
  await expect(sdk.assets.upload({ ...file, bytes: new Uint8Array(6 * 1024 * 1024 + 1) })).rejects.toMatchObject({
    kind: 'invalid_input',
  });
  expect(fetcher).not.toHaveBeenCalled();
});

it.each(['network', 'server', 'malformed'])(
  'preserves unknown confirmation outcome (%s) and recovers using the durable asset id',
  async failure => {
    let saved = '';
    let completed = false;
    const sdk = createJavaClient({
      baseUrl: 'https://kb.test',
      fetch: async (input, init) => {
        const request = new Request(input, init);
        if (request.url.startsWith('https://s3.test')) return new Response();
        if (request.url.endsWith('/complete')) {
          completed = true;
          if (failure === 'network') throw new TypeError('connection lost');
          if (failure === 'server') return new Response(null, { status: 503 });
          return Response.json({ malformed: true });
        }
        return ok(completed ? asset : ticket);
      },
    });
    await sdk.auth.adopt(login);
    await expect(
      sdk.assets.upload(file, {
        onUploadStarted: async id => {
          saved = id;
        },
      }),
    ).rejects.toMatchObject({ kind: 'unknown_outcome' });
    expect(saved).toBe(asset.id);
    expect(await sdk.assets.upload(file, { resumeAssetId: saved })).toEqual(asset);
  },
);
