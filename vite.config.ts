import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  base: '/ipad-ide/',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    minify: 'esbuild',
    target: 'es2022',
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        callback: resolve(__dirname, 'callback.html'),
      },
    },
  },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['pyodide'] },
});
