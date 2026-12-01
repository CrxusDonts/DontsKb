// @vitest-environment jsdom
import { createBackendClient } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createDocumentSearchApi,
  type DocumentSearchApi,
  type DocumentSearchFilters,
  type DocumentSearchResult,
  useDocumentSearch,
} from '../../../../src/features/search/use-document-search';
import { deferred } from '../../../support/deferred';

function searchResult(documentId: string, title = documentId): DocumentSearchResult {
  return {
    type: 'document',
    documentId,
    title,
    snippet: `${title} context`,
    sourceBlockId: `${documentId}-block`,
    matchedBy: 'body',
    score: 4,
    updatedAt: '2026-09-05T00:00:00.000Z',
  };
}

function renderSearch(query: string, api: DocumentSearchApi, filters: DocumentSearchFilters = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
  return {
    queryClient,
    ...renderHook(({ value, filters: currentFilters }) => useDocumentSearch(value, api, currentFilters), {
      initialProps: { value: query, filters },
      wrapper,
    }),
  };
}

async function advance(milliseconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('document search API', () => {
  it('uses the generated search endpoint and forwards its AbortSignal', async () => {
    const requests: Request[] = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      requests.push(request);
      return Response.json({
        code: 'success',
        desc: '成功',
        data: { items: [searchResult('document-1')], nextCursor: 'next-page' },
      });
    };
    const api = createDocumentSearchApi(createBackendClient('https://api.example.test', fetch));
    const controller = new AbortController();

    await expect(api.searchDocuments('Architecture', 'cursor-1', controller.signal)).resolves.toEqual({
      items: [searchResult('document-1')],
      nextCursor: 'next-page',
    });

    expect(requests).toHaveLength(1);
    const url = new URL(requests[0]!.url);
    expect(url.pathname).toBe('/api/v1/search');
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'Architecture', cursor: 'cursor-1' });
    expect(requests[0]!.signal.aborted).toBe(false);
    controller.abort();
    expect(requests[0]!.signal.aborted).toBe(true);
  });
});

