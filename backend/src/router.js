// Router del backend: request {secret, action, payload} → response {ok, data|error}.
import { normalizeIsbn } from '../../shared/isbn.js';
import { HEADER_BY_KEY } from '../../shared/fields.js';
import { buildIsbnRequests, buildTitleRequests, parseSource } from './sources.js';
import { mergeSources } from './merge.js';
import {
  AiError, buildVisionRequest, parseVisionResponse, buildPlotRequest, parsePlotResponse,
  buildClassifyRequest, parseClassifyResponse, clipPlot,
} from './ai.js';
import { RepoError } from './sheet-repo.js';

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
    return { books: deps.repo.list(), genres: deps.repo.genres() };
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
    if (!reqs.length) return draft;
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
    return { book, status };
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
