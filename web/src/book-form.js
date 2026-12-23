// Scheda unica di conferma/modifica (layout "A"): campi suggeriti in giallo, mancanti in rosso.
import { EDITABLE_KEYS, HEADER_BY_KEY, KEY_BY_HEADER } from '../../shared/fields.js';
import { call as realCall } from './api.js';
import { upsertLocal as realUpsert, removeLocal as realRemove, findOwnedLocal, mergeDeweyLocal } from './catalog-cache.js';
import { deweyChain } from '../../shared/dewey.js';
import { readCoverPhoto } from './cover-photo.js';

const LABELS = { ...HEADER_BY_KEY, title: 'Titolo' };
const NUMERIC = ['year', 'pages'];

function h(tag, attrs = {}, text) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}

function badgeText(source) {
  const s = String(source ?? '');
  if (s.startsWith('ISBN')) return '✓ Trovato con ISBN';
  if (s.startsWith('Copertina')) return 'Riconosciuto dalla copertina';
  if (s.startsWith('Manuale')) return 'Inserito a mano';
  return '';
}

/** Campi elencati nella colonna "Campi suggeriti" (origine AI), già salvati. */
function savedSuggestedKeys(book) {
  return String(book.suggested ?? '')
    .split(',')
    .map((s) => KEY_BY_HEADER[s.trim()])
    .filter(Boolean);
}

/** Lo stato mancante si deduce dal valore. In modifica i campi salvati sono già confermati: niente giallo. */
function initialStatus(draft) {
  const status = { ...(draft.status ?? {}) };
  for (const k of EDITABLE_KEYS) {
    if (!status[k]) status[k] = String(draft.book[k] ?? '').trim() ? 'archive' : 'missing';
  }
  return status;
}

/**
 * @param {HTMLElement} container
 * @param {{book: object, status: object}} draft
 * @param {{genres: string[], coverImageBase64?: string, mode: 'new'|'edit', onDone(book?: object): void,
 *          onCoverChanged?(id: string): void, newId?: string,
 *          deps?: {call?: Function, upsertLocal?: Function, removeLocal?: Function, confirm?: Function}}} opts
 * @returns {{applyEnrichment(draft: object): void}}
 */
