// Normalizzazione e validazione ISBN.

function ean13CheckDigit(first12) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10);
}

function isValidIsbn10(s) {
  if (!/^\d{9}[\dX]$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const v = s[i] === 'X' ? 10 : Number(s[i]);
    sum += v * (10 - i);
  }
  return sum % 11 === 0;
}

/** Converte un ISBN-10 (già pulito) nel corrispondente ISBN-13. */
export function isbn10to13(isbn10) {
  const core = '978' + String(isbn10).slice(0, 9);
  return core + ean13CheckDigit(core);
}

/**
 * Restituisce l'ISBN-13 senza trattini, oppure null se il codice non è un ISBN valido.
 * @param {string|number|null|undefined} raw
 * @returns {string|null}
 */
export function normalizeIsbn(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).toUpperCase().replace(/[^0-9X]/g, '');
  if (s.length === 10) return isValidIsbn10(s) ? isbn10to13(s) : null;
  if (s.length === 13 && /^\d{13}$/.test(s)) {
    if (!s.startsWith('978') && !s.startsWith('979')) return null;
    return ean13CheckDigit(s.slice(0, 12)) === s[12] ? s : null;
  }
  return null;
}
