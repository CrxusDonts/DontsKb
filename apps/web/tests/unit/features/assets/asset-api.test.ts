// @vitest-environment jsdom

import { File as TransportFile } from 'node:buffer';
import { createBackendClient } from '@dontskb/api-client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// jsdom's File and Node's Request are separate implementations; use one transport-compatible realm.
beforeEach(async () => {
  const nativeForm = await new Response('', {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  }).formData();
  vi.stubGlobal('FormData', nativeForm.constructor);
  vi.stubGlobal('File', TransportFile);
});
afterEach(() => vi.unstubAllGlobals());

import { createAssetApi } from '../../../../src/features/assets/asset-api';

const metadata = {
  id: '11111111-1111-4111-8111-111111111111',
  fileName: 'notes.txt',
  contentType: 'text/plain',
  size: 5,
  sha256: 'a'.repeat(64),
  createdAt: '2026-11-07T00:00:00Z',
};
it('uploads real multipart bytes through the Java API before publishing editor metadata', async () => {
  const requests: Request[] = [];
  const client = createBackendClient('https://kb.test', async input => {
    const request = input as Request;
    requests.push(request.clone());
    return Response.json({ code: 'success', desc: '成功', data: metadata }, { status: 201 });
  });
  const api = createAssetApi(client);
  const uploaded = await api.upload(new File(['hello'], 'notes.txt', { type: 'text/plain' }));
  expect(uploaded).toEqual({
    id: metadata.id,
    filename: 'notes.txt',
    mimeType: 'text/plain',
    size: 5,
    sha256: metadata.sha256,
    createdAt: metadata.createdAt,
  });
  expect(requests).toHaveLength(1);
  expect(requests[0]!.url).toBe('https://kb.test/api/v1/assets');
  expect(await requests[0]!.clone().text()).toContain('filename="notes.txt"');
  const form = await requests[0]!.formData();
  const file = form.get('file') as File;
  expect(file.name).toBe('notes.txt');
  expect(await file.text()).toBe('hello');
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
