// Coda della scansione rapida: i codici si accumulano, le schede si preparano in sottofondo.
// Nulla va nel foglio finché non lo si conferma. La coda resta sul telefono anche chiudendo l'app.
import { normalizeIsbn } from '../../shared/isbn.js';
import { EDITABLE_KEYS } from '../../shared/fields.js';

const KEY = 'appLibri.scanQueue';
const PARALLEL = 2; // ricerche insieme; l'AI invece una alla volta (scrive i nomi Dewey nel foglio)
const MAX_TRIES = 3;
const RETRY_MS = 15_000;

/**
 * @typedef {{id: string, isbn: string, state: 'waiting'|'searching'|'ready'|'missing'|'error',
 *            draft?: {book: object, status: object}, error?: string, owned?: string, tries?: number}} QueueItem
 *   ready: scheda da confermare · missing: nessun archivio conosce il codice · owned: titolo già in biblioteca
 *   id: diventa l'ID del libro, così un salvataggio ripetuto dopo un errore di rete non crea doppioni.
 */

/** Dati per "save" da una scheda non ritoccata: i campi dell'AI restano segnati come suggeriti. */
function savePayload(item) {
  const { book, status } = item.draft;
  return {
    book: { ...book, source: book.source || 'ISBN' },
    suggested: EDITABLE_KEYS.filter((k) => status?.[k] === 'ai' && String(book[k] ?? '').trim()),
    newId: item.id,
  };
}

/**
 * @param {{call: Function, findOwned: Function, genres(): string[], upsertLocal: Function,
 *          mergeDewey?: Function, storage?: Storage, newId?(): string, retryMs?: number}} deps
 */
