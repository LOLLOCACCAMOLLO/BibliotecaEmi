// Colori dei dorsi calcolati in sottofondo: immagine dal servizio → colore principale → foglio.
import { dominantColor } from '../../shared/shelf.js';

const BATCH = 8;
/** Valore locale per "copertina senza colore utilizzabile": non la si riprova. */
export const NO_COLOR = 'none';
let running = false;
const HEX = /^#[0-9a-f]{6}$/i;

/**
 * @param {{books: object[], call: Function, decode: (base64: string) => Promise<ImageData|null>,
 *          onColor: (id: string, hex: string) => void, tried: Set<string>, localColors: Record<string,string>}} o
 *   tried: ID già tentati in questa sessione (non si ritentano).
 *   onNoColor: copertina non scaricabile o senza colore → la si segna e non la si riprova.
 * @returns {Promise<number>} colori calcolati
 */
export async function fillSpineColors(opts) {
  if (running) return 0; // un solo calcolo alla volta
  running = true;
  try {
    return await run(opts);
  } finally {
    running = false;
  }
}

async function run({ books, call, decode, onColor, onNoColor = () => {}, tried, localColors }) {
  const skip = (id) => tried.has(id) || HEX.test(String(localColors?.[id] ?? '')) || localColors?.[id] === NO_COLOR;
  const todo = books
    .filter((b) => String(b.cover ?? '').trim() && !HEX.test(String(b.spineColor ?? '')) && !skip(String(b.id)))
    .map((b) => String(b.id));
  let found = 0;
  for (let i = 0; i < todo.length; i += BATCH) {
    const ids = todo.slice(i, i + BATCH).filter((id) => !tried.has(id));
    if (!ids.length) continue;
    ids.forEach((id) => tried.add(id));
    let images;
    try {
      ({ images } = await call('coverImages', { ids }));
    } catch {
      return found; // senza rete si riproverà alla prossima apertura
    }
    const colors = {};
    for (const { id, data } of images ?? []) {
      let color = null;
      if (data) {
        try {
          const img = await decode(data);
          color = img && dominantColor(img);
        } catch { /* immagine non leggibile: dorso neutro */ }
      }
      if (color) {
        colors[id] = color;
        onColor(id, color);
      } else {
        onNoColor(id);
      }
    }
    if (Object.keys(colors).length) {
      found += Object.keys(colors).length;
      try { await call('saveSpineColors', { colors }); } catch { /* restano sul telefono */ }
    }
  }
  return found;
}

/** Decodifica una JPEG/PNG in base64 in ImageData piccola (40×60), nel browser. */
export function decodeBase64Image(base64) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 40;
      canvas.height = 60;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, 40, 60);
      resolve(ctx.getImageData(0, 0, 40, 60));
    };
    img.onerror = () => reject(new Error('immagine non leggibile'));
    img.src = `data:image/jpeg;base64,${base64}`;
  });
}
