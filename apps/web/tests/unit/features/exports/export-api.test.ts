import { describe, expect, it, vi } from 'vitest';

import { createWorkspaceExportApi } from '../../../../src/features/exports/export-api';

function response(status: number, headers: HeadersInit = {}) {
  return new Response(null, { status, headers });
}

describe('workspace export API', () => {
  it('requests the generated binary route and keeps the attachment filename and bytes', async () => {
    const blob = new Blob(['portable bytes'], { type: 'application/zip' });
    const GET = vi.fn(async () => ({
      data: blob,
      response: response(200, {
        'content-type': 'application/zip',
        'content-disposition': 'attachment; filename="dontskb-export-2026-09-07.zip"',
      }),
    }));
    const api = createWorkspaceExportApi({ GET } as never);
    const controller = new AbortController();

    const downloaded = await api.download(controller.signal);

    expect(GET).toHaveBeenCalledWith('/api/v1/exports/workspace', {
      parseAs: 'blob',
      signal: controller.signal,
    });
    expect(downloaded.filename).toBe('dontskb-export-2026-09-07.zip');
    expect(await downloaded.blob.text()).toBe('portable bytes');
  });

  it('uses a safe fallback when a successful response omits a usable filename', async () => {
    const GET = vi.fn(async () => ({
      data: new Blob(['zip'], { type: 'application/zip' }),
      response: response(200, { 'content-type': 'application/zip' }),
    }));

    await expect(createWorkspaceExportApi({ GET } as never).download())
      .resolves.toMatchObject({ filename: 'dontskb-export.zip' });
  });

  it('reports the 256 MiB limit without accepting a partial archive', async () => {
    const GET = vi.fn(async () => ({
      error: { detail: 'server detail' },
      response: response(413, { 'content-type': 'application/problem+json' }),
    }));

    await expect(createWorkspaceExportApi({ GET } as never).download())
      .rejects.toThrow('工作区导出超过 256 MiB 上限');
  });

  it('rejects an unexpected success payload and keeps the error retryable', async () => {
    const GET = vi.fn(async () => ({
      data: new Blob(['html error'], { type: 'text/html' }),
      response: response(200, { 'content-type': 'text/html' }),
    }));

    await expect(createWorkspaceExportApi({ GET } as never).download())
      .rejects.toThrow('导出失败，请重试');
  });

  it('turns transport failures into a readable retry message', async () => {
    const GET = vi.fn(async () => { throw new TypeError('Failed to fetch'); });

    await expect(createWorkspaceExportApi({ GET } as never).download())
      .rejects.toThrow('导出失败，请重试');
  });
});
