// Unione dei risultati degli archivi in un Draft con lo stato di ogni campo.
import { EDITABLE_KEYS, EDITION_KEYS, emptyBook } from '../../shared/fields.js';

// SBN (con la scheda completa) è più preciso sui dati dell'edizione e ha la Dewey dei bibliotecari.
const SBN_FIRST = ['publisher', 'series', 'translator', 'edition', 'pages', 'dewey'];
const ORDER_DEFAULT = ['google', 'openlibrary', 'sbn'];
const ORDER_SBN_FIRST = ['sbn', 'google', 'openlibrary'];
const LABEL = { google: 'GoogleBooks', openlibrary: 'OpenLibrary', sbn: 'SBN' };

/**
 * @param {Array<{name: string, data: object|null}>} parts
 * @param {{byIsbn: boolean}} opts
 * @returns {{book: object, status: object}}
 */
export function mergeSources(parts, opts) {
  const byName = Object.fromEntries(parts.map((p) => [p.name, p.data]));
  const book = emptyBook();
  const status = {};
  for (const k of EDITABLE_KEYS) {
    const order = SBN_FIRST.includes(k) ? ORDER_SBN_FIRST : ORDER_DEFAULT;
    const value = order.map((n) => byName[n]?.[k]).find((v) => v !== undefined && String(v).trim() !== '');
    if (value === undefined) {
      status[k] = 'missing';
      continue;
    }
    book[k] = String(value);
    const editionSpecific = EDITION_KEYS.includes(k) || k === 'isbn';
    status[k] = !opts.byIsbn && editionSpecific ? 'ai' : 'archive';
  }
  const answered = ORDER_DEFAULT.filter((n) => byName[n]).map((n) => LABEL[n]);
  book.source = [opts.byIsbn ? 'ISBN' : 'Copertina', ...answered].join('+');
  return { book, status };
}
