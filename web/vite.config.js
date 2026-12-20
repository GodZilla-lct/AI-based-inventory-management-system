import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// In development the API runs on :4000; Vite proxies /api so cookies stay same-origin.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // `@/...` points at src/, which is how CodeXr and shadcn components import things.
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173, proxy: { '/api': 'http://localhost:4000' } },
});
