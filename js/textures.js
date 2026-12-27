// Procedurally generated canvas textures: no image downloads needed.
import * as THREE from 'three';
import { G } from './state.js';
import { mulberry32 } from './util.js';

function mk(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}
function noise(ctx, w, h, amt, rng = Math.random) {
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() - 0.5) * amt;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}
export function toTex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = G.maxAniso || 4;
  return t;
}

// Facades: texture covers 8 window columns x 8 floors = 32m x 24m.
export const STYLES = {
  glass:    { wall: '#28313b', win: ['#4f6f8f', '#8db3d4'], ix: 3, iy: 4, frame: null },
  office:   { wall: '#b8b2a6', win: ['#2c3b4b', '#4d6378'], ix: 12, iy: 15, frame: '#d8d2c6' },
  brick:    { wall: '#8b4a37', win: ['#22282f', '#38424c'], ix: 17, iy: 14, frame: '#e9e2d4', brick: true },
  modern:   { wall: '#e4e2dc', win: ['#1f2c38', '#3f5a70'], ix: 0, iy: 18, frame: null, ribbon: true },
  stucco:   { wall: '#d4bf98', win: ['#2b3440', '#46576a'], ix: 15, iy: 13, frame: '#f1e8d6' },
  teal:     { wall: '#5f8f8b', win: ['#1d2a33', '#36505f'], ix: 14, iy: 12, frame: '#cfe0dc' },
  house:    { wall: '#e8e2d6', win: ['#2b3440', '#5a7088'], ix: 17, iy: 15, frame: '#ffffff', siding: true, shutters: true },
  warehouse:{ wall: '#8f969c', win: ['#2b3440', '#4a5a6a'], ix: 8, iy: 22, frame: null, corrugated: true, sparse: true },
};
export const FACADE_STYLES = Object.keys(STYLES);

export function facadeTextures(style, seed = 1) {
  const s = STYLES[style];
  const rng = mulberry32(seed);
  const [c, x] = mk(512, 512);
  const [ec, ex] = mk(512, 512);
  x.fillStyle = s.wall; x.fillRect(0, 0, 512, 512);
  if (s.brick) {
    x.strokeStyle = 'rgba(40,20,15,0.35)'; x.lineWidth = 1;
    for (let yy = 0; yy < 512; yy += 6) {
      x.beginPath(); x.moveTo(0, yy); x.lineTo(512, yy); x.stroke();
      for (let xx = (yy / 6) % 2 ? 0 : 7; xx < 512; xx += 14) { x.beginPath(); x.moveTo(xx, yy); x.lineTo(xx, yy + 6); x.stroke(); }
    }
  }
  if (s.siding) {
    x.fillStyle = 'rgba(0,0,0,0.12)';
    for (let yy = 0; yy < 512; yy += 8) x.fillRect(0, yy, 512, 2);
  }
  if (s.corrugated) {
    for (let xx = 0; xx < 512; xx += 8) { x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(xx, 0, 3, 512); x.fillStyle = 'rgba(0,0,0,0.15)'; x.fillRect(xx + 4, 0, 3, 512); }
  }
  noise(x, 512, 512, 18, rng);
  ex.fillStyle = '#000'; ex.fillRect(0, 0, 512, 512);
  const lit = ['#ffd9a0', '#ffe8c0', '#fff4dc', '#cfe2ff', '#ffc27a'];
  for (let cy = 0; cy < 8; cy++) {
    for (let cx = 0; cx < 8; cx++) {
      if (s.sparse && cy % 3 !== 0) continue;
      const x0 = cx * 64 + s.ix, y0 = cy * 64 + s.iy;
      const w = 64 - s.ix * 2, h = 64 - s.iy * 2;
      if (s.frame) { x.fillStyle = s.frame; x.fillRect(x0 - 3, y0 - 3, w + 6, h + 6); }
      const g = x.createLinearGradient(x0, y0, x0 + w, y0 + h);
      const shade = 0.75 + rng() * 0.4;
      g.addColorStop(0, s.win[1]); g.addColorStop(1, s.win[0]);
      x.fillStyle = g; x.globalAlpha = 1; x.fillRect(x0, y0, w, h);
      x.globalAlpha = 0.18 * shade; x.fillStyle = '#fff';
      x.beginPath(); x.moveTo(x0, y0 + h * 0.7); x.lineTo(x0 + w * 0.5, y0); x.lineTo(x0 + w * 0.7, y0); x.lineTo(x0, y0 + h); x.fill();
      x.globalAlpha = 1;
      if (s.ribbon) { x.fillStyle = 'rgba(200,200,200,0.5)'; x.fillRect(x0 + w - 2, y0, 2, h); }
      if (s.frame && !s.ribbon) { x.fillStyle = s.frame; x.fillRect(x0 + w / 2 - 1, y0, 2, h); }
      if (s.shutters) { x.fillStyle = '#3f5a4a'; x.fillRect(x0 - 11, y0 - 2, 7, h + 4); x.fillRect(x0 + w + 4, y0 - 2, 7, h + 4); }
      // lit windows for night
      if (rng() < 0.42) {
        ex.fillStyle = lit[Math.floor(rng() * lit.length)];
        ex.globalAlpha = 0.55 + rng() * 0.45;
        ex.fillRect(x0, y0, w, h);
        ex.globalAlpha = 1;
      }
    }
  }
  return { map: toTex(c), emissive: toTex(ec) };
}

