// City generation (28x28 blocks, ~2.3km), districts, gang territories, static colliders,
// ground height, road navigation graph and chunked rendering for performance.
import * as THREE from 'three';
import { G } from './state.js';
import { mulberry32, clamp } from './util.js';
import * as TX from './textures.js';
import { mergeColored } from './geom.js';

import { N, CELL, ROAD, BLOCK, SW, HALF, LANE, LAND, roadC, inCity, terrainHeight, SEA, neighbors, nearestNode, findPath, randomLaneSpot } from './land.js';
import { buildCountry, groundAt, updateTerrain } from './terrain.js';
import { addBuilding, shellWalls, SHOPS } from './interiors.js';
export { inCity, N, CELL, ROAD, BLOCK, SW, HALF, LANE, LAND, roadC, neighbors, nearestNode, findPath, randomLaneSpot, SEA };
export const CH = 4; // blocks per render chunk
const NC = Math.ceil(N / CH);

export function blockRect(i, j) {
  const x0 = roadC(i) + ROAD / 2, z0 = roadC(j) + ROAD / 2;
  return { i, j, x0, z0, x1: x0 + BLOCK, z1: z0 + BLOCK, cx: x0 + BLOCK / 2, cz: z0 + BLOCK / 2 };
}
export function blockAt(x, z) {
  const fx = (x + HALF) / CELL, fz = (z + HALF) / CELL;
  const i = Math.floor(fx), j = Math.floor(fz);
  if (i < 0 || j < 0 || i >= N || j >= N) return null;
  const lx = (fx - i) * CELL, lz = (fz - j) * CELL;
  if (lx < ROAD / 2 || lx > CELL - ROAD / 2 || lz < ROAD / 2 || lz > CELL - ROAD / 2) return null;
  return { i, j };
}
export function blockIndex(x, z) {
  return { i: clamp(Math.floor((x + HALF) / CELL), 0, N - 1), j: clamp(Math.floor((z + HALF) / CELL), 0, N - 1) };
}
export function groundHeight(x, z) { return inCity(x, z) ? (blockAt(x, z) ? 0.2 : 0) : groundAt(x, z); }
// Wooden decks and piers: you can walk on them, boats bump into them and cars can't drive onto them.
export const deckList = [];
const deckGrid = new Map(), DG = 40;
export function addDeck(x0, z0, x1, z1, y) {
  const d = { x0, z0, x1, z1, y }; deckList.push(d);
  for (let i = Math.floor(x0 / DG); i <= Math.floor(x1 / DG); i++) for (let j = Math.floor(z0 / DG); j <= Math.floor(z1 / DG); j++) { const k = i * 100003 + j; if (!deckGrid.has(k)) deckGrid.set(k, []); deckGrid.get(k).push(d); }
  addCollider(x0, z0, x1, z1, y + 0.5, -4).cars = true;
}
export function deckAt(x, z, m = 0) {
  const l = deckGrid.get(Math.floor(x / DG) * 100003 + Math.floor(z / DG)); if (!l) return null;
  for (const d of l) if (x > d.x0 - m && x < d.x1 + m && z > d.z0 - m && z < d.z1 + m) return d;
  return null;
}
export const nodePos = (n) => ({ x: roadC(n.i), z: roadC(n.j) });
// ---------- districts & gang territory ----------
export const GANGS = {
  serpents: { name: 'Serpents', color: 0x2e9e4f, css: '#3ccf6a', rect: [0, 0, 8, 9], rival: 'royals' },
  royals: { name: 'Royals', color: 0x7b3fbf, css: '#a970ff', rect: [19, 18, 27, 27], rival: 'serpents' },
};
export function gangAtBlock(i, j) {
  for (const k in GANGS) { const r = GANGS[k].rect; if (i >= r[0] && i <= r[2] && j >= r[1] && j <= r[3]) return k; }
  return null;
}
export function gangAt(x, z) { if (Math.abs(x) > HALF || Math.abs(z) > HALF) return null; const b = blockIndex(x, z); return gangAtBlock(b.i, b.j); }
export function districtOf(i, j) {
  const c = (N - 1) / 2, d = Math.hypot(i - c, j - c);
  if (d < 3.3) return 'downtown';
  if (i <= 7 && j >= 19) return 'industrial';
  if (d < 6.5) return 'midtown';
  if (d < 9.5 && !gangAtBlock(i, j)) return 'mixed';
  return 'suburb';
}

// ---------- colliders (axis aligned boxes) ----------
export const colliders = [];
const GRID = 20, grid = new Map();
let qstamp = 0;
const gk = (i, j) => i * 100003 + j;
export function addCollider(x0, z0, x1, z1, y1, y0 = 0) {
  const c = { x0, z0, x1, z1, y0, y1, q: 0 };
  colliders.push(c);
  for (let i = Math.floor(x0 / GRID); i <= Math.floor(x1 / GRID); i++)
    for (let j = Math.floor(z0 / GRID); j <= Math.floor(z1 / GRID); j++) {
      const k = gk(i, j);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(c);
    }
  return c;
}
export function removeCollider(c) {
  const k = colliders.lastIndexOf(c); if (k >= 0) colliders.splice(k, 1);
  for (let i = Math.floor(c.x0 / GRID); i <= Math.floor(c.x1 / GRID); i++) for (let j = Math.floor(c.z0 / GRID); j <= Math.floor(c.z1 / GRID); j++) {
    const l = grid.get(gk(i, j)), n = l ? l.indexOf(c) : -1; if (n >= 0) l.splice(n, 1);
  }
}
const qout = [];
export function queryColliders(x, z, r) {
  qstamp++; qout.length = 0;
  for (let i = Math.floor((x - r) / GRID); i <= Math.floor((x + r) / GRID); i++)
    for (let j = Math.floor((z - r) / GRID); j <= Math.floor((z + r) / GRID); j++) {
      const l = grid.get(gk(i, j));
      if (!l) continue;
      for (const c of l) if (c.q !== qstamp) { c.q = qstamp; qout.push(c); }
    }
  return qout;
}
// Push a circle out of buildings. Mutates pos {x,z}. Returns last contact normal or null.
export function collideCircle(pos, r, y = 0, car = false) {
  let hit = null;
  for (const c of queryColliders(pos.x, pos.z, r)) {
    if (y > c.y1 - 0.05 || y + 1.8 < c.y0 || (c.cars && !car)) continue;
    const cx = clamp(pos.x, c.x0, c.x1), cz = clamp(pos.z, c.z0, c.z1);
    const dx = pos.x - cx, dz = pos.z - cz, d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    let nx, nz;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2), p = r - d;
      nx = dx / d; nz = dz / d;
      pos.x += nx * p; pos.z += nz * p;
    } else {
      const l = pos.x - c.x0, rr = c.x1 - pos.x, t = pos.z - c.z0, b = c.z1 - pos.z, m = Math.min(l, rr, t, b);
      if (m === l) { nx = -1; nz = 0; pos.x = c.x0 - r; }
      else if (m === rr) { nx = 1; nz = 0; pos.x = c.x1 + r; }
      else if (m === t) { nx = 0; nz = -1; pos.z = c.z0 - r; }
      else { nx = 0; nz = 1; pos.z = c.z1 + r; }
    }
    hit = { nx, nz };
  }
  if (extraCollide.fn) { const h = extraCollide.fn(pos, r, y); if (h) hit = h; }
  return hit;
}
import { initScatter, scatterType, addCell, updateScatter } from './scatter.js';
export const extraCollide = { fn: null }; // tree trunks & boulders in the countryside
// Nearest building hit along a 3D ray (walks the collider grid with a 2D DDA); returns distance or maxT.
export function rayBuildings(o, d, maxT, cam = false) {
  let best = maxT;
  qstamp++;
  const ix = 1 / (d.x || 1e-9), iy = 1 / (d.y || 1e-9), iz = 1 / (d.z || 1e-9);
  let ci = Math.floor(o.x / GRID), cj = Math.floor(o.z / GRID);
  const si = d.x > 0 ? 1 : -1, sj = d.z > 0 ? 1 : -1;
  const tdx = Math.abs(d.x) > 1e-9 ? Math.abs(GRID / d.x) : Infinity, tdz = Math.abs(d.z) > 1e-9 ? Math.abs(GRID / d.z) : Infinity;
  let tmx = Math.abs(d.x) > 1e-9 ? (d.x > 0 ? (ci + 1) * GRID - o.x : o.x - ci * GRID) / Math.abs(d.x) : Infinity;
  let tmz = Math.abs(d.z) > 1e-9 ? (d.z > 0 ? (cj + 1) * GRID - o.z : o.z - cj * GRID) / Math.abs(d.z) : Infinity;
  let t = 0;
  for (let guard = 0; guard < 400; guard++) {
    const l = grid.get(gk(ci, cj));
    if (l) for (const c of l) {
      if (c.q === qstamp) continue; c.q = qstamp;
      if (c.cars || (cam && c.furn)) continue;
      let t1 = (c.x0 - o.x) * ix, t2 = (c.x1 - o.x) * ix;
      let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
      t1 = (c.y0 - o.y) * iy; t2 = (c.y1 - o.y) * iy;
      tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
      t1 = (c.z0 - o.z) * iz; t2 = (c.z1 - o.z) * iz;
      tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
      if (tmax >= Math.max(tmin, 0) && tmin < best) best = Math.max(tmin, 0);
    }
    if (tmx < tmz) { t = tmx; tmx += tdx; ci += si; } else { t = tmz; tmz += tdz; cj += sj; }
    if (t > best || t > maxT) break;
  }
  return best;
}
const _o = new THREE.Vector3(), _d = new THREE.Vector3();
export function lineOfSight(ax, ay, az, bx, by, bz) {
  _o.set(ax, ay, az); _d.set(bx - ax, by - ay, bz - az);
  const len = _d.length();
  if (len < 0.01) return true;
  _d.divideScalar(len);
  return rayBuildings(_o, _d, len) >= len - 0.05;
}

