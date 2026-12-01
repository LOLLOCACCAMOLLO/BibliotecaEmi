// Rilevamento "copertina ferma e a fuoco" dai fotogrammi (Safari non espone lo stato del fuoco).

/**
 * @param {{width: number, height: number, data: Uint8ClampedArray}} img  fotogramma già ridotto (~160 px)
 * @param {Uint8Array} [prev] scala di grigi del fotogramma precedente
 * @returns {{sharpness: number, diff: number, gray: Uint8Array}}
 */
export function frameMetrics(img, prev) {
  const { width: w, height: h, data } = img;
  const gray = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000;
  }
  // Nitidezza: varianza del Laplaciano 3×3.
  let sum = 0, sumSq = 0, n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
      sum += lap; sumSq += lap * lap; n++;
    }
  }
  const mean = n ? sum / n : 0;
  const sharpness = n ? sumSq / n - mean * mean : 0;
  // Movimento: differenza media assoluta con il fotogramma precedente.
  let diff = Infinity;
  if (prev && prev.length === gray.length) {
    let d = 0;
    for (let i = 0; i < gray.length; i++) d += Math.abs(gray[i] - prev[i]);
    diff = d / gray.length;
  }
  return { sharpness, diff, gray };
}

export class SteadinessTracker {
  /**
   * @param {{sharpMin?: number, diffMax?: number, steadyMs?: number, moveMin?: number}} [o]
   *   moveMin: movimento minimo (avvicinare un libro) che "arma" lo scatto. Senza, una scena ferma
   *   qualsiasi (tavolo, scaffale) farebbe partire chiamate AI a ripetizione.
   */
  constructor({ sharpMin = 60, diffMax = 8, steadyMs = 700, moveMin = 25 } = {}) {
    this.sharpMin = sharpMin;
    this.diffMax = diffMax;
    this.steadyMs = steadyMs;
    this.moveMin = moveMin;
    this.reset();
  }

  reset() {
    this.since = null;
    this.fired = false;
    this.armed = false;
  }

  /** @returns {boolean} true una sola volta, quando dopo un movimento l'inquadratura è nitida e ferma da steadyMs */
  push({ sharpness, diff }, t) {
    if (this.fired) return false;
    if (Number.isFinite(diff) && diff >= this.moveMin) {
      this.armed = true;
      this.since = null;
      return false;
    }
    if (!this.armed) return false;
    const good = sharpness >= this.sharpMin && diff <= this.diffMax;
    if (!good) {
      this.since = null;
      return false;
    }
    if (this.since === null) {
      this.since = t;
      return false;
    }
    if (t - this.since >= this.steadyMs) {
      this.fired = true;
      return true;
    }
    return false;
  }
}
