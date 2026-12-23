// @vitest-environment jsdom
const cameras = [];
let handlers = null;

vi.mock('../../web/src/scan-view.js', () => ({
  mountScanView: vi.fn((el, h) => {
    handlers = h;
    const cam = { stop: vi.fn(), pause: vi.fn(), resume: vi.fn(), setMessage: vi.fn(), setQueue: vi.fn(), next: vi.fn() };
    cameras.push(cam);
    el.innerHTML = '<div class="scan"></div>';
    return cam;
  }),
}));
vi.mock('../../web/src/api.js', async (orig) => ({
  ...(await orig()),
  call: vi.fn(async () => { throw new (await orig()).ApiError('NETWORK', 'Nessuna connessione: riprova'); }),
}));

function setHidden(hidden) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeAll(async () => {
  document.body.innerHTML = `
    <main id="view"></main>
    <nav><button class="tab" data-tab="library"></button><button class="tab" data-tab="scan"></button><button class="tab" data-tab="settings"></button></nav>`;
  localStorage.setItem('appLibri.settings', JSON.stringify({ backendUrl: 'https://x/exec', secret: 's' }));
  await import('../../web/src/app.js');
});

test('bloccare lo schermo con una scheda aperta non la perde', () => {
  document.querySelector('[data-tab="scan"]').click();
  handlers.onManual();
  const title = document.querySelector('#f-title');
  title.value = 'Libro di prova';
  title.dispatchEvent(new Event('input'));
  setHidden(true);
  setHidden(false);
  expect(document.querySelector('.book-form')).not.toBeNull();
  expect(document.querySelector('#f-title').value).toBe('Libro di prova');
});

test('con la fotocamera accesa: nascosta → stop; di nuovo visibile → riaccesa', () => {
  document.querySelector('[data-tab="scan"]').click();
  const before = cameras.length;
  const cam = cameras[before - 1];
  setHidden(true);
  expect(cam.stop).toHaveBeenCalled();
  setHidden(false);
  expect(cameras.length).toBe(before + 1);
  expect(document.querySelector('.scan')).not.toBeNull();
});

test('ISBN digitato a mano: stessa ricerca di un codice scansionato', async () => {
  const { call } = await import('../../web/src/api.js');
  document.querySelector('[data-tab="scan"]').click();
  call.mockClear();
  await handlers.onTypedIsbn('9788845927614');
  expect(call).toHaveBeenCalledWith('lookupIsbn', { isbn: '9788845927614' });
});

describe('scansione rapida', () => {
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const lookup = ({ isbn }) => ({ book: { title: `Libro ${isbn}`, author: 'A', isbn, source: 'ISBN' }, status: {} });
  let call;
  beforeEach(async () => {
    ({ call } = await import('../../web/src/api.js'));
    call.mockReset();
    call.mockImplementation(async (action, p) => {
      if (action === 'lookupIsbn') return lookup(p);
      if (action === 'enrich') return p.draft;
      if (action === 'save') return { book: { ...p.book, id: p.newId } };
      if (action === 'catalog') return { books: [], genres: [], dewey: {} };
      return {};
    });
    document.querySelector('[data-tab="scan"]').click();
  });

  test('accesa: due codici di fila vanno in coda e la fotocamera resta aperta', async () => {
    handlers.onQuickToggle(true);
    handlers.onBarcode('9788845927614');
    handlers.onBarcode('9788845927614'); // ancora inquadrato
    handlers.onBarcode('9788829715862');
    await tick();
    expect(document.querySelector('.scan')).not.toBeNull();
    expect(call.mock.calls.filter((c) => c[0] === 'lookupIsbn')).toHaveLength(2);
    expect(document.querySelector('[data-tab="scan"]').dataset.queue).toBe('2');
  });

  test('dalla coda: apri, salva, e il libro esce dalla coda', async () => {
    handlers.onOpenQueue();
    expect(document.querySelectorAll('.queue-row')).toHaveLength(2);
    document.querySelector('.queue-main').click();
    expect(document.querySelector('#f-title').value).toBe('Libro 9788845927614');
    document.querySelector('.cancel').click(); // Annulla: resta in coda
    expect(document.querySelectorAll('.queue-row')).toHaveLength(2);
    document.querySelector('.queue-main').click();
    document.querySelector('.book-form').dispatchEvent(new Event('submit', { cancelable: true }));
    await tick();
    expect(document.querySelectorAll('.queue-row')).toHaveLength(1);
  });

  test('salva tutte: coda vuota e conferma', async () => {
    handlers.onOpenQueue();
    document.querySelector('.queue-save').click();
    await tick();
    expect(document.querySelectorAll('.queue-row')).toHaveLength(0);
    expect(document.querySelector('.queue-note').textContent).toBe('1 libro salvato.');
    expect(document.querySelector('[data-tab="scan"]').dataset.queue).toBeUndefined();
  });

  test('spenta: un codice apre subito la scheda, come prima', async () => {
    handlers.onQuickToggle(false);
    await handlers.onBarcode('9788845932496');
    expect(document.querySelector('.book-form')).not.toBeNull();
  });
});
