import { defineConfig } from 'vite';

export default defineConfig({
  // The build is served from a per-run sub-path, so every emitted URL must be
  // page-relative rather than root-absolute.
  base: './',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
});
