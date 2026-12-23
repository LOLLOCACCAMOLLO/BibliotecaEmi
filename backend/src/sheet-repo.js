// Lettura/scrittura del Google Sheet individuando le colonne per NOME.
import { FIELDS, KEY_BY_HEADER, emptyBook } from '../../shared/fields.js';

export class RepoError extends Error {
  /** @param {'NOT_FOUND'|'BAD_SHEET'} code */
  constructor(code, message) {
    super(message);
    this.name = 'RepoError';
    this.code = code;
  }
}

/** Colonne scritte come testo: Sheets altrimenti trasforma "020" in 20 o "853.910" in 853.91. */
const NON_TEXT_KEYS = ['year', 'pages', 'addedAt'];

function cellToString(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    const p = (n) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  return String(v);
}

/** "20" (scritto a mano e diventato numero) → "020"; codici non Dewey → ''. */
function normalizeDeweyCode(v) {
  const m = cellToString(v).trim().replace(',', '.').match(/^(\d{1,3})(\.\d+)?$/);
  return m ? m[1].padStart(3, '0') + (m[2] ?? '') : '';
}

export const UNKNOWN_DEWEY = '?';

/** Colonne facoltative: lette e scritte se ci sono, mai richieste. */
const OPTIONAL_KEY_BY_HEADER = { 'Colore dorso': 'spineColor' };

const isBlankRow = (row) => !row.some((c) => cellToString(c).trim() !== '');

export class SheetRepo {
  /**
   * @param {object} booksSheet  scheda dei libri
   * @param {object} genresSheet scheda "Generi"
   * @param {{newId: () => string, today: () => string}} deps
   */
  constructor(booksSheet, genresSheet, deps, deweySheet = null, checksSheet = null) {
    this.sheet = booksSheet;
    this.genresSheet = genresSheet;
    this.deps = deps;
    this.deweySheet = deweySheet;
    this.checksSheet = checksSheet;
  }

  /**
   * Scheda "Controlli" (ID | SBN | AI, con la data): libri già cercati su SBN o già chiesti all'AI
   * dal pulsante "Completa dati da SBN", che così non li ripete. Cancellarla = ricontrollare tutto.
   * @returns {Map<string, {sbn: boolean, ai: boolean}>}
   */
  checks() {
    const out = new Map();
    if (!this.checksSheet) return out;
    const rows = this.checksSheet.getDataRange().getValues();
    for (let r = 1; r < rows.length; r++) {
      const id = cellToString(rows[r][0]).trim();
      if (id && !out.has(id)) out.set(id, { sbn: Boolean(cellToString(rows[r][1]).trim()), ai: Boolean(cellToString(rows[r][2]).trim()) });
    }
    return out;
  }

  /** Segna i controlli fatti oggi; tutta la scheda in UNA scrittura. */
  markChecks({ sbn = [], ai = [] } = {}) {
    if (!this.checksSheet || (!sbn.length && !ai.length)) return;
    const today = this.deps.today();
    const rows = this.checksSheet.getDataRange().getValues().map((r) => [0, 1, 2].map((i) => cellToString(r[i])));
    if (!rows.length || rows[0][0] !== 'ID') rows.unshift(['ID', 'SBN', 'AI']);
    const index = new Map(rows.map((r, i) => [r[0], i]));
    const mark = (ids, col) => {
      for (const raw of ids) {
        const id = String(raw);
        if (!index.has(id)) { index.set(id, rows.length); rows.push([id, '', '']); }
        rows[index.get(id)][col] = today;
      }
    };
    mark(sbn, 1);
    mark(ai, 2);
    const range = this.checksSheet.getRange(1, 1, rows.length, 3);
    range.setNumberFormat('@');
    range.setValues(rows);
  }

