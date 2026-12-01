import { readConfig } from '../../backend/src/config.js';
import { coverThumbnailUrl } from '../../backend/src/drive.js';

test('readConfig legge le Script Properties con i modelli predefiniti', () => {
  const props = { getProperty: (k) => ({ SECRET: 's', ANTHROPIC_API_KEY: 'k', SHEET_ID: 'sh', DRIVE_FOLDER_ID: 'd' })[k] ?? null };
  expect(readConfig(props)).toEqual({
    secret: 's', apiKey: 'k', modelVision: 'claude-sonnet-5-5', modelText: 'claude-haiku-5-5',
    googleBooksKey: '', sheetId: 'sh', driveFolderId: 'd',
  });
});

test('readConfig rispetta i modelli impostati dal manutentore', () => {
  const props = { getProperty: (k) => ({ MODEL_VISION: 'claude-opus-5-5', MODEL_TEXT: 'claude-sonnet-5-5' })[k] ?? null };
  const c = readConfig(props);
  expect(c.modelVision).toBe('claude-opus-5-5');
  expect(c.modelText).toBe('claude-sonnet-5-5');
});

test('URL miniatura Drive nel formato della spec', () =>
  expect(coverThumbnailUrl('ABC')).toBe('https://drive.google.com/thumbnail?id=ABC&sz=w400'));