describe('useDocumentSearch', () => {
  it('does not request blank text and debounces the last trimmed literal query for 200ms', async () => {
    vi.useFakeTimers();
    const searchDocuments = vi.fn(async () => ({ items: [], nextCursor: null }));
    const rendered = renderSearch('\u3000 ', { searchDocuments });

    await advance(1_000);
    expect(searchDocuments).not.toHaveBeenCalled();

    rendered.rerender({ filters: {}, value: '\uff21rch' });
    await advance(150);
    rendered.rerender({ filters: {}, value: '\uff21rchitecture' });
    await advance(199);
    expect(searchDocuments).not.toHaveBeenCalled();

    await advance(1);
    expect(searchDocuments).toHaveBeenCalledTimes(1);
    expect(searchDocuments).toHaveBeenCalledWith('Ａrchitecture', null, expect.any(AbortSignal));
    expect(
      rendered.queryClient.getQueryCache().find({
        queryKey: ['document-search', 'Ａrchitecture', null],
        exact: true,
      }),
    ).toBeDefined();
  });

  it('resets pagination and hides previous results immediately when filters change', async () => {
    vi.useFakeTimers();
    const searchDocuments = vi.fn(
      async (_query: string, cursor: string | null, _signal: AbortSignal, filters?: DocumentSearchFilters) => ({
        items: [searchResult(`${filters?.tag}-${cursor ?? 'first'}`)],
        nextCursor: cursor === null ? 'next' : null,
      }),
    );
    const rendered = renderSearch('notes', { searchDocuments }, { tag: 'a' });
    await advance(200);
    await advance(0);
    act(() => rendered.result.current.loadMore());
    await advance(0);
    expect(rendered.result.current.items).toHaveLength(2);
    rendered.rerender({ value: 'notes', filters: { tag: 'b' } });
    expect(rendered.result.current.items).toEqual([]);
    expect(rendered.result.current.isPending).toBe(true);
    expect(rendered.result.current.isUpdating).toBe(true);
    expect(rendered.result.current.hasMore).toBe(false);
    await advance(200);
    await advance(0);
    expect(searchDocuments).toHaveBeenLastCalledWith('notes', null, expect.any(AbortSignal), { tag: 'b' });
    expect(
      rendered.result.current.items.map(item => (item.type === 'document' ? item.documentId : item.captureId)),
    ).toEqual(['b-first']);
  });

  it('aborts the superseded query and never lets its late response replace newer results', async () => {
    vi.useFakeTimers();
    const first = deferred<{ items: DocumentSearchResult[]; nextCursor: null }>();
    const second = deferred<{ items: DocumentSearchResult[]; nextCursor: null }>();
    const signals = new Map<string, AbortSignal>();
    const api: DocumentSearchApi = {
      searchDocuments: vi.fn((query, _cursor, signal) => {
        signals.set(query, signal);
        return query === 'first' ? first.promise : second.promise;
      }),
    };
    const rendered = renderSearch('first', api);

    await advance(200);
    expect(signals.get('first')?.aborted).toBe(false);

    rendered.rerender({ filters: {}, value: 'second' });
    await advance(200);
    expect(signals.get('first')?.aborted).toBe(true);
    expect(signals.get('second')?.aborted).toBe(false);

    await act(async () => {
      second.resolve({ items: [searchResult('new-result')], nextCursor: null });
      await second.promise;
    });
    await advance(0);
    expect(rendered.result.current.items).toEqual([searchResult('new-result')]);

    await act(async () => {
      first.resolve({ items: [searchResult('stale-result')], nextCursor: null });
      await first.promise;
    });
    await advance(0);
    expect(rendered.result.current.items).toEqual([searchResult('new-result')]);
  });

  it('appends cursor pages in order without duplicate documents', async () => {
    vi.useFakeTimers();
    const searchDocuments = vi.fn(async (_query: string, cursor: string | null) =>
      cursor === null
        ? {
            items: [searchResult('document-a'), searchResult('document-b', 'First B')],
            nextCursor: 'cursor-2',
          }
        : {
            items: [searchResult('document-b', 'Duplicate B'), searchResult('document-c')],
            nextCursor: null,
          },
    );
    const rendered = renderSearch('architecture', { searchDocuments });

    await advance(200);
    await advance(0);
    expect(
      rendered.result.current.items.map(item => (item.type === 'document' ? item.documentId : item.captureId)),
    ).toEqual(['document-a', 'document-b']);
    expect(rendered.result.current.hasMore).toBe(true);

    act(() => rendered.result.current.loadMore());
    await advance(0);
    expect(
      rendered.result.current.items.map(item => (item.type === 'document' ? item.documentId : item.captureId)),
    ).toEqual(['document-a', 'document-b', 'document-c']);
    expect(rendered.result.current.items[1]?.title).toBe('First B');
    expect(searchDocuments).toHaveBeenNthCalledWith(2, 'architecture', 'cursor-2', expect.any(AbortSignal));
    expect(
      rendered.queryClient.getQueryCache().find({
        queryKey: ['document-search', 'architecture', 'cursor-2'],
        exact: true,
      }),
    ).toBeDefined();
    expect(rendered.result.current.hasMore).toBe(false);
  });

  it('restarts at the first page when returning to a previously paginated query', async () => {
    vi.useFakeTimers();
    const requests: Array<[string, string | null]> = [];
    const api: DocumentSearchApi = {
      searchDocuments: vi.fn(async (query, cursor) => {
        requests.push([query, cursor]);
        if (query === 'alpha' && cursor === null) {
          return { items: [searchResult('alpha-first')], nextCursor: 'alpha-next' };
        }
        if (query === 'alpha') {
          return { items: [searchResult('alpha-later')], nextCursor: null };
        }
        return { items: [searchResult('beta-first')], nextCursor: null };
      }),
    };
    const rendered = renderSearch('alpha', api);

    await advance(200);
    await advance(0);
    act(() => rendered.result.current.loadMore());
    await advance(0);
    expect(
      rendered.result.current.items.map(item => (item.type === 'document' ? item.documentId : item.captureId)),
    ).toEqual(['alpha-first', 'alpha-later']);

    rendered.rerender({ filters: {}, value: 'beta' });
    await advance(200);
    await advance(0);
    expect(
      rendered.result.current.items.map(item => (item.type === 'document' ? item.documentId : item.captureId)),
    ).toEqual(['beta-first']);

    rendered.rerender({ filters: {}, value: 'alpha' });
    await advance(200);
    await advance(0);

    expect(requests.at(-1)).toEqual(['alpha', null]);
    expect(rendered.result.current.items[0]).toMatchObject({ type: 'document', documentId: 'alpha-first' });
  });
  it('clears previous results during debounce and while the replacement is in flight', async () => {
    vi.useFakeTimers();
    const next = deferred<{ items: DocumentSearchResult[]; nextCursor: null }>();
    const rendered = renderSearch('alpha', {
      searchDocuments: async query =>
        query === 'alpha' ? { items: [searchResult('alpha')], nextCursor: null } : next.promise,
    });
    await advance(200);
    await advance(0);
    rendered.rerender({ filters: {}, value: 'beta' });
    expect(rendered.result.current.items).toEqual([]);
    expect(rendered.result.current.isUpdating).toBe(true);
    expect(rendered.result.current.isPending).toBe(true);
    await advance(200);
    expect(rendered.result.current.items).toEqual([]);
    await act(async () => {
      next.resolve({ items: [searchResult('beta')], nextCursor: null });
      await next.promise;
    });
    await advance(0);
    expect(rendered.result.current.isUpdating).toBe(false);
    expect(rendered.result.current.items).toEqual([searchResult('beta')]);
    rendered.rerender({ filters: {}, value: '' });
    expect(rendered.result.current.items).toEqual([]);
  });
});

it('keeps same-id document/capture results and restarts pagination when scope changes', async () => {
  vi.useFakeTimers();
  const document = searchResult('same-id');
  const capture = {
    type: 'capture' as const,
    captureId: 'same-id',
    kind: 'note' as const,
    title: 'Card',
    snippet: 'Card',
    sourceUrl: null,
    matchedBy: 'raw' as const,
    score: 200,
    updatedAt: document.updatedAt,
  };
  const searchDocuments = vi
    .fn()
    .mockResolvedValueOnce({ items: [document], nextCursor: 'next' })
    .mockResolvedValueOnce({ items: [capture], nextCursor: null })
    .mockResolvedValueOnce({ items: [capture], nextCursor: null });
  const rendered = renderSearch('query', { searchDocuments }, { scope: 'all' });
  await advance(201);
  await advance(1);
  act(() => rendered.result.current.loadMore());
  await advance(1);
  expect(rendered.result.current.items.map(item => item.type)).toEqual(['document', 'capture']);
  rendered.rerender({ value: 'query', filters: { scope: 'captures' } });
  expect(rendered.result.current.hasMore).toBe(false);
  await advance(201);
  await advance(1);
  expect(searchDocuments).toHaveBeenLastCalledWith('query', null, expect.any(AbortSignal), { scope: 'captures' });
  expect(rendered.result.current.items).toEqual([capture]);
});
