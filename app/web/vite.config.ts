import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { HOST, API_PORT, DEV_PORT } from '@parallel/shared';

const target = `http://${HOST}:${API_PORT}`;
export default defineConfig({
  plugins: [react()],
  build: { target: 'es2022' },
  server: {
    host: HOST,
    port: DEV_PORT,
    strictPort: true,
    proxy: { '/api': { target, changeOrigin: true }, '/mcp': { target, changeOrigin: true } },
  },
});
