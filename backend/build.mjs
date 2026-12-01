// Impacchetta il backend in un unico Code.js per Apps Script.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

mkdirSync('backend/dist', { recursive: true });
await build({
  entryPoints: ['backend/src/main.js'],
  bundle: true,
  format: 'iife',
  target: 'es2019',
  outfile: 'backend/dist/Code.js',
});
// Apps Script cerca doPost/doGet come funzioni top-level: le dichiara qui e le delega al bundle.
const code = readFileSync('backend/dist/Code.js', 'utf8');
writeFileSync(
  'backend/dist/Code.js',
  code +
    '\nfunction doPost(e) { return globalThis.__appLibri.doPost(e); }' +
    '\nfunction doGet(e) { return globalThis.__appLibri.doGet(e); }\n',
);
copyFileSync('backend/appsscript.json', 'backend/dist/appsscript.json');
console.log('backend/dist/Code.js pronto');
