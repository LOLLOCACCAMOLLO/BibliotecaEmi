// @vitest-environment jsdom
import { loadCatalog, refreshCatalog, upsertLocal, removeLocal, findOwnedLocal } from '../../web/src/catalog-cache.js';
import { ApiError } from '../../web/src/api.js';

const books = [{ id: '1', title: 'Il Gattopardo', author: 'Giuseppe Tomasi di Lampedusa', isbn: '9788807900426' }];

beforeEach(() => localStorage.clear());

test('catalogo vuoto all\'inizio', () => expect(loadCatalog()).toEqual({ books: [], genres: [], dewey: {}, updatedAt: null, version: null }));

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

test('completeDeweyNames richiama fillDewey finché restano codici, poi aggiorna il catalogo', async () => {
  const { completeDeweyNames } = await import('../../web/src/catalog-cache.js');
  const answers = [{ added: 50, remaining: 70 }, { added: 50, remaining: 20 }, { added: 20, remaining: 0 }];
  const call = vi.fn(async (action) => (action === 'fillDewey' ? answers.shift() : { books: [], genres: [], dewey: { 800: 'L' } }));
  const progress = [];
  const res = await completeDeweyNames(call, (p) => progress.push(p));
  expect(res).toEqual({ added: 120, remaining: 0 });
  expect(call.mock.calls.filter(([a]) => a === 'fillDewey')).toHaveLength(3);
  expect(progress).toEqual([{ added: 50, remaining: 70 }, { added: 100, remaining: 20 }, { added: 120, remaining: 0 }]);
  expect(loadCatalog().dewey).toEqual({ 800: 'L' });
});

test("completeDeweyNames prosegue se un blocco ha solo codici sconosciuti, si ferma se non c'è progresso", async () => {
  const { completeDeweyNames } = await import('../../web/src/catalog-cache.js');
  const answers = [{ added: 0, remaining: 30 }, { added: 5, remaining: 10 }, { added: 0, remaining: 10 }];
  const call = vi.fn(async (action) => (action === 'fillDewey' ? answers.shift() : { books: [], genres: [] }));
  const res = await completeDeweyNames(call, () => {});
  expect(call.mock.calls.filter(([a]) => a === 'fillDewey')).toHaveLength(3);
  expect(res).toEqual({ added: 5, remaining: 10 });
});

test('completeCovers prosegue con after finché remaining è 0, poi aggiorna il catalogo', async () => {
  const { completeCovers } = await import('../../web/src/catalog-cache.js');
  const answers = [{ updated: 4, checked: 10, lastId: 'b09', remaining: 3, skippedNoIsbn: 2 }, { updated: 1, checked: 3, lastId: 'b12', remaining: 0, skippedNoIsbn: 2 }];
  const call = vi.fn(async (action) => (action === 'fillCovers' ? answers.shift() : { books: [], genres: [] }));
  const progress = [];
  const res = await completeCovers(call, (p) => progress.push(p));
  expect(call.mock.calls.filter(([a]) => a === 'fillCovers').map(([, p]) => p)).toEqual([{}, { after: 'b09' }]);
  expect(res).toEqual({ updated: 5, checked: 13, skippedNoIsbn: 2 });
  expect(progress.at(-1)).toEqual({ updated: 5, checked: 13, remaining: 0 });
});

test('colori dei dorsi sul telefono: si salvano e si rileggono, separati dal catalogo', async () => {
  const { loadSpineColors, saveSpineColor } = await import('../../web/src/catalog-cache.js');
  expect(loadSpineColors()).toEqual({});
  saveSpineColor('a', '#112233');
  saveSpineColor('b', '#445566');
  expect(loadSpineColors()).toEqual({ a: '#112233', b: '#445566' });
  await refreshCatalog(async () => ({ books: [], genres: [] }));
  expect(loadSpineColors()).toEqual({ a: '#112233', b: '#445566' });
});

