import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  build: {
    outDir: '../../../apps/flutter_client/assets/blog-preview',
    emptyOutDir: false,
    lib: {
      entry: 'src/entries/desktop-preview.ts',
      name: 'DontsKbBlogPreview',
      formats: ['iife'],
      fileName: () => 'preview.js',
      cssFileName: 'preview',
    },
  },
});
