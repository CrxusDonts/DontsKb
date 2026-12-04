import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const richBlocksImport = '@import "@dontskb/editor/browser/rich-blocks.css";';
let resolvedRoot = process.cwd();
let resolvedOutDir = '../flutter_client/assets/editor';

export default defineConfig({
  plugins: [
    {
      name: 'bundle-html-runtime-host',
      configResolved(config) {
        resolvedRoot = config.root;
        resolvedOutDir = config.build.outDir;
      },
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'html-runtime-host.html',
          source: readFileSync(new URL('../web/public/html-runtime-host.html', import.meta.url), 'utf8'),
        });
      },
      closeBundle() {
        const target = resolve(resolvedRoot, resolvedOutDir, 'code-block.css');
        const source = readFileSync(target, 'utf8');
        if (source.includes(richBlocksImport)) {
          const shared = readFileSync(
            new URL('../../packages/editor/src/browser/rich-blocks.css', import.meta.url),
            'utf8',
          );
          writeFileSync(target, source.replace(richBlocksImport, shared));
        }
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
