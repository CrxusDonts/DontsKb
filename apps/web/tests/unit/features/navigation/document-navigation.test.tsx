import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  documentNavigationKey,
  type NavigationApi,
  updateNavigationTitle,
  useDocumentNavigation,
} from '../../../../src/features/navigation/use-document-navigation';

const page = { documentId: 'page', title: 'Before', updatedAt: '2026-09-08T00:00:00Z' };
function setup(api: NavigationApi) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, ...renderHook(() => useDocumentNavigation('workspace', true, api), { wrapper }) };
}
describe('document navigation', () => {
  it('refreshes favorites after successful toggles and preserves the list on failure', async () => {
    const api: NavigationApi = {
      list: vi.fn().mockResolvedValue({ favorites: [], recent: [page] }),
      favorite: vi.fn().mockResolvedValue(undefined),
      visit: vi.fn(),
    };
    const { result } = setup(api);
    await waitFor(() => expect(result.current.recent).toEqual([page]));
    vi.mocked(api.list).mockResolvedValue({ favorites: [page], recent: [page] });
    act(() => result.current.favorite({ documentId: page.documentId, favorite: true }));
    await waitFor(() => expect(result.current.favorites).toEqual([page]));
    expect(api.favorite).toHaveBeenCalledWith('page', true);
    vi.mocked(api.favorite).mockRejectedValue(new Error('offline'));
    act(() => result.current.favorite({ documentId: page.documentId, favorite: false }));
    await waitFor(() => expect(result.current.favoriteError).not.toBeNull());
    expect(result.current.favorites).toEqual([page]);
  });
  it('updates renamed pages in favorites and recents without recreating absent caches', () => {
    const client = new QueryClient();
    const key = [...documentNavigationKey, 'workspace'];
    client.setQueryData(key, { favorites: [page], recent: [page] });
    updateNavigationTitle(client, 'page', 'After');
    expect(client.getQueryData(key)).toEqual({
      favorites: [{ ...page, title: 'After' }],
      recent: [{ ...page, title: 'After' }],
    });
    client.clear();
    updateNavigationTitle(client, 'page', 'Missing');
    expect(client.getQueryData(key)).toBeUndefined();
  });
});

it('does not carry a failed favorite retry into a different workspace', async () => {
  const api: NavigationApi = {
    list: vi.fn().mockResolvedValue({ favorites: [page], recent: [] }),
    favorite: vi.fn().mockRejectedValue(new Error('offline')),
    visit: vi.fn(),
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result, rerender } = renderHook(({ workspaceId }) => useDocumentNavigation(workspaceId, true, api), {
    wrapper,
    initialProps: { workspaceId: 'first-workspace' },
  });
  await waitFor(() => expect(result.current.favorites).toEqual([page]));
  act(() => result.current.favorite({ documentId: page.documentId, favorite: false }));
  await waitFor(() => expect(result.current.favoriteError).not.toBeNull());
  rerender({ workspaceId: 'other-workspace' });
  expect(result.current.favoriteError).toBeNull();
  act(() => result.current.retryFavorite());
  expect(api.favorite).toHaveBeenCalledTimes(1);
});
