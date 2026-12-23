// Foto della copertina scattata dalla scheda del libro: ritagliata, raddrizzata e rimpicciolita prima dell'invio.
import { detectQuad, defaultQuad, outputSize, warp } from './quad.js';
import { openCropView } from './crop-view.js';

const PHOTO_SIDE = 1600; // su cui si ritaglia: abbastanza dettaglio, senza riempire la memoria del telefono
const COVER_SIDE = 800;

/** Dimensioni ridotte al lato massimo indicato, senza mai ingrandire. */
export function fitWithin(width, height, max) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function scaled(source, width, height, max) {
  const size = fitWithin(width, height, max);
  const canvas = makeCanvas(size.width, size.height);
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(source, 0, 0, size.width, size.height);
  return canvas;
}

function loadPhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        resolve(scaled(img, img.naturalWidth, img.naturalHeight, PHOTO_SIDE)); // rotazione EXIF già applicata dal browser
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('foto non leggibile')); };
    img.src = url;
  });
}

function toBase64(canvas) {
  const data = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
  if (!data) throw new Error('foto non leggibile');
  return data;
}

/**
 * Apre la schermata di ritaglio sulla foto.
 * @param {Blob} file foto dalla fotocamera
 * @returns {Promise<string|null>} JPEG in base64, senza prefisso; null se si annulla
 */
export async function readCoverPhoto(file) {
  const photo = await loadPhoto(file);
  const image = photo.getContext('2d').getImageData(0, 0, photo.width, photo.height);
  let quad = null;
  try { quad = detectQuad(image); } catch { /* si ritaglia a mano */ }
  const choice = await openCropView(document.body, {
    photo, quad: quad ?? defaultQuad(photo.width, photo.height), found: Boolean(quad),
  });
  if (choice.action === 'cancel') return null;
  if (choice.action === 'whole') return toBase64(scaled(photo, photo.width, photo.height, COVER_SIDE));
  const { width, height } = outputSize(choice.quad, COVER_SIDE);
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const out = ctx.createImageData(width, height);
  out.data.set(warp(image, choice.quad, width, height).data);
  ctx.putImageData(out, 0, 0);
  return toBase64(canvas);
}
