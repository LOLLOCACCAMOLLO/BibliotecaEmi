import { handle } from '../../backend/src/router.js';
import { RepoError } from '../../backend/src/sheet-repo.js';
import { emptyBook } from '../../shared/fields.js';

const aiOk = (obj) => ({ status: 200, body: JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(obj) }] }) });
const googleOk = { status: 200, body: JSON.stringify({ totalItems: 1, items: [{ volumeInfo: { title: 'Il nome della rosa', authors: ['Umberto Eco'], publisher: 'Bompiani' } }] }) };
const notFound = { status: 404, body: '' };

function makeDeps(over = {}) {
  const calls = { fetchAll: [], insert: [], update: [], remove: [], saveCover: [] };
  const deps = {
    config: { secret: 'S3CRET', apiKey: 'sk', modelVision: 'claude-sonnet-5-5', modelText: 'claude-haiku-5-5', googleBooksKey: 'K' },
    repo: {
      list: () => [{ id: '1', title: 'A' }],
      genres: () => ['Romanzo', 'Saggio'],
      insert: (b) => { calls.insert.push(b); return { ...b, id: 'new' }; },
      update: (b) => { calls.update.push(b); return b; },
      remove: (id) => { calls.remove.push(id); if (id === 'x') throw new RepoError('NOT_FOUND', 'Libro non trovato'); },
    },
    http: { fetchAll: (reqs) => { calls.fetchAll.push(reqs); return reqs.map(() => notFound); } },
    drive: { saveCover: (b64) => { calls.saveCover.push(b64); return 'https://drive.google.com/thumbnail?id=F&sz=w400'; } },
    ...over,
  };
  return { deps, calls };
}

const req = (action, payload = {}, secret = 'S3CRET') => ({ secret, action, payload });
const draftWith = (book, status) => ({ book: { ...emptyBook(), ...book }, status });

