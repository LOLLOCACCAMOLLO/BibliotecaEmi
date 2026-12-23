import { detectQuad, defaultQuad, isConvex, outputSize, unitToQuad, warp } from '../../web/src/quad.js';

/** Foto finta: sfondo con grana, libro nel quadrilatero q dipinto da paint(u, v). */
function scene(width, height, q, { bg = [150, 120, 90], paint, grain = 12 }) {
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  for (let i = 0; i < width * height; i++) {
    const n = rnd() * grain;
    data.set([bg[0] + n, bg[1] + n, bg[2] + n, 255], i * 4);
  }
  if (q) {
    const map = unitToQuad(q);
    const steps = 900;
    for (let i = 0; i < steps; i++) for (let j = 0; j < steps; j++) {
      const u = (i + 0.5) / steps, v = (j + 0.5) / steps;
      const p = map(u, v), c = paint(u, v), n = rnd() * grain;
      data.set([c[0] + n, c[1] + n, c[2] + n, 255], (Math.floor(p.y) * width + Math.floor(p.x)) * 4);
    }
  }
  return { data, width, height };
}
const P = (x, y) => ({ x, y });
const expectClose = (got, want, tol) => {
  expect(got).not.toBeNull();
  got.forEach((p, i) => expect(Math.hypot(p.x - want[i].x, p.y - want[i].y)).toBeLessThan(tol));
};
const red = () => [150, 25, 35];

describe('detectQuad', () => {
  test('libro dritto', () => {
    const q = [P(150, 120), P(450, 120), P(450, 640), P(150, 640)];
    expectClose(detectQuad(scene(600, 800, q, { paint: red })), q, 12);
  });
  test('libro storto e in prospettiva', () => {
    const q = [P(130, 150), P(440, 95), P(505, 640), P(165, 700)];
    expectClose(detectQuad(scene(600, 800, q, { paint: red })), q, 14);
  });
  test('una cornice stampata dentro la copertina non inganna', () => {
    const q = [P(120, 110), P(470, 120), P(480, 680), P(110, 690)];
    const paint = (u, v) => {
      const m = Math.min(u, 1 - u, v, 1 - v);
      return m > 0.12 && m < 0.15 ? [250, 250, 240] : m >= 0.15 ? [40, 60, 120] : [200, 60, 50];
    };
    expectClose(detectQuad(scene(600, 800, q, { paint })), q, 14);
  });
  test('stessa luminosità, colore diverso', () => {
    const q = [P(140, 130), P(460, 130), P(460, 660), P(140, 660)];
    expectClose(detectQuad(scene(600, 800, q, { bg: [60, 130, 60], paint: () => [165, 75, 75] })), q, 12);
  });
  test('niente libro, solo tavolo → null', () => {
    expect(detectQuad(scene(600, 800, null, { grain: 20 }))).toBeNull();
  });
  test('libro dello stesso colore del tavolo → null', () => {
    const q = [P(150, 120), P(450, 120), P(450, 640), P(150, 640)];
    expect(detectQuad(scene(600, 800, q, { paint: () => [151, 121, 91], grain: 20 }))).toBeNull();
  });
});

test('warp: gli angoli del libro diventano gli angoli dell\'immagine', () => {
  const q = [P(130, 150), P(440, 95), P(505, 640), P(165, 700)];
  const paint = (u, v) => [u < 0.5 ? 220 : 20, v < 0.5 ? 220 : 20, 60];
  const out = warp(scene(600, 800, q, { paint, grain: 0 }), q, 100, 160);
  const at = (x, y) => [...out.data.slice((y * 100 + x) * 4, (y * 100 + x) * 4 + 3)];
  expect(at(4, 4)).toEqual([220, 220, 60]);
  expect(at(95, 4)).toEqual([20, 220, 60]);
  expect(at(95, 155)).toEqual([20, 20, 60]);
  expect(at(4, 155)).toEqual([220, 20, 60]);
  expect(at(44, 74)).toEqual([220, 220, 60]);
  expect(at(55, 85)).toEqual([20, 20, 60]);
});

test('outputSize: lato massimo, mai ingrandito', () => {
  expect(outputSize([P(0, 0), P(800, 0), P(800, 1200), P(0, 1200)], 600)).toEqual({ width: 400, height: 600 });
  expect(outputSize([P(0, 0), P(80, 0), P(80, 120), P(0, 120)], 600)).toEqual({ width: 80, height: 120 });
});

test('isConvex: rifiuta angoli incrociati', () => {
  expect(isConvex(defaultQuad(100, 100))).toBe(true);
  expect(isConvex([P(90, 10), P(10, 10), P(90, 90), P(10, 90)])).toBe(false);
});
