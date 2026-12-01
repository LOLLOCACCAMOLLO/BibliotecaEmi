// @vitest-environment jsdom
import { getSettings, saveSettings } from '../../web/src/settings.js';

afterEach(() => vi.restoreAllMocks());

test('salva e rilegge, togliendo gli spazi', () => {
  localStorage.clear();
  saveSettings({ backendUrl: ' https://x/exec ', secret: ' abc ' });
  expect(getSettings()).toEqual({ backendUrl: 'https://x/exec', secret: 'abc' });
});

test('valori vuoti se localStorage lancia', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('bloccato'); });
  expect(getSettings()).toEqual({ backendUrl: '', secret: '' });
});

test('saveSettings non lancia se localStorage è bloccato', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('bloccato'); });
  expect(() => saveSettings({ backendUrl: 'a', secret: 'b' })).not.toThrow();
});
