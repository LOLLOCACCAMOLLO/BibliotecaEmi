// Ritaglio della copertina: trova i quattro angoli del libro in una foto e raddrizza la prospettiva.
// Solo calcolo su pixel (nessun DOM). Angoli sempre in ordine: alto-sx, alto-dx, basso-dx, basso-sx.

/** @typedef {{x: number, y: number}} Point */

const WORK_SIDE = 200; // lato lungo dell'immagine su cui si cercano i bordi
const MAX_TILT = 30; // gradi: quanto può essere storto un lato
const ANGLE_STEP = 2;
const LINES = 10; // rette candidate per direzione
const MIN_AREA = 0.15;
const MIN_SIDE_SUPPORT = 0.45; // quota di ogni lato che deve stare su un bordo visibile

/** Rimpicciolisce facendo la media dei pixel (toglie anche la grana). */
function shrink({ data, width, height }, side) {
  const f = Math.max(1, Math.max(width, height) / side);
  const w = Math.max(1, Math.floor(width / f));
  const h = Math.max(1, Math.floor(height / f));
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * f), y1 = Math.max(y0 + 1, Math.min(height, Math.floor((y + 1) * f)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * f), x1 = Math.max(x0 + 1, Math.min(width, Math.floor((x + 1) * f)));
      let r = 0, g = 0, b = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * width + xx) * 4;
          r += data[i]; g += data[i + 1]; b += data[i + 2];
        }
      }
      const n = (y1 - y0) * (x1 - x0);
      const o = (y * w + x) * 3;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
    }
  }
  return { rgb: out, w, h, f };
}

/** Sobel sul canale con lo stacco più forte: un libro rosso su un tavolo verde si vede anche a pari luminosità. */
function edges({ rgb, w, h }) {
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h), mag = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      for (let c = 0; c < 3; c++) {
        const v = (dx, dy) => rgb[(p + dy * w + dx) * 3 + c];
        const sx = (v(1, -1) + 2 * v(1, 0) + v(1, 1) - v(-1, -1) - 2 * v(-1, 0) - v(-1, 1)) / 4;
        const sy = (v(-1, 1) + 2 * v(0, 1) + v(1, 1) - v(-1, -1) - 2 * v(0, -1) - v(1, -1)) / 4;
        const m = Math.hypot(sx, sy);
        if (m > mag[p]) { mag[p] = m; gx[p] = sx; gy[p] = sy; }
      }
    }
  }
  return { gx, gy, mag };
}

/**
 * Rette più votate (Hough) con normale vicina a "base" gradi (0 = lati verticali, 90 = orizzontali).
 * Ogni pixel vota solo per angoli vicini alla direzione del suo bordo.
 */
function findLines({ gx, gy, mag }, w, h, base, threshold) {
  const angles = [];
  for (let a = base - MAX_TILT; a <= base + MAX_TILT; a += ANGLE_STEP) angles.push((a * Math.PI) / 180);
  const diag = Math.ceil(Math.hypot(w, h));
  const bins = 2 * diag + 1;
  const acc = new Float32Array(angles.length * bins);
  const cos = angles.map(Math.cos), sin = angles.map(Math.sin);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (mag[p] < threshold) continue;
      const weight = Math.min(mag[p], threshold * 3); // un bordo fortissimo non deve coprire gli altri
      for (let k = 0; k < angles.length; k++) {
        if (Math.abs(gx[p] * cos[k] + gy[p] * sin[k]) < 0.97 * mag[p]) continue;
        acc[k * bins + Math.round(x * cos[k] + y * sin[k]) + diag] += weight;
      }
    }
  }
  const lines = [];
  const near = Math.max(3, Math.round(Math.max(w, h) * 0.025));
  while (lines.length < LINES) {
    let best = 0, at = -1;
    for (let i = 0; i < acc.length; i++) if (acc[i] > best) { best = acc[i]; at = i; }
    if (at < 0) break;
    const k0 = Math.floor(at / bins), r0 = at % bins;
    lines.push({ c: cos[k0], s: sin[k0], r: r0 - diag });
    for (let k = Math.max(0, k0 - 3); k <= Math.min(angles.length - 1, k0 + 3); k++) {
      for (let r = Math.max(0, r0 - near); r <= Math.min(bins - 1, r0 + near); r++) acc[k * bins + r] = 0;
    }
  }
  return lines;
}

