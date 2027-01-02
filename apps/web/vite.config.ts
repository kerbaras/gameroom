import { resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { gameCatalog } from './game-catalog';
import { outlinedText } from './outlined-text';
import { wordmark } from './wordmark';

// .env files are at the root of the repo.
const envDir = resolve(import.meta.dirname, '../..');
const server = `http://localhost:${process.env.PORT ?? 3000}`;

export default defineConfig(({ mode }) => ({
  plugins: [react(), gameCatalog(), wordmark()],
  envDir,
  css: { postcss: { plugins: [outlinedText()] } },
  // A static host under a sub-path sets VITE_BASE.
  base: loadEnv(mode, envDir).VITE_BASE ?? '/',
  build: {
    outDir: '../../dist/client',
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        // A game's file carries its id, so the network tab and the build report say which game each one is.
        chunkFileNames: ({ facadeModuleId }) =>
          `assets/${/packages\/games\/([^/]+)\/ui\.tsx$/.exec(facadeModuleId ?? '')?.[1] ?? '[name]'}-[hash].js`,
      },
    },
  },
  server: {
    port: 5173,
    fs: { allow: ['../..'] },
    proxy: {
      '/ws': { target: server, ws: true },
      '/sse': server,
      '/in': server,
    },
  },
}));
