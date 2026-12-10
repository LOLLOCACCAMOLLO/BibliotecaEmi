// Dewey ufficiali SBN diverse da quelle stimate dall'AI: elenco da confermare libro per libro.

function h(tag, attrs = {}, text) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}

/**
 * @param {HTMLElement} el
 * @param {Array<{id: string, title: string, current: string, sbn: string}>} proposals
 * @param {(changes: Array<{id: string, dewey: string}>) => Promise<{updated: number}>} onApply
 */
export function renderDeweyProposals(el, proposals, onApply) {
  el.replaceChildren();
  el.hidden = !proposals.length;
  if (!proposals.length) return;
  el.append(h('p', {}, `SBN ha una classificazione Dewey ufficiale diversa da quella stimata dall'AI per ${proposals.length} libri. Togli la spunta a quelli da lasciare come sono.`));
  const list = h('ul', { class: 'dewey-proposals' });
  const boxes = proposals.map((p) => {
    const box = h('input', { type: 'checkbox' });
    box.checked = true;
    const label = h('label');
    label.append(box, h('span', {}, ` ${p.title}: ${p.current} → ${p.sbn}`));
    list.append(h('li'));
    list.lastChild.append(label);
    return box;
  });
  const btn = h('button', { type: 'button', class: 'btn' }, 'Sostituisci le selezionate');
  const out = h('p', { class: 'muted' });
  btn.addEventListener('click', async () => {
    const changes = proposals.filter((_, i) => boxes[i].checked).map((p) => ({ id: p.id, dewey: p.sbn }));
    btn.disabled = true;
    out.textContent = 'Sostituisco…';
    try {
      const { updated } = await onApply(changes);
      out.textContent = `Fatto: ${updated} classificazioni sostituite.`;
      boxes.forEach((b) => { b.disabled = true; });
    } catch (err) {
      out.textContent = `Non riuscito: ${err.message}`;
      btn.disabled = false;
    }
  });
  el.append(list, btn, out);
}
