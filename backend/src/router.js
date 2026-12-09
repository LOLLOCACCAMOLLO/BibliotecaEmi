// Router del backend: request {secret, action, payload} → response {ok, data|error}.
import { normalizeIsbn } from '../../shared/isbn.js';
import { HEADER_BY_KEY } from '../../shared/fields.js';
import { buildIsbnRequests, buildTitleRequests, parseSource } from './sources.js';
import { mergeSources } from './merge.js';
import {
  AiError, buildVisionRequest, parseVisionResponse, buildPlotRequest, parsePlotResponse,
  buildClassifyRequest, parseClassifyResponse, clipPlot,
  buildDeweyNamesRequest, parseDeweyNamesResponse,
} from './ai.js';
import { RepoError, UNKNOWN_DEWEY } from './sheet-repo.js';
import { deweyLevels } from '../../shared/dewey.js';

// Pochi codici per chiamata: la risposta deve arrivare ben prima dei 30 s di attesa del telefono.
const DEWEY_BATCH = 20;
const COVER_BATCH = 10;
const IMAGE_BATCH = 8;
const IMAGE_MAX_BYTES = 300_000;

/** Livelli dei codici mai chiesti finora (i "?" contano come già chiesti). */
function deweyToAsk(codes, deps) {
  const known = deps.repo.deweyKnownCodes?.() ?? new Set(Object.keys(deps.repo.deweyNames?.() ?? {}));
  return [...new Set(codes.flatMap((c) => deweyLevels(c)))].filter((c) => !known.has(c)).sort();
}

/** Salva i nomi ricevuti; i codici della richiesta rimasti senza nome diventano "?" (non si richiedono più). */
function storeDeweyNames(batch, response, deps) {
  const names = parseDeweyNamesResponse(response.status, parseBody(response), batch); // lancia se l'AI fallisce
  for (const c of batch) if (!names[c]) names[c] = UNKNOWN_DEWEY;
  deps.repo.addDeweyNames(names);
  return batch.filter((c) => names[c] !== UNKNOWN_DEWEY).length;
}

/** Nomi della catena Dewey del libro, presi dal dizionario. */
function chainNames(code, deps) {
  const dict = deps.repo.deweyNames?.() ?? {};
  return Object.fromEntries(deweyLevels(code).filter((c) => dict[c]).map((c) => [c, dict[c]]));
}

/** Chiede all'AI i nomi Dewey mancanti (un blocco). Mai bloccante: se l'AI fallisce, si riproverà. */
function fillDeweyNames(codes, deps) {
  if (!deps.config.apiKey || typeof deps.repo.addDeweyNames !== 'function') return { added: 0, remaining: 0 };
  const missing = deweyToAsk(codes, deps);
  const batch = missing.slice(0, DEWEY_BATCH);
  if (!batch.length) return { added: 0, remaining: 0 };
  try {
    const [res] = deps.http.fetchAll([buildDeweyNamesRequest(batch, deps.config)]);
    return { added: storeDeweyNames(batch, res, deps), remaining: missing.length - batch.length };
  } catch {
    return { added: 0, remaining: missing.length };
  }
}

class ApiFailure extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const AI_DOWN = 'Riconoscimento non disponibile: usa il codice o inserisci a mano';
const fail = (code, message) => { throw new ApiFailure(code, message); };
const parseBody = (r) => { try { return JSON.parse(r.body); } catch { return null; } };

function lookup(reqs, deps, isbn, byIsbn) {
  const responses = deps.http.fetchAll(reqs);
  const parts = reqs.map((r, i) => ({ name: r.name, data: parseSource(r.name, responses[i], isbn) }));
  return mergeSources(parts, { byIsbn });
}

