// Client del backend Apps Script.
import { getSettings } from './settings.js';

export class ApiError extends Error {
  /** @param {string} code ErrorCode del server | 'NETWORK' | 'NOT_CONFIGURED' */
  constructor(code, message) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

const NETWORK = 'Nessuna connessione: riprova';
const TIMEOUT_MS = 30_000;

/**
 * @param {string} action
 * @param {object} [payload]
 * @returns {Promise<any>} il campo data della risposta
 */
export async function call(action, payload = {}) {
  const { backendUrl, secret } = getSettings();
  if (!backendUrl || !secret) throw new ApiError('NOT_CONFIGURED', 'Imposta indirizzo del servizio e codice segreto in Impostazioni');
  // Con poco segnale una richiesta può restare appesa per minuti: dopo 30 s si annulla.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let json;
  try {
    // text/plain: Apps Script non risponde al preflight CORS.
    const res = await fetch(backendUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret, action, payload }),
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) throw new Error();
    json = await res.json();
  } catch {
    throw new ApiError('NETWORK', NETWORK);
  } finally {
    clearTimeout(timer);
  }
  if (!json?.ok) throw new ApiError(json?.error?.code ?? 'INTERNAL', json?.error?.message ?? 'Errore imprevisto');
  return json.data;
}