export function renderBookForm(container, draft, opts) {
  const deps = {
    call: realCall,
    upsertLocal: realUpsert,
    removeLocal: realRemove,
    confirm: (m) => window.confirm(m),
    findOwned: findOwnedLocal,
    mergeDewey: mergeDeweyLocal,
    readPhoto: readCoverPhoto,
    ...(opts.deps ?? {}),
  };
  const book = { ...draft.book };
  const status = initialStatus(draft);
  const originAi = opts.mode === 'edit' ? savedSuggestedKeys(book) : [];
  // ID generato sul telefono: un nuovo tentativo dopo un errore di rete non crea un doppione.
  const newId = opts.mode === 'edit' ? undefined : opts.newId || crypto.randomUUID();
  const touched = new Set();
  const inputs = {};
  const rows = {};

  container.innerHTML = '';
  const form = h('form', { class: 'book-form', novalidate: '' });
  const top = h('div', { class: 'top' });
  const cov = h('div', { class: 'cov' });
  const head = h('div');
  const headTitle = h('div', { class: 't' });
  const headAuthor = h('div', { class: 'muted' });
  head.append(headTitle, headAuthor);
  const badge = badgeText(book.source);
  if (badge) head.append(h('div', { class: 'badge' }, badge));
  // Foto scattata qui: ha la precedenza sulla copertina degli archivi, che può mancare o essere sbagliata.
  let photo = '';
  const photoLabel = h('label', { class: 'cover-photo' });
  const photoText = h('span', {}, '📷 Fotografa copertina');
  const photoInput = h('input', { type: 'file', accept: 'image/*', capture: 'environment' });
  photoLabel.append(photoText, photoInput);
  head.append(photoLabel);
  top.append(cov, head);
  const errorBox = h('div', { class: 'error', role: 'alert', hidden: '' });
  form.append(top, errorBox);

  function refreshHead() {
    headTitle.textContent = book.title || 'Nuovo libro';
    headAuthor.textContent = book.author || '';
    if (photo) cov.style.backgroundImage = `url("data:image/jpeg;base64,${photo}")`;
    else if (opts.coverImageBase64 && !book.cover) cov.style.backgroundImage = `url("data:image/jpeg;base64,${opts.coverImageBase64}")`;
    else if (book.cover) cov.style.backgroundImage = `url("${String(book.cover).replace(/"/g, '%22')}")`;
  }

  function paint(k) {
    rows[k].className = 'field' + (status[k] === 'ai' ? ' suggested' : status[k] === 'missing' ? ' missing' : '');
  }

  function makeInput(k) {
    const id = `f-${k}`;
    let input;
    if (k === 'genre') {
      input = h('select', { id });
      const options = ['', ...(opts.genres ?? [])];
      if (book.genre && !options.includes(book.genre)) options.push(book.genre);
      for (const g of options) input.append(h('option', { value: g }, g || '—'));
    } else if (k === 'plot') {
      input = h('textarea', { id, rows: '3', maxlength: '300' });
    } else {
      input = h('input', { id, type: 'text', autocomplete: 'off' });
      if (NUMERIC.includes(k)) input.setAttribute('inputmode', 'numeric');
    }
    if (input.tagName !== 'SELECT') input.setAttribute('placeholder', 'da inserire');
    input.value = book[k] ?? '';
    const onEdit = () => {
      book[k] = input.value;
      touched.add(k);
      status[k] = input.value.trim() ? 'manual' : 'missing';
      paint(k);
      if (k === 'title' || k === 'author') refreshHead();
      if (k === 'dewey') refreshChain();
    };
    input.addEventListener('input', onEdit);
    input.addEventListener('change', onEdit);
    return input;
  }

  // Catena della classificazione Dewey (800 Letteratura › 850 … › 853 …), sotto il campo.
  let deweyDict = { ...(opts.dewey ?? {}) };
  const chainEl = h('div', { class: 'dewey-chain' });
  function refreshChain() {
    const chain = deweyChain(book.dewey, deweyDict);
    chainEl.hidden = !chain.length;
    chainEl.textContent = chain.map((c) => (c.name ? `${c.code} ${c.name}` : c.code)).join(' › ');
  }

  for (const k of EDITABLE_KEYS) {
    if (k === 'cover') continue; // la copertina si vede in alto
    const row = h('div', { class: 'field', 'data-key': k });
    row.append(h('label', { for: `f-${k}` }, LABELS[k]));
    const input = makeInput(k);
    row.append(input);
    rows[k] = row;
    inputs[k] = input;
    paint(k);
    form.append(row);
    if (k === 'dewey') form.append(chainEl);
  }

  const more = h('div', { class: 'more-actions' });
  let deleteBtn = null;
  const cancelBtn = h('button', { type: 'button', class: 'btn secondary cancel' }, 'Annulla');
  more.append(cancelBtn);
  if (opts.mode === 'edit') {
    deleteBtn = h('button', { type: 'button', class: 'btn danger delete' }, 'Elimina');
    more.append(deleteBtn);
  }
  const actions = h('div', { class: 'actions sticky' });
  const saveBtn = h('button', { type: 'submit', class: 'btn save' }, opts.mode === 'edit' ? 'Salva modifiche' : 'Salva in biblioteca');
  actions.append(saveBtn);
  form.append(more, actions);
  container.append(form);
  refreshHead();
  refreshChain();

  const showError = (msg) => {
    errorBox.textContent = msg;
    errorBox.hidden = false;
    errorBox.scrollIntoView?.({ block: 'center' });
  };

  photoInput.addEventListener('change', async () => {
    const file = photoInput.files?.[0];
    if (!file) return;
    errorBox.hidden = true;
    saveBtn.disabled = true; // non si salva a metà: la foto andrebbe persa
    try {
      const shot = await deps.readPhoto(file);
      if (!shot) return; // ritaglio annullato: resta la copertina di prima
      photo = shot;
      photoText.textContent = '📷 Rifai la foto';
      refreshHead();
    } catch {
      showError('Non riesco a leggere la foto: riprova');
    } finally {
      saveBtn.disabled = false;
      photoInput.value = ''; // così si può riprovare anche con la stessa foto
    }
  });

  // Invio/Vai sulla tastiera iOS: passa al campo successivo, non salva (eviterebbe la revisione).
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    e.preventDefault();
    const order = Object.values(inputs);
    const next = order[order.indexOf(e.target) + 1];
    if (next) next.focus();
    else e.target.blur();
  });

  let confirmedDuplicate = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    if (!String(book.title ?? '').trim()) {
      showError('Il titolo è obbligatorio');
      return;
    }
    if (opts.mode !== 'edit' && !opts.allowDuplicate && !confirmedDuplicate) {
      const owned = deps.findOwned({ isbn: book.isbn, title: book.title, author: book.author });
      if (owned && !deps.confirm('Hai già questo libro in biblioteca. Salvarlo comunque?')) return;
      confirmedDuplicate = Boolean(owned);
    }
    const suggested = EDITABLE_KEYS.filter((k) => (status[k] === 'ai' || originAi.includes(k)) && !touched.has(k));
    const payload = { book: { ...book, source: book.source || 'Manuale' }, suggested };
    if (newId) payload.newId = newId;
    if (opts.coverImageBase64) payload.coverImageBase64 = opts.coverImageBase64;
    if (photo) {
      // Il servizio salva la foto su Drive solo se la copertina è vuota; il colore del dorso era della vecchia.
      payload.coverImageBase64 = photo;
      payload.book.cover = '';
      payload.book.spineColor = '';
    }
    saveBtn.disabled = true;
    const label = saveBtn.textContent;
    saveBtn.textContent = 'Salvataggio…';
    try {
      const res = await deps.call('save', payload);
      deps.upsertLocal(res.book, res);
      if (photo && res.book?.id) opts.onCoverChanged?.(res.book.id);
      // Nomi della gerarchia Dewey: in background, senza far aspettare il salvataggio.
      if (res.book?.dewey) Promise.resolve().then(() => deps.call('fillDewey', { codes: [res.book.dewey] })).catch(() => {});
      opts.onDone(res.book);
    } catch (err) {
      showError(err?.message || 'Errore durante il salvataggio: riprova');
      saveBtn.disabled = false;
      saveBtn.textContent = label;
    }
  });

  deleteBtn?.addEventListener('click', async () => {
    if (!deps.confirm('Sei sicuro?')) return;
    deleteBtn.disabled = true;
    try {
      const res = await deps.call('remove', { id: book.id });
      deps.removeLocal(book.id, res);
      opts.onDone();
    } catch (err) {
      showError(err?.message || 'Errore durante l\'eliminazione: riprova');
      deleteBtn.disabled = false;
    }
  });

  cancelBtn.addEventListener('click', () => opts.onDone());

  return {
    applyEnrichment(next) {
      for (const k of EDITABLE_KEYS) {
        if (touched.has(k) || !inputs[k]) continue;
        const v = next.book?.[k];
        if (v === undefined || v === book[k]) {
          if (next.status?.[k] && v === book[k]) { status[k] = next.status[k]; paint(k); }
          continue;
        }
        book[k] = v;
        if (k === 'genre' && v && ![...inputs[k].options].some((o) => o.value === v)) inputs[k].append(h('option', { value: v }, v));
        inputs[k].value = v ?? '';
        status[k] = next.status?.[k] ?? (String(v ?? '').trim() ? 'ai' : 'missing');
        paint(k);
      }
      if (next.book?.cover && !book.cover) book.cover = next.book.cover;
      if (next.deweyNames) {
        deweyDict = { ...deweyDict, ...next.deweyNames };
        deps.mergeDewey(next.deweyNames);
      }
      refreshChain();
      refreshHead();
    },
  };
}
