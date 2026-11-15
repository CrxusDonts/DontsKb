import { defineConfig } from 'vite';

export default defineConfig({
  base: '/blog-assets/',
  build: {
    manifest: true,
    outDir: process.env.BLOG_BUILD_OUTPUT || 'dist-assets',
    emptyOutDir: false,
    rollupOptions: {
      input: {
        blog: 'src/entries/blog.ts',
        preview: 'src/entries/preview.ts',
      },
    },
  },
});
