// Ultra graphics: tools for building smooth, detailed models. Only the Ultra mode uses this file.
import * as THREE from 'three';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3(), _c = new THREE.Color();
export const rgb = (c) => { if (Array.isArray(c)) return c; _c.set(c); return [_c.r, _c.g, _c.b]; };
export const mix = (a, b, t) => a + (b - a) * t;
export const steps = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// A model in the making. fin = [roughness, metalness] of each part.
export class Shape {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.fin = []; this.idx = []; }
  vert(p, n, c, f) { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.col.push(c[0], c[1], c[2]); this.fin.push(f[0], f[1]); return this.pos.length / 3 - 1; }
  add(geo, color, fin = [0.6, 0], pos = [0, 0, 0], rot = [0, 0, 0]) {
    _m.compose(_p.set(...pos), _q.setFromEuler(_e.set(...rot)), _s); const g = geo.clone().applyMatrix4(_m), a = g.attributes.position, n = g.attributes.normal, o = this.pos.length / 3, c = rgb(color);
    for (let i = 0; i < a.count; i++) this.vert([a.getX(i), a.getY(i), a.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], c, fin);
    if (g.index) for (const i of g.index.array) this.idx.push(o + i); else for (let i = 0; i < a.count; i++) this.idx.push(o + i);
    g.dispose(); geo.dispose(); return this;
  }
  join(g, pos = [0, 0, 0], rot = [0, 0, 0]) { // another finished model, with its own colours
    _m.compose(_p.set(...pos), _q.setFromEuler(_e.set(...rot)), _s); const c = g.clone().applyMatrix4(_m), o = this.pos.length / 3; for (const [k, a] of [['position', this.pos], ['normal', this.nor], ['color', this.col], ['fin', this.fin]]) for (const v of c.attributes[k].array) a.push(v);
    for (const i of c.index.array) this.idx.push(o + i); c.dispose(); return this;
  }
  box(w, h, d, color, x, y, z, fin, rot) { return this.add(new THREE.BoxGeometry(w, h, d), color, fin, [x, y, z], rot); }
  tube(r1, r2, h, color, pos, rot, fin, seg = 12) { return this.add(new THREE.CylinderGeometry(r1, r2, h, seg), color, fin, pos, rot); }
  ball(rx, ry, rz, color, pos, fin, a = 12, b = 8, rot) { const g = new THREE.SphereGeometry(1, a, b); g.scale(rx, ry, rz); return this.add(g, color, fin, pos, rot); }
  done() {
    const g = new THREE.BufferGeometry(), f = (k, a, n) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    f('position', this.pos, 3); f('normal', this.nor, 3); f('color', this.col, 3); f('fin', this.fin, 2); g.setIndex(this.idx); g.computeBoundingSphere(); return g;
  }
}
// A smooth surface from rows of points. pick(i, j) says for each cell [shape, color, fin], or null for a hole.
// A color can also be a function (i, j) that blends it from point to point.
// Normals point away from `from` (the middle of the points unless given).
export function surface(P, pick, from = null) {
  const R = P.length, C = P[0].length, N = []; let cx = 0, cy = 0, cz = 0, sum = 0;
  for (const r of P) for (const p of r) { cx += p[0]; cy += p[1]; cz += p[2]; } const k = 1 / (R * C); const o = from || [cx * k, cy * k, cz * k];
  for (let i = 0; i < R; i++) { N.push([]); for (let j = 0; j < C; j++) {
    const a = P[Math.max(0, i - 1)][j], b = P[Math.min(R - 1, i + 1)][j], wrap = near(P[i][0], P[i][C - 1]), c = P[i][j ? j - 1 : wrap ? C - 2 : 0], d = P[i][j < C - 1 ? j + 1 : wrap ? 1 : C - 1];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - c[0], vy = d[1] - c[1], vz = d[2] - c[2], n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], l = Math.hypot(...n), p = P[i][j];
    sum += n[0] * (p[0] - o[0]) + n[1] * (p[1] - o[1]) + n[2] * (p[2] - o[2]); N[i].push(l > 1e-12 ? [n[0] / l, n[1] / l, n[2] / l] : null); } }
  const flip = sum < 0 ? -1 : 1, maps = new Map();
  for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) { let n = N[i][j]; if (!n) for (const [a, b] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1]]) { n = N[i + a]?.[j + b]; if (n) break; } N[i][j] = n || [0, flip, 0]; }
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < C - 1; j++) {
    const t = pick(i, j); if (!t) continue; const [sh, color, fin = [0.6, 0]] = t, blend = typeof color === 'function', key = (blend ? 'blend' : String(color)) + fin; let m = maps.get(sh); if (!m) maps.set(sh, (m = new Map())); let u = m.get(key); if (!u) m.set(key, (u = { v: new Map(), c: blend ? null : rgb(color) }));
    const at = (a, b) => { const q = a * C + b; let x = u.v.get(q); if (x === undefined) { const n = N[a][b]; x = sh.vert(P[a][b], [n[0] * flip, n[1] * flip, n[2] * flip], u.c || color(a, b), fin); u.v.set(q, x); } return x; };
    const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1); if (flip > 0) sh.idx.push(a, b, c, a, c, d); else sh.idx.push(a, c, b, a, d, c);
  }
}
const near = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1e-6;

// One material for everything that is not car paint or glass: each part brings its own colour, roughness and metalness.
export function partMaterial(opt = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, side: THREE.DoubleSide, ...opt });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('void main() {', 'attribute vec2 fin; varying vec2 vFin;\nvoid main() { vFin = fin;');
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying vec2 vFin;\nvoid main() {').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFin.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFin.y;');
  };
  m.customProgramCacheKey = () => 'ultrapart'; return m;
}
