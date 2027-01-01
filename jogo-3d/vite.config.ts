import { defineConfig } from 'vite';

export default defineConfig({
  // Caminhos relativos: o jogo funciona em qualquer pasta do servidor.
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
