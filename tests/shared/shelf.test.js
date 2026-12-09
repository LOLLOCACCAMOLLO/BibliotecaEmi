import { buildBookcases, spineWidth, textColorFor, dominantColor, NEUTRAL } from '../../shared/shelf.js';

const dict = { 800: 'Letteratura', 850: 'Letterature italiane', 700: 'Arti', 780: 'Musica' };
const books = [
  { id: 'z', title: 'Zeta', author: 'Verga, Giovanni', dewey: '853', pages: '300' },
  { id: 'a', title: 'Alfa', author: 'Umberto Eco', dewey: '853.914', pages: '' },
  { id: 'c', title: 'Calvino', author: 'Calvino, Italo', dewey: '853', pages: '100' },
  { id: 'g', title: 'Generale', author: 'X', dewey: '800' },
  { id: 'm', title: 'Musica', author: 'Y', dewey: '780/.3' },
  { id: 'n', title: 'Nessuno', author: 'Z', dewey: '' },
];

test('librerie per classe, ripiani per divisione, ordine Dewey poi autore, senza classificazione in fondo', () => {
  const cases = buildBookcases(books, dict, { a: '#112233' });
  expect(cases.map((c) => `${c.code} ${c.name}`)).toEqual(['700 Arti', '800 Letteratura', 'none Senza classificazione']);
  const lett = cases[1];
  expect(lett.shelves.map((s) => s.code)).toEqual(['800', '850']);
  expect(lett.shelves[1].name).toBe('Letterature italiane');
  expect(lett.shelves[1].books.map((x) => x.book.id)).toEqual(['c', 'z', 'a']);
  expect(cases[0].shelves[0].books[0].book.id).toBe('m');
  expect(cases[2].shelves[0].books.map((x) => x.book.id)).toEqual(['n']);
});

test('colore dal foglio o dalla mappa locale, altrimenti neutro; valori sporchi ignorati', () => {
  const cases = buildBookcases(
    [{ id: 'p', dewey: '853', spineColor: '#AA0000' }, { id: 'q', dewey: '853', spineColor: 'rosso' }, { id: 'r', dewey: '853' }],
    {}, { r: '#00ff00' },
  );
  const colors = Object.fromEntries(cases[0].shelves[0].books.map((x) => [x.book.id, x.color]));
  expect(colors).toEqual({ p: '#aa0000', q: NEUTRAL, r: '#00ff00' });
});

test('spessore del dorso dalle pagine: mai sotto 18 px (titolo leggibile), max 34', () => {
  expect(spineWidth('')).toBe(22);
  expect(spineWidth('0')).toBe(22);
  expect(spineWidth('100')).toBe(18);
  expect(spineWidth('400')).toBe(26);
  expect(spineWidth('1000')).toBe(34);
  expect(spineWidth('20')).toBe(18);
});

test('testo leggibile: scuro su chiaro, chiaro su scuro', () => {
  expect(textColorFor('#e8c34a')).toBe('#222222');
  expect(textColorFor('#1f2b3a')).toBe('#ffffff');
  expect(textColorFor(NEUTRAL)).toBe('#222222');
});

function img(w, h, fn) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = fn(x, y); const i = (y * w + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  }
  return { width: w, height: h, data };
}

test('colore dominante: rosso con bordo bianco → rosso; tutto bianco → null', () => {
  const red = dominantColor(img(40, 60, (x, y) => (x < 4 || y < 4 || x > 35 || y > 55 ? [255, 255, 255] : [180, 30, 30])));
  expect(red).toBe('#b41e1e');
  expect(dominantColor(img(10, 10, () => [255, 255, 255]))).toBeNull();
});
