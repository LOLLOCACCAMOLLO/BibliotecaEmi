// Schermata fotocamera: selettore Codice | Copertina, lettura dal vivo e scatto automatico.
import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { frameMetrics, SteadinessTracker } from './cover-detector.js';
import { openIsbnEntry } from './isbn-entry.js';
import { chooseBackCamera, videoConstraints, focusConstraints, nextCamera, describeCamera } from './camera.js';

const HINT_MSG = {
  code: 'Inquadra il codice a barre sul retro',
  cover: 'Inquadra la copertina e tienila ferma',
};
const PERMISSION_MSG = "Per scansionare consenti l'uso della fotocamera a Safari (Impostazioni › Safari › Fotocamera)";

function h(tag, attrs = {}, text) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}

/**
 * @param {HTMLElement} container
 * @param {{onBarcode(text: string): void, onCoverFrame(jpegBase64: string): void, onManual(): void,
 *          onTypedIsbn(isbn: string): void,
 *          onModeChange?(mode: 'code'|'cover'): void, onRetry?(): void,
 *          onQuickToggle?(on: boolean): void, onOpenQueue?(): void}} handlers
 * @param {{tracker?: object, quick?: boolean, queue?: {total: number, ready: number}}} [opts]
 *   quick: scansione rapida accesa · queue: libri già in coda
 */
