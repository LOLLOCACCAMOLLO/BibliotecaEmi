// @vitest-environment jsdom
import { createScanQueue } from '../../web/src/scan-queue.js';
import { ApiError } from '../../web/src/api.js';
import { findOwned } from '../../shared/dedupe.js';

const A = '9788845927614', B = '9788829715862', C = '9788845932496';
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const until = async (fn) => { for (let i = 0; i < 200 && !fn(); i++) await tick(2); expect(fn()).toBeTruthy(); };
const titles = { [A]: 'Racconti', [B]: 'Musica', [C]: 'Animali' };

function setup({ books = [], over = {}, storage } = {}) {
  const mem = new Map();
  const store = storage ?? { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const catalog = [...books];
  const api = {
    lookupIsbn: async ({ isbn }) => ({ book: { title: titles[isbn] ?? '', author: `Autore ${isbn}`, isbn, source: 'ISBN+SBN' }, status: { title: 'archive' } }),
    enrich: async ({ draft }) => ({ book: { ...draft.book, genre: 'Saggio', dewey: '853' }, status: { ...draft.status, genre: 'ai' }, deweyNames: { 800: 'Letteratura' } }),
    save: async (p) => ({ book: { ...p.book, id: p.newId } }),
    fillDewey: async () => ({}),
    ...over,
  };
  const call = vi.fn((action, p) => api[action](p));
  let n = 0;
  const make = () => createScanQueue({
    call, storage: store, genres: () => ['Saggio'], findOwned: (p) => findOwned(catalog, p),
    upsertLocal: vi.fn((b) => catalog.push(b)), mergeDewey: vi.fn(), newId: () => `id${++n}`, retryMs: 10,
  });
  return { q: make(), make, call, catalog, store };
}
const states = (q) => q.items().map((i) => i.state);
const calls = (call, action) => call.mock.calls.filter((c) => c[0] === action);

test('più codici di fila: tutte le schede si preparano, nulla viene salvato', async () => {
  const { q, call } = setup();
  expect([A, B, C].map((i) => q.add(i).result)).toEqual(['added', 'added', 'added']);
  await until(() => q.counts().ready === 3);
  expect(q.items()[0].draft.book).toMatchObject({ title: 'Racconti', genre: 'Saggio' });
  expect(calls(call, 'save')).toHaveLength(0);
});

test('codice già in coda, già in biblioteca o non valido: non si aggiunge', () => {
  const { q } = setup({ books: [{ id: 'x', isbn: B, title: 'Musica', author: 'Z' }] });
  q.add(A);
  expect(q.add(A).result).toBe('queued');
  expect(q.add(B)).toMatchObject({ result: 'owned', book: { id: 'x' } });
  expect(q.add('12345').result).toBe('invalid');
  expect(q.counts().total).toBe(1);
});

test('al massimo 2 ricerche insieme e una sola richiesta AI alla volta', async () => {
  let look = 0, maxLook = 0, ai = 0, maxAi = 0;
  const { q } = setup({ over: {
    lookupIsbn: async ({ isbn }) => { maxLook = Math.max(maxLook, ++look); await tick(4); look--; return { book: { title: isbn, isbn }, status: {} }; },
    enrich: async ({ draft }) => { maxAi = Math.max(maxAi, ++ai); await tick(8); ai--; return draft; },
  } });
  [A, B, C, '9788833937212', '9788849709551'].forEach((i) => q.add(i));
  await until(() => q.counts().ready === 5);
  expect(maxLook).toBe(2);
  expect(maxAi).toBe(1);
});

test('la coda sopravvive alla chiusura dell\'app e una ricerca interrotta riparte', async () => {
  const s = setup({ over: { lookupIsbn: () => new Promise(() => {}) } });
  s.q.add(A);
  expect(states(s.q)).toEqual(['searching']);
  const again = setup({ storage: s.store });
  expect(states(again.q)).toEqual(['waiting']);
  again.q.wake();
  await until(() => again.q.counts().ready === 1);
});

test('nessun archivio conosce il codice: missing, senza spendere AI', async () => {
  const { q, call } = setup();
  q.add('9788802080871');
  await until(() => states(q)[0] === 'missing');
  expect(calls(call, 'enrich')).toHaveLength(0);
});

test('rete assente un momento: riprova da solo', async () => {
  let n = 0;
  const { q } = setup({ over: { lookupIsbn: async ({ isbn }) => {
    if (++n === 1) throw new ApiError('NETWORK', 'Nessuna connessione');
    return { book: { title: 'T', isbn }, status: {} };
  } } });
  q.add(A);
  await until(() => q.counts().ready === 1);
});

test('dopo 3 tentativi: errore, e Riprova riparte', async () => {
  let ok = false;
  const { q } = setup({ over: { lookupIsbn: async ({ isbn }) => {
    if (!ok) throw new ApiError('NETWORK', 'Nessuna connessione');
    return { book: { title: 'T', isbn }, status: {} };
  } } });
  q.add(A);
  await until(() => states(q)[0] === 'error');
  expect(q.items()[0].error).toBe('Nessuna connessione');
  ok = true;
  q.retry(q.items()[0].id);
  await until(() => q.counts().ready === 1);
});

test('AI non disponibile: la scheda è pronta lo stesso', async () => {
  const { q } = setup({ over: { enrich: async () => { throw new ApiError('AI_UNAVAILABLE', 'no'); } } });
  q.add(A);
  await until(() => q.counts().ready === 1);
  expect(q.items()[0].draft.book.title).toBe('Racconti');
});

test('tolto dalla coda mentre cerca: non ricompare', async () => {
  const { q } = setup();
  q.add(A);
  q.remove(q.items()[0].id);
  await tick(20);
  expect(q.items()).toEqual([]);
});

test('saveReady: uno alla volta, campi AI segnati, coda svuotata', async () => {
  let now = 0, max = 0;
  const { q, call, catalog } = setup({ over: { save: async (p) => { max = Math.max(max, ++now); await tick(3); now--; return { book: { ...p.book, id: p.newId } }; } } });
  [A, B, C].forEach((i) => q.add(i));
  await until(() => q.counts().ready === 3);
  expect(await q.saveReady()).toEqual({ saved: 3, failed: 0, error: '' });
  expect(max).toBe(1);
  expect(calls(call, 'save')[0][1]).toMatchObject({ newId: 'id1', suggested: ['genre'], book: { title: 'Racconti' } });
  expect(q.items()).toEqual([]);
  expect(catalog).toHaveLength(3);
});

test('stesso titolo già in biblioteca: segnalato e non salvato in blocco', async () => {
  const { q, call } = setup({ books: [{ id: 'x', isbn: '', title: 'Racconti', author: `Autore ${A}` }] });
  q.add(A);
  await until(() => q.counts().ready === 1);
  expect(q.items()[0].owned).toBe('Racconti');
  await q.saveReady();
  expect(calls(call, 'save')).toHaveLength(0);
  expect(q.counts().total).toBe(1);
});

test('rete caduta durante il salvataggio: le altre restano in coda; al nuovo tentativo nessun doppione', async () => {
  let n = 0;
  const { q, call } = setup({ over: { save: async (p) => {
    if (++n === 2) throw new ApiError('NETWORK', 'Nessuna connessione');
    return { book: { ...p.book, id: p.newId } };
  } } });
  [A, B, C].forEach((i) => q.add(i));
  await until(() => q.counts().ready === 3);
  expect(await q.saveReady()).toEqual({ saved: 1, failed: 1, error: 'Nessuna connessione' });
  expect(q.counts().total).toBe(2);
  await q.saveReady();
  expect(q.items()).toEqual([]);
  const ids = calls(call, 'save').map((c) => c[1].newId);
  expect(ids[1]).toBe(ids[2]);
});
