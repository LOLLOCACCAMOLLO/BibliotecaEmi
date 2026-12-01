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
