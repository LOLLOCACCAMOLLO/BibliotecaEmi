import { mergeSources } from '../../backend/src/merge.js';
import { EDITION_KEYS } from '../../shared/fields.js';

test('priorità: SBN per editore/traduttore, Google per il resto', () => {
  const { book, status } = mergeSources([
    { name: 'google', data: { title: 'Titolo G', publisher: 'Editore G', year: '1980' } },
    { name: 'openlibrary', data: { title: 'Titolo OL', dewey: '853.914' } },
    { name: 'sbn', data: { title: 'Titolo S', publisher: 'Editore S', translator: 'Trad S' } },
  ], { byIsbn: true });
  expect(book.title).toBe('Titolo G');
  expect(book.publisher).toBe('Editore S');
  expect(book.translator).toBe('Trad S');
  expect(book.dewey).toBe('853.914');
  expect(status.title).toBe('archive');
  expect(status.edition).toBe('missing');
});

test('source elenca gli archivi che hanno risposto, in ordine', () => {
  const { book } = mergeSources([
    { name: 'google', data: { title: 'X' } }, { name: 'openlibrary', data: null }, { name: 'sbn', data: { title: 'Y' } },
  ], { byIsbn: true });
  expect(book.source).toBe('ISBN+GoogleBooks+SBN');
});

test('senza ISBN i campi di edizione valorizzati sono "ai" (suggeriti)', () => {
  const { book, status } = mergeSources([
    { name: 'google', data: { title: 'X', publisher: 'P', year: '1958', pages: '300' } },
  ], { byIsbn: false });
  for (const k of ['publisher', 'year', 'pages']) expect(status[k]).toBe('ai');
  expect(status.title).toBe('archive');
  expect(status.translator).toBe('missing');
  expect(book.source).toBe('Copertina+GoogleBooks');
});

test('tutte le parti null → tutti missing, source senza archivi', () => {
  const { book, status } = mergeSources([{ name: 'google', data: null }], { byIsbn: true });
  expect(Object.values(status).every((s) => s === 'missing')).toBe(true);
  expect(book.source).toBe('ISBN');
});

test('lo stato copre solo i campi editabili', () => {
  const { status } = mergeSources([], { byIsbn: true });
  expect(status).not.toHaveProperty('id');
  expect(Object.keys(status)).toEqual(expect.arrayContaining(EDITION_KEYS));
});

test('pagine e Dewey: SBN (scheda completa) ha la precedenza su Google e Open Library', () => {
  const { book } = mergeSources([
    { name: 'google', data: { pages: '300' } },
    { name: 'openlibrary', data: { dewey: '853.914' } },
    { name: 'sbn', data: { pages: '341', dewey: '914.52' } },
  ], { byIsbn: true });
  expect(book.pages).toBe('341');
  expect(book.dewey).toBe('914.52');
});
