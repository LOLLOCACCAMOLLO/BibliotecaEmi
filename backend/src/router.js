// Router del backend: request {secret, action, payload} → response {ok, data|error}.
import { normalizeIsbn } from '../../shared/isbn.js';
import { HEADER_BY_KEY } from '../../shared/fields.js';
import {
  buildIsbnRequests, buildTitleRequests, parseSource, sbnBid, buildSbnFullRequest, cleanAuthor, languageName, pagesOf,
} from './sources.js';
import { mergeSources } from './merge.js';
import {
  AiError, buildVisionRequest, parseVisionResponse, buildPlotRequest, parsePlotResponse,
  buildClassifyRequest, parseClassifyResponse, clipPlot,
  buildDeweyNamesRequest, parseDeweyNamesResponse,
} from './ai.js';
import { RepoError, UNKNOWN_DEWEY } from './sheet-repo.js';
import { deweyLevels, cleanDewey } from '../../shared/dewey.js';

// Pochi codici per chiamata: la risposta deve arrivare ben prima dei 30 s di attesa del telefono.
const DEWEY_BATCH = 20;
const COVER_BATCH = 10;
const IMAGE_BATCH = 8;
const IMAGE_MAX_BYTES = 300_000;
const SBN_BATCH = 8;
const DEWEY_HEADER = HEADER_BY_KEY.dewey;
const digitsOf = (v) => String(v ?? '').replace(/[^0-9X]/gi, '');
const suggestedList = (b) => String(b.suggested ?? '').split(',').map((x) => x.trim()).filter(Boolean);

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

/**
 * Azioni che hanno cambiato il foglio (secondo la loro risposta): dopo, la versione del catalogo cambia.
 * "enrich" no: i nomi Dewey che aggiunge arrivano già al telefono nella risposta.
 */
const WROTE = {
  save: () => true,
  remove: () => true,
  fillDewey: (d) => d.added > 0,
  fillCovers: (d) => d.updated > 0,
  fillFromSbn: (d) => d.updated > 0,
  setDewey: (d) => d.updated > 0,
  // saveSpineColors no: i colori li ha già il telefono che li ha calcolati; gli altri li ricevono col
  // prossimo aggiornamento (altrimenti il calcolo in sottofondo farebbe riscaricare tutto di continuo).
};
/** Dopo queste il telefono aggiorna da sé la sua copia: gli si dà la versione prima e dopo. */
const LOCAL_UPDATES = new Set(['save', 'remove']);

const safeVersion = (deps) => { try { return deps.catalogVersion?.() ?? null; } catch { return null; } };

class ApiFailure extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const AI_DOWN = 'Riconoscimento non disponibile: usa il codice o inserisci a mano';
const fail = (code, message) => { throw new ApiFailure(code, message); };
const parseBody = (r) => { try { return JSON.parse(r.body); } catch { return null; } };

/**
 * Modifiche per un libro già salvato: ripuliture (autore, lingua, pagine, Dewey) e campi VUOTI
 * riempiti dalla scheda SBN. Una Dewey stimata dall'AI e diversa da quella SBN non si tocca: si propone.
 */
function sbnChanges(b, sbn) {
  const changes = {};
  const set = (k, v) => { if (v !== String(b[k] ?? '')) changes[k] = v; };
  const author = String(b.author ?? '');
  if (author) set('author', author.split(';').map(cleanAuthor).join('; '));
  if (b.language) set('language', languageName(b.language));
  if (b.pages !== undefined && b.pages !== '' && !pagesOf(b.pages)) changes.pages = '';
  const dewey = String(b.dewey ?? '');
  if (dewey) set('dewey', cleanDewey(dewey) || dewey);
  let usedSbn = false;
  let proposal = null;
  if (sbn) {
    for (const k of ['pages', 'series', 'translator']) {
      const current = k in changes ? changes[k] : String(b[k] ?? '');
      if (!current.trim() && sbn[k]) { changes[k] = sbn[k]; usedSbn = true; }
    }
    if (!dewey && sbn.dewey) { changes.dewey = sbn.dewey; usedSbn = true; }
    const cleaned = changes.dewey ?? dewey;
    if (dewey && sbn.dewey && cleaned !== sbn.dewey && suggestedList(b).includes(DEWEY_HEADER)) {
      proposal = { id: b.id, title: b.title ?? '', current: cleaned, sbn: sbn.dewey };
    }
  }
  if (usedSbn && !String(b.source ?? '').split('+').includes('SBN')) changes.source = [b.source, 'SBN'].filter(Boolean).join('+');
  return { changes, proposal };
}

