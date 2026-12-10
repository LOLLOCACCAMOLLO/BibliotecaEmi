// @vitest-environment jsdom
import { renderLibrary } from '../../web/src/library-view.js';

const books = [
  { id: '1', title: 'Il nome della rosa', author: 'Umberto Eco', publisher: 'Bompiani', year: '1980', genre: 'Romanzo', dewey: '853.914' },
  { id: '2', title: 'Il barone rampante', author: 'Italo Calvino', publisher: 'Einaudi', year: '1957', genre: 'Romanzo', dewey: '853.914' },
  { id: '3', title: 'I Malavoglia', author: 'Giovanni Verga', publisher: 'Treves', year: '1881', genre: 'Romanzo', dewey: '853.8' },
];

function mount(list = books, onOpen = vi.fn()) {
  const el = document.createElement('div');
  document.body.innerHTML = '';
  document.body.append(el);
  const api = renderLibrary(el, { books: list, onOpen });
  return { el, onOpen, api };
}
const titles = (el) => [...el.querySelectorAll('.book-row .t')].map((n) => n.textContent);

test('contatore, righe e sottotitolo Autore · Editore · Anno', () => {
  const { el } = mount();
  expect(el.querySelector('h1').textContent).toContain('· 3 libri');
  expect(el.querySelectorAll('.book-row')).toHaveLength(3);
  expect(el.querySelector('.book-row .s').textContent).toBe('Italo Calvino · Einaudi · 1957');
});

test('ordinamento predefinito Autore ↑', () => {
  const { el } = mount();
  expect(titles(el)).toEqual(['Il barone rampante', 'Il nome della rosa', 'I Malavoglia']);
  expect(el.querySelector('.chip.on').textContent).toBe('Autore ↑');
});

test('chip Anno ordina per anno; toccarlo di nuovo inverte', () => {
  const { el } = mount();
  const chip = () => [...el.querySelectorAll('.chip')].find((c) => c.textContent.startsWith('Anno'));
  chip().click();
  expect(titles(el)).toEqual(['I Malavoglia', 'Il barone rampante', 'Il nome della rosa']);
  chip().click();
  expect(chip().textContent).toBe('Anno ↓');
  expect(titles(el)[0]).toBe('Il nome della rosa');
});

test('ci sono i chip Autore, Titolo, Anno, Genere, Dewey', () => {
  const { el } = mount();
  expect([...el.querySelectorAll('.chip')].map((c) => c.textContent.replace(/ [↑↓]$/, ''))).toEqual(['Autore', 'Titolo', 'Anno', 'Genere', 'Dewey']);
});

test('ricerca "rosa" filtra; tocco su una riga chiama onOpen', () => {
  const { el, onOpen } = mount();
  const input = el.querySelector('input.search');
  input.value = 'rosa';
  input.dispatchEvent(new Event('input'));
  expect(titles(el)).toEqual(['Il nome della rosa']);
  el.querySelector('.book-row').click();
  expect(onOpen).toHaveBeenCalledWith(books[0]);
});

test('ricerca senza risultati mostra un messaggio', () => {
  const { el } = mount();
  const input = el.querySelector('input.search');
  input.value = 'zzzz';
  input.dispatchEvent(new Event('input'));
  expect(el.querySelector('.empty').textContent).toContain('Nessun libro');
});

test('con 1.500 libri prima resa ≤ 100 righe, loadMore ne aggiunge 100', () => {
  const many = Array.from({ length: 1500 }, (_, i) => ({ id: String(i), title: `Libro ${i}`, author: `Autore ${i}` }));
  const { el, api } = mount(many);
  expect(el.querySelectorAll('.book-row')).toHaveLength(100);
  api.loadMore();
  expect(el.querySelectorAll('.book-row')).toHaveLength(200);
});

