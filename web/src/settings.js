// Impostazioni sul telefono: URL del backend e codice segreto.
const KEY = 'appLibri.settings';

/** @returns {{backendUrl: string, secret: string}} */
export function getSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { backendUrl: String(s.backendUrl ?? '').trim(), secret: String(s.secret ?? '').trim() };
  } catch {
    return { backendUrl: '', secret: '' };
  }
}

export function saveSettings({ backendUrl, secret }) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ backendUrl: String(backendUrl ?? '').trim(), secret: String(secret ?? '').trim() }));
  } catch {
    /* archiviazione bloccata: le impostazioni valgono solo per questa sessione */
  }
}