// ---------- mesh builder for merged static geometry ----------
export class MB {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; }
  get empty() { return this.p.length === 0; }
  quad(a, b, c, d, n, uv, col) {
    if (!n) { // compute face normal
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
      n = [nx / l, ny / l, nz / l];
    }
    const v = [a, b, c, a, c, d], ui = [0, 1, 2, 0, 2, 3];
    for (let k = 0; k < 6; k++) {
      this.p.push(v[k][0], v[k][1], v[k][2]);
      this.n.push(n[0], n[1], n[2]);
      this.uv.push(uv[ui[k] * 2], uv[ui[k] * 2 + 1]);
      this.c.push(col.r, col.g, col.b);
    }
  }
  tri(a, b, c, col) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
    for (const p of [a, b, c]) { this.p.push(p[0], p[1], p[2]); this.n.push(nx / l, ny / l, nz / l); this.uv.push(p[0] / 4 + p[2] / 4, p[1] / 4); this.c.push(col.r, col.g, col.b); }
  }
  walls(x0, y0, z0, x1, y1, z1, col, su = 4, sv = 4, uo = 0, vo = 0) {
    const v0 = vo, v1 = vo + (y1 - y0) / sv, wx = (x1 - x0) / su, wz = (z1 - z0) / su;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [uo, v0, uo + wx, v0, uo + wx, v1, uo, v1], col);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [uo, v0, uo + wx, v0, uo + wx, v1, uo, v1], col);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [uo, v0, uo + wz, v0, uo + wz, v1, uo, v1], col);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [uo, v0, uo + wz, v0, uo + wz, v1, uo, v1], col);
  }
  top(x0, z0, x1, z1, y, col, s = 8) {
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0],
      [x0 / s, -z1 / s, x1 / s, -z1 / s, x1 / s, -z0 / s, x0 / s, -z0 / s], col);
  }
  box(x0, y0, z0, x1, y1, z1, col, s = 4) { this.walls(x0, y0, z0, x1, y1, z1, col, s, s); this.top(x0, z0, x1, z1, y1, col, s); }
  finish(mat) { this.built = this.mesh(mat); this.p = this.n = this.uv = this.c = null; return this.built; } // keeps only the mesh (doors change it later)
  mesh(mat, cast = true, recv = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = cast; m.receiveShadow = recv; m.matrixAutoUpdate = false; m.updateMatrix();
    return m;
  }
}

// Special buildings: [i, j, type, extra]
const SPECIAL_LIST = [
  [14, 16, 'safehouse'],
  [13, 12, 'police', { name: 'POLICE HQ' }], [5, 20, 'police', { name: 'POLICE' }], [22, 6, 'police', { name: 'POLICE' }],
  [15, 11, 'bank', { name: 'HARBOR NATIONAL BANK' }], [11, 15, 'bank', { name: 'PACIFIC SAVINGS & LOAN' }], [20, 20, 'bank', { name: 'COASTAL TRUST BANK' }],
  [16, 14, 'hospital'], [6, 7, 'hospital'], [23, 22, 'hospital'],
  [17, 13, 'store'], [10, 17, 'store'], [4, 4, 'store'], [24, 10, 'store'], [8, 24, 'store'], [19, 25, 'store'], [2, 14, 'store'], [26, 17, 'store'], [13, 21, 'store'], [21, 3, 'store'],
  [11, 11, 'gunshop'], [6, 18, 'gunshop'], [22, 16, 'gunshop'],
  [15, 18, 'hardware'], [5, 11, 'hardware'], [20, 10, 'hardware'],
  [12, 18, 'burger'], [18, 12, 'burger'], [7, 3, 'burger'], [24, 19, 'burger'],
  [14, 10, 'clothing'], [18, 17, 'clothing'],
  [17, 16, 'dealer'],
  [16, 12, 'jewelry'], [16, 16, 'casino'], [6, 21, 'racemeet'],
  [9, 16, 'business', { name: 'Sunset Car Wash', price: 40000, income: 500 }],
  [5, 23, 'business', { name: 'Harbor Warehouse', price: 90000, income: 1400 }],
  [12, 12, 'business', { name: 'Neon Nightclub', price: 180000, income: 2500 }],
  [16, 19, 'spray'], [9, 9, 'spray'], [23, 13, 'spray'],
  [21, 9, 'garage'],
  [4, 6, 'hangout', { gang: 'serpents' }], [23, 24, 'hangout', { gang: 'royals' }],
  [10, 3, 'property', { name: 'Maple Street House', price: 45000, kind: 'house' }],
  [27, 14, 'property', { name: 'Ocean View Villa', price: 120000, kind: 'villa' }],
  [14, 13, 'property', { name: 'Skyline Penthouse', price: 350000, kind: 'tower' }],
  [13, 14, 'plaza'],
  [8, 13, 'park'], [19, 8, 'park'], [25, 25, 'park'], [3, 24, 'park'], [11, 6, 'park'], [20, 15, 'park'], [24, 3, 'park'], [1, 1, 'park'], [9, 20, 'park'], [17, 22, 'park'], [26, 9, 'park'],
];
const SPEC = {
  bank: { w: 40, d: 26, h: 21, style: 'office', tint: 0xfff1d8 },
  police: { w: 36, d: 24, h: 13, style: 'office', tint: 0xdfe6ef, bg: '#1d3f8f', fg: '#ffffff', acc: '#ffffff' },
  hospital: { w: 42, d: 26, h: 24, style: 'modern', sign: '+ HOSPITAL', bg: '#ffffff', fg: '#d11a2a', acc: '#d11a2a' },
  gunshop: { w: 18, d: 14, h: 6, style: 'brick', tint: 0xbfa48f, sign: 'AMMO & ARMS', bg: '#1b1b1b', fg: '#ff5a1f', acc: '#ff5a1f' },
  hardware: { w: 22, d: 16, h: 7, style: 'office', tint: 0xd8d0c0, sign: 'TOOLS & SPORTS', bg: '#0e4d8a', fg: '#ffffff', acc: '#ffcc00' },
  store: { w: 20, d: 14, h: 6, style: 'stucco', sign: '24/7 MART', bg: '#13803d', fg: '#ffffff', acc: '#ffcf20', windows: true },
  burger: { w: 20, d: 16, h: 6, style: 'stucco', tint: 0xffe0c0, sign: 'BIG BITE BURGERS', bg: '#c62828', fg: '#ffeb3b', acc: '#ffeb3b', windows: true },
  clothing: { w: 22, d: 16, h: 8, style: 'modern', sign: 'THREADS', bg: '#111111', fg: '#ff7ac8', acc: '#ff7ac8', windows: true },
  dealer: { w: 34, d: 18, h: 8, style: 'glass', sign: 'PREMIUM MOTORS', bg: '#0b1d33', fg: '#7fd3ff', acc: '#7fd3ff', setback: 22 },
  spray: { w: 18, d: 16, h: 8, style: 'teal', sign: 'PAINT & SPRAY', bg: '#203040', fg: '#38e0ff', acc: '#38e0ff', bigDoor: true },
  garage: { w: 20, d: 18, h: 8, style: 'office', tint: 0xc8c8c8, sign: 'LOCKUP', bg: '#333333', fg: '#ffffff', acc: '#ff9900', bigDoor: true },
  safehouse: { w: 22, d: 16, h: 9, style: 'brick', sign: 'THE DEN', bg: '#2a1a12', fg: '#ffcc33', acc: '#ffcc33' },
  hangout: { w: 20, d: 16, h: 7, style: 'brick' },
  jewelry: { w: 24, d: 16, h: 10, style: 'modern', tint: 0xf4f0ff, sign: 'DIAMOND EXCHANGE', bg: '#101018', fg: '#bfe8ff', acc: '#7fd3ff', windows: true },
  casino: { w: 40, d: 26, h: 16, style: 'glass', tint: 0xffe8b0, sign: 'LUCKY 7 CASINO', bg: '#2a0a2a', fg: '#ffd23f', acc: '#ff3fa0' },
  business: { w: 24, d: 18, h: 9, style: 'teal' },
};

