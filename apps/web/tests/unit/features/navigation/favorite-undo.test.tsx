import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { queryKeys } from '../../../../src/app/query-keys';
import { authSession } from '../../../../src/features/auth/auth-client';
import {
  changeFavorite,
  type FavoriteUndo,
  favoriteUndoQueryKey,
} from '../../../../src/features/navigation/favorite-undo';
import { FavoriteUndoNotice } from '../../../../src/features/navigation/favorite-undo-notice';
import type { NavigationApi } from '../../../../src/features/navigation/use-document-navigation';
import { deferred } from '../../../support/deferred';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = { documentId: 'page', title: '收藏页', updatedAt: '2026-10-06T00:00:00Z' };
  const key = queryKeys.navigation.workspace('workspace');
  client.setQueryData(key, { favorites: [page], recent: [] });
  const api: NavigationApi = { list: vi.fn(), favorite: vi.fn().mockResolvedValue(undefined), visit: vi.fn() };
  const view = () => (
    <QueryClientProvider client={client}>
      <FavoriteUndoNotice />
    </QueryClientProvider>
  );
  return { client, api, key, view };
}
it('publishes only after acknowledged removal and keeps a failed favorite intact', async () => {
  const { client, api, key } = setup();
  const pending = deferred<void>();
  vi.mocked(api.favorite).mockReturnValueOnce(pending.promise);
  const request = changeFavorite(client, api, 'workspace', 'page', false);
  expect(client.getQueryData(favoriteUndoQueryKey)).toBeUndefined();
  expect(client.getQueryData(key)).toMatchObject({ favorites: [{ documentId: 'page' }] });
  pending.reject(new Error('offline'));
  await expect(request).rejects.toThrow('offline');
  expect(client.getQueryData(favoriteUndoQueryKey)).toBeUndefined();
  expect(client.getQueryData(key)).toMatchObject({ favorites: [{ documentId: 'page' }] });
  await changeFavorite(client, api, 'workspace', 'page', false);
  expect(client.getQueryData(key)).toMatchObject({ favorites: [] });
  expect(client.getQueryData(favoriteUndoQueryKey)).toMatchObject({ documentId: 'page', workspaceId: 'workspace' });
});
it('expires untouched undo in seven seconds and survives route remounts without taking focus', async () => {
  const { client, api, view } = setup();
  await changeFavorite(client, api, 'workspace', 'page', false);
  vi.useFakeTimers();
  const first = render(view());
  await act(async () => vi.advanceTimersByTime(4000));
  first.unmount();
  const input = document.createElement('input');
  document.body.append(input);
  input.focus();
  render(view());
  expect(input).toHaveFocus();
  expect(screen.getByRole('button', { name: '撤销' })).toBeVisible();
  await act(async () => vi.advanceTimersByTime(3000));
  expect(client.getQueryData(favoriteUndoQueryKey)).toBeNull();
  input.remove();
});
it('keeps failed undo available after expiry, then retries the exact document', async () => {
  const { client, api, view } = setup();
  await changeFavorite(client, api, 'workspace', 'page', false);
  vi.mocked(api.favorite).mockRejectedValueOnce(new Error('offline'));
  render(view());
  fireEvent.click(screen.getByRole('button', { name: '撤销' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('无法恢复收藏');
  vi.useFakeTimers();
  await act(async () => vi.advanceTimersByTime(9000));
  expect(screen.getByRole('button', { name: '重试撤销' })).toBeVisible();
  vi.useRealTimers();
  fireEvent.click(screen.getByRole('button', { name: '重试撤销' }));
  await waitFor(() => expect(client.getQueryData(favoriteUndoQueryKey)).toBeNull());
  expect(vi.mocked(api.favorite).mock.calls).toEqual([
    ['page', false],
    ['page', true],
    ['page', true],
  ]);
});
it('invalidates obsolete undo after any newer local favorite intent', async () => {
  const { client, api } = setup();
  await changeFavorite(client, api, 'workspace', 'page', false);
  const old = client.getQueryData<FavoriteUndo>(favoriteUndoQueryKey)!;
  await changeFavorite(client, api, 'workspace', 'page', true);
  await old.restore();
  expect(api.favorite).toHaveBeenCalledTimes(2);
  expect(old.isCurrent()).toBe(false);
  expect(client.getQueryData(favoriteUndoQueryKey)).toBeNull();
});
it('serializes a newer cancellation behind already dispatched undo so newer intent wins', async () => {
  const { client, api } = setup();
  await changeFavorite(client, api, 'workspace', 'page', false);
  const old = client.getQueryData<FavoriteUndo>(favoriteUndoQueryKey)!;
  const pending = deferred<void>();
  vi.mocked(api.favorite).mockReturnValueOnce(pending.promise);
  const restore = old.restore();
  await waitFor(() => expect(api.favorite).toHaveBeenCalledTimes(2));
  const newer = changeFavorite(client, api, 'workspace', 'page', false);
  expect(api.favorite).toHaveBeenCalledTimes(2);
  pending.resolve();
  await Promise.all([restore, newer]);
  expect(vi.mocked(api.favorite).mock.calls).toEqual([
    ['page', false],
    ['page', true],
    ['page', false],
  ]);
  expect(client.getQueryData<FavoriteUndo>(favoriteUndoQueryKey)?.token).not.toBe(old.token);
});
it('fences late successful responses after session loss without recreating old caches', async () => {
  const { client, api, key } = setup();
  let active = true;
  vi.spyOn(authSession, 'createSessionGuard').mockReturnValue(() => active);
  const pending = deferred<void>();
  vi.mocked(api.favorite).mockReturnValueOnce(pending.promise);
  const request = changeFavorite(client, api, 'workspace', 'page', false);
  await waitFor(() => expect(api.favorite).toHaveBeenCalledOnce());
  active = false;
  client.clear();
  pending.resolve();
  await request;
  expect(client.getQueryData(key)).toBeUndefined();
  expect(client.getQueryData(favoriteUndoQueryKey)).toBeUndefined();
});
it('also fences a cache replacement within the same auth boundary', async () => {
  const { client, api, key } = setup();
  const pending = deferred<void>();
  vi.mocked(api.favorite).mockReturnValueOnce(pending.promise);
  const request = changeFavorite(client, api, 'workspace', 'page', false);
  await waitFor(() => expect(api.favorite).toHaveBeenCalledOnce());
  client.clear();
  client.setQueryData(key, { favorites: [], recent: [] });
  pending.resolve();
  await request;
  expect(client.getQueryData(favoriteUndoQueryKey)).toBeUndefined();
});

for (const outcome of ['resolve', 'reject'] as const) {
  it(`does not replace another document's new receipt when older restore ${outcome}s`, async () => {
    const { client, api, view } = setup();
    await changeFavorite(client, api, 'workspace', 'page', false);
    const pending = deferred<void>();
    vi.mocked(api.favorite).mockReturnValueOnce(pending.promise);
    render(view());
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    await waitFor(() => expect(api.favorite).toHaveBeenCalledTimes(2));
    await act(async () => changeFavorite(client, api, 'workspace', 'another-page', false));
    const newer = client.getQueryData<FavoriteUndo>(favoriteUndoQueryKey)!;
    expect(newer.documentId).toBe('another-page');
    await act(async () => {
      if (outcome === 'resolve') pending.resolve();
      else pending.reject(new Error('offline'));
    });
    expect(client.getQueryData<FavoriteUndo>(favoriteUndoQueryKey)?.token).toBe(newer.token);
    expect(client.getQueryData<FavoriteUndo>(favoriteUndoQueryKey)?.error).toBeUndefined();
    expect(screen.getByRole('status')).toHaveTextContent('已取消收藏');
  });
}
