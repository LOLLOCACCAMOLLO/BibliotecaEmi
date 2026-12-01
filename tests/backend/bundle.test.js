// Verifica il bundle reale in un contesto simile ad Apps Script (servizi finti).
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('il bundle espone doPost top-level che risponde UNAUTHORIZED con secret errato', () => {
  execSync('node backend/build.mjs', { stdio: 'pipe' });
  const code = readFileSync('backend/dist/Code.js', 'utf8');
  let output;
  const ctx = {
    console,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k === 'SECRET' ? 'giusto' : null) }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (t) => { output = t; return { setMimeType: () => t }; },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  vm.runInContext('doPost({ postData: { contents: JSON.stringify({ secret: "sbagliato", action: "catalog" }) } })', ctx);
  expect(JSON.parse(output)).toEqual({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Codice segreto non valido' } });
  vm.runInContext('doPost({ postData: { contents: "non json" } })', ctx);
  expect(JSON.parse(output).error.code).toBe('BAD_REQUEST');
});
