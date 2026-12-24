// Walk-in houses and shops. The outside walls are the real walls of the rooms (same size inside and out, no
// loading screen). Rooms and furniture are built when you come close and removed when you leave, and they are
// only drawn while a door is open or you are inside.
import * as THREE from 'three';
import { G } from './state.js';
import { keyPressed } from './input.js';
import { mulberry32, clamp, damp } from './util.js';
import { MB, addCollider, removeCollider, groundHeight, deckAt } from './world.js';
import { spawnPed } from './peds.js';

const T = 0.2;               // wall thickness
const GR = 20, bgrid = new Map(), bk = (i, j) => i * 100003 + j;
export const buildings = [];
const C = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k);

// ---------- the shell: called while the city, towns and islands are generated ----------
// o: { x0, z0, x1, z1, base, top, roof (height above top), front: n|s|e|w, kind, lh (storey height), levels, doorW, doorH, door (colour), prop (MB for the closed door) }
export function addBuilding(o) {
  const b = { lh: 3, levels: 1, doorW: 1.3, doorH: 2.3, roof: 0, mirror: false, ...o };
  const alongX = b.front === 's' || b.front === 'n';
  b.W = alongX ? b.x1 - b.x0 : b.z1 - b.z0; b.D = alongX ? b.z1 - b.z0 : b.x1 - b.x0;
  b.seed = (Math.round(b.x0 * 7.3) * 31 + Math.round(b.z0 * 5.1) * 17) >>> 0;
  if (b.kind === 'house') b.mirror = (b.seed >> 3) % 2 === 1;
  const h = b.doorW / 2, m = b.W / 2, y0 = b.base - 0.5, top = b.top;
  // walls with a gap for the door, a lintel above it, and everything above the ceiling is solid
  const wall = (u0, v0, u1, v1, a, c) => { const r = rect(b, u0, v0, u1, v1), k = addCollider(r[0], r[1], r[2], r[3], c, a); k.wall = true; return k; };
  wall(0, 0, m - h, T, y0, top); wall(m + h, 0, b.W, T, y0, top); wall(m - h, 0, m + h, T, b.base + b.doorH, top);
  wall(0, 0, T, b.D, y0, top); wall(b.W - T, 0, b.W, b.D, y0, top); wall(0, b.D - T, b.W, b.D, y0, top);
  b.ceil = b.tower || b.kind === 'house' || b.kind === 'villa' ? top : Math.min(top, b.base + b.lh);
  wall(0, 0, b.W, b.D, b.ceil - 0.02, top + b.roof).wall = false; // this one also draws the building on the maps
  const r0 = rect(b, m - h, 0, m + h, T); addCollider(r0[0], r0[1], r0[2], r0[3], b.base + b.doorH, y0).cars = true; // only stops vehicles
  if (b.tower) wall(0, 0, b.W, b.D, b.base + b.lh, b.tower - 0.05); // offices between the lobby and the penthouse
  // closed door, drawn with the building until the real one takes over
  if (b.prop) {
    const r = rect(b, m - h, -0.02, m + h, 0.06), a = b.prop.p.length;
    b.prop.box(r[0], b.base, r[1], r[2], b.base + b.doorH, r[3], C(b.door ?? 0x6b3a1e), 2);
    b.doorRange = [a, b.prop.p.length];
  }
  b.out = pt(b, m, -1.1); b.in = pt(b, m, 1.1); b.mid = pt(b, m, 0); b.cx = (b.x0 + b.x1) / 2; b.cz = (b.z0 + b.z1) / 2;
  if (b.kind === 'house' && b.levels > 1 || b.kind === 'villa') { // stairs along the back wall
    const run = (b.lh / 3) * 4.2; b.st = { u0: 1.1, run, u1: 1.1 + run + 0.5, v0: b.D - T - 1.5, v1: b.D - T };
  }
  // inside walls with doors: which door leads where (used to build them and to find the way)
  if (b.kind === 'house' && b.levels === 1) { const u = b.W * 0.38, k = b.D * 0.56; b.part = { lv: 0, k, split: b.W * 0.62, back: true, doors: [u, u], suite: k + 0.95 }; } // bathroom opens from the bedroom
  else if (b.st) { const d = Math.max(b.st.u1 + 1.5, b.W * 0.66); b.part = { lv: 1, k: Math.min(b.D * 0.55, b.st.v0 - 1.15), split: m, back: false, bath: d, doors: [m - 1.2, m + 1.2 < d - 0.8 ? m + 1.2 : b.W * 0.6] }; }
  if (SHOPS[b.kind]) { b.counter = pt(b, ...SHOPS[b.kind].spot(b)); b.counter.y = b.base; b.clerkAt = pt(b, ...SHOPS[b.kind].clerk(b)); }
  for (let i = Math.floor(b.x0 / GR); i <= Math.floor(b.x1 / GR); i++) for (let j = Math.floor(b.z0 / GR); j <= Math.floor(b.z1 / GR); j++) { const k = bk(i, j); if (!bgrid.has(k)) bgrid.set(k, []); bgrid.get(k).push(b); }
  buildings.push(b);
  return b;
}
// outer walls with a real doorway in the front
export function shellWalls(mb, b, tint, su, sv, uo = 0, vo = 0) {
  const { x0, z0, x1, z1, base: y0, top: y1 } = b, h = b.doorW / 2, m = b.W / 2, dy = y0 + b.doorH;
  // outward-facing quad between a and c (along the wall), heights lo..hi, with the texture running on unbroken
  const foot = y0 - (b.sink || 0);
  const face = (side, a, c, lo, hi) => {
    const U = (t) => uo + t / su, V = (y) => vo + (y - y0) / sv, uv = [U(a), V(lo), U(c), V(lo), U(c), V(hi), U(a), V(hi)];
    if (side === 's') mb.quad([x0 + a, lo, z1], [x0 + c, lo, z1], [x0 + c, hi, z1], [x0 + a, hi, z1], [0, 0, 1], uv, tint);
    if (side === 'n') mb.quad([x1 - a, lo, z0], [x1 - c, lo, z0], [x1 - c, hi, z0], [x1 - a, hi, z0], [0, 0, -1], uv, tint);
    if (side === 'e') mb.quad([x1, lo, z1 - a], [x1, lo, z1 - c], [x1, hi, z1 - c], [x1, hi, z1 - a], [1, 0, 0], uv, tint);
    if (side === 'w') mb.quad([x0, lo, z0 + a], [x0, lo, z0 + c], [x0, hi, z0 + c], [x0, hi, z0 + a], [-1, 0, 0], uv, tint);
  };
  for (const s of ['s', 'n', 'e', 'w']) {
    const L = s === 's' || s === 'n' ? x1 - x0 : z1 - z0;
    // (north and east faces run the other way, but the door is in the middle so it makes no difference)
    if (s !== b.front) face(s, 0, L, foot, y1);
    else { face(s, 0, m - h, foot, y1); face(s, m + h, L, foot, y1); face(s, m - h, m + h, dy, y1); if (b.sink) face(s, m - h, m + h, foot, y0); }
  }
}

