import { formatDiag } from '../../web/src/diag.js';

test('formatDiag: una riga per archivio, chiara', () => {
  expect(formatDiag({
    googleKey: true,
    sources: [
      { name: 'google', status: 403, found: false, message: 'Blocked' },
      { name: 'openlibrary', status: 200, found: false, message: '' },
      { name: 'sbn', status: 200, found: true, message: '' },
    ],
  })).toEqual([
    'Chiave Google Books: impostata',
    'Google Books: ✗ errore HTTP 403 — Blocked',
    'Open Library: risponde, libro di prova non trovato',
    'OPAC SBN: ✓ libro trovato',
  ]);
});

test('formatDiag: nessuna risposta e chiave mancante', () =>
  expect(formatDiag({ googleKey: false, sources: [{ name: 'google', status: 0, found: false, message: 'nessuna risposta' }] }))
    .toEqual(['Chiave Google Books: NON impostata', 'Google Books: ✗ nessuna risposta']));
