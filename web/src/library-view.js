// Vista Biblioteca (layout "A — Elenco"): ricerca, chip di ordinamento, righe.
import { sortBooks, filterBooks } from '../../shared/sort.js';

const SORTS = [
  ['author', 'Autore'],
  ['title', 'Titolo'],
  ['year', 'Anno'],
  ['genre', 'Genere'],
  ['dewey', 'Dewey'],
];
const PAGE = 100;

function h(tag, attrs = {}, text) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}

/**
 * @param {HTMLElement} container
 * @param {{books: object[], onOpen: (book: object) => void,
 *          state?: {sortKey?: string, dir?: string, query?: string, shown?: number, scrollY?: number}}} opts
 *   state: oggetto conservato dal chiamante, così tornando da una scheda si ritrova la stessa vista.
 * @returns {{loadMore(): void, setBooks(books: object[]): void}}
 */
export function renderLibrary(container, opts) {
  const state = opts.state ?? {};
  let books = opts.books;
  let sortKey = state.sortKey ?? 'author';
  let dir = state.dir ?? 'asc';
  let query = state.query ?? '';
  let shown = state.shown ?? PAGE;
  let visible = [];
  const remember = () => Object.assign(state, { sortKey, dir, query, shown });

  container.innerHTML = '';
  const title = h('h1', {}, 'Biblioteca ');
  const count = h('span', { class: 'count' });
  title.append(count);
  const search = h('input', { class: 'search', type: 'search', placeholder: '🔍 Cerca titolo, autore, ISBN…', 'aria-label': 'Cerca' });
  const chips = h('div', { class: 'chips', role: 'toolbar' });
  const list = h('div', { class: 'list' });
  const sentinel = h('div', { class: 'sentinel' });
  container.append(title, search, chips, list, sentinel);

  function renderChips() {
    chips.innerHTML = '';
    for (const [key, label] of SORTS) {
      const on = key === sortKey;
      const chip = h('button', { type: 'button', class: on ? 'chip on' : 'chip' }, on ? `${label} ${dir === 'asc' ? '↑' : '↓'}` : label);
      chip.addEventListener('click', () => {
        if (sortKey === key) dir = dir === 'asc' ? 'desc' : 'asc';
        else { sortKey = key; dir = 'asc'; }
        shown = PAGE;
        render();
      });
      chips.append(chip);
    }
  }

  function row(book) {
    const r = h('div', { class: 'book-row', role: 'button', tabindex: '0' });
    const cov = h('div', { class: 'cov' });
    if (book.cover) cov.style.backgroundImage = `url("${String(book.cover).replace(/"/g, '%22')}")`;
    const text = h('div');
    text.append(
      h('div', { class: 't' }, book.title || '(senza titolo)'),
      h('div', { class: 's' }, [book.author, book.publisher, book.year].filter(Boolean).join(' · ')),
    );
    r.append(cov, text);
    r.addEventListener('click', () => {
      state.scrollY = window.scrollY ?? 0;
      opts.onOpen(book);
    });
    return r;
  }

  function renderRows() {
    list.innerHTML = '';
    if (!visible.length) {
      list.append(h('p', { class: 'empty' }, books.length ? 'Nessun libro trovato' : 'Nessun libro ancora: tocca Scansiona per iniziare'));
      return;
    }
    for (const b of visible.slice(0, shown)) list.append(row(b));
  }

  function render() {
    remember();
    count.textContent = `· ${books.length} libri`;
    renderChips();
    visible = sortBooks(filterBooks(books, query), sortKey, dir);
    renderRows();
  }

  function loadMore() {
    if (shown >= visible.length) return;
    shown += PAGE;
    remember();
    renderRows();
  }

  search.addEventListener('input', () => {
    query = search.value;
    shown = PAGE;
    render();
  });

  if (typeof IntersectionObserver !== 'undefined') {
    new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && loadMore()).observe(sentinel);
  }

  search.value = query;
  render();
  if (state.scrollY) {
    const y = state.scrollY;
    state.scrollY = 0;
    window.requestAnimationFrame?.(() => window.scrollTo?.(0, y));
  }
  return {
    loadMore,
    setBooks(next) {
      books = next;
      render();
    },
  };
}
