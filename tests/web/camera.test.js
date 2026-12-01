import { chooseBackCamera, videoConstraints, focusConstraints } from '../../web/src/camera.js';

const cam = (deviceId, label) => ({ kind: 'videoinput', deviceId, label });

test('Android Samsung: sceglie la principale "camera2 0", non grandangolare/macro', () => {
  const devices = [
    cam('a', 'camera2 1, facing front'),
    cam('b', 'camera2 2, facing back'),
    cam('c', 'camera2 0, facing back'),
    cam('d', 'camera2 3, facing back'),
  ];
  expect(chooseBackCamera(devices)).toBe('c');
});

test('iPhone: preferisce "Back Camera" a ultra-grandangolare e teleobiettivo', () => {
  const devices = [
    cam('u', 'Back Ultra Wide Camera'), cam('t', 'Back Telephoto Camera'), cam('m', 'Back Camera'), cam('f', 'Front Camera'),
  ];
  expect(chooseBackCamera(devices)).toBe('m');
});

test('etichette generiche: esclude wide/macro/tele/depth', () => {
  const devices = [cam('w', 'rear wide camera'), cam('x', 'macro back'), cam('y', 'back camera main')];
  expect(chooseBackCamera(devices)).toBe('y');
});

test('etichette in italiano ("posteriore")', () =>
  expect(chooseBackCamera([cam('f', 'Fotocamera anteriore'), cam('p', 'Fotocamera posteriore')])).toBe('p'));

test('nessuna informazione utile → null (si tiene facingMode environment)', () => {
  expect(chooseBackCamera([cam('1', ''), cam('2', '')])).toBeNull();
  expect(chooseBackCamera([])).toBeNull();
  expect(chooseBackCamera([{ kind: 'audioinput', deviceId: 'a', label: 'mic back' }])).toBeNull();
});

test('vincoli video: Full HD ideale, posteriore o deviceId esatto', () => {
  expect(videoConstraints()).toEqual({ facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } });
  expect(videoConstraints('c')).toEqual({ deviceId: { exact: 'c' }, width: { ideal: 1920 }, height: { ideal: 1080 } });
});

test('messa a fuoco continua solo se supportata', () => {
  expect(focusConstraints({ focusMode: ['manual', 'continuous'] })).toEqual({ advanced: [{ focusMode: 'continuous' }] });
  expect(focusConstraints({ focusMode: ['manual'] })).toBeNull();
  expect(focusConstraints({})).toBeNull();
  expect(focusConstraints(undefined)).toBeNull();
});
