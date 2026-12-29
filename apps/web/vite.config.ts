import { resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// .env files are at the root of the repo.
const envDir = resolve(import.meta.dirname, '../..');
const server = `http://localhost:${process.env.PORT ?? 3000}`;

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  envDir,
  // A static host under a sub-path sets VITE_BASE.
  base: loadEnv(mode, envDir).VITE_BASE ?? '/',
  build: { outDir: '../../dist/client', emptyOutDir: true },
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