test('completeFromSbn prosegue con after, raccoglie le proposte, poi aggiorna il catalogo', async () => {
  const { completeFromSbn } = await import('../../web/src/catalog-cache.js');
  const p1 = { id: 'a', title: 'A', current: '204.2', sbn: '158.12' };
  const answers = [
    { updated: 3, checked: 8, lastId: 'b7', remaining: 2, proposals: [p1], aiFilled: 1 },
    { updated: 1, checked: 2, lastId: 'b9', remaining: 0, proposals: [], aiFilled: 1 },
  ];
  const call = vi.fn(async (action) => (action === 'fillFromSbn' ? answers.shift() : { books: [], genres: [] }));
  const progress = [];
  const res = await completeFromSbn(call, (p) => progress.push(p));
  expect(call.mock.calls.filter(([a]) => a === 'fillFromSbn').map(([, p]) => p)).toEqual([{}, { after: 'b7' }]);
  expect(res).toEqual({ updated: 4, checked: 10, proposals: [p1], aiFilled: 2 });
  expect(call.mock.calls.some(([a, p]) => a === 'fillDewey' && JSON.stringify(p) === '{}')).toBe(true);
  expect(progress.at(-1)).toEqual({ updated: 4, checked: 10, remaining: 0 });
  expect(call.mock.calls.at(-1)[0]).toBe('catalog');
});

test('applyDewey: sostituisce, chiede i nomi dei nuovi codici, aggiorna il catalogo; i nomi non bloccano', async () => {
  const { applyDewey } = await import('../../web/src/catalog-cache.js');
  const call = vi.fn(async (action) => {
    if (action === 'setDewey') return { updated: 1 };
    if (action === 'fillDewey') throw new Error('AI giù');
    return { books: [], genres: [] };
  });
  const res = await applyDewey(call, [{ id: 'a', dewey: '158.12' }]);
  expect(res).toEqual({ updated: 1 });
  expect(call.mock.calls.map(([a, p]) => [a, p])).toEqual([
    ['setDewey', { changes: [{ id: 'a', dewey: '158.12' }] }],
    ['fillDewey', { codes: ['158.12'] }],
    ['catalog', {}],
  ]);
});

describe('catalogo scaricato solo se il foglio è cambiato', () => {
  test('la seconda volta manda la versione; "invariato" → tiene la copia locale senza riscaricare', async () => {
    await refreshCatalog(async () => ({ books, genres: ['Romanzo'], dewey: {}, version: 'v1' }));
    const call = vi.fn(async () => ({ unchanged: true, version: 'v1' }));
    const c = await refreshCatalog(call);
    expect(call).toHaveBeenCalledWith('catalog', { since: 'v1' });
    expect(c.books).toEqual(books);
    expect(loadCatalog().genres).toEqual(['Romanzo']);
  });

  test('versione diversa → catalogo nuovo e nuova versione', async () => {
    await refreshCatalog(async () => ({ books, genres: [], version: 'v1' }));
    await refreshCatalog(async () => ({ books: [], genres: [], version: 'v2' }));
    expect(loadCatalog()).toMatchObject({ books: [], version: 'v2' });
  });

  test('copia locale vuota → non manda la versione (scarica tutto)', async () => {
    await refreshCatalog(async () => ({ books: [], genres: [], version: 'v1' }));
    const call = vi.fn(async () => ({ books, genres: [], version: 'v1' }));
    await refreshCatalog(call);
    expect(call).toHaveBeenCalledWith('catalog', {});
  });
});

describe('versione dopo salvataggio ed eliminazione', () => {
  test('copia aggiornata (versione = "prima") → adotta la nuova versione: niente download completo', async () => {
    await refreshCatalog(async () => ({ books, genres: [], version: 'v1' }));
    upsertLocal({ id: '2', title: 'Nuovo' }, { versionBefore: 'v1', version: 'v2' });
    expect(loadCatalog().version).toBe('v2');
    removeLocal('2', { versionBefore: 'v2', version: 'v3' });
    expect(loadCatalog().version).toBe('v3');
  });

  test('nel frattempo qualcun altro ha cambiato il foglio → la versione resta vecchia (si riscaricherà tutto)', async () => {
    await refreshCatalog(async () => ({ books, genres: [], version: 'v1' }));
    upsertLocal({ id: '2', title: 'Nuovo' }, { versionBefore: 'v5', version: 'v6' });
    expect(loadCatalog().version).toBe('v1');
  });
});
