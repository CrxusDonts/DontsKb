import { describe, expect, it, vi } from 'vitest';

import { createWorkspaceExportApi } from '../../../../src/features/exports/export-api';

const selection = {
  documentIds: ['00000000-0000-4000-8000-000000000001'],
  includeDescendants: false,
};

function response(status: number, headers: HeadersInit = {}) {
  return new Response(null, { status, headers });
}

describe('workspace export API', () => {
  it('posts the selected documents through the generated binary route', async () => {
    const blob = new Blob(['portable bytes'], { type: 'application/zip' });
    const POST = vi.fn(async () => ({
      data: blob,
      response: response(200, {
        'content-type': 'application/zip',
        'content-disposition': 'attachment; filename="dontskb-export-2026-09-08.zip"',
      }),
    }));
    const api = createWorkspaceExportApi({ POST } as never);
    const controller = new AbortController();

    const downloaded = await api.download(selection, controller.signal);

    expect(POST).toHaveBeenCalledWith('/api/v1/exports/documents', {
      body: selection,
      parseAs: 'blob',
      signal: controller.signal,
    });
    expect(downloaded.filename).toBe('dontskb-export-2026-09-08.zip');
    expect(await downloaded.blob.text()).toBe('portable bytes');
  });

  it('uses a safe fallback when a successful response omits a usable filename', async () => {
    const POST = vi.fn(async () => ({
      data: new Blob(['zip'], { type: 'application/zip' }),
      response: response(200, { 'content-type': 'application/zip' }),
    }));

    await expect(createWorkspaceExportApi({ POST } as never).download(selection)).resolves.toMatchObject({
      filename: 'dontskb-export.zip',
    });
  });

  it('keeps a trusted 413 detail and tells the user how to reduce the selection', async () => {
    const POST = vi.fn(async () => ({
      error: {
        status: 413,
        code: 'EXPORT_TOO_LARGE',
        detail: '单个 Markdown 文件超过 8388608 字节上限。',
      },
      response: response(413, { 'content-type': 'application/problem+json' }),
    }));

    await expect(createWorkspaceExportApi({ POST } as never).download(selection)).rejects.toThrow(
      '单个 Markdown 文件超过 8388608 字节上限。请减少选择页面或关闭“包含子页面”后重试。',
    );
  });

  it('uses a bounded fallback for an untrusted 413 payload', async () => {
    const POST = vi.fn(async () => ({
      error: '<html>proxy error</html>',
      response: response(413, { 'content-type': 'text/html' }),
    }));

    await expect(createWorkspaceExportApi({ POST } as never).download(selection)).rejects.toThrow(
      '导出超过 100 个页面、100 个附件、单页 8 MiB 或 ZIP 20 MiB 上限',
    );
  });

  it('explains that a stale selection must be refreshed after a 404', async () => {
    const POST = vi.fn(async () => ({
      error: {
        status: 404,
        code: 'EXPORT_SELECTION_UNAVAILABLE',
        detail: 'One or more selected documents are unavailable.',
      },
      response: response(404, { 'content-type': 'application/problem+json' }),
    }));

    await expect(createWorkspaceExportApi({ POST } as never).download(selection)).rejects.toThrow(
      '所选页面已不存在或已移入回收站，请刷新页面列表后重新选择。',
    );
  });

  it('rejects a ZIP larger than the advertised 20 MiB client limit', async () => {
    const POST = vi.fn(async () => ({
      data: new Blob([new Uint8Array(20 * 1024 * 1024 + 1)], { type: 'application/zip' }),
      response: response(200, { 'content-type': 'application/zip' }),
    }));

    await expect(createWorkspaceExportApi({ POST } as never).download(selection)).rejects.toThrow(
      'ZIP 超过 20 MiB 上限',
    );
  });

  it('rejects an unexpected success payload and keeps transport failures retryable', async () => {
    const badPayload = vi.fn(async () => ({
      data: new Blob(['html error'], { type: 'text/html' }),
      response: response(200, { 'content-type': 'text/html' }),
    }));
    const transportFailure = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    await expect(createWorkspaceExportApi({ POST: badPayload } as never).download(selection)).rejects.toThrow(
      '导出失败，请重试',
    );
    await expect(createWorkspaceExportApi({ POST: transportFailure } as never).download(selection)).rejects.toThrow(
      '导出失败，请重试',
    );
  });
});
