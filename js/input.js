import { G } from './state.js';

const keys = new Set();
const pressed = new Set();
export const mouse = { dx: 0, dy: 0, left: false, right: false, leftPressed: false, wheel: 0, locked: false };
let canvasEl = null;

export function initInput(canvas) {
  canvasEl = canvas;
  addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (!keys.has(e.code)) pressed.add(e.code);
    keys.add(e.code);
    if (['Space', 'ArrowUp', 'ArrowDown', 'Tab', 'AltLeft'].includes(e.code)) e.preventDefault();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); mouse.left = mouse.right = false; });
  canvas.addEventListener('mousedown', (e) => {
    if (G.touch) return;
    if (!mouse.locked && G.started && !G.paused) requestLock();
    if (e.button === 0) { mouse.left = true; mouse.leftPressed = true; }
    if (e.button === 2) mouse.right = true;
  });
  addEventListener('mouseup', (e) => {
    if (e.button === 0) mouse.left = false;
    if (e.button === 2) mouse.right = false;
  });
  addEventListener('mousemove', (e) => {
    // With pointer lock use raw movement; without it, allow drag-to-look.
    if (G.touch) return; // touch look is handled by the touch controls
    if (mouse.locked || mouse.left || mouse.right) { mouse.dx += e.movementX; mouse.dy += e.movementY; }
  });
  addEventListener('wheel', (e) => { mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('pointerlockchange', () => {
    mouse.locked = document.pointerLockElement === canvas;
    if (!mouse.locked && G.started && !G.paused && !G.uiOpen && G.onUnlock) G.onUnlock();
  });
}
export function requestLock() {
  if (G.touch) return;
  try { const p = canvasEl.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* unsupported */ }
}
export function releaseLock() { if (document.pointerLockElement) document.exitPointerLock(); }
// analog stick from touch controls (x: right +, y: down +)
export const analog = { x: 0, y: 0, active: false };
// virtual keys for touch controls
export function setKey(code, down) {
  if (down) { if (!keys.has(code)) pressed.add(code); keys.add(code); }
  else keys.delete(code);
}
export const key = (c) => !G.inputOff && keys.has(c);
export const keyPressed = (c) => !G.inputOff && pressed.has(c);
export function endFrame() {
  pressed.clear();
  mouse.dx = mouse.dy = 0;
  mouse.leftPressed = false;
  mouse.wheel = 0;
}
