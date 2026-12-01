import type { InfiniteData, QueryClient, QueryKey } from '@tanstack/react-query';
import { queryKeys } from '../../app/query-keys';
import { type CaptureCard, type CaptureDetail, type CapturePage, type CaptureView, toCaptureCard } from './capture-api';
import { invalidateCaptureCounts } from './capture-count-events';

export { invalidateCaptureCounts } from './capture-count-events';

type Listing = InfiniteData<CapturePage, string | undefined>;
type CachedListFilter = { view?: CaptureView; kind?: string | null; tag?: string | null; q?: string };

export type CapturePosition = {
  key: QueryKey;
  page: number;
  index: number;
  capture: CaptureCard;
  beforeId?: string;
  afterId?: string;
};

function matchesListFilter(card: CaptureCard, filter?: CachedListFilter): boolean {
  const view = filter?.view ?? 'all';
  if (card.trashedAt !== null) return view === 'trashed';
  if (view === 'trashed') return false;
  if (view === 'archived') return card.archived;
  if (view === 'pinned') return card.pinned && !card.archived;
  if (view === 'all') return !card.archived;
  if (view === 'random') return !card.archived;
  return true;
}

function isInfiniteCaptureList(data: unknown): data is Listing {
  return Boolean(data && typeof data === 'object' && Array.isArray((data as { pages?: unknown }).pages));
}

export function removeCaptureFromLists(client: QueryClient, id: string): CapturePosition[] {
  const positions: CapturePosition[] = [];
  for (const [key, data] of client.getQueriesData<unknown>({ queryKey: queryKeys.captures.listRoot })) {
    if (!isInfiniteCaptureList(data)) continue;
    data.pages.forEach((page, pageIndex) =>
      page.items.forEach((capture, index) => {
        if (capture.id === id) {
          positions.push({
            key,
            page: pageIndex,
            index,
            capture,
            ...(page.items[index - 1] ? { beforeId: page.items[index - 1]!.id } : {}),
            ...(page.items[index + 1] ? { afterId: page.items[index + 1]!.id } : {}),
          });
        }
      }),
    );
    client.setQueryData<Listing>(key, old =>
      !isInfiniteCaptureList(old)
        ? old
        : {
            ...old,
            pages: old.pages.map(page => ({ ...page, items: page.items.filter(item => item.id !== id) })),
          },
    );
  }
  void client.invalidateQueries({ queryKey: queryKeys.captures.recentRoot });
  return positions;
}

export function restoreCapturePositions(client: QueryClient, positions: CapturePosition[], updated?: CaptureCard) {
  for (const position of positions) {
    client.setQueryData<Listing>(position.key, old =>
      !isInfiniteCaptureList(old)
        ? old
        : {
            ...old,
            pages: old.pages.map((page, index) => {
              if (index !== position.page) return page;
              const capture = updated ?? position.capture;
              const items = page.items.filter(item => item.id !== capture.id);
              const after = items.findIndex(item => item.id === position.afterId);
              const before = items.findIndex(item => item.id === position.beforeId);
              items.splice(after >= 0 ? after : before >= 0 ? before + 1 : position.index, 0, capture);
              return { ...page, items };
            }),
          },
    );
  }
  if (positions.length > 0) {
    void client.invalidateQueries({ queryKey: queryKeys.captures.recentRoot });
  }
}

export function updateCaptureCaches(client: QueryClient, capture: CaptureCard | CaptureDetail) {
  const detailKey = queryKeys.captures.detail(capture.id);
  const previous = client.getQueryData<CaptureDetail>(detailKey);
  if (previous && capture.revision < previous.revision) return;
  invalidateCaptureCounts(client);
  void client.invalidateQueries({ queryKey: queryKeys.captures.recentRoot });
  const card: CaptureCard = 'entries' in capture ? toCaptureCard(capture) : capture;
  if ('entries' in capture) {
    client.setQueryData(detailKey, capture);
  } else {
    client.setQueryData<CaptureDetail | undefined>(detailKey, old =>
      old
        ? {
            ...old,
            title: card.title,
            displayTitle: card.displayTitle,
            pinned: card.pinned,
            archived: card.archived,
            revision: card.revision,
            tags: card.tags,
            snapshot: old.snapshot
              ? { ...old.snapshot, ...card.snapshot }
              : card.snapshot
                ? { ...card.snapshot, readableMarkdown: null }
                : null,
            enrichment: card.enrichment,
            entryCount: card.entryCount,
            trashedAt: card.trashedAt,
            updatedAt: card.updatedAt,
          }
        : undefined,
    );
  }

  const detailChanged = !previous || previous !== client.getQueryData(detailKey);
  for (const [key, existing] of client.getQueriesData<unknown>({ queryKey: queryKeys.captures.listRoot })) {
    const filter = key[2] as CachedListFilter | undefined;
    // The server searches entries, snapshot text and enrichment, which are absent from list cards.
    if (filter?.q?.trim()) {
      if (detailChanged) void client.invalidateQueries({ queryKey: key, exact: true });
      continue;
    }
    const stays = matchesListFilter(card, filter);
    const kindMatch = !filter?.kind || filter.kind === card.kind;
    const normalizedTag = filter?.tag?.trim().toLocaleLowerCase();
    const tagMatch = !normalizedTag || card.tags.some(t => t.name.toLocaleLowerCase() === normalizedTag);
    const visible = stays && kindMatch && tagMatch;
    if (!isInfiniteCaptureList(existing)) {
      if (visible && filter?.view !== 'random') {
        void client.invalidateQueries({ queryKey: key, exact: true });
      }
      continue;
    }
    const alreadyInList = existing.pages.some(
      page => Array.isArray(page.items) && page.items.some(item => item.id === card.id),
    );

    if (alreadyInList) {
      client.setQueryData<Listing>(key, old =>
        !isInfiniteCaptureList(old)
          ? old
          : {
              ...old,
              pages: old.pages.map(page => ({
                ...page,
                items: page.items.flatMap(item => (item.id !== card.id ? [item] : visible ? [card] : [])),
              })),
            },
      );
    } else if (visible && filter?.view !== 'random') {
      void client.invalidateQueries({ queryKey: key, exact: true });
    }
  }
}