/**
 * Secondo tentativo con l'AI per i libri ancora senza Dewey o genere (tutti in UN giro).
 * Riempie solo i vuoti e li aggiunge ai "Campi suggeriti". Mai bloccante. @returns {number} libri completati
 */
function classifyMissing(planned, deps, checks, askedAi) {
  if (!deps.config.apiKey) return 0;
  const value = ({ b, changes }, k) => String(changes[k] ?? b[k] ?? '').trim();
  const todo = planned.filter((p) => !checks.get(String(p.b.id))?.ai && String(p.b.title ?? '').trim() && (!value(p, 'dewey') || !value(p, 'genre')));
  if (!todo.length) return 0;
  const genres = deps.repo.genres?.() ?? [];
  let responses;
  try {
    responses = deps.http.fetchAll(todo.map((p) => buildClassifyRequest({ ...p.b, ...p.changes }, genres, deps.config)));
  } catch {
    return 0;
  }
  let filled = 0;
  todo.forEach((p, i) => {
    let c;
    try { c = parseClassifyResponse(responses[i].status, parseBody(responses[i]), genres); } catch { return; }
    askedAi.push(String(p.b.id)); // ha risposto (anche "non so"): non si richiede più
    const added = [];
    for (const k of ['genre', 'dewey']) {
      if (!value(p, k) && c[k]) { p.changes[k] = c[k]; added.push(HEADER_BY_KEY[k]); }
    }
    if (!added.length) return;
    const suggested = suggestedList(p.b);
    p.changes.suggested = [...suggested, ...added.filter((h) => !suggested.includes(h))].join(', ');
    filled += 1;
  });
  return filled;
}

const FILLABLE = ['pages', 'series', 'translator', 'dewey'];

/** Il libro ha qualcosa da cercare su SBN? (ISBN, mai cercato, un campo vuoto o una Dewey stimata dall'AI) */
function needsSbn(b, chk) {
  if (chk?.sbn || digitsOf(b.isbn).length < 10) return false;
  const empty = FILLABLE.some((k) => !(k === 'pages' ? pagesOf(b.pages) : String(b[k] ?? '').trim()));
  return empty || suggestedList(b).includes(DEWEY_HEADER);
}

/** Il libro va toccato? Ripuliture (gratis), SBN o AI mai provati. */
function needsWork(b, chk, hasAi) {
  if (Object.keys(sbnChanges(b, null).changes).length) return true;
  if (needsSbn(b, chk)) return true;
  return hasAi && !chk?.ai && Boolean(String(b.title ?? '').trim()) && (!String(b.dewey ?? '').trim() || !String(b.genre ?? '').trim());
}

/** Più modifiche in una sola scrittura (una lettura del foglio) se il repository lo permette. */
function writeMany(deps, patches) {
  if (!patches.length) return 0;
  if (typeof deps.repo.updateMany === 'function') return deps.repo.updateMany(patches);
  for (const p of patches) deps.repo.update(p);
  return patches.length;
}

/** Codice del record SBN in una risposta, o null. */
const bidOf = (response) => (response?.status === 200 ? sbnBid(parseBody(response)) : null);

/**
 * Scheda completa SBN (pagine, collana, Dewey, traduttore) unita ai dati brevi.
 * Un secondo giro: mai bloccante, se fallisce restano i dati brevi.
 */
function withSbnFull(briefData, briefResponse, deps) {
  const bid = bidOf(briefResponse);
  if (!briefData || !bid) return briefData;
  try {
    const [res] = deps.http.fetchAll([buildSbnFullRequest(bid)]);
    const full = parseSource('sbnfull', res);
    return full ? { ...briefData, ...full } : briefData;
  } catch {
    return briefData;
  }
}

function lookup(reqs, deps, isbn, byIsbn) {
  const responses = deps.http.fetchAll(reqs);
  const parts = reqs.map((r, i) => {
    const data = parseSource(r.name, responses[i], isbn);
    return { name: r.name, data: r.name === 'sbn' ? withSbnFull(data, responses[i], deps) : data };
  });
  return mergeSources(parts, { byIsbn });
}

