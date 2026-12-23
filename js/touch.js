// Mobile / touch controls: virtual joystick, drag-to-look and on-screen buttons.
// Every button is defined in CONTROLS and can be moved / resized by the player (Customize Controls),
// with the layout saved in settings. Buttons map onto the same virtual keys and mouse state the keyboard uses.
import { G, markOpened } from './state.js';
import { setKey, mouse, analog } from './input.js';

export const isTouch = (('ontouchstart' in window) || navigator.maxTouchPoints > 0) && matchMedia('(pointer: coarse)').matches;
export const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;

// mode: 'foot' (on foot only), 'car' (driving only), 'both'
// pos: default centre, measured in CSS px from a screen edge: [anchorX ('l'|'r'), dx, anchorY ('t'|'b'), dy]
const CONTROLS = [
  // on foot
  { id: 'fire', key: 'FIRE', word: 'FIRE', mouse: 'left', mode: 'foot', size: 86, pos: ['r', 52, 'b', 52], cls: 'fire' },
  { id: 'aim', key: 'RMB', word: 'AIM', mouse: 'right', mode: 'foot', pos: ['r', 140, 'b', 36], aim: true },
  { id: 'jump', key: 'SPACE', word: 'JUMP', code: 'Space', mode: 'foot', pos: ['r', 44, 'b', 142] },
  { id: 'enter', key: 'F', word: 'CAR', code: 'KeyF', mode: 'foot', pos: ['r', 120, 'b', 112] },
  { id: 'act', key: 'E', word: 'E', code: 'KeyE', mode: 'foot', pos: ['r', 200, 'b', 98] },
  { id: 'wpn', key: 'Q', word: 'WPN', code: 'KeyQ', mode: 'foot', size: 50, pos: ['r', 212, 'b', 30] },
  { id: 'rld', key: 'R', word: 'RLD', code: 'KeyR', mode: 'foot', size: 50, pos: ['r', 108, 'b', 190] },
  // driving
  { id: 'gas', key: 'W', word: 'GAS', code: 'KeyW', mode: 'car', size: 86, pos: ['r', 52, 'b', 52], cls: 'gas' },
  { id: 'rev', key: 'S', word: 'REV', code: 'KeyS', mode: 'car', pos: ['r', 140, 'b', 34] },
  { id: 'hbrake', key: 'SPACE', word: 'H-BRAKE', code: 'Space', mode: 'car', pos: ['r', 40, 'b', 142] },
  { id: 'exit', key: 'F', word: 'EXIT', code: 'KeyF', mode: 'car', pos: ['r', 130, 'b', 118] },
  { id: 'actCar', key: 'E', word: 'E', code: 'KeyE', mode: 'car', size: 50, pos: ['r', 205, 'b', 190] },
  { id: 'horn', key: 'H', word: 'HORN', code: 'KeyH', mode: 'car', size: 50, pos: ['r', 212, 'b', 30] },
  { id: 'siren', key: 'G', word: 'SIREN', code: 'KeyG', mode: 'car', size: 50, pos: ['r', 212, 'b', 108] },
  { id: 'fireCar', key: 'FIRE', word: 'FIRE', mouse: 'left', mode: 'car', size: 50, pos: ['r', 100, 'b', 200], cls: 'fire' },
  // top bar (always)
  { id: 'pause', key: 'P', word: 'II PAUSE', code: 'KeyP', mode: 'both', size: 40, pos: ['l', 162, 't', 26], pill: true },
  { id: 'map', key: 'M', word: 'MAP', code: 'KeyM', mode: 'both', size: 40, pos: ['l', 214, 't', 26], pill: true },
  { id: 'phone', key: 'J', word: 'PHONE', code: 'KeyJ', mode: 'both', size: 40, pos: ['l', 266, 't', 26], pill: true },
  { id: 'call', key: 'C', word: 'CALL CAR', code: 'KeyC', mode: 'both', size: 40, pos: ['l', 318, 't', 26], pill: true },
  { id: 'cam', key: 'V', word: 'CAM', code: 'KeyV', mode: 'both', size: 40, pos: ['l', 370, 't', 26], pill: true },
  { id: 'cheat', key: 'K', word: 'CHEATS', code: 'KeyK', mode: 'both', size: 40, pos: ['l', 422, 't', 26], pill: true, god: true }, // only with god mode
];
const STICK = { id: 'stick', size: 140, pos: ['l', 94, 'b', 94] };

