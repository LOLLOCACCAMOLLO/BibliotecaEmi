import { fillSpineColors } from '../../web/src/spine-colors.js';

const red = { width: 2, height: 2, data: new Uint8ClampedArray([200, 0, 0, 255, 200, 0, 0, 255, 200, 0, 0, 255, 200, 0, 0, 255]) };

function setup(books, images) {
  const calls = [];
  const call = vi.fn(async (action, p) => {
    calls.push([action, p]);
    if (action === 'coverImages') return { images: p.ids.map((id) => ({ id, data: images[id] ?? null })) };
    if (action === 'saveSpineColors') return { saved: Object.keys(p.colors).length };
    return {};
  });
  const colors = {};
  return { calls, call, colors, run: (extra = {}) => fillSpineColors({ books, call, decode: async () => red, onColor: (id, c) => { colors[id] = c; }, tried: new Set(), localColors: {}, ...extra }) };
}

test('calcola solo i libri con copertina senza colore, a blocchi di 8, e salva nel foglio', async () => {
  const books = [
    ...Array.from({ length: 10 }, (_, i) => ({ id: `b${i}`, cover: `https://c/${i}` })),
    { id: 'has', cover: 'https://c/x', spineColor: '#123456' },
    { id: 'nocover', cover: '' },
  ];
  const images = Object.fromEntries(books.map((b) => [b.id, 'B64']));
  const { calls, call, colors, run } = setup(books, images);
  const n = await run();
  expect(n).toBe(10);
  expect(calls.filter(([a]) => a === 'coverImages').map(([, p]) => p.ids.length)).toEqual([8, 2]);
  expect(colors.b0).toBe('#c80000');
  expect(calls.filter(([a]) => a === 'saveSpineColors')).toHaveLength(2);
  expect(call.mock.calls.flatMap(([, p]) => p.ids ?? [])).not.toContain('has');
});

test('immagini non disponibili: nessun colore, non ritentate nella stessa sessione', async () => {
  const books = [{ id: 'a', cover: 'https://c/a' }];
  const { calls, run } = setup(books, {});
  const tried = new Set();
  await run({ tried });
  await run({ tried });
  expect(calls.filter(([a]) => a === 'coverImages')).toHaveLength(1);
  expect(calls.filter(([a]) => a === 'saveSpineColors')).toHaveLength(0);
});

test('colore già calcolato sul telefono: non richiesto', async () => {
  const { calls, run } = setup([{ id: 'a', cover: 'https://c/a' }], { a: 'B64' });
  await run({ localColors: { a: '#abcdef' } });
  expect(calls).toHaveLength(0);
});

test('errore di rete: si ferma senza eccezioni', async () => {
  const books = [{ id: 'a', cover: 'https://c/a' }];
  const call = vi.fn(async () => { throw new Error('rete'); });
  await expect(fillSpineColors({ books, call, decode: async () => red, onColor: () => {}, tried: new Set(), localColors: {} })).resolves.toBe(0);
});

test('un solo calcolo alla volta: una seconda chiamata mentre il primo lavora non riscarica nulla', async () => {
  const books = Array.from({ length: 10 }, (_, i) => ({ id: `b${i}`, cover: `https://c/${i}` }));
  let release;
  const call = vi.fn((action, p) => (action === 'coverImages'
    ? new Promise((r) => { release = () => r({ images: p.ids.map((id) => ({ id, data: 'B64' })) }); })
    : Promise.resolve({ saved: 1 })));
  const opts = { books, call, decode: async () => red, onColor: () => {}, tried: new Set(), localColors: {} };
  const first = fillSpineColors(opts);
  const second = await fillSpineColors(opts);
  expect(second).toBe(0);
  expect(call.mock.calls.filter(([a]) => a === 'coverImages')).toHaveLength(1);
  release();
  await new Promise((r) => setTimeout(r, 0));
  release();
  await first;
});

test('copertine senza colore: segnate con onNoColor e saltate alla prossima apertura', async () => {
  const books = [{ id: 'a', cover: 'https://c/a' }];
  const { run, calls } = setup(books, {});
  const none = [];
  await run({ onNoColor: (id) => none.push(id) });
  expect(none).toEqual(['a']);
  const again = setup(books, {});
  await again.run({ localColors: { a: 'none' } });
  expect(again.calls).toHaveLength(0);
  void calls;
});
