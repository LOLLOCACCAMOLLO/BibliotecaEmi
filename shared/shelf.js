// Libreria simulata: disposizione dei libri, spessore e colore dei dorsi.
import { cleanDewey } from './dewey.js';
import { deweySortKey, surnameKey } from './sort.js';

export const NEUTRAL = '#cfc6b8';
const HEX = /^#[0-9a-f]{6}$/i;

const validColor = (c) => (HEX.test(String(c ?? '').trim()) ? String(c).trim().toLowerCase() : null);

/** Classe e divisione Dewey (null se il codice non è valido). */
function classAndDivision(dewey) {
  const m = cleanDewey(dewey).match(/^(\d{3})(?:\.\d+)?$/);
  return m ? [`${m[1][0]}00`, `${m[1].slice(0, 2)}0`] : null;
}

/** Spessore del dorso in px: 10 + pagine/25, tra 18 (titolo leggibile) e 34; 22 se le pagine mancano. */
export function spineWidth(pages) {
  const n = parseInt(String(pages ?? ''), 10);
  if (!Number.isFinite(n) || n <= 0) return 22;
  return Math.round(Math.min(34, Math.max(18, 10 + n / 25)));
}

/** Testo scuro su sfondi chiari, chiaro su sfondi scuri. */
export function textColorFor(hex) {
  const c = validColor(hex) ?? NEUTRAL;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#222222' : '#ffffff';
}

/**
 * Colore principale di una copertina: media dei pixel, esclusi quelli quasi bianchi o quasi neri
 * (bordi, sfondi). null se restano troppo pochi pixel.
 * @param {{width: number, height: number, data: Uint8ClampedArray}} img
 */
export function dominantColor(img) {
  const { data } = img;
  let r = 0, g = 0, b = 0, n = 0;
  const total = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const [R, G, B] = [data[i], data[i + 1], data[i + 2]];
    if ((R > 235 && G > 235 && B > 235) || (R < 20 && G < 20 && B < 20)) continue;
    r += R; g += G; b += B; n++;
  }
  if (n < total * 0.05) return null;
  const hex = (v) => Math.round(v / n).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/**
 * @param {object[]} books
 * @param {Record<string,string>} dewey  dizionario codice → nome
 * @param {Record<string,string>} localColors  colori calcolati sul telefono (id → #rrggbb)
 */
export function buildBookcases(books, dewey, localColors = {}) {
  const name = (c) => String(dewey?.[c] ?? '').trim();
  const order = (x, y) =>
    deweySortKey(cleanDewey(x.dewey)).localeCompare(deweySortKey(cleanDewey(y.dewey))) ||
    surnameKey(x.author).localeCompare(surnameKey(y.author), 'it') ||
    String(x.title ?? '').localeCompare(String(y.title ?? ''), 'it');
  const spine = (book) => ({
    book,
    color: validColor(book.spineColor) ?? validColor(localColors[book.id]) ?? NEUTRAL,
    width: spineWidth(book.pages),
  });

  const cases = new Map();
  const none = [];
  for (const book of books) {
    const cd = classAndDivision(book.dewey);
    if (!cd) { none.push(book); continue; }
    const [cls, div] = cd;
    if (!cases.has(cls)) cases.set(cls, new Map());
    const shelves = cases.get(cls);
    if (!shelves.has(div)) shelves.set(div, []);
    shelves.get(div).push(book);
  }
  const out = [...cases.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, shelves]) => ({
      code,
      name: name(code),
      shelves: [...shelves.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([div, list]) => ({ code: div, name: name(div), books: list.sort(order).map(spine) })),
    }));
  if (none.length) {
    out.push({
      code: 'none',
      name: 'Senza classificazione',
      shelves: [{ code: 'none', name: '', books: none.sort(order).map(spine) }],
    });
  }
  return out;
}
