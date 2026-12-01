import { nextCamera, describeCamera } from '../../web/src/camera.js';

const cam = (deviceId, label) => ({ kind: 'videoinput', deviceId, label });
const devices = [
  cam('f', 'camera2 1, facing front'),
  cam('b0', 'camera2 0, facing back'),
  cam('b2', 'camera2 2, facing back'),
  cam('b3', 'camera2 3, facing back'),
];

test('nextCamera scorre solo le posteriori e ricomincia', () => {
  expect(nextCamera(devices, 'b0')).toBe('b2');
  expect(nextCamera(devices, 'b2')).toBe('b3');
  expect(nextCamera(devices, 'b3')).toBe('b0');
});

test('nextCamera da una camera sconosciuta parte dalla prima posteriore', () =>
  expect(nextCamera(devices, 'zzz')).toBe('b0'));

test('senza etichette scorre tutte le fotocamere', () =>
  expect(nextCamera([cam('1', ''), cam('2', '')], '1')).toBe('2'));

test('nextCamera con una sola fotocamera → null', () =>
  expect(nextCamera([cam('b0', 'camera2 0, facing back')], 'b0')).toBeNull());

test('describeCamera riassume impostazioni e capacità', () => {
  const text = describeCamera({
    label: 'camera2 0, facing back',
    settings: { width: 1920, height: 1080, focusMode: 'continuous' },
    capabilities: { focusMode: ['manual', 'continuous'] },
  });
  expect(text).toBe('camera2 0, facing back · 1920×1080 · fuoco: continuous (disponibili: manual, continuous)');
  expect(describeCamera({ label: '', settings: {}, capabilities: undefined })).toBe('(senza nome) · ?×? · fuoco: ? (disponibili: nessuna informazione)');
});
