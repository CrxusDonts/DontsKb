import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { notifyCaptureCreated, useCaptureApi } from '../../../../src/features/captures/capture-api';
import { updateCaptureCaches } from '../../../../src/features/captures/capture-cache';
import { useCaptureCounts } from '../../../../src/features/captures/listing/use-capture-counts';
import { captureFixture } from './capture-fixture';

it('loads independent totals and refreshes status and shell counts on creation and edits', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let pending = 12;
  const list = vi.fn(async ({ organizationState }: { organizationState?: string }) => ({
    items: [],
    nextCursor: null,
    total: organizationState === 'pending' ? pending : organizationState === 'organized' ? 48 : 9,
  }));
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  client.setQueryData(['shell', 'capture-inbox-count'], { total: 12 });
  const view = renderHook(() => useCaptureCounts({ list }), { wrapper });
  await waitFor(() => expect(view.result.current).toEqual({ pending: 12, organized: 48, archived: 9 }));
  expect(list).toHaveBeenCalledTimes(3);
  expect(list).toHaveBeenCalledWith(
    { organizationState: 'organized', trashed: false, limit: 1 },
    expect.any(AbortSignal),
  );
  pending = 13;
  act(() => notifyCaptureCreated());
  await waitFor(() => expect(view.result.current.pending).toBe(13));
  expect(client.getQueryState(['shell', 'capture-inbox-count'])?.isInvalidated).toBe(true);
  client.setQueryData(['shell', 'capture-inbox-count'], { total: 13 });
  pending = 11;
  act(() => updateCaptureCaches(client, captureFixture()));
  await waitFor(() => expect(view.result.current.pending).toBe(11));
  expect(client.getQueryState(['shell', 'capture-inbox-count'])?.isInvalidated).toBe(true);
});

it('does not invent zeroes before totals load or when a count fails', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(
    () =>
      useCaptureCounts({
        list: async () => {
          throw new Error('offline');
        },
      }),
    { wrapper },
  );
  expect(view.result.current).toEqual({ pending: undefined, organized: undefined, archived: undefined });
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(view.result.current.pending).toBeUndefined();
});

it('invalidates cached counts on creation even while only the business sidebar is mounted', () => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  renderHook(() => useCaptureApi(), { wrapper });
  client.setQueryData(['shell', 'capture-inbox-count'], { total: 12 });
  client.setQueryData(['captures', 'count', 'pending'], { total: 12 });
  act(() => notifyCaptureCreated());
  expect(client.getQueryState(['shell', 'capture-inbox-count'])?.isInvalidated).toBe(true);
  expect(client.getQueryState(['captures', 'count', 'pending'])?.isInvalidated).toBe(true);
});
