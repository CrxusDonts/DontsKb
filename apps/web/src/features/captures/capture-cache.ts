import type { InfiniteData, QueryClient, QueryKey } from '@tanstack/react-query';
import { type Capture, type CaptureFilters, type CapturePage, captureKeys } from './capture-api';

import { invalidateCaptureCounts } from './capture-count-events';
export { invalidateCaptureCounts } from './capture-count-events';

type Listing = InfiniteData<CapturePage, string | undefined>;
export type CapturePosition = {
  key: QueryKey;
  page: number;
  index: number;
  capture: Capture;
  beforeId?: string;
  afterId?: string;
};
export function removeCaptureFromLists(client: QueryClient, id: string): CapturePosition[] {
  const positions: CapturePosition[] = [];
  for (const [key, data] of client.getQueriesData<Listing>({ queryKey: ['captures', 'list'] })) {
    data?.pages.forEach((page, pageIndex) =>
      page.items.forEach((capture, index) => {
        if (capture.id === id)
          positions.push({
            key,
            page: pageIndex,
            index,
            capture,
            ...(page.items[index - 1] ? { beforeId: page.items[index - 1]!.id } : {}),
            ...(page.items[index + 1] ? { afterId: page.items[index + 1]!.id } : {}),
          });
      }),
    );
    client.setQueryData<Listing>(
      key,
      old =>
        old && {
          ...old,
          pages: old.pages.map(page => ({ ...page, items: page.items.filter(item => item.id !== id) })),
        },
    );
  }
  return positions;
}
export function restoreCapturePositions(client: QueryClient, positions: CapturePosition[], updated?: Capture) {
  for (const position of positions)
    client.setQueryData<Listing>(
      position.key,
      old =>
        old && {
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
export function updateCaptureCaches(client: QueryClient, capture: Capture) {
  invalidateCaptureCounts(client);
  client.setQueryData(captureKeys.detail(capture.id), capture);
  const activeCount =
    capture.organization?.linkedDocumentCount ?? capture.documentLinks?.filter(link => link.status === 'active').length;
  for (const [key] of client.getQueriesData<Listing>({ queryKey: ['captures', 'list'] })) {
    const filteredOut =
      (key[2] as CaptureFilters | undefined)?.unorganized && activeCount !== undefined && activeCount > 0;
    client.setQueryData<Listing>(
      key,
      old =>
        old && {
          ...old,
          pages: old.pages.map(page => ({
            ...page,
            items: page.items.flatMap(item => (item.id !== capture.id ? [item] : filteredOut ? [] : [capture])),
          })),
        },
    );
  }
}
