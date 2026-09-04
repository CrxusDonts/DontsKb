import { createMemoryHistory } from '@tanstack/react-router';
import { expect, it } from 'vitest';

import { createAppRouter } from './app';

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
