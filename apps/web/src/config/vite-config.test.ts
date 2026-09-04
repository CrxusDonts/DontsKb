import { expect, it } from 'vitest';

import viteConfig from '../../vite.config';

it('proxies same-origin /api requests to the Nest development server', () => {
  expect(viteConfig.server?.proxy).toMatchObject({
    '/api': {
      target: 'http://localhost:3000',
      changeOrigin: true,
    },
  });
});
