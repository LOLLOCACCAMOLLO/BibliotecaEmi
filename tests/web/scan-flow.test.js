import { createScanFlow } from '../../web/src/scan-flow.js';
import { ApiError } from '../../web/src/api.js';

const draftOf = (book, status = {}) => ({ book, status });

function setup({ owned = null, responses = {} } = {}) {
  const form = { applyEnrichment: vi.fn() };
  const ui = {
    showOwned: vi.fn(), showForm: vi.fn(() => form), showError: vi.fn(), showBusy: vi.fn(), resumeScanning: vi.fn(),
  };
  const call = vi.fn(async (action, payload) => {
    const r = responses[action];
    if (r instanceof Error) throw r;
    return typeof r === 'function' ? r(payload) : r;
  });
  const findOwnedLocal = vi.fn(() => owned);
  const flow = createScanFlow({ call, findOwnedLocal, loadCatalog: () => ({ genres: ['Romanzo'] }), ui });
  return { flow, ui, call, form, findOwnedLocal };
}

test('codice non ISBN → errore, nessuna chiamata, scansione ripresa', async () => {
  const { flow, ui, call } = setup();
  await flow.onBarcode('9771120501004');
  expect(ui.showError).toHaveBeenCalledWith('Questo codice non è un ISBN');
  expect(ui.resumeScanning).toHaveBeenCalled();
  expect(call).not.toHaveBeenCalled();
});

test('libro già presente (codice) → showOwned, nessuna chiamata', async () => {
  const owned = { id: '1', title: 'X' };
  const { flow, ui, call, findOwnedLocal } = setup({ owned });
  await flow.onBarcode('978-88-452-9261-3');
  expect(findOwnedLocal).toHaveBeenCalledWith({ isbn: '9788845292613' });
  expect(ui.showOwned).toHaveBeenCalledWith(owned, expect.objectContaining({ onAddAnyway: expect.any(Function) }));
  expect(call).not.toHaveBeenCalled();
});

test('"Aggiungi comunque" continua con lookupIsbn', async () => {
  const d = draftOf({ title: 'X', isbn: '9788845292613' });
  const { flow, ui, call } = setup({ owned: { id: '1' }, responses: { lookupIsbn: d, enrich: d } });
  await flow.onBarcode('9788845292613');
  await ui.showOwned.mock.calls[0][1].onAddAnyway();
  expect(call).toHaveBeenCalledWith('lookupIsbn', { isbn: '9788845292613' });
  expect(ui.showForm).toHaveBeenCalledWith(d, { allowDuplicate: true });
});

test('copertina: dopo lookupTitle ricontrolla con titolo/ISBN dell\'archivio', async () => {
  const owned = { id: '7' };
  const id = { title: 'Gattopardo', author: 'Tomasi', publisher: '' };
  const d = draftOf({ title: 'Il Gattopardo', author: 'Giuseppe Tomasi di Lampedusa', isbn: '9788807900426' });
  const { flow, ui, findOwnedLocal } = setup({ responses: { identifyCover: id, lookupTitle: d } });
  findOwnedLocal.mockImplementation((p) => (p.isbn === '9788807900426' ? owned : null));
  await flow.onCoverFrame('JPEG');
  expect(ui.showOwned).toHaveBeenCalledWith(owned, expect.any(Object));
  expect(ui.showForm).not.toHaveBeenCalled();
});

test('copertina: dopo 3 errori di fila la scansione automatica si ferma', async () => {
  const { flow, ui } = setup({ responses: { identifyCover: new ApiError('UNREADABLE', 'Non riesco a leggere il titolo') } });
  await flow.onCoverFrame('A');
  await flow.onCoverFrame('B');
  expect(ui.resumeScanning).toHaveBeenCalledTimes(2);
  await flow.onCoverFrame('C');
  expect(ui.resumeScanning).toHaveBeenCalledTimes(2);
  expect(ui.showError).toHaveBeenLastCalledWith('Copertina non riconosciuta: usa il codice o tocca "Inserisci a mano"');
  flow.resetCoverFailures();
  await flow.onCoverFrame('D');
  expect(ui.resumeScanning).toHaveBeenCalledTimes(3);
});

test('copertina: AI non disponibile (credito finito) ferma subito la scansione automatica', async () => {
  const msg = 'Riconoscimento non disponibile: usa il codice o inserisci a mano';
  const { flow, ui } = setup({ responses: { identifyCover: new ApiError('AI_UNAVAILABLE', msg) } });
  await flow.onCoverFrame('A');
  expect(ui.showError).toHaveBeenCalledWith(msg);
  expect(ui.resumeScanning).not.toHaveBeenCalled();
});

