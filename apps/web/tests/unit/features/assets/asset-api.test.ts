// @vitest-environment jsdom

import { File as TransportFile } from 'node:buffer';
import { webcrypto } from 'node:crypto';
import { createBackendClient } from '@dontskb/api-client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// jsdom's File and Node's Request are separate implementations; use one transport-compatible realm.
beforeEach(async () => {
  const nativeForm = await new Response('', {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  }).formData();
  vi.stubGlobal('FormData', nativeForm.constructor);
  vi.stubGlobal('File', TransportFile);
  vi.stubGlobal('crypto', webcrypto);
});
afterEach(() => vi.unstubAllGlobals());

import { createAssetApi } from '../../../../src/features/assets/asset-api';

const metadata = {
  id: '11111111-1111-4111-8111-111111111111',
  fileName: 'notes.txt',
  contentType: 'text/plain',
  size: 5,
  sha256: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
  createdAt: '2026-11-07T00:00:00Z',
};
it('persists a stable id before S3 bytes and publishes editor metadata only after Java confirmation', async () => {
  const requests: Request[] = [];
  const started = vi.fn(async () => {});
  const put = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    expect(started).toHaveBeenCalledWith(metadata.id);
    expect(init?.credentials).toBe('omit');
    expect(await (init?.body as Blob).text()).toBe('hello');
    return new Response();
  });
  vi.stubGlobal('fetch', put);
  const client = createBackendClient('https://kb.test', async input => {
    const request = input as Request;
    requests.push(request.clone());
    const data = request.url.endsWith('/complete')
      ? metadata
      : {
          asset: metadata,
          status: 'pending',
          method: 'PUT',
          url: 'https://s3.test/private',
          headers: { 'Content-Type': 'text/plain', 'If-None-Match': '*' },
          expiresAt: '2099-01-01T00:00:00Z',
        };
    return Response.json({ code: 'success', desc: '成功', data }, { status: 201 });
  });
  const api = createAssetApi(client);
  const uploaded = await api.upload(new File(['hello'], 'notes.txt', { type: 'text/plain' }), undefined, {
    onUploadStarted: started,
  });
  expect(uploaded).toEqual({
    id: metadata.id,
    filename: 'notes.txt',
    mimeType: 'text/plain',
    size: 5,
    sha256: metadata.sha256,
    createdAt: metadata.createdAt,
  });
  expect(requests).toHaveLength(2);
  expect(requests[0]!.url).toBe('https://kb.test/api/v1/assets/uploads');
  expect(await requests[0]!.json()).toMatchObject({ fileName: 'notes.txt', size: 5, sha256: metadata.sha256 });
  expect(put).toHaveBeenCalledTimes(1);
});
it('does not publish an upload on server rejection or caller cancellation', async () => {
  const api = createAssetApi(
    createBackendClient('https://kb.test', async () =>
      Response.json({ code: 'payload_too_large', desc: '附件超限', data: null }, { status: 413 }),
    ),
  );
  await expect(api.upload(new File(['x'], 'notes.txt'))).rejects.toThrow('附件超限');
  const controller = new AbortController();
  controller.abort();
  await expect(api.upload(new File(['x'], 'notes.txt'), controller.signal)).rejects.toMatchObject({
    name: 'AbortError',
  });
});

it('rejects files above the six MiB upload budget before sending bytes', async () => {
  const send = vi.fn(async () => Response.json({ code: 'success', desc: '成功', data: metadata }));
  const api = createAssetApi(createBackendClient('https://kb.test', send));
  await expect(api.upload(new File([new Uint8Array(6 * 1024 * 1024 + 1)], 'large.bin'))).rejects.toThrow('6 MiB');
  expect(send).not.toHaveBeenCalled();
});
