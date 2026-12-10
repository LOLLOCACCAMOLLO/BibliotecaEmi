import { createCatalogVersion } from '../../backend/src/version.js';

function props(init = {}) {
  const m = new Map(Object.entries(init));
  return { getProperty: (k) => (m.has(k) ? m.get(k) : null), setProperty: (k, v) => m.set(k, String(v)), m };
}

test('le scritture del servizio cambiano la versione subito', () => {
  let now = 1_000_000;
  const p = props();
  const v = createCatalogVersion(p, () => now - 5000, () => now);
  const a = v.current();
  v.bump();
  expect(v.current()).not.toBe(a);
});

test('la data del file che si sposta per le NOSTRE scritture (poco dopo) non cambia la versione', () => {
  let now = 1_000_000;
  let drive = 900_000;
  const v = createCatalogVersion(props(), () => drive, () => now);
  v.bump(); // scrittura alle 1_000_000
  const a = v.current();
  drive = 1_030_000; // Drive registra la nostra scrittura 30 s dopo
  now = 1_040_000;
  expect(v.current()).toBe(a);
});

test('una correzione a mano nel foglio (molto dopo l\'ultima scrittura del servizio) cambia la versione', () => {
  let now = 1_000_000;
  let drive = 900_000;
  const v = createCatalogVersion(props(), () => drive, () => now);
  v.bump();
  const a = v.current();
  drive = 1_600_000; // 10 minuti dopo: il manutentore ha corretto un titolo
  now = 1_700_000;
  const b = v.current();
  expect(b).not.toBe(a);
  expect(v.current()).toBe(b); // stabile finché non cambia altro
  v.bump();
  now = 1_710_000;
  expect(v.current()).not.toBe(b);
});
