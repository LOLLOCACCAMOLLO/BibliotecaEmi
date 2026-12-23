import { fitWithin } from '../../web/src/cover-photo.js';

test('riduce il lato lungo a 800 mantenendo le proporzioni', () => {
  expect(fitWithin(3024, 4032, 800)).toEqual({ width: 600, height: 800 });
});
test('non ingrandisce le foto piccole', () => {
  expect(fitWithin(300, 400, 800)).toEqual({ width: 300, height: 400 });
});
