// Shell dell'app: tab Biblioteca / Scansiona / Impostazioni.
import { getSettings, saveSettings } from './settings.js';
import { call } from './api.js';
import {
  initCatalog, loadCatalog, refreshCatalog, findOwnedLocal, completeDeweyNames, completeCovers, loadSpineColors, saveSpineColor,
  completeFromSbn, applyDewey,
} from './catalog-cache.js';
import { fillSpineColors, decodeBase64Image, NO_COLOR } from './spine-colors.js';
import { renderLibrary } from './library-view.js';
import { formatDiag } from './diag.js';
import { renderDeweyProposals } from './sbn-review.js';
import { renderBookForm } from './book-form.js';
import { createScanFlow } from './scan-flow.js';
import { mountScanView } from './scan-view.js';
import { EDITABLE_KEYS, emptyBook } from '../../shared/fields.js';

const view = () => document.getElementById('view');
let onLeave = null;
/** Hook della tab attiva per quando l'app va in background / torna visibile. */
let visibility = null;
/** Ricerca, ordinamento e scorrimento della biblioteca, conservati tra una scheda e l'altra. */
const libraryState = {};
/** Libri di cui si è già tentato il colore del dorso in questa sessione. */
const spineTried = new Set();

function h(tag, attrs = {}, text) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}

function openBook(el, book, back) {
  window.scrollTo?.(0, 0);
  const { genres, dewey } = loadCatalog();
  renderBookForm(el, { book, status: {} }, {
    genres, dewey, mode: 'edit', onDone: back,
    // Copertina nuova: il colore del dorso si ricalcola.
    onCoverChanged: (id) => { saveSpineColor(id, ''); spineTried.delete(String(id)); },
  });
}

function manualDraft() {
  const status = Object.fromEntries(EDITABLE_KEYS.map((k) => [k, 'missing']));
  return { book: { ...emptyBook(), source: 'Manuale' }, status };
}