export function buildWorld(scene) {
  const rng = mulberry32(1337);
  const col = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k);
  const white = new THREE.Color(1, 1, 1);
  const poi = { banks: [], stores: [], gunshops: [], hardware: [], burgers: [], clothing: [], sprays: [], police: [], hospitals: [], hangouts: {}, properties: [], parks: [], businesses: [], jewelry: null, casino: null, racemeet: null, dealer: null, safehouse: null, garage: null, docks: null };
  const parkingSpots = [];
  const specials = new Map();
  for (const [i, j, type, extra] of SPECIAL_LIST) specials.set(i + ',' + j, { type, ...(extra || {}) });

  // ---------- materials ----------
  const styleNames = TX.FACADE_STYLES;
  const facadeMats = {};
  styleNames.forEach((s, k) => {
    const t = TX.facadeTextures(s, 100 + k * 17);
    const glass = s === 'glass';
    facadeMats[s] = new THREE.MeshStandardMaterial({
      map: t.map, emissiveMap: t.emissive, emissive: 0xffffff, emissiveIntensity: 0,
      vertexColors: true, roughness: glass ? 0.25 : 0.85, metalness: glass ? 0.45 : 0.05,
    });
  });
  const roofMat = new THREE.MeshStandardMaterial({ map: TX.roofTexture(), vertexColors: true, roughness: 0.95 });
  const propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.1 });
  const swMat = new THREE.MeshStandardMaterial({ map: TX.sidewalkTexture(), vertexColors: true, roughness: 0.9 });
  const grassMat = new THREE.MeshStandardMaterial({ map: TX.grassTexture(), vertexColors: true, roughness: 1 });
  const roadMat = new THREE.MeshStandardMaterial({ map: TX.roadTexture(), roughness: 0.88 });
  const interMat = new THREE.MeshStandardMaterial({ map: TX.intersectionTexture(), roughness: 0.88 });

  // ---------- chunks ----------
  const chunks = [];
  for (let a = 0; a < NC; a++) for (let b = 0; b < NC; b++) {
    const facade = {}; styleNames.forEach((s) => (facade[s] = new MB()));
    chunks.push({ a, b, facade, roof: new MB(), prop: new MB(), sw: new MB(), grass: new MB(), road: new MB(), inter: new MB(), lamps: [], trees: [], palms: [],
      cx: -HALF + (a + 0.5) * CH * CELL, cz: -HALF + (b + 0.5) * CH * CELL });
  }
  const chunkAt = (x, z) => {
    const a = clamp(Math.floor((x + HALF) / (CH * CELL)), 0, NC - 1), b = clamp(Math.floor((z + HALF) / (CH * CELL)), 0, NC - 1);
    return chunks[a * NC + b];
  };

  // ---------- roads ----------
  const ry = 0.02;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const x = roadC(i), z = roadC(j), h = ROAD / 2;
    const ck = chunkAt(x, z);
    ck.inter.quad([x - h, ry, z + h], [x + h, ry, z + h], [x + h, ry, z - h], [x - h, ry, z - h], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], white);
    if (i < N) {
      const x0 = x + h, x1 = roadC(i + 1) - h, L = (x1 - x0) / 32;
      chunkAt((x0 + x1) / 2, z).road.quad([x0, ry, z + h], [x1, ry, z + h], [x1, ry, z - h], [x0, ry, z - h], [0, 1, 0], [1, 0, 1, L, 0, L, 0, 0], white);
    }
    if (j < N) {
      const z0 = z + h, z1 = roadC(j + 1) - h, L = (z1 - z0) / 32;
      chunkAt(x, (z0 + z1) / 2).road.quad([x - h, ry, z1], [x + h, ry, z1], [x + h, ry, z0], [x - h, ry, z0], [0, 1, 0], [0, 0, 1, 0, 1, L, 0, L], white);
    }
    // street lamps along each segment
    for (const t of [14, 40, 66]) for (const side of [-1, 1]) {
      if (i < N) { const lz = z + side * (ROAD / 2 + 0.7); if (Math.abs(lz) < HALF) chunkAt(x + t, lz).lamps.push({ x: x + t, z: lz, ry: side > 0 ? Math.PI : 0 }); }
      if (j < N) { const lx = x + side * (ROAD / 2 + 0.7); if (Math.abs(lx) < HALF) chunkAt(lx, z + t).lamps.push({ x: lx, z: z + t, ry: side > 0 ? -Math.PI / 2 : Math.PI / 2 }); }
    }
    // traffic lights at busy intersections
    const di = districtOf(clamp(i, 0, N - 1), clamp(j, 0, N - 1));
    if ((di === 'downtown' || di === 'midtown') && i > 0 && j > 0 && i < N && j < N) {
      for (const [sx, sz, rot] of [[1, 1, 0], [-1, -1, 1]]) {
        const px = x + sx * (h + 0.6), pz = z + sz * (h + 0.6), pm = ck.prop, dark = col(0x222428);
        pm.box(px - 0.1, 0.2, pz - 0.1, px + 0.1, 5.2, pz + 0.1, dark);
        const ax = rot ? -1 : 1;
        pm.box(Math.min(px, px - ax * sx * 3.2), 5, pz - 0.08, Math.max(px, px - ax * sx * 3.2), 5.16, pz + 0.08, dark);
        const hx = px - ax * sx * 3.2;
        pm.box(hx - 0.2, 4.1, pz - 0.2, hx + 0.2, 5.1, pz + 0.2, col(0x1a1a1a));
        pm.box(hx - 0.12, 4.82, pz - 0.24, hx + 0.12, 5.0, pz - 0.2, col(0xff2020));
        pm.box(hx - 0.12, 4.52, pz - 0.24, hx + 0.12, 4.7, pz - 0.2, col(0x553300));
        pm.box(hx - 0.12, 4.22, pz - 0.24, hx + 0.12, 4.4, pz - 0.2, col(0x20ff60));
      }
    }
  }

  // ---------- blocks ----------
  const addSign = (text, x, y, z, w, h, bg, fg, accent, rotY = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: TX.signTexture(text, bg, fg, accent), toneMapped: false }));
    m.position.set(x, y, z); m.rotation.y = rotY;
    chunkAt(x, z).signs = (chunkAt(x, z).signs || []); chunkAt(x, z).signs.push(m);
  };
  const building = (ck, style, x0, z0, x1, z1, base, height, tint, uo, vo, ledges = false, shell = null) => {
    if (shell) shellWalls(ck.facade[style], shell, tint, 32, 24, uo, vo); else ck.facade[style].walls(x0, base, z0, x1, base + height, z1, tint, 32, 24, uo, vo);
    ck.roof.top(x0, z0, x1, z1, base + height, col(0x8a8884, 0.8 + rng() * 0.3), 6);
    const ph = base + height, pc = tint.clone().multiplyScalar(0.72), t = 0.35, pm = ck.prop;
    pm.box(x0, ph, z0, x1, ph + 0.7, z0 + t, pc); pm.box(x0, ph, z1 - t, x1, ph + 0.7, z1, pc);
    pm.box(x0, ph, z0, x0 + t, ph + 0.7, z1, pc); pm.box(x1 - t, ph, z0, x1, ph + 0.7, z1, pc);
    if (ledges && height > 15) { // cornice band
      const ly = base + Math.floor(height / 6) * 3, e = 0.18;
      pm.box(x0 - e, ly, z0 - e, x1 + e, ly + 0.3, z1 + e, pc);
    }
  };
  const storefront = (ck, x0, z0, x1, z1, side) => {
    const pm = ck.prop, glass = col(0x1c2a38), aw = col([0xb03030, 0x2e6fb0, 0x2f8f4a, 0xc79a20, 0x7a3e9d][Math.floor(rng() * 5)]);
    if (side === 's') { pm.box(x0 + 0.6, 0.2, z1, x1 - 0.6, 3, z1 + 0.06, glass); pm.box(x0 + 0.4, 3.1, z1, x1 - 0.4, 3.3, z1 + 1.4, aw); }
    if (side === 'n') { pm.box(x0 + 0.6, 0.2, z0 - 0.06, x1 - 0.6, 3, z0, glass); pm.box(x0 + 0.4, 3.1, z0 - 1.4, x1 - 0.4, 3.3, z0, aw); }
    if (side === 'e') { pm.box(x1, 0.2, z0 + 0.6, x1 + 0.06, 3, z1 - 0.6, glass); pm.box(x1, 3.1, z0 + 0.4, x1 + 1.4, 3.3, z1 - 0.4, aw); }
    if (side === 'w') { pm.box(x0 - 0.06, 0.2, z0 + 0.6, x0, 3, z1 - 0.6, glass); pm.box(x0 - 1.4, 3.1, z0 + 0.4, x0, 3.3, z1 - 0.4, aw); }
  };
  // pitched-roof house
  const house = (ck, x0, z0, x1, z1, floors, ridgeX, front) => {
    const base = 0.21, top = base + floors * 3;
    const tint = new THREE.Color().setHSL([0.08, 0.12, 0.55, 0.33, 0, 0.6][Math.floor(rng() * 6)], 0.25 + rng() * 0.2, 0.78 + rng() * 0.12);
    const uo = Math.floor(rng() * 8) / 8;
    const rc = col([0x5a3a2a, 0x3a3d42, 0x7a2e22, 0x2e3a4a, 0x4a4a4a][Math.floor(rng() * 5)]);
    const oh = 0.45, rh = 2.2 + rng() * 0.8, R = ck.roof, gc = tint.clone().multiplyScalar(0.95);
    if (ridgeX) {
      const zm = (z0 + z1) / 2;
      R.quad([x0 - oh, top, z1 + oh], [x1 + oh, top, z1 + oh], [x1 + oh, top + rh, zm], [x0 - oh, top + rh, zm], null, [0, 0, 3, 0, 3, 1, 0, 1], rc);
      R.quad([x1 + oh, top, z0 - oh], [x0 - oh, top, z0 - oh], [x0 - oh, top + rh, zm], [x1 + oh, top + rh, zm], null, [0, 0, 3, 0, 3, 1, 0, 1], rc);
      ck.prop.tri([x0, top, z0], [x0, top, z1], [x0, top + rh, zm], gc); ck.prop.tri([x1, top, z1], [x1, top, z0], [x1, top + rh, zm], gc);
    } else {
      const xm = (x0 + x1) / 2;
      R.quad([x1 + oh, top, z1 + oh], [x1 + oh, top, z0 - oh], [xm, top + rh, z0 - oh], [xm, top + rh, z1 + oh], null, [0, 0, 3, 0, 3, 1, 0, 1], rc);
      R.quad([x0 - oh, top, z0 - oh], [x0 - oh, top, z1 + oh], [xm, top + rh, z1 + oh], [xm, top + rh, z0 - oh], null, [0, 0, 3, 0, 3, 1, 0, 1], rc);
      ck.prop.tri([x0, top, z1], [x1, top, z1], [xm, top + rh, z1], gc); ck.prop.tri([x1, top, z0], [x0, top, z0], [xm, top + rh, z0], gc);
    }
    // chimney + door
    const cxp = x0 + (x1 - x0) * (0.2 + rng() * 0.6), czp = z0 + (z1 - z0) * (0.2 + rng() * 0.6);
    ck.prop.box(cxp - 0.4, top, czp - 0.4, cxp + 0.4, top + rh + 0.8, czp + 0.4, col(0x8a4a3a));
    const door = [0x6b3a1e, 0x1e3a6b, 0x7a1e1e, 0x2a4a2a][Math.floor(rng() * 4)];
    const b = addBuilding({ x0, z0, x1, z1, base, top, roof: rh, front, kind: 'house', levels: floors, door, prop: ck.prop });
    shellWalls(ck.facade.house, b, tint, 32, 24, uo, 0);
    return b;
  };
  const tree = (ck, x, z, s = 1, collide = true) => { ck.trees.push({ x, z, s }); if (collide) addCollider(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 5); };
  const furniture = (ck, br) => { // benches, bins, hydrants on the sidewalk
    const pm = ck.prop;
    for (let k = 0; k < 3; k++) {
      const side = Math.floor(rng() * 4), t = 8 + rng() * (BLOCK - 16);
      let x, z, along;
      if (side === 0) { x = br.x0 + t; z = br.z0 + 0.9; along = 'x'; } else if (side === 1) { x = br.x0 + t; z = br.z1 - 0.9; along = 'x'; }
      else if (side === 2) { x = br.x0 + 0.9; z = br.z0 + t; along = 'z'; } else { x = br.x1 - 0.9; z = br.z0 + t; along = 'z'; }
      const r = rng();
      if (r < 0.4) { // bench
        const w = along === 'x' ? 0.9 : 0.25, d = along === 'x' ? 0.25 : 0.9;
        pm.box(x - w, 0.6, z - d, x + w, 0.7, z + d, col(0x6b4a2a)); pm.box(x - w * 0.9, 0.2, z - d * 0.9, x + w * 0.9, 0.6, z + d * 0.9, col(0x2a2a2a));
      } else if (r < 0.75) pm.box(x - 0.25, 0.2, z - 0.25, x + 0.25, 1.1, z + 0.25, col(0x2f4f3a)); // bin
      else { pm.box(x - 0.15, 0.2, z - 0.15, x + 0.15, 0.85, z + 0.15, col(0xc81e1e)); pm.box(x - 0.22, 0.6, z - 0.06, x + 0.22, 0.7, z + 0.06, col(0xc81e1e)); }
    }
  };

  const lawns = [], drives = []; // where Ultra graphics may grow grass
  for (let bi = 0; bi < N; bi++) for (let bj = 0; bj < N; bj++) {
    const br = blockRect(bi, bj), ck = chunkAt(br.cx, br.cz);
    const spec = specials.get(bi + ',' + bj);
    const dist = districtOf(bi, bj);
    ck.sw.walls(br.x0, 0, br.z0, br.x1, 0.2, br.z1, col(0x8f8d88), 8, 8);
    ck.sw.top(br.x0, br.z0, br.x1, br.z1, 0.2, white, 8);
    const ix0 = br.x0 + SW, iz0 = br.z0 + SW, ix1 = br.x1 - SW, iz1 = br.z1 - SW;

    if (!spec) {
      if (dist === 'suburb') {
        ck.grass.top(ix0, iz0, ix1, iz1, 0.205, white, 8); lawns.push([ix0, iz0, ix1, iz1, 0.205]);
        const lots = [];
        const lw = (ix1 - ix0) / 3;
        for (let k = 0; k < 3; k++) { lots.push({ x0: ix0 + k * lw, x1: ix0 + (k + 1) * lw, z0: iz1 - 18, z1: iz1, f: 's' }); lots.push({ x0: ix0 + k * lw, x1: ix0 + (k + 1) * lw, z0: iz0, z1: iz0 + 18, f: 'n' }); }
        lots.push({ x0: ix1 - 18, x1: ix1, z0: iz0 + 18, z1: iz1 - 18, f: 'e' }); lots.push({ x0: ix0, x1: ix0 + 18, z0: iz0 + 18, z1: iz1 - 18, f: 'w' });
        for (const L of lots) {
          if (rng() < 0.08) continue;
          const along = L.f === 's' || L.f === 'n';
          const w = 11.6 + rng() * 1.4, d = 9.6 + rng() * 1.4, setback = 5;
          let x0, x1, z0, z1, dx, dz, ph;
          if (along) {
            const cx = (L.x0 + L.x1) / 2 - 2; x0 = cx - w / 2; x1 = cx + w / 2;
            if (L.f === 's') { z1 = L.z1 - setback; z0 = z1 - d; } else { z0 = L.z0 + setback; z1 = z0 + d; }
            dx = x1 + 2.2; dz = L.f === 's' ? L.z1 - 2.5 : L.z0 + 2.5; ph = 0;
          } else {
            const cz = (L.z0 + L.z1) / 2 - 2; z0 = cz - w / 2; z1 = cz + w / 2;
            if (L.f === 'e') { x1 = L.x1 - setback; x0 = x1 - d; } else { x0 = L.x0 + setback; x1 = x0 + d; }
            dz = z1 + 2.2; dx = L.f === 'e' ? L.x1 - 2.5 : L.x0 + 2.5; ph = Math.PI / 2;
          }
          house(ck, x0, z0, x1, z1, rng() < 0.6 ? 1 : 2, along, L.f);
          // driveway
          if (along) { const zz0 = L.f === 's' ? z1 - 3 : L.z0 - SW, zz1 = L.f === 's' ? L.z1 + SW : z0 + 3; ck.sw.top(x1 + 0.6, zz0, x1 + 3.8, zz1, 0.215, col(0xb0aea8), 8); drives.push([x1 + 0.6, zz0, x1 + 3.8, zz1]); }
          else { const xx0 = L.f === 'e' ? x1 - 3 : L.x0 - SW, xx1 = L.f === 'e' ? L.x1 + SW : x0 + 3; ck.sw.top(xx0, z1 + 0.6, xx1, z1 + 3.8, 0.215, col(0xb0aea8), 8); drives.push([xx0, z1 + 0.6, xx1, z1 + 3.8]); }
          if (rng() < 0.35) parkingSpots.push({ x: dx, z: dz, h: ph });
        }
        tree(ck, br.cx - 5 + rng() * 10, br.cz - 5 + rng() * 10, 1 + rng() * 0.4);
        // street trees
        for (let k = 0; k < 4; k++) { const t = 10 + k * 15; tree(ck, br.x0 + t, br.z1 - 1, 0.8, true); tree(ck, br.x0 + t, br.z0 + 1, 0.8, true); }
        continue;
      }
      if (dist === 'industrial') {
        const n = rng() < 0.5 ? 1 : 2;
        for (let k = 0; k < n; k++) {
          const w = n === 1 ? 40 + rng() * 10 : 22, d = 26 + rng() * 14, h = 8 + Math.floor(rng() * 3) * 2;
          const x0 = n === 1 ? br.cx - w / 2 : ix0 + 2 + k * 28, z0 = iz0 + 2;
          building(ck, 'warehouse', x0, z0, x0 + w, z0 + d, 0.2, h, col(0xffffff, 0.85 + rng() * 0.2), 0, 0);
          addCollider(x0, z0, x0 + w, z0 + d, 0.2 + h);
          ck.prop.box(x0 + w / 2 - 3, 0.2, z0 + d, x0 + w / 2 + 3, 5, z0 + d + 0.1, col(0x6a7078));
        }
        const cc = [0xb23a2a, 0x2a6fb2, 0x2f8f4a, 0xd28a1e, 0x6b6b6b, 0x8a2fa8];
        for (let k = 0; k < 3; k++) {
          const x0 = ix0 + 2 + k * 17, z0 = iz1 - 6, st = 1 + Math.floor(rng() * 2);
          for (let s2 = 0; s2 < st; s2++) ck.prop.box(x0, 0.2 + s2 * 2.6, z0, x0 + 12, 0.2 + s2 * 2.6 + 2.6, z0 + 2.5, col(cc[Math.floor(rng() * cc.length)]), 2);
          addCollider(x0, z0, x0 + 12, z0 + 2.5, 0.2 + st * 2.6);
        }
        parkingSpots.push({ x: br.x1 - 8, z: br.cz + 6, h: 0 });
        continue;
      }
      // city blocks: downtown / midtown / mixed
      const downtown = dist === 'downtown' ? 1 : dist === 'midtown' ? 0.5 : 0.15;
      const nx = rng() < 0.35 ? 2 : rng() < 0.6 ? 3 : 1, nz = rng() < 0.35 ? 2 : rng() < 0.6 ? 3 : 1;
      const lw = (ix1 - ix0) / nx, ld = (iz1 - iz0) / nz;
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
        const lx0 = ix0 + a * lw, lz0 = iz0 + b * ld;
        if (rng() < 0.09 && (a === 0 || a === nx - 1 || b === 0 || b === nz - 1)) { parkingSpots.push({ x: lx0 + lw / 2, z: lz0 + ld / 2, h: rng() < 0.5 ? 0 : Math.PI / 2 }); continue; }
        const gap = 1.2;
        const w = Math.max(8, Math.floor((lw - gap * 2) / 4) * 4), dd = Math.max(8, Math.floor((ld - gap * 2) / 4) * 4);
        const x0 = lx0 + (lw - w) / 2, z0 = lz0 + (ld - dd) / 2, x1 = x0 + w, z1 = z0 + dd;
        let floors;
        if (dist === 'downtown') floors = 10 + Math.floor(rng() * 14) + Math.floor(rng() * rng() * 20);
        else if (dist === 'midtown') floors = 4 + Math.floor(rng() * 10);
        else floors = 2 + Math.floor(rng() * 4);
        const height = floors * 3;
        const style = dist === 'downtown' ? ['glass', 'modern', 'office', 'glass'][Math.floor(rng() * 4)] : ['brick', 'stucco', 'teal', 'office', 'brick', 'modern'][Math.floor(rng() * 6)];
        const tint = new THREE.Color(1, 1, 1).multiplyScalar(0.82 + rng() * 0.3);
        const uo = Math.floor(rng() * 8) / 8, vo = Math.floor(rng() * 8) / 8;
        building(ck, style, x0, z0, x1, z1, 0.2, height, tint, uo, vo, style !== 'glass');
        addCollider(x0, z0, x1, z1, 0.2 + height);
        if (dist !== 'downtown' && rng() < 0.55) {
          const side = z1 > iz1 - 3 ? 's' : z0 < iz0 + 3 ? 'n' : x1 > ix1 - 3 ? 'e' : x0 < ix0 + 3 ? 'w' : null;
          if (side) storefront(ck, x0, z0, x1, z1, side);
        }
        if (floors > 11 && rng() < 0.6 && w > 14 && dd > 14) {
          const ins = 4, h2 = Math.floor(floors * (0.25 + rng() * 0.35)) * 3;
          building(ck, style, x0 + ins, z0 + ins, x1 - ins, z1 - ins, 0.2 + height + 0.7, h2, tint, uo, vo);
          addCollider(x0 + ins, z0 + ins, x1 - ins, z1 - ins, 0.9 + height + h2, 0.2 + height);
          if (rng() < 0.5) { const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, top = 0.9 + height + h2; ck.prop.box(cx - 0.15, top, cz - 0.15, cx + 0.15, top + 12, cz + 0.15, col(0x999999)); }
        } else {
          const n = 1 + Math.floor(rng() * 3);
          for (let k = 0; k < n; k++) {
            const ax = x0 + 2 + rng() * (w - 5), az = z0 + 2 + rng() * (dd - 5), top = 0.2 + height;
            ck.prop.box(ax, top, az, ax + 1.5 + rng(), top + 1 + rng(), az + 1.2 + rng(), col(0xa7a9ac, 0.8 + rng() * 0.3));
          }
          if (style === 'brick' && rng() < 0.4) {
            const ax = x0 + w / 2, az = z0 + dd / 2, top = 0.2 + height;
            ck.prop.box(ax - 1.4, top, az - 1.4, ax - 1.2, top + 2.5, az - 1.2, col(0x4a3a2a)); ck.prop.box(ax + 1.2, top, az + 1.2, ax + 1.4, top + 2.5, az + 1.4, col(0x4a3a2a));
            ck.prop.box(ax - 1.5, top + 2.5, az - 1.5, ax + 1.5, top + 5.5, az + 1.5, col(0x6b4f35));
          }
        }
      }
      furniture(ck, br);
      continue;
    }

    // ----- special blocks -----
    const S = SPEC[spec.type] || {};
    const cx = br.cx, front = iz1 - (S.setback || 6);
    const marker = (x, z) => ({ x, y: 0.2, z });
    const sb = (w, d, h, style, tint, shell = null) => {
      const x0 = cx - w / 2, x1 = cx + w / 2, z0 = front - d, z1 = front;
      const b = shell && addBuilding({ x0, z0, x1, z1, base: 0.2, top: 0.2 + h, roof: 0.7, front: 's', lh: 3.6, doorW: 2.2, doorH: 2.5, door: 0x2a3a48, prop: ck.prop, ...shell });
      building(ck, style, x0, z0, x1, z1, 0.2, h, tint, 0, 0, true, b);
      if (!b) addCollider(x0, z0, x1, z1, 0.2 + h);
      return b;
    };
    const door = (w, h) => ck.prop.box(cx - w / 2, 0.2, front, cx + w / 2, 0.2 + h, front + 0.15, col(0x1c1f24));
    const frame = (b) => { // door frame around a real doorway
      const c = col(0x1c1f24), h = b.doorW / 2, y = 0.2 + b.doorH;
      ck.prop.box(cx - h - 0.15, 0.2, front, cx - h, y + 0.15, front + 0.12, c); ck.prop.box(cx + h, 0.2, front, cx + h + 0.15, y + 0.15, front + 0.12, c); ck.prop.box(cx - h, y, front, cx + h, y + 0.15, front + 0.12, c);
    };
    const standard = () => {
      const open = SHOPS[spec.type] ? { kind: spec.type } : spec.type === 'safehouse' ? { kind: 'den', lh: 3.4, door: 0x4a2a18, doorW: 1.5 } : null;
      const b = sb(S.w, S.d, S.h, S.style, col(S.tint || 0xffffff), open);
      if (b) frame(b); else door(S.bigDoor ? 8 : 3, S.bigDoor ? 5 : 3);
      if (S.windows) { ck.prop.box(cx - S.w / 2 + 2, 0.2, front, cx - 2.5, 2.6, front + 0.12, col(0x9fc6e0)); ck.prop.box(cx + 2.5, 0.2, front, cx + S.w / 2 - 2, 2.6, front + 0.12, col(0x9fc6e0)); }
      const txt = spec.name || S.sign;
      if (txt) addSign(txt, cx, S.h - 1.4, front + (S.bigDoor ? 0.2 : 0.08), Math.min(S.w - 2, 4 + txt.length * 0.75), 1.8, S.bg, S.fg, S.acc);
      return b;
    };
    const shopAt = () => { const b = standard(); return { ...marker(cx, front + 2), counter: b.counter }; }; // outside spot for GPS, counter for shopping
    switch (spec.type) {
      case 'bank': {
        sb(40, 26, 21, 'office', col(0xfff1d8));
        for (let k = 0; k < 6; k++) {
          const x = cx - 15 + k * 6;
          ck.prop.box(x - 0.6, 0.8, front + 2.2, x + 0.6, 12.6, front + 3.4, col(0xece6d6));
          addCollider(x - 0.6, front + 2.2, x + 0.6, front + 3.4, 12.6);
        }
        ck.prop.box(cx - 19, 12.6, front, cx + 19, 15, front + 4.2, col(0xe2dccb));
        ck.prop.box(cx - 17, 0.2, front, cx + 17, 0.5, front + 5.5, col(0xd6d0c2));
        ck.prop.box(cx - 17, 0.5, front, cx + 17, 0.8, front + 4.2, col(0xdcd6c8));
        door(6, 5);
        addSign(spec.name, cx, 13.8, front + 4.22, 24, 2.2, '#f2ead8', '#5a4320', '#b8933f');
        poi.banks.push({ name: spec.name, pos: marker(cx, front + 1.4), block: br });
        break;
      }
      case 'police': {
        sb(36, 24, 13, 'office', col(0xdfe6ef));
        ck.prop.box(cx - 18.05, 9, front - 0.05, cx + 18.05, 10.2, front + 0.05, col(0x1d3f8f));
        door(5, 3.5);
        addSign(spec.name, cx, 11.6, front + 0.08, 12, 2, '#1d3f8f', '#ffffff', '#ffffff');
        poi.police.push({ pos: marker(cx, front + 2), spawn: marker(cx, br.z1 - 2), name: spec.name });
        parkingSpots.push({ x: cx - 24, z: front - 4, h: 0, police: true }); parkingSpots.push({ x: cx + 24, z: front - 4, h: 0, police: true });
        break;
      }
      case 'hospital': standard(); poi.hospitals.push({ pos: marker(cx, front + 2), spawn: marker(cx, br.z1 - 2) }); break;
      case 'gunshop': poi.gunshops.push(shopAt()); parkingSpots.push({ x: cx + 16, z: front - 4, h: 0 }); break;
      case 'hardware': poi.hardware.push(shopAt()); break;
      case 'store': { const p = shopAt(); poi.stores.push({ pos: p, counter: p.counter, block: br }); } parkingSpots.push({ x: cx - 17, z: front - 3, h: 0 }); break;
      case 'burger': poi.burgers.push(shopAt()); parkingSpots.push({ x: cx + 17, z: front - 3, h: 0 }); break;
      case 'clothing': poi.clothing.push(shopAt()); break;
      case 'spray': standard(); poi.sprays.push(marker(cx, front + 4)); break;
      case 'garage': standard(); poi.garage = marker(cx, front + 5); break;
      case 'safehouse': standard(); poi.safehouse = marker(cx, front + 2.5);
        poi.properties.push({ name: 'The Den', price: 0, pos: marker(cx + 6, front + 2.5), garage: { x: cx - 8, z: front + 4, h: Math.PI / 2 }, starter: true });
        break;
      case 'dealer': {
        const at = shopAt();
        // showroom lot paving
        ck.sw.top(cx - 22, front, cx + 22, front + 18, 0.215, col(0xd8d8d8), 4);
        poi.dealer = { pos: at, show: [-14, -5, 5, 14].map((dx) => ({ x: cx + dx, z: front + 10, h: Math.PI })), exit: { x: cx, z: br.z1 + ROAD / 2 - LANE, h: -Math.PI / 2 } };
        break;
      }
      case 'jewelry': poi.jewelry = shopAt(); break;
      case 'casino': standard(); poi.casino = marker(cx, front + 2); break;
      case 'business': {
        sb(24, 18, 9, spec.name.includes('Nightclub') ? 'glass' : spec.name.includes('Warehouse') ? 'warehouse' : 'teal', col(0xffffff));
        door(spec.name.includes('Car Wash') ? 8 : 3, spec.name.includes('Car Wash') ? 4.5 : 3);
        addSign(spec.name.toUpperCase(), cx, 7.4, front + 0.08, 14, 1.8, '#0b0b12', '#7dff8a', '#7dff8a');
        poi.businesses.push({ name: spec.name, price: spec.price, income: spec.income, pos: marker(cx + 7, front + 2.5) });
        break;
      }
      case 'racemeet': {
        ck.sw.top(ix0, iz0, ix1, iz1, 0.215, col(0x55575c), 4);
        addSign('MIDNIGHT RUNNERS', br.cx, 4, iz1 - 1, 12, 1.8, '#111111', '#ff9a2a', '#ff9a2a');
        ck.prop.box(br.cx - 6, 0.2, iz1 - 1.2, br.cx - 5.8, 4.8, iz1 - 1, col(0x222222)); ck.prop.box(br.cx + 5.8, 0.2, iz1 - 1.2, br.cx + 6, 4.8, iz1 - 1, col(0x222222));
        poi.racemeet = { x: br.cx, y: 0.2, z: br.z1 - 2, i: bi, j: bj };
        break;
      }
      case 'hangout': {
        const g = GANGS[spec.gang];
        sb(20, 16, 7, 'brick', col(g.color).lerp(white, 0.6));
        door(3, 3);
        addSign(g.name.toUpperCase(), cx, 5.6, front + 0.08, 10, 1.8, '#111111', g.css, g.css);
        poi.hangouts[spec.gang] = marker(cx, front + 2.5);
        break;
      }
      case 'property': {
        const pos = marker(cx + 7, front + 2.5);
        if (spec.kind === 'tower') {
          frame(sb(30, 30, 96, 'glass', col(0xe8f0ff), { kind: 'tower', lh: 4, tower: 92.2, doorW: 2.6 }));
          addSign('SKYLINE TOWER', cx, 7, front + 0.08, 14, 2, '#0a0f1a', '#d8e6ff', '#7fa8ff');
        } else if (spec.kind === 'villa') {
          ck.grass.top(ix0, iz0, ix1, iz1, 0.205, white, 8); lawns.push([ix0, iz0, ix1, iz1, 0.205]);
          const b = sb(26, 16, 7, 'modern', col(0xffffff), { kind: 'villa', lh: 3.4, levels: 2, doorW: 1.5, door: 0x3a2a20 });
          ck.prop.box(cx - 10, 7.2, front - 14, cx + 10, 10.2, front - 4, col(0xf4f4f4));
          { // pool beside the house, inside the lot (the stone edge keeps people and cars out)
            const x0 = cx + 15, x1 = ix1 - 1.5, z0 = front - 15, z1 = front - 1, e = 0.5, stone = col(0xd8d2c4);
            ck.prop.box(x0, 0.2, z0, x1, 0.55, z0 + e, stone); ck.prop.box(x0, 0.2, z1 - e, x1, 0.55, z1, stone);
            ck.prop.box(x0, 0.2, z0, x0 + e, 0.55, z1, stone); ck.prop.box(x1 - e, 0.2, z0, x1, 0.55, z1, stone);
            ck.prop.box(x0 + e, 0.2, z0 + e, x1 - e, 0.42, z1 - e, col(0x3f9fd0));
            addCollider(x0, z0, x1, z1, 0.6).wall = true;
          }
          frame(b);
          for (let k = 0; k < 4; k++) tree(ck, cx - 24 + k * 16, iz0 + 4, 1.1);
        } else {
          ck.grass.top(ix0, iz0, ix1, iz1, 0.205, white, 8); lawns.push([ix0, iz0, ix1, iz1, 0.205]);
          house(ck, cx - 7, front - 10, cx + 7, front, 2, true, 's');
          for (let k = 0; k < 3; k++) tree(ck, cx - 18 + k * 18, iz0 + 6, 1.1);
        }
        poi.properties.push({ name: spec.name, price: spec.price, pos, garage: { x: cx - 14, z: front + 4, h: Math.PI / 2 } });
        break;
      }
      case 'park': case 'plaza': {
        ck.grass.top(ix0, iz0, ix1, iz1, 0.21, white, 8); lawns.push([ix0, iz0, ix1, iz1, 0.21]);
        if (spec.type === 'plaza') {
          const s = 6, c2 = col(0xd9d4c8), pm = ck.prop, z = br.cz;
          pm.box(cx - s, 0.2, z - s, cx + s, 0.9, z - s + 0.6, c2); pm.box(cx - s, 0.2, z + s - 0.6, cx + s, 0.9, z + s, c2);
          pm.box(cx - s, 0.2, z - s, cx - s + 0.6, 0.9, z + s, c2); pm.box(cx + s - 0.6, 0.2, z - s, cx + s, 0.9, z + s, c2);
          pm.box(cx - 1.2, 0.2, z - 1.2, cx + 1.2, 3, z + 1.2, c2);
          pm.box(cx - 0.5, 3, z - 0.5, cx + 0.5, 5.5, z + 0.5, col(0x8a7a52));
          pm.box(cx - s + 0.6, 0.2, z - s + 0.6, cx + s - 0.6, 0.65, z + s - 0.6, col(0x3f86b8));
          addCollider(cx - s, z - s, cx + s, z + s, 1.0);
          addCollider(cx - 1.2, z - 1.2, cx + 1.2, z + 1.2, 5.5);
        }
        const n = spec.type === 'plaza' ? 10 : 18;
        for (let k = 0; k < n; k++) {
          const x = ix0 + 3 + rng() * (ix1 - ix0 - 6), z = iz0 + 3 + rng() * (iz1 - iz0 - 6);
          if (spec.type === 'plaza' && Math.abs(x - cx) < 9 && Math.abs(z - br.cz) < 9) continue;
          tree(ck, x, z, 0.8 + rng() * 0.6);
        }
        poi.parks.push({ x: br.cx, y: 0.2, z: br.cz, i: bi, j: bj });
        break;
      }
    }
  }
  poi.parkMeet = poi.parks.find((p) => p.i === 8 && p.j === 13);
  poi.parkMarco = poi.parks.find((p) => p.i === 19 && p.j === 8);
  poi.police.sort((a, b) => Math.hypot(a.pos.x, a.pos.z) - Math.hypot(b.pos.x, b.pos.z));

  // ---------- docks / container yard on the east beach ----------
  {
    const ck = chunkAt(HALF + 30, 60), cc = [0xb23a2a, 0x2a6fb2, 0x2f8f4a, 0xd28a1e, 0x6b6b6b, 0x8a2fa8];
    for (const zr of [22, 28.5, 91, 97.5]) for (let k = 0; k < 4; k++) {
      const x0 = HALF + 14 + k * 13.5, stack = 1 + Math.floor(rng() * 2);
      for (let s = 0; s < stack; s++) ck.prop.box(x0, s * 2.6, zr, x0 + 12, s * 2.6 + 2.6, zr + 2.5, col(cc[Math.floor(rng() * cc.length)]), 2);
      addCollider(x0, zr, x0 + 12, zr + 2.5, stack * 2.6);
    }
    ck.prop.box(HALF + 60, 0, 52, HALF + 62, 30, 54, col(0xe0a020)); ck.prop.box(HALF + 60, 0, 66, HALF + 62, 30, 68, col(0xe0a020));
    ck.prop.box(HALF + 40, 30, 52, HALF + 75, 32, 68, col(0xe0a020));
    addCollider(HALF + 60, 52, HALF + 62, 54, 30); addCollider(HALF + 60, 66, HALF + 62, 68, 30);
    poi.docks = { x: HALF + 40, y: 0, z: 60 };
  }
  // palms along the beach
  for (let t = -LAND + 20; t < LAND - 20; t += 22 + rng() * 14) {
    for (const [x, z] of [[t, HALF + 30 + rng() * 30], [t, -HALF - 30 - rng() * 30], [HALF + 30 + rng() * 30, t], [-HALF - 30 - rng() * 30, t]]) {
      if (x > HALF + 5 && z > 10 && z < 110) continue; // keep docks clear
      chunkAt(x, z).palms.push({ x, z, s: 0.9 + rng() * 0.4 });
    }
  }

  // ground, water and the countryside are built by terrain.js (buildCountry)

  // ---------- shared instanced geometry ----------
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x2d3034, roughness: 0.5, metalness: 0.6 });
  const lampHeadMat = new THREE.MeshStandardMaterial({ color: 0xfff2d0, emissive: 0xffd590, emissiveIntensity: 0 });
  const poolMat = new THREE.MeshBasicMaterial({ map: TX.radialTexture(), color: 0xffc77a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const poleG = new THREE.CylinderGeometry(0.09, 0.12, 7, 6); poleG.translate(0, 3.5, 0);
  const armG = new THREE.CylinderGeometry(0.05, 0.05, 2, 5); armG.rotateX(Math.PI / 2); armG.translate(0, 6.9, 1);
  const lampG = mergeColored([{ geo: poleG, color: 0xffffff }, { geo: armG, color: 0xffffff }]);
  const headG = new THREE.CylinderGeometry(0.15, 0.32, 0.18, 10); headG.translate(0, 6.8, 1.9);
  const poolG = new THREE.PlaneGeometry(15, 15); poolG.rotateX(-Math.PI / 2);
  lampMat.vertexColors = true;
  // round trees: trunk + clustered canopy
  const trunkG = new THREE.CylinderGeometry(0.16, 0.26, 2.8, 7); trunkG.translate(0, 1.4, 0);
  const treeG = mergeColored([
    { geo: trunkG, color: 0x5a3f2a },
    { geo: new THREE.IcosahedronGeometry(1.7, 1), color: 0x4f8a3a, pos: [0, 3.9, 0] },
    { geo: new THREE.IcosahedronGeometry(1.3, 1), color: 0x5c9a42, pos: [0.9, 3.4, 0.5] },
    { geo: new THREE.IcosahedronGeometry(1.25, 1), color: 0x467d34, pos: [-0.8, 3.5, -0.6] },
    { geo: new THREE.IcosahedronGeometry(1.1, 1), color: 0x548f3c, pos: [0.1, 4.9, -0.2] },
  ]);
  const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  // palm: curved trunk + fronds
  const palmParts = [];
  for (let k = 0; k < 6; k++) { const g = new THREE.CylinderGeometry(0.17 - k * 0.012, 0.2 - k * 0.012, 1.3, 7); palmParts.push({ geo: g, color: k % 2 ? 0x8a6a48 : 0x7a5c3c, pos: [k * k * 0.03, 0.65 + k * 1.2, 0], rot: [0, 0, -k * 0.04] }); }
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2, g = new THREE.BoxGeometry(0.5, 0.06, 3.2); g.translate(0, 0, 1.6); g.rotateX(0.45); g.rotateY(a);
    palmParts.push({ geo: g, color: k % 2 ? 0x3f8a3a : 0x4c9a40, pos: [0.75, 7.3, 0] });
  }
  const palmG = mergeColored(palmParts);

  // ---------- assemble chunks ----------
  const tc = new THREE.Color(), lampFar = (() => { const g = new THREE.CylinderGeometry(0.09, 0.12, 7, 3, 1, true); g.translate(0, 3.5, 0); return mergeColored([{ geo: g, color: 0xffffff }, { geo: armG, color: 0xffffff }]); })();
  const treeFar = mergeColored([{ geo: (() => { const g = new THREE.CylinderGeometry(0.16, 0.26, 2.8, 3, 1, true); g.translate(0, 1.4, 0); return g; })(), color: 0x5a3f2a },
    { geo: (() => { const g = new THREE.IcosahedronGeometry(1.95, 0); g.scale(1.2, 1, 1.05); return g; })(), color: 0x4f8a3a, pos: [0.05, 3.85, 0] }, { geo: new THREE.IcosahedronGeometry(1.15, 0), color: 0x548f3c, pos: [0.1, 4.9, -0.2] }]);
  const palmFarParts = [{ geo: new THREE.CylinderGeometry(0.12, 0.2, 7.4, 3, 1, true), color: 0x82633f, pos: [0.35, 3.65, 0], rot: [0, 0, -0.1] }];
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2, g = new THREE.PlaneGeometry(0.5, 3.2); g.rotateX(-Math.PI / 2); g.translate(0, 0, 1.6); g.rotateX(0.45); g.rotateY(a); const back = g.clone(); back.index.array.reverse(); palmFarParts.push({ geo: g, color: k % 2 ? 0x3f8a3a : 0x4c9a40, pos: [0.75, 7.3, 0] }, { geo: back, color: k % 2 ? 0x3f8a3a : 0x4c9a40, pos: [0.75, 7.3, 0] }); }
  initScatter(scene);
  scatterType('lamp', lampG, lampMat, { far: lampFar, cast: 'always', max: 420 }); scatterType('lampHead', headG, lampHeadMat, { max: 420 });
  scatterType('pool', poolG, poolMat, { order: 2, max: 420, visible: () => G.night > 0.05 }); // light pools only matter at night
  scatterType('tree', treeG, treeMat, { far: treeFar, cast: 'always', max: 480 }); scatterType('palm', palmG, treeMat, { far: mergeColored(palmFarParts), cast: 'always', max: 480 });
  for (const ck of chunks) {
    const g = new THREE.Group(), det = new THREE.Group();
    for (const s of styleNames) if (!ck.facade[s].empty) g.add(ck.facade[s].mesh(facadeMats[s]));
    if (!ck.roof.empty) g.add(ck.roof.mesh(roofMat, true, true));
    if (!ck.prop.empty) g.add(ck.prop.finish(propMat));
    if (!ck.sw.empty) g.add(ck.sw.mesh(swMat, false, true));
    if (!ck.grass.empty) g.add(ck.grass.mesh(grassMat, false, true));
    if (!ck.road.empty) g.add(ck.road.mesh(roadMat, false, true));
    if (!ck.inter.empty) g.add(ck.inter.mesh(interMat, false, true));
    for (const s of ck.signs || []) det.add(s);
    // lamps, trees and palms: small cells drawn by scatter.js
    const by = new Map(), at = (o) => { const i = Math.floor(o.x / 80), j = Math.floor(o.z / 80), k = 'c' + i + ',' + j; if (!by.has(k)) by.set(k, { x: i * 80, z: j * 80, L: { lamp: [], lampHead: [], pool: [], tree: [], palm: [] } }); return by.get(k).L; };
    for (const l of ck.lamps) { const L = at(l), it = { x: l.x, y: 0.2, z: l.z, ry: l.ry }; L.lamp.push(it); L.lampHead.push(it); L.pool.push({ x: l.x + Math.sin(l.ry) * 1.9, y: 0.24, z: l.z + Math.cos(l.ry) * 1.9 }); }
    for (const t of ck.trees) { tc.setHSL(0.22 + rng() * 0.08, 0.5, 0.75 + rng() * 0.35); at(t).tree.push({ x: t.x, y: 0.2, z: t.z, s: t.s, sy: 0.9 + rng() * 0.3, ry: rng() * 6, tint: [tc.r, tc.g, tc.b] }); }
    for (const t of ck.palms) at(t).palm.push({ x: t.x, y: 0, z: t.z, s: t.s, ry: rng() * 6 });
    for (const [k, c] of by) addCell(k + ':' + ck.a + ',' + ck.b, c.x, c.z, 80, c.L);
    scene.add(g, det);
    ck.group = g; ck.detail = det;
    // drop builders to free memory
    ck.facade = ck.roof = ck.prop = ck.sw = ck.grass = ck.road = ck.inter = null;
  }

  G.world = { poi, parkingSpots, chunks, windowMats: Object.values(facadeMats), lampHeadMat, poolMat,
    lawns, drives, mats: { facadeMats, roofMat, propMat, swMat, grassMat, roadMat, interMat, treeMat, treeG, palmG, lampG, lampMat, headG } };
  buildCountry(scene);
  updateTerrain({ x: 0, z: 0 }, 520, true);
  return G.world;
}

