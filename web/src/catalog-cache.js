// Copia locale del catalogo: rende istantaneo (e offline) il controllo "ce l'ho già?".
import { call as defaultCall } from './api.js';
import { findOwned } from '../../shared/dedupe.js';

const KEY = 'appLibri.catalog';
const EMPTY = () => ({ books: [], genres: [], dewey: {}, updatedAt: null });

/** @returns {{books: object[], genres: string[], updatedAt: string|null}} */
export function loadCatalog() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!c || !Array.isArray(c.books)) return EMPTY();
    return {
      books: c.books,
      genres: Array.isArray(c.genres) ? c.genres : [],
      dewey: c.dewey && typeof c.dewey === 'object' ? c.dewey : {},
      updatedAt: c.updatedAt ?? null,
    };
  } catch {
    return EMPTY();
  }
}

function store(c) {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* spazio esaurito o archiviazione bloccata: si lavora con la rete */
  }
  memory = c;
}

let memory = null;

/** Aggiorna dal backend; senza rete restituisce la cache. */
export async function refreshCatalog(call = defaultCall) {
  try {
    const { books, genres, dewey } = await call('catalog', {});
    const c = { books: books ?? [], genres: genres ?? [], dewey: dewey ?? {}, updatedAt: new Date().toISOString() };
    store(c);
    return c;
  } catch {
    return memory ?? loadCatalog();
  }
}

export function upsertLocal(book) {
  const c = loadCatalog();
  const i = c.books.findIndex((b) => b.id === book.id);
  if (i >= 0) c.books[i] = book;
  else c.books.unshift(book);
  store(c);
}

export function removeLocal(id) {
  const c = loadCatalog();
  c.books = c.books.filter((b) => b.id !== id);
  store(c);
}

export function findOwnedLocal(probe) {
  return findOwned(loadCatalog().books, probe);
}

/** Aggiunge nomi Dewey arrivati con l'arricchimento (senza aspettare il prossimo aggiornamento). */
export function mergeDeweyLocal(names) {
  if (!names || !Object.keys(names).length) return;
  const c = loadCatalog();
  c.dewey = { ...c.dewey, ...names };
  store(c);
}

/**
 * Pulsante "Completa nomi Dewey": chiede al servizio i nomi mancanti, 50 codici alla volta,
 * finché non ne restano (o un giro non ne aggiunge: AI non disponibile). Poi aggiorna il catalogo.
 * @returns {Promise<number>} nomi aggiunti
 */
export async function completeDeweyNames(call = defaultCall, onProgress = () => {}) {
  let total = 0;
  for (let i = 0; i < 100; i++) {
    const { added, remaining } = await call('fillDewey', {});
    total += added;
    onProgress({ added: total, remaining });
    if (!remaining || !added) break;
  }
  await refreshCatalog(call);
  return total;
}
