// Schermata fotocamera: selettore Codice | Copertina, lettura dal vivo e scatto automatico.
import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { frameMetrics, SteadinessTracker } from './cover-detector.js';
import { chooseBackCamera, videoConstraints, focusConstraints } from './camera.js';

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
 *          onModeChange?(mode: 'code'|'cover'): void}} handlers
 * @param {{tracker?: object}} [opts]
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
  const sw = h('div', { class: 'mode-switch', role: 'tablist' });
  const btnCode = h('button', { type: 'button', class: 'on' }, 'Codice');
  const btnCover = h('button', { type: 'button' }, 'Copertina');
  sw.append(btnCode, btnCover);
  root.append(video, frame, msg, manual, sw);
  container.append(root);

  const small = document.createElement('canvas');
  const big = document.createElement('canvas');

  function setMessage(text, kind = '') {
    msg.textContent = text;
    msg.className = 'msg' + (kind ? ` ${kind}` : '');
  }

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
    setMessage(HINT_MSG[mode]);
    paused = false;
    handlers.onModeChange?.(mode);
    startDetectors();
  }

  const open = (deviceId) => navigator.mediaDevices.getUserMedia({ video: videoConstraints(deviceId), audio: false });

  /** Apre la fotocamera posteriore principale (non grandangolare/macro), Full HD, fuoco continuo. */
  async function openBestCamera() {
    let s = await open();
    try {
      // Le etichette delle fotocamere sono leggibili solo dopo il permesso: per questo si apre prima la predefinita.
      const best = chooseBackCamera(await navigator.mediaDevices.enumerateDevices());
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
    const track = s.getVideoTracks()[0];
    const focus = focusConstraints(track?.getCapabilities?.());
    if (focus) await track.applyConstraints(focus).catch(() => {});
    return s;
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
    retry.addEventListener('click', () => mountScanView(container, handlers, opts));
    const manualBtn = h('button', { type: 'button', class: 'btn secondary' }, 'Inserisci a mano');
    manualBtn.addEventListener('click', () => handlers.onManual());
    box.append(retry, manualBtn);
    root.append(box);
    root.classList.add('scan-error');
  }

  btnCode.addEventListener('click', () => setMode('code'));
  btnCover.addEventListener('click', () => setMode('cover'));
  manual.addEventListener('click', () => handlers.onManual());

  start();

  return {
    setMessage,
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
