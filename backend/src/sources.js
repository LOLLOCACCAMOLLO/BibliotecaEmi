// Archivi bibliografici: costruzione delle richieste e parsing delle risposte.
import { normalizeIsbn } from '../../shared/isbn.js';
import { cleanDewey } from '../../shared/dewey.js';

const LANGUAGES = { it: 'Italiano', en: 'Inglese', fr: 'Francese', de: 'Tedesco', es: 'Spagnolo' };
const SBN_LANGUAGES = { italiano: 'Italiano', inglese: 'Inglese', francese: 'Francese', tedesco: 'Tedesco', spagnolo: 'Spagnolo' };

const enc = encodeURIComponent;
// Dai server di Apps Script Google non ricava il paese e risponde 403
// "Cannot determine user location for geographically restricted operation": lo si indica.
const COUNTRY = '&country=IT';
const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const yearOf = (s) => (str(s).match(/\d{4}/g) ?? []).pop() ?? '';
const nameOf = (v) => (v && typeof v === 'object' ? str(v.name) : str(v));
const https = (u) => str(u).replace(/^http:/, 'https:');

/** Toglie le chiavi vuote. */
function compact(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) if (str(v)) out[k] = str(v);
  return Object.keys(out).length ? out : null;
}

/** @returns {Array<{name: 'google'|'openlibrary'|'sbn', url: string}>} */
export function buildIsbnRequests(isbn, cfg) {
  const key = cfg?.googleBooksKey ? `&key=${enc(cfg.googleBooksKey)}` : '';
  return [
    { name: 'google', url: `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}${COUNTRY}${key}` },
    { name: 'openlibrary', url: `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data` },
    { name: 'sbn', url: `https://opac.sbn.it/opacmobilegw/search.json?isbn=${isbn}` },
  ];
}

/** @param {{title: string, author?: string, publisher?: string}} q */
export function buildTitleRequests(q, cfg) {
  const key = cfg?.googleBooksKey ? `&key=${enc(cfg.googleBooksKey)}` : '';
  const title = str(q.title);
  const author = str(q.author);
  const gq = [`intitle:"${title}"`, author && `inauthor:"${author}"`].filter(Boolean).map(enc).join('+');
  const olAuthor = author ? `&author=${enc(author)}` : '';
  return [
    { name: 'google', url: `https://www.googleapis.com/books/v1/volumes?q=${gq}&maxResults=1${COUNTRY}${key}` },
    { name: 'openlibrary', url: `https://openlibrary.org/search.json?title=${enc(title)}${olAuthor}&limit=1` },
    { name: 'sbn', url: `https://opac.sbn.it/opacmobilegw/search.json?any=${enc([title, author].filter(Boolean).join(' '))}&rows=1` },
  ];
}

export function parseGoogleBooks(json) {
  const v = json?.items?.[0]?.volumeInfo;
  if (!v) return null;
  const ids = Array.isArray(v.industryIdentifiers) ? v.industryIdentifiers : [];
  const isbn = normalizeIsbn((ids.find((i) => i.type === 'ISBN_13') ?? ids.find((i) => i.type === 'ISBN_10'))?.identifier) ?? '';
  return compact({
    title: [str(v.title), str(v.subtitle)].filter(Boolean).join(': '),
    author: (Array.isArray(v.authors) ? v.authors : []).map(str).filter(Boolean).join('; '),
    publisher: v.publisher,
    year: yearOf(v.publishedDate),
    pages: v.pageCount,
    language: LANGUAGES[str(v.language)] ?? str(v.language),
    plot: v.description,
    cover: https(v.imageLinks?.thumbnail),
    isbn,
  });
}

/** Accetta sia api/books?jscmd=data (con isbn) sia search.json (docs[]). */
export function parseOpenLibrary(json, isbn) {
  if (!json || typeof json !== 'object') return null;
  if (Array.isArray(json.docs)) {
    const d = json.docs[0];
    if (!d) return null;
    return compact({
      title: d.title,
      author: (d.author_name ?? []).map(str).join('; '),
      publisher: (d.publisher ?? [])[0],
      year: d.first_publish_year,
      pages: d.number_of_pages_median,
    });
  }
  const r = isbn ? json[`ISBN:${isbn}`] : null;
  if (!r) return null;
  return compact({
    title: [str(r.title), str(r.subtitle)].filter(Boolean).join(': '),
    author: (r.authors ?? []).map(nameOf).filter(Boolean).join('; '),
    publisher: nameOf((r.publishers ?? [])[0]),
    pages: r.number_of_pages,
    year: yearOf(r.publish_date),
    dewey: cleanDewey((r.classifications?.dewey_decimal_class ?? r.dewey_decimal_class ?? [])[0]),
    series: nameOf((r.series ?? [])[0]),
    cover: https(r.cover?.medium ?? r.cover?.large),
  });
}

/** Gateway non ufficiale OPAC SBN (best-effort). */
export function parseSbn(json) {
  try {
    const rec = Array.isArray(json?.briefRecords) ? json.briefRecords[0] : null;
    if (!rec || typeof rec !== 'object') return null;
    const [titlePart, ...resp] = str(rec.titolo).split(' / ');
    const responsibility = resp.join(' / ');
    const translator = (responsibility.match(/trad(?:uzione|otto|\.)?\s+(?:di|da)\s+([^;]+)/i) ?? [])[1];
    const pub = str(rec.pubblicazione);
    const publisher = (pub.split(' : ')[1] ?? '').split(',')[0].replace(/[[\]]/g, '');
    const langFacet = (json.facetRecords ?? []).find((f) => f.facetName === 'lingua');
    const lang = str(langFacet?.facetValues?.[0]?.[0]).toLowerCase();
    return compact({
      title: titlePart.replace(/^\*/, '').replace(/\s+:\s+/g, ': '),
      author: rec.autorePrincipale,
      publisher,
      year: yearOf(pub),
      translator,
      language: SBN_LANGUAGES[lang] ?? '',
      isbn: normalizeIsbn(rec.isbn) ?? '',
    });
  } catch {
    return null;
  }
}

const PARSERS = { google: parseGoogleBooks, openlibrary: parseOpenLibrary, sbn: parseSbn };

/** Parsing sicuro di una risposta HTTP: qualunque problema â†’ null. */
export function parseSource(name, response, isbn) {
  try {
    if (!response || response.status !== 200) return null;
    return PARSERS[name](JSON.parse(response.body), isbn);
  } catch {
    return null;
  }
}
