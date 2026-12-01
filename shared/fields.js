// Campi del libro: chiave interna ↔ intestazione della colonna nel Google Sheet.

/** @type {Array<[string, string]>} */
export const FIELDS = [
  ['id', 'ID'],
  ['title', 'Titolo e sottotitolo'],
  ['author', 'Autore'],
  ['isbn', 'ISBN'],
  ['genre', 'Genere'],
  ['cover', 'Copertina'],
  ['plot', 'Trama'],
  ['translator', 'Traduttore'],
  ['publisher', 'Editore'],
  ['series', 'Collana'],
  ['year', 'Anno'],
  ['edition', 'Edizione'],
  ['language', 'Lingua'],
  ['pages', 'Numero pagine'],
  ['dewey', 'Classificazione Dewey'],
  ['source', 'Fonte dei dati'],
  ['addedAt', 'Data di inserimento'],
  ['suggested', 'Campi suggeriti'],
];

export const KEYS = FIELDS.map(([k]) => k);

/** @type {{[key: string]: string}} */
export const HEADER_BY_KEY = Object.fromEntries(FIELDS);

/** @type {{[header: string]: string}} */
export const KEY_BY_HEADER = Object.fromEntries(FIELDS.map(([k, h]) => [h, k]));

const SYSTEM_KEYS = ['id', 'source', 'addedAt', 'suggested'];

/** Campi che il papà vede e conferma nella scheda. */
export const EDITABLE_KEYS = KEYS.filter((k) => !SYSTEM_KEYS.includes(k));

/** Campi legati all'edizione: "suggeriti" quando manca l'ISBN. */
export const EDITION_KEYS = ['publisher', 'year', 'pages', 'translator', 'series', 'edition'];

/** @returns {{[key: string]: string}} */
export function emptyBook() {
  return Object.fromEntries(KEYS.map((k) => [k, '']));
}
