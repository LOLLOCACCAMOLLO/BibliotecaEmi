import { SheetRepo, RepoError } from '../../backend/src/sheet-repo.js';
import { FIELDS } from '../../shared/fields.js';
import { FakeSheet } from './fake-sheet.js';

const HEADERS = FIELDS.map(([, h]) => h);
const deps = { newId: () => 'new-id', today: () => '2026-12-01' };
const genres = () => new FakeSheet([['Romanzo'], [''], ['Saggio']]);

function sheetWith(headers, rows = []) {
  return new FakeSheet([headers, ...rows]);
}

test('list() con colonne riordinate e una colonna extra "Note"', () => {
  const headers = ['Note', 'Autore', 'ID', 'Titolo e sottotitolo', ...HEADERS.filter((h) => !['Autore', 'ID', 'Titolo e sottotitolo'].includes(h))];
  const row = headers.map((h) => ({ Note: 'prestato', Autore: 'Eco', ID: 'a1', 'Titolo e sottotitolo': 'Il nome della rosa' })[h] ?? '');
  const repo = new SheetRepo(sheetWith(headers, [row]), genres(), deps);
  const [b] = repo.list();
  expect(b).toMatchObject({ id: 'a1', author: 'Eco', title: 'Il nome della rosa' });
  expect(b).not.toHaveProperty('Note');
});

test('list() salta le righe completamente vuote', () => {
  const blank = HEADERS.map(() => '');
  const row = HEADERS.map((h) => (h === 'ID' ? 'x' : ''));
  const repo = new SheetRepo(sheetWith(HEADERS, [blank, row, blank]), genres(), deps);
  expect(repo.list()).toHaveLength(1);
});

test('list() converte ISBN e anno numerici in stringhe', () => {
  const row = HEADERS.map((h) => ({ ID: 'x', ISBN: 9788845292613, Anno: 1958 })[h] ?? '');
  const [b] = new SheetRepo(sheetWith(HEADERS, [row]), genres(), deps).list();
  expect(b.isbn).toBe('9788845292613');
  expect(b.year).toBe('1958');
});

test('list() converte le date in ISO YYYY-MM-DD', () => {
  const row = HEADERS.map((h) => ({ ID: 'x', 'Data di inserimento': new Date(Date.UTC(2026, 11, 1, 12)) })[h] ?? '');
  const [b] = new SheetRepo(sheetWith(HEADERS, [row]), genres(), deps).list();
  expect(b.addedAt).toBe('2026-12-01');
});

test('insert() preserva le colonne extra e scrive ISBN con formato testo', () => {
  const headers = [...HEADERS, 'Note'];
  const sheet = sheetWith(headers);
  const repo = new SheetRepo(sheet, genres(), deps);
  const saved = repo.insert({ title: 'Il nome della rosa', isbn: '9788845292613' });
  expect(saved).toMatchObject({ id: 'new-id', addedAt: '2026-12-01', title: 'Il nome della rosa' });
  const written = sheet.rows[1];
  expect(written[headers.indexOf('Note')] ?? '').toBe(''); // colonna extra non toccata
  expect(written[headers.indexOf('ISBN')]).toBe('9788845292613');
  expect(sheet.formats).toContainEqual({ row: 2, col: headers.indexOf('ISBN') + 1, format: '@' });
});

test('due insert su un foglio vuoto: le intestazioni restano, i libri vanno in riga 2 e 3', () => {
  const sheet = sheetWith(HEADERS);
  const repo = new SheetRepo(sheet, genres(), deps);
  repo.insert({ title: 'Primo' }, { id: 'p1' });
  repo.insert({ title: 'Secondo' }, { id: 'p2' });
  expect(sheet.rows[0]).toEqual(HEADERS);
  expect(repo.list().map((b) => b.title)).toEqual(['Primo', 'Secondo']);
});

test('insert(): Dewey, Edizione e Collana restano testo esatto (020, 853.910)', () => {
  const sheet = sheetWith(HEADERS);
  const repo = new SheetRepo(sheet, genres(), deps);
  repo.insert({ title: 'T', dewey: '020', edition: '2', series: '100' });
  repo.insert({ title: 'U', dewey: '853.910' });
  const [a, b] = repo.list();
  expect(a.dewey).toBe('020');
  expect(a.edition).toBe('2');
  expect(a.series).toBe('100');
  expect(b.dewey).toBe('853.910');
});

