// Adattatore di UrlFetchApp: richieste parallele, risposte {status, body}.

function toGas(r) {
  const out = { url: r.url, method: r.method ?? 'get', muteHttpExceptions: true };
  if (r.headers) out.headers = r.headers;
  if (r.payload !== undefined) out.payload = r.payload;
  return out;
}

const read = (res) => ({ status: res.getResponseCode(), body: res.getContentText() });

/** @param {{fetchAll: Function, fetch?: Function}} urlFetchApp */
export function createHttp(urlFetchApp) {
  return {
    /** @returns {Array<{status: number, body: string}>} status 0 = errore di rete */
    fetchAll(reqs) {
      const gasReqs = reqs.map(toGas);
      try {
        return urlFetchApp.fetchAll(gasReqs).map(read);
      } catch {
        // Un solo host irraggiungibile fa fallire tutto il blocco: si riprova una per una.
        return gasReqs.map((r) => {
          try {
            const { url, ...params } = r;
            return read(urlFetchApp.fetch(url, params));
          } catch {
            return { status: 0, body: '' };
          }
        });
      }
    },
  };
}
