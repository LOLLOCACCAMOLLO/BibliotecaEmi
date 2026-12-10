// Archivi bibliografici: costruzione delle richieste e parsing delle risposte.
import { normalizeIsbn } from '../../shared/isbn.js';
import { cleanDewey } from '../../shared/dewey.js';

const LANGUAGES = {
  it: 'Italiano', en: 'Inglese', fr: 'Francese', de: 'Tedesco', es: 'Spagnolo', ca: 'Catalano', la: 'Latino',
  pt: 'Portoghese', ru: 'Russo', el: 'Greco', grc: 'Greco antico', nl: 'Olandese', pl: 'Polacco', sv: 'Svedese',
  da: 'Danese', no: 'Norvegese', fi: 'Finlandese', cs: 'Ceco', hu: 'Ungherese', ro: 'Rumeno', bg: 'Bulgaro',
  he: 'Ebraico', ar: 'Arabo', ja: 'Giapponese', zh: 'Cinese', ita: 'Italiano', eng: 'Inglese', fre: 'Francese',
  ger: 'Tedesco', spa: 'Spagnolo', lat: 'Latino',
};
const LANGUAGE_NAMES = new Set(Object.values(LANGUAGES).map((n) => n.toLowerCase()));

const enc = encodeURIComponent;
// Dai server di Apps Script Google non ricava il paese e risponde 403
// "Cannot determine user location for geographically restricted operation": lo si indica.
const COUNTRY = '&country=IT';
const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const yearOf = (s) => (str(s).match(/\d{4}/g) ?? []).pop() ?? '';
const nameOf = (v) => (v && typeof v === 'object' ? str(v.name) : str(v));
const https = (u) => str(u).replace(/^http:/, 'https:');

/** Lingua da codice ISO ("ca") o nome SBN ("ITALIANO") → nome italiano; sconosciuta lasciata com'è. */
export function languageName(v) {
  const t = str(v);
  const low = t.toLowerCase();
  if (LANGUAGES[low]) return LANGUAGES[low];
  if (LANGUAGE_NAMES.has(low)) return low.charAt(0).toUpperCase() + low.slice(1);
  return t;
}

/** Numero di pagine credibile (Google Books scrive 0 o 1 quando non lo sa), altrimenti ''. */
export function pagesOf(v) {
  const n = parseInt(str(v), 10);
  return Number.isFinite(n) && n >= 5 ? String(n) : '';
}

/**
 * Autore in formato bibliotecario ripulito, MA sempre "Cognome, Nome" (l'ordinamento lo legge bene anche
 * per i cognomi composti): "Zaccagnini, Guido <1952-2022>" → "Zaccagnini, Guido";
 * "La Motte, Diether : de" → "La Motte, Diether de".
 */
export function cleanAuthor(v) {
  return str(v).replace(/\s*<[^>]*>/g, '').replace(/\s+:\s+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Per i traduttori (non servono a ordinare): "Landolfi, Tommaso" → "Tommaso Landolfi". */
export function personName(v) {
  const t = cleanAuthor(v);
  const m = t.match(/^([^,;]+),\s*([^,;]+)$/);
  return m ? `${m[2]} ${m[1]}` : t;
}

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
    pages: pagesOf(v.pageCount),
    language: languageName(v.language),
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
      pages: pagesOf(d.number_of_pages_median),
    });
  }
  const r = isbn ? json[`ISBN:${isbn}`] : null;
  if (!r) return null;
  return compact({
    title: [str(r.title), str(r.subtitle)].filter(Boolean).join(': '),
    author: (r.authors ?? []).map(nameOf).filter(Boolean).join('; '),
    publisher: nameOf((r.publishers ?? [])[0]),
    pages: pagesOf(r.number_of_pages),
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
      author: cleanAuthor(rec.autorePrincipale),
      publisher,
      year: yearOf(pub),
      translator,
      language: lang ? languageName(lang) : '',
      isbn: normalizeIsbn(rec.isbn) ?? '',
    });
  } catch {
    return null;
  }
}

/** Codice del primo record SBN (serve per chiedere la scheda completa), o null. */
export function sbnBid(json) {
  const rec = Array.isArray(json?.briefRecords) ? json.briefRecords[0] : null;
  return str(rec?.codiceIdentificativo) || null;
}

export function buildSbnFullRequest(bid) {
  return { name: 'sbnfull', url: `https://opac.sbn.it/opacmobilegw/full.json?bid=${enc(bid)}` };
}

/**
 * Scheda completa SBN: pagine, collana, Dewey assegnata dai bibliotecari, traduttori dichiarati come tali.
 * I nomi senza ruolo non si usano: potrebbero essere chiunque.
 */
export function parseSbnFull(json) {
  try {
    if (!json || typeof json !== 'object' || json.error) return null;
    const physical = str(json.descrizioneFisica);
    const pages = pagesOf((physical.match(/(\d+)\s*p\b/) ?? [])[1]);
    const dewey = cleanDewey((str(json.classificazioneDewey).match(/^\d{3}(?:\.\d+)?/) ?? [])[0]);
    const series = str(json.collezione).split(' ; ')[0];
    const translator = (Array.isArray(json.nomi) ? json.nomi : [])
      .map(str)
      .filter((n) => /^\[Traduttore\]/i.test(n))
      .map((n) => personName(n.replace(/^\[[^\]]*\]\s*/, '')))
      .join('; ');
    return compact({ dewey, pages, series, translator });
  } catch {
    return null;
  }
}

const PARSERS = { google: parseGoogleBooks, openlibrary: parseOpenLibrary, sbn: parseSbn, sbnfull: parseSbnFull };

/** Parsing sicuro di una risposta HTTP: qualunque problema â†’ null. */
export function parseSource(name, response, isbn) {
  try {
    if (!response || response.status !== 200) return null;
    return PARSERS[name](JSON.parse(response.body), isbn);
  } catch {
    return null;
  }
}