function cross(l, m) {
  const d = l.c * m.s - l.s * m.c;
  if (Math.abs(d) < 1e-6) return null;
  return { x: (l.r * m.s - m.r * l.s) / d, y: (l.c * m.r - m.c * l.r) / d };
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function quadArea(q) {
  let s = 0;
  for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; s += a.x * b.y - b.x * a.y; }
  return s / 2;
}

/** Vero se i quattro angoli, nell'ordine previsto, formano un quadrilatero convesso (non intrecciato). */
export function isConvex(q) {
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) <= 0) return false;
  }
  return true;
}

/** Quota del lato a-b che corre davvero lungo un bordo con la direzione giusta. */
function sideSupport(a, b, { gx, gy, mag }, w, h, threshold) {
  const len = distance(a, b);
  const n = Math.max(8, Math.round(len));
  const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
  let hit = 0;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const px = a.x + (b.x - a.x) * t, py = a.y + (b.y - a.y) * t;
    for (const o of [0, -1, 1, -2, 2]) {
      const x = Math.round(px + nx * o), y = Math.round(py + ny * o);
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
      const p = y * w + x;
      if (mag[p] >= threshold && Math.abs(gx[p] * nx + gy[p] * ny) > 0.85 * mag[p]) { hit += 1; break; }
    }
  }
  return hit / n;
}

/**
 * @param {{data: Uint8ClampedArray, width: number, height: number}} image
 * @returns {Point[]|null} angoli nelle coordinate della foto; null se non c'è un rettangolo convincente
 */
export function detectQuad(image) {
  const small = shrink(image, WORK_SIDE);
  const { w, h, f } = small;
  if (w < 20 || h < 20) return null;
  const e = edges(small);
  // Soglia relativa alla foto: i bordi sono il 12% di pixel più netti (mai sotto 6: sarebbe grana).
  const sorted = Float32Array.from(e.mag).sort();
  const threshold = Math.min(30, Math.max(6, sorted[Math.floor(sorted.length * 0.88)]));
  const vertical = findLines(e, w, h, 0, threshold);
  const horizontal = findLines(e, w, h, 90, threshold);
  const slack = Math.max(w, h) * 0.02;
  const inside = (p) => p && p.x >= -slack && p.y >= -slack && p.x <= w - 1 + slack && p.y <= h - 1 + slack;

  let best = null, bestScore = 0;
  for (let i = 0; i < vertical.length; i++) for (let j = i + 1; j < vertical.length; j++) {
    for (let k = 0; k < horizontal.length; k++) for (let l = k + 1; l < horizontal.length; l++) {
      let [L, R, T, B] = [vertical[i], vertical[j], horizontal[k], horizontal[l]];
      const at = (m, x, y) => (m.r - (m.s * y)) / m.c - x; // distanza orizzontale dal punto
      if (at(L, w / 2, h / 2) > at(R, w / 2, h / 2)) [L, R] = [R, L];
      const above = (m) => (m.r - m.c * (w / 2)) / m.s;
      if (above(T) > above(B)) [T, B] = [B, T];
      const q = [cross(L, T), cross(R, T), cross(R, B), cross(L, B)];
      if (!q.every(inside) || !isConvex(q)) continue;
      const area = quadArea(q) / (w * h);
      if (area < MIN_AREA) continue;
      const [top, right, bottom, left] = q.map((p, n) => distance(p, q[(n + 1) % 4]));
      // Lati opposti molto diversi: non è un libro fotografato da sopra.
      if (Math.min(top, bottom) < 0.6 * Math.max(top, bottom) || Math.min(left, right) < 0.6 * Math.max(left, right)) continue;
      const support = q.map((p, n) => sideSupport(p, q[(n + 1) % 4], e, w, h, threshold));
      const weakest = Math.min(...support);
      if (weakest < MIN_SIDE_SUPPORT) continue;
      // A parità di bordi vince il rettangolo più grande: le cornici stampate stanno dentro la copertina.
      const mean = support.reduce((s, v) => s + v, 0) / 4;
      // ...e quello con gli angoli più vicini a 90°: scarta i lati presi da un oggetto accanto.
      const skew = q.reduce((sum, p, n) => {
        const u = q[(n + 1) % 4], v = q[(n + 3) % 4];
        return sum + Math.abs((u.x - p.x) * (v.x - p.x) + (u.y - p.y) * (v.y - p.y)) / (distance(p, u) * distance(p, v));
      }, 0) / 4;
      const score = (mean + weakest) * (0.5 + Math.sqrt(area)) * (1 - 2 * skew);
      if (score > bestScore) { bestScore = score; best = q; }
    }
  }
  if (!best) return null;
  const clamp = (v, max) => Math.min(max, Math.max(0, v));
  return best.map((p) => ({ x: clamp((p.x + 0.5) * f, image.width), y: clamp((p.y + 0.5) * f, image.height) }));
}