  /** Righe della scheda "Dewey": codice → nome ("?" = già chiesto all'AI, nome sconosciuto). */
  _deweyRows() {
    if (!this.deweySheet) return {};
    const out = {};
    for (const [rawCode, rawName] of this.deweySheet.getDataRange().getValues()) {
      const code = normalizeDeweyCode(rawCode);
      const name = cellToString(rawName).trim();
      if (code && name && !(code in out)) out[code] = name;
    }
    return out;
  }

  /** Dizionario Dewey per l'app: solo i nomi veri (senza i "?"). */
  deweyNames() {
    return Object.fromEntries(Object.entries(this._deweyRows()).filter(([, n]) => n !== UNKNOWN_DEWEY));
  }

  /** Codici già presenti nella scheda, nomi "?" compresi: non vanno chiesti di nuovo. */
  deweyKnownCodes() {
    return new Set(Object.keys(this._deweyRows()));
  }

  /**
   * Aggiunge i codici non ancora presenti (mai sovrascrive), tutti in UNA scrittura e come testo
   * (Sheets trasformerebbe "1945-1999" o "020" in data/numero). @returns {number} quanti aggiunti
   */
  addDeweyNames(map) {
    if (!this.deweySheet) return 0;
    const existing = this.deweyKnownCodes();
    const rows = [];
    for (const [rawCode, rawName] of Object.entries(map ?? {})) {
      const code = normalizeDeweyCode(rawCode);
      const name = String(rawName ?? '').trim();
      if (!code || !name || existing.has(code)) continue;
      existing.add(code);
      rows.push([code, name]);
    }
    if (!rows.length) return 0;
    const first = this.deweySheet.getLastRow() + 1;
    const range = this.deweySheet.getRange(first, 1, rows.length, 2);
    range.setNumberFormat('@');
    range.setValues(rows);
    return rows.length;
  }

  /** Ricalcolata a ogni chiamata: vede subito le modifiche del manutentore. */
  _read() {
    const values = this.sheet.getDataRange().getValues();
    const headers = (values[0] ?? []).map((h) => String(h).trim());
    const colByKey = {};
    headers.forEach((h, i) => {
      const k = KEY_BY_HEADER[h] ?? OPTIONAL_KEY_BY_HEADER[h];
      if (k && colByKey[k] === undefined) colByKey[k] = i;
    });
    const missing = FIELDS.filter(([k]) => colByKey[k] === undefined).map(([, h]) => h);
    if (missing.length) throw new RepoError('BAD_SHEET', `Colonne mancanti nel foglio: ${missing.join(', ')}`);
    return { values, headers, colByKey };
  }

  _rowToBook(row, colByKey) {
    const b = { ...emptyBook(), spineColor: '' };
    for (const k of Object.keys(colByKey)) b[k] = cellToString(row[colByKey[k]]);
    return b;
  }

