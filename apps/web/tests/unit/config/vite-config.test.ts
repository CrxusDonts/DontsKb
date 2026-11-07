import { expect, it } from 'vitest';

import viteConfig from '../../../vite.config';

it('proxies same-origin /api requests to the Java development server', () => {
  const config = viteConfig;
  const apiProxy = config.server?.proxy?.['/api'];
  expect(apiProxy).toMatchObject({
    target: process.env.DONTS_BACKEND_ORIGIN ?? 'http://127.0.0.1:8080',
    changeOrigin: true,
  });
  expect(apiProxy).not.toHaveProperty('rewrite');
  expect(config.build?.target).toBe('safari17.4');
});

it('ships one compatible build for browsers and native WebViews', () => {
  expect(viteConfig.build?.target).toBe('safari17.4');
  expect(viteConfig.define).toBeUndefined();
});