// ---------- coordinates: u runs along the front, v goes from the front door inwards ----------
function pt(b, u, v) {
  if (b.mirror) u = b.W - u;
  return b.front === 's' ? { x: b.x0 + u, z: b.z1 - v } : b.front === 'n' ? { x: b.x0 + u, z: b.z0 + v } : b.front === 'e' ? { x: b.x1 - v, z: b.z0 + u } : { x: b.x0 + v, z: b.z0 + u };
}
function rect(b, u0, v0, u1, v1) { const a = pt(b, u0, v0), c = pt(b, u1, v1); return [Math.min(a.x, c.x), Math.min(a.z, c.z), Math.max(a.x, c.x), Math.max(a.z, c.z)]; }
function local(b, x, z) {
  const f = b.front, u = f === 's' || f === 'n' ? x - b.x0 : z - b.z0, v = f === 's' ? b.z1 - z : f === 'n' ? z - b.z0 : f === 'e' ? b.x1 - x : x - b.x0;
  return { u: b.mirror ? b.W - u : u, v };
}
export function buildingAt(x, z) {
  const l = bgrid.get(bk(Math.floor(x / GR), Math.floor(z / GR)));
  if (l) for (const b of l) if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) return b;
  return null;
}
const stairH = (b, u) => b.base + b.lh * clamp((u - b.st.u0) / b.st.run, 0, 1);
const inStairs = (b, p, m = 0) => b.st && p.u > b.st.u0 - m && p.u < b.st.u1 + m && p.v > b.st.v0 - m && p.v < b.st.v1 + m;
// Highest floor at or just above someone standing at height y, or null when outside.
export function floorAt(x, z, y) {
  const b = buildingAt(x, z); if (!b) return null;
  if (b.tower && y > b.tower - 1.5) return b.tower;
  if (!b.st) return b.base;
  const p = local(b, x, z), up = b.base + b.lh;
  if (inStairs(b, p)) { const h = stairH(b, p.u); return h <= y + 0.7 ? h : b.base; }
  return y > up - 0.6 ? up : b.base;
}
export function floorHeight(x, z, y) {
  const f = floorAt(x, z, y); if (f !== null) return f;
  const d = deckAt(x, z); return d && y > d.y - 0.75 ? d.y : groundHeight(x, z);
}
// through the right inside door when the goal is on the other side of a room wall
function room(b, y, p, q) {
  const r = b.part; if (!r || (y > b.base + 1.6 ? 1 : 0) !== r.lv) return null;
  if ((p.v < r.k) === (q.v < r.k)) { // same side: only two neighbouring bedrooms need a detour through the hall
    if (r.back !== (p.v > r.k) || (p.u > r.split) === (q.u > r.split)) return null;
    if (r.suite) { const s = p.u < r.split ? 1 : -1; return Math.abs(p.v - r.suite) < 0.3 && Math.abs(p.u - r.split) < 0.95 ? pt(b, r.split + s * 0.75, r.suite) : pt(b, r.split - s * 0.7, r.suite); }
    q = { u: r.doors[p.u > r.split ? 1 : 0], v: r.k + (r.back ? -0.8 : 0.8) };
  }
  const u = r.doors[(r.back === (p.v > r.k) ? p : q).u > r.split ? 1 : 0], s = p.v < r.k ? 1 : -1;
  return Math.abs(p.u - u) < 0.3 && Math.abs(p.v - r.k) < 0.95 ? pt(b, u, r.k + s * 0.75) : pt(b, u, r.k - s * 0.7);
}
// around the living room furniture between the front door and the foot of the stairs
function hall(b, p, up) {
  const s = b.st, m = b.W / 2, v = s.v0 - 0.55;
  if (up) return p.v < v - 0.4 ? pt(b, p.u > m - 2 ? m : 1.75, v) : p.u > s.u0 - 0.25 && p.v < s.v0 + 0.2 ? pt(b, s.u0 - 0.55, v) : null;
  if (p.u < s.u0 && p.v > v + 0.3) return pt(b, s.u0 - 0.55, v);
  return Math.abs(p.u - m) > 0.5 && p.v > v - 0.5 ? pt(b, m, v) : null;
}
// Next point to walk to on the way from a to c, going through doors and up or down stairs.
const _w = { x: 0, z: 0 };
export function waypoint(a, ay, c, cy) {
  const f = buildingAt(a.x, a.z), t = buildingAt(c.x, c.z);
  if (!f && !t) return c;
  if (f === t) {
    if (!f.st || Math.abs(ay - (cy ?? ay)) < 1.6) return room(f, ay, local(f, a.x, a.z), local(f, c.x, c.z)) || c;
    const p = local(f, a.x, a.z), s = f.st, v = (s.v0 + s.v1) / 2, up = cy > ay;
    const on = inStairs(f, p);
    if (up && !on) { const h = hall(f, p, true); if (h) return h; }
    if (!up && !on) { const r = room(f, ay, p, { u: s.u1 + 0.5, v }); if (r) return r; }
    if (up) return on || (p.u > s.u0 - 0.9 && p.u < s.u0 + 0.6 && Math.abs(p.v - v) < 0.35) ? pt(f, s.u1 + 0.5, v) : pt(f, s.u0 - 0.55, v);
    return on || (p.u > s.u1 - 0.1 && p.u < s.u1 + 1 && Math.abs(p.v - v) < 0.35) ? pt(f, s.u0 - 0.55, v) : pt(f, s.u1 + 0.5, v);
  }
  if (f) { // leave this building first
    if (f.st && ay > f.base + 1) return waypoint(a, ay, f.in, f.base);
    const p = local(f, a.x, a.z); if (Math.abs(p.u - f.W / 2) < 0.4 && p.v < 1.7) return f.out;
    return (f.st && hall(f, p, false)) || room(f, ay, p, { u: f.W / 2, v: 1.1 }) || f.in;
  }
  const dx = a.x - t.mid.x, dz = a.z - t.mid.z, along = t.front === 's' || t.front === 'n' ? dx : dz;
  return Math.abs(along) < 0.4 && Math.hypot(dx, dz) < 1.8 ? t.in : t.out;
}

