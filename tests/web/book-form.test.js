// @vitest-environment jsdom
import { renderBookForm } from '../../web/src/book-form.js';
import { ApiError } from '../../web/src/api.js';
import { emptyBook, EDITABLE_KEYS } from '../../shared/fields.js';

function draft(book, status = {}) {
  const st = Object.fromEntries(EDITABLE_KEYS.map((k) => [k, 'missing']));
  return { book: { ...emptyBook(), ...book }, status: { ...st, ...status } };
}
const base = () => draft(
  { title: 'Il nome della rosa', author: 'Umberto Eco', isbn: '9788845292613', publisher: 'Bompiani', dewey: '853.914', source: 'ISBN+GoogleBooks' },
  { title: 'archive', author: 'archive', isbn: 'archive', publisher: 'archive', dewey: 'ai' },
);

function mount(d = base(), opts = {}) {
  document.body.innerHTML = '<div id="c"></div>';
  const el = document.getElementById('c');
  const deps = {
    call: vi.fn(async (action, p) => (action === 'save' ? { book: { ...p.book, id: p.book.id || 'new' } } : {})),
    upsertLocal: vi.fn(),
    removeLocal: vi.fn(),
    confirm: vi.fn(() => true),
  };
  const onDone = vi.fn();
  const api = renderBookForm(el, d, { genres: ['Romanzo', 'Saggio'], mode: 'new', onDone, deps, ...opts });
  return { el, deps, onDone, api };
}
const field = (el, key) => el.querySelector(`.field[data-key="${key}"]`);
const input = (el, key) => field(el, key).querySelector('input, textarea, select');
const flush = () => new Promise((r) => setTimeout(r, 0));

test('classi di stato: ai → suggested, missing → missing con "da inserire", archive → nessuna', () => {
  const { el } = mount();
  expect(field(el, 'dewey').classList.contains('suggested')).toBe(true);
  expect(field(el, 'edition').classList.contains('missing')).toBe(true);
  expect(input(el, 'edition').placeholder).toBe('da inserire');
  expect(field(el, 'publisher').className).toBe('field');
});

test('badge: ISBN o copertina', () => {
  expect(mount().el.querySelector('.badge').textContent).toBe('✓ Trovato con ISBN');
  const d = base(); d.book.source = 'Copertina+SBN';
  expect(mount(d).el.querySelector('.badge').textContent).toBe('Riconosciuto dalla copertina');
});

test('modificare un campo suggerito lo rende "manual" e toglie la classe', () => {
  const { el } = mount();
  input(el, 'dewey').value = '853.92';
  input(el, 'dewey').dispatchEvent(new Event('input'));
  expect(field(el, 'dewey').classList.contains('suggested')).toBe(false);
});

test('Genere è una select con i generi', () => {
  const { el } = mount();
  const sel = input(el, 'genre');
  expect(sel.tagName).toBe('SELECT');
  expect([...sel.options].map((o) => o.value)).toEqual(['', 'Romanzo', 'Saggio']);
});

test('un genere non in elenco resta selezionabile', () => {
  const d = base(); d.book.genre = 'Vecchio genere'; d.status.genre = 'archive';
  const { el } = mount(d);
  expect(input(el, 'genre').value).toBe('Vecchio genere');
});

test('Salva: call save con book, suggested non modificati e copertina; poi upsertLocal e onDone', async () => {
  const { el, deps, onDone } = mount(base(), { coverImageBase64: 'JPEG' });
  input(el, 'edition').value = 'Prima edizione';
  input(el, 'edition').dispatchEvent(new Event('input'));
  el.querySelector('button.save').click();
  await flush();
  const [action, payload] = deps.call.mock.calls[0];
  expect(action).toBe('save');
  expect(payload.book.edition).toBe('Prima edizione');
  expect(payload.book.title).toBe('Il nome della rosa');
  expect(payload.suggested).toEqual(['dewey']);
  expect(payload.coverImageBase64).toBe('JPEG');
  expect(deps.upsertLocal).toHaveBeenCalledWith(expect.objectContaining({ id: 'new' }), expect.anything());
  expect(onDone).toHaveBeenCalled();
});

