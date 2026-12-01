import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    {
      name: 'bundle-html-runtime-host',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'html-runtime-host.html',
          source: readFileSync(new URL('../web/public/html-runtime-host.html', import.meta.url), 'utf8'),
        });
      },
    },
  ],
  build: {
    outDir: '../flutter_client/assets/editor',
    emptyOutDir: true,
    lib: {
      entry: 'src/editor.ts',
      name: 'DontsKbEditor',
      formats: ['iife'],
      fileName: () => 'editor.js',
    },
  },
});