test('list() assegna e scrive un ID alle righe aggiunte a mano senza ID', () => {
  const row = HEADERS.map((h) => (h === 'Titolo e sottotitolo' ? 'Libro a mano' : ''));
  const sheet = sheetWith(HEADERS, [row]);
  let n = 0;
  const repo = new SheetRepo(sheet, genres(), { ...deps, newId: () => `gen-${++n}` });
  expect(repo.list()[0].id).toBe('gen-1');
  expect(sheet.rows[1][HEADERS.indexOf('ID')]).toBe('gen-1');
  expect(repo.list()[0].id).toBe('gen-1'); // stabile alla lettura successiva
});

test('insert() con un ID già presente non crea doppioni (salvataggio ripetuto)', () => {
  const sheet = sheetWith(HEADERS);
  const repo = new SheetRepo(sheet, genres(), deps);
  const a = repo.insert({ title: 'T' }, { id: 'client-1' });
  const b = repo.insert({ title: 'T' }, { id: 'client-1' });
  expect(a.id).toBe('client-1');
  expect(b.id).toBe('client-1');
  expect(repo.list()).toHaveLength(1);
});

test('update(): Dewey resta testo esatto', () => {
  const sheet = sheetWith(HEADERS, [HEADERS.map((h) => (h === 'ID' ? 'a' : ''))]);
  const repo = new SheetRepo(sheet, genres(), deps);
  repo.update({ id: 'a', dewey: '082.1' });
  expect(repo.list()[0].dewey).toBe('082.1');
});

test('update() non riscrive le colonne extra (le formule del manutentore restano)', () => {
  const headers = [...HEADERS, 'Link'];
  const linkCol = headers.length;
  const row = headers.map((h) => (h === 'ID' ? 'a' : ''));
  const sheet = new FakeSheet([headers, row], { formulas: { [`2,${linkCol}`]: '=HYPERLINK("x")' } });
  new SheetRepo(sheet, genres(), deps).update({ id: 'a', title: 'Nuovo' });
  expect(sheet.writes.some((w) => w.col === linkCol)).toBe(false);
  expect(sheet.formulas[`2,${linkCol}`]).toBe('=HYPERLINK("x")');
});

test('update() modifica solo la riga con lo stesso ID e non tocca la colonna "Note"', () => {
  const headers = [...HEADERS, 'Note'];
  const mk = (id, title, note) => headers.map((h) => ({ ID: id, 'Titolo e sottotitolo': title, Note: note })[h] ?? '');
  const sheet = sheetWith(headers, [mk('a', 'A', 'nota A'), mk('b', 'B', 'nota B')]);
  const repo = new SheetRepo(sheet, genres(), deps);
  repo.update({ id: 'b', title: 'B2', addedAt: '2026-01-01' });
  expect(sheet.rows[1][headers.indexOf('Titolo e sottotitolo')]).toBe('A');
  expect(sheet.rows[2][headers.indexOf('Titolo e sottotitolo')]).toBe('B2');
  expect(sheet.rows[2][headers.indexOf('Note')]).toBe('nota B');
});

test('update() di un ID inesistente → NOT_FOUND', () => {
  const repo = new SheetRepo(sheetWith(HEADERS), genres(), deps);
  expect(() => repo.update({ id: 'zzz' })).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
});

test('remove() elimina la riga giusta', () => {
  const mk = (id) => HEADERS.map((h) => (h === 'ID' ? id : ''));
  const sheet = sheetWith(HEADERS, [mk('a'), mk('b'), mk('c')]);
  new SheetRepo(sheet, genres(), deps).remove('b');
  expect(sheet.rows.map((r) => r[0])).toEqual(['ID', 'a', 'c']);
});

test("remove('inesistente') lancia RepoError NOT_FOUND", () => {
  const repo = new SheetRepo(sheetWith(HEADERS), genres(), deps);
  let err;
  try { repo.remove('inesistente'); } catch (e) { err = e; }
  expect(err).toBeInstanceOf(RepoError);
  expect(err.code).toBe('NOT_FOUND');
});

test('intestazione obbligatoria mancante → BAD_SHEET', () => {
  const repo = new SheetRepo(sheetWith(HEADERS.filter((h) => h !== 'ID')), genres(), deps);
  expect(() => repo.list()).toThrow(expect.objectContaining({ code: 'BAD_SHEET' }));
});