test('tornando alla biblioteca ricerca e ordinamento restano come prima', () => {
  const state = {};
  let { el } = mount(books, vi.fn());
  document.body.innerHTML = '';
  el = document.createElement('div');
  document.body.append(el);
  renderLibrary(el, { books, onOpen: vi.fn(), state });
  [...el.querySelectorAll('.chip')].find((c) => c.textContent.startsWith('Anno')).click();
  const input = el.querySelector('input.search');
  input.value = 'il';
  input.dispatchEvent(new Event('input'));
  // si apre un libro e si torna: nuova resa con lo stesso stato
  const el2 = document.createElement('div');
  document.body.append(el2);
  renderLibrary(el2, { books, onOpen: vi.fn(), state });
  expect(el2.querySelector('input.search').value).toBe('il');
  expect(el2.querySelector('.chip.on').textContent).toBe('Anno ↑');
  expect([...el2.querySelectorAll('.book-row .t')].map((n) => n.textContent)).toEqual(['Il barone rampante', 'Il nome della rosa']);
});

test('i testi dei libri non vengono interpretati come HTML', () => {
  const { el } = mount([{ id: 'x', title: '<img src=x onerror=alert(1)>', author: 'A' }]);
  expect(el.querySelector('.book-row img')).toBeNull();
  expect(titles(el)[0]).toBe('<img src=x onerror=alert(1)>');
});

describe('vista Settori', () => {
  const lib = [
    { id: '1', title: 'Il nome della rosa', author: 'Umberto Eco', dewey: '853.914' },
    { id: '2', title: 'Il barone rampante', author: 'Italo Calvino', dewey: '853.914' },
    { id: '3', title: 'Ossi di seppia', author: 'Eugenio Montale', dewey: '851.912' },
    { id: '4', title: 'Storia di Roma', author: 'Indro Montanelli', dewey: '937' },
    { id: '5', title: 'Senza codice', author: 'X', dewey: '' },
  ];
  const dict = { 800: 'Letteratura', 850: 'Letterature italiane', 853: 'Narrativa italiana', 900: 'Storia' };
  function mountS(state = {}, onOpen = vi.fn()) {
    document.body.innerHTML = '<div id="c"></div>';
    const el = document.getElementById('c');
    renderLibrary(el, { books: lib, dewey: dict, onOpen, state });
    return { el, onOpen };
  }
  const toSectors = (el) => [...el.querySelectorAll('.view-switch button')].find((b) => b.textContent === 'Settori').click();
  const rows = (el) => [...el.querySelectorAll('.sector-row')].map((r) => r.textContent);
  const open = (el, prefix) => [...el.querySelectorAll('.sector-row')].find((r) => r.textContent.startsWith(prefix)).click();

  test('selettore Elenco | Settori; in Settori le classi con i conteggi', () => {
    const { el } = mountS();
    toSectors(el);
    expect(rows(el)).toEqual(['800 Letteratura3 ›', '900 Storia1 ›', 'Senza classificazione1 ›']);
    expect(el.querySelector('input.search').hidden).toBe(true);
  });

  test('discesa 800 → 850 → 853 → libri, e briciole per risalire', () => {
    const { el, onOpen } = mountS();
    toSectors(el);
    open(el, '800');
    expect(rows(el)).toEqual(['850 Letterature italiane3 ›']);
    open(el, '850');
    expect(rows(el)).toEqual(['8511 ›', '853 Narrativa italiana2 ›']);
    open(el, '853');
    expect([...el.querySelectorAll('.book-row .t')].map((n) => n.textContent)).toEqual(['Il barone rampante', 'Il nome della rosa']);
    el.querySelector('.book-row').click();
    expect(onOpen).toHaveBeenCalledWith(lib[1]);
    [...el.querySelectorAll('.crumbs button')].find((b) => b.textContent.startsWith('800')).click();
    expect(rows(el)).toEqual(['850 Letterature italiane3 ›']);
    [...el.querySelectorAll('.crumbs button')].find((b) => b.textContent === 'Tutti').click();
    expect(rows(el)[0]).toBe('800 Letteratura3 ›');
  });

  test('"Senza classificazione" mostra i libri senza Dewey', () => {
    const { el } = mountS();
    toSectors(el);
    open(el, 'Senza');
    expect([...el.querySelectorAll('.book-row .t')].map((n) => n.textContent)).toEqual(['Senza codice']);
  });

  test('tornando da una scheda si ritrova lo stesso settore', () => {
    const state = {};
    const first = mountS(state);
    toSectors(first.el);
    open(first.el, '800');
    const second = mountS(state);
    expect(rows(second.el)).toEqual(['850 Letterature italiane3 ›']);
  });

  test('senza dizionario (cache vecchia) mostra i soli numeri', () => {
    document.body.innerHTML = '<div id="c"></div>';
    const el = document.getElementById('c');
    renderLibrary(el, { books: lib, onOpen: vi.fn() });
    toSectors(el);
    expect(rows(el)[0]).toBe('8003 ›');
  });
});

