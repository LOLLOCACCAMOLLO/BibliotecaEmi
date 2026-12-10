// @vitest-environment jsdom
import { renderDeweyProposals } from '../../web/src/sbn-review.js';

const proposals = [
  { id: 'a', title: 'Lo splendore trascurato del mondo', current: '204.2', sbn: '158.12' },
  { id: 'b', title: 'Il grande fiume Po', current: '853.914', sbn: '914.52' },
];

test('elenca le proposte, tutte spuntate, con titolo e i due codici', () => {
  const el = document.createElement('div');
  renderDeweyProposals(el, proposals, async () => {});
  const items = el.querySelectorAll('li');
  expect(items).toHaveLength(2);
  expect(items[0].textContent).toContain('Lo splendore trascurato del mondo');
  expect(items[0].textContent).toContain('204.2');
  expect(items[0].textContent).toContain('158.12');
  expect([...el.querySelectorAll('input[type=checkbox]')].every((c) => c.checked)).toBe(true);
});

test('conferma: passa solo le spuntate e mostra il risultato', async () => {
  const el = document.createElement('div');
  const onApply = vi.fn(async (changes) => ({ updated: changes.length }));
  renderDeweyProposals(el, proposals, onApply);
  el.querySelectorAll('input[type=checkbox]')[1].checked = false;
  el.querySelector('button').click();
  await vi.waitFor(() => expect(onApply).toHaveBeenCalledWith([{ id: 'a', dewey: '158.12' }]));
  await vi.waitFor(() => expect(el.textContent).toContain('1 classificazioni sostituite'));
});

test('i titoli non diventano HTML', () => {
  const el = document.createElement('div');
  renderDeweyProposals(el, [{ id: 'x', title: '<img src=x onerror=alert(1)>', current: '1', sbn: '2' }], async () => ({ updated: 0 }));
  expect(el.querySelector('img')).toBeNull();
});

test('nessuna proposta → contenitore vuoto e nascosto', () => {
  const el = document.createElement('div');
  renderDeweyProposals(el, [], async () => {});
  expect(el.hidden).toBe(true);
  expect(el.children).toHaveLength(0);
});
