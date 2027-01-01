import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  base: './',
  build: { outDir: '../../dist/bench-pixi', emptyOutDir: true, target: 'es2022' },
  server: { fs: { allow: ['../..'] } },
});
