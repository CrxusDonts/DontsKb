// @vitest-environment jsdom
import { createApiClient } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { createDocumentApi } from '../../../../src/features/documents/use-document';
import { useBacklinks } from '../../../../src/features/documents/use-backlinks';

const backlink = {
  sourceDocumentId: '11111111-1111-4111-8111-111111111111',
  sourceTitle: 'Architecture notes',
  sourceBlockId: 'source-block',
  targetBlockId: 'target-block',
} as const;

describe('backlinks query', () => {
  it('uses the generated backlinks endpoint and keeps source block locations', async () => {
    const requestedUrls: string[] = [];
    const fetch: typeof globalThis.fetch = async (input) => {
      requestedUrls.push(input instanceof Request ? input.url : String(input));
      return new Response(JSON.stringify({ items: [backlink] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const api = createDocumentApi(createApiClient('https://api.example.test', fetch));

    await expect(api.listBacklinks('target-document')).resolves.toEqual([backlink]);
    expect(requestedUrls).toEqual([
      'https://api.example.test/api/v1/documents/target-document/backlinks',
    ]);
  });

  it('loads backlinks for the requested document through React Query', async () => {
    const listBacklinks = vi.fn(async () => [backlink]);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => createElement(
      QueryClientProvider,
      { client: queryClient },
      children,
    );

    const { result } = renderHook(
      () => useBacklinks('target-document', { listBacklinks }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.items).toEqual([backlink]));
    expect(listBacklinks).toHaveBeenCalledWith('target-document');
  });

  it('retries the real query after a failure', async () => {
    const listBacklinks = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([backlink]);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => createElement(
      QueryClientProvider,
      { client: queryClient },
      children,
    );
    const { result } = renderHook(
      () => useBacklinks('target-document', { listBacklinks }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.error).toEqual(new Error('offline')));

    act(() => result.current.retry());

    await waitFor(() => expect(result.current.items).toEqual([backlink]));
    expect(listBacklinks).toHaveBeenCalledTimes(2);
  });
});
