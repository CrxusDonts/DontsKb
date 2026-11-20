// @vitest-environment jsdom
import { createBackendClient } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { createElement } from 'react';
import { expect, it, vi } from 'vitest';

import { createAuthSession } from '../../../src/features/auth/auth-session';
import { sessionStorageKey } from '../../../src/features/auth/auth-storage';
import { createAuthenticatedFetch } from '../../../src/features/auth/authenticated-fetch';
import { backlinksQueryKey } from '../../../src/features/documents/references/use-backlinks';
import { createDocumentApi } from '../../../src/features/documents/use-document';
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

function createRootSessionFixture({
  expiresAt,
  fetch: transport,
}: {
  expiresAt?: string;
  fetch?: typeof fetch;
} = {}) {
  const apiOrigin = 'https://kb.test';
  const key = sessionStorageKey(apiOrigin);
  const data = new Map<string, string>();
  const persisted: Array<string | null> = [];
  if (expiresAt !== undefined) {
    data.set(
      key,
      JSON.stringify({
        protocol: 'opaque-bearer-v1',
        origin: apiOrigin,
        token: 'opaque-token',
        expiresAt,
        user: { id: 'alice', username: 'alice' },
        sessionId: 'session-1',
      }),
    );
  }
  const fetchImpl: typeof fetch =
    transport ??
    (async () => Response.json({ code: 'unauthenticated', desc: '未登录', data: null }, { status: 401 }));
  const session = createAuthSession({
    apiOrigin,
    storage: {
      getItem: name => data.get(name) ?? null,
      setItem: (name, value) => {
        data.set(name, value);
      },
      removeItem: name => {
        data.delete(name);
      },
    },
    persistSession: async value => {
      persisted.push(value);
    },
    fetch: fetchImpl,
    now: () => Date.parse('2026-11-20T06:00:00Z'),
    lock: async run => run(),
  });
  const authedFetch = createAuthenticatedFetch({ session, fetch: fetchImpl, apiOrigin });
  const documentApi = createDocumentApi(createBackendClient(apiOrigin, authedFetch));
  return { session, documentApi, data, key, persisted };
}

it('redirects the root route without a session to /login without rendering workspace home or errors', async () => {
  const { session, documentApi } = createRootSessionFixture();
  const listTree = vi.spyOn(documentApi, 'listDocumentTree');
  const history = createMemoryHistory({ initialEntries: ['/'] });
  const router = createAppRouter({ history, sessionAuth: session, documentApi });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(createElement(QueryClientProvider, { client: queryClient }, createElement(RouterProvider, { router })));

  expect(await screen.findByRole('button', { name: '登录' })).toBeVisible();
  expect(router.state.location.pathname).toBe('/login');
  expect(router.state.location.search).toEqual({ redirect: '/' });
  expect(screen.queryByRole('heading', { name: /早上好|下午好|晚上好/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/目录暂时无法更新|工作区页面暂时无法加载/)).not.toBeInTheDocument();
  expect(listTree).not.toHaveBeenCalled();
  router.history.destroy();
});

it('clears a locally expired session on / and redirects to /login', async () => {
  const { session, documentApi, data, key, persisted } = createRootSessionFixture({
    expiresAt: '2026-11-20T05:59:59Z',
  });
  const listTree = vi.spyOn(documentApi, 'listDocumentTree');
  const history = createMemoryHistory({ initialEntries: ['/'] });
  const router = createAppRouter({ history, sessionAuth: session, documentApi });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(createElement(QueryClientProvider, { client: queryClient }, createElement(RouterProvider, { router })));

  expect(await screen.findByRole('button', { name: '登录' })).toBeVisible();
  expect(router.state.location.pathname).toBe('/login');
  expect(router.state.location.search).toEqual({ redirect: '/' });
  expect(data.has(key)).toBe(false);
  expect(persisted).toEqual([null]);
  expect(await session.hasSession()).toBe(false);
  expect(screen.queryByRole('heading', { name: /早上好|下午好|晚上好/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/目录暂时无法更新|工作区页面暂时无法加载/)).not.toBeInTheDocument();
  expect(listTree).not.toHaveBeenCalled();
  router.history.destroy();
});

it('signs out and shows the login page when / has an unexpired local token that the server rejects with 401', async () => {
  const requests: string[] = [];
  const { session, documentApi, data, key, persisted } = createRootSessionFixture({
    expiresAt: '2026-11-20T12:00:00Z',
    fetch: async input => {
      requests.push(input instanceof Request ? input.url : String(input));
      return Response.json({ code: 'unauthenticated', desc: '登录状态已失效', data: null }, { status: 401 });
    },
  });
  const history = createMemoryHistory({ initialEntries: ['/'] });
  const router = createAppRouter({ history, sessionAuth: session, documentApi });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(createElement(QueryClientProvider, { client: queryClient }, createElement(RouterProvider, { router })));

  expect(await screen.findByRole('button', { name: '登录' })).toBeVisible();
  await waitFor(() => {
    expect(data.has(key)).toBe(false);
    expect(persisted).toEqual([null]);
  });
  expect(requests.some(url => url.includes('/api/v1/document-tree'))).toBe(true);
  expect(await session.hasSession()).toBe(false);
  expect(screen.queryByRole('heading', { name: /早上好|下午好|晚上好/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/目录暂时无法更新|工作区页面暂时无法加载/)).not.toBeInTheDocument();
  router.history.destroy();
});
