// @vitest-environment jsdom
import { openIsbnEntry } from '../../web/src/isbn-entry.js';

function setup() {
  const parent = document.createElement('div');
  document.body.append(parent);
  const onSubmit = vi.fn();
  const onCancel = vi.fn();
  const entry = openIsbnEntry(parent, { onSubmit, onCancel });
  const input = parent.querySelector('input');
  const form = parent.querySelector('form');
  const type = (v) => { input.value = v; form.dispatchEvent(new Event('submit', { cancelable: true })); };
  return { parent, input, type, onSubmit, onCancel, entry };
}

afterEach(() => { document.body.innerHTML = ''; });

test('campo numerico, pronto a scrivere', () => {
  const { input } = setup();
  expect(input.getAttribute('inputmode')).toBe('numeric');
  expect(document.activeElement).toBe(input);
});

test('ISBN-13 valido (anche con trattini o spazi) → onSubmit con il codice pulito, riquadro chiuso', () => {
  const { type, onSubmit, parent } = setup();
  type('978-88-459-2761-4');
  expect(onSubmit).toHaveBeenCalledWith('9788845927614');
  expect(parent.querySelector('form')).toBeNull();
});

test('ISBN-10 valido (anche con X finale) → onSubmit con il codice come è scritto', () => {
  const { type, onSubmit } = setup();
  type('88-06-15852-x');
  expect(onSubmit).toHaveBeenCalledWith('880615852X');
});

test('numero di cifre sbagliato → messaggio, niente ricerca', () => {
  const { type, onSubmit, parent } = setup();
  type('97888459276');
  expect(onSubmit).not.toHaveBeenCalled();
  expect(parent.textContent).toContain('10 o 13 cifre');
  expect(parent.textContent).toContain('11');
});

test('cifra sbagliata (controllo non torna) → messaggio, il codice resta da correggere', () => {
  const { type, onSubmit, parent, input } = setup();
  type('9788845927615');
  expect(onSubmit).not.toHaveBeenCalled();
  expect(parent.textContent).toContain('controlla le cifre');
  expect(input.value).toBe('9788845927615');
});

test('Annulla → onCancel e riquadro chiuso', () => {
  const { parent, onCancel } = setup();
  [...parent.querySelectorAll('button')].find((b) => b.textContent === 'Annulla').click();
  expect(onCancel).toHaveBeenCalled();
  expect(parent.querySelector('form')).toBeNull();
});
