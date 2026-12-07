import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev: Vite on :5173 with hot reload, proxying the API to the dev server on :4322.
// Production: `npm run build` writes static files to dist/, served by Express.
export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  server: {
    port: 5173,
    host: '127.0.0.1',
    proxy: { '/api': 'http://127.0.0.1:4322', '/images': 'http://127.0.0.1:4322' },
  },
});
