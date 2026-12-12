import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { queryKeys } from '../../../../src/app/query-keys';
import type { CapturePage } from '../../../../src/features/captures/capture-api';
import {
  removeCaptureFromLists,
  restoreCapturePositions,
  updateCaptureCaches,
} from '../../../../src/features/captures/capture-cache';
import { useCaptureCountEvents } from '../../../../src/features/captures/capture-count-events';
import { snapshotCapturePositions } from '../../../../src/features/captures/workflow/capture-undo';
import { captureDetailFixture, captureFixture } from './capture-fixture';

it('removes and restores cards at their exact list positions', () => {
  const client = new QueryClient();
  const a = captureFixture({ id: 'a' });
  const b = captureFixture({ id: 'b' });
  const c = captureFixture({ id: 'c' });
  const key = queryKeys.captures.list({ view: 'all' });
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
  const allKey = queryKeys.captures.list({ view: 'all' });
  const pinnedKey = queryKeys.captures.list({ view: 'pinned' });
  const archivedKey = queryKeys.captures.list({ view: 'archived' });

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
  expect(client.getQueryData(queryKeys.captures.detail('cap-1'))).toEqual(archivedDetail);
  expect(client.getQueryState(archivedKey)?.isInvalidated).toBe(true);
});

it('matches tag filters case-insensitively and avoids invalidating random caches on update', () => {
  const client = new QueryClient();
  const card = captureFixture({
    id: 'cap-tag',
    tags: [{ name: 'Design', origin: 'user' }],
    pinned: false,
    archived: false,
  });
  const tagLowerKey = queryKeys.captures.list({ view: 'all', tag: 'design' });
  const pinnedKey = queryKeys.captures.list({ view: 'pinned' });
  const randomKey = queryKeys.captures.list({ view: 'random' });

  client.setQueryData(tagLowerKey, { pages: [{ items: [card], nextCursor: null }], pageParams: [undefined] });
  client.setQueryData(pinnedKey, { pages: [{ items: [], nextCursor: null }], pageParams: [undefined] });
  client.setQueryData(randomKey, { pages: [{ items: [], nextCursor: null }], pageParams: [undefined] });

  updateCaptureCaches(
    client,
    captureDetailFixture({
      id: 'cap-tag',
      pinned: true,
      archived: false,
      revision: 2,
      tags: [{ name: 'Design', origin: 'user' }],
    }),
  );

  expect(client.getQueryData<{ pages: CapturePage[] }>(tagLowerKey)?.pages[0]?.items).toHaveLength(1);
  expect(client.getQueryState(pinnedKey)?.isInvalidated).toBe(true);
  expect(client.getQueryState(randomKey)?.isInvalidated).toBe(false);
});

it('tracks count event subscriptions per (QueryClient, eventName) pair', () => {
  const client = new QueryClient();
  const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  const subscribe = (name: string) => renderHook(() => useCaptureCountEvents(name), { wrapper });
  const first = subscribe('dontskb:event-a');
  const second = subscribe('dontskb:event-b');
  const shared = subscribe('dontskb:event-b');
  const send = (name: string) =>
    act(() => {
      window.dispatchEvent(new Event(name));
    });
  const expectSingleRefresh = () => {
    const calls = invalidateSpy.mock.calls.map(([filters]) => filters);
    expect(calls).toHaveLength(5);
    expect(calls).toEqual(
      expect.arrayContaining([
        { queryKey: queryKeys.captures.stats },
        { queryKey: queryKeys.captures.tags },
        { queryKey: queryKeys.captures.recentRoot },
        { queryKey: queryKeys.workspaceActivity.root },
        { queryKey: queryKeys.captures.listRoot, type: 'inactive', refetchType: 'none' },
      ]),
    );
    invalidateSpy.mockClear();
  };

  send('dontskb:event-b');
  expectSingleRefresh();
  first.unmount();
  second.unmount();
  send('dontskb:event-a');
  expect(invalidateSpy).not.toHaveBeenCalled();
  send('dontskb:event-b');
  expectSingleRefresh();
  shared.unmount();
  send('dontskb:event-b');
  expect(invalidateSpy).not.toHaveBeenCalled();
});

it('handles home-desk recent caches and non-paginated list keys safely without throwing on update or snapshot', () => {
  const client = new QueryClient();
  const card = captureFixture({ id: 'cap-home', title: null, displayTitle: 'github.com' });
  const allKey = queryKeys.captures.list({ view: 'all' });
  const recentKey = queryKeys.captures.recent(3);
  const strayFlatKey = [...queryKeys.captures.list({ view: 'all' }), 'legacy-flat'] as const;

  client.setQueryData(allKey, {
    pages: [{ items: [card], nextCursor: null } satisfies CapturePage],
    pageParams: [undefined],
  });
  client.setQueryData(recentKey, { items: [card], nextCursor: null } satisfies CapturePage);
  client.setQueryData(strayFlatKey, { items: [card], nextCursor: null } satisfies CapturePage);

  const updated = captureDetailFixture({
    id: 'cap-home',
    title: 'Diagram Design SKILL',
    displayTitle: 'Diagram Design SKILL',
    revision: 2,
  });

  expect(() => updateCaptureCaches(client, updated)).not.toThrow();
  expect(client.getQueryData<{ pages: CapturePage[] }>(allKey)?.pages[0]?.items[0]?.title).toBe('Diagram Design SKILL');
  expect(client.getQueryState(recentKey)?.isInvalidated).toBe(true);

  const snapshotted = snapshotCapturePositions(client, 'cap-home');
  expect(snapshotted).toHaveLength(1);
  const removed = removeCaptureFromLists(client, 'cap-home');
  expect(removed).toHaveLength(1);
  expect(client.getQueryData<{ pages: CapturePage[] }>(allKey)?.pages[0]?.items).toEqual([]);
});

it('lets the server re-evaluate full-text membership after a tag is removed or a note starts matching', () => {
  const client = new QueryClient();
  const card = captureFixture({ id: 'cap', tags: [{ name: 'design', origin: 'user' }] });
  const search = queryKeys.captures.list({ q: 'design' });
  const entrySearch = queryKeys.captures.list({ q: 'architecture' });
  const unfiltered = queryKeys.captures.list({});
  for (const key of [search, entrySearch, unfiltered]) {
    client.setQueryData(key, {
      pages: [{ items: key === entrySearch ? [] : [card], nextCursor: null }],
      pageParams: [undefined],
    });
  }
  const detail = captureDetailFixture({
    id: 'cap',
    revision: 2,
    tags: [],
    entries: [
      { id: 'entry-1', body: 'architecture', createdAt: '2026-11-20T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z' },
    ],
  });
  updateCaptureCaches(client, detail);
  expect(client.getQueryState(search)?.isInvalidated).toBe(true);
  expect(client.getQueryState(entrySearch)?.isInvalidated).toBe(true);
  expect(client.getQueryState(unfiltered)?.isInvalidated).toBe(false);
  expect(client.getQueryData<{ pages: CapturePage[] }>(unfiltered)?.pages[0]?.items[0]?.tags).toEqual([]);
});