const $ = (id) => document.getElementById(id);
function capture(el, id) { try { el.setPointerCapture(id); } catch (e) { /* pointer already gone */ } }
const els = {}; // id -> element
let aimLocked = false, editing = false, editMode = 'foot', selected = null;

function cfg() {
  const s = G.settings;
  if (!s.touch) s.touch = {};
  const t = s.touch;
  if (!t.layout) t.layout = {};
  if (t.opacity == null) t.opacity = 0.85;
  if (!t.labels) t.labels = 'keys';
  return t;
}
function safeInsets() {
  const p = getComputedStyle($('safeProbe'));
  return { l: parseFloat(p.paddingLeft) || 0, r: parseFloat(p.paddingRight) || 0, t: parseFloat(p.paddingTop) || 0, b: parseFloat(p.paddingBottom) || 0 };
}
// Centre position (px) and size for a control, from the saved layout or its default.
function placement(c) {
  const W = innerWidth, H = innerHeight, L = cfg().layout[c.id] || {}, ins = safeInsets();
  let x, y;
  if (L.fx != null) { x = L.fx * W; y = L.fy * H; }
  else {
    const [ax, dx, ay, dy] = c.pos;
    x = ax === 'l' ? ins.l + dx : W - ins.r - dx;
    y = ay === 't' ? ins.t + dy : H - ins.b - dy;
  }
  const size = (c.size || 58) * (L.s || 1);
  return { x: Math.min(W - size / 2, Math.max(size / 2, x)), y: Math.min(H - size / 2, Math.max(size / 2, y)), size };
}
function layoutAll() {
  const t = cfg(), ins = safeInsets();
  let barX = ins.l + 142, barY = 0; // top-bar buttons without a custom position flow left to right
  for (const c of [...CONTROLS, STICK]) {
    const el = els[c.id]; if (!el) continue;
    if (c.god) { el.style.display = G.god.on ? '' : 'none'; if (!G.god.on) continue; }
    const p = placement(c);
    const w = c.pill ? Math.max(p.size, (el.textContent.length * 9 + 22) * (p.size / 40)) : p.size;
    if (c.pill && !(t.layout[c.id] && t.layout[c.id].fx != null)) {
      if (barX + w > innerWidth - ins.r - 150) { barX = ins.l + 142; barY += p.size + 6; } // small phones: second row
      p.x = barX + w / 2; p.y += barY; barX += w + 6;
    }
    el.style.width = w + 'px'; el.style.height = p.size + 'px';
    el.style.left = (p.x - w / 2) + 'px'; el.style.top = (p.y - p.size / 2) + 'px';
    el.style.fontSize = c.pill ? (p.size * 0.42) + 'px' : (p.size * ((c.key || '').length > 2 && t.labels === 'keys' ? 0.24 : 0.3)) + 'px';
    el.style.opacity = t.opacity;
  }
  const kn = $('knob'), sp = placement(STICK);
  kn.style.width = kn.style.height = sp.size * 0.43 + 'px';
  kn.style.margin = -(sp.size * 0.43) / 2 + 'px 0 0 ' + -(sp.size * 0.43) / 2 + 'px';
}
function applyLabels() {
  const keys = cfg().labels === 'keys';
  // top-bar buttons always show their names; action buttons show keys unless word labels are chosen
  for (const c of CONTROLS) { const el = els[c.id]; if (el) el.firstChild.textContent = keys && !c.pill ? c.key : c.word; }
  layoutAll();
}
function setAimLock(on) {
  aimLocked = on; mouse.right = on;
  els.aim && els.aim.classList.toggle('on', on);
}

