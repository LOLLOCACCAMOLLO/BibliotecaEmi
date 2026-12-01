import { defineConfig } from 'vite';
import { precachePlugin } from './web/precache-plugin.js';

export default defineConfig({
  root: 'web',
  base: './',
  build: { outDir: '../dist', emptyOutDir: true },
  plugins: [precachePlugin()],
});