// ---------- building the rooms ----------
let mat = null, paneMat = null, glassMat = null;
function materials() {
  if (mat) return;
  mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.02 });
  // rooms have their own lamps: a soft glow of each surface's own colour
  mat.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.3;'); };
  paneMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  glassMat = new THREE.MeshStandardMaterial({ color: 0x9fc6e0, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.45 });
}
const cyls = new Map(); // shapes are made once and reused
const cyl = (r0, r1, h, s = 12) => { const k = r0 + ',' + r1 + ',' + h + ',' + s; if (!cyls.has(k)) { const g = new THREE.CylinderGeometry(r0, r1, h, s); g.translate(0, h / 2, 0); cyls.set(k, g); } return cyls.get(k); };
const soft = new Map(); // boxes with rounded edges
function softBox(w, h, d, r = 0.07) {
  const k = [w, h, d, r].map((n) => n.toFixed(2)).join();
  if (!soft.has(k)) {
    r = Math.min(r, w / 2.2, h / 2.2, d / 2.2);
    const s = new THREE.Shape(), a = w / 2 - r, c = h / 2 - r;
    s.moveTo(-a, -c); s.lineTo(a, -c); s.lineTo(a, c); s.lineTo(-a, c); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 2, curveSegments: 1 });
    g.translate(0, h / 2, -(d - 2 * r) / 2); soft.set(k, g);
  }
  return soft.get(k);
}
class Room { // furniture helper in local (u, v) coordinates
  constructor(b) { this.b = b; this.mb = new MB(); this.panes = new MB(); this.glass = new MB(); this.cols = []; this.y = b.base; }
  hit(u0, v0, u1, v1, y0, y1) { const r = rect(this.b, u0, v0, u1, v1), c = addCollider(r[0], r[1], r[2], r[3], y1, y0); c.wall = true; c.furn = y0 > this.y - 0.01 && y1 - y0 < 2.3; this.cols.push(c); } // the camera ignores furniture
  box(u0, y0, v0, u1, y1, v1, c, solid = false, mb = this.mb) {
    const Y = this.y; c = c.isColor ? c : C(c); mb.box(u0, Y + y0, v0, u1, Y + y1, v1, c, 2);
    if (y0 > 0.02) mb.quad([u0, Y + y0, v0], [u1, Y + y0, v0], [u1, Y + y0, v1], [u0, Y + y0, v1], [0, -1, 0], [0, 0, 1, 0, 1, 1, 0, 1], c);
    if (solid) this.hit(u0, v0, u1, v1, Y + y0, Y + y1);
  }
  geo(g, u, y, v, c, ry = 0, rx = 0, rz = 0) {
    const src = g.index ? (g.flat = g.flat || g.toNonIndexed()) : g, P = src.attributes.position.array, N = src.attributes.normal.array, col = c.isColor ? c : C(c), M = this.mb;
    if (!rx && !ry && !rz) { // most things stand upright: no need to rotate every point
      const oy = this.y + y; for (let i = 0; i < P.length; i += 3) { M.p.push(P[i] + u, P[i + 1] + oy, P[i + 2] + v); M.n.push(N[i], N[i + 1], N[i + 2]); M.uv.push(0, 0); M.c.push(col.r, col.g, col.b); }
      return;
    }
    const e = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)), t = new THREE.Vector3();
    for (let i = 0; i < P.length; i += 3) {
      t.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(e); M.p.push(t.x + u, t.y + this.y + y, t.z + v);
      t.set(N[i], N[i + 1], N[i + 2]).applyMatrix4(e); M.n.push(t.x, t.y, t.z); M.uv.push(0, 0); M.c.push(col.r, col.g, col.b);
    }
  }
  soft(u0, y0, v0, u1, y1, v1, c, solid = false, r) { this.geo(softBox(u1 - u0, y1 - y0, v1 - v0, r), (u0 + u1) / 2, y0, (v0 + v1) / 2, c); if (solid) this.hit(u0, v0, u1, v1, this.y + y0, this.y + y1); }
  // inside wall with openings: along 'u' at v = k, or along 'v' at u = k
  wall(ax, k, a, c, h, gaps, col) {
    const parts = []; let p = a;
    for (const g of gaps) { parts.push([p, g - 0.6, 0, h]); parts.push([g - 0.6, g + 0.6, 2.2, h]); p = g + 0.6; }
    parts.push([p, c, 0, h]);
    for (const [s, e, lo, hi] of parts) if (e - s > 0.02) ax === 'u' ? this.box(s, lo, k - 0.06, e, hi, k + 0.06, col, true) : this.box(k - 0.06, lo, s, k + 0.06, hi, e, col, true);
    for (const g of gaps) for (const q of [g - 0.6, g + 0.6]) ax === 'u' ? this.box(q - 0.05, 0, k - 0.09, q + 0.05, 2.25, k + 0.09, 0xe9e2d4) : this.box(k - 0.09, 0, q - 0.05, k + 0.09, 2.25, q + 0.05, 0xe9e2d4);
  }
  // window seen from inside (a bright pane with a frame) on one of the outer walls: 'l' u=0, 'r' u=W, 'b' back, 'f' front
  window(side, at, w = 1.3, y = 1, h = 1.2) {
    const { W, D } = this.b, e = T + 0.02, f = 0xf3efe6, P = this.panes, o = { l: [e, at - w / 2, e + 0.02, at + w / 2], r: [W - e - 0.02, at - w / 2, W - e, at + w / 2], b: [at - w / 2, D - e - 0.02, at + w / 2, D - e], f: [at - w / 2, e, at + w / 2, e + 0.02] }[side];
    P.box(o[0], this.y + y, o[1], o[2], this.y + y + h, o[3], C(0xffffff), 1);
    const x = side === 'l' || side === 'r', g = 0.05;
    const bar = (s, y0, t, y1) => (x ? this.box(o[0] - 0.02, y0, s, o[2] + 0.02, y1, t, f) : this.box(s, y0, o[1] - 0.02, t, y1, o[3] + 0.02, f));
    bar(at - w / 2 - g, y - g, at + w / 2 + g, y); bar(at - w / 2 - g, y + h, at + w / 2 + g, y + h + g); bar(at - w / 2 - g, y, at - w / 2, y + h); bar(at + w / 2, y, at + w / 2 + g, y + h); bar(at - 0.02, y, at + 0.02, y + h);
  }
  plant(u, v, s = 1) { this.geo(cyl(0.2 * s, 0.14 * s, 0.35 * s), u, 0, v, 0xb5623c); for (let k = 0; k < 7; k++) { const g = new THREE.ConeGeometry(0.07 * s, 0.9 * s, 4); g.translate(0, 0.45 * s, 0); this.geo(g, u, 0.3 * s, v, k % 2 ? 0x3f7d3a : 0x4d9246, k * 0.9, 0, 0.25 + (k % 3) * 0.2); } }
  lamp(u, v) { this.geo(cyl(0.15, 0.17, 0.04), u, 0, v, 0x333333); this.geo(cyl(0.02, 0.02, 1.4, 6), u, 0, v, 0x333333); this.geo(cyl(0.14, 0.24, 0.3), u, 1.35, v, C(0xffe2a8, 1.8)); }
  picture(side, at, c) { const { W, D } = this.b, a = T + 0.01, q = { l: [a, at - 0.5, a + 0.04, at + 0.5], r: [W - a - 0.04, at - 0.5, W - a, at + 0.5], b: [at - 0.5, D - a - 0.04, at + 0.5, D - a] }[side]; this.box(q[0], 1.4, q[1], q[2], 2.1, q[3], 0x2a2018); const i = 0.06, x = side !== 'b'; x ? this.box(q[0] - 0.01, 1.46, q[1] + i, q[2] + 0.01, 2.04, q[3] - i, c) : this.box(q[0] + i, 1.46, q[1] - 0.01, q[2] - i, 2.04, q[3] + 0.01, c); }
  rug(u0, v0, u1, v1, c) { this.box(u0, 0, v0, u1, 0.015, v1, c); this.box(u0 + 0.15, 0, v0 + 0.15, u1 - 0.15, 0.02, v1 - 0.15, C(c, 1.35)); }
  sofa(u0, v0, u1, v1, back, c) { // back: which side the backrest is on ('+v', '-v', '+u', '-u')
    const d = C(c, 0.85), A = 0.22;
    this.soft(u0, 0.08, v0, u1, 0.45, v1, d, true);
    if (back === '+v' || back === '-v') { const bv = back === '+v' ? [v1 - 0.25, v1] : [v0, v0 + 0.25]; this.soft(u0, 0.1, bv[0], u1, 0.9, bv[1], d, true); this.soft(u0, 0.1, v0, u0 + A, 0.65, v1, d); this.soft(u1 - A, 0.1, v0, u1, 0.65, v1, d);
      const n = Math.max(1, Math.round((u1 - u0 - 2 * A) / 0.75)), w = (u1 - u0 - 2 * A) / n; for (let k = 0; k < n; k++) this.soft(u0 + A + k * w + 0.02, 0.4, v0 + (back === '-v' ? 0.25 : 0.03), u0 + A + (k + 1) * w - 0.02, 0.56, v1 - (back === '+v' ? 0.25 : 0.03), c); }
    else { const bu = back === '+u' ? [u1 - 0.25, u1] : [u0, u0 + 0.25]; this.soft(bu[0], 0.1, v0, bu[1], 0.9, v1, d, true); this.soft(u0, 0.1, v0, u1, 0.65, v0 + A, d); this.soft(u0, 0.1, v1 - A, u1, 0.65, v1, d);
      const n = Math.max(1, Math.round((v1 - v0 - 2 * A) / 0.75)), w = (v1 - v0 - 2 * A) / n; for (let k = 0; k < n; k++) this.soft(u0 + (back === '-u' ? 0.25 : 0.03), 0.4, v0 + A + k * w + 0.02, u1 - (back === '+u' ? 0.25 : 0.03), 0.56, v0 + A + (k + 1) * w - 0.02, c); }
  }
  table(u0, v0, u1, v1, c = 0x8a5f38, h = 0.76) { this.soft(u0, h - 0.06, v0, u1, h, v1, c, false, 0.025); for (const [a, d] of [[u0 + 0.08, v0 + 0.08], [u1 - 0.08, v0 + 0.08], [u0 + 0.08, v1 - 0.08], [u1 - 0.08, v1 - 0.08]]) this.geo(cyl(0.035, 0.03, h - 0.05, 8), a, 0, d, C(c, 0.7)); this.hit(u0, v0, u1, v1, this.y, this.y + h); }
  chair(u, v, ry, c = 0x6d4a2c) { const s = Math.sin(ry), k = Math.cos(ry); this.geo(softBox(0.42, 0.05, 0.42, 0.02), u, 0.43, v, c, ry); this.geo(softBox(0.42, 0.5, 0.05, 0.02), u - s * 0.2, 0.46, v - k * 0.2, c, ry); for (const [a, d] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) this.geo(cyl(0.02, 0.02, 0.44, 6), u + a, 0, v + d, C(c, 0.7)); }
  bed(u0, v0, u1, v1, c) { // headboard on the +v side
    this.soft(u0, 0.1, v0, u1, 0.38, v1, 0x5b3d24, true); this.soft(u0 + 0.04, 0.34, v0 + 0.05, u1 - 0.04, 0.6, v1 - 0.06, 0xf2efe8); this.soft(u0, 0.4, v0 + 0.02, u1, 0.65, v1 - 0.75, c);
    this.soft(u0, 0.1, v1 - 0.08, u1, 1.1, v1, 0x5b3d24, true); const m = (u0 + u1) / 2; if (u1 - u0 > 1.3) { this.soft(u0 + 0.12, 0.58, v1 - 0.6, m - 0.05, 0.74, v1 - 0.12, 0xffffff); this.soft(m + 0.05, 0.58, v1 - 0.6, u1 - 0.12, 0.74, v1 - 0.12, 0xffffff); } else this.soft(u0 + 0.15, 0.58, v1 - 0.6, u1 - 0.15, 0.74, v1 - 0.12, 0xffffff); }
  tv(u0, v0, u1, v1, face) { // the screen looks towards '-u' or '+v'
    this.soft(u0, 0, v0, u1, 0.45, v1, 0x3a2c22, true, 0.03); const m = (u0 + u1) / 2, n = (v0 + v1) / 2, s = C(0x2a5a8a, 1.4);
    if (face === '-u') { this.box(m - 0.03, 0.55, v0 + 0.1, m + 0.03, 1.35, v1 - 0.1, 0x0c0d10); this.box(m - 0.036, 0.6, v0 + 0.15, m - 0.03, 1.3, v1 - 0.15, s); }
    else { this.box(u0 + 0.1, 0.55, n - 0.03, u1 - 0.1, 1.35, n + 0.03, 0x0c0d10); this.box(u0 + 0.15, 0.6, n + 0.03, u1 - 0.15, 1.3, n + 0.036, s); }
  }
  kitchen(u0, v1, u1, c) { // counters along a wall at v1 (facing -v)
    const v0 = v1 - 0.62, top = 0x3c3f45, n = Math.floor((u1 - u0 - 0.8) / 0.6);
    this.soft(u0, 0, v1 - 0.72, u0 + 0.75, 1.9, v1, 0xd9dde0, true, 0.04); this.box(u0 + 0.03, 0.9, v1 - 0.745, u0 + 0.07, 1.6, v1 - 0.72, 0x8a9096); this.box(u0, 0.68, v1 - 0.725, u0 + 0.75, 0.7, v1 - 0.71, 0x8a9096); // fridge
    this.box(u0 + 0.8, 0, v0 + 0.04, u1, 0.88, v1, c, true); this.box(u0 + 0.8, 0.88, v0, u1, 0.92, v1, top);
    for (let k = 0; k < n; k++) { const a = u0 + 0.8 + k * 0.6; this.box(a + 0.02, 0.1, v0 + 0.02, a + 0.58, 0.84, v0 + 0.04, C(c, 1.12)); this.box(a + 0.48, 0.6, v0, a + 0.51, 0.76, v0 + 0.02, 0x9aa0a6); if (k !== 2) this.box(a + 0.02, 1.45, v1 - 0.35, a + 0.58, 2.15, v1, C(c, 1.12)); }
    const s = u0 + 0.8 + 1.5; for (const [a, d] of [[-0.15, 0.18], [0.15, 0.18], [-0.15, 0.44], [0.15, 0.44]]) this.geo(cyl(0.09, 0.09, 0.015), s + a, 0.92, v0 + d, 0x15161a); // hob
    if (n > 4) { this.box(s + 1.05, 0.925, v0 + 0.12, s + 1.6, 0.93, v0 + 0.5, 0xb8bec4); this.geo(cyl(0.015, 0.015, 0.28, 6), s + 1.33, 0.92, v0 + 0.55, 0xc8ced4); }
  }
  bath(u0, v0, u1, v1) { // tub against u1, toilet and sink on v1
    this.soft(u1 - 0.8, 0, v0 + 0.1, u1 - 0.05, 0.55, Math.min(v0 + 1.8, v1 - 0.1), 0xf6f7f8, true); this.box(u1 - 0.68, 0.551, v0 + 0.22, u1 - 0.17, 0.556, Math.min(v0 + 1.68, v1 - 0.22), 0x9fd0e0);
    const t = u0 + 0.55; this.geo(cyl(0.2, 0.14, 0.4), t, 0, v1 - 0.45, 0xf6f7f8); this.soft(t - 0.2, 0.35, v1 - 0.22, t + 0.2, 0.8, v1 - 0.04, 0xf6f7f8); this.hit(t - 0.2, v1 - 0.65, t + 0.2, v1, this.y, this.y + 0.8);
    this.soft(t + 0.5, 0, v1 - 0.48, t + 1.1, 0.82, v1 - 0.03, 0x7a8f9a, true); this.geo(cyl(0.2, 0.12, 0.06), t + 0.8, 0.82, v1 - 0.26, 0xffffff); this.box(t + 0.5, 1.15, v1 - 0.05, t + 1.1, 1.95, v1 - 0.03, C(0xcfe6f2, 1.3));
  }
  shelf(u0, v0, u1, v1, h, rng, colors, back = 0x9aa0a6) { // goods on shelves
    const rows = Math.floor(h / 0.45), alongU = u1 - u0 > v1 - v0; this.hit(u0, v0, u1, v1, this.y, this.y + h);
    const m = alongU ? (v0 + v1) / 2 : (u0 + u1) / 2; alongU ? this.box(u0, 0, m - 0.03, u1, h, m + 0.03, back) : this.box(m - 0.03, 0, v0, m + 0.03, h, v1, back);
    for (let r = 0; r < rows; r++) {
      const y = 0.12 + r * 0.45; this.box(u0, y - 0.04, v0, u1, y, v1, 0xd5d8db);
      const a = alongU ? u0 : v0, e = alongU ? u1 : v1;
      for (let p = a + 0.05; p < e - 0.3;) { const w = 0.16 + rng() * 0.2, q = 0.16 + rng() * 0.16, c = colors[Math.floor(rng() * colors.length)]; for (const s of [0, 1]) alongU ? this.box(p, y, s ? m + 0.05 : v0 + 0.03, p + w, y + q, s ? v1 - 0.03 : m - 0.05, c) : this.box(s ? m + 0.05 : u0 + 0.03, y, p, s ? u1 - 0.03 : m - 0.05, y + q, p + w, c); p += w + 0.03; }
    }
  }
  counter(u0, v0, u1, v1, c, top = 0x2c2f35) { this.box(u0 + 0.05, 0, v0 + 0.05, u1 - 0.05, 0.95, v1 - 0.05, c, true); this.soft(u0, 0.95, v0, u1, 1.02, v1, top, false, 0.02); }
  register(u, v) { this.soft(u - 0.2, 1.02, v - 0.2, u + 0.2, 1.16, v + 0.2, 0x2a2d33, false, 0.03); this.geo(softBox(0.3, 0.24, 0.04, 0.02), u, 1.16, v, 0x15171b, Math.PI / 2, 0, 0); this.box(u - 0.17, 1.03, v - 0.16, u - 0.16, 1.14, v + 0.16, 0x9ad0a0); }
}