const actions = {
  /** Con "since" uguale alla versione attuale non si rilegge il foglio: il telefono tiene la sua copia. */
  catalog(p, deps) {
    const version = safeVersion(deps); // null (es. Drive in errore) → si manda tutto
    if (version && p?.since === version) return { unchanged: true, version };
    return { books: deps.repo.list(), genres: deps.repo.genres(), dewey: deps.repo.deweyNames?.() ?? {}, version };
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
    const patches = [];
    batch.forEach((b, i) => {
      let cover = '';
      for (const r of perBook[i]) {
        const data = parseSource(r.name, responses[k++], digits(b.isbn));
        if (!cover && data?.cover) cover = data.cover;
      }
      if (cover) patches.push({ id: b.id, cover });
    });
    writeMany(deps, patches);
    const updated = patches.length;
    return { updated, checked: batch.length, lastId: batch[batch.length - 1].id, remaining: pending.length - batch.length, skippedNoIsbn };
  },

  /**
   * Pulsante "Completa dati da SBN": 8 libri alla volta (ordinati per ID, "after" = ultimo visto).
   * Ripulisce i dati e riempie i campi vuoti; le Dewey dell'AI diverse da SBN tornano come proposte.
   */
  fillFromSbn(p, deps) {
    const after = typeof p?.after === 'string' ? p.after : '';
    const checks = deps.repo.checks?.() ?? new Map();
    const hasAi = Boolean(deps.config.apiKey);
    // Solo i libri con qualcosa da fare: con migliaia di libri completi non si fa nessun giro.
    const pending = deps.repo.list()
      .filter((b) => String(b.id) > after && needsWork(b, checks.get(String(b.id)), hasAi))
      .sort((x, y) => String(x.id).localeCompare(String(y.id)));
    const batch = pending.slice(0, SBN_BATCH);
    if (!batch.length) return { updated: 0, checked: 0, lastId: after, remaining: 0, proposals: [], aiFilled: 0 };
    const withIsbn = batch.filter((b) => needsSbn(b, checks.get(String(b.id))));
    const briefReqs = withIsbn.map((b) => buildIsbnRequests(digitsOf(b.isbn), deps.config).find((r) => r.name === 'sbn'));
    const briefs = briefReqs.length ? deps.http.fetchAll(briefReqs) : [];
    // Segnato come cercato solo se SBN ha risposto (trovato o no); se era irraggiungibile si riproverà.
    const askedSbn = withIsbn.filter((_, i) => briefs[i]?.status === 200).map((b) => String(b.id));
    const found = withIsbn.map((b, i) => ({ id: String(b.id), bid: bidOf(briefs[i]) })).filter((x) => x.bid);
    const fulls = found.length ? deps.http.fetchAll(found.map((x) => buildSbnFullRequest(x.bid))) : [];
    const sbnById = new Map(found.map((x, i) => [x.id, parseSource('sbnfull', fulls[i])]));
    const proposals = [];
    const planned = batch.map((b) => {
      const { changes, proposal } = sbnChanges(b, sbnById.get(String(b.id)) ?? null);
      if (proposal) proposals.push(proposal);
      return { b, changes };
    });
    const askedAi = [];
    const aiFilled = classifyMissing(planned, deps, checks, askedAi);
    const patches = planned.filter(({ changes }) => Object.keys(changes).length).map(({ b, changes }) => ({ id: b.id, ...changes }));
    writeMany(deps, patches);
    const updated = patches.length;
    if (askedSbn.length || askedAi.length) deps.repo.markChecks?.({ sbn: askedSbn, ai: askedAi });
    return { updated, checked: batch.length, lastId: batch[batch.length - 1].id, remaining: pending.length - batch.length, proposals, aiFilled };
  },

  /** Dewey confermate: sostituite e tolte dai "Campi suggeriti". */
  setDewey(p, deps) {
    const changes = Array.isArray(p?.changes) ? p.changes : [];
    const byId = new Map(deps.repo.list().map((b) => [String(b.id), b]));
    const patches = [];
    for (const c of changes) {
      const b = byId.get(String(c?.id));
      const dewey = cleanDewey(c?.dewey);
      if (!b || !dewey) continue;
      const suggested = suggestedList(b).filter((h) => h !== DEWEY_HEADER).join(', ');
      patches.push({ id: b.id, dewey, suggested });
    }
    writeMany(deps, patches);
    return { updated: patches.length };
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
    const run = () => {
      const versionBefore = LOCAL_UPDATES.has(request.action) ? safeVersion(deps) : null;
      const data = action(request.payload ?? {}, deps);
      if (WROTE[request.action]?.(data)) {
        try { deps.bumpVersion?.(); } catch { /* al peggio il telefono riscarica tutto */ }
        const version = LOCAL_UPDATES.has(request.action) && versionBefore ? safeVersion(deps) : null;
        if (version) Object.assign(data, { versionBefore, version });
      }
      return data;
    };
    // Salvataggi ed eliminazioni cambiano le righe del foglio: uno alla volta.
    const data = LOCAL_UPDATES.has(request.action) && deps.withLock ? deps.withLock(run) : run();
    return { ok: true, data };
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
