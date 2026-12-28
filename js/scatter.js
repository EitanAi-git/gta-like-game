// Draws everything that is scattered around the world in large numbers (trees, plants, rocks, street lamps).
// Items live in small square cells. Whenever the camera moves or turns, only the cells that can be seen are
// copied into one shared instanced mesh per model: full models up close, light ones further away.
import * as THREE from 'three';
import { G } from './state.js';
import { patchLands, sunMoved } from './shadowcull.js';

const PATCH = 14; // metres
const types = {}, cells = new Map();
let scene = null, dirty = true;
const sunAt = new THREE.Vector3();
const last = { x: 1e9, z: 1e9, yaw: 9, half: 0, q: '' };
const LOD = { low: 45, medium: 65, high: 95, ultra: 130 }; // full-detail distance
const _d = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

export function initScatter(sc) { scene = sc; }
// opt: { far: light geometry, mat, cast: 'always' | 'high' | false, order, max: view distance, visible: () => bool }
export function scatterType(name, geo, mat, opt = {}) {
  types[name] = { name, geo: [geo, opt.far || null], mat, opt, mesh: [null, null], n: [0, 0] };
}
// Ultra graphics: draw some types with other models ({ name: { geo: [near, far], mat } }), or null for the normal ones
export function swapModels(map) {
  for (const k in types) {
    const t = types[k], m = map && map[k]; if (!m && !t.own) continue;
    t.own = t.own || { geo: t.geo, mat: t.mat }; const use = m || t.own; if (!m) t.own = null;
    t.geo = use.geo; t.mat = use.mat; t.mesh.forEach((im, i) => { if (im) { scene.remove(im); im.dispose(); t.mesh[i] = null; } });
  }
  dirty = true; if (G.sky) swapped.forEach((f) => f());
}
export const swapped = []; // called when models change
// the first `shadows` items of a mesh are the ones whose shadow can be seen; only those go into the shadow map
function beforeShadow() { this.all = this.count; this.count = this.shadows; }
function afterShadow() { this.count = this.all; }
function ensure(t, k, need) {
  const old = t.mesh[k];
  if (old && old.instanceMatrix.count >= need) return old;
  const cap = Math.max(64, Math.ceil(need * 1.4));
  if (old) { scene.remove(old); old.dispose(); }
  const im = new THREE.InstancedMesh(t.geo[k], t.mat, cap);
  im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); im.instanceColor.setUsage(THREE.DynamicDrawUsage);
  im.frustumCulled = false; im.matrixAutoUpdate = false; im.count = 0; im.shadows = 0; im.scattered = true;
  im.onBeforeShadow = beforeShadow; im.onAfterShadow = afterShadow;
  if (t.opt.order) im.renderOrder = t.opt.order;
  scene.add(im);
  return (t.mesh[k] = im);
}
// lists: { type: [{ x, y, z, s, sy, ry, tint: number | [r, g, b] }] }
export function addCell(key, x0, z0, size, lists) {
  const c = { cx: x0 + size / 2, cz: z0 + size / 2, r: size * 0.71 + 3, data: [] };
  const N = Math.max(1, Math.round(size / PATCH)), patch = (t) => { const i = Math.floor(((t.x - x0) / size) * N), j = Math.floor(((t.z - z0) / size) * N); return Math.max(0, Math.min(N - 1, i)) * N + Math.max(0, Math.min(N - 1, j)); };
  for (const name in lists) {
    let L = lists[name]; if (!L.length) continue;
    // trees that throw shadows are stored patch by patch, so patches with unseen shadows can be left out
    let parts = null;
    if (types[name].opt.cast && N > 1) {
      const by = new Map(); for (const t of L) { const k = patch(t); if (by.has(k)) by.get(k).push(t); else by.set(k, [t]); }
      L = []; parts = [];
      for (const p of by.values()) { let a = 1e9, b = -1e9, e = 1e9, f = -1e9; for (const t of p) { a = Math.min(a, t.x); b = Math.max(b, t.x); e = Math.min(e, t.z); f = Math.max(f, t.z); } parts.push({ at: L.length, n: p.length, x: (a + b) / 2, z: (e + f) / 2, r: Math.hypot(b - a, f - e) / 2 + 5 }); L.push(...p); }
    }
    const mats = new Float32Array(L.length * 16), cols = new Float32Array(L.length * 3);
    L.forEach((t, i) => {
      _e.set(0, t.ry || 0, 0); _q.setFromEuler(_e); _p.set(t.x, t.y, t.z); const s = t.s ?? 1; _s.set(s, s * (t.sy ?? 1), s);
      _m.compose(_p, _q, _s).toArray(mats, i * 16);
      const k = t.tint ?? 1; if (typeof k === 'number') cols.fill(k, i * 3, i * 3 + 3); else cols.set(k, i * 3);
    });
    c.data.push({ t: types[name], n: L.length, mats, cols, parts });
  }
  cells.set(key, c); dirty = true;
}
export function dropCell(key) { if (cells.delete(key)) dirty = true; }
export const hasCell = (key) => cells.has(key);

