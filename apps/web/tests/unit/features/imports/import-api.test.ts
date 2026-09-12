import { describe, expect, it, vi } from 'vitest';

import { createWorkspaceImportApi, ImportOutcomeUnknownError } from '../../../../src/features/imports/import-api';

describe('workspace import API', () => {
  it('uses repeated multipart files fields for preview through the generated client', async () => {
    const POST = vi.fn(async (_path: string, options: { bodySerializer: () => FormData }) => {
      const form = options.bodySerializer();
      expect(form.getAll('files').map(value => (value instanceof File ? value.name : value))).toEqual([
        'parent.md',
        'child.md',
      ]);
      return {
        data: { documents: [], assetCount: 0, warnings: [] },
        response: new Response(null, { status: 200 }),
      };
    });
    const files = [new File(['parent'], 'parent.md'), new File(['child'], 'child.md')];
    const api = createWorkspaceImportApi({ POST } as never);

    await api.preview(files);

    expect(POST).toHaveBeenCalledWith(
      '/api/v1/imports/preview',
      expect.objectContaining({
        body: { files },
        bodySerializer: expect.any(Function),
      }),
    );
  });

  it('treats a commit transport failure and every 5xx response as an unknown outcome', async () => {
    const transport = createWorkspaceImportApi({
      POST: vi.fn(async () => {
        throw new TypeError('network');
      }),
    } as never);
    const server = createWorkspaceImportApi({
      POST: vi.fn(async () => ({
        error: { detail: 'internal failure' },
        response: new Response(null, { status: 503 }),
      })),
    } as never);
    const files = [new File(['note'], 'note.md')];

    await expect(transport.importWorkspace(files)).rejects.toBeInstanceOf(ImportOutcomeUnknownError);
    await expect(server.importWorkspace(files)).rejects.toBeInstanceOf(ImportOutcomeUnknownError);
  });

  it('surfaces a known 4xx problem detail without marking the commit as uncertain', async () => {
    const api = createWorkspaceImportApi({
      POST: vi.fn(async () => ({
        error: { detail: 'ZIP 中包含重复路径。' },
        response: new Response(null, { status: 400 }),
      })),
    } as never);

    await expect(api.importWorkspace([new File(['zip'], 'notes.zip')])).rejects.toThrow('ZIP 中包含重复路径。');
  });
});
