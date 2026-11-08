import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { useCaptureInboxCount } from '../../../../src/features/shell/use-capture-inbox-count';
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    client,
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  };
}
it('requests only the pending total and returns undefined while loading or disabled', async () => {
  const { wrapper, client } = setup();
  const list = vi.fn(async () => ({ items: [], nextCursor: null, total: 12 }));
  const { result } = renderHook(() => useCaptureInboxCount({ list }), { wrapper });
  expect(result.current).toBeUndefined();
  await waitFor(() => expect(result.current).toBe(12));
  expect(list).toHaveBeenCalledWith({ unorganized: true, limit: 1 }, expect.any(AbortSignal));
  expect(client.getQueryData(['shell', 'capture-inbox-count'])).toEqual({ items: [], nextCursor: null, total: 12 });
});
it('does not fetch without an API', () => {
  const { wrapper } = setup();
  const { result } = renderHook(() => useCaptureInboxCount(undefined), { wrapper });
  expect(result.current).toBeUndefined();
});
it('returns undefined on error, including a failed refresh of cached data', async () => {
  const { wrapper, client } = setup();
  client.setQueryData(['shell', 'capture-inbox-count'], { total: 12 });
  const list = vi.fn(async () => {
    throw new Error('offline');
  });
  const { result } = renderHook(() => useCaptureInboxCount({ list }), { wrapper });
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['shell', 'capture-inbox-count'] });
  });
  await waitFor(() => expect(result.current).toBeUndefined());
});
it('refreshes a stale count on window focus', async () => {
  const { wrapper, client } = setup();
  client.setQueryData(['shell', 'capture-inbox-count'], { total: 1 }, { updatedAt: Date.now() - 31_000 });
  const list = vi.fn(async () => ({ items: [], nextCursor: null, total: 2 }));
  renderHook(() => useCaptureInboxCount({ list }), { wrapper });
  await waitFor(() => expect(list).toHaveBeenCalledOnce());
  act(() => focusManager.setFocused(false));
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['shell', 'capture-inbox-count'], refetchType: 'none' });
  });
  act(() => focusManager.setFocused(true));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  focusManager.setFocused(undefined);
});
