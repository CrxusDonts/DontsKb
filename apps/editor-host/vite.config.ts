import { defineConfig } from 'vite';

export default defineConfig({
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