test('genres() legge la colonna A saltando i vuoti', () => {
  expect(new SheetRepo(sheetWith(HEADERS), genres(), deps).genres()).toEqual(['Romanzo', 'Saggio']);
});

describe('scheda Dewey', () => {
  test('deweyNames legge codici numerici come testo e salta le righe vuote', () => {
    const dewey = new FakeSheet([[800, 'Letteratura'], ['', ''], ['020', 'Biblioteconomia'], [853.9, 'Narrativa 1900-']]);
    const repo = new SheetRepo(sheetWith(HEADERS), genres(), deps, dewey);
    expect(repo.deweyNames()).toEqual({ 800: 'Letteratura', '020': 'Biblioteconomia', 853.9: 'Narrativa 1900-' });
  });
  test('addDeweyNames aggiunge solo i codici assenti, come testo, senza toccare i nomi corretti a mano', () => {
    const dewey = new FakeSheet([['850', 'Letterature italiane (corretto a mano)']]);
    const repo = new SheetRepo(sheetWith(HEADERS), genres(), deps, dewey);
    expect(repo.addDeweyNames({ 850: 'Altro nome', '020': 'Biblioteconomia' })).toBe(1);
    expect(repo.deweyNames()).toEqual({ 850: 'Letterature italiane (corretto a mano)', '020': 'Biblioteconomia' });
  });
  test('senza scheda Dewey: dizionario vuoto, nessuna scrittura', () => {
    const repo = new SheetRepo(sheetWith(HEADERS), genres(), deps);
    expect(repo.deweyNames()).toEqual({});
    expect(repo.addDeweyNames({ 800: 'x' })).toBe(0);
  });
});

describe('scheda Dewey: scrittura in blocco e codici senza nome', () => {
  test('addDeweyNames scrive tutte le righe nuove con UNA setValues e nomi come testo', () => {
    const dewey = new FakeSheet([['800', 'Letteratura']]);
    const repo = new SheetRepo(sheetWith(HEADERS), genres(), deps, dewey);
    repo.addDeweyNames({ 850: 'Letterature italiane', 853: '1945-1999' });
    expect(dewey.setValuesCalls).toBe(1);
    expect(dewey.cellFormats.get('3,2')).toBe('@'); // anche i nomi come testo
    expect(repo.deweyNames()[853]).toBe('1945-1999');
  });
  test('i codici "?" non compaiono tra i nomi ma risultano già chiesti', () => {
    const dewey = new FakeSheet([['800', 'Letteratura'], ['853.91', '?']]);
    const repo = new SheetRepo(sheetWith(HEADERS), genres(), deps, dewey);
    expect(repo.deweyNames()).toEqual({ 800: 'Letteratura' });
    expect([...repo.deweyKnownCodes()].sort()).toEqual(['800', '853.91']);
  });
});

describe('colonna facoltativa Colore dorso', () => {
  test('senza colonna: nessun errore, spineColor vuoto, setSpineColors non scrive', () => {
    const row = HEADERS.map((h) => (h === 'ID' ? 'a' : ''));
    const sheet = sheetWith(HEADERS, [row]);
    const repo = new SheetRepo(sheet, genres(), deps);
    expect(repo.list()[0].spineColor).toBe('');
    expect(repo.setSpineColors({ a: '#aabbcc' })).toBe(0);
  });
  test('con colonna: legge e scrive solo colori validi', () => {
    const headers = [...HEADERS, 'Colore dorso'];
    const mk = (id, c) => headers.map((h) => (h === 'ID' ? id : h === 'Colore dorso' ? c : ''));
    const sheet = sheetWith(headers, [mk('a', '#112233'), mk('b', ''), mk('c', '')]);
    const repo = new SheetRepo(sheet, genres(), deps);
    expect(repo.list()[0].spineColor).toBe('#112233');
    expect(repo.setSpineColors({ b: '#AABBCC', c: 'rosso', zz: '#000000' })).toBe(1);
    expect(repo.list().find((x) => x.id === 'b').spineColor).toBe('#aabbcc');
    expect(repo.list().find((x) => x.id === 'c').spineColor).toBe('');
  });
  test('una copertina nuova azzera il colore della vecchia; le altre modifiche no', () => {
    const headers = [...HEADERS, 'Colore dorso'];
    const row = headers.map((h) => ({ ID: 'a', Copertina: 'https://vecchia', 'Colore dorso': '#112233' }[h] ?? ''));
    const repo = new SheetRepo(sheetWith(headers, [row]), genres(), deps);
    expect(repo.update({ id: 'a', title: 'T', cover: 'https://vecchia' }).spineColor).toBe('#112233');
    expect(repo.update({ id: 'a', cover: 'https://nuova' }).spineColor).toBe('');
    expect(repo.list()[0].spineColor).toBe('');
  });
});

