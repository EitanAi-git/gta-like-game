// City generation, static colliders, ground height and the road navigation graph.
import * as THREE from 'three';
import { G } from './state.js';
import { mulberry32, clamp } from './util.js';
import * as TX from './textures.js';

export const N = 9, CELL = 80, ROAD = 16, BLOCK = 64, SW = 4, HALF = (N * CELL) / 2, LANE = 3.8;
export const LAND = HALF + 72; // edge of the beach
export const roadC = (i) => -HALF + i * CELL;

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
export function groundHeight(x, z) { return blockAt(x, z) ? 0.2 : 0; }
export function nearestNode(x, z) {
  return { i: clamp(Math.round((x + HALF) / CELL), 0, N), j: clamp(Math.round((z + HALF) / CELL), 0, N) };
}
export const nodePos = (n) => ({ x: roadC(n.i), z: roadC(n.j) });
export function neighbors(n) {
  const out = [];
  if (n.i > 0) out.push({ i: n.i - 1, j: n.j });
  if (n.i < N) out.push({ i: n.i + 1, j: n.j });
  if (n.j > 0) out.push({ i: n.i, j: n.j - 1 });
  if (n.j < N) out.push({ i: n.i, j: n.j + 1 });
  return out;
}
// BFS on the road grid (uniform edge cost). Returns list of nodes from a to b.
export function findPath(a, b) {
  const W = N + 1, idx = (n) => n.i * W + n.j;
  const prev = new Int32Array(W * W).fill(-2);
  const q = [a]; prev[idx(a)] = -1;
  while (q.length) {
    const n = q.shift();
    if (n.i === b.i && n.j === b.j) break;
    for (const m of neighbors(n)) if (prev[idx(m)] === -2) { prev[idx(m)] = idx(n); q.push(m); }
  }
  const path = [];
  let k = idx(b);
  if (prev[k] === -2) return [a];
  while (k !== -1) { path.push({ i: Math.floor(k / W), j: k % W }); k = prev[k]; }
  return path.reverse();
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
export function collideCircle(pos, r, y = 0) {
  let hit = null;
  for (const c of queryColliders(pos.x, pos.z, r)) {
    if (y > c.y1 - 0.05 || y + 1.8 < c.y0) continue;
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
  return hit;
}
// Nearest building hit along a 3D ray; returns distance or maxT.
export function rayBuildings(o, d, maxT) {
  let best = maxT;
  const ex = o.x + d.x * maxT, ez = o.z + d.z * maxT;
  const minX = Math.min(o.x, ex), maxX = Math.max(o.x, ex), minZ = Math.min(o.z, ez), maxZ = Math.max(o.z, ez);
  const ix = 1 / (d.x || 1e-9), iy = 1 / (d.y || 1e-9), iz = 1 / (d.z || 1e-9);
  for (const c of colliders) {
    if (c.x1 < minX || c.x0 > maxX || c.z1 < minZ || c.z0 > maxZ) continue;
    let t1 = (c.x0 - o.x) * ix, t2 = (c.x1 - o.x) * ix;
    let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
    t1 = (c.y0 - o.y) * iy; t2 = (c.y1 - o.y) * iy;
    tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
    t1 = (c.z0 - o.z) * iz; t2 = (c.z1 - o.z) * iz;
    tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
    if (tmax >= Math.max(tmin, 0) && tmin < best) best = Math.max(tmin, 0);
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

// Random point on a traffic lane between minD and maxD from (px,pz).
export function randomLaneSpot(px, pz, minD, maxD, tries = 40) {
  for (let k = 0; k < tries; k++) {
    const a = { i: Math.floor(Math.random() * (N + 1)), j: Math.floor(Math.random() * (N + 1)) };
    const nb = neighbors(a); const b = nb[Math.floor(Math.random() * nb.length)];
    const dx = Math.sign(b.i - a.i), dz = Math.sign(b.j - a.j);
    const t = 14 + Math.random() * (CELL - 28);
    const x = roadC(a.i) + dx * t - dz * LANE, z = roadC(a.j) + dz * t + dx * LANE;
    const d = Math.hypot(x - px, z - pz);
    if (d >= minD && d <= maxD) return { x, z, h: Math.atan2(dx, dz), a, b };
  }
  return null;
}

// ---------- mesh builder for merged static geometry ----------
class MB {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; }
  quad(a, b, c, d, n, uv, col) {
    const v = [a, b, c, a, c, d], ui = [0, 1, 2, 0, 2, 3];
    for (let k = 0; k < 6; k++) {
      this.p.push(v[k][0], v[k][1], v[k][2]);
      this.n.push(n[0], n[1], n[2]);
      this.uv.push(uv[ui[k] * 2], uv[ui[k] * 2 + 1]);
      this.c.push(col.r, col.g, col.b);
    }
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

const SPECIAL = {
  '5,3': { type: 'bank', name: 'HARBOR NATIONAL BANK' },
  '1,6': { type: 'bank', name: 'PACIFIC SAVINGS & LOAN' },
  '3,5': { type: 'police' },
  '6,6': { type: 'hospital' },
  '2,2': { type: 'gunshop' },
  '7,2': { type: 'store' }, '1,1': { type: 'store' }, '6,8': { type: 'store' }, '4,7': { type: 'store' },
  '5,7': { type: 'spray' },
  '2,6': { type: 'safehouse' },
  '8,1': { type: 'garage' },
  '4,4': { type: 'plaza' },
  '2,4': { type: 'park' }, '6,1': { type: 'park' }, '7,5': { type: 'park' }, '0,8': { type: 'park' }, '3,8': { type: 'park' },
};

export function buildWorld(scene) {
  const rng = mulberry32(1337);
  const col = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k);
  const white = new THREE.Color(1, 1, 1);
  const poi = { banks: [], stores: [], gunshop: null, hospital: null, police: null, spray: null, safehouse: null, garage: null, docks: null };
  const parkingSpots = [];
  const trees = [];
  const lamps = [];
  const marker = (x, z) => ({ x, y: 0.2, z });

  // materials
  const styleNames = TX.FACADE_STYLES;
  const facadeMats = {}, facadeMB = {};
  styleNames.forEach((s, k) => {
    const t = TX.facadeTextures(s, 100 + k * 17);
    const glass = s === 'glass';
    facadeMats[s] = new THREE.MeshStandardMaterial({
      map: t.map, emissiveMap: t.emissive, emissive: 0xffffff, emissiveIntensity: 0,
      vertexColors: true, roughness: glass ? 0.25 : 0.85, metalness: glass ? 0.45 : 0.05,
    });
    facadeMB[s] = new MB();
  });
  const roofMB = new MB(), propMB = new MB(), swMB = new MB(), grassMB = new MB(), roadMB = new MB(), interMB = new MB();
  const roofMat = new THREE.MeshStandardMaterial({ map: TX.roofTexture(), vertexColors: true, roughness: 0.95 });
  const propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.1 });
  const swMat = new THREE.MeshStandardMaterial({ map: TX.sidewalkTexture(), vertexColors: true, roughness: 0.9 });
  const grassMat = new THREE.MeshStandardMaterial({ map: TX.grassTexture(), vertexColors: true, roughness: 1 });
  const roadMat = new THREE.MeshStandardMaterial({ map: TX.roadTexture(), roughness: 0.88 });
  const interMat = new THREE.MeshStandardMaterial({ map: TX.intersectionTexture(), roughness: 0.88 });

  // ---------- roads ----------
  const ry = 0.02;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const x = roadC(i), z = roadC(j), h = ROAD / 2;
    interMB.quad([x - h, ry, z + h], [x + h, ry, z + h], [x + h, ry, z - h], [x - h, ry, z - h], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], white);
    if (i < N) { // road along +x
      const x0 = x + h, x1 = roadC(i + 1) - h, L = (x1 - x0) / 32;
      roadMB.quad([x0, ry, z + h], [x1, ry, z + h], [x1, ry, z - h], [x0, ry, z - h], [0, 1, 0], [1, 0, 1, L, 0, L, 0, 0], white);
    }
    if (j < N) { // road along +z
      const z0 = z + h, z1 = roadC(j + 1) - h, L = (z1 - z0) / 32;
      roadMB.quad([x - h, ry, z1], [x + h, ry, z1], [x + h, ry, z0], [x - h, ry, z0], [0, 1, 0], [0, 0, 1, 0, 1, L, 0, L], white);
    }
  }
  // street lamps along every road segment
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    for (const t of [14, 40, 66]) {
      for (const side of [-1, 1]) {
        if (i < N) { const z = roadC(j) + side * (ROAD / 2 + 0.7); if (Math.abs(z) < HALF) lamps.push({ x: roadC(i) + t, z, ry: side > 0 ? Math.PI : 0 }); }
        if (j < N) { const x = roadC(i) + side * (ROAD / 2 + 0.7); if (Math.abs(x) < HALF) lamps.push({ x, z: roadC(j) + t, ry: side > 0 ? -Math.PI / 2 : Math.PI / 2 }); }
      }
    }
  }

  // ---------- blocks ----------
  const signs = [];
  const addSign = (text, x, y, z, w, h, bg, fg, accent, rotY = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: TX.signTexture(text, bg, fg, accent), toneMapped: false }));
    m.position.set(x, y, z); m.rotation.y = rotY; scene.add(m); signs.push(m);
  };
  const building = (style, x0, z0, x1, z1, base, height, tint, uo, vo) => {
    facadeMB[style].walls(x0, base, z0, x1, base + height, z1, tint, 32, 24, uo, vo);
    roofMB.top(x0, z0, x1, z1, base + height, col(0x8a8884, 0.8 + rng() * 0.3), 6);
    // parapet
    const ph = base + height, pc = tint.clone().multiplyScalar(0.7), t = 0.35;
    propMB.box(x0, ph, z0, x1, ph + 0.7, z0 + t, pc); propMB.box(x0, ph, z1 - t, x1, ph + 0.7, z1, pc);
    propMB.box(x0, ph, z0, x0 + t, ph + 0.7, z1, pc); propMB.box(x1 - t, ph, z0, x1, ph + 0.7, z1, pc);
  };
  const tintFor = (style) => {
    const b = 0.82 + rng() * 0.3;
    const c = new THREE.Color(1, 1, 1).multiplyScalar(b);
    if (style !== 'glass') c.offsetHSL(0, 0, 0);
    return c;
  };

  for (let bi = 0; bi < N; bi++) for (let bj = 0; bj < N; bj++) {
    const br = blockRect(bi, bj);
    const spec = SPECIAL[bi + ',' + bj];
    // sidewalk slab with curb
    swMB.walls(br.x0, 0, br.z0, br.x1, 0.2, br.z1, col(0x8f8d88), 8, 8);
    swMB.top(br.x0, br.z0, br.x1, br.z1, 0.2, white, 8);
    const ix0 = br.x0 + SW, iz0 = br.z0 + SW, ix1 = br.x1 - SW, iz1 = br.z1 - SW;

    if (!spec) {
      const d = Math.hypot(br.cx, br.cz);
      const downtown = clamp(1 - d / 270, 0, 1);
      const nx = rng() < 0.35 ? 2 : rng() < 0.6 ? 3 : 1, nz = rng() < 0.35 ? 2 : rng() < 0.6 ? 3 : 1;
      const lw = (ix1 - ix0) / nx, ld = (iz1 - iz0) / nz;
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
        const lx0 = ix0 + a * lw, lz0 = iz0 + b * ld;
        if (rng() < 0.1 && (a === 0 || a === nx - 1 || b === 0 || b === nz - 1)) {
          parkingSpots.push({ x: lx0 + lw / 2, z: lz0 + ld / 2, h: rng() < 0.5 ? 0 : Math.PI / 2 });
          continue;
        }
        const gap = 1.2;
        const w = Math.max(8, Math.floor((lw - gap * 2) / 4) * 4), dd = Math.max(8, Math.floor((ld - gap * 2) / 4) * 4);
        const x0 = lx0 + (lw - w) / 2, z0 = lz0 + (ld - dd) / 2, x1 = x0 + w, z1 = z0 + dd;
        const floors = 3 + Math.floor(rng() * 4) + Math.floor(Math.pow(downtown, 1.4) * (6 + rng() * 22));
        const height = floors * 3;
        const style = downtown > 0.45 ? ['glass', 'modern', 'office', 'glass'][Math.floor(rng() * 4)] : ['brick', 'stucco', 'teal', 'office', 'brick'][Math.floor(rng() * 5)];
        const tint = tintFor(style);
        const uo = Math.floor(rng() * 8) / 8, vo = Math.floor(rng() * 8) / 8;
        building(style, x0, z0, x1, z1, 0.2, height, tint, uo, vo);
        addCollider(x0, z0, x1, z1, 0.2 + height);
        if (floors > 11 && rng() < 0.6 && w > 14 && dd > 14) {
          const ins = 4, h2 = Math.floor(floors * (0.25 + rng() * 0.35)) * 3;
          building(style, x0 + ins, z0 + ins, x1 - ins, z1 - ins, 0.2 + height + 0.7, h2, tint, uo, vo);
          addCollider(x0 + ins, z0 + ins, x1 - ins, z1 - ins, 0.9 + height + h2, 0.2 + height);
          if (rng() < 0.5) { // antenna
            const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, top = 0.9 + height + h2;
            propMB.box(cx - 0.15, top, cz - 0.15, cx + 0.15, top + 10, cz + 0.15, col(0x999999));
          }
        } else {
          // rooftop AC units / water tower
          const n = 1 + Math.floor(rng() * 3);
          for (let k = 0; k < n; k++) {
            const ax = x0 + 2 + rng() * (w - 5), az = z0 + 2 + rng() * (dd - 5), top = 0.2 + height;
            propMB.box(ax, top, az, ax + 1.5 + rng(), top + 1 + rng(), az + 1.2 + rng(), col(0xa7a9ac, 0.8 + rng() * 0.3));
          }
          if (style === 'brick' && rng() < 0.4) {
            const ax = x0 + w / 2, az = z0 + dd / 2, top = 0.2 + height;
            propMB.box(ax - 0.1, top, az - 0.1, ax + 0.1, top + 2.5, az + 0.1, col(0x4a3a2a));
            propMB.box(ax - 1.4, top + 2.5, az - 1.4, ax + 1.4, top + 5.5, az + 1.4, col(0x6b4f35));
          }
        }
      }
      continue;
    }

    // ----- special blocks -----
    const cx = br.cx, front = iz1 - 6;
    const sb = (w, d, h, style, tint) => {
      const x0 = cx - w / 2, x1 = cx + w / 2, z0 = front - d, z1 = front;
      building(style, x0, z0, x1, z1, 0.2, h, tint, 0, 0);
      addCollider(x0, z0, x1, z1, 0.2 + h);
      return { x0, x1, z0, z1, h };
    };
    const door = (w, h) => propMB.box(cx - w / 2, 0.2, front, cx + w / 2, 0.2 + h, front + 0.15, col(0x1c1f24));
    switch (spec.type) {
      case 'bank': {
        const b = sb(40, 26, 21, 'office', col(0xfff1d8));
        // colonnade
        for (let k = 0; k < 6; k++) {
          const x = cx - 15 + k * 6;
          propMB.box(x - 0.6, 0.8, front + 2.2, x + 0.6, 12.6, front + 3.4, col(0xece6d6));
          addCollider(x - 0.6, front + 2.2, x + 0.6, front + 3.4, 12.6);
        }
        propMB.box(cx - 19, 12.6, front, cx + 19, 15, front + 4.2, col(0xe2dccb));
        propMB.box(cx - 17, 0.2, front, cx + 17, 0.5, front + 5.5, col(0xd6d0c2));
        propMB.box(cx - 17, 0.5, front, cx + 17, 0.8, front + 4.2, col(0xdcd6c8));
        door(6, 5);
        addSign(spec.name, cx, 13.8, front + 4.22, 24, 2.2, '#f2ead8', '#5a4320', '#b8933f');
        poi.banks.push({ name: spec.name, pos: marker(cx, front + 1.4), door: marker(cx, br.z1 - 2), block: br });
        break;
      }
      case 'police': {
        sb(36, 24, 13, 'office', col(0xdfe6ef));
        propMB.box(cx - 18.05, 9, front - 0.05, cx + 18.05, 10.2, front + 0.05, col(0x1d3f8f));
        door(5, 3.5);
        addSign('POLICE', cx, 11.6, front + 0.08, 12, 2, '#1d3f8f', '#ffffff', '#ffffff');
        poi.police = marker(cx, br.z1 - 2);
        parkingSpots.push({ x: cx - 24, z: front - 4, h: 0, police: true });
        break;
      }
      case 'hospital': {
        sb(42, 26, 24, 'modern', col(0xffffff));
        door(8, 4);
        addSign('+ HOSPITAL', cx, 21, front + 0.08, 16, 2.4, '#ffffff', '#d11a2a', '#d11a2a');
        poi.hospital = marker(cx, br.z1 - 2);
        break;
      }
      case 'gunshop': {
        sb(18, 14, 6, 'brick', col(0xbfa48f));
        door(3, 3);
        addSign('AMMO & ARMS', cx, 4.6, front + 0.08, 10, 1.8, '#1b1b1b', '#ff5a1f', '#ff5a1f');
        poi.gunshop = marker(cx, front + 2);
        parkingSpots.push({ x: cx + 16, z: front - 4, h: 0 });
        break;
      }
      case 'store': {
        sb(20, 14, 6, 'stucco', col(0xffffff));
        door(3, 3);
        propMB.box(cx - 8, 0.2, front, cx - 3, 2.6, front + 0.12, col(0x9fc6e0));
        propMB.box(cx + 3, 0.2, front, cx + 8, 2.6, front + 0.12, col(0x9fc6e0));
        addSign('24/7 MART', cx, 4.6, front + 0.08, 11, 1.7, '#13803d', '#ffffff', '#ffcf20');
        poi.stores.push({ pos: marker(cx, front + 2), block: br });
        parkingSpots.push({ x: cx - 17, z: front - 3, h: 0 });
        break;
      }
      case 'spray': {
        sb(18, 16, 8, 'teal', col(0xffffff));
        door(8, 5);
        addSign('PAINT & SPRAY', cx, 6.6, front + 0.2, 12, 1.8, '#203040', '#38e0ff', '#38e0ff');
        poi.spray = marker(cx, front + 4);
        break;
      }
      case 'safehouse': {
        sb(22, 16, 9, 'brick', col(0xffffff));
        door(3, 3);
        addSign('THE DEN', cx, 7.2, front + 0.08, 8, 1.6, '#2a1a12', '#ffcc33', '#ffcc33');
        poi.safehouse = marker(cx, front + 2.5);
        parkingSpots.push({ x: cx + 17, z: front - 4, h: 0 });
        break;
      }
      case 'garage': {
        sb(20, 18, 8, 'office', col(0xc8c8c8));
        door(8, 5);
        addSign('LOCKUP', cx, 6.8, front + 0.2, 8, 1.6, '#333333', '#ffffff', '#ff9900');
        poi.garage = marker(cx, front + 5);
        break;
      }
      case 'park': case 'plaza': {
        grassMB.top(ix0, iz0, ix1, iz1, 0.21, white, 8);
        if (spec.type === 'plaza') {
          // fountain + statue
          const s = 6, c2 = col(0xd9d4c8);
          propMB.box(cx - s, 0.2, br.cz - s, cx + s, 0.9, br.cz - s + 0.6, c2); propMB.box(cx - s, 0.2, br.cz + s - 0.6, cx + s, 0.9, br.cz + s, c2);
          propMB.box(cx - s, 0.2, br.cz - s, cx - s + 0.6, 0.9, br.cz + s, c2); propMB.box(cx + s - 0.6, 0.2, br.cz - s, cx + s, 0.9, br.cz + s, c2);
          propMB.box(cx - 1.2, 0.2, br.cz - 1.2, cx + 1.2, 3, br.cz + 1.2, c2);
          propMB.box(cx - 0.5, 3, br.cz - 0.5, cx + 0.5, 5.5, br.cz + 0.5, col(0x8a7a52));
          const water = new THREE.Mesh(new THREE.PlaneGeometry(s * 2 - 1.2, s * 2 - 1.2), new THREE.MeshStandardMaterial({ color: 0x3f86b8, roughness: 0.05, metalness: 0.2 }));
          water.rotation.x = -Math.PI / 2; water.position.set(cx, 0.7, br.cz); scene.add(water);
          addCollider(cx - s, br.cz - s, cx + s, br.cz + s, 1.0);
          addCollider(cx - 1.2, br.cz - 1.2, cx + 1.2, br.cz + 1.2, 5.5);
        }
        const n = spec.type === 'plaza' ? 10 : 18;
        for (let k = 0; k < n; k++) {
          const x = ix0 + 3 + rng() * (ix1 - ix0 - 6), z = iz0 + 3 + rng() * (iz1 - iz0 - 6);
          if (spec.type === 'plaza' && Math.abs(x - cx) < 9 && Math.abs(z - br.cz) < 9) continue;
          trees.push({ x, z, s: 0.8 + rng() * 0.6 });
          addCollider(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 5);
        }
        if (bi === 2 && bj === 4) poi.parkMeet = marker(br.cx, br.cz);
        break;
      }
    }
  }

  // ---------- docks / container yard on the east beach ----------
  const cColors = [0xb23a2a, 0x2a6fb2, 0x2f8f4a, 0xd28a1e, 0x6b6b6b, 0x8a2fa8];
  for (const zr of [22, 28.5, 91, 97.5]) {
    for (let k = 0; k < 4; k++) {
      const x0 = HALF + 14 + k * 13.5, stack = 1 + Math.floor(rng() * 2);
      for (let s = 0; s < stack; s++) propMB.box(x0, s * 2.6, zr, x0 + 12, s * 2.6 + 2.6, zr + 2.5, col(cColors[Math.floor(rng() * cColors.length)]), 2);
      addCollider(x0, zr, x0 + 12, zr + 2.5, stack * 2.6);
    }
  }
  // crane
  propMB.box(HALF + 60, 0, 52, HALF + 62, 30, 54, col(0xe0a020)); propMB.box(HALF + 60, 0, 66, HALF + 62, 30, 68, col(0xe0a020));
  propMB.box(HALF + 40, 30, 52, HALF + 75, 32, 68, col(0xe0a020));
  addCollider(HALF + 60, 52, HALF + 62, 54, 30); addCollider(HALF + 60, 66, HALF + 62, 68, 30);
  poi.docks = { x: HALF + 40, y: 0, z: 60 };

  // ---------- ground, beach, water ----------
  const sandTex = TX.sandTexture(); sandTex.repeat.set(LAND / 4, LAND / 4);
  const sand = new THREE.Mesh(new THREE.PlaneGeometry(LAND * 2, LAND * 2), new THREE.MeshStandardMaterial({ map: sandTex, roughness: 1 }));
  sand.rotation.x = -Math.PI / 2; sand.position.y = -0.01; sand.receiveShadow = true; scene.add(sand);
  const slope = new MB(), sc = col(0xcbb88d);
  const L2 = LAND, L3 = LAND + 14, yb = -1.2;
  slope.quad([-L2, 0, L2], [L2, 0, L2], [L3, yb, L3], [-L3, yb, L3], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], sc);
  slope.quad([L2, 0, -L2], [-L2, 0, -L2], [-L3, yb, -L3], [L3, yb, -L3], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], sc);
  slope.quad([L2, 0, L2], [L2, 0, -L2], [L3, yb, -L3], [L3, yb, L3], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], sc);
  slope.quad([-L2, 0, -L2], [-L2, 0, L2], [-L3, yb, L3], [-L3, yb, -L3], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], sc);
  scene.add(slope.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), false, true));
  const water = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), new THREE.MeshStandardMaterial({ color: 0x1f5f86, roughness: 0.12, metalness: 0.35 }));
  water.rotation.x = -Math.PI / 2; water.position.y = -0.5; scene.add(water);
  const W = LAND + 1;
  addCollider(-W - 5, -W - 5, W + 5, -W, 100); addCollider(-W - 5, W, W + 5, W + 5, 100);
  addCollider(-W - 5, -W, -W, W, 100); addCollider(W, -W, W + 5, W, 100);

  // ---------- assemble merged meshes ----------
  for (const s of styleNames) if (facadeMB[s].p.length) scene.add(facadeMB[s].mesh(facadeMats[s]));
  scene.add(roofMB.mesh(roofMat, false, true));
  scene.add(propMB.mesh(propMat));
  scene.add(swMB.mesh(swMat, false, true));
  scene.add(grassMB.mesh(grassMat, false, true));
  scene.add(roadMB.mesh(roadMat, false, true));
  scene.add(interMB.mesh(interMat, false, true));

  // instanced street lamps
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x2d3034, roughness: 0.5, metalness: 0.6 });
  const lampHeadMat = new THREE.MeshStandardMaterial({ color: 0xfff2d0, emissive: 0xffd590, emissiveIntensity: 0 });
  const poleG = new THREE.CylinderGeometry(0.09, 0.12, 7, 6); poleG.translate(0, 3.5, 0);
  const armG = new THREE.BoxGeometry(0.08, 0.08, 2); armG.translate(0, 6.9, 1);
  const headG = new THREE.BoxGeometry(0.35, 0.14, 0.8); headG.translate(0, 6.8, 1.8);
  const poles = new THREE.InstancedMesh(poleG, lampMat, lamps.length);
  const arms = new THREE.InstancedMesh(armG, lampMat, lamps.length);
  const heads = new THREE.InstancedMesh(headG, lampHeadMat, lamps.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  lamps.forEach((l, k) => {
    e.set(0, l.ry, 0); q.setFromEuler(e); p.set(l.x, 0.2, l.z);
    m4.compose(p, q, one);
    poles.setMatrixAt(k, m4); arms.setMatrixAt(k, m4); heads.setMatrixAt(k, m4);
  });
  poles.castShadow = true;
  scene.add(poles, arms, heads);
  // fake light pools on the ground under each lamp (one draw call, visible at night)
  const poolMat = new THREE.MeshBasicMaterial({ map: TX.radialTexture(), color: 0xffc77a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: true });
  const poolG = new THREE.PlaneGeometry(15, 15); poolG.rotateX(-Math.PI / 2);
  const pools = new THREE.InstancedMesh(poolG, poolMat, lamps.length);
  lamps.forEach((l, k) => {
    p.set(l.x + Math.sin(l.ry) * 1.8, 0.23, l.z + Math.cos(l.ry) * 1.8);
    m4.compose(p, new THREE.Quaternion(), one); pools.setMatrixAt(k, m4);
  });
  pools.renderOrder = 2;
  scene.add(pools);

  // instanced trees
  const trunkG = new THREE.CylinderGeometry(0.18, 0.28, 2.6, 6); trunkG.translate(0, 1.3, 0);
  const leafG = new THREE.IcosahedronGeometry(1.9, 1); leafG.translate(0, 3.8, 0);
  const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: 0x5a3f2a, roughness: 1 }), trees.length);
  const leaves = new THREE.InstancedMesh(leafG, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), trees.length);
  const tc = new THREE.Color();
  trees.forEach((t, k) => {
    e.set(0, rng() * 6, 0); q.setFromEuler(e); p.set(t.x, 0.2, t.z);
    m4.compose(p, q, new THREE.Vector3(t.s, t.s, t.s));
    trunks.setMatrixAt(k, m4); leaves.setMatrixAt(k, m4);
    tc.setHSL(0.25 + rng() * 0.08, 0.45 + rng() * 0.2, 0.25 + rng() * 0.12); leaves.setColorAt(k, tc);
  });
  trunks.castShadow = leaves.castShadow = true;
  scene.add(trunks, leaves);

  G.world = {
    poi, parkingSpots,
    windowMats: Object.values(facadeMats), lampHeadMat, poolMat,
  };
  return G.world;
}

