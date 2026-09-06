import { expect, it } from 'vitest';

import viteConfig from '../../../vite.config';

it('proxies same-origin /api requests to the Nest development server', () => {
  const apiProxy = viteConfig.server?.proxy?.['/api'];
  expect(apiProxy).toMatchObject({
    target: 'http://localhost:3000',
    changeOrigin: true,
  });
  expect(apiProxy).not.toHaveProperty('rewrite');
});