  /** Colori dei dorsi (id → #rrggbb) nella colonna facoltativa "Colore dorso". @returns {number} quanti scritti */
  setSpineColors(map) {
    const { values, colByKey } = this._read();
    if (colByKey.spineColor === undefined) return 0;
    let saved = 0;
    for (const [id, raw] of Object.entries(map ?? {})) {
      const color = String(raw ?? '').trim().toLowerCase();
      if (!/^#[0-9a-f]{6}$/.test(color)) continue;
      const r = this._findRowIndex(values, colByKey, id);
      if (r < 0) continue;
      const range = this.sheet.getRange(r + 1, colByKey.spineColor + 1);
      range.setNumberFormat('@');
      range.setValues([[color]]);
      saved += 1;
    }
    return saved;
  }

  _findRowIndex(values, colByKey, id) {
    for (let r = 1; r < values.length; r++) if (cellToString(values[r][colByKey.id]) === String(id)) return r;
    return -1;
  }

  /** Scrive solo le colonne note, cella per cella: le colonne extra (e le loro formule) restano intatte. */
  _writeKnown(rowNumber, colByKey, book, keys = Object.keys(colByKey)) {
    for (const k of keys) {
      const range = this.sheet.getRange(rowNumber, colByKey[k] + 1);
      if (!NON_TEXT_KEYS.includes(k)) range.setNumberFormat('@');
      range.setValues([[book[k] ?? '']]);
    }
  }

  /** @returns {Array<{[k: string]: string}>} */
  list() {
    const { values, colByKey } = this._read();
    const books = [];
    for (let r = 1; r < values.length; r++) {
      if (isBlankRow(values[r])) continue;
      const b = this._rowToBook(values[r], colByKey);
      if (!b.id.trim()) {
        // Riga aggiunta a mano dal manutentore: le si dà un ID stabile.
        b.id = this.deps.newId();
        this._writeKnown(r + 1, colByKey, b, ['id']);
      }
      books.push(b);
    }
    return books;
  }

  genres() {
    if (!this.genresSheet) return [];
    const seen = new Set();
    return this.genresSheet
      .getDataRange()
      .getValues()
      .map((r) => cellToString(r[0]).trim())
      .filter((g) => g && !seen.has(g) && seen.add(g));
  }

  /**
   * @param {object} book
   * @param {{id?: string}} [opts] id generato dal telefono: rende il salvataggio ripetibile senza doppioni
   */
  insert(book, opts = {}) {
    const { values, colByKey } = this._read();
    if (opts.id) {
      const r = this._findRowIndex(values, colByKey, opts.id);
      if (r >= 0) return this._rowToBook(values[r], colByKey); // già salvato da un tentativo precedente
    }
    const saved = { ...emptyBook(), ...stringify(book), id: opts.id || this.deps.newId(), addedAt: this.deps.today() };
    // Si scrive direttamente nella riga dopo l'ultima occupata. (Non appendRow di una riga vuota:
    // Sheets non la aggiunge, e "l'ultima riga" resterebbe quella delle intestazioni.)
    const target = Math.max(this.sheet.getLastRow(), values.length, 1) + 1;
    this._writeKnown(target, colByKey, saved);
    return saved;
  }

  update(book) {
    const { values, colByKey } = this._read();
    const r = this._findRowIndex(values, colByKey, book.id);
    if (r < 0) throw new RepoError('NOT_FOUND', 'Libro non trovato');
    const current = this._rowToBook(values[r], colByKey);
    const saved = { ...current, ...stringify(book), id: current.id, addedAt: current.addedAt || this.deps.today() };
    if (saved.cover !== current.cover) saved.spineColor = ''; // il colore era della vecchia copertina
    this._writeKnown(r + 1, colByKey, saved);
    return saved;
  }

  /**
   * Modifiche parziali a più libri con UNA sola lettura del foglio (con migliaia di righe ogni
   * lettura costa secondi). Scrive solo le colonne indicate; ID sconosciuti saltati. @returns {number} righe scritte
   */
  updateMany(patches) {
    const list = (Array.isArray(patches) ? patches : []).filter((p) => p && p.id !== undefined);
    if (!list.length) return 0;
    const { values, colByKey } = this._read();
    const rowById = new Map();
    for (let r = 1; r < values.length; r++) {
      const id = cellToString(values[r][colByKey.id]);
      if (id && !rowById.has(id)) rowById.set(id, r);
    }
    let written = 0;
    for (const patch of list) {
      const r = rowById.get(String(patch.id));
      if (r === undefined) continue;
      const fields = stringify(patch);
      const keys = Object.keys(fields).filter((k) => k !== 'id' && colByKey[k] !== undefined);
      this._writeKnown(r + 1, colByKey, fields, keys);
      written += 1;
    }
    return written;
  }

  remove(id) {
    const { values, colByKey } = this._read();
    const r = this._findRowIndex(values, colByKey, id);
    if (r < 0) throw new RepoError('NOT_FOUND', 'Libro non trovato');
    this.sheet.deleteRow(r + 1);
  }
}

function stringify(book) {
  const out = {};
  for (const [k] of FIELDS) if (book[k] !== undefined && book[k] !== null) out[k] = String(book[k]);
  return out;
}