test('libro nuovo (codice): lookupIsbn → showForm → enrich → applyEnrichment', async () => {
  const d = draftOf({ title: 'X' });
  const enriched = draftOf({ title: 'X', plot: 'P' });
  const { flow, ui, call, form } = setup({ responses: { lookupIsbn: d, enrich: enriched } });
  await flow.onBarcode('9788845292613');
  expect(ui.showForm).toHaveBeenCalledWith(d, {});
  expect(call).toHaveBeenCalledWith('enrich', { draft: d, genres: ['Romanzo'] });
  expect(form.applyEnrichment).toHaveBeenCalledWith(enriched);
});

test('enrich che fallisce non blocca la scheda', async () => {
  const d = draftOf({ title: 'X' });
  const { flow, ui, form } = setup({ responses: { lookupIsbn: d, enrich: new ApiError('AI_UNAVAILABLE', 'x') } });
  await flow.onBarcode('9788845292613');
  expect(ui.showForm).toHaveBeenCalled();
  expect(form.applyEnrichment).not.toHaveBeenCalled();
  expect(ui.showError).not.toHaveBeenCalled();
});

test('lookupIsbn senza rete → errore e scansione ripresa', async () => {
  const { flow, ui } = setup({ responses: { lookupIsbn: new ApiError('NETWORK', 'Nessuna connessione: riprova') } });
  await flow.onBarcode('9788845292613');
  expect(ui.showError).toHaveBeenCalledWith('Nessuna connessione: riprova');
  expect(ui.resumeScanning).toHaveBeenCalled();
  expect(ui.showForm).not.toHaveBeenCalled();
});

test('libro sconosciuto: la scheda si apre comunque con l\'ISBN', async () => {
  const d = draftOf({ title: '', isbn: '9788845292613' }, { title: 'missing', isbn: 'archive' });
  const { flow, ui } = setup({ responses: { lookupIsbn: d, enrich: d } });
  await flow.onBarcode('9788845292613');
  expect(ui.showForm).toHaveBeenCalledWith(d, {});
});

test('copertina: identify → busy con titolo/autore → lookupTitle → showForm con immagine → enrich', async () => {
  const id = { title: 'Il Gattopardo', author: 'Tomasi', publisher: 'Feltrinelli' };
  const d = draftOf({ title: 'Il Gattopardo' });
  const { flow, ui, call } = setup({ responses: { identifyCover: id, lookupTitle: d, enrich: d } });
  await flow.onCoverFrame('JPEG');
  expect(call).toHaveBeenCalledWith('identifyCover', { imageBase64: 'JPEG' });
  expect(ui.showBusy).toHaveBeenCalledWith('Trovato: Il Gattopardo — Tomasi. Cerco i dettagli…');
  expect(call).toHaveBeenCalledWith('lookupTitle', id);
  expect(ui.showForm).toHaveBeenCalledWith(d, { coverImageBase64: 'JPEG' });
  expect(call).toHaveBeenCalledWith('enrich', { draft: d, genres: ['Romanzo'] });
});

test('copertina di un libro già presente → showOwned', async () => {
  const owned = { id: '9' };
  const { flow, ui, findOwnedLocal } = setup({ owned, responses: { identifyCover: { title: 'T', author: 'A', publisher: '' } } });
  await flow.onCoverFrame('JPEG');
  expect(findOwnedLocal).toHaveBeenCalledWith({ title: 'T', author: 'A' });
  expect(ui.showOwned).toHaveBeenCalledWith(owned, expect.any(Object));
});

test('lookupTitle che fallisce → scheda con i dati letti dalla copertina', async () => {
  const id = { title: 'Libro raro', author: 'Autore', publisher: 'Ed' };
  const { flow, ui } = setup({ responses: { identifyCover: id, lookupTitle: new ApiError('NETWORK', 'x'), enrich: new ApiError('NETWORK', 'x') } });
  await flow.onCoverFrame('JPEG');
  const [d, opts] = ui.showForm.mock.calls[0];
  expect(d.book).toMatchObject({ title: 'Libro raro', author: 'Autore', publisher: 'Ed', source: 'Copertina' });
  expect(d.status).toMatchObject({ title: 'ai', author: 'ai', publisher: 'ai' });
  expect(opts).toEqual({ coverImageBase64: 'JPEG' });
});

test('eventi ripetuti mentre si lavora vengono ignorati', async () => {
  let resolve;
  const d = draftOf({ title: 'X' });
  const { flow, call } = setup({ responses: { lookupIsbn: () => new Promise((r) => { resolve = r; }), enrich: d } });
  const first = flow.onBarcode('9788845292613');
  await flow.onBarcode('9788845292613');
  resolve(d);
  await first;
  expect(call.mock.calls.filter(([a]) => a === 'lookupIsbn')).toHaveLength(1);
});
