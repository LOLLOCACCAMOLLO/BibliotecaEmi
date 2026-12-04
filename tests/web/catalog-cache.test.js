// @vitest-environment jsdom
import { loadCatalog, refreshCatalog, upsertLocal, removeLocal, findOwnedLocal } from '../../web/src/catalog-cache.js';
import { ApiError } from '../../web/src/api.js';

const books = [{ id: '1', title: 'Il Gattopardo', author: 'Giuseppe Tomasi di Lampedusa', isbn: '9788807900426' }];

beforeEach(() => localStorage.clear());

test('catalogo vuoto all\'inizio', () => expect(loadCatalog()).toEqual({ books: [], genres: [], dewey: {}, updatedAt: null }));

test('refreshCatalog salva libri e generi', async () => {
  const call = vi.fn(async () => ({ books, genres: ['Romanzo'] }));
  const c = await refreshCatalog(call);
  expect(call).toHaveBeenCalledWith('catalog', {});
  expect(c.books).toEqual(books);
  expect(loadCatalog().genres).toEqual(['Romanzo']);
  expect(loadCatalog().updatedAt).not.toBeNull();
});

test('refreshCatalog senza rete restituisce la cache precedente', async () => {
  await refreshCatalog(async () => ({ books, genres: [] }));
  const c = await refreshCatalog(async () => { throw new ApiError('NETWORK', 'x'); });
  expect(c.books).toEqual(books);
  expect(loadCatalog().books).toEqual(books);
});

test('upsertLocal sostituisce per id o aggiunge in testa', async () => {
  await refreshCatalog(async () => ({ books, genres: [] }));
  upsertLocal({ id: '2', title: 'Nuovo' });
  expect(loadCatalog().books.map((b) => b.id)).toEqual(['2', '1']);
  upsertLocal({ id: '1', title: 'Il Gattopardo (mod)' });
  expect(loadCatalog().books.find((b) => b.id === '1').title).toBe('Il Gattopardo (mod)');
  expect(loadCatalog().books).toHaveLength(2);
});

test('removeLocal toglie il libro', async () => {
  await refreshCatalog(async () => ({ books, genres: [] }));
  removeLocal('1');
  expect(loadCatalog().books).toHaveLength(0);
});

test('findOwnedLocal funziona offline sulla cache', async () => {
  await refreshCatalog(async () => ({ books, genres: [] }));
  expect(findOwnedLocal({ isbn: '978-88-07-90042-6' })?.id).toBe('1');
  expect(findOwnedLocal({ isbn: '9788845292613' })).toBeNull();
});

test('localStorage corrotto → catalogo vuoto, senza eccezioni', () => {
  localStorage.setItem('appLibri.catalog', '{non json');
  expect(loadCatalog().books).toEqual([]);
});

test('il catalogo conserva il dizionario Dewey; cache vecchia senza dizionario → {}', async () => {
  await refreshCatalog(async () => ({ books: [], genres: [], dewey: { 800: 'Letteratura' } }));
  expect(loadCatalog().dewey).toEqual({ 800: 'Letteratura' });
  localStorage.setItem('appLibri.catalog', JSON.stringify({ books: [], genres: [] }));
  expect(loadCatalog().dewey).toEqual({});
});

test('mergeDeweyLocal aggiunge nomi senza perdere quelli esistenti', async () => {
  const { mergeDeweyLocal } = await import('../../web/src/catalog-cache.js');
  await refreshCatalog(async () => ({ books: [], genres: [], dewey: { 800: 'Letteratura' } }));
  mergeDeweyLocal({ 850: 'Letterature italiane' });
  expect(loadCatalog().dewey).toEqual({ 800: 'Letteratura', 850: 'Letterature italiane' });
});
