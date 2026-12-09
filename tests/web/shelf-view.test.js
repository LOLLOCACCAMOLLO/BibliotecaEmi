// @vitest-environment jsdom
import { renderShelves } from '../../web/src/shelf-view.js';

const dewey = { 800: 'Letteratura', 850: 'Letterature italiane' };
const books = [
  { id: 'a', title: 'Il barone rampante', author: 'Calvino, Italo', publisher: 'Einaudi', year: '1957', dewey: '853', pages: '200', cover: 'https://c/a.jpg', spineColor: '#1f2b3a' },
  { id: 'b', title: 'Antologia', author: 'Vari', dewey: '800' },
  { id: 'c', title: 'Senza codice', author: 'X', dewey: '' },
];

function mount(extra = {}) {
  document.body.innerHTML = '<div id="c"></div>';
  const el = document.getElementById('c');
  const onOpen = vi.fn();
  const api = renderShelves(el, { books, dewey, colors: {}, onOpen, ...extra });
  api.renderAll();
  return { el, onOpen, api };
}
const spine = (el, title) => [...el.querySelectorAll('.spine')].find((s) => s.textContent === title);
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; };

test('librerie e ripiani con i nomi Dewey, opere generali e senza classificazione', () => {
  const { el } = mount();
  expect([...el.querySelectorAll('.case h3')].map((h) => h.textContent)).toEqual(['800 · Letteratura', 'Senza classificazione']);
  expect([...el.querySelectorAll('.case')][0].querySelectorAll('.shelf-label').length).toBe(2);
  expect([...el.querySelectorAll('.shelf-label')].map((l) => l.textContent)).toEqual(['800 Letteratura (opere generali)', '850 Letterature italiane']);
});

test('dorso: colore della copertina con testo a contrasto, altrimenti neutro; spessore dalle pagine', () => {
  const { el } = mount();
  const a = spine(el, 'Il barone rampante');
  expect(a.style.backgroundColor).toBe(rgb('#1f2b3a'));
  expect(a.style.color).toBe(rgb('#ffffff'));
  expect(a.style.width).toBe('16px');
  expect(spine(el, 'Antologia').style.backgroundColor).toBe(rgb('#cfc6b8'));
});

test('tocco su un dorso: il libro si sfila con copertina e "Apri scheda"', () => {
  const { el, onOpen } = mount();
  spine(el, 'Il barone rampante').click();
  const panel = el.querySelector('.pulled');
  expect(panel.hidden).toBe(false);
  expect(panel.querySelector('img').getAttribute('src')).toBe('https://c/a.jpg');
  expect(panel.textContent).toContain('Calvino, Italo · Einaudi · 1957');
  panel.querySelector('button.open').click();
  expect(onOpen).toHaveBeenCalledWith(books[0]);
});

test('setColor aggiorna il dorso senza ridisegnare tutto', () => {
  const { el, api } = mount();
  api.setColor('b', '#e8c34a');
  const b = spine(el, 'Antologia');
  expect(b.style.backgroundColor).toBe(rgb('#e8c34a'));
  expect(b.style.color).toBe(rgb('#222222'));
});

test('con 1.200 libri le librerie si disegnano solo quando servono', () => {
  const many = Array.from({ length: 1200 }, (_, i) => ({ id: String(i), title: `L${i}`, dewey: `${100 + (i % 9) * 100}` }));
  document.body.innerHTML = '<div id="c"></div>';
  const el = document.getElementById('c');
  window.IntersectionObserver = class { observe() {} disconnect() {} };
  renderShelves(el, { books: many, dewey: {}, colors: {}, onOpen: vi.fn() });
  expect(el.querySelectorAll('.case').length).toBe(9);
  expect(el.querySelectorAll('.spine').length).toBe(0);
  delete window.IntersectionObserver;
});
