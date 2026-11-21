import { vi } from 'vitest';
import type {
  CaptureApi,
  CaptureCard,
  CaptureDetail,
  CaptureStats,
  CaptureTagSummary,
} from '../../../../src/features/captures/capture-api';

export function captureFixture(overrides: Partial<CaptureCard> = {}): CaptureCard {
  return {
    id: 'capture-1',
    kind: 'link',
    rawText: 'https://example.com/article',
    sourceUrl: 'https://example.com/article',
    sourceHostname: 'example.com',
    title: null,
    displayTitle: '站点标题',
    pinned: false,
    archived: false,
    revision: 1,
    assets: [],
    tags: [],
    snapshot: {
      status: 'ready',
      origin: 'server',
      title: '站点标题',
      description: '文章摘要',
      siteName: 'Example',
      author: null,
      coverAssetId: null,
      coverWidth: null,
      coverHeight: null,
      hasReadableContent: true,
      errorCode: null,
      fetchedAt: '2026-09-13T00:05:00Z',
    },
    enrichment: {
      status: 'ready',
      summary: 'AI 提取的核心摘要',
      imageCaption: null,
      modelName: 'gpt-test',
      errorCode: null,
      enrichedAt: '2026-09-13T00:06:00Z',
    },
    entryCount: 0,
    latestEntry: null,
    trashedAt: null,
    createdAt: '2026-09-13T00:00:00Z',
    updatedAt: '2026-09-13T00:00:00Z',
    ...overrides,
  };
}

export function captureDetailFixture(
  overrides: Partial<Omit<CaptureDetail, 'snapshot'>> & {
    snapshot?: CaptureCard['snapshot'] | CaptureDetail['snapshot'];
  } = {},
): CaptureDetail {
  const { snapshot: overrideSnapshot, ...restOverrides } = overrides;
  const card = captureFixture(restOverrides as Partial<CaptureCard>);
  const { latestEntry: _latest, snapshot, ...rest } = card;
  const effectiveSnapshot = overrideSnapshot === undefined ? snapshot : overrideSnapshot;
  return {
    ...rest,
    snapshot: effectiveSnapshot
      ? {
          ...effectiveSnapshot,
          readableMarkdown:
            'readableMarkdown' in effectiveSnapshot
              ? (effectiveSnapshot as { readableMarkdown: string | null }).readableMarkdown
              : '# 站点标题\n\n这是提取后的站内纯净正文内容。',
        }
      : null,
    entries: restOverrides.entries ?? [],
  };
}

export function captureApiMock(overrides: Partial<CaptureApi> = {}): CaptureApi {
  const detail = captureDetailFixture();
  const stats: CaptureStats = { total: 0, pinned: 0, archived: 0, trashed: 0 };
  const tags: CaptureTagSummary[] = [];
  return {
    list: vi.fn(async () => ({ items: [], nextCursor: null })),
    get: vi.fn(async id => ({ ...detail, id })),
    create: vi.fn(async () => ({ id: detail.id, revision: 1, capture: detail })),
    patch: vi.fn(async () => detail),
    addTag: vi.fn(async () => detail),
    removeTag: vi.fn(async () => detail),
    addEntry: vi.fn(async () => detail),
    updateEntry: vi.fn(async () => detail),
    deleteEntry: vi.fn(async () => detail),
    trash: vi.fn(async () => ({ ...detail, trashedAt: '2026-09-14T00:00:00Z' })),
    restore: vi.fn(async () => ({ ...detail, trashedAt: null })),
    deletePermanently: vi.fn(async () => undefined),
    refreshSnapshot: vi.fn(async () => detail),
    reEnrich: vi.fn(async () => detail),
    promoteToDocument: vi.fn(async () => ({ documentId: 'doc-promoted', title: detail.displayTitle })),
    listTags: vi.fn(async () => tags),
    getStats: vi.fn(async () => stats),
    ...overrides,
  };
}