const tabs = {
  library(el) {
    const back = () => showTab('library');
    const cached = loadCatalog();
    const lib = renderLibrary(el, {
      books: cached.books, dewey: cached.dewey, spineColors: loadSpineColors(), onOpen: (b) => openBook(el, b, back), state: libraryState,
    });
    let alive = true;
    refreshCatalog().then((c) => {
      if (!alive) return;
      lib.setBooks(c.books, c.dewey);
      // Colori dei dorsi mancanti: in sottofondo, senza bloccare nulla.
      fillSpineColors({
        books: c.books,
        call,
        decode: decodeBase64Image,
        tried: spineTried,
        localColors: loadSpineColors(),
        onColor: (id, hex) => { saveSpineColor(id, hex); if (alive) lib.setSpineColor(id, hex); },
        onNoColor: (id) => saveSpineColor(id, NO_COLOR),
      });
    });
    return () => { alive = false; };
  },

  scan(el) {
    let camera = null;
    const backToScan = () => showTab('scan');

    const panel = (...children) => {
      camera?.stop();
      camera = null;
      el.innerHTML = '';
      const box = h('div', { class: 'notice' });
      box.append(...children);
      el.append(box);
      return box;
    };
    const button = (label, cls, fn) => {
      const b = h('button', { type: 'button', class: `btn ${cls}` }, label);
      b.addEventListener('click', fn);
      return b;
    };

    const ui = {
      showBusy(message) {
        if (camera) { camera.pause(); camera.setMessage(message); }
        else panel(h('p', {}, message));
      },
      showError(message) {
        if (camera) camera.setMessage(message, 'error');
        else panel(h('p', { class: 'error' }, message), button('Torna alla scansione', '', backToScan));
      },
      resumeScanning() {
        if (camera) setTimeout(() => camera?.resume(), 2000);
      },
      showOwned(book, { onAddAnyway }) {
        panel(
          h('h1', {}, "Ce l'hai già"),
          h('p', {}, [book.title, book.author].filter(Boolean).join(' — ')),
          button('Apri scheda', '', () => openBook(el, book, backToScan)),
          button('Aggiungi comunque', 'secondary', () => onAddAnyway()),
          button('Scansiona un altro', 'secondary', backToScan),
        );
      },
      showForm(draft, { coverImageBase64, allowDuplicate } = {}) {
        camera?.stop();
        camera = null;
        window.scrollTo?.(0, 0);
        const { genres, dewey } = loadCatalog();
        return renderBookForm(el, draft, { genres, dewey, coverImageBase64, allowDuplicate, mode: 'new', onDone: backToScan });
      },
    };

    const flow = createScanFlow({ call, findOwnedLocal, loadCatalog, ui });
    const mountCamera = () => {
      camera = mountScanView(el, {
        onBarcode: flow.onBarcode,
        onTypedIsbn: flow.onBarcode, // stesso percorso di un codice scansionato
        onCoverFrame: flow.onCoverFrame,
        onManual: () => ui.showForm(manualDraft()),
        onModeChange: () => flow.resetCoverFailures(),
      });
    };
    mountCamera();
    refreshCatalog(); // aggiorna la copia locale per il controllo "ce l'ho già?"
    // In background si spegne solo la fotocamera: una scheda aperta resta com'è.
    let cameraWasLive = false;
    visibility = {
      hide() {
        cameraWasLive = Boolean(camera);
        camera?.stop();
        camera = null;
      },
      show() {
        if (cameraWasLive) mountCamera();
        cameraWasLive = false;
      },
    };
    return () => camera?.stop();
  },

  settings(el) {
    const s = getSettings();
    el.innerHTML = `
      <h1>Impostazioni</h1>
      <form class="settings">
        <label for="backendUrl">Indirizzo del servizio</label>
        <input id="backendUrl" type="url" inputmode="url" autocomplete="off" placeholder="https://script.google.com/macros/s/…/exec">
        <label for="secret">Codice segreto</label>
        <input id="secret" type="password" autocomplete="off">
        <div class="actions"><button class="btn" type="submit">Salva</button></div>
        <p class="muted" id="saved" hidden></p>
      </form>
      <div class="notice">
        <p><b>Classificazione Dewey</b><br><span class="muted">Completa i nomi dei settori (800 Letteratura, 850…) per i libri già salvati.</span></p>
        <button class="btn secondary" type="button" id="fillDewey">Completa nomi Dewey</button>
        <p class="muted" id="fillDeweyOut" hidden></p>
      </div>
      <div class="notice">
        <p><b>Copertine</b><br><span class="muted">Cerca su Google Books e Open Library le copertine dei libri già salvati che non ce l'hanno (solo libri con ISBN).</span></p>
        <button class="btn secondary" type="button" id="fillCovers">Cerca copertine mancanti</button>
        <p class="muted" id="fillCoversOut" hidden></p>
      </div>
      <div class="notice">
        <p><b>Completa dati da SBN</b><br><span class="muted">Riempie pagine, collana, traduttore e Dewey mancanti dei libri già salvati con la scheda del catalogo nazionale SBN, e ripulisce autori e lingue. Se mancano ancora Dewey o genere li chiede all'AI. Non cambia i dati già presenti.</span></p>
        <button class="btn secondary" type="button" id="fillSbn">Completa dati da SBN</button>
        <p class="muted" id="fillSbnOut" hidden></p>
        <div id="sbnProposals" hidden></div>
      </div>
      <div class="notice">
        <p><b>Verifica fonti</b><br><span class="muted">Controlla che Google Books, Open Library e SBN rispondano al servizio.</span></p>
        <button class="btn secondary" type="button" id="diag">Verifica fonti</button>
        <pre class="diag-out" id="diagOut" hidden></pre>
      </div>
      <p class="muted" id="version"></p>`;
    const diagBtn = el.querySelector('#diag');
    const diagOut = el.querySelector('#diagOut');
    diagBtn.addEventListener('click', async () => {
      diagBtn.disabled = true;
      diagOut.hidden = false;
      diagOut.textContent = 'Verifico…';
      try {
        diagOut.textContent = formatDiag(await call('diag', {})).join('\n');
      } catch (err) {
        diagOut.textContent = `Non riuscito: ${err.message}`;
      } finally {
        diagBtn.disabled = false;
      }
    });
    const sbnBtn = el.querySelector('#fillSbn');
    const sbnOut = el.querySelector('#fillSbnOut');
    sbnBtn.addEventListener('click', async () => {
      sbnBtn.disabled = true;
      sbnOut.hidden = false;
      sbnOut.textContent = 'Controllo i libri su SBN…';
      renderDeweyProposals(el.querySelector('#sbnProposals'), [], async () => ({ updated: 0 }));
      try {
        const { updated, checked, proposals, aiFilled } = await completeFromSbn(call, (p) => {
          sbnOut.textContent = `Controllati ${p.checked} libri, aggiornati: ${p.updated}${p.remaining ? ` · ne restano ${p.remaining}…` : ''}`;
        });
        const ai = aiFilled ? ` Per ${aiFilled} libri senza Dewey o genere li ha proposti l'AI (in giallo, "Campi suggeriti").` : '';
        sbnOut.textContent = checked ? `Fatto: ${updated} libri aggiornati su ${checked} controllati.${ai}` : 'Nessun libro nel catalogo.';
        renderDeweyProposals(el.querySelector('#sbnProposals'), proposals, (changes) => applyDewey(call, changes));
      } catch (err) {
        sbnOut.textContent = `Non riuscito: ${err.message}`;
      } finally {
        sbnBtn.disabled = false;
      }
    });
    const coversBtn = el.querySelector('#fillCovers');
    const coversOut = el.querySelector('#fillCoversOut');
    coversBtn.addEventListener('click', async () => {
      coversBtn.disabled = true;
      coversOut.hidden = false;
      coversOut.textContent = 'Cerco le copertine…';
      try {
        const { updated, checked, skippedNoIsbn } = await completeCovers(call, (p) => {
          coversOut.textContent = `Controllati ${p.checked} libri, copertine trovate: ${p.updated}${p.remaining ? ` · ne restano ${p.remaining}…` : ''}`;
        });
        const noIsbn = skippedNoIsbn ? ` ${skippedNoIsbn} libri senza ISBN non sono stati cercati.` : '';
        coversOut.textContent = checked
          ? `Fatto: ${updated} copertine trovate su ${checked} libri controllati.${noIsbn}`
          : `Nessun libro con ISBN senza copertina.${noIsbn}`;
      } catch (err) {
        coversOut.textContent = `Non riuscito: ${err.message}`;
      } finally {
        coversBtn.disabled = false;
      }
    });
    const fillBtn = el.querySelector('#fillDewey');
    const fillOut = el.querySelector('#fillDeweyOut');
    fillBtn.addEventListener('click', async () => {
      fillBtn.disabled = true;
      fillOut.hidden = false;
      fillOut.textContent = 'Sto chiedendo i nomi…';
      try {
        const { added: total, remaining } = await completeDeweyNames(call, ({ added, remaining }) => {
          fillOut.textContent = `Nomi aggiunti: ${added}${remaining ? ` · ne mancano ${remaining}…` : ''}`;
        });
        fillOut.textContent = remaining
          ? `Aggiunti ${total} nomi; ${remaining} non completati (AI non disponibile?). Puoi riprovare più tardi.`
          : total
            ? `Fatto: ${total} nomi aggiunti. I codici che l'AI non conosce sono segnati con "?" nella scheda Dewey del foglio.`
            : 'Tutti i nomi erano già presenti.';
      } catch (err) {
        fillOut.textContent = `Non riuscito: ${err.message}`;
      } finally {
        fillBtn.disabled = false;
      }
    });
    el.querySelector('#version').textContent = `Versione app: ${typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'sviluppo'}`;
    el.querySelector('#backendUrl').value = s.backendUrl;
    el.querySelector('#secret').value = s.secret;
    el.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      saveSettings({ backendUrl: el.querySelector('#backendUrl').value, secret: el.querySelector('#secret').value });
      const out = el.querySelector('#saved');
      out.hidden = false;
      out.textContent = 'Salvato. Verifico il collegamento…';
      try {
        const { books } = await call('catalog', {});
        out.textContent = `Collegamento riuscito: ${books.length} libri in biblioteca.`;
        refreshCatalog();
      } catch (err) {
        out.textContent = `Salvato, ma il collegamento non riesce: ${err.message}`;
      }
    });
  },
};

export function showTab(name) {
  if (onLeave) { onLeave(); onLeave = null; }
  visibility = null;
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  const el = view();
  el.innerHTML = '';
  onLeave = tabs[name](el) || null;
}

function start() {
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
  const { backendUrl, secret } = getSettings();
  const first = () => showTab(backendUrl && secret ? 'library' : 'settings');
  // La copia del catalogo (IndexedDB) si carica prima di mostrare la biblioteca.
  const loading = initCatalog();
  if (loading) loading.finally(first);
  else first();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  // Uscendo dall'app (Home, blocco schermo) la fotocamera si spegne; al ritorno si riaccende.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) visibility?.hide();
    else visibility?.show();
  });
}

if (typeof document !== 'undefined' && document.getElementById('view')) start();