// floors, inner side of the outer walls, ceilings
function envelope(R, L, h, floorC, wallC, hole) {
  const { W, D } = R.b, M = R.mb, Y = R.y, y1 = Y + h + (R.b.st && L === 0 ? 0.15 : 0), m = W / 2, hw = R.b.doorW / 2, dh = Y + R.b.doorH, uv = [0, 0, 1, 0, 1, 1, 0, 1], w = C(wallC), f = C(floorC), c = C(0xf4f1ea), sk = 0xe9e2d4;
  const face = (a, b2, c2, d, n, col) => { // wound to match the normal
    const x = b2.map((q, i) => q - a[i]), z = c2.map((q, i) => q - a[i]), k = (x[1] * z[2] - x[2] * z[1]) * n[0] + (x[2] * z[0] - x[0] * z[2]) * n[1] + (x[0] * z[1] - x[1] * z[0]) * n[2];
    k > 0 ? M.quad(a, b2, c2, d, n, uv, col) : M.quad(d, c2, b2, a, n, uv, col);
  };
  const slab = (u0, v0, u1, v1, hu = u0) => { // hu: where the solid part starts
    if (u1 - u0 < 0.01 || v1 - v0 < 0.01) return;
    if (R.b.kind === 'house' || R.b.kind === 'villa' || R.b.kind === 'den') { const n = Math.max(1, Math.round((v1 - v0) / 0.32)), s = (v1 - v0) / n; for (let k = 0; k < n; k++) M.top(u0, v0 + k * s, u1, v0 + (k + 1) * s, Y + 0.012, C(floorC, 0.88 + ((k * 7 + (R.b.seed % 5)) % 5) * 0.06), 2); } // boards
    else { for (let u = u0; u < u1 - 0.01; u += 1.2) for (let v = v0; v < v1 - 0.01; v += 1.2) M.top(u, v, Math.min(u + 1.2, u1), Math.min(v + 1.2, v1), Y + 0.012, C(floorC, (Math.round(u / 1.2) + Math.round(v / 1.2)) % 2 ? 1 : 0.9), 2); } // tiles
    if (L > 0) { face([u0, Y - 0.15, v0], [u1, Y - 0.15, v0], [u1, Y - 0.15, v1], [u0, Y - 0.15, v1], [0, -1, 0], c); R.hit(hu, v0, u1, v1, Y - 0.15, Y - 0.001); }
  };
  if (hole) { slab(T, T, W - T, hole.v0); slab(T, hole.v0, hole.u0, D - T); slab(hole.u1 - 0.5, hole.v0, W - T, D - T, hole.u1); face([hole.u0, Y - 0.15, hole.v0], [hole.u1, Y - 0.15, hole.v0], [hole.u1, Y, hole.v0], [hole.u0, Y, hole.v0], [0, 0, 1], c); } else slab(T, T, W - T, D - T);
  // walls (faces point into the room)
  face([T, Y, T], [T, Y, D - T], [T, y1, D - T], [T, y1, T], [1, 0, 0], w); face([W - T, Y, D - T], [W - T, Y, T], [W - T, y1, T], [W - T, y1, D - T], [-1, 0, 0], C(wallC, 0.95));
  face([W - T, Y, D - T], [T, Y, D - T], [T, y1, D - T], [W - T, y1, D - T], [0, 0, -1], w);
  const fr = (a, b2, lo) => face([a, lo, T], [b2, lo, T], [b2, y1, T], [a, y1, T], [0, 0, 1], C(wallC, 0.97));
  if (L === 0) { fr(T, m - hw, Y); fr(m + hw, W - T, Y); fr(m - hw, m + hw, dh); for (const [a, n] of [[m - hw, 1], [m + hw, -1]]) face([a, Y, 0], [a, Y, T], [a, dh, T], [a, dh, 0], [n, 0, 0], C(sk)); face([m - hw, dh, 0], [m + hw, dh, 0], [m + hw, dh, T], [m - hw, dh, T], [0, -1, 0], C(sk)); M.top(m - hw, 0, m + hw, T, Y + 0.012, f, 2); } else fr(T, W - T, Y);
  // skirting
  R.box(T, 0, T, T + 0.03, 0.12, D - T, sk); R.box(W - T - 0.03, 0, T, W - T, 0.12, D - T, sk); R.box(T, 0, D - T - 0.03, W - T, 0.12, D - T, sk);
  return (top) => { const y1 = Y + h; face([T, y1, T], [W - T, y1, T], [W - T, y1, D - T], [T, y1, D - T], [0, -1, 0], c); if (top) for (const a of [0.3, 0.7]) R.box(W * a - 0.3, h - 0.06, D * 0.4 - 0.3, W * a + 0.3, h - 0.02, D * 0.4 + 0.3, C(0xfff1cf, 2)); };
}

