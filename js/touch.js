// Mobile / touch controls: virtual joystick, drag-to-look and on-screen buttons.
// Everything maps onto the same virtual keys and mouse state the keyboard uses.
import { G } from './state.js';
import { setKey, mouse } from './input.js';

export const isTouch = (('ontouchstart' in window) || navigator.maxTouchPoints > 0) && matchMedia('(pointer: coarse)').matches;

const $ = (id) => document.getElementById(id);
const held = new Set();
function capture(el, id) { try { el.setPointerCapture(id); } catch (e) { /* pointer already gone */ } }
function press(code, down) { if (down) held.add(code); else held.delete(code); setKey(code, down); }

export function initTouch() {
  if (!isTouch) return;
  document.body.classList.add('touch');
  const ui = $('touchUI'); // shown by updateTouch once the game is running
  ui.addEventListener('contextmenu', (e) => e.preventDefault());

  // ----- joystick (move / drive) -----
  const stick = $('stick'), knob = $('knob');
  let sid = null, cx = 0, cy = 0;
  const R = 55;
  const applyStick = (dx, dy) => {
    const m = Math.min(1, Math.hypot(dx, dy) / R);
    const a = Math.atan2(dy, dx), kx = Math.cos(a) * m * R, ky = Math.sin(a) * m * R;
    knob.style.transform = `translate(${kx}px, ${ky}px)`;
    const nx = kx / R, ny = ky / R, t = 0.32;
    press('KeyW', ny < -t); press('KeyS', ny > t); press('KeyA', nx < -t); press('KeyD', nx > t);
    press('ShiftLeft', m > 0.92 && !G.player.vehicle);
  };
  stick.addEventListener('pointerdown', (e) => {
    sid = e.pointerId; capture(stick, sid);
    const r = stick.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2;
    applyStick(e.clientX - cx, e.clientY - cy); e.preventDefault();
  });
  stick.addEventListener('pointermove', (e) => { if (e.pointerId === sid) applyStick(e.clientX - cx, e.clientY - cy); });
  const endStick = (e) => { if (e.pointerId !== sid) return; sid = null; knob.style.transform = ''; for (const k of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft']) press(k, false); };
  stick.addEventListener('pointerup', endStick); stick.addEventListener('pointercancel', endStick);

  // ----- look pad (drag anywhere else to turn the camera) -----
  const pad = $('lookPad'), looks = new Map();
  pad.addEventListener('pointerdown', (e) => { looks.set(e.pointerId, { x: e.clientX, y: e.clientY }); capture(pad, e.pointerId); e.preventDefault(); });
  pad.addEventListener('pointermove', (e) => {
    const l = looks.get(e.pointerId); if (!l) return;
    mouse.dx += (e.clientX - l.x) * 1.7; mouse.dy += (e.clientY - l.y) * 1.7;
    l.x = e.clientX; l.y = e.clientY;
  });
  const endLook = (e) => looks.delete(e.pointerId);
  pad.addEventListener('pointerup', endLook); pad.addEventListener('pointercancel', endLook);

  // ----- buttons -----
  for (const b of ui.querySelectorAll('[data-key], [data-mouse], [data-toggle]')) {
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); capture(b, e.pointerId); b.classList.add('down');
      if (b.dataset.key) press(b.dataset.key, true);
      if (b.dataset.mouse === 'left') { mouse.left = true; mouse.leftPressed = true; }
      if (b.dataset.toggle === 'aim') { mouse.right = !mouse.right; b.classList.toggle('on', mouse.right); }
    });
    const up = () => {
      b.classList.remove('down');
      if (b.dataset.key) press(b.dataset.key, false);
      if (b.dataset.mouse === 'left') mouse.left = false;
    };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
  }
  // keep the page from scrolling / zooming while playing
  document.addEventListener('touchmove', (e) => { if (G.started && !G.uiOpen && !G.paused) e.preventDefault(); }, { passive: false });
}

// Per-frame: show driving-only buttons in cars, hide controls behind menus.
export function updateTouch() {
  if (!isTouch) return;
  const P = G.player, ui = $('touchUI');
  document.body.classList.toggle('in-car', !!P.vehicle);
  ui.classList.toggle('hidden', !G.started || G.paused || !!G.uiOpen || P.dead);
  // weapons that can't aim: drop the aim toggle
  if (P.vehicle && mouse.right) { mouse.right = false; $('btnAim').classList.remove('on'); }
}
