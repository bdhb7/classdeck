import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    // The browser talks to Vite; API calls are proxied to the Fastify app (Origin header is preserved).
    proxy: { '/api': { target: 'http://127.0.0.1:3000' } },
  },
  build: { outDir: 'dist', sourcemap: true },
});
