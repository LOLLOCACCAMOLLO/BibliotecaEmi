// Normalizzazione dei testi per i confronti.

/** Minuscolo, senza accenti, punteggiatura → spazi, spazi compressi. */
export function normalizeText(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Chiave autore indipendente dall'ordine ("Cognome, Nome" = "Nome Cognome"). */
export function authorKey(s) {
  return normalizeText(s).split(' ').filter(Boolean).sort().join(' ');
}
