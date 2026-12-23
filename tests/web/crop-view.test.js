// @vitest-environment jsdom
import { openCropView } from '../../web/src/crop-view.js';

const quad = () => [{ x: 10, y: 10 }, { x: 90, y: 10 }, { x: 90, y: 190 }, { x: 10, y: 190 }];
function mount(found = true) {
  document.body.innerHTML = '';
  const photo = document.createElement('canvas');
  photo.width = 100; photo.height = 200;
  photo.getContext = () => null;
  HTMLCanvasElement.prototype.getContext = () => null;
  const result = openCropView(document.body, { photo, quad: quad(), found });
  return { result, el: document.querySelector('.crop'), handles: [...document.querySelectorAll('.crop-handle')] };
}
const pointer = (el, type, x, y) => el.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { clientX: x, clientY: y, pointerId: 1 }));
const drag = (el, dx, dy) => { pointer(el, 'pointerdown', 50, 50); pointer(el, 'pointermove', 50 + dx, 50 + dy); pointer(el, 'pointerup', 50 + dx, 50 + dy); };

test('Usa restituisce la cornice e chiude', async () => {
  const { el, result } = mount();
  el.querySelector('.crop-use').click();
  expect(await result).toEqual({ action: 'crop', quad: quad() });
  expect(document.querySelector('.crop')).toBeNull();
});

test('un angolo si trascina e resta dentro la foto', async () => {
  const { el, handles, result } = mount();
  drag(handles[0], 5, 7);
  drag(handles[2], 500, 500);
  el.querySelector('.crop-use').click();
  const { quad: q } = await result;
  expect(q[0]).toEqual({ x: 15, y: 17 });
  expect(q[2]).toEqual({ x: 100, y: 200 });
});

test('gli angoli non si possono incrociare', async () => {
  const { el, handles, result } = mount();
  drag(handles[0], 85, 185);
  el.querySelector('.crop-use').click();
  expect((await result).quad[0]).toEqual({ x: 10, y: 10 });
});

test('dopo aver alzato il dito l\'angolo non segue più', async () => {
  const { el, handles, result } = mount();
  drag(handles[0], 5, 5);
  pointer(handles[0], 'pointermove', 80, 80);
  el.querySelector('.crop-use').click();
  expect((await result).quad[0]).toEqual({ x: 15, y: 15 });
});

test('foto intera e annulla', async () => {
  let m = mount();
  m.el.querySelector('.crop-whole').click();
  expect(await m.result).toEqual({ action: 'whole' });
  m = mount();
  m.el.querySelector('.crop-cancel').click();
  expect(await m.result).toEqual({ action: 'cancel' });
});

test('bordi non trovati: lo dice', () => {
  expect(mount(false).el.querySelector('.crop-msg').textContent).toContain('Non trovo i bordi');
});
