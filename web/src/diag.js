// Testo del pulsante "Verifica fonti" (Impostazioni).
const LABEL = { google: 'Google Books', openlibrary: 'Open Library', sbn: 'OPAC SBN' };

/** @returns {string[]} righe leggibili */
export function formatDiag({ googleKey, sources }) {
  const lines = [`Chiave Google Books: ${googleKey ? 'impostata' : 'NON impostata'}`];
  for (const s of sources ?? []) {
    const label = LABEL[s.name] ?? s.name;
    if (s.found) lines.push(`${label}: ✓ libro trovato`);
    else if (!s.status) lines.push(`${label}: ✗ ${s.message || 'nessuna risposta'}`);
    else if (s.status !== 200) lines.push(`${label}: ✗ errore HTTP ${s.status}${s.message ? ` — ${s.message}` : ''}`);
    else lines.push(`${label}: risponde, libro di prova non trovato`);
  }
  return lines;
}
