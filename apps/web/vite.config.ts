import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const server = `http://localhost:${process.env.PORT ?? 3000}`;

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // A static host under a sub-path (GitHub Pages) sets VITE_BASE; see .env.pages.
  base: loadEnv(mode, process.cwd()).VITE_BASE ?? '/',
  build: { outDir: 'dist/client', emptyOutDir: true },
  server: {
    port: 5173,
    proxy: {
      '/ws': { target: server, ws: true },
      '/sse': server,
      '/in': server,
    },
  },
}));
