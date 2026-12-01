import { findOwned } from '../../shared/dedupe.js';
import { normalizeText, authorKey } from '../../shared/text.js';

const cat = [{ id: '1', isbn: '9788807900426', title: 'Il Gattopardo', author: 'Giuseppe Tomasi di Lampedusa' }];

test('match per ISBN anche se il probe ha trattini', () =>
  expect(findOwned(cat, { isbn: '978-88-07-90042-6' })?.id).toBe('1'));
test('match titolo+autore con forma diversa', () =>
  expect(findOwned(cat, { title: 'il gattopardo.', author: 'Tomasi di Lampedusa, Giuseppe' })?.id).toBe('1'));
test('titolo uguale ma autore diverso → null', () =>
  expect(findOwned(cat, { title: 'Il Gattopardo', author: 'Mario Rossi' })).toBeNull());
test('ISBN diverso e titolo diverso → null', () =>
  expect(findOwned(cat, { isbn: '9788845292613', title: 'Il nome della rosa', author: 'Umberto Eco' })).toBeNull());
test('probe vuoto → null', () => expect(findOwned(cat, {})).toBeNull());
test('ISBN numerico in catalogo', () =>
  expect(findOwned([{ id: '2', isbn: 9788845292613 }], { isbn: '9788845292613' })?.id).toBe('2'));
test('titolo con sottotitolo e titolo senza sottotitolo coincidono', () => {
  const c = [{ id: '3', title: 'Il signore degli anelli: trilogia', author: 'Tolkien, J. R. R.' }];
  expect(findOwned(c, { title: 'Il signore degli anelli', author: 'J. R. R. Tolkien' })?.id).toBe('3');
  expect(findOwned([{ id: '4', title: 'Il signore degli anelli', author: 'Tolkien' }], { title: 'Il signore degli anelli: trilogia', author: 'Tolkien' })?.id).toBe('4');
});
test('titoli diversi con lo stesso inizio non coincidono', () =>
  expect(findOwned([{ id: '5', title: 'Il nome', author: 'Eco' }], { title: 'Il nome della rosa', author: 'Eco' })).toBeNull());
test('accenti ignorati', () => expect(normalizeText('Perché è così?')).toBe('perche e cosi'));
test('authorKey indipendente dall\'ordine', () =>
  expect(authorKey('Eco, Umberto')).toBe(authorKey('Umberto Eco')));
