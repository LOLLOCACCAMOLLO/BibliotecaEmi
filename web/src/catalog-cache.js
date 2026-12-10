// Copia locale del catalogo: rende istantaneo (e offline) il controllo "ce l'ho già?".
import { call as defaultCall } from './api.js';
import { findOwned } from '../../shared/dedupe.js';

const KEY = 'appLibri.catalog';
const EMPTY = () => ({ books: [], genres: [], dewey: {}, updatedAt: null, version: null });

function normalize(c) {
  if (!c || !Array.isArray(c.books)) return EMPTY();
  return {
    books: c.books,
    genres: Array.isArray(c.genres) ? c.genres : [],
    dewey: c.dewey && typeof c.dewey === 'object' ? c.dewey : {},
    updatedAt: c.updatedAt ?? null,
    version: c.version ?? null,
  };
}

function readLocalStorage() {
  try {
    return normalize(JSON.parse(localStorage.getItem(KEY) || 'null'));
  } catch {
    return EMPTY();
  }
}

/**
 * Archivio della copia: IndexedDB (centinaia di MB) quando c'è; localStorage (~5 milioni di caratteri,
 * pochi per migliaia di libri con trama) solo come ripiego. Con IndexedDB si legge dalla memoria
 * (istantaneo, sincrono) e si salva in sottofondo.
 * @type {{load(): Promise<object|null>, save(c: object): Promise<void>}|null}
 */
let persist = typeof indexedDB !== 'undefined' ? idbStore() : null;
let memory = null;

/** Solo per i test (o per forzare il ripiego): null = localStorage. */
export function useCatalogStore(adapter) {
  persist = adapter;
  memory = null;
}

/** All'avvio: carica la copia (e sposta quella vecchia da localStorage). @returns {Promise<void>|null} */
export function initCatalog() {
  if (!persist) return null;
  return (async () => {
    let data = null;
    try {
      data = await persist.load();
    } catch {
      // IndexedDB non disponibile (es. navigazione privata): si torna a localStorage.
      persist = null;
      memory = null;
      return;
    }
    if (!data) {
      const legacy = readLocalStorage();
      data = legacy;
      if (legacy.books.length) await persist.save(legacy).catch(() => {});
    }
    try { localStorage.removeItem(KEY); } catch { /* nulla da liberare */ }
    memory = normalize(data);
  })();
}

/** @returns {{books: object[], genres: string[], dewey: object, updatedAt: string|null, version: string|null}} */
export function loadCatalog() {
  if (persist) return memory ?? EMPTY();
  return readLocalStorage();
}

function store(c) {
  memory = c;
  if (persist) {
    persist.save(c).catch(() => { /* resta in memoria per questa sessione */ });
    return;
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* spazio esaurito o archiviazione bloccata: si lavora con la rete */
  }
}