export function initTouch() {
  if (!isTouch) return;
  document.body.classList.add('touch');
  if (isIOS) document.body.classList.add('ios');
  const ui = $('touchUI'); // shown by updateTouch once the game is running
  ui.addEventListener('contextmenu', (e) => e.preventDefault());
  const box = $('touchCtrls');

  // ----- joystick (move / drive) -----
  const stick = $('stick'), knob = $('knob');
  els.stick = stick;
  let sid = null, cx = 0, cy = 0;
  const applyStick = (dx, dy) => {
    const R = stick.offsetWidth * 0.4;
    const m = Math.min(1, Math.hypot(dx, dy) / R);
    const a = Math.atan2(dy, dx), kx = Math.cos(a) * m * R, ky = Math.sin(a) * m * R;
    knob.style.transform = `translate(${kx}px, ${ky}px)`;
    analog.x = kx / R; analog.y = ky / R; analog.active = true;
  };
  stick.addEventListener('pointerdown', (e) => {
    if (editing) return;
    sid = e.pointerId; capture(stick, sid);
    const r = stick.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2;
    applyStick(e.clientX - cx, e.clientY - cy); e.preventDefault();
  });
  stick.addEventListener('pointermove', (e) => { if (e.pointerId === sid) applyStick(e.clientX - cx, e.clientY - cy); });
  const endStick = (e) => { if (e.pointerId !== sid) return; sid = null; knob.style.transform = ''; analog.x = analog.y = 0; analog.active = false; };
  stick.addEventListener('pointerup', endStick); stick.addEventListener('pointercancel', endStick);

  // ----- look pad (drag anywhere else to turn the camera) -----
  const pad = $('lookPad'), looks = new Map();
  pad.addEventListener('pointerdown', (e) => { if (editing) { select(null); return; } looks.set(e.pointerId, { x: e.clientX, y: e.clientY }); capture(pad, e.pointerId); e.preventDefault(); });
  pad.addEventListener('pointermove', (e) => {
    const l = looks.get(e.pointerId); if (!l) return;
    mouse.dx += (e.clientX - l.x) * 1.7; mouse.dy += (e.clientY - l.y) * 1.7;
    l.x = e.clientX; l.y = e.clientY;
  });
  const endLook = (e) => looks.delete(e.pointerId);
  pad.addEventListener('pointerup', endLook); pad.addEventListener('pointercancel', endLook);

  // ----- buttons, built from CONTROLS -----
  for (const c of CONTROLS) {
    const b = document.createElement('button');
    b.className = `tc ${c.mode} ${c.cls || ''} ${c.pill ? 'pill' : ''}`;
    b.dataset.id = c.id;
    b.appendChild(document.createElement('span'));
    box.appendChild(b); els[c.id] = b;
    let downAt = 0, wasLocked = false;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); capture(b, e.pointerId);
      if (editing) { startDrag(c, b, e); return; }
      b.classList.add('down');
      if (navigator.vibrate) { try { navigator.vibrate(8); } catch (err) { /* ignore */ } }
      if (c.code) setKey(c.code, true);
      if (c.mouse === 'left') { mouse.left = true; mouse.leftPressed = true; }
      if (c.aim) { downAt = performance.now(); wasLocked = aimLocked; mouse.right = true; }
    });
    const up = () => {
      if (editing) return;
      b.classList.remove('down');
      if (c.code) setKey(c.code, false);
      if (c.mouse === 'left') mouse.left = false;
      if (c.aim) {
        // quick tap toggles the aim lock; holding aims only while held
        if (performance.now() - downAt < 260) setAimLock(!wasLocked);
        else setAimLock(wasLocked);
      }
    };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
  }
  stick.addEventListener('pointerdown', (e) => { if (editing) { e.preventDefault(); startDrag(STICK, stick, e); } });

  // ----- layout editor -----
  let drag = null;
  function select(c) {
    selected = c;
    for (const id in els) els[id].classList.toggle('sel', !!c && c.id === id);
    $('teName').textContent = c ? (c.id === 'stick' ? 'Joystick' : `${c.word} (${c.key})`) : 'Tap a button to resize it';
    const L = c ? cfg().layout[c.id] || {} : {};
    $('teSize').disabled = !c; $('teSize').value = L.s || 1;
  }
  function startDrag(c, el, e) {
    select(c);
    const p = placement(c);
    drag = { c, el, id: e.pointerId, ox: e.clientX - p.x, oy: e.clientY - p.y };
  }
  addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const L = cfg().layout[drag.c.id] = cfg().layout[drag.c.id] || {};
    L.fx = (e.clientX - drag.ox) / innerWidth; L.fy = (e.clientY - drag.oy) / innerHeight;
    layoutAll();
  });
  addEventListener('pointerup', (e) => { if (drag && e.pointerId === drag.id) drag = null; });
  $('teSize').addEventListener('input', () => {
    if (!selected) return;
    const L = cfg().layout[selected.id] = cfg().layout[selected.id] || {};
    L.s = +$('teSize').value; layoutAll();
  });
  $('teOpacity').addEventListener('input', () => { cfg().opacity = +$('teOpacity').value; layoutAll(); });
  $('teLabels').addEventListener('click', () => { cfg().labels = cfg().labels === 'keys' ? 'words' : 'keys'; $('teLabels').textContent = cfg().labels === 'keys' ? 'LABELS: KEYS' : 'LABELS: WORDS'; applyLabels(); });
  $('teMode').addEventListener('click', () => { editMode = editMode === 'foot' ? 'car' : 'foot'; showEditMode(); });
  $('teReset').addEventListener('click', () => { const t = cfg(); t.layout = {}; t.opacity = 0.85; $('teOpacity').value = 0.85; select(null); layoutAll(); });
  $('teDone').addEventListener('click', () => closeEditor());
  $('teMove').addEventListener('click', () => $('touchEditor').classList.toggle('bottom'));

  // keep the page from scrolling / zooming while playing (iOS needs gesture events blocked too)
  document.addEventListener('touchmove', (e) => { if ((G.started && !G.uiOpen && !G.paused) || editing) e.preventDefault(); }, { passive: false });
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault());
  addEventListener('resize', layoutAll);
  G.onResize = layoutAll;
  addEventListener('orientationchange', () => setTimeout(layoutAll, 300));
  applyLabels();
}

