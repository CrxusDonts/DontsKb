import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { blogProxy } from './blog-proxy';

export default defineConfig({
  build: { target: 'safari17.4', license: { fileName: 'licenses/dependencies.md' } },
  optimizeDeps: {
    exclude: ['@dontskb/ui'],
    include: [
      '@dontskb/ui > cmdk',
      '@dontskb/ui > class-variance-authority',
      '@dontskb/ui > clsx',
      '@dontskb/ui > motion/react',
      '@dontskb/ui > radix-ui',
      '@dontskb/ui > tailwind-merge',
    ],
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'blog-java-proxy',
      configureServer(server) {
        server.middlewares.use(blogProxy(process.env.DONTS_BACKEND_ORIGIN ?? 'http://127.0.0.1:8080'));
      },
    },
  ],
  server: {
    proxy: {
      '/api': {
        target: process.env.DONTS_BACKEND_ORIGIN ?? 'http://127.0.0.1:8080',
        changeOrigin: true,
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
