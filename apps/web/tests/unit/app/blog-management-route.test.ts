// @vitest-environment jsdom
import { createMemoryHistory } from '@tanstack/react-router';
import { expect, it } from 'vitest';
import { createAppRouter } from '../../../src/app/app';
import { parseSettingsSearch } from '../../../src/features/settings/settings-search';

it('protects the blog management route and preserves a safe login return', async () => {
  const history = createMemoryHistory({ initialEntries: ['/publishing'] });
  const router = createAppRouter({ history, sessionAuth: { hasSession: async () => false } });
  await router.load();
  expect(router.state.location.pathname).toBe('/login');
  expect(router.state.location.search).toEqual({ redirect: '/publishing' });
});
it('replaces the legacy settings blog location with its management route', async () => {
  const history = createMemoryHistory({ initialEntries: ['/', '/settings?section=blog&tab=posts'], initialIndex: 1 });
  const router = createAppRouter({ history, sessionAuth: { hasSession: async () => true } });
  await router.load();
  expect(router.state.location.pathname).toBe('/publishing');
  expect(router.state.location.search).toEqual({ tab: 'posts' });
  expect(history.location.pathname).toBe('/publishing');
  history.back();
  expect(history.location.pathname).toBe('/');
  history.forward();
  expect(history.location.pathname).toBe('/publishing');
});
it('accepts only the local management destination as a settings return', () => {
  expect(parseSettingsSearch({ returnTo: '/publishing' }).returnTo).toBe('/publishing');
  expect(parseSettingsSearch({ returnTo: '//outside.example/publishing' }).returnTo).toBeUndefined();
});

it('keeps the public reader paths separate from management', async () => {
  const { readFileSync } = await import('node:fs');
  const caddy = readFileSync('Caddyfile', 'utf8');
  expect(caddy).toContain('@reader path /blog /blog/*');
  expect(caddy).not.toContain('@reader path /publishing');
});