test('Salva con rete assente: scheda resta compilata, errore, pulsante riattivato', async () => {
  const { el, deps, onDone } = mount();
  deps.call.mockImplementation(async () => { throw new ApiError('NETWORK', 'Nessuna connessione: riprova'); });
  input(el, 'edition').value = 'II';
  input(el, 'edition').dispatchEvent(new Event('input'));
  el.querySelector('button.save').click();
  await flush();
  expect(el.querySelector('.error').textContent).toBe('Nessuna connessione: riprova');
  expect(input(el, 'edition').value).toBe('II');
  expect(el.querySelector('button.save').disabled).toBe(false);
  expect(onDone).not.toHaveBeenCalled();
});

test('Salva senza titolo → errore, nessuna chiamata', async () => {
  const d = base(); d.book.title = '';
  const { el, deps } = mount(d);
  el.querySelector('button.save').click();
  await flush();
  expect(deps.call).not.toHaveBeenCalled();
  expect(el.querySelector('.error').textContent).toBe('Il titolo è obbligatorio');
});

test('applyEnrichment aggiorna solo i campi non toccati', () => {
  const { el, api } = mount();
  input(el, 'genre').value = 'Saggio';
  input(el, 'genre').dispatchEvent(new Event('change'));
  const enriched = base();
  enriched.book.genre = 'Romanzo'; enriched.status.genre = 'ai';
  enriched.book.plot = 'Trama breve.'; enriched.status.plot = 'ai';
  api.applyEnrichment(enriched);
  expect(input(el, 'genre').value).toBe('Saggio');
  expect(input(el, 'plot').value).toBe('Trama breve.');
  expect(field(el, 'plot').classList.contains('suggested')).toBe(true);
});

test('Elimina (edit): "Sei sicuro?" → remove, removeLocal, onDone', async () => {
  const d = base(); d.book.id = 'b1';
  const { el, deps, onDone } = mount(d, { mode: 'edit' });
  el.querySelector('button.delete').click();
  await flush();
  expect(deps.confirm).toHaveBeenCalledWith('Sei sicuro?');
  expect(deps.call).toHaveBeenCalledWith('remove', { id: 'b1' });
  expect(deps.removeLocal).toHaveBeenCalledWith('b1', expect.anything());
  expect(onDone).toHaveBeenCalled();
});

test('Elimina annullato: non succede nulla', async () => {
  const d = base(); d.book.id = 'b1';
  const { el, deps, onDone } = mount(d, { mode: 'edit' });
  deps.confirm.mockReturnValue(false);
  el.querySelector('button.delete').click();
  await flush();
  expect(deps.call).not.toHaveBeenCalled();
  expect(onDone).not.toHaveBeenCalled();
});

test('in modalità new non c\'è Elimina; il pulsante dice "Salva in biblioteca"', () => {
  const { el } = mount();
  expect(el.querySelector('button.delete')).toBeNull();
  expect(el.querySelector('button.save').textContent).toBe('Salva in biblioteca');
});

test('in modalità edit i campi già confermati non sono più gialli; la colonna d\'origine resta', async () => {
  const book = { ...base().book, id: 'b1', suggested: 'Classificazione Dewey, Genere' };
  const { el, deps } = mount({ book, status: {} }, { mode: 'edit' });
  expect(field(el, 'dewey').classList.contains('suggested')).toBe(false);
  input(el, 'genre').value = 'Saggio';
  input(el, 'genre').dispatchEvent(new Event('change'));
  el.querySelector('button.save').click();
  await flush();
  expect(deps.call.mock.calls[0][1].suggested).toEqual(['dewey']); // genere corretto a mano: non più "da AI"
});

test('nuovo libro: lo stesso newId a ogni tentativo di salvataggio', async () => {
  const { el, deps } = mount();
  deps.call.mockImplementationOnce(async () => { throw new ApiError('NETWORK', 'Nessuna connessione: riprova'); });
  el.querySelector('button.save').click();
  await flush();
  el.querySelector('button.save').click();
  await flush();
  const [first, second] = deps.call.mock.calls.map(([, p]) => p.newId);
  expect(first).toMatch(/^[0-9a-f-]{36}$/);
  expect(second).toBe(first);
});

