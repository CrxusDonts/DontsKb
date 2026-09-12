import type { Capture } from '../../../../src/features/captures/capture-api';
export function captureFixture(overrides: Partial<Capture> = {}): Capture {
  return {
    id: 'capture-1',
    workspaceId: 'workspace-1',
    actorId: 'actor-1',
    clientOperationId: 'op-1',
    kind: 'link',
    source: 'web',
    rawText: 'https://example.com/article',
    sourceUrl: 'https://example.com/article',
    userTitle: null,
    note: null,
    displayTitle: '站点标题',
    previewTitle: '站点标题',
    previewDescription: '文章摘要',
    previewSiteName: 'Example',
    previewImageAssetId: null,
    previewStatus: 'ready',
    previewSourceRevision: 1,
    revision: 1,
    trashedAt: null,
    createdAt: '2026-09-13T00:00:00Z',
    updatedAt: '2026-09-13T00:00:00Z',
    assetIds: [],
    ...overrides,
  };
}
