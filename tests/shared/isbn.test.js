import { normalizeIsbn, isbn10to13 } from '../../shared/isbn.js';

test('ISBN-13 con trattini e spazi', () => expect(normalizeIsbn(' 978-88-452-9261-3 ')).toBe('9788845292613'));
test('ISBN-10 convertito', () => expect(isbn10to13('8845292614')).toBe('9788845292613'));
test('ISBN-10 con X', () => expect(normalizeIsbn('0-8044-2957-X')).toBe('9780804429573'));
test('ISBN-10 con x minuscola', () => expect(normalizeIsbn('080442957x')).toBe('9780804429573'));
test('ISBN-10 con checksum errato → null', () => expect(normalizeIsbn('8845292615')).toBeNull());
test('checksum errato → null', () => expect(normalizeIsbn('9788845292612')).toBeNull());
test('EAN periodico 977 → null', () => expect(normalizeIsbn('9771120501004')).toBeNull());
test('prefisso 979 valido', () => expect(normalizeIsbn('979-10-90636-07-1')).toBe('9791090636071'));
test('vuoto/garbage → null', () => {
  expect(normalizeIsbn('')).toBeNull();
  expect(normalizeIsbn('abc')).toBeNull();
  expect(normalizeIsbn(null)).toBeNull();
  expect(normalizeIsbn(undefined)).toBeNull();
});
test('numero (cella Sheets) accettato', () => expect(normalizeIsbn(9788845292613)).toBe('9788845292613'));