const FAB = [0x5a7a9a, 0x9a5a4a, 0x5f7f5a, 0x8a7a5a, 0x6a5a8a, 0x3f4f66, 0xb08a4a], WALL = [0xe8dcc4, 0xd4dde0, 0xe2d3c8, 0xd6dcc8, 0xe6e0ea, 0xefe6d2], WOOD = [0x9a6b3f, 0x7a5030, 0xb58a58, 0x5f4128];
function stairs(R) {
  const s = R.b.st, n = 14, w = s.run / n, lh = R.b.lh;
  for (let k = 0; k < n; k++) R.box(s.u0 + k * w, 0, s.v0 + 0.03, s.u0 + (k + 1) * w, ((k + 1) * lh) / n - 0.1, s.v1, k % 2 ? 0x8a6038 : 0x946840);
  R.box(s.u0 + s.run, lh - 0.12, s.v0 + 0.03, s.u1, lh, s.v1, 0x946840);
  for (let u = 1; u < s.run + 0.5; u += 0.5) { const y = (u / s.run) * lh - 0.45; if (y > 0.25) R.hit(s.u0 + u, s.v0, Math.min(s.u0 + u + 0.5, s.u1), s.v1, R.y, R.y + Math.min(y, lh - 0.45)); }
}
function rail(R) { // upstairs, around the stairwell
  const s = R.b.st; R.box(s.u0, 0.95, s.v0 - 0.05, s.u1, 1.02, s.v0 + 0.03, 0x5b3d24); R.box(s.u0 - 0.05, 0.95, s.v0, s.u0 + 0.03, 1.02, s.v1, 0x5b3d24);
  for (let u = s.u0; u <= s.u1; u += 0.35) R.box(u, 0, s.v0 - 0.03, u + 0.04, 0.95, s.v0 + 0.01, 0xe9e2d4); for (let v = s.v0; v < s.v1; v += 0.35) R.box(s.u0 - 0.03, 0, v, s.u0 + 0.01, 0.95, v + 0.04, 0xe9e2d4);
  R.hit(s.u0, s.v0 - 0.05, s.u1, s.v0 + 0.03, R.y, R.y + 1); R.hit(s.u0 - 0.05, s.v0, s.u0 + 0.03, s.v1, R.y, R.y + 1);
}
function houseRooms(R, rng) {
  const { W, D, levels, lh, st } = R.b, pick = (a) => a[Math.floor(rng() * a.length)], wood = pick(WOOD), w1 = pick(WALL), w2 = pick(WALL), fab = pick(FAB), kit = pick([0xe4e0d6, 0x6f8a8a, 0x8a9a6a, 0x9a7a5a, 0x4a5a6a]);
  const two = levels > 1, m = W / 2;
  const cap0 = envelope(R, 0, lh - 0.15, wood, w1);
  // living room at the front left
  const lv = two ? D - 2.6 : D * 0.56;
  R.rug(0.9, 1.1, m - 1.4, lv - 0.8, C(fab, 0.7)); R.sofa(0.5, lv * 0.5 - 1.1, 1.4, lv * 0.5 + 1.1, '-u', fab);
  R.table(2.1, lv * 0.5 - 0.5, 2.8, lv * 0.5 + 0.5, wood, 0.42); R.tv(m - 1.75, lv * 0.5 - 0.8, m - 1.3, lv * 0.5 + 0.8, '-u'); R.lamp(0.6, lv * 0.5 + 1.5); R.plant(0.7, 0.75);
  R.window('l', lv * 0.5, 1.6); R.window('f', m * 0.45, 1.5); R.window('f', W - m * 0.45, 1.5); R.picture('l', lv * 0.5 + 1.9, pick(FAB));
  // kitchen and dining at the front right
  const kv = two ? D - 2.0 : D * 0.56;
  if (two) { R.kitchen(st.u1 + 0.9, D - T, Math.min(W - T - 0.1, st.u1 + 6.9), C(kit)); R.window('b', st.u1 + 3.0, 1.2, 1.15, 0.9); }
  else { R.kitchen(m + 1.4, kv - 0.06, W - T - 0.1, C(kit)); }
  const tu = W - 2.3, tv = 2.3; R.table(tu - 0.8, tv - 0.5, tu + 0.8, tv + 0.5, wood); for (const s of [-0.45, 0.45]) { R.chair(tu + s, tv - 0.75, 0, wood); R.chair(tu + s, tv + 0.75, Math.PI, wood); } R.geo(cyl(0.12, 0.08, 0.1), tu, 0.76, tv, 0xd8e2e8); R.geo(new THREE.SphereGeometry(0.05, 8, 6), tu + 0.03, 0.87, tv, 0xc03a2a); R.geo(new THREE.SphereGeometry(0.05, 8, 6), tu - 0.05, 0.87, tv + 0.02, 0xe0a030);
  R.window('r', 2.3, 1.6);
  if (W > 18) { // the villa has room for more
    R.rug(m + 2, 5, m + 8, 10, C(fab, 0.7)); R.sofa(m + 3, 9.2, m + 7, 10.1, '+v', fab); R.sofa(m + 2.2, 5.6, m + 3.1, 8.4, '-u', fab); R.table(m + 4, 6.4, m + 6, 7.6, wood, 0.42); R.plant(W - 1, D - 1, 1.6); R.plant(W - 1, 6, 1.5); R.plant(m - 1.2, 0.8, 1.4);
    R.soft(4, 0, 1.2, 6.8, 0.75, 2.4, 0x1b1b1f, true, 0.05); for (const u of [4.6, 5.4, 6.2]) R.chair(u, 2.9, Math.PI, wood); R.window('l', 3, 2.2); R.window('r', 8, 2.4); R.window('r', 12, 2.4); R.window('b', W - 5, 2.4); R.picture('b', W - 9, pick(FAB)); R.lamp(m + 7.6, 9.7);
  }
  const bedroom = (u0, v0, u1, v1, c, big) => { const mid = (u0 + u1) / 2, bw = big ? 0.9 : 0.55; R.bed(mid - bw, v1 - 2.15, mid + bw, v1 - 0.05, c); R.soft(mid + bw + 0.1, 0, v1 - 0.5, mid + bw + 0.55, 0.5, v1 - 0.08, wood, true, 0.03); R.soft(u0 + 0.08, 0, v0 + 0.15, u0 + 0.62, 1.95, v0 + 1.35, C(wood, 0.9), true, 0.03); R.box(u0 + 0.62, 0.05, v0 + 0.73, u0 + 0.635, 1.9, v0 + 0.76, C(wood, 0.5)); R.rug(mid - bw - 0.5, v1 - 2.7, mid + bw + 0.5, v1 - 1.2, C(c, 0.8)); };
  if (!two) {
    const { k, split: d, doors, suite } = R.b.part; R.wall('u', k, T, W - T, lh - 0.15, [doors[0]], w1); R.wall('v', d, k, D - T, lh - 0.15, [suite], w1);
    bedroom(T, k + 0.06, d - 0.06, D - T, fab, true); R.window('l', (k + D) / 2, 1.3); R.window('b', 1.6, 1.0); R.bath(d + 0.06, k + 0.3, W - T, D - T); R.window('r', (k + D) / 2 + 0.6, 0.7, 1.4, 0.7);
    cap0(true);
  } else {
    stairs(R); cap0holed(R, lh - 0.15);
    // upstairs: two bedrooms at the front, landing and bathroom at the back
    R.y = R.b.base + lh;
    const h = R.b.top - R.y - 0.02, { k, bath: d, doors } = R.b.part, cap1 = envelope(R, 1, h, wood, w2, { u0: st.u0, u1: st.u1, v0: st.v0 }); rail(R);
    R.wall('u', k, T, W - T, h, doors, w2); R.wall('v', m, T, k, h, [], w2);
    if (W - T - d > 1.7) { R.wall('v', d, k, D - T, h, [k + 0.9], w2); R.bath(d + 0.06, k + 1.5, W - T, D - T); }
    const f2 = pick(FAB); R.mirrorBed = true;
    const front = (u0, u1, c, big) => { const mid = (u0 + u1) / 2, s = u0 < 1; R.bed(s ? u0 + 0.1 : u1 - (big ? 1.9 : 1.2), 0.9, s ? u0 + (big ? 1.9 : 1.2) : u1 - 0.1, 3.0, c); R.soft(mid + (s ? 0.9 : -1.9), 0, T + 0.05, mid + (s ? 1.9 : -0.9), 0.75, T + 0.55, wood, true, 0.03); R.rug(mid - 0.9, 1.3, mid + 0.9, Math.min(k - 0.6, 3.2), C(c, 0.8)); };
    front(T, m - 0.06, fab, true); front(m + 0.06, W - T, f2, false); R.window('f', m * 0.5, 1.4); R.window('f', W - m * 0.5, 1.4); R.window('l', k * 0.72, 1.1); R.window('r', k * 0.72, 1.1); R.picture('b', st.u1 + 0.8 < d ? st.u1 + 0.8 : W - 1.5, f2);
    cap1(true);
  }
}
// ground-floor ceiling lights when the ceiling itself is the floor above
function cap0holed(R, h) { const { W, D } = R.b; for (const a of [0.28, 0.74]) R.box(W * a - 0.3, h - 0.05, D * 0.33 - 0.3, W * a + 0.3, h - 0.01, D * 0.33 + 0.3, C(0xfff1cf, 2)); }

