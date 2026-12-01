import { FIELDS, EDITABLE_KEYS, EDITION_KEYS, HEADER_BY_KEY, emptyBook } from '../../shared/fields.js';

test('emptyBook ha tutte le chiavi vuote', () => {
  const b = emptyBook();
  expect(Object.keys(b)).toHaveLength(18);
  expect(Object.values(b).every((v) => v === '')).toBe(true);
});
test('intestazioni esatte della spec', () => {
  expect(FIELDS.map(([, h]) => h)).toEqual([
    'ID', 'Titolo e sottotitolo', 'Autore', 'ISBN', 'Genere', 'Copertina', 'Trama', 'Traduttore',
    'Editore', 'Collana', 'Anno', 'Edizione', 'Lingua', 'Numero pagine', 'Classificazione Dewey',
    'Fonte dei dati', 'Data di inserimento', 'Campi suggeriti',
  ]);
  expect(HEADER_BY_KEY.dewey).toBe('Classificazione Dewey');
});
test('campi editabili escludono quelli di sistema', () => {
  for (const k of ['id', 'source', 'addedAt', 'suggested']) expect(EDITABLE_KEYS).not.toContain(k);
  expect(EDITABLE_KEYS).toContain('title');
});
test('campi di edizione', () =>
  expect(EDITION_KEYS).toEqual(['publisher', 'year', 'pages', 'translator', 'series', 'edition']));