test('il tasto Invio in un campo passa al successivo e non salva', () => {
  const { el, deps } = mount();
  const author = input(el, 'author');
  author.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(deps.call).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(input(el, 'isbn'));
});

function mountWithOwned(extraOpts = {}) {
  document.body.innerHTML = '<div id="c"></div>';
  const el = document.getElementById('c');
  const deps = {
    call: vi.fn(async (a, p) => ({ book: { ...p.book, id: 'n' } })),
    upsertLocal: vi.fn(), removeLocal: vi.fn(),
    confirm: vi.fn(() => false),
    findOwned: vi.fn(() => ({ id: 'old', title: 'Il nome della rosa' })),
  };
  renderBookForm(el, base(), { genres: [], mode: 'new', onDone: vi.fn(), deps, ...extraOpts });
  return { el, deps };
}

test('nuovo libro già in biblioteca: chiede conferma prima di salvare', async () => {
  const { el, deps } = mountWithOwned();
  el.querySelector('button.save').click();
  await flush();
  expect(deps.confirm).toHaveBeenCalledWith('Hai già questo libro in biblioteca. Salvarlo comunque?');
  expect(deps.call).not.toHaveBeenCalled();
});

test('dopo "Aggiungi comunque" (allowDuplicate) non chiede di nuovo', async () => {
  const { el, deps } = mountWithOwned({ allowDuplicate: true });
  el.querySelector('button.save').click();
  await flush();
  expect(deps.confirm).not.toHaveBeenCalled();
  expect(deps.call).toHaveBeenCalled();
});

describe('catena Dewey nella scheda', () => {
  const chainText = (el) => el.querySelector('.dewey-chain')?.textContent ?? null;
  test('mostra la catena con i nomi del dizionario', () => {
    const { el } = mount(base(), { dewey: { 800: 'Letteratura', 850: 'Letterature italiane', 853: 'Narrativa italiana' } });
    expect(chainText(el)).toBe('800 Letteratura › 850 Letterature italiane › 853 Narrativa italiana › 853.9 › 853.91 › 853.914');
  });
  test('senza dizionario mostra i soli numeri', () => {
    const { el } = mount(base());
    expect(chainText(el)).toBe('800 › 850 › 853 › 853.9 › 853.91 › 853.914');
  });
  test('si aggiorna quando si corregge il codice; codice malformato → nessuna catena', () => {
    const { el } = mount(base(), { dewey: { 900: 'Storia' } });
    input(el, 'dewey').value = '945';
    input(el, 'dewey').dispatchEvent(new Event('input'));
    expect(chainText(el)).toBe('900 Storia › 940 › 945');
    input(el, 'dewey').value = '9x';
    input(el, 'dewey').dispatchEvent(new Event('input'));
    expect(el.querySelector('.dewey-chain').hidden).toBe(true);
  });
  test('applyEnrichment con deweyNames aggiorna la catena', () => {
    const { el, api } = mount(base());
    const next = base();
    next.deweyNames = { 800: 'Letteratura' };
    api.applyEnrichment(next);
    expect(chainText(el).startsWith('800 Letteratura › 850')).toBe(true);
  });
});

test('dopo il salvataggio chiede i nomi Dewey in background, senza aspettare', async () => {
  const { el, deps, onDone } = mount();
  let release;
  deps.call.mockImplementation(async (action, p) => {
    if (action === 'fillDewey') return new Promise((r) => { release = r; }); // risposta lenta
    return { book: { ...p.book, id: 'n' } };
  });
  el.querySelector('button.save').click();
  await flush();
  expect(onDone).toHaveBeenCalled(); // non ha aspettato fillDewey
  expect(deps.call).toHaveBeenCalledWith('fillDewey', { codes: ['853.914'] });
  release({ added: 0, remaining: 0 });
});

test('un errore di fillDewey in background non disturba', async () => {
  const { el, deps, onDone } = mount();
  deps.call.mockImplementation(async (action, p) => {
    if (action === 'fillDewey') throw new ApiError('NETWORK', 'x');
    return { book: { ...p.book, id: 'n' } };
  });
  el.querySelector('button.save').click();
  await flush();
  expect(onDone).toHaveBeenCalled();
  expect(el.querySelector('.error').hidden).toBe(true);
});