describe('updateMany: tanti libri con UNA lettura del foglio', () => {
  const mk = (id, title, pages = '') => HEADERS.map((h) => ({ ID: id, 'Titolo e sottotitolo': title, 'Numero pagine': pages })[h] ?? '');

  test('una sola lettura, scrive solo le colonne indicate, salta gli ID sconosciuti', () => {
    const sheet = sheetWith(HEADERS, [mk('a', 'A'), mk('b', 'B'), mk('c', 'C')]);
    const repo = new SheetRepo(sheet, genres(), deps);
    sheet.reads = 0;
    sheet.writes = [];
    const n = repo.updateMany([{ id: 'a', pages: '341', series: 'Adelphi' }, { id: 'zz', title: 'X' }, { id: 'c', title: 'C2' }]);
    expect(n).toBe(2);
    expect(sheet.reads).toBe(1);
    const col = (h) => HEADERS.indexOf(h) + 1;
    const key = (w) => `${w.row},${w.col}`;
    expect(sheet.writes.map(key).sort()).toEqual([
      { row: 2, col: col('Numero pagine') }, { row: 2, col: col('Collana') }, { row: 4, col: col('Titolo e sottotitolo') },
    ].map(key).sort());
    expect(sheet.rows[1][HEADERS.indexOf('Numero pagine')]).toBe(341);
    expect(sheet.rows[3][HEADERS.indexOf('Titolo e sottotitolo')]).toBe('C2');
  });

  test('l\'ID non si cambia; la Dewey resta testo', () => {
    const sheet = sheetWith(HEADERS, [mk('a', 'A')]);
    new SheetRepo(sheet, genres(), deps).updateMany([{ id: 'a', dewey: '020', newIdField: 'x' }]);
    expect(sheet.rows[1][HEADERS.indexOf('Classificazione Dewey')]).toBe('020');
    expect(sheet.rows[1][HEADERS.indexOf('ID')]).toBe('a');
  });

  test('lista vuota → nessuna lettura', () => {
    const sheet = sheetWith(HEADERS, [mk('a', 'A')]);
    const repo = new SheetRepo(sheet, genres(), deps);
    sheet.reads = 0;
    expect(repo.updateMany([])).toBe(0);
    expect(sheet.reads).toBe(0);
  });
});

describe('scheda "Controlli": libri già cercati su SBN o chiesti all\'AI', () => {
  const repoWith = (checksRows) => {
    const checks = new FakeSheet(checksRows);
    return { repo: new SheetRepo(sheetWith(HEADERS), genres(), deps, null, checks), checks };
  };

  test('checks() legge ID → {sbn, ai}; scheda vuota o assente → nessun controllo', () => {
    const { repo } = repoWith([['ID', 'SBN', 'AI'], ['a', '2026-12-10', ''], ['b', '', '2026-12-10']]);
    const c = repo.checks();
    expect(c.get('a')).toEqual({ sbn: true, ai: false });
    expect(c.get('b')).toEqual({ sbn: false, ai: true });
    expect(new SheetRepo(sheetWith(HEADERS), genres(), deps).checks().size).toBe(0);
  });

  test('markChecks: intestazioni se manca, aggiorna le righe esistenti, aggiunge le nuove in un\'unica scrittura', () => {
    const { repo, checks } = repoWith([['ID', 'SBN', 'AI'], ['a', '', '2026-12-09']]);
    checks.setValuesCalls = 0;
    repo.markChecks({ sbn: ['a', 'n1'], ai: ['n1', 'n2'] });
    expect(checks.rows).toEqual([
      ['ID', 'SBN', 'AI'], ['a', '2026-12-01', '2026-12-09'], ['n1', '2026-12-01', '2026-12-01'], ['n2', '', '2026-12-01'],
    ]);
    expect(checks.setValuesCalls).toBe(1);
    const { repo: r2, checks: empty } = repoWith([]);
    r2.markChecks({ sbn: ['x'], ai: [] });
    expect(empty.rows).toEqual([['ID', 'SBN', 'AI'], ['x', '2026-12-01', '']]);
  });
});
