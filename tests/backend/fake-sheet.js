// Finto Sheet di Apps Script, in memoria, per i test.
// Come il vero Sheets: le stringhe che sembrano numeri diventano numeri, a meno che la cella
// sia formattata come testo ('@'). Tiene traccia di formule e scritture.
const NUMERIC = /^-?\d+(\.\d+)?$/;

export class FakeSheet {
  constructor(rows, { formulas = {} } = {}) {
    this.rows = rows.map((r) => [...r]);
    this.cellFormats = new Map(); // "r,c" → formato
    this.formats = []; // {row, col, format}
    this.formulas = { ...formulas }; // "r,c" → formula (es. "=HYPERLINK(...)")
    this.writes = []; // {row, col}
    this.setValuesCalls = 0;
    this.reads = 0; // letture complete (getDataRange().getValues())
  }
  _width() {
    return Math.max(0, ...this.rows.map((r) => r.length));
  }
  _coerce(row, col, v) {
    if (typeof v === 'string' && NUMERIC.test(v) && this.cellFormats.get(`${row},${col}`) !== '@') return Number(v);
    return v;
  }
  /** Come Sheets: l'ultima riga che contiene almeno un valore (le righe vuote in fondo non contano). */
  getLastRow() {
    for (let r = this.rows.length; r >= 1; r--) {
      if (this.rows[r - 1].some((v) => v !== '' && v !== null && v !== undefined)) return r;
    }
    return 0;
  }
  getDataRange() {
    const w = this._width();
    return { getValues: () => (this.reads += 1) && this.rows.map((r) => Array.from({ length: w }, (_, i) => (r[i] === undefined ? '' : r[i]))) };
  }
  appendRow(arr) {
    // Come Sheets: una riga tutta vuota non viene aggiunta.
    if (arr.every((v) => v === '' || v === null || v === undefined)) return;
    const row = this.getLastRow() + 1;
    this.rows.length = row - 1;
    this.rows.push(arr.map((v, i) => this._coerce(row, i + 1, v)));
  }
  getRange(row, col, nr = 1, nc = 1) {
    const sheet = this;
    return {
      setValues(values) {
        sheet.setValuesCalls += 1;
        for (let r = 0; r < nr; r++) {
          const target = sheet.rows[row - 1 + r] ?? (sheet.rows[row - 1 + r] = []);
          for (let c = 0; c < nc; c++) {
            const R = row + r, C = col + c;
            target[C - 1] = sheet._coerce(R, C, values[r][c]);
            delete sheet.formulas[`${R},${C}`]; // scrivere un valore cancella la formula
            sheet.writes.push({ row: R, col: C });
          }
        }
        return this;
      },
      setNumberFormat(format) {
        for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) sheet.cellFormats.set(`${row + r},${col + c}`, format);
        sheet.formats.push({ row, col, format });
        return this;
      },
    };
  }
  deleteRow(row) {
    this.rows.splice(row - 1, 1);
  }
}