describe('Fotografa copertina', () => {
  const saved = () => draft({ id: 'b1', title: 'Storia del cinema', cover: '' });
  const shoot = async (el, file = new Blob(['x'], { type: 'image/jpeg' })) => {
    const inp = el.querySelector('input[type="file"]');
    Object.defineProperty(inp, 'files', { value: [file], configurable: true });
    inp.dispatchEvent(new Event('change'));
    await flush();
  };
  const mountPhoto = (d, readPhoto = async () => 'FOTO', opts = {}) => {
    const call = vi.fn(async (action, p) => ({ book: { ...p.book, cover: 'https://drive/x' } }));
    const onCoverChanged = vi.fn();
    const m = mount(d, { mode: 'edit', onCoverChanged, ...opts, deps: { call, upsertLocal: vi.fn(), removeLocal: vi.fn(), confirm: () => true, findOwned: () => null, readPhoto } });
    return { ...m, call, onCoverChanged };
  };
  const submit = async (el) => { el.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true })); await flush(); };
  const savePayload = (call) => call.mock.calls.find((c) => c[0] === 'save')[1];

  test('apre la fotocamera posteriore', () => {
    const inp = mountPhoto(saved()).el.querySelector('input[type="file"]');
    expect(inp.getAttribute('accept')).toBe('image/*');
    expect(inp.getAttribute('capture')).toBe('environment');
  });

  test('la foto si vede subito e parte con il salvataggio', async () => {
    const { el, call, onCoverChanged } = mountPhoto(saved());
    await shoot(el);
    expect(el.querySelector('.cov').style.backgroundImage).toContain('FOTO');
    expect(call).not.toHaveBeenCalled();
    await submit(el);
    expect(savePayload(call).coverImageBase64).toBe('FOTO');
    expect(savePayload(call).book.cover).toBe('');
    expect(onCoverChanged).toHaveBeenCalledWith('b1');
  });

  test('sostituisce una copertina esistente e azzera il colore del dorso', async () => {
    const d = saved(); d.book.cover = 'https://sbagliata'; d.book.spineColor = '#112233';
    const { el, call } = mountPhoto(d);
    await shoot(el);
    expect(el.querySelector('.cov').style.backgroundImage).toContain('FOTO');
    await submit(el);
    expect(savePayload(call).book.cover).toBe('');
    expect(savePayload(call).book.spineColor).toBe('');
    expect(savePayload(call).coverImageBase64).toBe('FOTO');
  });

  test('senza foto la copertina esistente resta e il colore non si ricalcola', async () => {
    const d = saved(); d.book.cover = 'https://giusta';
    const { el, call, onCoverChanged } = mountPhoto(d);
    await submit(el);
    expect(savePayload(call).book.cover).toBe('https://giusta');
    expect(savePayload(call).coverImageBase64).toBeUndefined();
    expect(onCoverChanged).not.toHaveBeenCalled();
  });

  test('foto illeggibile: messaggio, copertina invariata, si può salvare', async () => {
    const d = saved(); d.book.cover = 'https://giusta';
    const { el, call } = mountPhoto(d, async () => { throw new Error('x'); });
    await shoot(el);
    expect(el.querySelector('.error').hidden).toBe(false);
    expect(el.querySelector('.save').disabled).toBe(false);
    await submit(el);
    expect(savePayload(call).book.cover).toBe('https://giusta');
  });

  test('ritaglio annullato: resta tutto com\'era', async () => {
    const d = saved(); d.book.cover = 'https://giusta';
    const { el, call } = mountPhoto(d, async () => null);
    await shoot(el);
    expect(el.querySelector('.error').hidden).toBe(true);
    await submit(el);
    expect(savePayload(call).book.cover).toBe('https://giusta');
    expect(savePayload(call).coverImageBase64).toBeUndefined();
  });

  test('l\'arricchimento in ritardo non copre la foto', async () => {
    const { el, api, call } = mountPhoto(saved());
    await shoot(el);
    api.applyEnrichment({ book: { cover: 'https://archivio' }, status: {} });
    expect(el.querySelector('.cov').style.backgroundImage).toContain('FOTO');
    await submit(el);
    expect(savePayload(call).book.cover).toBe('');
  });
});
