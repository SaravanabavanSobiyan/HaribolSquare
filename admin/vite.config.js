import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Served by the API under /admin, so assets and the service worker use that base.
export default defineConfig({
  plugins: [react()],
  base: '/admin/',
  server: { port: 5174, proxy: { '/api': 'http://localhost:5000' } },
  build: { outDir: '../server/public/admin', emptyOutDir: true },
});
