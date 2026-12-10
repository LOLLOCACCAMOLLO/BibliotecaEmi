// Vista Biblioteca (layout "A — Elenco"): ricerca, chip di ordinamento, righe.
import { sortBooks, filterBooks } from '../../shared/sort.js';
import { sectorTree, UNCLASSIFIED } from '../../shared/dewey.js';
import { renderShelves } from './shelf-view.js';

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
 * @param {{books: object[], onOpen: (book: object) => void, dewey?: Record<string,string>,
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
  let dewey = opts.dewey ?? {};
  const spineColors = { ...(opts.spineColors ?? {}) };
  let shelfApi = null;
  let view = state.view ?? 'list'; // 'list' | 'sectors'
  let sectorPath = state.sectorPath ?? [];
  let leafShown = state.leafShown ?? PAGE; // libri mostrati nel settore aperto (100 alla volta)
  let leaf = null;
  const remember = () => Object.assign(state, { sortKey, dir, query, shown, view, sectorPath, leafShown });

  container.innerHTML = '';
  const title = h('h1', {}, 'Biblioteca ');
  const count = h('span', { class: 'count' });
  title.append(count);
  const search = h('input', { class: 'search', type: 'search', placeholder: '🔍 Cerca titolo, autore, ISBN…', 'aria-label': 'Cerca' });
  const chips = h('div', { class: 'chips', role: 'toolbar' });
  const viewSwitch = h('div', { class: 'view-switch', role: 'tablist' });
  const btnList = h('button', { type: 'button' }, 'Elenco');
  const btnSectors = h('button', { type: 'button' }, 'Settori');
  const btnShelves = h('button', { type: 'button' }, 'Libreria');
  viewSwitch.append(btnList, btnSectors, btnShelves);
  const crumbs = h('div', { class: 'crumbs' });
  const list = h('div', { class: 'list' });
  const sentinel = h('div', { class: 'sentinel' });
  container.append(title, viewSwitch, search, chips, crumbs, list, sentinel);

  btnList.addEventListener('click', () => { view = 'list'; render(); });
  btnSectors.addEventListener('click', () => { view = 'sectors'; render(); });
  btnShelves.addEventListener('click', () => { view = 'shelves'; render(); });

  const goTo = (path) => { sectorPath = path; leafShown = PAGE; window.scrollTo?.(0, 0); render(); };

  function renderSectors() {
    const tree = sectorTree(books, dewey, sectorPath);
    crumbs.innerHTML = '';
    crumbs.hidden = !sectorPath.length;
    if (sectorPath.length) {
      const all = h('button', { type: 'button' }, 'Tutti');
      all.addEventListener('click', () => goTo([]));
      crumbs.append(all);
      const trail = sectorPath[0] === UNCLASSIFIED ? [{ code: '', name: 'Senza classificazione' }] : tree.crumbs;
      trail.forEach((c, i) => {
        crumbs.append(h('span', { class: 'sep' }, ' › '));
        const b = h('button', { type: 'button' }, [c.code, c.name].filter(Boolean).join(' '));
        b.addEventListener('click', () => goTo(sectorPath.slice(0, i + 1)));
        crumbs.append(b);
      });
    }
    list.innerHTML = '';
    leaf = null;
    if (tree.books) {
      leaf = sortBooks(tree.books, 'author', 'asc');
      if (!leaf.length) list.append(h('p', { class: 'empty' }, 'Nessun libro in questo settore'));
      for (const b of leaf.slice(0, leafShown)) list.append(row(b));
      return;
    }
    const sectorRow = (label, n, onClick) => {
      const r = h('button', { type: 'button', class: 'sector-row' });
      r.append(h('span', { class: 'label' }, label), h('span', { class: 'n' }, String(n)), h('span', { class: 'go' }, ' ›'));
      r.addEventListener('click', onClick);
      return r;
    };
    for (const g of tree.groups) {
      const label = (g.name ? `${g.code} ${g.name}` : g.code) + (g.general ? ' (opere generali)' : '');
      list.append(sectorRow(label, g.count, () => goTo([...sectorPath, g.code])));
    }
    if (tree.unclassified) list.append(sectorRow('Senza classificazione', tree.unclassified, () => goTo([UNCLASSIFIED])));
    if (!tree.groups.length && !tree.unclassified) {
      list.append(h('p', { class: 'empty' }, sectorPath.length ? 'Nessun libro in questo settore' : 'Nessun libro ancora: tocca Scansiona per iniziare'));
    }
  }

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
    btnList.className = view === 'list' ? 'on' : '';
    btnSectors.className = view === 'sectors' ? 'on' : '';
    btnShelves.className = view === 'shelves' ? 'on' : '';
    search.hidden = view !== 'list';
    chips.hidden = view !== 'list';
    shelfApi = null;
    if (view === 'shelves') {
      crumbs.hidden = true;
      shelfApi = renderShelves(list, {
        books,
        dewey,
        colors: spineColors,
        onOpen: (b) => { state.scrollY = window.scrollY ?? 0; opts.onOpen(b); },
      });
      // Tornando da una scheda: tutte le librerie già disegnate, così lo scorrimento torna al punto giusto.
      if (state.scrollY) shelfApi.renderAll();
      return;
    }
    if (view === 'sectors') {
      renderSectors();
      return;
    }
    crumbs.hidden = true;
    renderChips();
    visible = sortBooks(filterBooks(books, query), sortKey, dir);
    renderRows();
  }

  function loadMore() {
    if (view === 'sectors' && leaf && leafShown < leaf.length) {
      for (const b of leaf.slice(leafShown, leafShown + PAGE)) list.append(row(b));
      leafShown += PAGE;
      remember();
      return;
    }
    if (view !== 'list') return;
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
    /** Colore di un dorso appena calcolato (aggiorna la Libreria senza ridisegnarla). */
    setSpineColor(id, hex) {
      spineColors[id] = hex;
      shelfApi?.setColor(id, hex);
    },
    setBooks(next, nextDewey) {
      // Stessi dati (caso tipico dopo l'aggiornamento in sottofondo): nessun ridisegno, che
      // chiuderebbe il libro sfilato e riporterebbe in cima.
      const same = JSON.stringify(next) === JSON.stringify(books) && (!nextDewey || JSON.stringify(nextDewey) === JSON.stringify(dewey));
      if (same) return;
      books = next;
      if (nextDewey) dewey = nextDewey;
      render();
    },
  };
}