export function mountScanView(container, handlers, opts = {}) {
  let mode = 'code';
  let stream = null;
  let controls = null;
  let timer = null;
  let paused = false;
  let stopped = false;
  let prevGray = null;
  const tracker = opts.tracker ?? new SteadinessTracker({ steadyMs: 500 });

  container.innerHTML = '';
  const root = h('div', { class: 'scan' });
  const video = h('video', { playsinline: '', muted: '', autoplay: '' });
  video.muted = true;
  const frame = h('div', { class: 'frame' });
  const msg = h('div', { class: 'msg' }, HINT_MSG.code);
  const manual = h('button', { type: 'button', class: 'manual' }, 'Inserisci a mano');
  const typeIsbn = h('button', { type: 'button', class: 'type-isbn' }, '⌨ Digita ISBN');
  const switchLens = h('button', { type: 'button', class: 'lens' }, '🔄 Cambia obiettivo');
  const infoBtn = h('button', { type: 'button', class: 'info', 'aria-label': 'Informazioni fotocamera' }, 'ⓘ');
  const diag = h('div', { class: 'diag', hidden: '' });
  const sw = h('div', { class: 'mode-switch', role: 'tablist' });
  const btnCode = h('button', { type: 'button', class: 'on' }, 'Codice');
  const btnCover = h('button', { type: 'button' }, 'Copertina');
  sw.append(btnCode, btnCover);
  const quickBtn = h('button', { type: 'button', class: 'quick', role: 'switch', 'aria-checked': String(Boolean(opts.quick)) });
  quickBtn.append(h('span', { class: 'knob', 'aria-hidden': 'true' }), h('span', {}, 'Scansione rapida'));
  const queueBtn = h('button', { type: 'button', class: 'queue-btn' });
  root.append(video, frame, msg, manual, typeIsbn, switchLens, queueBtn, infoBtn, diag, quickBtn, sw);
  container.append(root);

  const small = document.createElement('canvas');
  const big = document.createElement('canvas');

  function setMessage(text, kind = '') {
    msg.textContent = text;
    msg.className = 'msg' + (kind ? ` ${kind}` : '');
  }

  function setQueue({ total, ready }) {
    queueBtn.hidden = !total;
    queueBtn.textContent = `📋 Coda: ${total}${ready ? ` · ${ready} ${ready === 1 ? 'pronta' : 'pronte'}` : ''}`;
  }
  setQueue(opts.queue ?? { total: 0, ready: 0 });

  function stopDetectors() {
    controls?.stop();
    controls = null;
    if (timer) clearInterval(timer);
    timer = null;
  }

  function captureJpeg() {
    const vw = video.videoWidth, vh = video.videoHeight;
    const scale = Math.min(1, 768 / Math.max(vw, vh)); // basta per leggere titolo e autore, e viaggia più veloce
    big.width = Math.round(vw * scale);
    big.height = Math.round(vh * scale);
    big.getContext('2d').drawImage(video, 0, 0, big.width, big.height);
    return big.toDataURL('image/jpeg', 0.8).split(',')[1];
  }

  function coverTick() {
    if (paused || !video.videoWidth) return;
    const w = 160;
    const hgt = Math.round((video.videoHeight / video.videoWidth) * w);
    small.width = w;
    small.height = hgt;
    const ctx = small.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(video, 0, 0, w, hgt);
    const m = frameMetrics(ctx.getImageData(0, 0, w, hgt), prevGray);
    prevGray = m.gray;
    if (tracker.push(m, performance.now())) {
      paused = true;
      handlers.onCoverFrame(captureJpeg());
    }
  }

  async function startDetectors() {
    stopDetectors();
    if (stopped || !stream) return;
    if (mode === 'code') {
      const hints = new Map([
        [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A]],
        [DecodeHintType.TRY_HARDER, true],
      ]);
      const reader = new BrowserMultiFormatReader(hints);
      controls = await reader.decodeFromVideoElement(video, (result) => {
        if (result && !paused) {
          paused = true;
          handlers.onBarcode(result.getText());
        }
      });
    } else {
      prevGray = null;
      tracker.reset();
      timer = setInterval(coverTick, 150);
    }
  }

  function setMode(next) {
    mode = next;
    btnCode.classList.toggle('on', mode === 'code');
    btnCover.classList.toggle('on', mode === 'cover');
    quickBtn.hidden = mode !== 'code'; // la coda vale per i codici a barre
    setMessage(HINT_MSG[mode]);
    paused = false;
    handlers.onModeChange?.(mode);
    startDetectors();
  }

  const open = (deviceId) => navigator.mediaDevices.getUserMedia({ video: videoConstraints(deviceId), audio: false });
  const LENS_KEY = 'appLibri.camera';
  const savedLens = () => { try { return localStorage.getItem(LENS_KEY); } catch { return null; } };
  const saveLens = (id) => { try { localStorage.setItem(LENS_KEY, id); } catch { /* non essenziale */ } };

  async function applyFocus(s) {
    const track = s.getVideoTracks()[0];
    const focus = focusConstraints(track?.getCapabilities?.());
    if (focus) await track.applyConstraints(focus).catch(() => {});
  }

  /** Apre l'obiettivo scelto in passato dall'utente, altrimenti la posteriore principale, Full HD, fuoco continuo. */
  async function openBestCamera() {
    let s = await open();
    try {
      // Le etichette delle fotocamere sono leggibili solo dopo il permesso: per questo si apre prima la predefinita.
      const devices = await navigator.mediaDevices.enumerateDevices();
      const saved = savedLens();
      const best = saved && devices.some((d) => d.deviceId === saved) ? saved : chooseBackCamera(devices);
      const current = s.getVideoTracks()[0]?.getSettings?.().deviceId;
      if (best && best !== current) {
        s.getTracks().forEach((t) => t.stop());
        try {
          s = await open(best);
        } catch {
          s = await open(); // quella scelta non si apre: si torna alla predefinita
        }
      }
    } catch {
      /* enumerateDevices non disponibile: si tiene la predefinita */
    }
    await applyFocus(s);
    return s;
  }

  /** Testo del pannello ⓘ: versione dell'app, obiettivo in uso e tutte le fotocamere. */
  async function refreshDiag() {
    const track = stream?.getVideoTracks()[0];
    const version = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'sviluppo';
    const lines = [`Versione app: ${version}`];
    if (track) {
      lines.push(`In uso: ${describeCamera({ label: track.label, settings: track.getSettings?.(), capabilities: track.getCapabilities?.() })}`);
    }
    try {
      const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      lines.push(`Fotocamere (${devices.length}):`, ...devices.map((d) => `• ${d.label || '(senza nome)'}`));
    } catch { /* non disponibile */ }
    diag.textContent = lines.join('\n');
  }

  async function changeLens() {
    if (!stream) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const current = stream.getVideoTracks()[0]?.getSettings?.().deviceId;
      const next = nextCamera(devices, current);
      if (!next) { setMessage('C\'è un solo obiettivo disponibile'); return; }
      stopDetectors();
      stream.getTracks().forEach((t) => t.stop());
      stream = await open(next);
      await applyFocus(stream);
      saveLens(next);
      video.srcObject = stream;
      await video.play().catch(() => {});
      setMessage(`Obiettivo: ${stream.getVideoTracks()[0]?.label || 'cambiato'}`);
      if (!diag.hidden) refreshDiag();
      await startDetectors();
    } catch (err) {
      showPermissionProblem(err);
    }
  }

  async function start() {
    try {
      stream = await openBestCamera();
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
      video.srcObject = stream;
      await video.play().catch(() => {});
      await startDetectors();
    } catch (err) {
      showPermissionProblem(err);
    }
  }

  function showPermissionProblem(err) {
    root.innerHTML = '';
    const box = h('div', { class: 'notice' });
    const text = err?.name === 'NotAllowedError' ? PERMISSION_MSG : 'Fotocamera non disponibile su questo dispositivo.';
    box.append(h('p', {}, text));
    const retry = h('button', { type: 'button', class: 'btn' }, 'Riprova');
    retry.addEventListener('click', () => (handlers.onRetry ? handlers.onRetry() : mountScanView(container, handlers, opts)));
    const manualBtn = h('button', { type: 'button', class: 'btn secondary' }, 'Inserisci a mano');
    manualBtn.addEventListener('click', () => handlers.onManual());
    const typeBtn = h('button', { type: 'button', class: 'btn secondary' }, 'Digita ISBN');
    typeBtn.addEventListener('click', () => openIsbnEntry(box, { onSubmit: (isbn) => handlers.onTypedIsbn(isbn), onCancel: () => {} }));
    box.append(retry, manualBtn, typeBtn, queueBtn);
    root.append(box);
    root.classList.add('scan-error');
  }

  btnCode.addEventListener('click', () => setMode('code'));
  btnCover.addEventListener('click', () => setMode('cover'));
  manual.addEventListener('click', () => handlers.onManual());
  quickBtn.addEventListener('click', () => {
    const on = quickBtn.getAttribute('aria-checked') !== 'true';
    quickBtn.setAttribute('aria-checked', String(on));
    setMessage(on ? 'Inquadra un codice dopo l\'altro' : HINT_MSG.code);
    handlers.onQuickToggle?.(on);
  });
  queueBtn.addEventListener('click', () => handlers.onOpenQueue?.());
  let entry = null;
  typeIsbn.addEventListener('click', () => {
    if (entry) return;
    paused = true; // niente letture automatiche mentre si scrive
    entry = openIsbnEntry(root, {
      onSubmit: (isbn) => { entry = null; handlers.onTypedIsbn(isbn); },
      onCancel: () => { entry = null; paused = false; tracker.reset(); prevGray = null; },
    });
  });
  switchLens.addEventListener('click', () => changeLens());
  infoBtn.addEventListener('click', () => {
    diag.hidden = !diag.hidden;
    if (!diag.hidden) refreshDiag();
  });

  start();

  return {
    setMessage,
    setQueue,
    /** Torna subito a leggere lasciando il messaggio; flash: lampo verde sulla cornice. */
    next({ flash = false } = {}) {
      if (flash) {
        frame.classList.remove('hit');
        void frame.offsetWidth; // fa ripartire l'animazione
        frame.classList.add('hit');
      }
      paused = false;
    },
    pause() { paused = true; },
    resume() {
      paused = false;
      tracker.reset();
      prevGray = null;
      setMessage(HINT_MSG[mode]);
    },
    stop() {
      stopped = true;
      stopDetectors();
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
    },
  };
}
