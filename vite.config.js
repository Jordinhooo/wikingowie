import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // ścieżki względne, żeby gra działała na GitHub Pages
  server: { port: 5173, strictPort: true },
  build: { chunkSizeWarningLimit: 1000 }, // three.js sam waży ponad domyślne 500 kB
});
