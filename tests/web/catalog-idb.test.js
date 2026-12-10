// @vitest-environment jsdom
import { loadCatalog, refreshCatalog, upsertLocal, findOwnedLocal, initCatalog, useCatalogStore } from '../../web/src/catalog-cache.js';

function memoryStore(initial = null) {
  let saved = initial;
  return { saves: 0, async load() { return saved; }, async save(c) { this.saves += 1; saved = structuredClone(c); }, peek: () => saved };
}

beforeEach(() => localStorage.clear());
afterEach(() => useCatalogStore(null));

test('all\'avvio la copia vecchia in localStorage passa nel nuovo archivio e lo spazio si libera', async () => {
  localStorage.setItem('appLibri.catalog', JSON.stringify({ books: [{ id: '1', title: 'Vecchio' }], genres: ['Romanzo'], dewey: {}, updatedAt: 'x', version: 'v1' }));
  const store = memoryStore();
  useCatalogStore(store);
  await initCatalog();
  expect(loadCatalog().books).toEqual([{ id: '1', title: 'Vecchio' }]);
  expect(store.peek().version).toBe('v1');
  expect(localStorage.getItem('appLibri.catalog')).toBeNull();
});

test('con il nuovo archivio: lettura immediata dalla memoria, salvataggi nell\'archivio, niente localStorage', async () => {
  const store = memoryStore({ books: [{ id: '1', title: 'Il Gattopardo', isbn: '9788807900426' }], genres: [], dewey: {}, updatedAt: null, version: 'v1' });
  useCatalogStore(store);
  await initCatalog();
  expect(findOwnedLocal({ isbn: '9788807900426' })?.id).toBe('1');
  upsertLocal({ id: '2', title: 'Nuovo' });
  expect(loadCatalog().books.map((b) => b.id)).toEqual(['2', '1']);
  await vi.waitFor(() => expect(store.peek().books).toHaveLength(2));
  expect(localStorage.getItem('appLibri.catalog')).toBeNull();
});

test('5.000 libri con trama: entrano senza problemi (localStorage non basterebbe)', async () => {
  const store = memoryStore();
  useCatalogStore(store);
  await initCatalog();
  const many = Array.from({ length: 5000 }, (_, i) => ({ id: String(i), title: `Libro ${i}`, plot: 'x'.repeat(300) }));
  await refreshCatalog(async () => ({ books: many, genres: [], version: 'v9' }));
  await vi.waitFor(() => expect(store.peek()?.books).toHaveLength(5000));
  expect(loadCatalog().books).toHaveLength(5000);
});

test('archivio in errore all\'avvio → si parte vuoti senza bloccare l\'app', async () => {
  useCatalogStore({ async load() { throw new Error('bloccato'); }, async save() { throw new Error('bloccato'); } });
  await expect(initCatalog()).resolves.toBeUndefined();
  expect(loadCatalog().books).toEqual([]);
  upsertLocal({ id: '1' }); // il salvataggio fallito non lancia
  expect(loadCatalog().books).toHaveLength(1);
});
