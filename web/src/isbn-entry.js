// Riquadro "Digita ISBN": per i codici a barre sbiaditi o le copertine illeggibili.
import { normalizeIsbn } from '../../shared/isbn.js';

function h(tag, attrs = {}, text) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}

/** Cifre (e X finale) del codice digitato, senza trattini o spazi. */
const digitsOf = (v) => String(v ?? '').toUpperCase().replace(/[^0-9X]/g, '');

/**
 * Apre il riquadro dentro parent. Il codice viene controllato (numero di cifre e cifra di controllo)
 * prima di cercarlo, così un errore di battitura si vede subito.
 * @param {HTMLElement} parent
 * @param {{onSubmit(isbn: string): void, onCancel(): void}} handlers
 * @returns {{close(): void}}
 */
export function openIsbnEntry(parent, { onSubmit, onCancel }) {
  const form = h('form', { class: 'isbn-entry', novalidate: '' });
  const label = h('label', { for: 'isbn-typed' }, 'Codice ISBN (sul retro o nelle prime pagine)');
  const input = h('input', {
    id: 'isbn-typed', type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: '978…', maxlength: '20',
  });
  const error = h('p', { class: 'error', hidden: '' });
  const search = h('button', { type: 'submit', class: 'btn' }, 'Cerca');
  const cancel = h('button', { type: 'button', class: 'btn secondary' }, 'Annulla');
  const actions = h('div', { class: 'actions' });
  actions.append(search, cancel);
  form.append(label, input, error, actions);
  parent.append(form);
  input.focus();

  const close = () => form.remove();
  const showError = (text) => {
    error.textContent = text;
    error.hidden = false;
    input.focus();
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = digitsOf(input.value);
    if (code.length !== 10 && code.length !== 13) {
      showError(`Un ISBN ha 10 o 13 cifre: ne hai scritte ${code.length}.`);
      return;
    }
    if (!normalizeIsbn(code)) {
      showError('Il codice non torna: controlla le cifre (l\'ultima serve a verificare le altre).');
      return;
    }
    close();
    onSubmit(code);
  });
  cancel.addEventListener('click', () => {
    close();
    onCancel();
  });
  return { close };
}
