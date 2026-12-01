// Plugin Vite: scrive dist/precache.json con tutti i file dell'app e dist/sw.js con una versione
// legata a quei file. Il service worker li mette in cache all'installazione, così l'app si apre
// anche offline, anche subito dopo un aggiornamento.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const STATIC = ['./', './index.html', './manifest.webmanifest', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png'];
const TEMPLATE = new URL('./sw-template.js', import.meta.url);

/** @param {Record<string, {fileName: string}>} bundle */
export function precacheList(bundle) {
  const built = Object.values(bundle)
    .map((f) => f.fileName)
    .filter((n) => n !== 'index.html' && n !== 'sw.js' && n !== 'precache.json' && !n.endsWith('.map'))
    .map((n) => `./${n}`)
    .sort();
  return [...STATIC, ...built];
}

export function precachePlugin() {
  return {
    name: 'app-libri-precache',
    apply: 'build',
    generateBundle(_options, bundle) {
      const list = precacheList(bundle);
      const json = JSON.stringify(list);
      const version = createHash('sha256').update(json).digest('hex').slice(0, 8);
      this.emitFile({ type: 'asset', fileName: 'precache.json', source: json });
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: readFileSync(TEMPLATE, 'utf8').replace("'app-libri-__VERSION__'", `'app-libri-${version}'`) });
    },
  };
}
