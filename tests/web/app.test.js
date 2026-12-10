// @vitest-environment jsdom
const cameras = [];
let handlers = null;

vi.mock('../../web/src/scan-view.js', () => ({
  mountScanView: vi.fn((el, h) => {
    handlers = h;
    const cam = { stop: vi.fn(), pause: vi.fn(), resume: vi.fn(), setMessage: vi.fn() };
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
