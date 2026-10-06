import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => ({
  define: { __DESKTOP__: mode === 'desktop' },
  ...(mode === 'desktop' ? { build: { target: 'safari17.4' } } : {}),
  optimizeDeps: { exclude: ['@dontskb/ui'] },
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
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
}));
