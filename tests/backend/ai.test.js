import {
  buildVisionRequest, parseVisionResponse, buildPlotRequest, parsePlotResponse,
  buildClassifyRequest, parseClassifyResponse, AiError,
} from '../../backend/src/ai.js';

const cfg = { apiKey: 'sk-test', modelVision: 'claude-sonnet-5-5', modelText: 'claude-haiku-5-5' };
const ok = (obj) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(obj) }] });

test('buildVisionRequest: endpoint, header, modello, immagine, schema', () => {
  const req = buildVisionRequest('BASE64DATA', cfg);
  expect(req.url).toBe('https://api.anthropic.com/v1/messages');
  expect(req.method).toBe('post');
  expect(req.muteHttpExceptions).toBe(true);
  expect(req.headers).toEqual({ 'x-api-key': 'sk-test', 'anthropic-version': '2026-10-21', 'content-type': 'application/json' });
  const body = JSON.parse(req.payload);
  expect(body.model).toBe('claude-sonnet-5-5');
  const content = body.messages[0].content;
  expect(content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'BASE64DATA' } });
  expect(content[1].type).toBe('text');
  expect(body.output_config.format.type).toBe('json_schema');
  const schema = body.output_config.format.schema;
  expect(schema.required).toEqual(['title', 'author', 'publisher']);
  expect(schema.additionalProperties).toBe(false);
  expect(body).not.toHaveProperty('temperature');
});

test('con un modello diverso (es. Opus impostato dal manutentore) resta il fallback lato server', () => {
  const req = buildVisionRequest('B64', { ...cfg, modelVision: 'claude-opus-5-5' });
  const body = JSON.parse(req.payload);
  expect(body).not.toHaveProperty('thinking');
  expect(body.fallbacks).toBe('default');
  expect(req.headers['anthropic-beta']).toBe('server-side-fallback-2026-07-01');
});

test('vision senza ragionamento (più veloce): Sonnet 5.5 usa thinking between_tools, senza fallbacks', () => {
  const req = buildVisionRequest('B64', cfg);
  const body = JSON.parse(req.payload);
  expect(body.thinking).toEqual({ type: 'between_tools' });
  expect(body).not.toHaveProperty('fallbacks');
  expect(req.headers).not.toHaveProperty('anthropic-beta');
  expect(body.max_tokens).toBeLessThanOrEqual(512);
});

test('trama con Haiku 5.5 senza ragionamento (thinking disabled)', () => {
  const body = JSON.parse(buildPlotRequest({ title: 'T' }, cfg).payload);
  expect(body.thinking).toEqual({ type: 'disabled' });
});

test('buildPlotRequest usa il modello testo e la descrizione grezza', () => {
  const req = buildPlotRequest({ title: 'T', author: 'A', plot: 'Descrizione lunga' }, cfg);
  const body = JSON.parse(req.payload);
  expect(body.model).toBe('claude-haiku-5-5');
  expect(req.headers).not.toHaveProperty('anthropic-beta'); // Haiku: nessun fallback lato server
  expect(body).not.toHaveProperty('fallbacks');
  const text = body.messages[0].content[0].text;
  expect(text).toContain('Descrizione lunga');
  expect(text).toMatch(/3 righe/);
});

test('parseVisionResponse ok', () =>
  expect(parseVisionResponse(200, ok({ title: 'Il Gattopardo', author: 'Tomasi', publisher: '' })))
    .toEqual({ title: 'Il Gattopardo', author: 'Tomasi', publisher: '' }));

test('parsePlotResponse tronca a 300 caratteri sull\'ultimo spazio', () => {
  const long = ('parola ').repeat(80);
  const { plot } = parsePlotResponse(200, ok({ plot: long }));
  expect(plot.length).toBeLessThanOrEqual(300);
  expect(plot.endsWith('parola') || plot.endsWith('…')).toBe(true);
});

test('parseClassifyResponse: genere fuori elenco e Dewey malformato → vuoti', () => {
  const genres = ['Romanzo', 'Saggio'];
  expect(parseClassifyResponse(200, ok({ dewey: '853.914', genre: 'Romanzo' }), genres)).toEqual({ dewey: '853.914', genre: 'Romanzo' });
  expect(parseClassifyResponse(200, ok({ dewey: '85A', genre: 'Fantasy' }), genres)).toEqual({ dewey: '', genre: '' });
});

test('buildClassifyRequest elenca i generi ammessi', () => {
  const body = JSON.parse(buildClassifyRequest({ title: 'T' }, ['Romanzo', 'Saggio'], cfg).payload);
  expect(body.model).toBe('claude-sonnet-5-5');
  expect(body.output_config.format.schema.properties.genre.enum).toEqual(['Romanzo', 'Saggio', '']);
});

test.each([
  ['401', 401, ok({ title: 'X' })],
  ['429', 429, ok({ title: 'X' })],
  ['refusal', 200, { stop_reason: 'refusal', content: [] }],
  ['non JSON', 200, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'non json' }] }],
  ['titolo vuoto', 200, ok({ title: '', author: '', publisher: '' })],
])('parseVisionResponse lancia AiError: %s', (_n, status, json) => {
  expect(() => parseVisionResponse(status, json)).toThrow(AiError);
});

describe('nomi Dewey', () => {
  test('buildDeweyNamesRequest: Sonnet senza ragionamento, schema names[{code,name}], codici nel testo', async () => {
    const { buildDeweyNamesRequest } = await import('../../backend/src/ai.js');
    const body = JSON.parse(buildDeweyNamesRequest(['800', '853.914'], cfg).payload);
    expect(body.model).toBe('claude-sonnet-5-5');
    expect(body.thinking).toEqual({ type: 'between_tools' });
    const s = body.output_config.format.schema;
    expect(s.required).toEqual(['names']);
    expect(s.properties.names.items.required).toEqual(['code', 'name']);
    expect(body.messages[0].content[0].text).toContain('853.914');
  });
  test('parseDeweyNamesResponse ignora codici non richiesti e nomi vuoti', async () => {
    const { parseDeweyNamesResponse } = await import('../../backend/src/ai.js');
    const json = ok({ names: [{ code: '800', name: 'Letteratura' }, { code: '999', name: 'Intruso' }, { code: '850', name: ' ' }] });
    expect(parseDeweyNamesResponse(200, json, ['800', '850'])).toEqual({ 800: 'Letteratura' });
  });
});