function copy(im, e, at, n) {
  const o = e.t.n[im === e.t.mesh[0] ? 0 : 1], M = im.instanceMatrix.array, C = im.instanceColor.array;
  M.set(at || n !== e.n ? e.mats.subarray(at * 16, (at + n) * 16) : e.mats, o * 16); C.set(at || n !== e.n ? e.cols.subarray(at * 3, (at + n) * 3) : e.cols, o * 3);
  e.t.n[im === e.t.mesh[0] ? 0 : 1] = o + n;
}

export function updateScatter(cam, far) {
  const cm = G.camera; cm.getWorldDirection(_d);
  const flat = Math.hypot(_d.x, _d.z), yaw = Math.atan2(_d.x, _d.z);
  // half the horizontal view angle; looking steeply up or down widens what is on screen
  let half = Math.atan(Math.tan((cm.fov * Math.PI) / 360) * cm.aspect) + 0.3;
  if (flat < 0.75) half = Math.PI;
  let dy = Math.abs(yaw - last.yaw); if (dy > Math.PI) dy = 2 * Math.PI - dy;
  if (sunMoved(sunAt)) dirty = true;
  if (!dirty && last.q === G.quality && Math.abs(half - last.half) < 0.08 && dy < 0.16 && Math.hypot(cam.x - last.x, cam.z - last.z) < 8) { night(); return; }
  dirty = false; last.x = cam.x; last.z = cam.z; last.yaw = yaw; last.half = half; last.q = G.quality;
  const lod = LOD[G.quality] || 65, keep = G.quality === 'low' ? 30 : 100; // things behind you still cast shadows into view
  const fx = Math.sin(yaw), fz = Math.cos(yaw), near = [], light = [];
  for (const k in types) types[k].n[0] = types[k].n[1] = 0;
  for (const c of cells.values()) {
    const dx = c.cx - cam.x, dz = c.cz - cam.z, d = Math.hypot(dx, dz);
    if (d - c.r > far) continue;
    if (d > keep + c.r) { const a = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / d))); if (a > half + Math.asin(Math.min(1, c.r / d))) continue; }
    const isNear = d - c.r * 0.5 < lod;
    for (const e of c.data) {
      if (e.t.opt.max && d - c.r > e.t.opt.max) continue;
      const k = isNear || !e.t.geo[1] ? 0 : 1;
      e.t.n[k] += e.n; (k ? light : near).push(e);
    }
  }
  for (const [k, list] of [[0, near], [1, light]]) {
    for (const n in types) { const t = types[n]; if (t.n[k]) ensure(t, k, t.n[k]); if (t.mesh[k]) { t.mesh[k].count = t.n[k]; t.n[k] = 0; } }
    for (const e of list) {
      const im = e.t.mesh[k];
      if (k || !e.parts) { copy(im, e, 0, e.n); continue; }
      for (const p of e.parts) if ((p.on = patchLands(p.x, p.z, p.r, cam, fx, fz, half))) copy(im, e, p.at, p.n);
    }
    for (const n in types) if (types[n].mesh[k]) types[n].mesh[k].shadows = types[n].n[k];
    if (!k) for (const e of list) if (e.parts) for (const p of e.parts) if (!p.on) copy(e.t.mesh[0], e, p.at, p.n);
    for (const n in types) {
      const t = types[n], im = t.mesh[k]; if (!im) continue;
      im.visible = im.count > 0;
      im.castShadow = k === 0 && (t.opt.cast === 'always' || (t.opt.cast === 'high' && (G.quality === 'high' || G.quality === 'ultra')));
      if (!im.count) continue;
      for (const [a, w] of [[im.instanceMatrix, 16], [im.instanceColor, 3]]) { a.clearUpdateRanges(); a.addUpdateRange(0, im.count * w); a.needsUpdate = true; }
    }
  }
  night();
}
// every patch of trees and plants that can throw a shadow into the area around x, z, wherever the camera looks. dir points to the sun
export function shadowPatches(x, z, dir) {
  const out = [], flat = Math.hypot(dir.x, dir.z) || 1e-6, cam = G.camera.position, lod = LOD[G.quality] || 65;
  const inside = (a, b, r) => { const dx = a - x, dz = b - z; return Math.abs((dx * dir.z - dz * dir.x) / flat) < 92 + r && Math.abs(((dx * dir.x + dz * dir.z) / flat) * dir.y) < 122 + r; };
  for (const c of cells.values()) {
    const d = Math.hypot(c.cx - cam.x, c.cz - cam.z); if (d - c.r * 0.5 >= lod || !inside(c.cx, c.cz, c.r)) continue;
    for (const e of c.data) {
      const t = e.t, cast = t.opt.cast; if (!cast || (cast === 'high' && G.quality !== 'high' && G.quality !== 'ultra') || (t.opt.max && d - c.r > t.opt.max)) continue;
      const g = t.geo[0], tri = (g.index ? g.index.count : g.attributes.position.count) / 3;
      for (const p of e.parts || [{ at: 0, n: e.n, x: c.cx, z: c.cz, r: c.r }]) if (inside(p.x, p.z, p.r + 4)) out.push({ t, n: p.n, tri: tri * p.n, mats: e.mats.subarray(p.at * 16, (p.at + p.n) * 16) });
    }
  }
  return out;
}
// some items (light pools on the road) only exist at night
function night() { for (const k in types) { const t = types[k]; if (t.opt.visible) for (const im of t.mesh) if (im) im.visible = im.count > 0 && t.opt.visible(); } }