function asphalt(ctx, w, h) {
  ctx.fillStyle = '#3a3b3f'; ctx.fillRect(0, 0, w, h);
  noise(ctx, w, h, 26);
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = `rgba(20,20,22,${0.05 + Math.random() * 0.08})`;
    ctx.beginPath(); ctx.ellipse(Math.random() * w, Math.random() * h, 10 + Math.random() * 30, 6 + Math.random() * 20, Math.random() * 3, 0, 7); ctx.fill();
  }
}
// Road: 256px across (16m), 512px along (32m).
export function roadTexture() {
  const [c, x] = mk(256, 512);
  asphalt(x, 256, 512);
  x.fillStyle = '#e0b52c';
  x.fillRect(122, 0, 4, 512); x.fillRect(130, 0, 4, 512);
  x.fillStyle = '#dcdcdc';
  x.fillRect(16, 0, 3, 512); x.fillRect(237, 0, 3, 512);
  // worn line noise
  noise(x, 256, 512, 10);
  return toTex(c);
}
// Intersection 16x16m with zebra crossings.
export function intersectionTexture() {
  const [c, x] = mk(256, 256);
  asphalt(x, 256, 256);
  x.fillStyle = 'rgba(235,235,235,0.9)';
  for (let i = 44; i < 212; i += 16) {
    x.fillRect(i, 4, 9, 34); x.fillRect(i, 218, 9, 34);
    x.fillRect(4, i, 34, 9); x.fillRect(218, i, 34, 9);
  }
  noise(x, 256, 256, 12);
  return toTex(c);
}
export function sidewalkTexture() {
  const [c, x] = mk(256, 256);
  x.fillStyle = '#7d7b77'; x.fillRect(0, 0, 256, 256);
  noise(x, 256, 256, 22);
  x.strokeStyle = 'rgba(60,60,60,0.45)'; x.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 256); x.stroke();
    x.beginPath(); x.moveTo(0, i); x.lineTo(256, i); x.stroke();
  }
  return toTex(c);
}
export function grassTexture() {
  const [c, x] = mk(256, 256);
  x.fillStyle = '#4f7a35'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3000; i++) {
    x.fillStyle = `hsl(${85 + Math.random() * 30},${35 + Math.random() * 25}%,${22 + Math.random() * 18}%)`;
    x.fillRect(Math.random() * 256, Math.random() * 256, 2, 3);
  }
  return toTex(c);
}
export function sandTexture() {
  const [c, x] = mk(256, 256);
  x.fillStyle = '#d8c59a'; x.fillRect(0, 0, 256, 256);
  noise(x, 256, 256, 30);
  return toTex(c);
}
export function roofTexture() {
  const [c, x] = mk(128, 128);
  x.fillStyle = '#7d7b78'; x.fillRect(0, 0, 128, 128);
  noise(x, 128, 128, 40);
  return toTex(c);
}
export function signTexture(text, bg = '#102030', fg = '#ffffff', accent = null) {
  const [c, x] = mk(512, 128);
  x.fillStyle = bg; x.fillRect(0, 0, 512, 128);
  if (accent) { x.fillStyle = accent; x.fillRect(0, 110, 512, 18); x.fillRect(0, 0, 512, 10); }
  x.fillStyle = fg;
  x.font = 'bold 64px Impact, "Arial Black", sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  let size = 64;
  while (x.measureText(text).width > 480 && size > 20) { size -= 4; x.font = `bold ${size}px Impact, "Arial Black", sans-serif`; }
  x.fillText(text, 256, 64);
  const t = toTex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
// Vertical alpha gradient used for glowing marker cylinders.
export function gradientTexture() {
  const [c, x] = mk(4, 128);
  const g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0.9)');
  x.fillStyle = g; x.fillRect(0, 0, 4, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}
export function radialTexture() {
  const [c, x] = mk(128, 128);
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
export function cashTexture() {
  const [c, x] = mk(64, 64);
  x.fillStyle = '#3d8b3d'; x.fillRect(0, 0, 64, 64);
  x.strokeStyle = '#bfe8b0'; x.lineWidth = 3; x.strokeRect(4, 4, 56, 56);
  x.fillStyle = '#e8ffe0'; x.font = 'bold 40px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('$', 32, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
