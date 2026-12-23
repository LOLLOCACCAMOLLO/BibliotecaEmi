// Foto della copertina scattata dalla scheda del libro: rimpicciolita prima dell'invio.

const MAX_SIDE = 800;

/** Dimensioni ridotte al lato massimo indicato, senza mai ingrandire. */
export function fitWithin(width, height, max) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** @param {Blob} file foto dalla fotocamera @returns {Promise<string>} JPEG in base64, senza prefisso */
export function readCoverPhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const { width, height } = fitWithin(img.naturalWidth, img.naturalHeight, MAX_SIDE);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height); // il browser applica già la rotazione EXIF
        const data = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
        if (data) resolve(data);
        else reject(new Error('foto non leggibile'));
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