const actions = {
  catalog(_p, deps) {
    return { books: deps.repo.list(), genres: deps.repo.genres(), dewey: deps.repo.deweyNames?.() ?? {} };
  },

  lookupIsbn(p, deps) {
    const isbn = normalizeIsbn(p?.isbn);
    if (!isbn) fail('BAD_REQUEST', 'Questo codice non è un ISBN');
    const draft = lookup(buildIsbnRequests(isbn, deps.config), deps, isbn, true);
    draft.book.isbn = isbn;
    draft.status.isbn = 'archive';
    return draft;
  },

  identifyCover(p, deps) {
    if (!deps.config.apiKey || !p?.imageBase64) fail('AI_UNAVAILABLE', AI_DOWN);
    const [res] = deps.http.fetchAll([buildVisionRequest(p.imageBase64, deps.config)]);
    try {
      return parseVisionResponse(res.status, parseBody(res));
    } catch (e) {
      if (e instanceof AiError && e.unreadable) fail('UNREADABLE', 'Non riesco a leggere il titolo: avvicina il libro o usa il codice');
      if (e instanceof AiError) fail('AI_UNAVAILABLE', AI_DOWN);
      throw e;
    }
  },

  lookupTitle(p, deps) {
    const q = { title: String(p?.title ?? '').trim(), author: String(p?.author ?? '').trim(), publisher: String(p?.publisher ?? '').trim() };
    if (!q.title) fail('BAD_REQUEST', 'Titolo mancante');
    const draft = lookup(buildTitleRequests(q, deps.config), deps, null, false);
    for (const k of ['title', 'author', 'publisher']) {
      if (!draft.book[k] && q[k]) {
        draft.book[k] = q[k];
        draft.status[k] = 'ai'; // letto dalla copertina dall'AI
      }
    }
    return draft;
  },

  enrich(p, deps) {
    const draft = p?.draft;
    if (!draft?.book) fail('BAD_REQUEST', 'Scheda mancante');
    if (!deps.config.apiKey) return draft;
    const book = { ...draft.book };
    const status = { ...draft.status };
    const genres = Array.isArray(p.genres) ? p.genres : [];
    const wantPlot = status.plot !== 'manual' && Boolean(book.title);
    const wantClassify = Boolean(book.title) && (!book.dewey || !book.genre);
    const reqs = [];
    if (wantPlot) reqs.push(buildPlotRequest(book, deps.config));
    if (wantClassify) reqs.push(buildClassifyRequest(book, genres, deps.config));
    // Nomi Dewey del codice già noto: nella STESSA tornata di richieste, non dopo.
    const deweyBatch = book.dewey && typeof deps.repo.addDeweyNames === 'function' ? deweyToAsk([book.dewey], deps).slice(0, DEWEY_BATCH) : [];
    if (deweyBatch.length) reqs.push(buildDeweyNamesRequest(deweyBatch, deps.config));
    if (!reqs.length) return book.dewey ? { ...draft, deweyNames: chainNames(book.dewey, deps) } : draft;
    const responses = deps.http.fetchAll(reqs);
    let i = 0;
    if (wantPlot) {
      const r = responses[i++];
      try {
        const { plot } = parsePlotResponse(r.status, parseBody(r));
        if (plot) { book.plot = plot; status.plot = 'ai'; }
        else book.plot = clipPlot(book.plot);
      } catch {
        book.plot = clipPlot(book.plot); // la descrizione grezza resta, accorciata
      }
    }
    if (wantClassify) {
      const r = responses[i++];
      try {
        const c = parseClassifyResponse(r.status, parseBody(r), genres);
        for (const k of ['dewey', 'genre']) {
          if (!book[k] && c[k]) { book[k] = c[k]; status[k] = 'ai'; }
        }
      } catch { /* l'AI è un aiuto, non un requisito */ }
    }
    if (deweyBatch.length) {
      try { storeDeweyNames(deweyBatch, responses[i++], deps); } catch { /* si riproverà */ }
    }
    return book.dewey ? { book, status, deweyNames: chainNames(book.dewey, deps) } : { book, status };
  },

  save(p, deps) {
    if (!p?.book || typeof p.book !== 'object') fail('BAD_REQUEST', 'Libro mancante');
    const book = { ...p.book };
    const suggested = Array.isArray(p.suggested) ? p.suggested : [];
    book.suggested = suggested.map((k) => HEADER_BY_KEY[k]).filter(Boolean).join(', ');
    const isbn = normalizeIsbn(book.isbn);
    if (isbn) book.isbn = isbn;
    if (p.coverImageBase64 && !book.cover) book.cover = deps.drive.saveCover(p.coverImageBase64);
    const newId = typeof p.newId === 'string' && p.newId.trim() ? p.newId.trim() : undefined;
    const saved = book.id ? deps.repo.update(book) : deps.repo.insert(book, { id: newId });
    return { book: saved };
  },

  /** Nomi Dewey mancanti: dei codici indicati (dopo un salvataggio) o di tutto il catalogo (pulsante). */
  fillDewey(p, deps) {
    const codes = Array.isArray(p?.codes) ? p.codes : deps.repo.list().map((b) => b.dewey);
    return fillDeweyNames(codes.filter(Boolean), deps);
  },

  /**
   * Copertine mancanti (pulsante): 10 libri con ISBN alla volta, ordinati per ID; "after" = ultimo ID già visto.
   * Google Books prima, poi Open Library. Senza ISBN si salta (il titolo darebbe la copertina di un'altra edizione).
   */
  fillCovers(p, deps) {
    const digits = (v) => String(v ?? '').replace(/[^0-9X]/gi, '');
    const missing = deps.repo.list().filter((b) => !String(b.cover ?? '').trim());
    const withIsbn = missing.filter((b) => digits(b.isbn).length >= 10).sort((x, y) => String(x.id).localeCompare(String(y.id)));
    const skippedNoIsbn = missing.length - withIsbn.length;
    const after = typeof p?.after === 'string' ? p.after : '';
    const pending = withIsbn.filter((b) => String(b.id) > after);
    const batch = pending.slice(0, COVER_BATCH);
    if (!batch.length) return { updated: 0, checked: 0, lastId: after, remaining: 0, skippedNoIsbn };
    const perBook = batch.map((b) => buildIsbnRequests(digits(b.isbn), deps.config).filter((r) => r.name !== 'sbn'));
    const responses = deps.http.fetchAll(perBook.flat());
    let k = 0;
    let updated = 0;
    batch.forEach((b, i) => {
      let cover = '';
      for (const r of perBook[i]) {
        const data = parseSource(r.name, responses[k++], digits(b.isbn));
        if (!cover && data?.cover) cover = data.cover;
      }
      if (cover) {
        deps.repo.update({ id: b.id, cover });
        updated += 1;
      }
    });
    return { updated, checked: batch.length, lastId: batch[batch.length - 1].id, remaining: pending.length - batch.length, skippedNoIsbn };
  },

  /**
   * Copertine in base64 per calcolare il colore dei dorsi sul telefono (le immagini di Google Books
   * non si possono leggere direttamente dal browser). Massimo 8 per volta, 300 KB l'una.
   */
  coverImages(p, deps) {
    const ids = (Array.isArray(p?.ids) ? p.ids : []).slice(0, IMAGE_BATCH).map(String);
    const byId = new Map(deps.repo.list().map((b) => [String(b.id), b]));
    const wanted = ids.map((id) => ({ id, url: String(byId.get(id)?.cover ?? '').trim() }));
    const toFetch = wanted.filter((w) => /^https?:\/\//.test(w.url));
    const responses = toFetch.length
      ? deps.http.fetchAll(toFetch.map((w) => ({ name: 'cover', url: w.url, binary: true, maxBytes: IMAGE_MAX_BYTES })))
      : [];
    const dataById = new Map();
    toFetch.forEach((w, i) => {
      const r = responses[i];
      const ok = r && r.status === 200 && r.base64 && /^image\//.test(r.contentType ?? '') && (r.size ?? 0) < IMAGE_MAX_BYTES;
      dataById.set(w.id, ok ? r.base64 : null);
    });
    return { images: wanted.map((w) => ({ id: w.id, data: dataById.get(w.id) ?? null })) };
  },

  saveSpineColors(p, deps) {
    const colors = p?.colors && typeof p.colors === 'object' ? p.colors : {};
    return { saved: typeof deps.repo.setSpineColors === 'function' ? deps.repo.setSpineColors(colors) : 0 };
  },

  /** Diagnosi: come rispondono gli archivi al servizio (pulsante "Verifica fonti"). Mai la chiave. */
  diag(_p, deps) {
    const isbn = '9788877074508';
    const reqs = buildIsbnRequests(isbn, deps.config);
    const responses = deps.http.fetchAll(reqs);
    const hide = (t) => String(t ?? '').replace(/key=[^s&"]+/g, 'key=…').slice(0, 200);
    const sources = reqs.map((r, i) => {
      const res = responses[i] ?? { status: 0, body: '' };
      let message = '';
      if (!res.status) message = 'nessuna risposta';
      else if (res.status !== 200) {
        const body = parseBody(res);
        message = hide(body?.error?.message ?? res.body);
      }
      return { name: r.name, status: res.status, found: Boolean(parseSource(r.name, res, isbn)), message };
    });
    return { googleKey: Boolean(deps.config.googleBooksKey), sources };
  },

  remove(p, deps) {
    if (!p?.id) fail('BAD_REQUEST', 'ID mancante');
    deps.repo.remove(String(p.id));
    return {};
  },
};

/**
 * @param {{secret?: string, action?: string, payload?: object}} request
 * @param {object} deps
 */
export function handle(request, deps) {
  try {
    const secret = deps.config.secret;
    if (!secret || request?.secret !== secret) fail('UNAUTHORIZED', 'Codice segreto non valido');
    const action = actions[request.action];
    if (!action || !Object.prototype.hasOwnProperty.call(actions, request.action)) fail('BAD_REQUEST', 'Azione sconosciuta');
    return { ok: true, data: action(request.payload ?? {}, deps) };
  } catch (e) {
    if (e instanceof ApiFailure) return { ok: false, error: { code: e.code, message: e.message } };
    if (e instanceof RepoError) {
      return e.code === 'NOT_FOUND'
        ? { ok: false, error: { code: 'NOT_FOUND', message: e.message } }
        : { ok: false, error: { code: 'INTERNAL', message: e.message } };
    }
    if (typeof console !== 'undefined') console.error(e);
    return { ok: false, error: { code: 'INTERNAL', message: 'Errore interno: riprova più tardi' } };
  }
}
