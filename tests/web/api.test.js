// @vitest-environment jsdom
import { call, ApiError } from '../../web/src/api.js';
import { saveSettings } from '../../web/src/settings.js';

beforeEach(() => {
  localStorage.clear();
  saveSettings({ backendUrl: 'https://script.google.com/macros/s/X/exec', secret: 'S3CRET' });
});
afterEach(() => vi.unstubAllGlobals());

test('POST text/plain con secret nel corpo, non nell\'URL', async () => {
  const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, data: { books: [] } }) }));
  vi.stubGlobal('fetch', fetchMock);
  const data = await call('catalog', {});
  expect(data).toEqual({ books: [] });
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('https://script.google.com/macros/s/X/exec');
  expect(url).not.toContain('S3CRET');
  expect(init.method).toBe('POST');
  expect(init.headers).toEqual({ 'Content-Type': 'text/plain;charset=utf-8' });
  expect(init.redirect).toBe('follow');
  expect(init.signal).toBeInstanceOf(AbortSignal);
  expect(JSON.parse(init.body)).toEqual({ secret: 'S3CRET', action: 'catalog', payload: {} });
});

test('fetch che lancia → ApiError NETWORK', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
  await expect(call('catalog')).rejects.toMatchObject({ code: 'NETWORK', message: 'Nessuna connessione: riprova' });
});

test('risposta HTTP non ok o non JSON → ApiError NETWORK', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => { throw new Error(); } })));
  await expect(call('catalog')).rejects.toMatchObject({ code: 'NETWORK' });
});

test('{ok:false} → ApiError con codice e messaggio del server', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Codice segreto non valido' } }) })));
  const err = await call('catalog').catch((e) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect(err.code).toBe('UNAUTHORIZED');
  expect(err.message).toBe('Codice segreto non valido');
});

test('richiesta bloccata oltre 30 s → ApiError NETWORK (non resta appesa)', async () => {
  vi.useFakeTimers();
  // Una richiesta che non risponde mai, a meno che venga annullata.
  vi.stubGlobal('fetch', vi.fn((url, init) => new Promise((_, reject) => {
    init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  })));
  let settled = null;
  call('save', {}).then(() => { settled = 'ok'; }, (e) => { settled = e; });
  await vi.advanceTimersByTimeAsync(30_000);
  vi.useRealTimers();
  expect(settled).toMatchObject({ code: 'NETWORK' });
});

test('senza impostazioni → NOT_CONFIGURED senza chiamate', async () => {
  localStorage.clear();
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  await expect(call('catalog')).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  expect(fetchMock).not.toHaveBeenCalled();
});