describe('settori: casi limite', () => {
  test('settore rimasto vuoto: messaggio corretto', () => {
    document.body.innerHTML = '<div id="c"></div>';
    const el = document.getElementById('c');
    renderLibrary(el, { books: [{ id: '1', title: 'A', dewey: '853' }], dewey: {}, onOpen: vi.fn(), state: { view: 'sectors', sectorPath: ['900'] } });
    expect(el.querySelector('.empty').textContent).toBe('Nessun libro in questo settore');
  });

  test('gruppo "opere generali" etichettato come tale', () => {
    document.body.innerHTML = '<div id="c"></div>';
    const el = document.getElementById('c');
    renderLibrary(el, { books: [{ id: '1', title: 'A', dewey: '800' }], dewey: { 800: 'Letteratura' }, onOpen: vi.fn(), state: { view: 'sectors', sectorPath: ['800'] } });
    expect(el.querySelector('.sector-row .label').textContent).toBe('800 Letteratura (opere generali)');
  });
});

test('selettore con la terza voce "Libreria" che mostra gli scaffali', () => {
  document.body.innerHTML = '<div id="c"></div>';
  const el = document.getElementById('c');
  renderLibrary(el, { books: [{ id: '1', title: 'A', dewey: '853' }], dewey: {}, onOpen: vi.fn() });
  const btns = [...el.querySelectorAll('.view-switch button')];
  expect(btns.map((b) => b.textContent)).toEqual(['Elenco', 'Settori', 'Libreria']);
  btns[2].click();
  expect(el.querySelector('.room')).not.toBeNull();
  expect(el.querySelector('input.search').hidden).toBe(true);
});

describe('libreria: ritorno e aggiornamenti', () => {
  const lib = [{ id: '1', title: 'A', dewey: '853' }, { id: '2', title: 'B', dewey: '945' }];
  test('setBooks con gli stessi dati non ridisegna (il libro sfilato resta aperto)', () => {
    document.body.innerHTML = '<div id="c"></div>';
    const el = document.getElementById('c');
    const api = renderLibrary(el, { books: lib, dewey: {}, onOpen: vi.fn(), state: { view: 'shelves' } });
    el.querySelector('.spine').click();
    expect(el.querySelector('.pulled').hidden).toBe(false);
    api.setBooks(lib.map((b) => ({ ...b })), {});
    expect(el.querySelector('.pulled').hidden).toBe(false);
  });
  test('tornando con una posizione salvata, le librerie sono già tutte disegnate', () => {
    window.IntersectionObserver = class { observe() {} disconnect() {} };
    document.body.innerHTML = '<div id="c"></div>';
    const el = document.getElementById('c');
    renderLibrary(el, { books: lib, dewey: {}, onOpen: vi.fn(), state: { view: 'shelves', scrollY: 900 } });
    expect(el.querySelectorAll('.spine').length).toBe(2);
    delete window.IntersectionObserver;
  });
});

test('settore con 250 libri: 100 alla volta, loadMore ne aggiunge 100; il numero mostrato resta tornando dalla scheda', () => {
  const many = Array.from({ length: 250 }, (_, i) => ({ id: String(i), title: `Libro ${i}`, author: `Autore ${i}`, dewey: '853.914' }));
  const el = document.createElement('div');
  document.body.innerHTML = '';
  document.body.append(el);
  const state = { view: 'sectors', sectorPath: ['800', '850', '853'] };
  const api = renderLibrary(el, { books: many, dewey: {}, onOpen: vi.fn(), state });
  expect(el.querySelectorAll('.book-row')).toHaveLength(100);
  api.loadMore();
  expect(el.querySelectorAll('.book-row')).toHaveLength(200);
  api.loadMore();
  expect(el.querySelectorAll('.book-row')).toHaveLength(250);
  renderLibrary(el, { books: many, dewey: {}, onOpen: vi.fn(), state });
  expect(el.querySelectorAll('.book-row')).toHaveLength(250);
});