function showEditMode() {
  document.body.classList.toggle('in-car', editMode === 'car');
  $('teMode').textContent = editMode === 'car' ? 'EDITING: IN CAR' : 'EDITING: ON FOOT';
}
export function openEditor() {
  if (!isTouch) return;
  editing = true; markOpened();
  editMode = G.player && G.player.vehicle ? 'car' : 'foot';
  document.body.classList.add('touch-edit');
  $('touchUI').classList.remove('hidden');
  $('touchEditor').classList.remove('hidden');
  $('teOpacity').value = cfg().opacity;
  $('teLabels').textContent = cfg().labels === 'keys' ? 'LABELS: KEYS' : 'LABELS: WORDS';
  for (const id in els) els[id].classList.remove('sel');
  $('teName').textContent = 'Tap a button to resize it'; $('teSize').disabled = true;
  showEditMode(); layoutAll();
}
function closeEditor() {
  editing = false;
  document.body.classList.remove('touch-edit');
  $('touchEditor').classList.add('hidden');
  for (const id in els) els[id].classList.remove('sel');
  G.save && G.save();
  G.onTouchEditorClosed && G.onTouchEditorClosed();
}

// Per-frame: show driving-only buttons in cars, hide controls behind menus.
export function updateTouch() {
  if (!isTouch || editing) return;
  const P = G.player, ui = $('touchUI');
  document.body.classList.toggle('in-car', !!(P && P.vehicle));
  const hidden = !G.started || G.paused || !!G.uiOpen || !P || P.dead;
  ui.classList.toggle('hidden', hidden);
  if (P && P.vehicle && aimLocked) setAimLock(false);
  if (hidden) { if (mouse.right && !aimLocked) mouse.right = false; }
  else if (aimLocked) mouse.right = true;
}
