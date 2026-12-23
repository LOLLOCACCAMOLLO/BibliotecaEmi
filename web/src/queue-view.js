// Schermata della coda di scansione rapida: stato di ogni codice, revisione e salvataggio.

function h(tag, attrs = {}, text) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}

function describe(item) {
  if (item.state === 'waiting') return ['In attesa', ''];
  if (item.state === 'searching') return ['Cerco…', ''];
  if (item.state === 'error') return [item.error || 'Ricerca non riuscita', 'bad'];
  if (item.state === 'missing') return ['Non trovato negli archivi: tocca per compilarla', 'bad'];
  if (item.owned) return [`Forse ce l'hai già (${item.owned}): tocca per controllare`, 'warn'];
  return ['Pronta', 'good'];
}

/**
 * @param {HTMLElement} el
 * @param {object} queue creata da createScanQueue
 * @param {{onOpen(item: object): void, onScan(): void, confirm?: (m: string) => boolean}} handlers
 * @returns {() => void} da chiamare lasciando la schermata
 */
export function renderQueue(el, queue, { onOpen, onScan, confirm = (m) => window.confirm(m) }) {
  let note = '';

  function row(item) {
    const book = item.draft?.book ?? {};
    const li = h('li', { class: 'queue-row' });
    const openable = item.state === 'ready' || item.state === 'missing';
    const main = h('button', { type: 'button', class: 'queue-main' });
    main.disabled = !openable || queue.isSaving();
    const cov = h('span', { class: 'cov' });
    if (book.cover) cov.style.backgroundImage = `url("${String(book.cover).replace(/"/g, '%22')}")`;
    const info = h('span', { class: 'info' });
    info.append(h('span', { class: 't' }, book.title || item.isbn));
    if (book.title) info.append(h('span', { class: 's' }, book.author || item.isbn));
    const [text, kind] = describe(item);
    info.append(h('span', { class: `state ${kind}` }, text));
    main.append(cov, info);
    main.addEventListener('click', () => onOpen(item));
    li.append(main);
    if (item.state === 'error') {
      const again = h('button', { type: 'button', class: 'queue-retry' }, 'Riprova');
      again.addEventListener('click', () => queue.retry(item.id));
      li.append(again);
    }
    const del = h('button', { type: 'button', class: 'queue-remove', 'aria-label': `Togli dalla coda ${book.title || item.isbn}` }, '✕');
    del.disabled = queue.isSaving();
    del.addEventListener('click', () => {
      if (confirm(`Togliere dalla coda "${book.title || item.isbn}"? Non verrà salvato.`)) queue.remove(item.id);
    });
    li.append(del);
    return li;
  }

  function paint() {
    const items = queue.items();
    const { total, pending } = queue.counts();
    const savable = items.filter((i) => i.state === 'ready' && !i.owned).length;
    const saving = queue.isSaving();
    el.innerHTML = '';
    const title = h('h1', {}, 'Coda ');
    title.append(h('span', { class: 'count' }, total === 1 ? '· 1 libro' : `· ${total} libri`));
    el.append(title);
    if (note) el.append(h('p', { class: 'queue-note', role: 'status' }, note));
    if (!total) {
      if (!note) el.append(h('p', { class: 'muted' }, 'La coda è vuota.'));
    } else {
      el.append(h('p', { class: 'muted' }, pending
        ? `Sto preparando ${pending === 1 ? '1 scheda' : `${pending} schede`}: puoi intanto continuare a scansionare. I libri entrano in biblioteca solo quando li salvi.`
        : 'Tocca una scheda per controllarla, oppure salvale tutte. I libri entrano in biblioteca solo quando li salvi.'));
    }
    if (savable || saving) {
      const save = h('button', { type: 'button', class: 'btn queue-save' }, saving
        ? 'Salvataggio…'
        : savable === 1 ? 'Salva la scheda pronta' : `Salva le ${savable} schede pronte`);
      save.disabled = saving;
      save.addEventListener('click', saveAll);
      el.append(save);
    }
    const scan = h('button', { type: 'button', class: 'btn secondary queue-scan' }, 'Continua a scansionare');
    scan.addEventListener('click', onScan);
    el.append(scan);
    const list = h('ul', { class: 'queue-list' });
    list.append(...items.map(row));
    el.append(list);
  }

  async function saveAll() {
    note = '';
    const { saved, failed, error } = await queue.saveReady();
    note = [
      saved === 1 ? '1 libro salvato.' : `${saved} libri salvati.`,
      failed ? `Non riuscito: ${error}. Gli altri sono ancora in coda.` : '',
    ].filter(Boolean).join(' ');
    if (alive) paint();
  }

  let alive = true;
  const unsubscribe = queue.subscribe(paint);
  paint();
  return () => { alive = false; unsubscribe(); };
}
