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

test('richiesta binary: restituisce base64 e tipo del contenuto', () => {
  const blob = { getBytes: () => [1, 2, 3], getContentType: () => 'image/jpeg' };
  const http = createHttp(
    { fetchAll: (reqs) => reqs.map(() => ({ getResponseCode: () => 200, getContentText: () => 'x', getBlob: () => blob })) },
    { base64Encode: (bytes) => `B64(${bytes.join(',')})` },
  );
  expect(http.fetchAll([{ url: 'https://img', binary: true }])).toEqual([{ status: 200, body: '', base64: 'B64(1,2,3)', contentType: 'image/jpeg', size: 3 }]);
});

test('binary con maxBytes: oltre il limite niente base64 (non si codifica)', () => {
  const enc = vi.fn(() => 'B64');
  const blob = { getBytes: () => new Array(10).fill(1), getContentType: () => 'image/jpeg' };
  const http = createHttp({ fetchAll: (reqs) => reqs.map(() => ({ getResponseCode: () => 200, getContentText: () => '', getBlob: () => blob })) }, { base64Encode: enc });
  expect(http.fetchAll([{ url: 'u', binary: true, maxBytes: 5 }])[0]).toEqual({ status: 200, body: '', base64: null, contentType: 'image/jpeg', size: 10 });
  expect(enc).not.toHaveBeenCalled();
});
