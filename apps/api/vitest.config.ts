import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  oxc: { tsconfig: fileURLToPath(new URL('./tsconfig.test.json', import.meta.url)) },
  test: {
    include: ['tests/**/*.test.ts'],
    env: { JWT_SECRET: 'dontskb-vitest-only-jwt-secret-at-least-32-bytes', APP_ORIGIN: 'http://localhost:3000' },
  },
});
