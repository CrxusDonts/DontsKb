import { QueryClient } from '@tanstack/react-query';
import { expect, it } from 'vitest';
import { type CapturePage, captureKeys } from '../../../../src/features/captures/capture-api';
import {
  removeCaptureFromLists,
  restoreCapturePositions,
  updateCaptureCaches,
} from '../../../../src/features/captures/capture-cache';
import { captureDetailFixture, captureFixture } from './capture-fixture';

it('removes and restores cards at their exact list positions', () => {
  const client = new QueryClient();
  const a = captureFixture({ id: 'a' });
  const b = captureFixture({ id: 'b' });
  const c = captureFixture({ id: 'c' });
  const key = captureKeys.list({ view: 'all' });
  client.setQueryData(key, {
    pages: [{ items: [a, b, c], nextCursor: null } satisfies CapturePage],
    pageParams: [undefined],
  });

  const positions = removeCaptureFromLists(client, 'b');
  expect(positions).toHaveLength(1);
  expect(client.getQueryData<{ pages: CapturePage[] }>(key)?.pages[0]?.items.map(i => i.id)).toEqual(['a', 'c']);

  restoreCapturePositions(client, positions, captureFixture({ id: 'b', pinned: true }));
  const restored = client.getQueryData<{ pages: CapturePage[] }>(key)?.pages[0]?.items;
  expect(restored?.map(i => i.id)).toEqual(['a', 'b', 'c']);
  expect(restored?.[1]?.pinned).toBe(true);
});

it('updates detail caches and filters archived or trashed cards out of incompatible view caches', () => {
  const client = new QueryClient();
  const active = captureFixture({ id: 'cap-1', archived: false, pinned: true });
  const allKey = captureKeys.list({ view: 'all' });
  const pinnedKey = captureKeys.list({ view: 'pinned' });
  const archivedKey = captureKeys.list({ view: 'archived' });

  client.setQueryData(allKey, { pages: [{ items: [active], nextCursor: null }], pageParams: [undefined] });
  client.setQueryData(pinnedKey, { pages: [{ items: [active], nextCursor: null }], pageParams: [undefined] });
  client.setQueryData(archivedKey, { pages: [{ items: [], nextCursor: null }], pageParams: [undefined] });

  const archivedDetail = captureDetailFixture({
    id: 'cap-1',
    archived: true,
    pinned: true,
    revision: 2,
    entries: [{ id: 'e-1', body: '追记', createdAt: '2026-09-14T00:00:00Z', updatedAt: '2026-09-14T00:00:00Z' }],
  });
  updateCaptureCaches(client, archivedDetail);

  expect(client.getQueryData<{ pages: CapturePage[] }>(allKey)?.pages[0]?.items).toEqual([]);
  expect(client.getQueryData<{ pages: CapturePage[] }>(pinnedKey)?.pages[0]?.items).toEqual([]);
  expect(client.getQueryData(captureKeys.detail('cap-1'))).toEqual(archivedDetail);
});
