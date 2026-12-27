import { defineConfig } from 'vite';
import { productionCspPlugin } from './vite-plugins/csp.ts';

export default defineConfig({
  base: './',
  plugins: [productionCspPlugin()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2022',
    assetsInlineLimit: 0,
  },
  server: {
    port: 5173,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
});
