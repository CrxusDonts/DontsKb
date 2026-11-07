import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: { target: 'safari17.4' },
  optimizeDeps: { exclude: ['@dontskb/ui'] },
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': {
        target: process.env.DONTS_BACKEND_ORIGIN ?? 'http://127.0.0.1:8080',
        changeOrigin: true,
      },
      '/blog-preview': {
        target: process.env.DONTS_BLOG_ORIGIN ?? 'http://127.0.0.1:4321',
        changeOrigin: true,
      },
      '/blog': {
        target: process.env.DONTS_BLOG_ORIGIN ?? 'http://127.0.0.1:4321',
        changeOrigin: true,
      },
      '/_astro': {
        target: process.env.DONTS_BLOG_ORIGIN ?? 'http://127.0.0.1:4321',
        changeOrigin: true,
        configure(proxy) {
          // 公开构建资源供opaque-origin预览iframe加载；此处不传递应用凭据。
          proxy.on('proxyReq', (request) => {
            request.removeHeader('authorization');
            request.removeHeader('cookie');
          });
          proxy.on('proxyRes', (response) => {
            response.headers['access-control-allow-origin'] = '*';
          });
        },
      },
    },
  },
  test: {
    globals: true,
    maxWorkers: 2,
    projects: [
      {
        extends: true,
        test: {
          name: 'logic',
          environment: 'node',
          include: ['tests/unit/**/*.test.ts'],
          setupFiles: './tests/support/setup-logic.ts',
        },
      },
      {
        extends: true,
        test: {
          name: 'components',
          environment: 'jsdom',
          include: ['tests/unit/**/*.test.tsx'],
          // Router/editor flows include real debounce timers and repeated DOM mounts.
          // Shared CI runners need a larger budget than pure logic tests.
          testTimeout: 15_000,
          setupFiles: './tests/support/setup.ts',
        },
      },
    ],
  },
});
