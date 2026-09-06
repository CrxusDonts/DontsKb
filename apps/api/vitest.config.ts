import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  oxc: { tsconfig: fileURLToPath(new URL('./tsconfig.test.json', import.meta.url)) },
  test: { include: ['tests/**/*.test.ts'] },
});
