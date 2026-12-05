import { defineConfig } from 'vite';

const feature = process.env.DONTSKB_EDITOR_FEATURE;
if (
  feature !== 'syntax' &&
  feature !== 'mermaid' &&
  feature !== 'mindmap' &&
  feature !== 'drawio' &&
  feature !== 'html-preview'
)
  throw new Error('Invalid optional editor feature');
const libraries = {
  syntax: 'DontsKbSyntax',
  mermaid: 'DontsKbMermaid',
  mindmap: 'DontsKbMindMap',
  drawio: 'DontsKbDrawio',
  'html-preview': 'DontsKbHtmlPreview',
};
export default defineConfig({
  publicDir: false,
  build: {
    outDir: '../flutter_client/assets/editor',
    emptyOutDir: false,
    lib: {
      entry: `src/${feature}-entry.ts`,
      name: libraries[feature],
      formats: ['iife'],
      fileName: () => `${feature}.js`,
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
