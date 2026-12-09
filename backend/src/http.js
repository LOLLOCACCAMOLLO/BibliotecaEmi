// Adattatore di UrlFetchApp: richieste parallele, risposte {status, body}.
// Con binary: true (immagini) la risposta porta anche base64, contentType e size.

function toGas(r) {
  const out = { url: r.url, method: r.method ?? 'get', muteHttpExceptions: true };
  if (r.headers) out.headers = r.headers;
  if (r.payload !== undefined) out.payload = r.payload;
  return out;
}

/**
 * @param {{fetchAll: Function, fetch?: Function}} urlFetchApp
 * @param {{base64Encode: Function}} [utilities] servizio Utilities di Apps Script (per le immagini)
 */
export function createHttp(urlFetchApp, utilities) {
  const read = (res, binary) => {
    if (!binary) return { status: res.getResponseCode(), body: res.getContentText() };
    const blob = res.getBlob();
    const bytes = blob.getBytes();
    return { status: res.getResponseCode(), body: '', base64: utilities.base64Encode(bytes), contentType: blob.getContentType(), size: bytes.length };
  };
  return {
    /** @returns {Array<{status: number, body: string}>} status 0 = errore di rete */
    fetchAll(reqs) {
      const gasReqs = reqs.map(toGas);
      try {
        return urlFetchApp.fetchAll(gasReqs).map((res, i) => read(res, reqs[i].binary));
      } catch {
        // Un solo host irraggiungibile fa fallire tutto il blocco: si riprova una per una.
        return gasReqs.map((r, i) => {
          try {
            const { url, ...params } = r;
            return read(urlFetchApp.fetch(url, params), reqs[i].binary);
          } catch {
            return { status: 0, body: '' };
          }
        });
      }
    },
  };
}