/** Adattatore IndexedDB minimo: un solo oggetto "catalog". */
function idbStore() {
  const open = () => new Promise((resolve, reject) => {
    const req = indexedDB.open('appLibri', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  let dbp = null; // una sola connessione: le scritture restano nell'ordine in cui sono chieste
  const tx = async (mode, fn) => {
    dbp = dbp ?? open();
    const db = await dbp;
    return new Promise((resolve, reject) => {
      const t = db.transaction('kv', mode);
      const req = fn(t.objectStore('kv'));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  };
  return {
    load: () => tx('readonly', (s) => s.get('catalog')).then((v) => v ?? null),
    save: (c) => tx('readwrite', (s) => s.put(c, 'catalog')).then(() => {}),
  };
}

/** Aggiorna dal backend; senza rete restituisce la cache. */
export async function refreshCatalog(call = defaultCall) {
  try {
    const current = loadCatalog();
    // Con migliaia di libri il catalogo pesa MB: se il foglio non è cambiato non si riscarica.
    const since = current.version && current.books.length ? { since: current.version } : {};
    const res = await call('catalog', since);
    if (res?.unchanged) return current; // niente da scaricare né da riscrivere
    const { books, genres, dewey, version } = res;
    const c = { books: books ?? [], genres: genres ?? [], dewey: dewey ?? {}, updatedAt: new Date().toISOString(), version: version ?? null };
    store(c);
    return c;
  } catch {
    return memory ?? loadCatalog();
  }
}

/**
 * Dopo un salvataggio/eliminazione: la copia locale è di nuovo uguale al foglio solo se prima lo era
 * (versione locale = versione "prima" del servizio). Allora si adotta la nuova e non si riscarica nulla.
 */
function adoptVersion(c, v) {
  if (v?.version && v.versionBefore && c.version === v.versionBefore) c.version = v.version;
}

export function upsertLocal(book, versions) {
  const c = loadCatalog();
  adoptVersion(c, versions);
  const i = c.books.findIndex((b) => b.id === book.id);
  if (i >= 0) c.books[i] = book;
  else c.books.unshift(book);
  store(c);
}

export function removeLocal(id, versions) {
  const c = loadCatalog();
  adoptVersion(c, versions);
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
 * Pulsante "Completa nomi Dewey": chiede al servizio i nomi mancanti, un blocco alla volta, finché
 * ne restano e il numero dei mancanti scende (un blocco di soli codici sconosciuti è comunque un progresso).
 * Poi aggiorna il catalogo. @returns {Promise<{added: number, remaining: number}>}
 */
export async function completeDeweyNames(call = defaultCall, onProgress = () => {}) {
  let added = 0;
  let remaining = Infinity;
  for (let i = 0; i < 200; i++) {
    const r = await call('fillDewey', {});
    added += r.added;
    const progressed = r.remaining < remaining || r.added > 0;
    remaining = r.remaining;
    onProgress({ added, remaining });
    if (!remaining || !progressed) break;
  }
  await refreshCatalog(call);
  return { added, remaining: Number.isFinite(remaining) ? remaining : 0 };
}

/**
 * Pulsante "Cerca copertine mancanti": 10 libri alla volta, riprendendo dall'ultimo visto,
 * finché non ne restano. Poi aggiorna il catalogo. @returns {Promise<{updated, checked, skippedNoIsbn}>}
 */
export async function completeCovers(call = defaultCall, onProgress = () => {}) {
  let updated = 0;
  let checked = 0;
  let skippedNoIsbn = 0;
  let after;
  for (let i = 0; i < 500; i++) {
    const r = await call('fillCovers', after ? { after } : {});
    updated += r.updated;
    checked += r.checked;
    skippedNoIsbn = r.skippedNoIsbn;
    onProgress({ updated, checked, remaining: r.remaining });
    if (!r.remaining || !r.checked) break;
    after = r.lastId;
  }
  await refreshCatalog(call);
  return { updated, checked, skippedNoIsbn };
}

const COLORS_KEY = 'appLibri.spineColors';

/** Colori dei dorsi calcolati su questo telefono (id → #rrggbb). */
export function loadSpineColors() {
  try {
    const c = JSON.parse(localStorage.getItem(COLORS_KEY) || '{}');
    return c && typeof c === 'object' ? c : {};
  } catch {
    return {};
  }
}

export function saveSpineColor(id, hex) {
  try {
    localStorage.setItem(COLORS_KEY, JSON.stringify({ ...loadSpineColors(), [id]: hex }));
  } catch { /* archiviazione piena: il colore vale solo per questa sessione */ }
}

/**
 * Pulsante "Completa dati da SBN": 8 libri alla volta finché non ne restano, poi aggiorna il catalogo.
 * Le Dewey stimate dall'AI e diverse da quelle SBN non si toccano: tornano come proposte da confermare.
 * @returns {Promise<{updated: number, checked: number, proposals: object[]}>}
 */
export async function completeFromSbn(call = defaultCall, onProgress = () => {}) {
  let updated = 0;
  let checked = 0;
  let aiFilled = 0;
  const proposals = [];
  let after;
  for (let i = 0; i < 500; i++) {
    const r = await call('fillFromSbn', after ? { after } : {});
    updated += r.updated;
    aiFilled += r.aiFilled ?? 0;
    checked += r.checked;
    proposals.push(...(r.proposals ?? []));
    onProgress({ updated, checked, remaining: r.remaining });
    if (!r.remaining || !r.checked) break;
    after = r.lastId;
  }
  if (updated) {
    try {
      await call('fillDewey', {}); // nomi dei settori dei nuovi codici Dewey
    } catch { /* si possono completare dopo con "Completa nomi Dewey" */ }
  }
  await refreshCatalog(call);
  return { updated, checked, proposals, aiFilled };
}

/** Dewey SBN confermate: sostituite, poi i nomi dei nuovi codici (mai bloccante), poi il catalogo. */
export async function applyDewey(call = defaultCall, changes = []) {
  if (!changes.length) return { updated: 0 };
  const res = await call('setDewey', { changes });
  try {
    await call('fillDewey', { codes: changes.map((c) => c.dewey) });
  } catch { /* i nomi si possono completare dopo con "Completa nomi Dewey" */ }
  await refreshCatalog(call);
  return res;
}
