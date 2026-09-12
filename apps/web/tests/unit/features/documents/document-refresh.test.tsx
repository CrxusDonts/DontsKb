import { createEmptyDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useDocument, type DocumentApi, type DocumentSnapshot } from '../../../../src/features/documents/use-document';

afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

it('refreshes visible documents at a bounded interval without overlapping requests or polling hidden tabs', async () => {
  vi.useFakeTimers();
  focusManager.setFocused(true);
  const snapshot: DocumentSnapshot = {
    id: 'doc',
    workspaceId: 'workspace',
    title: 'Title',
    revision: 1,
    contentSchemaVersion: 5,
    content: createEmptyDocument('block'),
    updatedAt: '',
  };
  let release!: (document: DocumentSnapshot) => void;
  const getDocument = vi
    .fn()
    .mockResolvedValueOnce(snapshot)
    .mockImplementation(
      () =>
        new Promise<DocumentSnapshot>(resolve => {
          release = resolve;
        }),
    );
  const api: DocumentApi = {
    getDocument,
    createDocument: vi.fn(),
    updateDocument: vi.fn(),
    listDocumentTree: vi.fn(),
    moveDocument: vi.fn(),
    listBacklinks: vi.fn(),
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  renderHook(() => useDocument('doc', api), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(getDocument).toHaveBeenCalledTimes(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30_000);
  });
  expect(getDocument).toHaveBeenCalledTimes(2);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000);
  });
  expect(getDocument).toHaveBeenCalledTimes(2);
  await act(async () => {
    release(snapshot);
    await vi.advanceTimersByTimeAsync(0);
    focusManager.setFocused(false);
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000);
  });
  expect(getDocument).toHaveBeenCalledTimes(2);
  await act(async () => {
    focusManager.setFocused(true);
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(getDocument).toHaveBeenCalledTimes(3);
  client.clear();
});