// Show only chunks within view distance; small details only up close.
export function updateWorld(cam, far, first = false) {
  const r = (CH * CELL) * 0.75;
  for (const ck of G.world.chunks) {
    const d = Math.hypot(ck.cx - cam.x, ck.cz - cam.z);
    ck.group.visible = d - r < far;
    ck.detail.visible = d - r < Math.min(far, 330);
  }
  updateTerrain(cam, far, first);
  updateScatter(cam, far);
}

// Pre-rendered top-down map image used by the minimap and the full map.
export function renderMapImage(size = 2048) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d');
  const S = size / (LAND * 2 + 40), o = LAND + 20;
  const tx = (v) => (v + o) * S;
  x.fillStyle = '#c9b98e'; x.fillRect(tx(-LAND), tx(-LAND), LAND * 2 * S, LAND * 2 * S);
  x.fillStyle = '#4a4d52'; x.fillRect(tx(-HALF - ROAD / 2), tx(-HALF - ROAD / 2), (HALF * 2 + ROAD) * S, (HALF * 2 + ROAD) * S);
  const parks = new Set(SPECIAL_LIST.filter((s) => s[2] === 'park' || s[2] === 'plaza').map((s) => s[0] + ',' + s[1]));
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const b = blockRect(i, j), d = districtOf(i, j);
    x.fillStyle = parks.has(i + ',' + j) ? '#4f7f3d' : d === 'suburb' ? '#3c4a38' : d === 'industrial' ? '#3a3a40' : '#2b2e33';
    x.fillRect(tx(b.x0), tx(b.z0), BLOCK * S, BLOCK * S);
  }
  // gang territory tint
  for (const k in GANGS) {
    const g = GANGS[k], r = g.rect, a = blockRect(r[0], r[1]), b = blockRect(r[2], r[3]);
    x.fillStyle = g.css + '33'; x.fillRect(tx(a.x0), tx(a.z0), (b.x1 - a.x0) * S, (b.z1 - a.z0) * S);
    x.strokeStyle = g.css; x.lineWidth = 2; x.setLineDash([6, 4]); x.strokeRect(tx(a.x0), tx(a.z0), (b.x1 - a.x0) * S, (b.z1 - a.z0) * S); x.setLineDash([]);
  }
  x.fillStyle = 'rgba(78,80,86,0.95)';
  for (const cc of colliders) {
    if (cc.x1 - cc.x0 > 200 || cc.z1 - cc.z0 > 200 || cc.x1 - cc.x0 < 1 || cc.wall || cc.cars || !inCity(cc.x0, cc.z0)) continue;
    x.fillRect(tx(cc.x0), tx(cc.z0), Math.max(1, (cc.x1 - cc.x0) * S), Math.max(1, (cc.z1 - cc.z0) * S));
  }
  return { canvas: c, scale: S, offset: o };
}
