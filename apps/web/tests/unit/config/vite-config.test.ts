import { expect, it } from 'vitest';

import viteConfig from '../../../vite.config';

it('proxies same-origin /api requests to the Nest development server', () => {
  const config = viteConfig({ command: 'serve', mode: 'development' });
  const apiProxy = config.server?.proxy?.['/api'];
  expect(apiProxy).toMatchObject({
    target: 'http://localhost:3000',
    changeOrigin: true,
  });
  expect(apiProxy).not.toHaveProperty('rewrite');
  expect(config.define?.__DESKTOP__).toBe(false);
});

it('only enables native bootstrap for explicit desktop builds', () => {
  expect(viteConfig({ command: 'build', mode: 'desktop' }).define?.__DESKTOP__).toBe(true);
  expect(viteConfig({ command: 'build', mode: 'production' }).define?.__DESKTOP__).toBe(false);
});