export function createScanQueue({
  call, findOwned, genres, upsertLocal, mergeDewey = () => {},
  storage = localStorage, newId = () => crypto.randomUUID(), retryMs = RETRY_MS,
}) {
  /** @type {QueueItem[]} */
  let items = read();
  let running = 0;
  let saving = false;
  let retryTimer = null;
  let enriching = Promise.resolve();
  const listeners = new Set();

  function read() {
    try {
      const list = JSON.parse(storage.getItem(KEY) || '[]');
      if (!Array.isArray(list)) return [];
      // Una ricerca interrotta dalla chiusura dell'app riparte.
      return list.filter((i) => i?.id && i?.isbn).map((i) => (i.state === 'searching' ? { ...i, state: 'waiting' } : i));
    } catch {
      return [];
    }
  }

  function changed() {
    try { storage.setItem(KEY, JSON.stringify(items)); } catch { /* piena: la coda vale per questa sessione */ }
    listeners.forEach((fn) => fn());
  }

  const has = (item) => items.includes(item);

  /** L'AI una scheda alla volta, anche se le ricerche sono più d'una. */
  function enrich(draft) {
    const job = enriching.then(() => call('enrich', { draft, genres: genres() }));
    enriching = job.catch(() => {});
    return job;
  }

  function finish(item) {
    const { isbn, title, author } = item.draft.book;
    item.state = String(title ?? '').trim() ? 'ready' : 'missing';
    const owned = item.state === 'ready' ? findOwned({ isbn, title, author }) : null;
    if (owned && owned.id !== item.id) item.owned = owned.title || 'libro già presente';
  }

  async function work(item) {
    item.state = 'searching';
    delete item.error;
    changed();
    try {
      if (!item.draft) {
        const { book, status } = await call('lookupIsbn', { isbn: item.isbn });
        item.draft = { book, status };
        if (!has(item)) return; // tolto nel frattempo: niente AI
      }
      if (String(item.draft.book.title ?? '').trim()) {
        try {
          const res = await enrich(item.draft);
          item.draft = { book: res.book, status: res.status };
          if (res.deweyNames) mergeDewey(res.deweyNames);
        } catch (err) {
          // Senza rete si riprova; ogni altro guasto dell'AI non ferma la scheda.
          if (err?.code === 'NETWORK' && (item.tries ?? 0) + 1 < MAX_TRIES) throw err;
        }
      }
      finish(item);
    } catch (err) {
      if (err?.code === 'NETWORK') {
        // Telefono senza linea: non è colpa del codice, i tentativi non si contano.
        if (globalThis.navigator?.onLine !== false) item.tries = (item.tries ?? 0) + 1;
        if ((item.tries ?? 0) < MAX_TRIES) {
          item.state = 'waiting';
          pauseThenRetry();
          return;
        }
      }
      item.state = 'error';
      item.error = err?.message || 'Ricerca non riuscita';
    } finally {
      if (has(item)) changed();
    }
  }

  function pauseThenRetry() {
    if (retryTimer) return;
    retryTimer = setTimeout(() => { retryTimer = null; pump(); }, retryMs);
  }

  function pump() {
    while (running < PARALLEL && !retryTimer) {
      const next = items.find((i) => i.state === 'waiting');
      if (!next) return;
      running += 1;
      work(next).finally(() => { running -= 1; pump(); });
    }
  }

  return {
    items: () => items,
    counts: () => ({
      total: items.length,
      ready: items.filter((i) => i.state === 'ready').length,
      pending: items.filter((i) => i.state === 'waiting' || i.state === 'searching').length,
    }),
    isSaving: () => saving,

    /** @returns {() => void} per smettere di ascoltare */
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    /** @returns {{result: 'added'|'queued'|'owned'|'invalid', isbn?: string, book?: object}} */
    add(text) {
      const isbn = normalizeIsbn(text);
      if (!isbn) return { result: 'invalid' };
      if (items.some((i) => i.isbn === isbn)) return { result: 'queued', isbn };
      const book = findOwned({ isbn });
      if (book) return { result: 'owned', isbn, book };
      items.push({ id: newId(), isbn, state: 'waiting' });
      changed();
      pump();
      return { result: 'added', isbn };
    },

    remove(id) {
      items = items.filter((i) => i.id !== id);
      changed();
    },

    retry(id) {
      const item = items.find((i) => i.id === id);
      if (!item || item.state !== 'error') return;
      item.state = 'waiting';
      item.tries = 0;
      changed();
      pump();
    },

    /** All'avvio, quando torna la rete o l'app torna in primo piano. */
    wake() {
      clearTimeout(retryTimer);
      retryTimer = null;
      pump();
    },

    /**
     * Salva le schede pronte, una dopo l'altra. Quelle di libri che forse ci sono già restano in coda.
     * @returns {Promise<{saved: number, failed: number, error: string}>}
     */
    async saveReady(onProgress = () => {}) {
      if (saving) return { saved: 0, failed: 0, error: '' };
      saving = true;
      let saved = 0;
      let failed = 0;
      let error = '';
      const codes = new Set();
      const todo = items.filter((i) => i.state === 'ready' && !i.owned);
      changed();
      try {
        for (const item of todo) {
          if (!has(item)) continue;
          const { isbn, title, author } = item.draft.book;
          const owned = findOwned({ isbn, title, author });
          if (owned && owned.id !== item.id) { item.owned = owned.title || 'libro già presente'; changed(); continue; }
          try {
            const res = await call('save', savePayload(item));
            upsertLocal(res.book, res);
            if (res.book?.dewey) codes.add(res.book.dewey);
            items = items.filter((i) => i !== item);
            saved += 1;
            changed();
            onProgress({ saved, total: todo.length });
          } catch (err) {
            failed += 1;
            error = err?.message || 'Errore durante il salvataggio';
            if (err?.code === 'NETWORK') break; // senza rete fallirebbero tutte
          }
        }
      } finally {
        saving = false;
        changed();
      }
      if (codes.size) Promise.resolve().then(() => call('fillDewey', { codes: [...codes] })).catch(() => {});
      return { saved, failed, error };
    },
  };
}