// Pre-rendered top-down map image used by the minimap and the full map.
export function renderMapImage(size = 1024) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d');
  const S = size / (LAND * 2 + 40), o = LAND + 20;
  const tx = (v) => (v + o) * S;
  x.fillStyle = '#2a5d7c'; x.fillRect(0, 0, size, size);
  x.fillStyle = '#c9b98e'; x.fillRect(tx(-LAND), tx(-LAND), LAND * 2 * S, LAND * 2 * S);
  x.fillStyle = '#4a4d52'; x.fillRect(tx(-HALF - ROAD / 2), tx(-HALF - ROAD / 2), (HALF * 2 + ROAD) * S, (HALF * 2 + ROAD) * S);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const b = blockRect(i, j), sp = SPECIAL[i + ',' + j];
    x.fillStyle = sp && (sp.type === 'park' || sp.type === 'plaza') ? '#4f7f3d' : '#2b2e33';
    x.fillRect(tx(b.x0), tx(b.z0), BLOCK * S, BLOCK * S);
  }
  x.fillStyle = 'rgba(70,72,78,0.9)';
  for (const cc of colliders) {
    if (cc.x1 - cc.x0 > 200 || cc.z1 - cc.z0 > 200) continue;
    x.fillRect(tx(cc.x0), tx(cc.z0), (cc.x1 - cc.x0) * S, (cc.z1 - cc.z0) * S);
  }
  return { canvas: c, scale: S, offset: o };
}
