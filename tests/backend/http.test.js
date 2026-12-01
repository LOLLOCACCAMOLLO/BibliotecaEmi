import { createHttp } from '../../backend/src/http.js';

const resp = (code, text) => ({ getResponseCode: () => code, getContentText: () => text });

test('fetchAll converte le risposte in {status, body} e imposta muteHttpExceptions', () => {
  let seen;
  const http = createHttp({ fetchAll: (reqs) => { seen = reqs; return reqs.map(() => resp(200, 'ok')); } });
  expect(http.fetchAll([{ name: 'google', url: 'https://a' }])).toEqual([{ status: 200, body: 'ok' }]);
  expect(seen[0]).toEqual({ url: 'https://a', method: 'get', muteHttpExceptions: true });
});

test('se fetchAll lancia (es. DNS di un archivio giù) ricade su fetch singole', () => {
  const http = createHttp({
    fetchAll: () => { throw new Error('DNS'); },
    fetch: (url) => { if (url === 'https://down') throw new Error('DNS'); return resp(200, 'ok'); },
  });
  expect(http.fetchAll([{ url: 'https://down' }, { url: 'https://up' }])).toEqual([{ status: 0, body: '' }, { status: 200, body: 'ok' }]);
});
