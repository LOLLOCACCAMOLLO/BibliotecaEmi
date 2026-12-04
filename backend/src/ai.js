// Richieste e parsing delle risposte Claude (HTTP grezzo da Apps Script).

export class AiError extends Error {
  /** @param {{unreadable?: boolean}} [opts] unreadable: l'AI funziona ma il titolo non si legge */
  constructor(message, opts = {}) {
    super(message);
    this.name = 'AiError';
    this.unreadable = Boolean(opts.unreadable);
  }
}

const API_URL = 'https://api.anthropic.com/v1/messages';
const PLOT_MAX = 300;

/** Modelli con fallback lato server (beta) per le risposte di rifiuto. */
const FALLBACK_MODELS = /^claude-(sonnet-5-5|opus-5-5|opus-5|fable-5-[12])$/;

/**
 * Ragionamento spento dove il modello lo permette: leggere una copertina o riassumere una trama
 * non ne ha bisogno, e senza la risposta arriva in pochi secondi in meno.
 * Sonnet 5.5 rifiuta "disabled" e usa "between_tools"; Haiku 5.5 accetta "disabled" (effort ≤ high).
 */
function thinkingFor(model) {
  if (/^claude-sonnet-5-5$/.test(model)) return { type: 'between_tools' };
  if (/^claude-haiku-5-5$/.test(model)) return { type: 'disabled' };
  return null; // altri modelli: comportamento predefinito
}

function request(model, content, schema, cfg, { maxTokens = 2048 } = {}) {
  const headers = { 'x-api-key': cfg.apiKey, 'anthropic-version': '2026-10-21', 'content-type': 'application/json' };
  const thinking = thinkingFor(model);
  const body = {
    model,
    max_tokens: thinking ? maxTokens : 2048,
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content }],
  };
  if (thinking) body.thinking = thinking;
  // Il fallback lato server rimanda la stessa richiesta a un altro modello, che potrebbe non
  // accettare "between_tools": lo si usa solo quando il ragionamento è quello predefinito.
  if (!thinking && FALLBACK_MODELS.test(model)) {
    headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
    body.fallbacks = 'default';
  }
  return { url: API_URL, method: 'post', headers, payload: JSON.stringify(body), muteHttpExceptions: true };
}

const objectSchema = (properties) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

/** Estrae il JSON della risposta, o lancia AiError. */
function readJson(status, json) {
  if (status !== 200) throw new AiError(`AI HTTP ${status}`);
  if (!json || json.stop_reason === 'refusal') throw new AiError('AI: richiesta rifiutata');
  const block = (json.content ?? []).find((b) => b.type === 'text');
  if (!block) throw new AiError('AI: risposta senza testo');
  try {
    return JSON.parse(block.text);
  } catch {
    throw new AiError('AI: JSON non valido');
  }
}

const s = (v) => (typeof v === 'string' ? v.trim() : '');

const bookContext = (book) =>
  [
    `Titolo: ${s(book.title)}`,
    book.author && `Autore: ${s(book.author)}`,
    book.publisher && `Editore: ${s(book.publisher)}`,
    book.year && `Anno: ${s(book.year)}`,
  ].filter(Boolean).join('\n');

export function buildVisionRequest(imageBase64, cfg) {
  return request(
    cfg.modelVision,
    [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imageBase64 } },
      {
        type: 'text',
        text:
          'Leggi la copertina o il frontespizio di questo libro. Restituisci titolo (con sottotitolo), ' +
          'autore ed editore esattamente come stampati; stringa vuota se non leggibili. Non indovinare.',
      },
    ],
    objectSchema({ title: { type: 'string' }, author: { type: 'string' }, publisher: { type: 'string' } }),
    cfg,
    { maxTokens: 400 },
  );
}

export function parseVisionResponse(status, json) {
  const r = readJson(status, json);
  const out = { title: s(r.title), author: s(r.author), publisher: s(r.publisher) };
  if (!out.title) throw new AiError('AI: titolo non leggibile', { unreadable: true });
  return out;
}

export function buildPlotRequest(book, cfg) {
  const source = s(book.plot)
    ? `Descrizione ufficiale:\n${s(book.plot)}`
    : 'Non c\'è una descrizione ufficiale: usa solo ciò che sai con certezza di questo libro; se non lo conosci restituisci stringa vuota.';
  return request(
    cfg.modelText,
    [{
      type: 'text',
      text:
        `${bookContext(book)}\n\n${source}\n\n` +
        `Scrivi la trama in italiano in al massimo 3 righe (massimo ${PLOT_MAX} caratteri). Non inventare nulla.`,
    }],
    objectSchema({ plot: { type: 'string' } }),
    cfg,
  );
}

/** Accorcia un testo a PLOT_MAX caratteri sull'ultimo spazio. */
export function clipPlot(text) {
  const plot = s(text);
  if (plot.length <= PLOT_MAX) return plot;
  const cut = plot.slice(0, PLOT_MAX - 1);
  const i = cut.lastIndexOf(' ');
  return (i > 0 ? cut.slice(0, i) : cut) + '…';
}

export function parsePlotResponse(status, json) {
  return { plot: clipPlot(readJson(status, json).plot) };
}

export function buildClassifyRequest(book, genres, cfg) {
  return request(
    cfg.modelVision,
    [{
      type: 'text',
      text:
        `${bookContext(book)}\n\n` +
        'Indica la Classificazione Decimale Dewey più specifica possibile per questo libro (es. 853.914) ' +
        `e il genere scelto SOLO da quest'elenco: ${genres.join(', ')}. ` +
        'Usa stringa vuota per ciò di cui non sei sicuro.',
    }],
    objectSchema({ dewey: { type: 'string' }, genre: { type: 'string', enum: [...genres, ''] } }),
    cfg,
  );
}

export function parseClassifyResponse(status, json, genres) {
  const r = readJson(status, json);
  const dewey = /^\d{3}(\.\d+)?$/.test(s(r.dewey)) ? s(r.dewey) : '';
  const genre = genres.includes(s(r.genre)) ? s(r.genre) : '';
  return { dewey, genre };
}

/** Nomi in italiano dei livelli Dewey indicati (solo quelli che mancano nel dizionario). */
export function buildDeweyNamesRequest(codes, cfg) {
  return request(
    cfg.modelVision,
    [{
      type: 'text',
      text:
        'Per ciascuno di questi codici della Classificazione Decimale Dewey scrivi il nome della classe, ' +
        'divisione o sezione in italiano, breve come nelle edizioni italiane (es. 800 → Letteratura, ' +
        '850 → Letterature italiana, sarda, dalmata, romena, ladina; 853 → Narrativa italiana). ' +
        'Per i codici con decimali indica cosa specificano (es. periodo o forma). ' +
        `Se non sei sicuro di un codice lascia il nome vuoto. Codici: ${codes.join(', ')}`,
    }],
    objectSchema({
      names: {
        type: 'array',
        items: { type: 'object', properties: { code: { type: 'string' }, name: { type: 'string' } }, required: ['code', 'name'], additionalProperties: false },
      },
    }),
    cfg,
    { maxTokens: 4096 },
  );
}

/** @returns {Record<string,string>} solo codici richiesti e nomi non vuoti */
export function parseDeweyNamesResponse(status, json, codes) {
  const asked = new Set(codes);
  const out = {};
  for (const item of readJson(status, json).names ?? []) {
    const code = s(item?.code);
    const name = s(item?.name);
    if (asked.has(code) && name) out[code] = name;
  }
  return out;
}
