import { deweySortKey, sortBooks, filterBooks } from '../../shared/sort.js';

test('Dewey: 853 prima di 853.914 prima di 860', () =>
  expect(['860', '853.914', '853'].sort((a, b) => deweySortKey(a).localeCompare(deweySortKey(b))))
    .toEqual(['853', '853.914', '860']));
test('Dewey: 853.9 prima di 853.914 prima di 853.92', () =>
  expect(['853.92', '853.914', '853.9'].sort((a, b) => deweySortKey(a).localeCompare(deweySortKey(b))))
    .toEqual(['853.9', '853.914', '853.92']));
test('Dewey vuoto in fondo in asc', () => expect(sortBooks([{ dewey: '' }, { dewey: '100' }], 'dewey', 'asc')[0].dewey).toBe('100'));
test('Dewey vuoto in fondo anche in desc', () =>
  expect(sortBooks([{ dewey: '' }, { dewey: '100' }, { dewey: '200' }], 'dewey', 'desc').map((b) => b.dewey)).toEqual(['200', '100', '']));
test('anno numerico', () =>
  expect(sortBooks([{ year: '1958' }, { year: '1881' }, { year: '' }], 'year', 'asc').map((b) => b.year)).toEqual(['1881', '1958', '']));
test('anno: 999 prima di 1881 (numerico, non testuale)', () =>
  expect(sortBooks([{ year: '1881' }, { year: '999' }], 'year', 'asc').map((b) => b.year)).toEqual(['999', '1881']));
test('autore ignora maiuscole/accenti', () =>
  expect(sortBooks([{ author: 'Èco' }, { author: 'calvino' }], 'author', 'asc')[0].author).toBe('calvino'));
test('autore ordinato per cognome: "Nome Cognome" e "Cognome, Nome"', () =>
  expect(sortBooks([
    { author: 'Umberto Eco' }, { author: 'Calvino, Italo' }, { author: 'Giovanni Verga' }, { author: 'Tolkien, J. R. R.' },
  ], 'author', 'asc').map((b) => b.author)).toEqual(['Calvino, Italo', 'Umberto Eco', 'Tolkien, J. R. R.', 'Giovanni Verga']));
test('con più autori separati da ";" conta il primo', () =>
  expect(sortBooks([{ author: 'Verga, Giovanni; Eco, Umberto' }, { author: 'Calvino, Italo' }], 'author', 'asc')[0].author)
    .toBe('Calvino, Italo'));
test('a parità di chiave ordina per titolo', () =>
  expect(sortBooks([{ genre: 'X', title: 'B' }, { genre: 'X', title: 'A' }], 'genre', 'asc').map((b) => b.title)).toEqual(['A', 'B']));
test('non modifica l\'array originale', () => {
  const arr = [{ title: 'B' }, { title: 'A' }];
  sortBooks(arr, 'title', 'asc');
  expect(arr[0].title).toBe('B');
});
test('ricerca su titolo, autore, ISBN', () => {
  const b = [{ title: 'Il nome della rosa', author: 'Umberto Eco', isbn: '9788845292613' }];
  expect(filterBooks(b, 'rosa')).toHaveLength(1);
  expect(filterBooks(b, 'eco umberto')).toHaveLength(1);
  expect(filterBooks(b, '978-88-452')).toHaveLength(1);
  expect(filterBooks(b, 'calvino')).toHaveLength(0);
  expect(filterBooks(b, '')).toHaveLength(1);
});