test('codice segreto errato o mancante → UNAUTHORIZED senza toccare repo', () => {
  const { deps } = makeDeps({ repo: { list: () => { throw new Error('non dovrebbe'); } } });
  expect(handle(req('catalog', {}, 'no'), deps)).toEqual({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Codice segreto non valido' } });
  expect(handle({ action: 'catalog' }, deps).error.code).toBe('UNAUTHORIZED');
});

test('secret vuoto in configurazione → UNAUTHORIZED anche con secret vuoto', () => {
  const { deps } = makeDeps();
  deps.config.secret = '';
  expect(handle(req('catalog', {}, ''), deps).error.code).toBe('UNAUTHORIZED');
});

test('azione sconosciuta → BAD_REQUEST', () => {
  const { deps } = makeDeps();
  expect(handle(req('boh'), deps).error.code).toBe('BAD_REQUEST');
});

test('catalog → books e genres', () => {
  const { deps } = makeDeps();
  expect(handle(req('catalog'), deps)).toEqual({ ok: true, data: { books: [{ id: '1', title: 'A' }], genres: ['Romanzo', 'Saggio'], dewey: {}, version: null } });
});

test('lookupIsbn con ISBN non valido → BAD_REQUEST con messaggio', () => {
  const { deps, calls } = makeDeps();
  expect(handle(req('lookupIsbn', { isbn: '9771120501004' }), deps).error)
    .toEqual({ code: 'BAD_REQUEST', message: 'Questo codice non è un ISBN' });
  expect(calls.fetchAll).toHaveLength(0);
});

test('lookupIsbn valido → una sola fetchAll con 3 richieste, Draft con ISBN', () => {
  const { deps, calls } = makeDeps({ http: { fetchAll: (reqs) => { calls.fetchAll.push(reqs); return [googleOk, notFound, notFound]; } } });
  const res = handle(req('lookupIsbn', { isbn: '978-88-452-9261-3' }), deps);
  expect(calls.fetchAll).toHaveLength(1);
  expect(calls.fetchAll[0]).toHaveLength(3);
  expect(res.ok).toBe(true);
  expect(res.data.book.source.startsWith('ISBN')).toBe(true);
  expect(res.data.book.isbn).toBe('9788845292613');
  expect(res.data.status.isbn).toBe('archive');
  expect(res.data.book.title).toBe('Il nome della rosa');
});

test('lookupIsbn senza risultati → Draft tutto missing ma con ISBN', () => {
  const { deps } = makeDeps();
  const res = handle(req('lookupIsbn', { isbn: '9788845292613' }), deps);
  expect(res.data.book.isbn).toBe('9788845292613');
  expect(res.data.status.title).toBe('missing');
});

test('identifyCover con Claude 429 → AI_UNAVAILABLE con messaggio', () => {
  const { deps } = makeDeps({ http: { fetchAll: (reqs) => reqs.map(() => ({ status: 429, body: '{}' })) } });
  expect(handle(req('identifyCover', { imageBase64: 'AAA' }), deps).error).toEqual({
    code: 'AI_UNAVAILABLE', message: 'Riconoscimento non disponibile: usa il codice o inserisci a mano',
  });
});

test('identifyCover senza chiave AI → AI_UNAVAILABLE senza chiamate', () => {
  const { deps, calls } = makeDeps();
  deps.config.apiKey = '';
  expect(handle(req('identifyCover', { imageBase64: 'AAA' }), deps).error.code).toBe('AI_UNAVAILABLE');
  expect(calls.fetchAll).toHaveLength(0);
});

test('identifyCover ok → titolo, autore, editore', () => {
  const { deps } = makeDeps({ http: { fetchAll: () => [aiOk({ title: 'Il Gattopardo', author: 'Tomasi', publisher: 'Feltrinelli' })] } });
  expect(handle(req('identifyCover', { imageBase64: 'AAA' }), deps)).toEqual({
    ok: true, data: { title: 'Il Gattopardo', author: 'Tomasi', publisher: 'Feltrinelli' },
  });
});

test('lookupTitle senza risultati negli archivi → titolo/autore/editore dalla copertina come "ai"', () => {
  const { deps } = makeDeps();
  const res = handle(req('lookupTitle', { title: 'Libro raro', author: 'Autore Raro', publisher: 'Editore' }), deps);
  expect(res.data.book).toMatchObject({ title: 'Libro raro', author: 'Autore Raro', publisher: 'Editore' });
  expect(res.data.status.title).toBe('ai');
  expect(res.data.book.source.startsWith('Copertina')).toBe(true);
});

test('lookupTitle senza titolo → BAD_REQUEST', () => {
  const { deps } = makeDeps();
  expect(handle(req('lookupTitle', { title: '' }), deps).error.code).toBe('BAD_REQUEST');
});

test('enrich: trama fallisce, classificazione riesce, in un solo fetchAll', () => {
  const { deps, calls } = makeDeps({
    http: { fetchAll: (reqs) => { calls.fetchAll.push(reqs); return [{ status: 500, body: '' }, aiOk({ dewey: '853.914', genre: 'Romanzo' })]; } },
  });
  const draft = draftWith({ title: 'T' }, { title: 'archive', plot: 'missing', dewey: 'missing', genre: 'missing' });
  const res = handle(req('enrich', { draft, genres: ['Romanzo'] }), deps);
  expect(calls.fetchAll).toHaveLength(1);
  expect(calls.fetchAll[0]).toHaveLength(2);
  expect(res.ok).toBe(true);
  expect(res.data.status.plot).toBe('missing');
  expect(res.data.status.dewey).toBe('ai');
  expect(res.data.book.dewey).toBe('853.914');
  expect(res.data.book.genre).toBe('Romanzo');
});

test('enrich: la trama AI sostituisce la descrizione grezza', () => {
  const { deps } = makeDeps({ http: { fetchAll: (reqs) => reqs.map(() => aiOk({ plot: 'Breve trama.' })) } });
  const draft = draftWith({ title: 'T', plot: 'Descrizione lunghissima', dewey: '853', genre: 'Romanzo' },
    { title: 'archive', plot: 'archive', dewey: 'archive', genre: 'archive' });
  const res = handle(req('enrich', { draft, genres: ['Romanzo'] }), deps);
  expect(res.data.book.plot).toBe('Breve trama.');
  expect(res.data.status.plot).toBe('ai');
  expect(res.data.book.dewey).toBe('853'); // dato d'archivio non toccato
});

test('enrich: se la trama AI fallisce, la descrizione grezza viene accorciata a 300 caratteri', () => {
  const { deps } = makeDeps({ http: { fetchAll: (reqs) => reqs.map(() => ({ status: 500, body: '' })) } });
  const draft = draftWith({ title: 'T', plot: 'x '.repeat(400) }, { title: 'archive', plot: 'archive', dewey: 'missing', genre: 'missing' });
  const res = handle(req('enrich', { draft, genres: [] }), deps);
  expect(res.data.book.plot.length).toBeLessThanOrEqual(300);
  expect(res.data.status.plot).toBe('archive');
});

test('enrich senza chiave AI → draft invariato', () => {
  const { deps, calls } = makeDeps();
  deps.config.apiKey = '';
  const draft = draftWith({ title: 'T' }, { title: 'archive', plot: 'missing' });
  expect(handle(req('enrich', { draft, genres: [] }), deps)).toEqual({ ok: true, data: draft });
  expect(calls.fetchAll).toHaveLength(0);
});

test('save senza id → insert, suggested convertito in intestazioni', () => {
  const { deps, calls } = makeDeps();
  const res = handle(req('save', { book: { title: 'T' }, suggested: ['dewey', 'genre'] }), deps);
  expect(calls.insert[0].suggested).toBe('Classificazione Dewey, Genere');
  expect(res).toEqual({ ok: true, data: { book: expect.objectContaining({ id: 'new' }) } });
});

test('save senza id passa newId del telefono a insert (salvataggio ripetibile)', () => {
  const { deps } = makeDeps();
  const seen = [];
  deps.repo.insert = (b, opts) => { seen.push(opts); return { ...b, id: opts.id }; };
  const res = handle(req('save', { book: { title: 'T' }, suggested: [], newId: 'client-uuid' }), deps);
  expect(seen[0]).toEqual({ id: 'client-uuid' });
  expect(res.data.book.id).toBe('client-uuid');
});

test('identifyCover con titolo illeggibile → messaggio diverso da "AI non disponibile"', () => {
  const { deps } = makeDeps({ http: { fetchAll: () => [aiOk({ title: '', author: '', publisher: '' })] } });
  expect(handle(req('identifyCover', { imageBase64: 'AAA' }), deps).error).toEqual({
    code: 'UNREADABLE', message: 'Non riesco a leggere il titolo: avvicina il libro o usa il codice',
  });
});

test('save con id → update', () => {
  const { deps, calls } = makeDeps();
  handle(req('save', { book: { id: '1', title: 'T' }, suggested: [] }), deps);
  expect(calls.update).toHaveLength(1);
  expect(calls.insert).toHaveLength(0);
});

test('save con copertina catturata e cover vuota → saveCover', () => {
  const { deps, calls } = makeDeps();
  handle(req('save', { book: { title: 'T', cover: '' }, suggested: [], coverImageBase64: 'JPEG' }), deps);
  expect(calls.saveCover).toEqual(['JPEG']);
  expect(calls.insert[0].cover).toBe('https://drive.google.com/thumbnail?id=F&sz=w400');
});

test('save con cover già presente non salva su Drive', () => {
  const { deps, calls } = makeDeps();
  handle(req('save', { book: { title: 'T', cover: 'https://x/y.jpg' }, suggested: [], coverImageBase64: 'JPEG' }), deps);
  expect(calls.saveCover).toHaveLength(0);
});

test('save normalizza un ISBN valido', () => {
  const { deps, calls } = makeDeps();
  handle(req('save', { book: { title: 'T', isbn: '88-452-9261-4' }, suggested: [] }), deps);
  expect(calls.insert[0].isbn).toBe('9788845292613');
});

test('remove di un ID inesistente → NOT_FOUND', () => {
  const { deps } = makeDeps();
  expect(handle(req('remove', { id: 'x' }), deps).error.code).toBe('NOT_FOUND');
  expect(handle(req('remove', { id: 'ok' }), deps)).toEqual({ ok: true, data: {} });
});

test('eccezione imprevista → INTERNAL senza stack trace', () => {
  const { deps } = makeDeps({ repo: { list: () => { throw new Error('boom at line 42'); }, genres: () => [] } });
  expect(handle(req('catalog'), deps)).toEqual({ ok: false, error: { code: 'INTERNAL', message: 'Errore interno: riprova più tardi' } });
});

test('foglio con colonne mancanti → INTERNAL con il messaggio per il manutentore', () => {
  const { deps } = makeDeps({ repo: { list: () => { throw new RepoError('BAD_SHEET', 'Colonne mancanti nel foglio: ID'); }, genres: () => [] } });
  expect(handle(req('catalog'), deps).error).toEqual({ code: 'INTERNAL', message: 'Colonne mancanti nel foglio: ID' });
});

describe('Dewey nel servizio', () => {
  function deweyDeps(over = {}) {
    const { deps, calls } = makeDeps(over);
    calls.added = [];
    deps.repo.deweyNames = () => ({ 800: 'Letteratura' });
    deps.repo.addDeweyNames = (m) => { calls.added.push(m); return Object.keys(m).length; };
    return { deps, calls };
  }
  const namesOk = (pairs) => aiOk({ names: pairs.map(([code, name]) => ({ code, name })) });

  test('catalog include il dizionario dewey', () => {
    const { deps } = deweyDeps();
    expect(handle(req('catalog'), deps).data.dewey).toEqual({ 800: 'Letteratura' });
  });

  test('save non aspetta l\'AI dei nomi Dewey (nessuna chiamata)', () => {
    const { deps, calls } = deweyDeps();
    expect(handle(req('save', { book: { title: 'T', dewey: '853' }, suggested: [] }), deps).ok).toBe(true);
    expect(calls.fetchAll).toHaveLength(0);
    expect(calls.insert).toHaveLength(1);
  });

  test('fillDewey con codes: chiede solo i livelli mai chiesti di quei codici', () => {
    const { deps, calls } = deweyDeps({ http: { fetchAll: (reqs) => { calls.fetchAll.push(reqs); return [namesOk([['850', 'Letterature italiane'], ['853', 'Narrativa italiana']])]; } } });
    deps.repo.deweyKnownCodes = () => new Set(['800']);
    const res = handle(req('fillDewey', { codes: ['853'] }), deps);
    expect(JSON.parse(calls.fetchAll[0][0].payload).messages[0].content[0].text.split('Codici:')[1].trim()).toBe('850, 853');
    expect(res.data).toEqual({ added: 2, remaining: 0 });
  });

  test('codici che l\'AI non sa nominare: segnati "?" e mai richiesti di nuovo', () => {
    const { deps, calls } = deweyDeps({ http: { fetchAll: (reqs) => { calls.fetchAll.push(reqs); return [namesOk([['850', 'Letterature italiane']])]; } } });
    deps.repo.deweyKnownCodes = () => new Set(['800']);
    handle(req('fillDewey', { codes: ['853'] }), deps);
    expect(calls.added[0]).toEqual({ 850: 'Letterature italiane', 853: '?' });
  });

  test('fillDewey senza chiave AI: nessuna chiamata', () => {
    const { deps, calls } = deweyDeps();
    deps.repo.deweyKnownCodes = () => new Set();
    deps.config.apiKey = '';
    expect(handle(req('fillDewey', { codes: ['853'] }), deps).data).toEqual({ added: 0, remaining: 0 });
    expect(calls.fetchAll).toHaveLength(0);
  });

  test('fillDewey su tutto il catalogo: blocchi da 20 codici', () => {
    const { deps, calls } = deweyDeps({
      http: { fetchAll: (reqs) => { calls.fetchAll.push(reqs); const asked = JSON.parse(reqs[0].payload).messages[0].content[0].text.split('Codici:')[1].split(',').map((c) => c.trim()); return [namesOk(asked.map((c) => [c, 'Nome ' + c]))]; } },
    });
    deps.repo.list = () => Array.from({ length: 120 }, (_, i) => ({ id: String(i), title: 'x', dewey: String(100 + i) }));
    deps.repo.deweyKnownCodes = () => new Set();
    const res = handle(req('fillDewey'), deps);
    expect(calls.fetchAll).toHaveLength(1);
    expect(res.data).toEqual({ added: 20, remaining: 100 });
  });

  test('enrich: i nomi Dewey partono INSIEME alle altre richieste AI (un solo fetchAll)', () => {
    const { deps, calls } = deweyDeps({
      http: { fetchAll: (reqs) => { calls.fetchAll.push(reqs); return reqs.map((r) => (JSON.parse(r.payload).messages[0].content[0].text.includes('Codici:') ? namesOk([['850', 'Letterature italiane'], ['853', 'Narrativa italiana']]) : aiOk({ plot: 'P' }))); } },
    });
    let dict = { 800: 'Letteratura' };
    deps.repo.deweyNames = () => dict;
    deps.repo.deweyKnownCodes = () => new Set(Object.keys(dict));
    deps.repo.addDeweyNames = (m) => { dict = { ...dict, ...m }; return Object.keys(m).length; };
    const draft = { book: { ...emptyBook(), title: 'T', dewey: '853', genre: 'Romanzo' }, status: { title: 'archive', dewey: 'archive', genre: 'archive', plot: 'missing' } };
    const res = handle(req('enrich', { draft, genres: ['Romanzo'] }), deps);
    expect(calls.fetchAll).toHaveLength(1);
    expect(calls.fetchAll[0]).toHaveLength(2);
    expect(res.data.deweyNames).toEqual({ 800: 'Letteratura', 850: 'Letterature italiane', 853: 'Narrativa italiana' });
    expect(res.data.book.plot).toBe('P');
  });
});

describe('diagnosi fonti', () => {
  test('diag: stato di ogni archivio per un ISBN di prova, senza mai esporre la chiave', () => {
    const { deps } = makeDeps({
      http: {
        fetchAll: (reqs) => reqs.map((r) => (r.name === 'google'
          ? { status: 403, body: JSON.stringify({ error: { code: 403, message: 'Requests from this client are blocked. key=K' } }) }
          : r.name === 'openlibrary' ? { status: 200, body: '{}' } : { status: 0, body: '' })),
      },
    });
    const res = handle(req('diag', {}), deps);
    expect(res.ok).toBe(true);
    expect(res.data.googleKey).toBe(true);
    expect(res.data.sources).toEqual([
      { name: 'google', status: 403, found: false, message: 'Requests from this client are blocked. key=…' },
      { name: 'openlibrary', status: 200, found: false, message: '' },
      { name: 'sbn', status: 0, found: false, message: 'nessuna risposta' },
    ]);
    expect(JSON.stringify(res)).not.toContain('key=K');
  });
});

describe('copertine mancanti', () => {
  const gCover = (id) => ({ status: 200, body: JSON.stringify({ totalItems: 1, items: [{ volumeInfo: { title: 'T', imageLinks: { thumbnail: `http://books.google.com/c?id=${id}` } } }] }) });
  const none = { status: 200, body: JSON.stringify({ totalItems: 0 }) };
  function coverDeps(books, answer) {
    const { deps, calls } = makeDeps({ http: { fetchAll: (reqs) => { calls.fetchAll.push(reqs); return reqs.map(answer); } } });
    deps.repo.list = () => books;
    return { deps, calls };
  }
  const isbnOf = (i) => String(9788800000000 + i);

  test('fillCovers: 10 libri per giro, Google e Open Library in un solo fetchAll, aggiorna solo i trovati', () => {
    const books = [
      ...Array.from({ length: 12 }, (_, i) => ({ id: `b${String(i).padStart(2, '0')}`, isbn: isbnOf(i), cover: '' })),
      { id: 'c1', isbn: isbnOf(50), cover: 'https://x/y.jpg' },
      { id: 'n1', isbn: '', cover: '' },
    ];
    const { deps, calls } = coverDeps(books, (r) => (r.name === 'google' && /0000000[0-4]$/.test(r.url.match(/isbn:(\d+)/)[1]) ? gCover(r.url.match(/isbn:(\d+)/)[1]) : none));
    const res = handle(req('fillCovers', {}), deps);
    expect(calls.fetchAll).toHaveLength(1);
    expect(calls.fetchAll[0]).toHaveLength(20);
    expect(calls.update.map((b) => b.id)).toEqual(['b00', 'b01', 'b02', 'b03', 'b04']);
    expect(calls.update[0]).toEqual({ id: 'b00', cover: 'https://books.google.com/c?id=9788800000000' });
    expect(res.data).toEqual({ updated: 5, checked: 10, lastId: 'b09', remaining: 2, skippedNoIsbn: 1 });
  });

  test('fillCovers con after: riprende dal libro successivo', () => {
    const books = Array.from({ length: 12 }, (_, i) => ({ id: `b${String(i).padStart(2, '0')}`, isbn: isbnOf(i), cover: '' }));
    const { deps, calls } = coverDeps(books, () => none);
    const res = handle(req('fillCovers', { after: 'b09' }), deps);
    expect(calls.fetchAll[0]).toHaveLength(4);
    expect(res.data).toEqual({ updated: 0, checked: 2, lastId: 'b11', remaining: 0, skippedNoIsbn: 0 });
  });

  test('fillCovers: Open Library usata se Google non ha la copertina', () => {
    const books = [{ id: 'a', isbn: isbnOf(1), cover: '' }];
    const ol = { status: 200, body: JSON.stringify({ [`ISBN:${isbnOf(1)}`]: { title: 'T', cover: { medium: 'https://covers.openlibrary.org/b/id/1-M.jpg' } } }) };
    const { deps, calls } = coverDeps(books, (r) => (r.name === 'openlibrary' ? ol : none));
    handle(req('fillCovers', {}), deps);
    expect(calls.update[0]).toEqual({ id: 'a', cover: 'https://covers.openlibrary.org/b/id/1-M.jpg' });
  });
});

describe('libreria: immagini e colori', () => {
  test('coverImages: max 8, una sola fetchAll, null per errori, troppo grandi o non immagini', () => {
    const books = Array.from({ length: 10 }, (_, i) => ({ id: `b${i}`, cover: `https://img/${i}.jpg` }));
    const { deps, calls } = makeDeps({
      http: {
        fetchAll: (reqs) => { calls.fetchAll.push(reqs); return reqs.map((r, i) => (i === 1 ? { status: 404, body: '' } : i === 2 ? { status: 200, base64: 'X', contentType: 'image/jpeg', size: 400000 } : i === 3 ? { status: 200, base64: 'H', contentType: 'text/html', size: 10 } : { status: 200, base64: `IMG${i}`, contentType: 'image/jpeg', size: 1000 })); },
      },
    });
    deps.repo.list = () => books;
    const res = handle(req('coverImages', { ids: books.map((b) => b.id) }), deps);
    expect(calls.fetchAll).toHaveLength(1);
    expect(calls.fetchAll[0]).toHaveLength(8);
    expect(calls.fetchAll[0][0]).toEqual({ name: 'cover', url: 'https://img/0.jpg', binary: true, maxBytes: 300000 });
    expect(res.data.images.map((x) => x.data)).toEqual(['IMG0', null, null, null, 'IMG4', 'IMG5', 'IMG6', 'IMG7']);
  });
  test('coverImages: libri senza copertina o sconosciuti → null senza richieste', () => {
    const { deps, calls } = makeDeps();
    deps.repo.list = () => [{ id: 'a', cover: '' }];
    expect(handle(req('coverImages', { ids: ['a', 'zz'] }), deps).data.images).toEqual([{ id: 'a', data: null }, { id: 'zz', data: null }]);
    expect(calls.fetchAll).toHaveLength(0);
  });
  test('saveSpineColors scrive tramite il repository', () => {
    const { deps } = makeDeps();
    deps.repo.setSpineColors = (m) => Object.keys(m).length;
    expect(handle(req('saveSpineColors', { colors: { a: '#112233' } }), deps).data).toEqual({ saved: 1 });
  });
});

describe('scheda completa SBN nella ricerca', () => {
  const sbnBrief = { status: 200, body: JSON.stringify({ briefRecords: [{ codiceIdentificativo: 'IT\\ICCU\\VIA\\1', titolo: 'Titolo', autorePrincipale: 'Rossi, Mario' }] }) };
  const sbnFull = { status: 200, body: JSON.stringify({ descrizioneFisica: '341 p. ; 20 cm', collezione: 'Gli Adelphi ; 429', classificazioneDewey: '891.733 (21.) NARRATIVA' }) };

  test('lookupIsbn: se SBN trova il libro, secondo giro con la scheda completa; i suoi dati entrano nella scheda', () => {
    const calls = [];
    const fetchAll = (reqs) => { calls.push(reqs); return reqs.map((r) => (r.name === 'sbn' ? sbnBrief : r.name === 'sbnfull' ? sbnFull : notFound)); };
    const { deps } = makeDeps({ http: { fetchAll } });
    const res = handle(req('lookupIsbn', { isbn: '9788845292613' }), deps);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual([{ name: 'sbnfull', url: 'https://opac.sbn.it/opacmobilegw/full.json?bid=IT%5CICCU%5CVIA%5C1' }]);
    expect(res.data.book).toMatchObject({ author: 'Rossi, Mario', pages: '341', series: 'Gli Adelphi', dewey: '891.733' });
    expect(res.data.status.dewey).toBe('archive');
    expect(res.data.book.source).toBe('ISBN+SBN');
  });

  test('lookupIsbn: scheda completa in errore → restano i dati brevi, nessun errore', () => {
    const fetchAll = (reqs) => reqs.map((r) => (r.name === 'sbn' ? sbnBrief : r.name === 'sbnfull' ? { status: 500, body: '' } : notFound));
    const { deps } = makeDeps({ http: { fetchAll } });
    const res = handle(req('lookupIsbn', { isbn: '9788845292613' }), deps);
    expect(res.ok).toBe(true);
    expect(res.data.book.title).toBe('Titolo');
    expect(res.data.status.pages).toBe('missing');
  });

  test('lookupIsbn: SBN non trova nulla → nessun secondo giro', () => {
    const { deps, calls } = makeDeps();
    handle(req('lookupIsbn', { isbn: '9788845292613' }), deps);
    expect(calls.fetchAll).toHaveLength(1);
  });
});

describe('fillFromSbn: completa i libri già inseriti', () => {
  const brief = (bid) => ({ status: 200, body: JSON.stringify({ briefRecords: [{ codiceIdentificativo: bid }] }) });
  const full = (o) => ({ status: 200, body: JSON.stringify(o) });
  function sbnDeps(books, byIsbn) {
    const calls = { fetchAll: [], update: [] };
    const { deps } = makeDeps({
      http: {
        fetchAll: (reqs) => {
          calls.fetchAll.push(reqs);
          return reqs.map((r) => {
            const isbn = (r.url.match(/isbn=(\d+)/) ?? [])[1];
            if (r.name === 'sbn') return byIsbn[isbn] ? brief(`B${isbn}`) : { status: 200, body: '{"numFound":0,"briefRecords":[]}' };
            const bidIsbn = decodeURIComponent(r.url.split('bid=')[1]).slice(1);
            return full(byIsbn[bidIsbn]);
          });
        },
      },
    });
    deps.config.apiKey = ''; // qui si prova solo SBN
    deps.repo.list = () => books;
    deps.repo.update = (b) => { calls.update.push(b); return b; };
    return { deps, calls };
  }

  test('riempie solo i campi vuoti o non credibili, ripulisce autore/lingua/Dewey, propone le Dewey AI diverse', () => {
    const books = [
      { id: 'a', title: 'Gogol', isbn: '9788845927614', author: 'Zaccagnini, Guido <1952-2022>', pages: '0', series: '', translator: '', dewey: '204.2', suggested: 'Genere, Classificazione Dewey', source: 'ISBN+GoogleBooks', language: 'ca' },
      { id: 'b', title: 'Senza SBN', isbn: '9780486223605', author: 'Rossi, A <1950- >; B', pages: '312', dewey: '780/.3', source: 'ISBN+OpenLibrary' },
      { id: 'c', title: 'Già completo', isbn: '9788834015186', author: 'La Motte, Diether de', pages: '377', series: 'Adagio', translator: 'X', dewey: '781.25', suggested: '', source: 'ISBN+SBN', language: 'Italiano' },
    ];
    const { deps, calls } = sbnDeps(books, {
      '9788845927614': { descrizioneFisica: '341 p.', collezione: 'Gli Adelphi ; 429', classificazioneDewey: '158.12 (23.) X', nomi: ['[Traduttore]  Landolfi, Tommaso'] },
      '9788834015186': { descrizioneFisica: '400 p.', collezione: 'Altra', classificazioneDewey: '781.3 (21.) X', nomi: [] },
    });
    const res = handle(req('fillFromSbn', {}), deps);
    expect(calls.fetchAll).toHaveLength(2);
    // 'c' è già completo: non si cerca più (con migliaia di libri farebbe migliaia di richieste inutili).
    expect(calls.fetchAll[0].map((r) => r.name)).toEqual(['sbn', 'sbn']);
    expect(calls.fetchAll[1].map((r) => r.name)).toEqual(['sbnfull']);
    expect(calls.update).toEqual([
      { id: 'a', author: 'Zaccagnini, Guido', language: 'Catalano', pages: '341', series: 'Gli Adelphi', translator: 'Tommaso Landolfi', source: 'ISBN+GoogleBooks+SBN' },
      { id: 'b', author: 'Rossi, A; B', dewey: '780.3' },
    ]);
    expect(res.data).toEqual({
      updated: 2, checked: 2, lastId: 'b', remaining: 0, aiFilled: 0,
      proposals: [{ id: 'a', title: 'Gogol', current: '204.2', sbn: '158.12' }],
    });
  });

  test('Dewey vuota → presa da SBN; senza ISBN solo ripulitura, nessuna richiesta', () => {
    const books = [
      { id: 'a', title: 'T', isbn: '9788845927614', dewey: '', source: 'ISBN' },
      { id: 'n', title: 'Vecchio', isbn: '', pages: '1' },
    ];
    const { deps, calls } = sbnDeps(books, { '9788845927614': { classificazioneDewey: '891.733 (21.) X' } });
    handle(req('fillFromSbn', {}), deps);
    expect(calls.fetchAll[0]).toHaveLength(1);
    expect(calls.update).toEqual([{ id: 'a', dewey: '891.733', source: 'ISBN+SBN' }, { id: 'n', pages: '' }]);
  });

  test('8 libri per giro, poi riprende dopo "after"', () => {
    const books = Array.from({ length: 10 }, (_, i) => ({ id: `b${i}`, isbn: '', author: 'Rossi, A <1900- >' }));
    const { deps } = sbnDeps(books, {});
    expect(handle(req('fillFromSbn', {}), deps).data).toMatchObject({ checked: 8, lastId: 'b7', remaining: 2 });
    expect(handle(req('fillFromSbn', { after: 'b7' }), deps).data).toMatchObject({ checked: 2, lastId: 'b9', remaining: 0 });
  });

  test('setDewey: sostituisce e toglie la Dewey dai campi suggeriti', () => {
    const { deps, calls } = makeDeps();
    deps.repo.list = () => [{ id: 'a', dewey: '204.2', suggested: 'Genere, Classificazione Dewey' }];
    const res = handle(req('setDewey', { changes: [{ id: 'a', dewey: '158.12' }, { id: 'zz', dewey: '100' }] }), deps);
    expect(calls.update).toEqual([{ id: 'a', dewey: '158.12', suggested: 'Genere' }]);
    expect(res.data).toEqual({ updated: 1 });
  });
});

describe('fillFromSbn: secondo tentativo con l\'AI per Dewey e genere mancanti', () => {
  function aiDeps(books, aiAnswer, { apiKey = 'sk' } = {}) {
    const calls = { fetchAll: [], update: [] };
    const { deps } = makeDeps({
      http: {
        fetchAll: (reqs) => {
          calls.fetchAll.push(reqs);
          return reqs.map((r) => (/anthropic/.test(r.url) ? aiAnswer(JSON.parse(r.payload)) : { status: 200, body: '{"briefRecords":[]}' }));
        },
      },
    });
    deps.config.apiKey = apiKey;
    deps.repo.list = () => books;
    deps.repo.update = (b) => { calls.update.push(b); return b; };
    return { deps, calls };
  }

  test('chiede all\'AI solo per i libri senza Dewey o genere, in un solo giro; riempie solo i vuoti e li segna come suggeriti', () => {
    const books = [
      { id: 'a', title: 'Enciclopedia della musica II', isbn: '9788806158507', dewey: '', genre: '', suggested: '' },
      { id: 'b', title: 'Enciclopedia della musica V', isbn: '', dewey: '780.3', genre: '', suggested: 'Trama' },
      { id: 'c', title: 'Completo', isbn: '', dewey: '853.914', genre: 'Romanzo', suggested: '' },
      { id: 'd', title: '', isbn: '', dewey: '', genre: '' },
    ];
    const { deps, calls } = aiDeps(books, () => aiOk({ dewey: '780.3', genre: 'Saggio' }));
    const res = handle(req('fillFromSbn', {}), deps);
    const aiCalls = calls.fetchAll.filter((reqs) => reqs.some((r) => /anthropic/.test(r.url)));
    expect(aiCalls).toHaveLength(1);
    expect(aiCalls[0]).toHaveLength(2);
    expect(calls.update).toEqual([
      { id: 'a', dewey: '780.3', genre: 'Saggio', suggested: 'Genere, Classificazione Dewey' },
      { id: 'b', genre: 'Saggio', suggested: 'Trama, Genere' },
    ]);
    expect(res.data).toMatchObject({ updated: 2, aiFilled: 2 });
  });

  test('l\'AI non sa o non risponde → nessuna modifica, nessun errore', () => {
    const books = [{ id: 'a', title: 'X', isbn: '', dewey: '', genre: '' }];
    const { deps, calls } = aiDeps(books, () => ({ status: 529, body: '{}' }));
    const res = handle(req('fillFromSbn', {}), deps);
    expect(res.ok).toBe(true);
    expect(calls.update).toEqual([]);
    expect(res.data.aiFilled).toBe(0);
  });

  test('senza chiave AI → nessuna richiesta all\'AI', () => {
    const books = [{ id: 'a', title: 'X', isbn: '', dewey: '', genre: '' }];
    const { deps, calls } = aiDeps(books, () => aiOk({ dewey: '100', genre: 'Saggio' }), { apiKey: '' });
    handle(req('fillFromSbn', {}), deps);
    expect(calls.fetchAll).toHaveLength(0);
  });
});

test('completamenti: con updateMany disponibile, UNA scrittura per gruppo (una lettura del foglio)', () => {
  const books = Array.from({ length: 3 }, (_, i) => ({ id: `b${i}`, title: 'T', isbn: '', author: `Rossi, Mario <19${i}0- >`, dewey: '100', genre: 'Saggio' }));
  const { deps } = makeDeps();
  deps.config.apiKey = '';
  deps.repo.list = () => books;
  deps.repo.update = () => { throw new Error('non per libro'); };
  const batches = [];
  deps.repo.updateMany = (ps) => { batches.push(ps); return ps.length; };
  const res = handle(req('fillFromSbn', {}), deps);
  expect(res.data.updated).toBe(3);
  expect(batches).toHaveLength(1);
  expect(batches[0].map((p) => p.author)).toEqual(['Rossi, Mario', 'Rossi, Mario', 'Rossi, Mario']);
  deps.repo.list = () => [{ id: 'a', dewey: '204.2', suggested: 'Classificazione Dewey' }];
  handle(req('setDewey', { changes: [{ id: 'a', dewey: '158.12' }] }), deps);
  expect(batches).toHaveLength(2);
});

describe('fillFromSbn su migliaia di libri: solo quelli da completare, mai due volte', () => {
  const okBrief = (r) => (/isbn=/.test(r.url) ? { status: 200, body: '{"briefRecords":[]}' } : { status: 200, body: '{}' });
  function deps5000(books, checks = new Map(), apiKey = '') {
    const calls = { fetchAll: [], marks: [] };
    const { deps } = makeDeps({ http: { fetchAll: (reqs) => { calls.fetchAll.push(reqs); return reqs.map((r) => (/anthropic/.test(r.url) ? aiOk({ dewey: '', genre: '' }) : okBrief(r))); } } });
    deps.config.apiKey = apiKey;
    deps.repo.list = () => books;
    deps.repo.updateMany = (ps) => ps.length;
    deps.repo.checks = () => checks;
    deps.repo.markChecks = (m) => calls.marks.push(m);
    return { deps, calls };
  }
  const complete = (i) => ({ id: `c${String(i).padStart(5, '0')}`, title: 'T', author: 'Eco, Umberto', isbn: '9788845292613', pages: '300', series: 'S', translator: 'X', dewey: '853.914', genre: 'Romanzo', language: 'Italiano', suggested: '' });

  test('5.000 libri completi → nessuna richiesta, nessun giro: si finisce subito', () => {
    const books = Array.from({ length: 5000 }, (_, i) => complete(i));
    const { deps, calls } = deps5000(books);
    const res = handle(req('fillFromSbn', {}), deps);
    expect(res.data).toMatchObject({ checked: 0, remaining: 0, updated: 0 });
    expect(calls.fetchAll).toHaveLength(0);
  });

  test('si cercano su SBN solo i libri con campi vuoti mai cercati; poi vengono segnati', () => {
    const books = [
      complete(1),
      { ...complete(2), series: '' },
      { ...complete(3), series: '' },
      { ...complete(4), isbn: '', series: '' },
    ];
    const { deps, calls } = deps5000(books, new Map([[books[2].id, { sbn: true, ai: false }]]));
    const res = handle(req('fillFromSbn', {}), deps);
    expect(calls.fetchAll[0].map((r) => r.url)).toEqual(['https://opac.sbn.it/opacmobilegw/search.json?isbn=9788845292613']);
    expect(calls.marks).toEqual([{ sbn: [books[1].id], ai: [] }]);
    expect(res.data).toMatchObject({ checked: 1, remaining: 0 });
  });

  test('AI: chiesta una volta sola per libro (anche se non sa rispondere)', () => {
    const books = [{ ...complete(1), dewey: '', isbn: '' }, { ...complete(2), genre: '', isbn: '' }];
    const { deps, calls } = deps5000(books, new Map([[books[1].id, { sbn: false, ai: true }]]), 'sk');
    handle(req('fillFromSbn', {}), deps);
    const aiReqs = calls.fetchAll.flat().filter((r) => /anthropic/.test(r.url));
    expect(aiReqs).toHaveLength(1);
    expect(calls.marks).toEqual([{ sbn: [], ai: [books[0].id] }]);
  });

  test('SBN irraggiungibile → il libro NON viene segnato (si riproverà)', () => {
    const books = [{ ...complete(1), series: '' }];
    const { deps, calls } = deps5000(books);
    deps.http.fetchAll = (reqs) => { calls.fetchAll.push(reqs); return reqs.map(() => ({ status: 503, body: '' })); };
    handle(req('fillFromSbn', {}), deps);
    expect(calls.marks.every((m) => !m.sbn.length)).toBe(true);
  });
});

describe('versione del catalogo', () => {
  test('catalog con la versione attuale → solo "invariato" (nessuna lettura del foglio)', () => {
    const { deps } = makeDeps();
    deps.catalogVersion = () => 'v7';
    deps.repo.list = () => { throw new Error('non deve leggere'); };
    expect(handle(req('catalog', { since: 'v7' }), deps).data).toEqual({ unchanged: true, version: 'v7' });
  });

  test('catalog senza versione o con versione vecchia → tutto, con la versione', () => {
    const { deps } = makeDeps();
    deps.catalogVersion = () => 'v7';
    expect(handle(req('catalog', { since: 'v6' }), deps).data).toMatchObject({ books: [{ id: '1', title: 'A' }], version: 'v7' });
    expect(handle(req('catalog', {}), deps).data.version).toBe('v7');
  });

  test('le azioni che scrivono cambiano la versione; quelle che leggono no', () => {
    const { deps } = makeDeps();
    deps.bumpVersion = vi.fn();
    handle(req('catalog'), deps);
    handle(req('lookupIsbn', { isbn: '9788845292613' }), deps);
    expect(deps.bumpVersion).not.toHaveBeenCalled();
    handle(req('save', { book: { title: 'X' } }), deps);
    handle(req('remove', { id: '1' }), deps);
    expect(deps.bumpVersion).toHaveBeenCalledTimes(2);
    handle(req('remove', { id: 'x' }), deps); // fallita: nessun cambio
    expect(deps.bumpVersion).toHaveBeenCalledTimes(2);
  });
});

test('versione non leggibile (Drive in errore) → catalogo completo, senza errore; anche il cambio versione non blocca', () => {
  const { deps } = makeDeps();
  deps.catalogVersion = () => { throw new Error('Drive giù'); };
  deps.bumpVersion = () => { throw new Error('Proprietà giù'); };
  const res = handle(req('catalog', { since: 'v1' }), deps);
  expect(res.ok).toBe(true);
  expect(res.data).toMatchObject({ books: [{ id: '1', title: 'A' }], version: null });
  expect(handle(req('remove', { id: '1' }), deps).ok).toBe(true);
});

describe('versione dopo un salvataggio', () => {
  test('save e remove restituiscono la versione prima e dopo (il telefono evita di riscaricare tutto)', () => {
    const { deps } = makeDeps();
    let n = 5;
    deps.catalogVersion = () => `v${n}`;
    deps.bumpVersion = () => { n += 1; };
    expect(handle(req('save', { book: { title: 'X' } }), deps).data).toMatchObject({ versionBefore: 'v5', version: 'v6' });
    expect(handle(req('remove', { id: '1' }), deps).data).toEqual({ versionBefore: 'v6', version: 'v7' });
  });

  test('azioni che non hanno scritto nulla non cambiano la versione', () => {
    const { deps } = makeDeps();
    deps.bumpVersion = vi.fn();
    deps.repo.list = () => [];
    handle(req('fillDewey', {}), deps); // nessun codice da completare
    handle(req('fillCovers', {}), deps);
    handle(req('fillFromSbn', {}), deps);
    handle(req('setDewey', { changes: [] }), deps);
    handle(req('enrich', { draft: draftWith({ title: 'X' }, {}) }), deps); // i nomi Dewey arrivano già al telefono
    expect(deps.bumpVersion).not.toHaveBeenCalled();
  });
});

test('i colori dei dorsi salvati non cambiano la versione (niente download continui)', () => {
  const { deps } = makeDeps();
  deps.bumpVersion = vi.fn();
  deps.repo.setSpineColors = () => 8;
  handle(req('saveSpineColors', { colors: { a: '#112233' } }), deps);
  expect(deps.bumpVersion).not.toHaveBeenCalled();
});

test('save e remove passano dal blocco (uno alla volta), le letture no', () => {
  const withLock = vi.fn((fn) => fn());
  const { deps } = makeDeps({ withLock });
  handle(req('save', { book: { title: 'T' }, suggested: [] }), deps);
  handle(req('remove', { id: 'ok' }), deps);
  expect(withLock).toHaveBeenCalledTimes(2);
  handle(req('catalog'), deps);
  expect(withLock).toHaveBeenCalledTimes(2);
});
