// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { createElement } from 'react';
import { expect, it, vi } from 'vitest';

import { backlinksQueryKey } from '../../../src/features/documents/references/use-backlinks';
import { documentTreeQueryKey } from '../../../src/features/workspace/tree/use-document-tree';
import { createAppRouter } from '../../../src/app/app';

it('redirects a document route without a session to login and preserves the return path', async () => {
  const history = createMemoryHistory({ initialEntries: ['/documents/private-page'] });
  const router = createAppRouter({
    history,
    sessionAuth: { hasSession: async () => false },
  });

  await router.load();

  expect(router.state.location.pathname).toBe('/login');
  expect(router.state.location.search).toEqual({ redirect: '/documents/private-page' });
});

it('keeps an authenticated document route inside the workspace', async () => {
  const history = createMemoryHistory({ initialEntries: ['/documents/private-page'] });
  const router = createAppRouter({
    history,
    sessionAuth: { hasSession: async () => true },
  });

  await router.load();

  expect(router.state.location.pathname).toBe('/documents/private-page');
});

it('owns optional block and future query positioning in document route search state', async () => {
  const history = createMemoryHistory({
    initialEntries: ['/documents/target-page?block=source-block&q=architecture&ignored=value'],
  });
  const router = createAppRouter({
    history,
    sessionAuth: { hasSession: async () => true },
  });

  await router.load();
  expect(router.state.matches.at(-1)?._strictSearch).toEqual({
    block: 'source-block',
    q: 'architecture',
  });

  await router.navigate({
    to: '/documents/$documentId',
    params: { documentId: 'target-page' },
    search: { block: 'source-block', q: 'architecture' },
  });

  expect(router.state.location.pathname).toBe('/documents/target-page');
  expect(router.state.location.search).toEqual({
    block: 'source-block',
    q: 'architecture',
  });
});

it('owns optional query positioning in the authenticated root route', async () => {
  const history = createMemoryHistory({
    initialEntries: ['/?q=架构&ignored=value'],
  });
  const router = createAppRouter({
    history,
    sessionAuth: { hasSession: async () => true },
  });

  await router.load();

  expect(router.state.location.pathname).toBe('/');
  expect(router.state.matches.at(-1)?._strictSearch).toEqual({ q: '架构' });
});

it('loads a document route and centers its block search target', async () => {
  const scrollIntoView = vi.fn();
  Object.defineProperty(globalThis, 'CSS', {
    configurable: true,
    value: { escape: vi.fn((value: string) => value) },
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: scrollIntoView,
  });
  const snapshot = {
    id: 'target-page',
    workspaceId: 'workspace-1',
    title: 'Target page',
    content: {
      type: 'doc' as const,
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'source-block' },
          content: [{ type: 'text', text: 'Route target' }],
        },
      ],
    },
    revision: 1,
    updatedAt: '2026-09-05T00:00:00.000Z',
  };
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(['document', snapshot.id], snapshot);
  queryClient.setQueryData(documentTreeQueryKey, [
    {
      id: snapshot.id,
      workspaceId: snapshot.workspaceId,
      title: snapshot.title,
      parentId: null,
      sortOrder: 'a',
      revision: snapshot.revision,
    },
  ]);
  queryClient.setQueryData(backlinksQueryKey(snapshot.id), []);
  const history = createMemoryHistory({
    initialEntries: [`/documents/${snapshot.id}?block=source-block`],
  });
  const router = createAppRouter({
    history,
    sessionAuth: { hasSession: async () => true },
  });

  render(createElement(QueryClientProvider, { client: queryClient }, createElement(RouterProvider, { router })));

  expect(await screen.findByText('Route target')).toBeVisible();
  await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' }));
  const target = document.querySelector<HTMLElement>('[data-blockid="source-block"]');
  expect(target).toHaveClass('block-target-flash');
  if (target !== null) {
    fireEvent.animationEnd(target);
  }
  expect(target).not.toHaveClass('block-target-flash');
});