/** Cornice di partenza quando il libro non si riconosce: quasi tutta la foto. */
export function defaultQuad(width, height, inset = 0.08) {
  const x = width * inset, y = height * inset;
  return [{ x, y }, { x: width - x, y }, { x: width - x, y: height - y }, { x, y: height - y }];
}

/** Dimensioni del rettangolo raddrizzato, dai lati più lunghi, senza ingrandire. */
export function outputSize(q, maxSide) {
  const w = Math.max(distance(q[0], q[1]), distance(q[3], q[2]));
  const h = Math.max(distance(q[0], q[3]), distance(q[1], q[2]));
  const s = Math.min(1, maxSide / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

/** Omografia dal quadrato unitario agli angoli: (u,v) → punto nella foto. */
export function unitToQuad(q) {
  const [p0, p1, p2, p3] = q;
  const sx = p0.x - p1.x + p2.x - p3.x, sy = p0.y - p1.y + p2.y - p3.y;
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dy1 = p1.y - p2.y, dy2 = p3.y - p2.y;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det;
  const k = (dx1 * sy - sx * dy1) / det;
  const a = p1.x - p0.x + g * p1.x, b = p3.x - p0.x + k * p3.x;
  const d = p1.y - p0.y + g * p1.y, e = p3.y - p0.y + k * p3.y;
  return (u, v) => {
    const z = g * u + k * v + 1;
    return { x: (a * u + b * v + p0.x) / z, y: (d * u + e * v + p0.y) / z };
  };
}

/** Ritaglia e raddrizza. @returns {{data: Uint8ClampedArray, width: number, height: number}} */
export function warp(image, q, width, height) {
  const { data, width: W, height: H } = image;
  const map = unitToQuad(q);
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = map((x + 0.5) / width, (y + 0.5) / height);
      const fx = Math.min(W - 1, Math.max(0, p.x - 0.5)), fy = Math.min(H - 1, Math.max(0, p.y - 0.5));
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1);
      const tx = fx - x0, ty = fy - y0;
      const o = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const top = data[(y0 * W + x0) * 4 + c] * (1 - tx) + data[(y0 * W + x1) * 4 + c] * tx;
        const bottom = data[(y1 * W + x0) * 4 + c] * (1 - tx) + data[(y1 * W + x1) * 4 + c] * tx;
        out[o + c] = top * (1 - ty) + bottom * ty;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width, height };
}
