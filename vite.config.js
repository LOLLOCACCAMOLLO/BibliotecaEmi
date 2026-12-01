import { defineConfig } from 'vite';
import { precachePlugin } from './web/precache-plugin.js';

export default defineConfig({
  root: 'web',
  base: './',
  build: { outDir: '../dist', emptyOutDir: true },
  plugins: [precachePlugin()],
  // Versione visibile nel pannello ⓘ della scansione: data e ora della build (UTC).
  define: { __APP_VERSION__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')) },
});
