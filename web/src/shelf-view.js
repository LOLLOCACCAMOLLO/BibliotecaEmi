// Vista "Libreria": una libreria per classe Dewey, un ripiano per divisione, dorsi colorati.
import { buildBookcases, textColorFor, NEUTRAL } from '../../shared/shelf.js';

function h(tag, attrs = {}, text) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}

/**
 * @param {HTMLElement} container
 * @param {{books: object[], dewey: Record<string,string>, colors: Record<string,string>, onOpen: (book: object) => void}} opts
 * @returns {{setColor(id: string, hex: string): void, renderAll(): void}}
 */
export function renderShelves(container, opts) {
  const cases = buildBookcases(opts.books, opts.dewey ?? {}, opts.colors ?? {});
  const spines = new Map(); // id → elemento del dorso (quando disegnato)
  const pendingColors = new Map();

  container.innerHTML = '';
  const room = h('div', { class: 'room' });
  const pulled = h('div', { class: 'pulled', hidden: '' });
  container.append(room, pulled);

  if (!cases.length) room.append(h('p', { class: 'empty' }, 'Nessun libro ancora: tocca Scansiona per iniziare'));

  function paint(el, hex) {
    el.style.backgroundColor = hex;
    el.style.color = textColorFor(hex);
  }

  function showPulled(book, color) {
    pulled.innerHTML = '';
    const cov = h('div', { class: 'pulled-cov' });
    if (book.cover) {
      const img = h('img', { src: book.cover, alt: '' });
      img.addEventListener('error', () => { img.remove(); cov.style.backgroundColor = color; });
      cov.append(img);
    } else {
      cov.style.backgroundColor = color;
    }
    const info = h('div', { class: 'pulled-info' });
    const open = h('button', { type: 'button', class: 'btn open' }, 'Apri scheda');
    open.addEventListener('click', () => opts.onOpen(book));
    const close = h('button', { type: 'button', class: 'btn secondary close' }, 'Rimetti a posto');
    close.addEventListener('click', hidePulled);
    info.append(
      h('b', {}, book.title || '(senza titolo)'),
      h('small', {}, [book.author, book.publisher, book.year].filter(Boolean).join(' · ')),
      open,
      close,
    );
    pulled.append(cov, info);
    pulled.hidden = false;
  }

  function hidePulled() {
    pulled.hidden = true;
    room.querySelectorAll('.spine.out').forEach((s) => s.classList.remove('out'));
  }

  function fillCase(caseEl, bookcase) {
    if (caseEl.dataset.filled) return;
    caseEl.dataset.filled = '1';
    for (const shelf of bookcase.shelves) {
      const shelfEl = h('div', { class: 'shelf' });
      if (bookcase.code !== 'none') {
        const general = shelf.code === bookcase.code ? ' (opere generali)' : '';
        shelfEl.append(h('span', { class: 'shelf-label' }, `${shelf.code}${shelf.name ? ` ${shelf.name}` : ''}${general}`));
      }
      const row = h('div', { class: 'shelf-row' });
      for (const { book, color, width } of shelf.books) {
        const s = h('button', { type: 'button', class: 'spine', 'aria-label': book.title || 'Libro' });
        s.append(h('span', {}, book.title || '—'));
        s.style.width = `${width}px`;
        paint(s, pendingColors.get(String(book.id)) ?? color);
        s.addEventListener('click', () => {
          hidePulled();
          s.classList.add('out');
          showPulled(book, s.style.backgroundColor || NEUTRAL);
        });
        spines.set(String(book.id), s);
        row.append(s);
      }
      shelfEl.append(row);
      caseEl.append(shelfEl);
    }
  }

  const caseEls = cases.map((bookcase) => {
    const caseEl = h('section', { class: 'case' });
    const title = bookcase.code === 'none' ? bookcase.name : `${bookcase.code} · ${bookcase.name || 'Classe ' + bookcase.code}`;
    caseEl.append(h('h3', {}, title));
    room.append(caseEl);
    return [caseEl, bookcase];
  });

  // Con molte classi si disegnano solo le librerie che entrano nello schermo.
  const IO = typeof window !== 'undefined' ? window.IntersectionObserver : undefined;
  if (IO) {
    const io = new IO((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const found = caseEls.find(([el]) => el === e.target);
        if (found) fillCase(...found);
      }
    }, { rootMargin: '400px 0px' });
    caseEls.forEach(([el]) => io.observe(el));
  } else {
    caseEls.forEach(([el, bc]) => fillCase(el, bc));
  }

  return {
    setColor(id, hex) {
      pendingColors.set(String(id), hex);
      const s = spines.get(String(id));
      if (s) paint(s, hex);
    },
    renderAll() {
      caseEls.forEach(([el, bc]) => fillCase(el, bc));
    },
  };
}
