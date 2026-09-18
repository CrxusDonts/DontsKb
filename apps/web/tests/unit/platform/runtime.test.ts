// @vitest-environment jsdom
import { createApiClient } from '@dontskb/api-client';
import { afterEach, expect, it, vi } from 'vitest';
import { refreshStorageKey } from '../../../src/features/auth/auth-storage';
import { configurePlatform, getPlatform } from '../../../src/platform/runtime';

const browser = getPlatform();
afterEach(() => {
  configurePlatform(browser);
  vi.restoreAllMocks();
});

it('keeps browser fetch lazy so late-installed transports are used', async () => {
  const platform = getPlatform();
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('browser transport'));
  expect(await (await platform.fetch('https://example.test')).text()).toBe('browser transport');
  expect(fetch).toHaveBeenCalledOnce();
});

it('uses the configured server and private transport for auth, API and asset requests', async () => {
  const memory = new Map<string, string>();
  const requests: Request[] = [];
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  };
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  const localWrite = vi.spyOn(Storage.prototype, 'setItem');
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('browser transport must not be used'));
  configurePlatform({
    kind: 'desktop',
    apiOrigin: 'https://server.test',
    storage,
    fetch: async (input, init) => {
      const request = new Request(input, init);
      requests.push(request);
      if (request.url.endsWith('/login'))
        return Response.json({
          tokenType: 'Bearer',
          accessToken: 'private-access',
          expiresIn: 900,
          refreshToken: 'private-refresh',
          refreshExpiresAt: '2099-01-01T00:00:00Z',
        });
      if (request.url.endsWith('/access'))
        return Response.json({
          assets: [
            {
              id: '11111111-1111-4111-8111-111111111111',
              url: 'https://storage.test/file',
              expiresAt: '2099-01-01T00:00:00Z',
            },
          ],
        });
      if (request.url === 'https://storage.test/file') return new Response('private file bytes');
      return Response.json([]);
    },
    persistRefresh: async () => {},
  });
  const { authSession, authenticatedFetch } = await import('../../../src/features/auth/auth-client');
  expect(await authSession.signIn('owner@example.test', 'password')).toEqual({ error: null });
  const api = createApiClient(getPlatform().apiOrigin, authenticatedFetch);
  await api.GET('/api/v1/auth/me', {});
  const { assetAccess } = await import('../../../src/features/assets/asset-access');
  expect(
    await (await assetAccess.load('11111111-1111-4111-8111-111111111111', new AbortController().signal)).text(),
  ).toBe('private file bytes');
  expect(requests.map(request => request.url)).toEqual([
    'https://server.test/api/v1/auth/login',
    'https://server.test/api/v1/auth/me',
    'https://server.test/api/v1/assets/access',
    'https://storage.test/file',
  ]);
  expect(requests[1]?.headers.get('Authorization')).toBe('Bearer private-access');
  expect(requests[3]?.headers.has('Authorization')).toBe(false);
  expect(localWrite).not.toHaveBeenCalled();
  expect(storage.getItem(refreshStorageKey)).toContain('private-refresh');
});
