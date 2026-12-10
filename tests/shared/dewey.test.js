import { deweyLevels, missingCodes, deweyChain, sectorTree, cleanDewey } from '../../shared/dewey.js';

test('livelli di 853.914', () =>
  expect(deweyLevels('853.914')).toEqual(['800', '850', '853', '853.9', '853.91', '853.914']));
test('nessun livello duplicato per classi e divisioni', () => {
  expect(deweyLevels('800')).toEqual(['800']);
  expect(deweyLevels('850')).toEqual(['800', '850']);
  expect(deweyLevels('020')).toEqual(['000', '020']);
});
test('virgola come separatore decimale', () => expect(deweyLevels('853,914')).toEqual(deweyLevels('853.914')));
test('codici malformati o vuoti → nessun livello', () => {
  expect(deweyLevels('85A')).toEqual([]);
  expect(deweyLevels('')).toEqual([]);
  expect(deweyLevels(undefined)).toEqual([]);
});

test('missingCodes: livelli senza nome, unici, ordinati', () =>
  expect(missingCodes(['853.9', '851', ''], { 800: 'Letteratura', 853: 'Narrativa italiana' }))
    .toEqual(['850', '851', '853.9']));

test('deweyChain con e senza nomi', () => {
  expect(deweyChain('853', { 800: 'Letteratura', 850: 'Letterature italiane' })).toEqual([
    { code: '800', name: 'Letteratura' }, { code: '850', name: 'Letterature italiane' }, { code: '853', name: '' },
  ]);
  expect(deweyChain('xx', {})).toEqual([]);
});

const books = [
  { id: 'a', title: 'A', dewey: '853.914' },
  { id: 'b', title: 'B', dewey: '853' },
  { id: 'c', title: 'C', dewey: '851' },
  { id: 'd', title: 'D', dewey: '914.5' },
  { id: 'e', title: 'E', dewey: '' },
];
const dict = { 800: 'Letteratura', 850: 'Letterature italiane', 853: 'Narrativa italiana', 900: 'Storia e geografia' };

test('sectorTree livello 0: classi con conteggi e senza classificazione', () => {
  const t = sectorTree(books, dict, []);
  expect(t.groups).toEqual([
    { code: '800', name: 'Letteratura', count: 3 }, { code: '900', name: 'Storia e geografia', count: 1 },
  ]);
  expect(t.unclassified).toBe(1);
  expect(t.books).toBeNull();
  expect(t.crumbs).toEqual([]);
});
test('sectorTree: discesa fino ai libri', () => {
  expect(sectorTree(books, dict, ['800']).groups).toEqual([{ code: '850', name: 'Letterature italiane', count: 3 }]);
  expect(sectorTree(books, dict, ['800', '850']).groups).toEqual([
    { code: '851', name: '', count: 1 }, { code: '853', name: 'Narrativa italiana', count: 2 },
  ]);
  const leaf = sectorTree(books, dict, ['800', '850', '853']);
  expect(leaf.groups).toEqual([]);
  expect(leaf.books.map((b) => b.id)).toEqual(['a', 'b']);
  expect(leaf.crumbs.map((c) => c.code)).toEqual(['800', '850', '853']);
});
test('sectorTree percorso "senza classificazione"', () =>
  expect(sectorTree(books, dict, ['none']).books.map((b) => b.id)).toEqual(['e']));

describe('correzioni', () => {
  test('codici con i segni di segmentazione (780/.3, 853\'.914) si leggono come 780.3 e 853.914', () => {
    expect(deweyLevels('780/.3')).toEqual(['700', '780', '780.3']);
    expect(deweyLevels("853'.914")).toEqual(deweyLevels('853.914'));
    expect(sectorTree([{ id: 'x', dewey: '780/.3' }], {}, []).unclassified).toBe(0);
  });

  test('divisione uguale alla classe (800): segnata come "opere generali", briciole senza doppioni', () => {
    const books = [{ id: 'g', dewey: '800' }, { id: 'h', dewey: '853' }];
    const dict = { 800: 'Letteratura', 850: 'Letterature italiane' };
    expect(sectorTree(books, dict, ['800']).groups).toEqual([
      { code: '800', name: 'Letteratura', count: 1, general: true },
      { code: '850', name: 'Letterature italiane', count: 1 },
    ]);
    expect(sectorTree(books, dict, ['800', '800']).crumbs).toEqual([{ code: '800', name: 'Letteratura' }]);
    expect(sectorTree(books, dict, ['800', '800', '800']).crumbs).toEqual([{ code: '800', name: 'Letteratura' }]);
  });
});

test('cleanDewey: punti in più (es. "700.411.2" da Open Library) → un solo punto decimale, cifre conservate', () => {
  expect(cleanDewey('700.411.2')).toBe('700.4112');
  expect(cleanDewey('780/.3')).toBe('780.3');
  expect(cleanDewey('853.914')).toBe('853.914');
  expect(deweyLevels('700.411.2').slice(0, 3)).toEqual(['700', '700.4', '700.41']);
});
