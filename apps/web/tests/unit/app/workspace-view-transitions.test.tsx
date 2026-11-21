import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, expect, it } from 'vitest';
import { createAppRouter } from '../../../src/app/app';

const routers: ReturnType<typeof createAppRouter>[] = [];

afterEach(() => {
  for (const router of routers.splice(0)) router.history.destroy();
});

it('disables blocking full-screen view transitions and enables intent preloading for instant navigation', () => {
  const router = createAppRouter({
    history: createMemoryHistory(),
    sessionAuth: { hasSession: async () => true },
  });
  routers.push(router);

  expect(router.options.defaultViewTransition).toBeFalsy();
  expect(router.options.defaultPreload).toBe('intent');
});
