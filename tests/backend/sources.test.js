import {
  buildIsbnRequests, buildTitleRequests, parseGoogleBooks, parseOpenLibrary, parseSbn, parseSource,
} from '../../backend/src/sources.js';

const cfg = { googleBooksKey: 'KEY' };

test('buildIsbnRequests: 3 richieste nominate, chiave Google inclusa', () => {
  const reqs = buildIsbnRequests('9788845292613', cfg);
  expect(reqs.map((r) => r.name)).toEqual(['google', 'openlibrary', 'sbn']);
  expect(reqs[0].url).toBe('https://www.googleapis.com/books/v1/volumes?q=isbn:9788845292613&country=IT&key=KEY');
  expect(reqs[1].url).toBe('https://openlibrary.org/api/books?bibkeys=ISBN:9788845292613&format=json&jscmd=data');
  expect(reqs[2].url).toBe('https://opac.sbn.it/opacmobilegw/search.json?isbn=9788845292613');
});

test('Google Books: sempre country=IT (dai server di Apps Script il paese non si ricava: errore 403)', () => {
  expect(buildIsbnRequests('9788845292613', {})[0].url).toContain('&country=IT');
  expect(buildTitleRequests({ title: 'X' }, {})[0].url).toContain('&country=IT');
});

test('buildIsbnRequests senza chiave Google non mette &key=', () =>
  expect(buildIsbnRequests('9788845292613', {})[0].url).not.toContain('key='));

test('buildTitleRequests codifica titolo e autore', () => {
  const reqs = buildTitleRequests({ title: 'Il Gattopardo', author: 'Tomasi di Lampedusa', publisher: 'Feltrinelli' }, cfg);
  expect(reqs.map((r) => r.name)).toEqual(['google', 'openlibrary', 'sbn']);
  expect(reqs[0].url).toContain('intitle%3A%22Il%20Gattopardo%22');
  expect(reqs[0].url).toContain('inauthor%3A%22Tomasi%20di%20Lampedusa%22');
  expect(reqs[1].url).toContain('search.json?title=Il%20Gattopardo&author=Tomasi%20di%20Lampedusa');
  expect(reqs[2].url).toContain('search.json?any=Il%20Gattopardo%20Tomasi%20di%20Lampedusa&rows=1');
});

test('parseGoogleBooks', () => {
  const json = {
    totalItems: 1,
    items: [{ volumeInfo: {
      title: 'Il nome della rosa', subtitle: 'Romanzo', authors: ['Umberto Eco'], publisher: 'Bompiani',
      publishedDate: '1980-05', pageCount: 503, language: 'it', description: 'Nel 1327...',
      imageLinks: { thumbnail: 'http://books.google.com/x.jpg' },
      industryIdentifiers: [{ type: 'ISBN_13', identifier: '9788845292613' }],
    } }],
  };
  expect(parseGoogleBooks(json)).toEqual({
    title: 'Il nome della rosa: Romanzo', author: 'Umberto Eco', publisher: 'Bompiani', year: '1980',
    pages: '503', language: 'Italiano', plot: 'Nel 1327...', cover: 'https://books.google.com/x.jpg',
    isbn: '9788845292613',
  });
});

test('parseGoogleBooks: più autori uniti, lingua sconosciuta lasciata com\'è', () => {
  const r = parseGoogleBooks({ totalItems: 1, items: [{ volumeInfo: { title: 'X', authors: ['A', 'B'], language: 'pt' } }] });
  expect(r.author).toBe('A; B');
  expect(r.language).toBe('pt');
});

test('parseGoogleBooks({totalItems:0}) → null', () => expect(parseGoogleBooks({ totalItems: 0 })).toBeNull());

test('parseOpenLibrary (jscmd=data)', () => {
  const json = { 'ISBN:9788845292613': {
    title: 'Il nome della rosa', authors: [{ name: 'Umberto Eco' }], publishers: [{ name: 'Bompiani' }],
    number_of_pages: 503, publish_date: '1980', classifications: { dewey_decimal_class: ['853.914'] },
    cover: { medium: 'https://covers.openlibrary.org/b/id/1-M.jpg' },
  } };
  expect(parseOpenLibrary(json, '9788845292613')).toMatchObject({
    title: 'Il nome della rosa', author: 'Umberto Eco', publisher: 'Bompiani', pages: '503', year: '1980',
    dewey: '853.914', cover: 'https://covers.openlibrary.org/b/id/1-M.jpg',
  });
});

test('parseOpenLibrary (search.json, ricerca per titolo)', () => {
  const json = { numFound: 1, docs: [{
    title: 'Il Gattopardo', author_name: ['Giuseppe Tomasi di Lampedusa'], publisher: ['Feltrinelli'],
    first_publish_year: 1958, number_of_pages_median: 330, isbn: ['9788807900426'],
  }] };
  expect(parseOpenLibrary(json)).toMatchObject({
    title: 'Il Gattopardo', author: 'Giuseppe Tomasi di Lampedusa', publisher: 'Feltrinelli', year: '1958', pages: '330',
  });
});

test('parseOpenLibrary senza risultati → null', () => {
  expect(parseOpenLibrary({}, '9788845292613')).toBeNull();
  expect(parseOpenLibrary({ numFound: 0, docs: [] })).toBeNull();
});

test('parseSbn su un record reale', () => {
  const json = {
    numFound: 1,
    briefRecords: [{
      isbn: '9788845292613',
      autorePrincipale: 'Tolkien, J. R. R.',
      titolo: 'Il signore degli anelli : trilogia / John Ronald Reuel Tolkien ; traduzione di Vicky Alliata di Villafranca ; introduzione di Elemire Zolla',
      pubblicazione: 'Milano : Bompiani, [2014]',
    }],
    facetRecords: [{ facetName: 'lingua', facetValues: [['italiano', 'ita', '1']] }],
  };
  expect(parseSbn(json)).toEqual({
    title: 'Il signore degli anelli: trilogia', author: 'Tolkien, J. R. R.', publisher: 'Bompiani', year: '2014',
    translator: 'Vicky Alliata di Villafranca', language: 'Italiano', isbn: '9788845292613',
  });
});

test('parseSbn: errore o malformato → null senza eccezioni', () => {
  expect(parseSbn({ error: { code: 1 } })).toBeNull();
  expect(parseSbn(null)).toBeNull();
  expect(parseSbn({ briefRecords: 'x' })).toBeNull();
});

test('parseSource: status non 200 o body non JSON → null', () => {
  expect(parseSource('google', { status: 429, body: '{}' })).toBeNull();
  expect(parseSource('sbn', { status: 200, body: '<html>' })).toBeNull();
});

test('parseOpenLibrary pulisce il Dewey con segni di segmentazione', () => {
  const json = { 'ISBN:1': { title: 'T', classifications: { dewey_decimal_class: ['780/.3'] } } };
  expect(parseOpenLibrary(json, '1').dewey).toBe('780.3');
});
