import { precacheList, precachePlugin } from '../../web/precache-plugin.js';

const bundle = {
  'assets/index-abc.js': { type: 'chunk', fileName: 'assets/index-abc.js' },
  'assets/index-def.css': { type: 'asset', fileName: 'assets/index-def.css' },
  'index.html': { type: 'asset', fileName: 'index.html' },
  'assets/index-abc.js.map': { type: 'asset', fileName: 'assets/index-abc.js.map' },
};

test('precacheList: shell + JS/CSS con hash + icone e manifest, senza mappe', () => {
  expect(precacheList(bundle)).toEqual([
    './', './index.html', './manifest.webmanifest', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png',
    './assets/index-abc.js', './assets/index-def.css',
  ]);
});

test('il plugin emette sw.js con una versione che cambia quando cambiano i file', () => {
  const emit = (b) => {
    const out = [];
    precachePlugin().generateBundle.call({ emitFile: (f) => out.push(f) }, {}, b);
    return out.find((f) => f.fileName === 'sw.js').source;
  };
  const a = emit(bundle);
  const b = emit({ ...bundle, 'assets/index-xyz.js': { fileName: 'assets/index-xyz.js' } });
  expect(a).toMatch(/const CACHE = 'app-libri-[0-9a-f]{8}';/);
  expect(a).not.toContain('__VERSION__');
  expect(a).not.toBe(b);
});

test('il plugin emette precache.json con l\'elenco', () => {
  const emitted = [];
  const plugin = precachePlugin();
  plugin.generateBundle.call({ emitFile: (f) => emitted.push(f) }, {}, bundle);
  const pre = emitted.find((f) => f.fileName === 'precache.json');
  expect(JSON.parse(pre.source)).toContain('./assets/index-abc.js');
});