const GOODS = [0xd23b2f, 0xf0b429, 0x2f8f4a, 0x2a6fb2, 0xf2f2f2, 0x7a3e9d, 0xe8762c, 0x36b5b0];
const desk = { spot: (b) => [b.W - 5.5, 5], clerk: (b) => [b.W - 2.7, 5] };
function till(R, c, len = 4) { const W = R.b.W; R.counter(W - 4.7, 5 - len / 2, W - 3.8, 5 + len / 2, C(c)); R.register(W - 4.25, 5); }
export const SHOPS = {
  store: { ...desk, floor: 0xd9d6cc, wall: 0xeae6d8, build(R, rng) { const { W, D } = R.b; till(R, 0x2f8f4a); for (let v = 4; v < D - 3; v += 2.6) R.shelf(1.6, v, W - 7.2, v + 0.9, 1.6, rng, GOODS); R.shelf(W - 1, 3.2, W - T - 0.05, 7, 2.2, rng, [0xc0392b, 0xf2f2f2, 0x3a3a3a, 0xd9a400]); for (let u = 1; u < W - 7; u += 1.3) { R.box(u, 0, D - 1.05, u + 1.25, 2.3, D - T, 0x30353c, true); for (let y = 0.3; y < 2; y += 0.42) for (let k = 0; k < 5; k++) R.geo(cyl(0.05, 0.05, 0.24, 5), u + 0.2 + k * 0.21, y, D - 1.02, GOODS[Math.floor(rng() * 8)]); R.box(u + 0.05, 0.15, D - 1.12, u + 1.2, 2.15, D - 1.1, 0x9fd8ee, false, R.glass); } } },
  gunshop: { ...desk, floor: 0x6f6a62, wall: 0x8a7a66, build(R, rng) { const { W, D } = R.b; till(R, 0x3a2c22, 6); const gun = (u, y, v, L, c) => { R.geo(softBox(L, 0.07, 0.05, 0.015), u, y, v, 0x22252a); R.geo(softBox(L * 0.35, 0.14, 0.06, 0.02), u - L * 0.42, y - 0.08, v, c); R.box(u - 0.02, y - 0.18, v - 0.025, u + 0.06, y, v + 0.025, 0x22252a); };
    R.box(1, 0.7, D - T - 0.06, W - 5.5, 2.6, D - T, 0x4a3a2a); for (let u = 1.9; u < W - 6; u += 1.5) for (const y of [1.05, 1.6, 2.15]) gun(u, y, D - T - 0.1, 0.9 + rng() * 0.25, rng() < 0.5 ? 0x6b4423 : 0x2c3138);
    for (const u of [3.2, 7.2]) { R.counter(u - 1.5, 5, u + 1.5, 6, C(0x4a3a2a)); for (let k = -1; k < 2; k++) { R.geo(softBox(0.24, 0.05, 0.05, 0.01), u + k * 0.8, 1.05, 5.5, 0x2a2a2c); R.geo(softBox(0.06, 0.05, 0.16, 0.01), u + k * 0.8 + 0.09, 1.05, 5.42, 0x2a2a2c); } R.box(u - 1.4, 1.03, 5.1, u + 1.4, 1.3, 5.9, 0xbfe0f0, false, R.glass); }
    for (let k = 0; k < 4; k++) R.soft(0.5 + (k % 2) * 1.05, k > 1 ? 0.55 : 0, 1.2, 1.45 + (k % 2) * 1.05, k > 1 ? 1.1 : 0.55, 2, 0x5d6b3c, k < 2, 0.03); R.shelf(W - 0.9, 2.5, W - T - 0.05, 7.5, 2, rng, [0xb08a2a, 0x6a7a3a, 0x8a2a2a, 0x3a3a3a]); } },
  hardware: { ...desk, floor: 0xb9b2a2, wall: 0xd9d2c0, build(R, rng) { const { W, D } = R.b; till(R, 0x0e4d8a); for (let v = 4.2; v < D - 3.4; v += 3) R.shelf(1.4, v, W - 7.5, v + 1, 2.1, rng, [0xd23b2f, 0xf0b429, 0x5a5f66, 0x2a6fb2, 0xe8762c, 0x8a8f96]); for (let k = 0; k < 9; k++) R.geo(cyl(0.05, 0.025, 0.85, 8), 1.6 + k * 0.28, 0.35, D - 0.6, 0xb57a40, 0, -0.15); R.box(1.4, 0, D - 0.9, 4.2, 0.4, D - 0.35, 0x5b3d24, true); for (let k = 0; k < 8; k++) R.geo(new THREE.SphereGeometry(0.14, 12, 9), 5.2 + (k % 4) * 0.4, 0.5 + Math.floor(k / 4) * 0.5, D - 0.6, [0xe0762c, 0xf2f2f2, 0xd8d840, 0x7a3e2c][k % 4]); R.box(4.9, 0.3, D - 0.9, 6.7, 0.36, D - 0.3, 0x555b62); R.box(4.9, 0.8, D - 0.9, 6.7, 0.86, D - 0.3, 0x555b62); } },
  clothing: { ...desk, floor: 0xcdb99a, wall: 0xf4eef0, build(R, rng) { const { W, D } = R.b; till(R, 0x1b1b1f); for (const [u, v] of [[2, 4], [2, 7.4], [6.4, 4], [6.4, 7.4], [2, 10.8]]) { R.geo(cyl(0.025, 0.025, 1.45, 8), u, 0, v, 0x9aa0a6); R.geo(cyl(0.025, 0.025, 1.45, 8), u + 2.8, 0, v, 0x9aa0a6); R.box(u, 1.43, v - 0.02, u + 2.8, 1.47, v + 0.02, 0x9aa0a6); for (let k = 0.15; k < 2.7; k += 0.16) R.geo(softBox(0.05, 0.75, 0.48, 0.02), u + k, 0.66, v, FAB.concat(GOODS)[Math.floor(rng() * 15)]); R.hit(u, v - 0.28, u + 2.8, v + 0.28, R.y, R.y + 1.5); }
    for (const [u, c] of [[W / 2 - 3, 0xb02020], [W / 2 + 3, 0x2a4a7a]]) { R.geo(cyl(0.45, 0.5, 0.2, 20), u, 0, 1.6, 0xffffff); R.geo(new THREE.CapsuleGeometry(0.2, 0.4, 4, 10), u, 1.35, 1.6, c); R.geo(new THREE.SphereGeometry(0.12, 12, 10), u, 1.95, 1.6, 0xe8ddd0); for (const s of [-0.1, 0.1]) R.geo(cyl(0.08, 0.06, 0.8, 8), u + s, 0.2, 1.6, 0x2a3040); R.hit(u - 0.45, 1.15, u + 0.45, 2.05, R.y, R.y + 2); }
    for (let k = 0; k < 3; k++) { const u = W - 6.6 + k * 1.5; R.box(u, 0, D - 1.7, u + 0.06, 2.2, D - T, 0xd8c8cc, true); R.geo(softBox(1.3, 1.7, 0.05, 0.02), u + 0.75, 0.3, D - 1.7, 0x8a2f5a); } R.box(W - 2.1, 0, D - 1.7, W - 2.04, 2.2, D - T, 0xd8c8cc, true); R.box(9, 0.3, D - T - 0.05, 10.2, 2.1, D - T, C(0xcfe6f2, 1.4)); } },
  burger: { spot: (b) => [b.W / 2, b.D - 6.2], clerk: (b) => [b.W / 2, b.D - 3.9], floor: 0xe6ddd0, wall: 0xf3d9b8, build(R) { const { W, D } = R.b; R.counter(3, D - 5.4, W - T, D - 4.7, C(0xc62828), 0xf2e8d8); for (const s of [-3, 0, 3]) R.register(W / 2 + s, D - 5.05); R.box(3, 2.4, D - 5, W - 3, 3.2, D - 4.9, 0x2a1a12); for (let k = 0; k < 6; k++) { const u = 3.4 + k * ((W - 7) / 6); R.box(u, 2.5, D - 5.02, u + (W - 7) / 6 - 0.3, 3.1, D - 5, C([0xf0b429, 0xd23b2f, 0xe8762c][k % 3], 1.3)); }
    R.box(2, 0, D - 1.1, W - 2, 0.95, D - T, 0xb8bec4, true); for (let k = 0; k < 4; k++) R.box(3 + k * 2, 0.95, D - 1.05, 4.6 + k * 2, 0.98, D - 0.4, 0x25272b); R.box(2.4, 2, D - 1.2, W - 2.4, 2.7, D - T, 0x9aa0a6);
    for (const u of [2.2, W - 2.2]) for (const v of [2, 4.6, 7.2]) if (v < D - 6.6) { R.table(u - 0.6, v - 0.4, u + 0.6, v + 0.4, 0xf2f2f2); for (const s of [-1, 1]) R.sofa(u - 0.6, v + s * 0.85 - 0.3, u + 0.6, v + s * 0.85 + 0.3, s > 0 ? '+v' : '-v', 0xc62828); R.geo(cyl(0.04, 0.03, 0.14, 8), u + 0.2, 0.76, v, 0xd23b2f); R.geo(cyl(0.09, 0.09, 0.06, 10), u - 0.2, 0.76, v, 0xc98a3a); } } },
  jewelry: { spot: (b) => [b.W / 2, b.D * 0.55], clerk: (b) => [b.W / 2, b.D - 1.6], floor: 0x3a3642, wall: 0xe8e2f0, build(R, rng) { const { W, D } = R.b; const gem = new THREE.OctahedronGeometry(0.06, 0); R.counter(W / 2 - 4, D - 3.4, W / 2 + 4, D - 2.6, C(0x2a2433), 0xe8e2f0); R.register(W / 2 + 3, D - 3); for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { const u = W / 2 + s * (3 + k * 2.6), v = D * 0.45; R.box(u - 0.9, 0, v - 0.45, u + 0.9, 0.9, v + 0.45, 0x2a2433, true); R.box(u - 0.85, 0.9, v - 0.4, u + 0.85, 0.93, v + 0.4, 0x7a1f3a); for (let q = 0; q < 9; q++) R.geo(gem, u - 0.6 + (q % 5) * 0.3, 1.02, v - 0.15 + Math.floor(q / 5) * 0.3, C([0xbfe8ff, 0xffd86a, 0xff8aa8, 0x8affc0][Math.floor(rng() * 4)], 1.8)); R.box(u - 0.88, 0.9, v - 0.43, u + 0.88, 1.25, v + 0.43, 0xbfe0f0, false, R.glass); } R.rug(W / 2 - 1, 1, W / 2 + 1, D - 4, 0x7a1f3a); R.plant(1, 1, 1.4); R.plant(W - 1, 1, 1.4); } },
  dealer: { spot: (b) => [b.W / 2, b.D * 0.52], clerk: (b) => [b.W / 2, b.D * 0.52 + 2.2], floor: 0xdadde0, wall: 0xf0f3f6, build(R) { const { W, D } = R.b, v = D * 0.52; R.soft(W / 2 - 1.3, 0.7, v + 0.8, W / 2 + 1.3, 0.78, v + 1.6, 0x2c2f35, false, 0.03); R.box(W / 2 - 1.2, 0, v + 0.9, W / 2 - 1.1, 0.7, v + 1.5, 0x9aa0a6); R.box(W / 2 + 1.1, 0, v + 0.9, W / 2 + 1.2, 0.7, v + 1.5, 0x9aa0a6); R.hit(W / 2 - 1.3, v + 0.8, W / 2 + 1.3, v + 1.6, R.y, R.y + 0.8); R.geo(softBox(0.6, 0.4, 0.04, 0.02), W / 2 + 0.6, 0.82, v + 1.2, 0x15171b); for (const s of [-1, 1]) { R.sofa(W / 2 + s * 9 - 1.4, D - 2, W / 2 + s * 9 + 1.4, D - 1.1, '+v', 0x2a5a8a); R.table(W / 2 + s * 9 - 0.6, D - 3.4, W / 2 + s * 9 + 0.6, D - 2.7, 0xf2f2f2, 0.42); R.plant(W / 2 + s * 12, D - 1.4, 1.6); R.plant(W / 2 + s * 3, 1, 1.3);
    // engines and wheels on display
    const u = W / 2 + s * 8; R.geo(cyl(1.6, 1.7, 0.2, 28), u, 0, 5, 0x2c2f35); R.hit(u - 1.3, 3.7, u + 1.3, 6.3, R.y, R.y + 1); R.soft(u - 0.6, 0.2, 4.5, u + 0.6, 0.85, 5.5, 0x8a9096); for (let k = 0; k < 4; k++) for (const q of [-0.3, 0.3]) R.geo(cyl(0.1, 0.12, 0.2, 10), u - 0.42 + k * 0.28, 0.85, 5 + q, s > 0 ? 0xc4161c : 0x1f6fd1); for (const q of [-1.1, 1.1]) { const g = new THREE.TorusGeometry(0.28, 0.1, 8, 20); R.geo(g, u + q, 0.58, 5, 0x15161a, Math.PI / 2); } }
    for (let u = 4; u < W - 3; u += 5) R.picture('b', u, GOODS[Math.round(u) % 8]); } },
};
function den(R) {
  const { W, D } = R.b; R.rug(2, 2.5, 7.5, 7, 0x6a2f2a); R.sofa(1, 3, 1.9, 6.4, '-u', 0x5a3a28); R.sofa(3, 7.2, 6.2, 8.1, '+v', 0x5a3a28); R.table(3, 4, 4.6, 5.4, 0x5f4128, 0.42); R.tv(W / 2 - 3, 3.7, W / 2 - 2.5, 5.7, '-u');
  // pool table and bar
  const u = W - 5, v = 4.6; R.soft(u - 1.4, 0.72, v - 0.8, u + 1.4, 0.9, v + 0.8, 0x4a2a18, false, 0.05); R.box(u - 1.25, 0.9, v - 0.65, u + 1.25, 0.905, v + 0.65, 0x1f7a46); for (const [a, d] of [[-1.2, -0.6], [1.2, -0.6], [-1.2, 0.6], [1.2, 0.6]]) R.geo(cyl(0.09, 0.07, 0.72, 10), u + a, 0, v + d, 0x4a2a18); R.hit(u - 1.4, v - 0.8, u + 1.4, v + 0.8, R.y, R.y + 0.9);
  for (let k = 0; k < 9; k++) R.geo(new THREE.SphereGeometry(0.05, 10, 8), u + 0.3 + (k % 3) * 0.11, 0.95, v - 0.15 + Math.floor(k / 3) * 0.13, GOODS[k % 8]);
  R.counter(W - 7, D - 3.2, W - 2, D - 2.5, C(0x5f4128), 0x2a1a12); for (let k = 0; k < 4; k++) { R.geo(cyl(0.19, 0.17, 0.08, 14), W - 6.4 + k * 1.2, 0.7, D - 3.75, 0x8a2f2a); R.geo(cyl(0.03, 0.03, 0.7, 6), W - 6.4 + k * 1.2, 0, D - 3.75, 0x9aa0a6); } R.box(W - 7, 1, D - 0.5, W - 2, 2.4, D - T, 0x3a2416); for (let k = 0; k < 24; k++) R.geo(cyl(0.03, 0.05, 0.28, 7), W - 6.7 + (k % 12) * 0.4, k < 12 ? 1.15 : 1.75, D - 0.55, [0x2f8f4a, 0x9a5a2a, 0xd8e2e8, 0x7a1f2a][k % 4]); R.box(W - 7, 1.1, D - 0.62, W - 2, 1.14, D - T, 0x5f4128); R.box(W - 7, 1.7, D - 0.62, W - 2, 1.74, D - T, 0x5f4128);
  // bedroom corner
  R.wall('u', D - 5, T, 8, R.b.lh, [6.6], 0xcab89a); R.wall('v', 8, D - 5, D - T, R.b.lh, [], 0xcab89a); R.bed(1.4, D - 2.4, 3.2, D - T - 0.05, 0x3f4f66); R.soft(3.4, 0, D - 0.7, 3.9, 0.5, D - 0.25, 0x5f4128, true); R.soft(6.8, 0, D - 1.6, 7.7, 1.9, D - 0.3, 0x5f4128, true); R.lamp(0.6, D - 1); R.plant(1, 1); R.window('l', 4.5, 1.6); R.window('r', 5, 1.6); R.window('l', D - 2, 1.2);
}
function penthouse(R) { // lobby downstairs, the flat at the very top, joined by the lift
  const { W, D } = R.b; const lift = () => { R.box(W / 2 - 1.3, 0, D - 0.5, W / 2 + 1.3, 2.6, D - T, 0x6a7078); R.box(W / 2 - 1, 0.02, D - 0.53, W / 2 - 0.02, 2.3, D - 0.5, 0xb8bec4); R.box(W / 2 + 0.02, 0.02, D - 0.53, W / 2 + 1, 2.3, D - 0.5, 0xb8bec4); R.box(W / 2 + 1.1, 1.1, D - 0.53, W / 2 + 1.2, 1.3, D - 0.5, C(0xffd23f, 2)); };
  const c0 = envelope(R, 0, R.b.lh - 0.05, 0xcfd3d8, 0xe6e9ec); lift(); R.counter(W / 2 - 8, D / 2 - 2, W / 2 - 7, D / 2 + 2, C(0x3a4656)); for (const s of [-1, 1]) { R.plant(W / 2 + s * 3, D - 1, 1.6); R.sofa(W / 2 + s * 10 - 1.5, 4, W / 2 + s * 10 + 1.5, 5, '+v', 0x3f4f66); } R.rug(W / 2 - 2, 2, W / 2 + 2, D - 3, 0x3a4656); c0(true);
  R.y = R.b.tower; const h = R.b.top - R.y - 0.03, c1 = envelope(R, 2, h, 0x8a6a48, 0xf4f4f2); lift();
  for (let k = 0; k < 5; k++) { R.window('l', 3.5 + k * 5.5, 4.2, 0.4, 2.1); R.window('r', 3.5 + k * 5.5, 4.2, 0.4, 2.1); R.window('f', 3.5 + k * 5.5, 4.2, 0.4, 2.1); }
  R.rug(4, 5, 11, 11, 0x5a6a7a); R.sofa(4, 11.2, 11, 12.2, '+v', 0xe8e4dc); R.sofa(3, 6, 4, 10.6, '-u', 0xe8e4dc); R.table(6, 7, 9, 9, 0x2c2f35, 0.4); R.tv(5.5, 3.2, 9.5, 3.7, '+v');
  R.counter(17, 9, 23, 10.2, C(0xf2f2f2)); for (let k = 0; k < 4; k++) { R.geo(cyl(0.2, 0.18, 0.08, 14), 18 + k * 1.4, 0.72, 8.4, 0x2c2f35); R.geo(cyl(0.03, 0.03, 0.72, 6), 18 + k * 1.4, 0, 8.4, 0x9aa0a6); } R.wall('u', 13, 16, W - T, h, [20], 0xf4f4f2); R.kitchen(20.8, 12.94, W - T - 0.1, C(0x3a4656));
  R.wall('v', 16, 18, D - T, h, [20], 0xf4f4f2); R.wall('u', 18, 17.2, W - T, h, [23], 0xf4f4f2); R.bed(20, D - 2.6, 22.6, D - T - 0.05, 0x3f5f8a); R.soft(19.2, 0, D - 0.7, 19.8, 0.5, D - 0.25, 0x2c2f35, true); R.soft(22.8, 0, D - 0.7, 23.4, 0.5, D - 0.25, 0x2c2f35, true); R.lamp(18.6, D - 0.8); R.plant(W - 1, 14.5, 1.6); R.plant(1.2, 1.2, 1.6); R.soft(4, 0, 17, 9, 0.8, 18.6, 0x3a2416, true); R.chair(5.5, 16.6, 0); R.chair(7.5, 16.6, 0); c1(true);
}

