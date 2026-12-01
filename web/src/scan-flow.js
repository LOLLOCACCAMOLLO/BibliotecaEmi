// Logica del flusso di scansione (senza DOM): codice a barre o copertina → scheda.
import { normalizeIsbn } from '../../shared/isbn.js';
import { EDITABLE_KEYS, emptyBook } from '../../shared/fields.js';

const MAX_COVER_FAILURES = 3;
const COVER_GIVE_UP = 'Copertina non riconosciuta: usa il codice o tocca "Inserisci a mano"';

/**
 * @param {{call: Function, findOwnedLocal: Function, loadCatalog: Function, ui: {
 *   showOwned(book: object, o: {onAddAnyway(): Promise<void>}): void,
 *   showForm(draft: object, o: {coverImageBase64?: string, allowDuplicate?: boolean}): {applyEnrichment(d: object): void},
 *   showError(message: string): void, showBusy(message: string): void, resumeScanning(): void }}} deps
 */
export function createScanFlow({ call, findOwnedLocal, loadCatalog, ui }) {
  let busy = false;
  let coverFailures = 0;

  /** Esegue un passo alla volta: gli eventi del lettore durante il lavoro sono ignorati. */
  const exclusive = (fn) => async (...args) => {
    if (busy) return;
    busy = true;
    try {
      await fn(...args);
    } finally {
      busy = false;
    }
  };

  const fail = (err) => {
    ui.showError(err?.message || 'Qualcosa è andato storto: riprova');
    ui.resumeScanning();
  };

  async function enrich(draft, form) {
    try {
      const enriched = await call('enrich', { draft, genres: loadCatalog().genres ?? [] });
      form.applyEnrichment(enriched);
    } catch {
      /* l'AI è un aiuto: la scheda resta valida così com'è */
    }
  }

  async function openForm(draft, opts) {
    const form = ui.showForm(draft, opts);
    await enrich(draft, form);
  }

  async function lookupIsbn(isbn, extra = {}) {
    ui.showBusy('Cerco il libro…');
    let draft;
    try {
      draft = await call('lookupIsbn', { isbn });
    } catch (err) {
      fail(err);
      return;
    }
    await openForm(draft, { ...extra });
  }

  function coverDraft(id) {
    const book = { ...emptyBook(), title: id.title, author: id.author, publisher: id.publisher, source: 'Copertina' };
    const status = Object.fromEntries(EDITABLE_KEYS.map((k) => [k, 'missing']));
    for (const k of ['title', 'author', 'publisher']) if (book[k]) status[k] = 'ai';
    return { book, status };
  }

  async function lookupTitle(id, coverImageBase64, allowDuplicate = false) {
    let draft;
    try {
      draft = await call('lookupTitle', id);
    } catch {
      draft = coverDraft(id); // archivi irraggiungibili: si parte da ciò che si è letto
    }
    if (!allowDuplicate) {
      // L'archivio può aver dato il titolo completo o l'ISBN: si ricontrolla la biblioteca.
      const { isbn, title, author } = draft.book;
      const owned = findOwnedLocal({ isbn, title, author });
      if (owned) {
        ui.showOwned(owned, { onAddAnyway: () => openForm(draft, { coverImageBase64, allowDuplicate: true }) });
        return;
      }
    }
    await openForm(draft, allowDuplicate ? { coverImageBase64, allowDuplicate: true } : { coverImageBase64 });
  }

  function coverFailed(err) {
    if (err?.code === 'AI_UNAVAILABLE') {
      // Credito finito o servizio giù: inutile riprovare (e spendere) a ripetizione.
      ui.showError(err.message);
      return;
    }
    coverFailures += 1;
    if (coverFailures >= MAX_COVER_FAILURES) {
      ui.showError(COVER_GIVE_UP);
      return;
    }
    fail(err);
  }

  return {
    /** Da chiamare quando l'utente cambia modalità: riattiva i tentativi sulla copertina. */
    resetCoverFailures() {
      coverFailures = 0;
    },

    onBarcode: exclusive(async (text) => {
      const isbn = normalizeIsbn(text);
      if (!isbn) {
        ui.showError('Questo codice non è un ISBN');
        ui.resumeScanning();
        return;
      }
      const owned = findOwnedLocal({ isbn });
      if (owned) {
        ui.showOwned(owned, { onAddAnyway: () => lookupIsbn(isbn, { allowDuplicate: true }) });
        return;
      }
      await lookupIsbn(isbn);
    }),

    onCoverFrame: exclusive(async (jpegBase64) => {
      ui.showBusy('Riconosco la copertina…');
      let id;
      try {
        id = await call('identifyCover', { imageBase64: jpegBase64 });
      } catch (err) {
        coverFailed(err);
        return;
      }
      coverFailures = 0;
      ui.showBusy(`Trovato: ${id.title}${id.author ? ` — ${id.author}` : ''}. Cerco i dettagli…`);
      const owned = findOwnedLocal({ title: id.title, author: id.author });
      if (owned) {
        ui.showOwned(owned, { onAddAnyway: () => lookupTitle(id, jpegBase64, true) });
        return;
      }
      await lookupTitle(id, jpegBase64);
    }),
  };
}
