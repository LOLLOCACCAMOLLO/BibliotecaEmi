// Ricerca "ce l'ho già?" nel catalogo.
import { normalizeIsbn } from './isbn.js';
import { normalizeText, authorKey } from './text.js';

/**
 * @param {Array<{[k: string]: any}>} catalog
 * @param {{isbn?: string, title?: string, author?: string}} probe
 * @returns {object|null}
 */
export function findOwned(catalog, probe) {
  const isbn = normalizeIsbn(probe?.isbn);
  if (isbn) {
    const hit = catalog.find((b) => normalizeIsbn(b.isbn) === isbn);
    if (hit) return hit;
  }
  const t = normalizeText(probe?.title);
  const a = authorKey(probe?.author);
  if (!t || !a) return null;
  const tMain = mainTitle(probe.title);
  return (
    catalog.find((b) => {
      if (authorKey(b.author) !== a) return false;
      const bt = normalizeText(b.title);
      return bt === t || mainTitle(b.title) === tMain; // "Titolo: sottotitolo" = "Titolo"
    }) ?? null
  );
}

/** Titolo senza sottotitolo (la parte prima dei due punti). */
function mainTitle(s) {
  return normalizeText(String(s ?? '').split(':')[0]);
}