// ---------- load / unload ----------
// runs in steps, one per frame, so walking up to a building never causes a hitch
function* build(b) {
  materials();
  const R = new Room(b), rng = mulberry32(b.seed + 5), S = SHOPS[b.kind];
  if (b.kind === 'house' || b.kind === 'villa') houseRooms(R, rng);
  else if (b.kind === 'den') { const c = envelope(R, 0, b.lh - 0.03, 0x7a5030, 0xcab89a); den(R); c(true); }
  else if (b.kind === 'tower') penthouse(R);
  else { const c = envelope(R, 0, b.lh - 0.03, S.floor, S.wall); S.build(R, rng); c(true); }
  yield;
  // local -> world; flip the triangles when the direction mirrors them
  const flip = (b.front === 's' || b.front === 'w') !== b.mirror, o = pt(b, 0, 0), ax = pt(b, 1, 0), az = pt(b, 0, 1), a = ax.x - o.x, c = ax.z - o.z, d = az.x - o.x, e = az.z - o.z;
  const world = (mb) => {
    for (const [A, off] of [[mb.p, 1], [mb.n, 0]]) for (let i = 0; i < A.length; i += 3) { const u = A[i], v = A[i + 2]; A[i] = u * a + v * d + (off ? o.x : 0); A[i + 2] = u * c + v * e + (off ? o.z : 0); }
    if (flip) for (const [A, n] of [[mb.p, 3], [mb.n, 3], [mb.c, 3], [mb.uv, 2]]) for (let i = 0; i < A.length; i += n * 3) for (let k = 0; k < n; k++) { const t = A[i + n + k]; A[i + n + k] = A[i + 2 * n + k]; A[i + 2 * n + k] = t; }
    return mb;
  };
  const group = new THREE.Group();
  world(R.mb); yield;
  b.group = group;
  b.group.add(R.mb.mesh(mat, false, true));
  if (!R.panes.empty) b.group.add(world(R.panes).mesh(paneMat, false, false));
  if (!R.glass.empty) { const g = world(R.glass).mesh(glassMat, false, false); g.renderOrder = 3; b.group.add(g); }
  b.cols = R.cols; G.scene.add(b.group);
  // the real door(s): house doors swing in, shop doors slide apart
  b.leaves = []; const sliding = !!S || b.kind === 'tower', w = b.doorW;
  const leaf = (u, wid) => { const g = new THREE.Group(), geo = new THREE.BoxGeometry(wid, b.doorH, 0.06); geo.translate(wid / 2, b.doorH / 2, 0); const m = new THREE.Mesh(geo, sliding ? glassMat : new THREE.MeshStandardMaterial({ color: b.door ?? 0x6b3a1e, roughness: 0.6 })); g.add(m);
    if (sliding) { const fr = new THREE.Mesh(new THREE.BoxGeometry(wid, 0.08, 0.08), new THREE.MeshStandardMaterial({ color: 0x33373d })); fr.position.set(wid / 2, 0.04, 0); const f2 = fr.clone(); f2.position.y = b.doorH - 0.04; g.add(fr, f2); }
    else { const k = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshStandardMaterial({ color: 0xd8b050, metalness: 0.8, roughness: 0.3 })); k.position.set(wid - 0.12, 1.05, 0.06); const k2 = k.clone(); k2.position.z = -0.06; g.add(k, k2); }
    const p = pt(b, u, 0.08); g.position.set(p.x, b.base, p.z); g.rotation.y = Math.atan2(-(pt(b, 1, 0).z - o.z), pt(b, 1, 0).x - o.x); g.userData = { u, ry: g.rotation.y }; G.scene.add(g); b.leaves.push(g); };
  if (sliding) { leaf(b.W / 2 - w / 2, w / 2); leaf(b.W / 2, w / 2); } else leaf(b.W / 2 - w / 2, w);
  b.open = 0; b.dir = flip ? 1 : -1; b.sliding = sliding;
  closedDoor(b, false);
  // someone behind the counter, or sometimes someone at home
  b.people = [];
  if (b.clerkAt) { const p = spawnPed('civ', b.clerkAt.x, b.clerkAt.z, { mission: true, look: { shirt: { store: 0x13803d, burger: 0xc62828, gunshop: 0x3a4030, dealer: 0x1e2430 }[b.kind] ?? 0x34495e } }); p.pos.y = b.base; p.state = 'waiting'; p.money = 60; p.tough = false; const s = b.counter; p.h = Math.atan2(s.x - p.pos.x, s.z - p.pos.z); b.people.push(p); p.local = true; }
  else if (b.kind === 'house' && b.seed % 5 < 2) { const q = pt(b, b.W / 2 + 1.6, 3.8), p = spawnPed('civ', q.x, q.z, { mission: true }); p.pos.y = b.base; p.state = 'waiting'; p.h = rngAngle(b); b.people.push(p); p.local = true; }
  b.loaded = true;
}
const rngAngle = (b) => (b.seed % 628) / 100;
function closedDoor(b, on) { // show or hide the closed door that is part of the building's own mesh
  const m = b.prop && b.prop.built; if (!m || !b.doorRange) return;
  const at = m.geometry.attributes.position, [a, c] = b.doorRange;
  if (!b.doorPos) b.doorPos = at.array.slice(a, c);
  if (on) at.array.set(b.doorPos, a); else at.array.fill(b.doorPos[0], a, c);
  at.addUpdateRange(a, c - a); at.needsUpdate = true;
}
function unload(b) {
  G.scene.remove(b.group); for (const m of b.group.children) m.geometry.dispose();
  for (const l of b.leaves) { G.scene.remove(l); l.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); if (o.material !== glassMat) o.material.dispose(); } }); }
  for (const c of b.cols) removeCollider(c);
  for (const p of b.people) if (!p.removed && (p.state === 'waiting' || p.dead || Math.hypot(p.pos.x - G.player.pos.x, p.pos.z - G.player.pos.z) > 45)) p.remove(); else p.mission = p.local = false; // local: every player's game has its own
  closedDoor(b, true); b.loaded = false; b.group = null; b.leaves = b.cols = b.people = null;
}
const loaded = new Set();
let job = null;
let scanT = 0;
export const DAY = new THREE.Color(0x9cc4e6), NIGHT = new THREE.Color(0x0d1526);
export function updateInteriors(dt) {
  const P = G.player, pp = P.worldPos();
  const gap = (b) => Math.hypot(Math.max(b.x0 - pp.x, 0, pp.x - b.x1), Math.max(b.z0 - pp.z, 0, pp.z - b.z1));
  scanT -= dt;
  if (scanT <= 0) {
    scanT = 0.15;
    // build at most one new interior at a time, nearest first (not while racing past in a car)
    const R = P.vehicle && P.vehicle.absSpeed > 14 ? 0 : 26; let best = null, bd = R;
    if (R) for (let i = Math.floor((pp.x - R) / GR); i <= Math.floor((pp.x + R) / GR); i++) for (let j = Math.floor((pp.z - R) / GR); j <= Math.floor((pp.z + R) / GR); j++) for (const b of bgrid.get(bk(i, j)) || []) if (!b.loaded) { const d = gap(b); if (d < bd) { bd = d; best = b; } }
    if (best && !job) job = { b: best, steps: build(best) };
    for (const b of loaded) if (gap(b) > 42) { unload(b); loaded.delete(b); }
    if (paneMat) paneMat.color.copy(DAY).lerp(NIGHT, G.night);
  }
  const here = P.vehicle ? null : buildingAt(P.pos.x, P.pos.z); G.indoors = here;
  if (job) { const all = here === job.b || gap(job.b) < 3; let r; do r = job.steps.next(); while (all && !r.done); if (r.done) { loaded.add(job.b); job = null; } }
  const camIn = buildingAt(G.camera.position.x, G.camera.position.z);
  for (const b of loaded) {
    let want = 0; const near = (p) => Math.abs(p.y - b.base) < 1.5 && Math.hypot(p.x - b.mid.x, p.z - b.mid.z) < 2.3;
    if (!P.vehicle && near(P.pos)) want = 1;
    else for (const p of G.peds) if (!p.dead && !p.removed && p.state !== 'walk' && near(p.pos)) { want = 1; break; }
    if (want !== b.want) { b.want = want; if (gap(b) < 15 && G.audio) G.audio.door(); }
    b.open = damp(b.open, want, 9, dt); if (Math.abs(b.open - want) < 0.005) b.open = want;
    b.group.visible = b.sliding || b === here || b.open > 0 || b === camIn; // shops have glass doors
    const w = b.doorW / 2;
    b.leaves.forEach((l, i) => {
      if (b.sliding) { const p = pt(b, l.userData.u + (i ? 1 : -1) * b.open * (w - 0.06), 0.08); l.position.x = p.x; l.position.z = p.z; } else l.rotation.y = l.userData.ry + b.dir * b.open * 1.75;
    });
    for (const p of b.people) if (!p.removed) p.indoorsHidden = !b.group.visible;
  }
  // the lift in the tower
  if (here && here.tower && !G.prompt && !P.dead) {
    const l = pt(here, here.W / 2, here.D - 1.3), up = P.pos.y > here.tower - 1;
    if (Math.hypot(l.x - P.pos.x, l.z - P.pos.z) < 1.8) { G.prompt = up ? 'Press E to take the elevator down' : 'Press E to take the elevator to the penthouse'; if (keyPressed('KeyE')) { P.pos.y = up ? here.base : here.tower; P.vy = 0; G.audio && G.audio.door(); } }
  }
}
