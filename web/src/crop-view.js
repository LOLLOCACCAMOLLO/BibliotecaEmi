// Schermata di ritaglio: la foto a tutto schermo con i quattro angoli del libro trascinabili.
import { isConvex } from './quad.js';

const SVG = 'http://www.w3.org/2000/svg';
const NAMES = ['in alto a sinistra', 'in alto a destra', 'in basso a destra', 'in basso a sinistra'];
const LOUPE = 110; // lente: il dito copre l'angolo che si sta spostando
const LOUPE_ZOOM = 2.5;

function h(tag, attrs = {}, text) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}

/**
 * @param {HTMLElement} parent
 * @param {{photo: HTMLCanvasElement, quad: {x: number, y: number}[], found: boolean}} o quad in pixel della foto
 * @returns {Promise<{action: 'crop', quad: object[]}|{action: 'whole'}|{action: 'cancel'}>}
 */
export function openCropView(parent, { photo, quad, found }) {
  const W = photo.width, H = photo.height;
  const q = quad.map((p) => ({ ...p }));
  let scale = 1;

  const root = h('div', { class: 'crop', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Ritaglia la copertina' });
  const msg = h('p', { class: 'crop-msg' }, found
    ? 'Controlla la cornice: se serve, trascina gli angoli'
    : 'Non trovo i bordi del libro: trascina gli angoli sulla copertina');
  const stage = h('div', { class: 'crop-stage' });
  const box = h('div', { class: 'crop-box' });
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const shade = document.createElementNS(SVG, 'path');
  shade.setAttribute('class', 'shade');
  shade.setAttribute('fill-rule', 'evenodd');
  const frame = document.createElementNS(SVG, 'polygon');
  frame.setAttribute('class', 'frame');
  svg.append(shade, frame);
  const loupe = h('canvas', { class: 'crop-loupe', width: String(LOUPE), height: String(LOUPE), hidden: '' });
  box.append(photo, svg);
  const handles = q.map((_, i) => {
    const b = h('button', { type: 'button', class: 'crop-handle', 'aria-label': `Angolo ${NAMES[i]}` });
    box.append(b);
    return b;
  });
  stage.append(box, loupe);
  const actions = h('div', { class: 'crop-actions' });
  const use = h('button', { type: 'button', class: 'btn crop-use' }, 'Usa');
  const whole = h('button', { type: 'button', class: 'btn secondary crop-whole' }, 'Usa foto intera');
  const cancel = h('button', { type: 'button', class: 'btn secondary crop-cancel' }, 'Annulla');
  actions.append(use, whole, cancel);
  root.append(msg, stage, actions);
  parent.append(root);

  function paint() {
    const pts = q.map((p) => `${p.x},${p.y}`);
    frame.setAttribute('points', pts.join(' '));
    shade.setAttribute('d', `M0,0H${W}V${H}H0Z M${pts.join('L')}Z`);
    handles.forEach((b, i) => { b.style.left = `${(q[i].x / W) * 100}%`; b.style.top = `${(q[i].y / H) * 100}%`; });
  }

  function layout() {
    scale = Math.min(stage.clientWidth / W, stage.clientHeight / H) || 1;
    box.style.width = `${W * scale}px`;
    box.style.height = `${H * scale}px`;
  }

  function showLoupe(i) {
    const ctx = loupe.getContext?.('2d');
    if (!ctx) return;
    loupe.hidden = false;
    loupe.classList.toggle('right', q[i].x < W / 2); // dalla parte opposta al dito
    const side = LOUPE / (scale * LOUPE_ZOOM);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, LOUPE, LOUPE);
    ctx.drawImage(photo, q[i].x - side / 2, q[i].y - side / 2, side, side, 0, 0, LOUPE, LOUPE);
    ctx.strokeStyle = '#ffd34d';
    ctx.beginPath();
    ctx.moveTo(LOUPE / 2, LOUPE / 2 - 12); ctx.lineTo(LOUPE / 2, LOUPE / 2 + 12);
    ctx.moveTo(LOUPE / 2 - 12, LOUPE / 2); ctx.lineTo(LOUPE / 2 + 12, LOUPE / 2);
    ctx.stroke();
  }

  /** Sposta un angolo restando nella foto; una cornice intrecciata non è ammessa. */
  function move(i, x, y) {
    const old = q[i];
    q[i] = { x: Math.min(W, Math.max(0, x)), y: Math.min(H, Math.max(0, y)) };
    if (!isConvex(q)) q[i] = old;
    paint();
  }

  handles.forEach((b, i) => {
    let start = null;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      b.focus?.();
      b.setPointerCapture?.(e.pointerId);
      start = { px: e.clientX, py: e.clientY, x: q[i].x, y: q[i].y };
      showLoupe(i);
    });
    b.addEventListener('pointermove', (e) => {
      if (!start) return;
      move(i, start.x + (e.clientX - start.px) / scale, start.y + (e.clientY - start.py) / scale);
      showLoupe(i);
    });
    const end = () => { start = null; loupe.hidden = true; };
    b.addEventListener('pointerup', end);
    b.addEventListener('pointercancel', end);
    b.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault();
      move(i, q[i].x + (d[0] * 4) / scale, q[i].y + (d[1] * 4) / scale);
    });
  });

  layout();
  paint();
  window.addEventListener('resize', layout);
  use.focus?.();

  return new Promise((resolve) => {
    const close = (result) => {
      window.removeEventListener('resize', layout);
      root.remove();
      resolve(result);
    };
    use.addEventListener('click', () => close({ action: 'crop', quad: q }));
    whole.addEventListener('click', () => close({ action: 'whole' }));
    cancel.addEventListener('click', () => close({ action: 'cancel' }));
    root.addEventListener('keydown', (e) => { if (e.key === 'Escape') close({ action: 'cancel' }); });
  });
}
