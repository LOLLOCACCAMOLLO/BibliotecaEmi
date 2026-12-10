// Gerarchia Dewey: livelli di un codice, catena con i nomi, raggruppamento per settori.

const VALID = /^(\d{3})(?:\.(\d+))?$/;
export const UNCLASSIFIED = 'none';

/**
 * Toglie i segni di segmentazione delle edizioni Dewey ("780/.3", "853'.914"), la virgola decimale
 * e i punti in più ("700.411.2" di Open Library → "700.4112"): resta un solo punto, cifre conservate.
 */
export function cleanDewey(code) {
  const [head, ...rest] = String(code ?? '').trim().replace(/[/']/g, '').replace(',', '.').split('.');
  return rest.length ? `${head}.${rest.join('')}` : head;
}

function parse(code) {
  const m = cleanDewey(code).match(VALID);
  return m ? { section: m[1], decimals: m[2] ?? '' } : null;
}

/** Classe, divisione, sezione (le 3 cifre). Per "800" sono tutte "800". */
function keys(code) {
  const p = parse(code);
  if (!p) return null;
  const s = p.section;
  return [`${s[0]}00`, `${s.slice(0, 2)}0`, s];
}

/** Tutti i livelli di un codice, senza duplicati: 853.914 → 800, 850, 853, 853.9, 853.91, 853.914. */
export function deweyLevels(code) {
  const p = parse(code);
  if (!p) return [];
  const out = [...new Set(keys(code))];
  for (let i = 1; i <= p.decimals.length; i++) out.push(`${p.section}.${p.decimals.slice(0, i)}`);
  return out;
}

/** Livelli dei codici dati che non hanno ancora un nome nel dizionario. */
export function missingCodes(codes, dict) {
  const all = new Set(codes.flatMap((c) => deweyLevels(c)));
  return [...all].filter((c) => !String(dict?.[c] ?? '').trim()).sort();
}

/** @returns {Array<{code: string, name: string}>} */
export function deweyChain(code, dict) {
  return deweyLevels(code).map((c) => ({ code: c, name: String(dict?.[c] ?? '').trim() }));
}

/**
 * Vista Settori.
 * @param {object[]} books
 * @param {Record<string,string>} dict
 * @param {string[]} path  [] | [classe] | [classe, divisione] | [classe, divisione, sezione] | ['none']
 */
export function sectorTree(books, dict, path) {
  const name = (c) => String(dict?.[c] ?? '').trim();
  if (path[0] === UNCLASSIFIED) {
    return { crumbs: [], groups: [], books: books.filter((b) => !keys(b.dewey)), unclassified: 0 };
  }
  const inPath = books.filter((b) => {
    const k = keys(b.dewey);
    return k && path.every((p, i) => k[i] === p);
  });
  // Briciole senza doppioni: per un libro "800" classe, divisione e sezione hanno lo stesso codice.
  const crumbs = path.filter((c, i) => c !== path[i - 1]).map((c) => ({ code: c, name: name(c) }));
  if (path.length >= 3) return { crumbs, groups: [], books: inPath, unclassified: 0 };
  const counts = new Map();
  for (const b of inPath) {
    const g = keys(b.dewey)[path.length];
    counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  const parent = path[path.length - 1];
  const groups = [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, count]) => (code === parent ? { code, name: name(code), count, general: true } : { code, name: name(code), count }));
  const unclassified = path.length === 0 ? books.filter((b) => !keys(b.dewey)).length : 0;
  return { crumbs, groups, books: null, unclassified };
}
