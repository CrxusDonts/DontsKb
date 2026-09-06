import { createApiClient } from '@dontskb/api-client';
import { describe, expect, it, vi } from 'vitest';

import { createAssetApi } from '../../../../src/features/assets/asset-api';

describe('AssetApi', () => {
  it('uploads the selected file as authenticated same-origin multipart data', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      expect(request.method).toBe('POST');
      const multipartBody = await request.clone().text();
      expect(multipartBody).toContain('name="file"');
      expect(request.headers.get('content-type')).toContain('multipart/form-data; boundary=');
      expect(request.signal.aborted).toBe(false);
      return new Response(JSON.stringify({
        id: '11111111-1111-4111-8111-111111111111',
        filename: '示意图.png',
        mimeType: 'image/png',
        size: 8,
        sha256: 'asset-sha',
        createdAt: '2026-09-05T00:00:00.000Z',
      }), { status: 201, headers: { 'content-type': 'application/json' } });
    });
    const file = new File(['png-data'], '示意图.png', { type: 'image/png' });
    const signal = new AbortController().signal;
    const api = createAssetApi(createApiClient('https://dontskb.local', fetch));

    const result = await api.upload(file, signal);

    expect(fetch).toHaveBeenCalledOnce();
    expect(new URL((fetch.mock.calls[0]?.[0] as Request).url).pathname)
      .toBe('/api/v1/assets');
    expect(result.filename).toBe('示意图.png');
  });

  it('surfaces the server problem detail when upload fails', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify({
      type: 'about:blank',
      title: 'Payload Too Large',
      status: 413,
      code: 'ASSET_TOO_LARGE',
      detail: 'Files must be at most 20 MiB.',
    }), { status: 413, headers: { 'content-type': 'application/problem+json' } }));
    const api = createAssetApi(createApiClient('https://dontskb.local', fetch));

    await expect(api.upload(new File(['x'], 'large.zip', { type: 'application/zip' })))
      .rejects.toThrow('Files must be at most 20 MiB.');
  });
});
