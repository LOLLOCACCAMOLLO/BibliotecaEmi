// Configurazione dalle Script Properties (le chiavi non arrivano mai al telefono).

/** @param {{getProperty(key: string): string|null}} props */
export function readConfig(props) {
  const get = (k, def = '') => {
    const v = props.getProperty(k);
    return v === null || v === undefined || String(v).trim() === '' ? def : String(v).trim();
  };
  return {
    secret: get('SECRET'),
    apiKey: get('ANTHROPIC_API_KEY'),
    modelVision: get('MODEL_VISION', 'claude-sonnet-5-5'),
    modelText: get('MODEL_TEXT', 'claude-haiku-5-5'),
    googleBooksKey: get('GOOGLE_BOOKS_KEY'),
    sheetId: get('SHEET_ID'),
    driveFolderId: get('DRIVE_FOLDER_ID'),
  };
}
