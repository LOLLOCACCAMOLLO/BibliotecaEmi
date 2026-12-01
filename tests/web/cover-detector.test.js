import { frameMetrics, SteadinessTracker } from '../../web/src/cover-detector.js';

const W = 160, H = 120;
function image(fn) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = fn(x, y), i = (y * W + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  return { width: W, height: H, data };
}
const checker = (shift = 0) => image((x, y) => ((Math.floor((x + shift) / 8) + Math.floor(y / 8)) % 2 ? 230 : 20));
const gray = image(() => 128);

test('una scacchiera è molto più nitida di un grigio uniforme', () => {
  const a = frameMetrics(checker()).sharpness;
  const b = frameMetrics(gray).sharpness;
  expect(a).toBeGreaterThan(60);
  expect(b).toBeLessThan(1);
});

test('diff: fotogrammi identici 0, spostati di 10px > 8', () => {
  const first = frameMetrics(checker());
  expect(frameMetrics(checker(), first.gray).diff).toBe(0);
  expect(frameMetrics(checker(10), first.gray).diff).toBeGreaterThan(8);
});

test('senza fotogramma precedente diff è Infinity (non stabile)', () =>
  expect(frameMetrics(checker()).diff).toBe(Infinity));

const sharpStill = { sharpness: 100, diff: 1 };
const moving = { sharpness: 100, diff: 40 };

test('serve un movimento prima di scattare (la fotocamera ferma su un tavolo non scatta)', () => {
  const t = new SteadinessTracker();
  expect([0, 300, 800, 2000, 5000].some((ms) => t.push(sharpStill, ms))).toBe(false);
});

test('scatta una sola volta dopo 700ms di stabilità, e dopo reset serve un nuovo movimento', () => {
  const t = new SteadinessTracker();
  t.push(moving, -100);
  expect([0, 300, 600, 750].map((ms) => t.push(sharpStill, ms))).toEqual([false, false, false, true]);
  expect(t.push(sharpStill, 900)).toBe(false);
  t.reset();
  expect(t.push(sharpStill, 1000)).toBe(false);
  expect(t.push(sharpStill, 1800)).toBe(false); // stessa inquadratura: niente nuova chiamata
  t.push(moving, 1900);
  t.push(sharpStill, 2000);
  expect(t.push(sharpStill, 2700)).toBe(true);
});

test('un fotogramma mosso azzera il conteggio', () => {
  const t = new SteadinessTracker();
  t.push(moving, -100);
  t.push(sharpStill, 0);
  t.push(sharpStill, 300);
  t.push({ sharpness: 100, diff: 30 }, 400);
  expect(t.push(sharpStill, 750)).toBe(false); // il conteggio riparte da qui
  expect(t.push(sharpStill, 1200)).toBe(false);
  expect(t.push(sharpStill, 1450)).toBe(true);
});

test('fotogrammi stabili ma sfocati non scattano mai', () => {
  const t = new SteadinessTracker();
  t.push(moving, -100);
  const blurry = { sharpness: 10, diff: 0 };
  expect([0, 500, 1000, 5000].some((ms) => t.push(blurry, ms))).toBe(false);
});

test('soglie configurabili', () => {
  const t = new SteadinessTracker({ sharpMin: 5, diffMax: 50, steadyMs: 100, moveMin: 60 });
  t.push({ sharpness: 10, diff: 70 }, -10);
  t.push({ sharpness: 10, diff: 40 }, 0);
  expect(t.push({ sharpness: 10, diff: 40 }, 150)).toBe(true);
});
