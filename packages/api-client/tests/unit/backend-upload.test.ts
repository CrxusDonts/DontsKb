import { describe, expect, it, vi } from 'vitest';
import { createBackendClient } from '../../src/backend-client.js';
import { uploadBackendAsset } from '../../src/index.js';

const hash = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824';
const asset = {
  id: 'upload-a',
  fileName: 'hello.txt',
  contentType: 'text/plain',
  size: 5,
  sha256: hash,
  createdAt: '2026-11-08T00:00:00Z',
};
const ticket = {
  asset,
  status: 'pending',
  method: 'PUT',
  url: 'https://s3.test/object?signature=capability',
  headers: { 'Content-Type': 'text/plain', 'If-None-Match': '*' },
  expiresAt: '2099-11-08T00:00:00Z',
};
const file = { fileName: 'hello.txt', contentType: 'text/plain', bytes: new Blob(['hello'], { type: 'text/plain' }) };
const ok = (data: unknown, status = 200) => Response.json({ code: 'success', desc: '成功', data }, { status });
const error = (status: number, code = 'conflict') => Response.json({ code, desc: '失败', data: null }, { status });

describe('presigned backend upload', () => {
  it('reuses a caller operation id when the prepare response is lost', async () => {
    const operationId = crypto.randomUUID();
    const operations: string[] = [];
    const client = createBackendClient('https://kb.test', async input => {
      const request = input as Request;
      if (request.url.endsWith('/complete')) return ok(asset);
      operations.push((await request.json()).operationId);
      if (operations.length === 1) throw new TypeError('connection lost after prepare');
      return ok(ticket);
    });
    const options = { operationId, fetch: vi.fn(async () => new Response()) };
    await expect(uploadBackendAsset(client, file, options)).rejects.toThrow();
    await expect(uploadBackendAsset(client, file, options)).resolves.toEqual(asset);
    expect(operations).toEqual([operationId, operationId]);
    expect(options.fetch).toHaveBeenCalledTimes(1);
  });

  it.each([200, 412])(
    'persists the stable id before an isolated S3 PUT (%s), then confirms with JSON only',
    async status => {
      const events: string[] = [];
      const requests: Request[] = [];
      const client = createBackendClient('https://kb.test', async input => {
        const request = input as Request;
        requests.push(request.clone());
        events.push(new URL(request.url).pathname);
        return request.url.endsWith('/complete') ? ok(asset, 201) : ok(ticket, 201);
      });
      client.use({
        onRequest({ request }) {
          request.headers.set('Authorization', 'Bearer private');
        },
      });
      const put = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        events.push('put');
        expect(request.headers.get('Authorization')).toBeNull();
        expect([...request.headers.keys()].sort()).toEqual(['content-type', 'if-none-match']);
        expect(request.credentials).toBe('omit');
        expect(request.redirect).toBe('error');
        expect(request.referrerPolicy).toBe('no-referrer');
        expect(await request.text()).toBe('hello');
        return new Response(null, { status });
      });
      expect(
        await uploadBackendAsset(client, file, {
          fetch: put,
          onUploadStarted: async id => {
            expect(id).toBe(asset.id);
            events.push('persist');
          },
        }),
      ).toEqual(asset);
      expect(events).toEqual(['/api/v1/assets/uploads', 'persist', 'put', '/api/v1/assets/uploads/upload-a/complete']);
      expect(await requests[0]!.json()).toMatchObject({
        fileName: 'hello.txt',
        contentType: 'text/plain',
        size: 5,
        sha256: hash,
        operationId: expect.any(String),
      });
      expect(requests[1]!.headers.get('content-type') ?? '').not.toMatch(/multipart/);
    },
  );

  it('retains the id when confirmation outcome is unknown, then recovers already committed metadata', async () => {
    let saved = '';
    let committed = false;
    const client = createBackendClient('https://kb.test', async input => {
      const request = input as Request;
      if (request.url.endsWith('/complete')) {
        committed = true;
        throw new TypeError('network failed');
      }
      return ok(committed ? asset : ticket, 201);
    });
    const put = vi.fn(async () => new Response());
    await expect(
      uploadBackendAsset(client, file, {
        fetch: put,
        onUploadStarted: async id => {
          saved = id;
        },
      }),
    ).rejects.toThrow();
    expect(saved).toBe(asset.id);
    expect(await uploadBackendAsset(client, file, { fetch: put, resumeAssetId: saved })).toEqual(asset);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('resumes a pending ticket without preparing a new object', async () => {
    const paths: string[] = [];
    const client = createBackendClient('https://kb.test', async input => {
      const path = new URL((input as Request).url).pathname;
      paths.push(path);
      if (path === '/api/v1/assets/upload-a') return error(404);
      return ok(path.endsWith('/complete') ? asset : ticket);
    });
    expect(
      await uploadBackendAsset(client, file, { resumeAssetId: asset.id, fetch: async () => new Response() }),
    ).toEqual(asset);
    expect(paths).toEqual([
      '/api/v1/assets/upload-a',
      '/api/v1/assets/uploads/upload-a',
      '/api/v1/assets/uploads/upload-a/complete',
    ]);
  });

  it.each([404, 409])('replaces missing or expired ticket (%s) only after metadata recovery', async status => {
    const paths: string[] = [];
    const client = createBackendClient('https://kb.test', async input => {
      const path = new URL((input as Request).url).pathname;
      paths.push(path);
      if (path === '/api/v1/assets/upload-a') return error(404);
      if (path === '/api/v1/assets/uploads/upload-a') return error(status);
      return ok(path.endsWith('/complete') ? asset : ticket);
    });
    await uploadBackendAsset(client, file, { resumeAssetId: asset.id, fetch: async () => new Response() });
    expect(paths).toContain('/api/v1/assets/uploads');
  });

  it('does not replace tickets on permission, rate limit, or server errors', async () => {
    for (const status of [401, 403, 429, 500]) {
      const paths: string[] = [];
      const client = createBackendClient('https://kb.test', async input => {
        const path = new URL((input as Request).url).pathname;
        paths.push(path);
        return path === '/api/v1/assets/upload-a' ? error(404) : error(status);
      });
      await expect(uploadBackendAsset(client, file, { resumeAssetId: asset.id })).rejects.toMatchObject({ status });
      expect(paths).not.toContain('/api/v1/assets/uploads');
    }
  });

  it('rejects mismatched committed and pending fingerprints before writing bytes', async () => {
    for (const pending of [false, true]) {
      const put = vi.fn();
      const client = createBackendClient('https://kb.test', async input => {
        if (pending && (input as Request).url.endsWith('/assets/upload-a')) return error(404);
        return ok(pending ? { ...ticket, asset: { ...asset, sha256: '0'.repeat(64) } } : { ...asset, size: 6 });
      });
      await expect(uploadBackendAsset(client, file, { resumeAssetId: asset.id, fetch: put })).rejects.toThrow('不一致');
      expect(put).not.toHaveBeenCalled();
    }
  });

  it('keeps legitimate committed files above 6 MiB recoverable and rejects new oversized uploads', async () => {
    const bytes = new Blob([new Uint8Array(6 * 1024 * 1024 + 1)]);
    const digest = await crypto.subtle.digest('SHA-256', await bytes.arrayBuffer());
    const sha256 = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
    const send = vi.fn(async () => ok({ ...asset, size: bytes.size, sha256 }));
    const client = createBackendClient('https://kb.test', send);
    await expect(uploadBackendAsset(client, { ...file, bytes })).rejects.toThrow('6 MiB');
    expect(send).not.toHaveBeenCalled();
    expect(await uploadBackendAsset(client, { ...file, bytes }, { resumeAssetId: asset.id })).toMatchObject({
      size: bytes.size,
    });
  });

  it('propagates cancellation during persistence and S3 transfer without confirming', async () => {
    for (const phase of ['persist', 'put']) {
      const controller = new AbortController();
      const requests: string[] = [];
      const client = createBackendClient('https://kb.test', async input => {
        requests.push((input as Request).url);
        return ok(ticket);
      });
      const put = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        expect(init?.signal).toBe(controller.signal);
        controller.abort();
        return new Response();
      });
      await expect(
        uploadBackendAsset(client, file, {
          signal: controller.signal,
          fetch: put,
          onUploadStarted: async () => {
            if (phase === 'persist') controller.abort();
          },
        }),
      ).rejects.toMatchObject({ name: 'AbortError' });
      expect(requests).toHaveLength(1);
      expect(put).toHaveBeenCalledTimes(phase === 'persist' ? 0 : 1);
    }
  });

  it.each(['prepare', 'resume'])(
    'persists a successful %s ticket even if cancellation arrives with its response',
    async phase => {
      const controller = new AbortController();
      const saved: string[] = [];
      const put = vi.fn();
      const paths: string[] = [];
      const client = createBackendClient('https://kb.test', async input => {
        const path = new URL((input as Request).url).pathname;
        paths.push(path);
        if (path === '/api/v1/assets/upload-a') return error(404);
        const response = ok(ticket, phase === 'prepare' ? 201 : 200);
        controller.abort();
        return response;
      });
      await expect(
        uploadBackendAsset(client, file, {
          signal: controller.signal,
          fetch: put,
          ...(phase === 'resume' ? { resumeAssetId: asset.id } : {}),
          onUploadStarted: async id => {
            saved.push(id);
          },
        }),
      ).rejects.toMatchObject({ name: 'AbortError' });
      expect(saved).toEqual([asset.id]);
      expect(put).not.toHaveBeenCalled();
      expect(paths.some(path => path.endsWith('/complete'))).toBe(false);
    },
  );

  it('requires S3 success or 412 before backend confirmation', async () => {
    const send = vi.fn(async () => ok(ticket));
    await expect(
      uploadBackendAsset(createBackendClient('https://kb.test', send), file, {
        fetch: async () => new Response(null, { status: 403 }),
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
