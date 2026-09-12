import { describe, expect, it, vi } from 'vitest';

import { createTrashApi } from '../../../../src/features/trash/trash-api';

describe('trash API', () => {
  it('consumes the generated list and revision mutation routes', async () => {
    const trashed = {
      id: 'doc-1',
      workspaceId: 'workspace-1',
      title: '页面',
      parentId: null,
      sortOrder: 'a',
      revision: 4,
      status: 'trashed' as const,
      updatedAt: '2026-09-07T00:00:00.000Z',
      trashedAt: '2026-09-07T00:00:00.000Z',
    };
    const GET = vi.fn(async () => ({ data: [trashed], response: new Response(null, { status: 200 }) }));
    const POST = vi.fn(async () => ({ data: { revision: 5 }, response: new Response(null, { status: 200 }) }));
    const api = createTrashApi({ GET, POST } as never);

    await expect(api.list()).resolves.toEqual([trashed]);
    await api.trash('doc-1', 4);
    await api.restore('doc-1', 5);

    expect(GET).toHaveBeenCalledWith('/api/v1/documents/trash', {});
    expect(POST).toHaveBeenNthCalledWith(1, '/api/v1/documents/{id}/trash', {
      params: { path: { id: 'doc-1' } },
      body: { baseRevision: 4 },
    });
    expect(POST).toHaveBeenNthCalledWith(2, '/api/v1/documents/{id}/restore', {
      params: { path: { id: 'doc-1' } },
      body: { baseRevision: 5 },
    });
  });
});
