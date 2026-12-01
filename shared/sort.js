// Ordinamenti, chiave Dewey e ricerca testuale.
import { normalizeText } from './text.js';

/** Chiave ordinabile lessicograficamente: 3 cifre intere + decimali. '' se non valido. */
export function deweySortKey(dewey) {
  const m = String(dewey ?? '').trim().replace(',', '.').match(/^(\d{1,3})(?:\.(\d+))?/);
  if (!m) return '';
  return m[1].padStart(3, '0') + (m[2] ? '.' + m[2] : '');
}

/**
 * Chiave cognome del primo autore: "Cognome, Nome" → Cognome; "Nome Cognome" → ultima parola.
 * Più autori sono separati da ";".
 */
export function surnameKey(author) {
  const first = String(author ?? '').split(';')[0].trim();
  if (!first) return '';
  if (first.includes(',')) {
    const [surname, given] = first.split(',');
    return normalizeText(`${surname} ${given ?? ''}`);
  }
  const words = normalizeText(first).split(' ').filter(Boolean);
  if (!words.length) return '';
  return [words[words.length - 1], ...words.slice(0, -1)].join(' ');
}

function keyOf(book, key) {
  if (key === 'author') return surnameKey(book.author) || null;
  const v = book[key];
  if (key === 'year') {
    const n = parseInt(String(v ?? ''), 10);
    return Number.isFinite(n) ? n : null;
  }
  if (key === 'dewey') return deweySortKey(v) || null;
  const t = normalizeText(v);
  return t || null;
}

function cmp(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'it');
}

/**
 * @param {Array<object>} books
 * @param {'author'|'title'|'year'|'genre'|'dewey'} key
 * @param {'asc'|'desc'} dir
 */
export function sortBooks(books, key, dir) {
  const sign = dir === 'desc' ? -1 : 1;
  return [...books].sort((x, y) => {
    const a = keyOf(x, key);
    const b = keyOf(y, key);
    if (a === null && b !== null) return 1; // vuoti sempre in fondo
    if (b === null && a !== null) return -1;
    if (a !== null && b !== null) {
      const c = cmp(a, b);
      if (c !== 0) return sign * c;
    }
    return cmp(normalizeText(x.title), normalizeText(y.title));
  });
}

/** Ogni parola della query deve comparire in titolo+autore+ISBN. */
export function filterBooks(books, query) {
  const words = normalizeText(query).split(' ').filter(Boolean);
  if (!words.length) return books;
  return books.filter((b) => {
    const hay = normalizeText(`${b.title ?? ''} ${b.author ?? ''}`);
    const isbnDigits = String(b.isbn ?? '').replace(/\D/g, '');
    return words.every((w) => hay.includes(w) || (/^\d+$/.test(w) && isbnDigits.includes(w)));
  });
}
