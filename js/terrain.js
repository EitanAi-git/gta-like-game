// The countryside around Harbor City: streamed terrain tiles (mountains, forests, desert, swamp, farms, lakes),
// vegetation with trunk collisions, highways, farmsteads/cabins, five country towns, the sea and the world map.
import * as THREE from 'three';
import { G } from './state.js';
import { mulberry32, clamp } from './util.js';
import * as TX from './textures.js';
import { mergeColored } from './geom.js';
import {
  WH, SEA, TSZ, TRES, LAND, HALF, CELL, ROAD, BLOCK, roadC, inCity, terrainHeight, biome, dominant, distRoad,
  townAt, townOfNode, cityNode, siteAt, TOWNS, HIGHWAYS, ROAD_EDGES, ROAD_NODES, neighbors, fbm, hash2, smooth,
} from './land.js';
import { scatterType, addCell, dropCell } from './scatter.js';
import { addBuilding, shellWalls, SHOPS } from './interiors.js';
import { buildSeaPlaces } from './islands.js';
import { MB, addCollider, extraCollide, blockRect, colliders, deckList } from './world.js';

const S = TSZ / TRES, SB = S + 3; // cells per tile side, heights row length (with a 1-cell border)
const NT = Math.ceil((2 * WH) / TSZ);
const tkey = (ti, tj) => ti * 1000 + tj;

// ---------- heights (cached per tile, also used for ground collision) ----------
const hcache = new Map();
function tileHeights(ti, tj) {
  const k = tkey(ti, tj);
  let H = hcache.get(k);
  if (H) return H;
  H = new Float32Array(SB * SB);
  const x0 = -WH + ti * TSZ, z0 = -WH + tj * TSZ;
  for (let j = -1; j <= S + 1; j++) for (let i = -1; i <= S + 1; i++) H[(j + 1) * SB + i + 1] = terrainHeight(x0 + i * TRES, z0 + j * TRES);
  hcache.set(k, H);
  if (hcache.size > 400) { // keep memory bounded: drop a tile that isn't built
    for (const kk of hcache.keys()) if (!tiles.has(kk) && kk !== k) { hcache.delete(kk); break; }
  }
  return H;
}
// Ground height matching the rendered terrain mesh exactly (same triangles).
export function groundAt(x, z) {
  const fx = (x + WH) / TRES, fz = (z + WH) / TRES, gi = Math.floor(fx), gj = Math.floor(fz), u = fx - gi, v = fz - gj;
  const ti = Math.floor(gi / S), tj = Math.floor(gj / S), li = gi - ti * S, lj = gj - tj * S;
  const H = tileHeights(ti, tj), o = (lj + 1) * SB + li + 1;
  const a = H[o], b = H[o + 1], c = H[o + SB + 1], d = H[o + SB];
  return u >= v ? a + (b - a) * u + (c - b) * v : a + (d - a) * v + (c - d) * u;
}
// Ultra graphics: ground heights on the tile grid, for the water. Only tiles that are ready; true if some are missing.
export function heightGrid(out, gi, gj, n, enc) {
  let miss = false, T = null, key = null; const none = enc(-14);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = gi + i, b = gj + j, ti = Math.floor(a / S), tj = Math.floor(b / S), k = tkey(ti, tj);
    if (k !== key) { key = k; T = ti < 0 || tj < 0 || ti >= NT || tj >= NT ? null : hcache.get(k) || null; if (!T) miss = true; }
    out[j * n + i] = T ? enc(T[(b - tj * S + 1) * SB + a - ti * S + 1]) : none;
  }
  return miss;
}
export const waterDepth = (x, z) => SEA - groundAt(x, z);

// distance along a camera ray to the first tree trunk in the way (so trunks don't block the view)
export function rayTrunks(o, d, max) {
  const len = Math.hypot(d.x, d.z); if (len < 0.05) return max;
  let best = max;
  const ex = o.x + d.x * max, ez = o.z + d.z * max;
  for (let i = Math.floor((Math.min(o.x, ex) - 2) / TG); i <= Math.floor((Math.max(o.x, ex) + 2) / TG); i++) for (let j = Math.floor((Math.min(o.z, ez) - 2) / TG); j <= Math.floor((Math.max(o.z, ez) + 2) / TG); j++) {
    const l = trunks.get(cellK(i, j)); if (!l) continue;
    for (let k = 0; k < l.length; k += 4) {
      const fx = l[k] - o.x, fz = l[k + 1] - o.z, r = l[k + 2] + 0.15, t = (fx * d.x + fz * d.z) / (len * len);
      if (t <= 0 || t > best + r || o.y + d.y * t > l[k + 3]) continue;
      const px = fx - d.x * t, pz = fz - d.z * t, q = r * r - px * px - pz * pz;
      if (q > 0) { const h = t - Math.sqrt(q) / len; if (h > 0.4 && h < best) best = h; }
    }
  }
  return best;
}

// ---------- colours ----------
const C = (hex) => new THREE.Color(hex);
const PAL = {
  sand: C(0xd8c59a), wetSand: C(0xa89670), bed: C(0x6e6448), meadow: C(0x6f9a44), meadow2: C(0x86a64e), forest: C(0x3f6a2c),
  mtnGrass: C(0x5e7a45), rock: C(0x7c776e), snow: C(0xf0f3f7), desert: C(0xd9b77a), mesa: C(0xb4683f), swamp: C(0x4a5430),
  mud: C(0x4d4632), jungle: C(0x2f5a24), jungle2: C(0x44702c), palm: C(0xc9bd84), palm2: C(0x86a24c), wheat: C(0xcdb35a), crop: C(0x6f9a3a), soil: C(0x6d5236), gravel: C(0x77736a), dry: C(0xa59a5a), ash: C(0x5d584e), ash2: C(0x746a5a),
};
const _c = new THREE.Color(), _t = new THREE.Color();
function mix(out, col, w) { out.r += col.r * w; out.g += col.g * w; out.b += col.b * w; }
// colour of the ground at a point (linear rgb written into out)
export function groundColor(out, x, z, h, ny) {
  out.setRGB(0, 0, 0);
  const m = Math.max(Math.abs(x), Math.abs(z));
  const w = biome(x, z), n = fbm(x * 0.02, z * 0.02, 2);
  if (w.meadow > 0) { _t.copy(PAL.meadow).lerp(PAL.meadow2, n); mix(out, _t, w.meadow); }
  if (w.forest > 0) mix(out, PAL.forest, w.forest);
  if (w.mtn > 0) {
    const snowLine = 150 + (fbm(x * 0.004, z * 0.004) - 0.5) * 70;
    _t.copy(PAL.mtnGrass).lerp(PAL.rock, smooth(45, 110, h)).lerp(PAL.snow, smooth(snowLine - 10, snowLine + 10, h));
    mix(out, _t, w.mtn);
  }
  if (w.desert > 0) { _t.copy(PAL.desert).lerp(PAL.mesa, smooth(12, 22, h) * 0.85); mix(out, _t, w.desert); }
  if (w.swamp > 0) { _t.copy(PAL.swamp).lerp(PAL.mud, n); mix(out, _t, w.swamp); }
  if (w.palm > 0) { _t.copy(PAL.palm).lerp(PAL.palm2, smooth(1.4, 3, h + n * 1.5)); mix(out, _t, w.palm); }
  if (w.jungle > 0) { _t.copy(PAL.jungle).lerp(PAL.jungle2, n); mix(out, _t, w.jungle); }
  if (w.dead > 0) { _t.copy(PAL.ash).lerp(PAL.ash2, n); mix(out, _t, w.dead); }
  if (w.farm > 0) {
    const fi = Math.floor((x + 37) / 120), fj = Math.floor((z - 11) / 85), r = hash2(fi, fj);
    const f = r < 0.3 ? PAL.wheat : r < 0.55 ? PAL.crop : r < 0.72 ? PAL.soil : PAL.meadow2;
    _t.copy(f);
    if (f !== PAL.meadow2 && Math.sin((x + z * 0.2) * 0.9) > 0.4) _t.multiplyScalar(0.86); // furrows
    mix(out, _t, w.farm);
  }
  if (ny < 0.8 && h > 3) out.lerp(PAL.rock, smooth(0.8, 0.62, ny) * (h > 140 ? 0.5 : 0.9)); // cliffs
  const d = distRoad(x, z);
  if (d < 11.5 && d > 7) out.lerp(PAL.gravel, 0.75); // road shoulder
  // beaches and lake shores (not the flat ground the roads and towns sit on)
  if (h < 1.6 && w.swamp < 0.5 && d > 40) out.lerp(PAL.sand, smooth(1.6, 0.3, h) * smooth(40, 70, d) * (w.desert > 0.5 ? 0.3 : 0.85));
  if (h < SEA + 0.1) out.lerp(w.swamp > 0.5 ? PAL.mud : PAL.bed, smooth(SEA + 0.1, SEA - 1.5, h));
  if (m < LAND + 300) out.lerp(PAL.sand, smooth(LAND + 300, LAND + 60, m)); // the city's beach ring
  return out;
}

// ---------- shared vegetation geometry ----------
let VEG = null, VEGFAR = null, vegMat = null, terrainMat = null;
function vegGeometry() {
  const cyl = (r0, r1, h, s = 6) => { const g = new THREE.CylinderGeometry(r0, r1, h, s, 1, true); g.translate(0, h / 2, 0); return g; };
  const ico = (r) => new THREE.IcosahedronGeometry(r, 0);
  const oak = mergeColored([
    { geo: cyl(0.18, 0.3, 3), color: 0x5a3f2a },
    { geo: ico(2), color: 0x4f8a3a, pos: [0, 4.2, 0] }, { geo: ico(1.6), color: 0x467d34, pos: [1, 3.6, 0.4] }, { geo: ico(1.5), color: 0x5c9a42, pos: [-0.8, 3.8, -0.6] },
  ]);
  const pine = mergeColored([
    { geo: cyl(0.15, 0.25, 2.5), color: 0x4a3524 },
    { geo: new THREE.ConeGeometry(2.4, 3.6, 7, 1, true), color: 0x2f5a32, pos: [0, 3.6, 0] },
    { geo: new THREE.ConeGeometry(1.9, 3.2, 7, 1, true), color: 0x356638, pos: [0, 5.6, 0] },
    { geo: new THREE.ConeGeometry(1.3, 2.8, 7, 1, true), color: 0x3a703c, pos: [0, 7.5, 0] },
  ]);
  const swampTree = mergeColored([
    { geo: cyl(0.25, 0.7, 5, 7), color: 0x4f4636 },
    { geo: (() => { const g = ico(2.6); g.scale(1.3, 0.55, 1.3); return g; })(), color: 0x55602f, pos: [0, 5.2, 0] },
    { geo: (() => { const g = ico(1.8); g.scale(1.2, 0.6, 1.2); return g; })(), color: 0x4a5a2c, pos: [1.2, 4.6, -0.6] },
    { geo: cyl(0.05, 0.12, 2.2, 4), color: 0x7a8a5a, pos: [1.6, 2.8, 0.8] }, { geo: cyl(0.05, 0.12, 2, 4), color: 0x7a8a5a, pos: [-1.5, 3, -0.4] },
  ]);
  const dead = mergeColored([
    { geo: cyl(0.12, 0.3, 4.5, 5), color: 0x5b5248 },
    { geo: cyl(0.05, 0.1, 2.2, 4), color: 0x5b5248, pos: [0.2, 2.8, 0], rot: [0, 0, -0.9] },
    { geo: cyl(0.05, 0.1, 1.8, 4), color: 0x5b5248, pos: [-0.1, 3.4, 0], rot: [0.8, 0, 0.6] },
  ]);
  const cactus = mergeColored([
    { geo: cyl(0.32, 0.36, 4.2, 7), color: 0x4f7d3a },
    { geo: cyl(0.2, 0.22, 1.1, 6), color: 0x4f7d3a, pos: [0.3, 1.6, 0], rot: [0, 0, -1.5707] }, { geo: cyl(0.2, 0.2, 1.4, 6), color: 0x4f7d3a, pos: [1.35, 1.6, 0] },
    { geo: cyl(0.18, 0.2, 0.9, 6), color: 0x4f7d3a, pos: [-0.25, 2.4, 0], rot: [0, 0, 1.5707] }, { geo: cyl(0.18, 0.18, 1.1, 6), color: 0x4f7d3a, pos: [-1.1, 2.4, 0] },
  ]);
  const rock = mergeColored([{ geo: (() => { const g = new THREE.DodecahedronGeometry(1, 0); g.scale(1.2, 0.75, 1); return g; })(), color: 0x8a857c, pos: [0, 0.35, 0] }]);
  const bush = mergeColored([{ geo: (() => { const g = ico(1); g.scale(1.2, 0.8, 1.2); return g; })(), color: 0x4c7a34, pos: [0, 0.6, 0] }]);
  const reedParts = [];
  for (let k = 0; k < 6; k++) { const a = k * 1.1, r = 0.25 + (k % 3) * 0.12; reedParts.push({ geo: new THREE.ConeGeometry(0.06, 1.8 + (k % 3) * 0.4, 3, 1, true), color: k % 2 ? 0x7d8a45 : 0x6b7a3a, pos: [Math.cos(a) * r, 1, Math.sin(a) * r] }); }
  const reeds = mergeColored(reedParts);
  const deadBig = mergeColored([ // tall bare tree with forked branches
    { geo: cyl(0.14, 0.45, 7, 6), color: 0x4d4740 },
    { geo: cyl(0.05, 0.14, 3.4, 4), color: 0x544d45, pos: [0.15, 3.4, 0], rot: [0.2, 0, -0.85] }, { geo: cyl(0.05, 0.13, 3, 4), color: 0x4d4740, pos: [-0.1, 4.2, 0], rot: [-0.3, 0, 0.9] },
    { geo: cyl(0.04, 0.12, 2.8, 4), color: 0x544d45, pos: [0, 4.8, 0.1], rot: [0.9, 0, 0.1] }, { geo: cyl(0.04, 0.11, 2.4, 4), color: 0x4d4740, pos: [0, 5.4, -0.1], rot: [-0.85, 0, -0.2] },
    { geo: cyl(0.02, 0.06, 1.6, 3), color: 0x544d45, pos: [1.7, 5, 0.3], rot: [0, 0, 0.1] }, { geo: cyl(0.02, 0.06, 1.5, 3), color: 0x544d45, pos: [-1.6, 5.5, -0.4], rot: [0, 0, 0.1] },
  ]);
  const stump = mergeColored([{ geo: cyl(0.34, 0.5, 0.75, 8), color: 0x4a4038 }, { geo: (() => { const g = new THREE.CircleGeometry(0.34, 8); g.rotateX(-Math.PI / 2); return g; })(), color: 0x8d7a5e, pos: [0, 0.75, 0] }]);
  const log = mergeColored([
    { geo: cyl(0.24, 0.34, 5.5, 7), color: 0x4f463c, pos: [-2.7, 0.28, 0], rot: [0, 0, -Math.PI / 2] },
    { geo: cyl(0.04, 0.1, 1.3, 4), color: 0x4f463c, pos: [0.6, 0.4, 0], rot: [0.7, 0, -0.5] }, { geo: cyl(0.04, 0.09, 1.1, 4), color: 0x4f463c, pos: [-0.8, 0.4, 0], rot: [-0.6, 0, -0.4] },
  ]);
  // palm: a leaning trunk and a crown of drooping leaves; jungle tree: tall trunk, buttress roots, wide layered crown
  const leaf = (len, wd, a, droop, y, color) => { const g = new THREE.ConeGeometry(wd, len, 3, 1, true); g.scale(1, 1, 0.22); g.translate(0, len / 2, 0); g.rotateX(Math.PI / 2 + droop); g.rotateY(a); g.translate(0.62, y, 0); return { geo: g, color }; };
  const palmTrunk = (n) => [{ geo: cyl(0.17, 0.27, 3.4, n), color: 0x8a6f4e, rot: [0, 0, -0.06] }, { geo: cyl(0.13, 0.17, 3.2, n), color: 0x937856, pos: [0.2, 3.3, 0], rot: [0, 0, -0.14] }];
  const palm = mergeColored([...palmTrunk(6), ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => leaf(2.9 + (k % 3) * 0.3, 0.42, k * 0.785, k % 2 ? 0.55 : 0.15, 6.45, k % 2 ? 0x4c8a34 : 0x5d9c3e)),
    { geo: ico(0.16), color: 0x5a4022, pos: [0.8, 6.2, 0.15] }, { geo: ico(0.16), color: 0x5a4022, pos: [0.5, 6.2, -0.15] }]);
  const flat = (r, sx, sy) => { const g = ico(r); g.scale(sx, sy, sx); return g; };
  const jungleTree = mergeColored([
    { geo: cyl(0.28, 0.5, 8, 7), color: 0x57452f }, { geo: cyl(0.05, 0.3, 1.8, 3), color: 0x57452f, pos: [0.5, -0.1, 0], rot: [0, 0, 0.3] }, { geo: cyl(0.05, 0.3, 1.8, 3), color: 0x57452f, pos: [-0.4, -0.1, 0.35], rot: [-0.3, 0, -0.25] },
    { geo: flat(3, 1.25, 0.5), color: 0x2f6a2a, pos: [0, 8.4, 0] }, { geo: flat(2.1, 1.2, 0.55), color: 0x3b7a30, pos: [1.6, 7.1, 0.8] }, { geo: flat(1.9, 1.2, 0.55), color: 0x2a5f28, pos: [-1.5, 6.7, -0.9] },
    { geo: cyl(0.03, 0.03, 3.4, 3), color: 0x4c7a34, pos: [1.9, 3.6, 1] }, { geo: cyl(0.03, 0.03, 3, 3), color: 0x4c7a34, pos: [-1.8, 3.6, -0.6] }]);
  const fern = mergeColored([0, 1, 2, 3, 4, 5].map((k) => { const g = new THREE.ConeGeometry(0.2, 1.3, 3, 1, true); g.scale(1, 1, 0.25); g.translate(0, 0.65, 0); g.rotateX(0.75 + (k % 2) * 0.35); g.rotateY(k * 1.047); return { geo: g, color: k % 2 ? 0x3f7d33 : 0x4f9140 }; }));
  // light versions for the distance: same outline and colours, a fraction of the triangles
  const open = (r, h, n) => new THREE.ConeGeometry(r, h, n, 1, true), oct = (r, sx = 1, sy = 1) => { const g = new THREE.OctahedronGeometry(r, 0); g.scale(sx, sy, sx); return g; };
  const far = {
    oak: [{ geo: cyl(0.2, 0.28, 3, 3), color: 0x5a3f2a }, { geo: (() => { const g = ico(2.35); g.scale(1.12, 0.95, 1.05); return g; })(), color: 0x4c8638, pos: [0.05, 4.05, 0] }],
    pine: [{ geo: cyl(0.18, 0.25, 2.2, 3), color: 0x4a3524 }, { geo: open(2.35, 4.2, 5), color: 0x31602f, pos: [0, 3.9, 0] }, { geo: open(1.6, 4, 5), color: 0x386b3a, pos: [0, 6.9, 0] }],
    swampTree: [{ geo: cyl(0.25, 0.65, 5, 3), color: 0x4f4636 }, { geo: (() => { const g = ico(2.75); g.scale(1.35, 0.6, 1.3); return g; })(), color: 0x525d2e, pos: [0.25, 5.1, -0.1] }],
    dead: [{ geo: cyl(0.12, 0.3, 4.5, 3), color: 0x5b5248 }, { geo: cyl(0.05, 0.1, 2.2, 3), color: 0x5b5248, pos: [0.2, 2.8, 0], rot: [0, 0, -0.9] }, { geo: cyl(0.05, 0.1, 1.8, 3), color: 0x5b5248, pos: [-0.1, 3.4, 0], rot: [0.8, 0, 0.6] }],
    deadBig: [{ geo: cyl(0.14, 0.45, 7, 3), color: 0x4d4740 }, { geo: cyl(0.05, 0.14, 3.4, 3), color: 0x544d45, pos: [0.15, 3.4, 0], rot: [0.2, 0, -0.85] }, { geo: cyl(0.05, 0.13, 3, 3), color: 0x4d4740, pos: [-0.1, 4.2, 0], rot: [-0.3, 0, 0.9] }, { geo: cyl(0.04, 0.12, 2.8, 3), color: 0x544d45, pos: [0, 4.8, 0.1], rot: [0.9, 0, 0.1] }],
    palmTree: [{ geo: cyl(0.14, 0.26, 6.5, 3), color: 0x8a6f4e, rot: [0, 0, -0.09] }, ...[0, 1, 2, 3, 4].map((k) => leaf(3, 0.6, k * 1.257, 0.35, 6.45, k % 2 ? 0x4c8a34 : 0x5d9c3e))],
    jungleTree: [{ geo: cyl(0.28, 0.5, 8, 3), color: 0x57452f }, { geo: flat(3.3, 1.3, 0.55), color: 0x2f6a2a, pos: [0.1, 7.9, 0] }],
    bush: [{ geo: oct(1.05, 1.15, 0.85), color: 0x4c7a34, pos: [0, 0.6, 0] }],
    reeds: [{ geo: open(0.3, 2, 3), color: 0x74823f, pos: [0, 1, 0] }],
  };
  VEGFAR = {}; for (const k in far) VEGFAR[k] = mergeColored(far[k]);
  // [geometry, collision radius, cast shadow]
  return { oak: [oak, 0.35, 1], pine: [pine, 0.3, 1], swampTree: [swampTree, 0.6, 1], dead: [dead, 0.3, 1], cactus: [cactus, 0.4, 1], rock: [rock, 1, 1], bush: [bush, 0, 0], reeds: [reeds, 0, 0], deadBig: [deadBig, 0.45, 1], palmTree: [palm, 0.25, 1], jungleTree: [jungleTree, 0.5, 1], fern: [fern, 0, 0], stump: [stump, 0.5, 1], log: [log, 0.45, 1] };
}

// ---------- trunk / boulder collisions ----------
const TG = 20, trunks = new Map();
const cellK = (i, j) => i * 100003 + j;
function collideTrunks(pos, r, y) {
  if (inCity(pos.x, pos.z)) return null;
  let hit = null;
  const i0 = Math.floor((pos.x - r - 2) / TG), i1 = Math.floor((pos.x + r + 2) / TG), j0 = Math.floor((pos.z - r - 2) / TG), j1 = Math.floor((pos.z + r + 2) / TG);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const l = trunks.get(cellK(i, j)); if (!l) continue;
    for (let k = 0; k < l.length; k += 4) {
      if (y > l[k + 3]) continue;
      const dx = pos.x - l[k], dz = pos.z - l[k + 1], rr = r + l[k + 2], d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-8) continue;
      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
      pos.x = l[k] + nx * rr; pos.z = l[k + 1] + nz * rr;
      hit = { nx, nz };
    }
  }
  return hit;
}

// ---------- terrain tiles ----------
const tiles = new Map(), collidersDone = new Set();
const WATER_BLUE = new THREE.Color(0x1f5f86), WATER_SWAMP = new THREE.Color(0x3d4a26);
let scene = null, water = null, waves = null, seaBed = null, edgesByTile = null, nodesByTile = null, townGroups = [];
export const addPlace = (grp, x, z) => { scene.add(grp); townGroups.push({ grp, x, z }); };
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

function buildTile(ti, tj) {
  const k = tkey(ti, tj), x0 = -WH + ti * TSZ, z0 = -WH + tj * TSZ;
  const H = tileHeights(ti, tj), V = S + 1;
  if (H.every((h) => h < -13.99)) { // open sea: one flat piece of sea bed is enough
    seaBed = seaBed || (() => { const g = new THREE.PlaneGeometry(TSZ, TSZ); g.rotateX(-Math.PI / 2); g.translate(TSZ / 2, -14, TSZ / 2); return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: PAL.bed, roughness: 1 })); })();
    const m = seaBed.clone(), group = new THREE.Group(); m.position.set(x0, 0, z0); group.add(m); scene.add(group);
    const t = { k, ti, tj, x0, z0, group, sea: true }; tiles.set(k, t);
    return t;
  }
  const hAt = (i, j) => H[(j + 1) * SB + i + 1];
  const pos = new Float32Array(V * V * 3), nrm = new Float32Array(V * V * 3), col = new Float32Array(V * V * 3), uv = new Float32Array(V * V * 2);
  for (let j = 0; j <= S; j++) for (let i = 0; i <= S; i++) {
    const v = j * V + i, x = x0 + i * TRES, z = z0 + j * TRES, h = hAt(i, j);
    let nx = (hAt(i - 1, j) - hAt(i + 1, j)) / (2 * TRES), nz = (hAt(i, j - 1) - hAt(i, j + 1)) / (2 * TRES), ny = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    pos[v * 3] = x; pos[v * 3 + 1] = h; pos[v * 3 + 2] = z;
    nrm[v * 3] = nx; nrm[v * 3 + 1] = ny; nrm[v * 3 + 2] = nz;
    groundColor(_c, x, z, h, ny);
    col[v * 3] = _c.r; col[v * 3 + 1] = _c.g; col[v * 3 + 2] = _c.b;
    uv[v * 2] = x / 7; uv[v * 2 + 1] = z / 7;
  }
  const idx = new Uint32Array(S * S * 6);
  let n = 0;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const a = j * V + i, b = a + 1, c = a + V + 1, d = a + V;
    idx[n++] = a; idx[n++] = c; idx[n++] = b; idx[n++] = a; idx[n++] = d; idx[n++] = c;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, terrainMat);
  mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
  const group = new THREE.Group(); group.add(mesh);

  // highways in this tile
  const M = G.world.mats, road = new MB(), inter = new MB(), white = new THREE.Color(1, 1, 1), ry = 0.04, hw = ROAD / 2;
  for (const [a, b] of edgesByTile.get(k) || []) {
    if (a.j === b.j) {
      const z = roadC(a.j), xa = roadC(Math.min(a.i, b.i)) + hw, xb = roadC(Math.max(a.i, b.i)) - hw, L = (xb - xa) / 32;
      road.quad([xa, ry, z + hw], [xb, ry, z + hw], [xb, ry, z - hw], [xa, ry, z - hw], [0, 1, 0], [1, 0, 1, L, 0, L, 0, 0], white);
    } else {
      const x = roadC(a.i), za = roadC(Math.min(a.j, b.j)) + hw, zb = roadC(Math.max(a.j, b.j)) - hw, L = (zb - za) / 32;
      road.quad([x - hw, ry, zb], [x + hw, ry, zb], [x + hw, ry, za], [x - hw, ry, za], [0, 1, 0], [0, 0, 1, 0, 1, L, 0, L], white);
    }
  }
  for (const nd of nodesByTile.get(k) || []) {
    const x = roadC(nd.i), z = roadC(nd.j), nb = neighbors(nd);
    const straightX = nb.length === 2 && nb.every((q) => q.j === nd.j), straightZ = nb.length === 2 && nb.every((q) => q.i === nd.i);
    if (straightX) road.quad([x - hw, ry, z + hw], [x + hw, ry, z + hw], [x + hw, ry, z - hw], [x - hw, ry, z - hw], [0, 1, 0], [1, 0, 1, 0.5, 0, 0.5, 0, 0], white);
    else if (straightZ) road.quad([x - hw, ry, z + hw], [x + hw, ry, z + hw], [x + hw, ry, z - hw], [x - hw, ry, z - hw], [0, 1, 0], [0, 0, 1, 0, 1, 0.5, 0, 0.5], white);
    else inter.quad([x - hw, ry, z + hw], [x + hw, ry, z + hw], [x + hw, ry, z - hw], [x - hw, ry, z - hw], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], white);
  }
  if (!road.empty) group.add(road.mesh(M.roadMat, false, true));
  if (!inter.empty) group.add(inter.mesh(M.interMat, false, true));

  const rng = mulberry32(ti * 7919 + tj * 104729 + 17);
  structures(ti, tj, x0, z0, rng, group, k);
  scene.add(group);
  const t = { k, ti, tj, x0, z0, group };
  tiles.set(k, t);
  return t;
}

// ---------- vegetation: grown in 40 m cells around the camera, drawn by scatter.js ----------
const VC = 40, VN = 7, SP = VC / VN; // cell size, average spacing between plants
const vegCells = new Map();
function growCell(ci, cj) {
  const x0 = -WH + ci * VC, z0 = -WH + cj * VC, lists = {}, keys = [];
  const rng = mulberry32((ci * 73856093) ^ (cj * 19349663)), dens = G.quality === 'low' ? 0.5 : G.quality === 'medium' ? 0.75 : 1;
  const put = (type, x, z, s, y, tint) => {
    const r = rng() * 6.28, rock = type === 'rock';
    let tt = tint ?? 0.85 + (r % 1) * 0.3;
    if (type === 'bush' && tint === 1.6) tt = [1.5, 1.2, 0.7]; // dry desert scrub
    if (rock && tint === 1.25) tt = [1.35, 1.0, 0.8]; // red desert rock
    (lists[type] = lists[type] || []).push({ x, z, y: y - (rock ? 0.2 * s : 0.05), s, sy: rock ? 0.8 + (r % 1) * 0.6 : 1, ry: r, tint: tt });
    const cr = VEG[type][1] * s;
    if (cr > 0) {
      const ck = cellK(Math.floor(x / TG), Math.floor(z / TG));
      let l = trunks.get(ck); if (!l) { l = []; trunks.set(ck, l); keys.push(ck); }
      l.push(x, z, cr, y + (rock ? s * 1.1 : type === 'stump' ? 0.8 * s : type === 'log' ? 0.6 * s : 6));
    }
  };
  const skip = Math.max(Math.abs(x0 + VC / 2), Math.abs(z0 + VC / 2)) < LAND;
  if (!skip) for (let gj = 0; gj < VN; gj++) for (let gi = 0; gi < VN; gi++) {
    const r0 = rng(), x = x0 + (gi + rng()) * SP, z = z0 + (gj + rng()) * SP, p = rng(), r2 = rng();
    if (r0 > dens) continue;
    const w = biome(x, z), dom = dominant(w);
    // open country is mostly empty: drop most of its plants before the expensive checks
    const thin = dom === 'forest' ? 0.68 : dom === 'dead' ? 0.62 : dom === 'swamp' ? 0.68 : dom === 'jungle' ? 0.82 : dom === 'palm' ? 0.34 : 0.2;
    if (r0 > thin * dens) continue;
    const m = Math.max(Math.abs(x), Math.abs(z));
    if (m < LAND + 40 || distRoad(x, z) < 13 || townAt(x, z, 14) || siteAt(x, z, 3) || inYard(x, z)) continue;
    const y = groundAt(x, z), shore = y < SEA + 0.6;
    if (y < SEA - 0.5 && !(dom === 'swamp' && y > SEA - 0.9)) continue; // under water
    if (dom === 'palm') {
      if (y < SEA + 0.9) continue;
      if (p < 0.62) put('palmTree', x, z, 0.8 + r2 * 0.5, y); else if (p < 0.78) put('bush', x, z, 0.6 + r2 * 0.6, y, 1.05); else if (p < 0.83) put('rock', x, z, 0.5 + r2, y, 1.2);
    } else if (dom === 'jungle') {
      if (y < SEA + 0.8) continue;
      if (y < 2) { if (p < 0.35) put('palmTree', x, z, 0.8 + r2 * 0.5, y); } else if (p < 0.56) put('jungleTree', x, z, 0.8 + r2 * 0.6, y, 0.85 + ((r2 * 13) % 1) * 0.35);
      else if (p < 0.7) put('palmTree', x, z, 0.9 + r2 * 0.5, y); else if (p < 0.94) put('fern', x, z, 1 + r2 * 1.2, y); else put('bush', x, z, 0.8 + r2, y, 0.8);
    } else if (dom === 'swamp') {
      if (shore && p < 0.4) put('reeds', x, z, 0.8 + r2 * 0.6, y);
      else if (p < 0.76) put('swampTree', x, z, 0.75 + r2 * 0.6, y);
      else if (p < 0.86) put('dead', x, z, 0.8 + r2 * 0.6, y);
      else if (p < 0.96 && !shore) put('bush', x, z, 0.8 + r2, y, 0.8);
    } else if (shore) {
      if (p < 0.3 && y > SEA - 0.3) put('reeds', x, z, 0.8 + r2 * 0.5, y);
    } else if (dom === 'forest') {
      if (p < 0.8) put(r2 < 0.55 ? 'oak' : 'pine', x, z, 0.85 + ((r2 * 7) % 1) * 0.65, y, 0.8 + ((r2 * 13) % 1) * 0.35);
      else if (p < 0.93) put('bush', x, z, 0.8 + r2, y);
      else if (p < 0.95) put('rock', x, z, 0.6 + r2, y);
      else if (p < 0.965) put('log', x, z, 0.8 + r2 * 0.5, y);
    } else if (dom === 'dead') {
      if (p < 0.52) put('dead', x, z, 0.9 + r2 * 0.9, y, 0.75 + r2 * 0.4);
      else if (p < 0.8) put('deadBig', x, z, 0.8 + r2 * 0.6, y, 0.75 + r2 * 0.4);
      else if (p < 0.87) put('stump', x, z, 0.8 + r2 * 0.7, y);
      else if (p < 0.93) put('log', x, z, 0.8 + r2 * 0.6, y);
      else if (p < 0.96) put('rock', x, z, 0.5 + r2, y, 0.8);
      else put('bush', x, z, 0.5 + r2 * 0.4, y, [1.15, 0.85, 0.75]);
    } else if (dom === 'mtn') {
      const snow = y > 130;
      if (!snow && p < 0.6) put('pine', x, z, 0.8 + r2 * 0.7, y, y > 90 ? 1.25 : 0.9 + r2 * 0.2);
      else if (p < (snow ? 0.06 : 0.66)) put('rock', x, z, 1 + r2 * 2.5, y, snow ? 1.3 : 1);
      else if (snow && p < 0.1) put('pine', x, z, 0.7 + r2 * 0.4, y, 1.7);
    } else if (dom === 'desert') {
      if (p < 0.05) put('cactus', x, z, 0.7 + r2 * 0.6, y);
      else if (p < 0.08) put('rock', x, z, 0.7 + r2 * 2, y, 1.25);
      else if (p < 0.12) put('bush', x, z, 0.5 + r2 * 0.5, y, 1.6);
      else if (p < 0.13) put('dead', x, z, 0.7 + r2 * 0.4, y);
    } else if (dom === 'farm') {
      if (p < 0.03) put('oak', x, z, 1 + r2 * 0.5, y);
      else if (p < 0.045) put('bush', x, z, 0.8 + r2, y);
    } else { // meadow
      if (p < 0.08) put(r2 < 0.75 ? 'oak' : 'pine', x, z, 0.9 + r2 * 0.6, y, 0.9 + r2 * 0.3);
      else if (p < 0.14) put('bush', x, z, 0.7 + r2, y);
      else if (p < 0.155) put('rock', x, z, 0.6 + r2 * 1.4, y);
    }
  }
  const k = 'v' + ci + ',' + cj;
  vegCells.set(k, { cx: x0 + VC / 2, cz: z0 + VC / 2, keys });
  if (Object.keys(lists).length) addCell(k, x0, z0, VC, lists);
}
// ground cleared around barns, cabins and shacks
const yards = new Map();
export const inYard = (x, z) => { const l = yards.get(tkey(Math.floor((x + WH) / TSZ), Math.floor((z + WH) / TSZ))); return !!l && l.some((y) => x > y[0] && x < y[2] && z > y[1] && z < y[3]); };
let ring = [], ringKey = '', ringI = 0, vegQ = '';
export function clearVegetation() { for (const [k, c] of vegCells) { for (const t of c.keys) trunks.delete(t); dropCell(k); } vegCells.clear(); ringKey = ''; }
function updateVegetation(cam, vegFar, first) {
  if (vegQ !== G.quality) { vegQ = G.quality; clearVegetation(); }
  const ci = Math.floor((cam.x + WH) / VC), cj = Math.floor((cam.z + WH) / VC), key = ci + ',' + cj + ',' + vegFar;
  if (key !== ringKey) { // new neighbourhood: list missing cells nearest first, forget far ones
    ringKey = key; ring = []; ringI = 0;
    const R = Math.ceil(vegFar / VC) + 1;
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) { const d = Math.hypot(i, j) * VC; if (d < vegFar + VC && !vegCells.has('v' + (ci + i) + ',' + (cj + j))) ring.push([d, ci + i, cj + j]); }
    ring.sort((a, b) => a[0] - b[0]);
    for (const [k, c] of vegCells) if (Math.hypot(c.cx - cam.x, c.cz - cam.z) > vegFar + 160) { for (const t of c.keys) trunks.delete(t); dropCell(k); vegCells.delete(k); }
  }
  const t0 = performance.now(), budget = first ? 1e9 : ring.length - ringI > 500 ? 4 : 1.5;
  for (; ringI < ring.length; ringI++) {
    const [d, i, j] = ring[ringI];
    if (i < 0 || j < 0 || i >= (2 * WH) / VC || j >= (2 * WH) / VC || vegCells.has('v' + i + ',' + j)) continue;
    // wait for the terrain tile under it
    if (!tiles.has(tkey(Math.floor((i * VC) / TSZ), Math.floor((j * VC) / TSZ)))) { if (!first) { ringKey = ''; break; } continue; }
    growCell(i, j);
    if (performance.now() - t0 > budget && d > 110) { ringI++; break; } // plants right around you never wait
  }
}

// farmsteads, cabins and shacks a little way off the highways
function structures(ti, tj, x0, z0, rng, group, k) {
  const M = G.world.mats, fac = {}, roof = new MB(), prop = new MB();
  const F = (s) => (fac[s] = fac[s] || new MB());
  const addCol = !collidersDone.has(k); collidersDone.add(k);
  const col = (hex, kk = 1) => new THREE.Color(hex).multiplyScalar(kk);
  const box = (x0, y0, z0, x1, y1, z1, c, collide = true) => { prop.box(x0, y0, z0, x1, y1, z1, c, 2); if (collide && addCol) addCollider(x0, z0, x1, z1, y1, y0); };
  const gable = (x0, z0, x1, z1, top, rh, rc, gc) => {
    const zm = (z0 + z1) / 2, oh = 0.5;
    roof.quad([x0 - oh, top, z1 + oh], [x1 + oh, top, z1 + oh], [x1 + oh, top + rh, zm], [x0 - oh, top + rh, zm], null, [0, 0, 3, 0, 3, 1, 0, 1], rc);
    roof.quad([x1 + oh, top, z0 - oh], [x0 - oh, top, z0 - oh], [x0 - oh, top + rh, zm], [x1 + oh, top + rh, zm], null, [0, 0, 3, 0, 3, 1, 0, 1], rc);
    prop.tri([x0, top, z0], [x0, top, z1], [x0, top + rh, zm], gc); prop.tri([x1, top, z1], [x1, top, z0], [x1, top + rh, zm], gc);
  };
  const tries = 6;
  for (let n = 0, placed = 0; n < tries && placed < 2; n++) {
    const x = x0 + 60 + rng() * (TSZ - 120), z = z0 + 60 + rng() * (TSZ - 120), r = rng();
    if (Math.max(Math.abs(x), Math.abs(z)) < LAND + 200 || townAt(x, z, 80) || siteAt(x, z, 40)) continue;
    const d = distRoad(x, z);
    if (d < 30 || d > 110) continue;
    const hs = [groundAt(x - 12, z - 12), groundAt(x + 12, z - 12), groundAt(x - 12, z + 12), groundAt(x + 12, z + 12)];
    const lo = Math.min(...hs), hi = Math.max(...hs);
    if (hi - lo > 2.2 || lo < SEA + 0.4) continue;
    const dom = dominant(biome(x, z)), b = lo - 0.3;
    placed++;
    if (addCol) { if (!yards.has(k)) yards.set(k, []); yards.get(k).push([x - 28, z - 12, x + 20, z + 16]); }
    if (dom === 'farm' || (dom === 'meadow' && r < 0.5)) { // red barn, silo and farmhouse
      F('warehouse').walls(x - 9, b, z - 6, x + 9, b + 6.5, z + 6, col(0xa83a2a), 32, 24);
      gable(x - 9, z - 6, x + 9, z + 6, b + 6.5, 3.5, col(0x4a4a4a), col(0xa83a2a));
      box(x - 2.5, b, z + 6, x + 2.5, b + 4.5, z + 6.1, col(0xf0eadc), false);
      if (addCol) addCollider(x - 9, z - 6, x + 9, z + 6, b + 10);
      box(x + 12, b, z - 4, x + 16, b + 13, z, col(0xbfc3c6)); prop.box(x + 11.8, b + 13, z - 4.2, x + 16.2, b + 13.6, z + 0.2, col(0x8a8e92));
      F('house').walls(x - 22, b, z - 4, x - 13, b + 5.5, z + 4, col(0xf2ead8), 32, 24, 0.25, 0);
      gable(x - 22, z - 4, x - 13, z + 4, b + 5.5, 2.4, col(0x3a3d42), col(0xf2ead8));
      if (addCol) addCollider(x - 22, z - 4, x - 13, z + 4, b + 8);
      // fence along the yard
      for (let f = -26; f <= 20; f += 2.5) prop.box(x + f, b, z + 12, x + f + 0.15, b + 1.3, z + 12.15, col(0xd8d0c0));
      prop.box(x - 26, b + 1, z + 12, x + 20, b + 1.15, z + 12.12, col(0xd8d0c0));
      if (addCol) G.world.parkingSpots.push({ x: x - 10, z: z + 8, h: Math.PI / 2 });
    } else if (dom === 'desert') { // trailer + water tower
      F('warehouse').walls(x - 6, b, z - 2, x + 6, b + 3, z + 2, col(0xd8d4c8), 32, 24);
      prop.top(x - 6, z - 2, x + 6, z + 2, b + 3, col(0xb8b4a8));
      if (addCol) addCollider(x - 6, z - 2, x + 6, z + 2, b + 3);
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(x + 10 + dx * 1.6, b, z + dz * 1.6, x + 10.3 + dx * 1.6, b + 8, z + 0.3 + dz * 1.6, col(0x6b4a2a), false);
      prop.box(x + 7.8, b + 8, z - 2.2, x + 12.6, b + 11, z + 2.6, col(0x8a6a48));
      if (addCol) addCollider(x + 8, z - 2, x + 12.4, z + 2.4, b + 11);
    } else if (dom === 'swamp') { // shack on stilts
      const fl = Math.max(b + 1.6, SEA + 1.4);
      for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) prop.box(x + dx - 0.15, b - 1, z + dz - 0.15, x + dx + 0.15, fl, z + dz + 0.15, col(0x4a3a2a));
      F('house').walls(x - 3.5, fl, z - 3.5, x + 3.5, fl + 3, z + 3.5, col(0x8a7a5a), 32, 24, 0.5, 0);
      gable(x - 3.5, z - 3.5, x + 3.5, z + 3.5, fl + 3, 1.8, col(0x5a5a4a), col(0x8a7a5a));
      prop.box(x - 4.5, fl - 0.2, z + 3.5, x + 4.5, fl, z + 5.5, col(0x5a4a36));
      if (addCol) addCollider(x - 3.5, z - 3.5, x + 3.5, z + 3.5, fl + 5, b - 1);
    } else if (dom !== 'mtn' || lo < 90) { // log cabin
      F('brick').walls(x - 6, b, z - 4.5, x + 6, b + 4, z + 4.5, col(0x8a5a36), 32, 24);
      gable(x - 6, z - 4.5, x + 6, z + 4.5, b + 4, 2.6, col(0x3d4a3a), col(0x8a5a36));
      prop.box(x - 0.7, b, z + 4.5, x + 0.7, b + 2.2, z + 4.6, col(0x3a2414));
      prop.box(x + 3, b + 4, z - 1, x + 4, b + 7.5, z, col(0x6a6a6a));
      if (addCol) addCollider(x - 6, z - 4.5, x + 6, z + 4.5, b + 6.6);
      if (addCol) G.world.parkingSpots.push({ x: x + 10, z: z + 3, h: 0 });
    } else placed--;
  }
  for (const s in fac) if (!fac[s].empty) group.add(fac[s].mesh(M.facadeMats[s]));
  if (!roof.empty) group.add(roof.mesh(M.roofMat));
  if (!prop.empty) group.add(prop.mesh(M.propMat));
}

function disposeTile(t) {
  scene.remove(t.group);
  if (!t.sea) t.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  tiles.delete(t.k);
}

// ---------- towns ----------
function buildTowns() {
  const M = G.world.mats, poi = G.world.poi, rng = mulberry32(4242);
  const col = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k), white = new THREE.Color(1, 1, 1);
  for (const T of TOWNS) {
    const fac = {}, roof = new MB(), prop = new MB(), sw = new MB(), road = new MB(), inter = new MB(), grp = new THREE.Group();
    const F = (s) => (fac[s] = fac[s] || new MB());
    const lamps = [], trees = [];
    const sign = (text, x, y, z, w, h, bg, fg, acc, ry = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: TX.signTexture(text, bg, fg, acc), toneMapped: false }));
      m.position.set(x, y, z); m.rotation.y = ry; grp.add(m);
    };
    const [i0, j0, i1, j1] = T.r, hw = ROAD / 2, ry = 0.04;
    // streets
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const x = roadC(i), z = roadC(j);
      inter.quad([x - hw, ry, z + hw], [x + hw, ry, z + hw], [x + hw, ry, z - hw], [x - hw, ry, z - hw], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], white);
      if (i < i1) { const xa = x + hw, xb = roadC(i + 1) - hw, L = (xb - xa) / 32; road.quad([xa, ry, z + hw], [xb, ry, z + hw], [xb, ry, z - hw], [xa, ry, z - hw], [0, 1, 0], [1, 0, 1, L, 0, L, 0, 0], white); }
      if (j < j1) { const za = z + hw, zb = roadC(j + 1) - hw, L = (zb - za) / 32; road.quad([x - hw, ry, zb], [x + hw, ry, zb], [x + hw, ry, za], [x - hw, ry, za], [0, 1, 0], [0, 0, 1, 0, 1, L, 0, L], white); }
      for (const t of [20, 60]) {
        if (i < i1) lamps.push({ x: x + t, z: z + hw + 0.7, ry: Math.PI });
        if (j < j1) lamps.push({ x: x - hw - 0.7, z: z + t, ry: Math.PI / 2 });
      }
    }
    // blocks
    const shops = [...T.shops], order = [[1, 1], [2, 1], [1, 2], [2, 2], [0, 1], [3, 2]];
    const shopAt = new Map(); order.forEach(([a, b], n) => { if (n < shops.length) shopAt.set(a + ',' + b, shops[n]); });
    for (let bi = i0; bi < i1; bi++) for (let bj = j0; bj < j1; bj++) {
      const br = blockRect(bi, bj), e = 0.04;
      // sidewalk ring (flush with the ground) + grass inside comes from the terrain
      sw.top(br.x0, br.z0, br.x1, br.z0 + 3, e, white); sw.top(br.x0, br.z1 - 3, br.x1, br.z1, e, white);
      sw.top(br.x0, br.z0 + 3, br.x0 + 3, br.z1 - 3, e, white); sw.top(br.x1 - 3, br.z0 + 3, br.x1, br.z1 - 3, e, white);
      const kind = shopAt.get((bi - i0) + ',' + (bj - j0));
      const cx = br.cx, front = br.z1 - 5;
      const shop = (...o) => shopFront({ F, roof, prop, sign }, cx, front, ...o);
      if (kind === 'store') { const p = shop(20, 14, 6, 'stucco', col(0xffffff), '24/7 MART', '#13803d', '#ffffff', '#ffcf20', kind); poi.stores.push({ pos: p, counter: p.counter, block: br }); G.world.parkingSpots.push({ x: cx - 17, z: front + 0.5, h: 0 }); }
      else if (kind === 'burger') { const p = shop(20, 16, 6, 'stucco', col(0xffe0c0), 'BIG BITE BURGERS', '#c62828', '#ffeb3b', '#ffeb3b', kind); poi.burgers.push(p); }
      else if (kind === 'gunshop') { const p = shop(18, 14, 6, 'brick', col(0xbfa48f), 'AMMO & ARMS', '#1b1b1b', '#ff5a1f', '#ff5a1f', kind); poi.gunshops.push(p); }
      else if (kind === 'clinic') { const p = shop(28, 20, 9, 'modern', col(0xffffff), '+ CLINIC', '#ffffff', '#d11a2a', '#d11a2a'); poi.hospitals.push({ pos: p, spawn: { x: p.x + 6, y: 0, z: p.z + 1 } }); }
      else if (kind === 'sheriff') {
        const p = shop(26, 18, 8, 'office', col(0xdfe6ef), 'SHERIFF', '#1d3f8f', '#ffffff', '#ffffff');
        poi.police.push({ pos: p, spawn: { x: p.x - 6, y: 0, z: p.z + 1 }, name: T.name.toUpperCase() + ' SHERIFF' });
        G.world.parkingSpots.push({ x: cx - 22, z: front - 4, h: 0, police: true }, { x: cx + 22, z: front - 4, h: 0, police: true });
      } else if (kind === 'gas') { // fuel station: canopy, pumps, kiosk
        const c0 = col(0xf2f2f2), red = col(0xd22b2b);
        prop.box(cx - 12, 5, br.z1 - 26, cx + 12, 5.8, br.z1 - 10, c0); prop.box(cx - 12.05, 5, br.z1 - 26.05, cx + 12.05, 5.4, br.z1 - 9.95, red);
        for (const dx of [-8, 0, 8]) {
          box2(prop, cx + dx - 0.25, 0, br.z1 - 18.25, cx + dx + 0.25, 5, br.z1 - 17.75, col(0xdddddd));
          prop.box(cx + dx - 0.6, 0, br.z1 - 21, cx + dx + 0.6, 1.6, br.z1 - 20.2, red); prop.box(cx + dx - 0.6, 0, br.z1 - 15.8, cx + dx + 0.6, 1.6, br.z1 - 15, red);
        }
        F('modern').walls(cx - 8, 0, br.z0 + 6, cx + 8, 4.5, br.z0 + 16, col(0xffffff), 32, 24);
        roof.top(cx - 8, br.z0 + 6, cx + 8, br.z0 + 16, 4.5, col(0x8a8884), 6);
        addCollider(cx - 8, br.z0 + 6, cx + 8, br.z0 + 16, 4.5);
        sign('FUEL', cx, 5.4, br.z1 - 9.9, 5, 1.2, '#d22b2b', '#ffffff', '#ffd23f');
        G.world.parkingSpots.push({ x: cx - 4, z: br.z1 - 18, h: 0 });
      }
      // houses fill the rest (two at the back of shop blocks, four in plain blocks)
      const lots = kind ? (kind === 'gas' ? [] : [[0, 0], [1, 0]]) : [[0, 0], [1, 0], [0, 1], [1, 1]];
      for (const [a, b] of lots) {
        const lx0 = br.x0 + 3 + a * 29, lz0 = br.z0 + 3 + b * 29, front2 = b === 0 ? 'n' : 's';
        const w = 11.8 + rng() * 2.4, d = 9.8 + rng() * 1.2, hx = lx0 + 14.5 - w / 2 + (rng() - 0.5) * 3;
        const hz0 = front2 === 'n' ? lz0 + 6 : lz0 + 29 - 6 - d;
        house(F('house'), roof, prop, hx, hz0, hx + w, hz0 + d, rng() < 0.25 ? 2 : 1, rng() < 0.5, front2, rng, col);
        trees.push({ x: lx0 + (a ? 24 : 4), z: lz0 + 14 + (rng() - 0.5) * 8, s: 0.8 + rng() * 0.5 });
        if (rng() < 0.5) G.world.parkingSpots.push({ x: hx + w + 3, z: front2 === 'n' ? lz0 + 4 : lz0 + 25, h: 0 });
      }
    }
    // welcome sign on the road into town
    const sx = T.x0 - 30, sz = roadC(Math.round((j0 + j1) / 2)) + 14;
    prop.box(sx - 3.2, 0, sz - 0.1, sx - 3, 3.2, sz + 0.1, col(0x5a4a3a)); prop.box(sx + 3, 0, sz - 0.1, sx + 3.2, 3.2, sz + 0.1, col(0x5a4a3a));
    sign('WELCOME TO ' + T.name.toUpperCase(), sx, 2.6, sz + 0.12, 7, 1.4, '#1e4d2b', '#ffffff', '#ffd23f');
    for (const s in fac) if (!fac[s].empty) grp.add(fac[s].mesh(M.facadeMats[s]));
    grp.add(roof.mesh(M.roofMat), prop.finish(M.propMat), sw.mesh(M.swMat, false, true), road.mesh(M.roadMat, false, true), inter.mesh(M.interMat, false, true));
    // street lamps & yard trees
    const by = new Map(), at = (l) => { const i = Math.floor(l.x / 80), j = Math.floor(l.z / 80), k = 't' + i + ',' + j; if (!by.has(k)) by.set(k, { x: i * 80, z: j * 80, L: { lamp: [], lampHead: [], tree: [] } }); return by.get(k).L; };
    for (const l of lamps) { const it = { x: l.x, y: 0, z: l.z, ry: l.ry }; at(l).lamp.push(it); at(l).lampHead.push(it); }
    trees.forEach((t, n) => { at(t).tree.push({ x: t.x, y: 0, z: t.z, s: t.s, ry: n * 1.7 }); addCollider(t.x - 0.3, t.z - 0.3, t.x + 0.3, t.z + 0.3, 5); });
    for (const [k, c] of by) addCell(k, c.x, c.z, 80, c.L);
    scene.add(grp);
    townGroups.push({ grp, x: T.cx, z: T.cz });
  }
}
// A shop front facing south at (cx, front); walk-in when the type has an inside.
export function shopFront({ F, roof, prop, sign }, cx, front, w, d, h, style, tint, txt, bg, fg, acc, type) {
  const col = (hex) => new THREE.Color(hex);
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = front - d;
  const b = SHOPS[type] && addBuilding({ x0, z0, x1, z1: front, base: 0.12, sink: 0.2, top: h, roof: 0.6, front: 's', kind: type, lh: 3.6, doorW: 2.2, doorH: 2.5, door: 0x2a3a48, prop });
  if (b) shellWalls(F(style), b, tint, 32, 24); else F(style).walls(x0, 0, z0, x1, h, front, tint, 32, 24);
  roof.top(x0, z0, x1, front, h, col(0x8a8884), 6);
  prop.box(x0, h, z0, x1, h + 0.6, z0 + 0.3, tint.clone().multiplyScalar(0.7)); prop.box(x0, h, front - 0.3, x1, h + 0.6, front, tint.clone().multiplyScalar(0.7));
  const fc = col(0x1c1f24);
  if (b) { prop.box(cx - 1.25, 0, front, cx - 1.1, 2.77, front + 0.12, fc); prop.box(cx + 1.1, 0, front, cx + 1.25, 2.77, front + 0.12, fc); prop.box(cx - 1.1, 2.62, front, cx + 1.1, 2.77, front + 0.12, fc); } else prop.box(cx - 1.5, 0, front, cx + 1.5, 3, front + 0.15, fc);
  prop.box(x0 + 1.5, 0.4, front, cx - 2.2, 2.6, front + 0.12, col(0x9fc6e0)); prop.box(cx + 2.2, 0.4, front, x1 - 1.5, 2.6, front + 0.12, col(0x9fc6e0));
  if (!b) addCollider(x0, z0, x1, front, h + 0.6);
  if (txt) sign(txt, cx, h - 1.3, front + 0.1, Math.min(w - 2, 4 + txt.length * 0.75), 1.8, bg, fg, acc);
  return { x: cx, y: 0, z: front + 2.5, counter: b ? b.counter : undefined };
}
function box2(mb, x0, y0, z0, x1, y1, z1, c) { mb.box(x0, y0, z0, x1, y1, z1, c, 2); }
export function house(fac, roof, prop, x0, z0, x1, z1, floors, ridgeX, front, rng, col) {
  const base = 0.12, top = base + floors * 3;
  const tint = new THREE.Color().setHSL([0.08, 0.12, 0.55, 0.33, 0, 0.6][Math.floor(rng() * 6)], 0.25 + rng() * 0.2, 0.78 + rng() * 0.12);
  const uo = Math.floor(rng() * 8) / 8;
  const rc = col([0x5a3a2a, 0x3a3d42, 0x7a2e22, 0x2e3a4a, 0x4a4a4a][Math.floor(rng() * 5)]);
  const oh = 0.45, rh = 2.2 + rng() * 0.8, gc = tint.clone().multiplyScalar(0.95);
  if (ridgeX) {
    const zm = (z0 + z1) / 2;
    roof.quad([x0 - oh, top, z1 + oh], [x1 + oh, top, z1 + oh], [x1 + oh, top + rh, zm], [x0 - oh, top + rh, zm], null, [0, 0, 3, 0, 3, 1, 0, 1], rc);
    roof.quad([x1 + oh, top, z0 - oh], [x0 - oh, top, z0 - oh], [x0 - oh, top + rh, zm], [x1 + oh, top + rh, zm], null, [0, 0, 3, 0, 3, 1, 0, 1], rc);
    prop.tri([x0, top, z0], [x0, top, z1], [x0, top + rh, zm], gc); prop.tri([x1, top, z1], [x1, top, z0], [x1, top + rh, zm], gc);
  } else {
    const xm = (x0 + x1) / 2;
    roof.quad([x1 + oh, top, z1 + oh], [x1 + oh, top, z0 - oh], [xm, top + rh, z0 - oh], [xm, top + rh, z1 + oh], null, [0, 0, 3, 0, 3, 1, 0, 1], rc);
    roof.quad([x0 - oh, top, z0 - oh], [x0 - oh, top, z1 + oh], [xm, top + rh, z1 + oh], [xm, top + rh, z0 - oh], null, [0, 0, 3, 0, 3, 1, 0, 1], rc);
    prop.tri([x0, top, z1], [x1, top, z1], [xm, top + rh, z1], gc); prop.tri([x1, top, z0], [x0, top, z0], [xm, top + rh, z0], gc);
  }
  const door = [0x6b3a1e, 0x1e3a6b, 0x7a1e1e, 0x2a4a2a][Math.floor(rng() * 4)];
  const b = addBuilding({ x0, z0, x1, z1, base, sink: 0.2, top, roof: rh, front, kind: 'house', levels: floors, door, prop });
  shellWalls(fac, b, tint, 32, 24, uo, 0);
}

// ---------- setup ----------
export function buildCountry(sc) {
  scene = sc;
  VEG = vegGeometry();
  vegMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  for (const k in VEG) scatterType(k, VEG[k][0], vegMat, { far: VEGFAR[k], cast: VEG[k][2] ? 'high' : false });
  // subtle detail texture so the ground isn't flat colour
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), img = x.createImageData(128, 128), rr = mulberry32(99);
  for (let i = 0; i < img.data.length; i += 4) { const v = 215 + rr() * 40; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  x.putImageData(img, 0, 0);
  const dt = TX.toTex(c); dt.anisotropy = 4;
  terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: dt, roughness: 0.97 });
  // sea / lakes / swamp water: one plane that follows the camera
  water = new THREE.Mesh(new THREE.PlaneGeometry(2600, 2600, 104, 104), new THREE.MeshStandardMaterial({ color: 0x1f5f86, roughness: 0.12, metalness: 0.35, transparent: true, opacity: 0.88 }));
  water.rotation.x = -Math.PI / 2; water.position.y = SEA; water.renderOrder = 1; scene.add(water);
  { // ripples: a small tiling normal map that drifts (12.5 m per tile, so it stays put when the plane follows you)
    const n = 128, wc = document.createElement('canvas'); wc.width = wc.height = n;
    const wx = wc.getContext('2d'), im = wx.createImageData(n, n), T2 = (Math.PI * 2) / n, H = new Float32Array(n * n), rw = mulberry32(7), W = [];
    for (let k = 0; k < 14; k++) W.push([Math.round((rw() - 0.5) * 12), Math.round((rw() - 0.5) * 12) || 1, rw() * 6.28, 0.5 + rw() * 0.5]);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) for (const [a, b, p, s] of W) H[j * n + i] += (s * Math.sin((a * i + b * j) * T2 + p)) / (1 + Math.hypot(a, b) * 0.35);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const dx = H[j * n + ((i + 1) % n)] - H[j * n + ((i + n - 1) % n)], dy = H[((j + 1) % n) * n + i] - H[((j + n - 1) % n) * n + i], o = (j * n + i) * 4;
      im.data[o] = 128 - dx * 70; im.data[o + 1] = 128 + dy * 70; im.data[o + 2] = 235; im.data[o + 3] = 255;
    }
    wx.putImageData(im, 0, 0);
    waves = new THREE.CanvasTexture(wc); waves.wrapS = waves.wrapT = THREE.RepeatWrapping; waves.repeat.set(208, 208); waves.anisotropy = 4;
    water.material.normalMap = waves; water.material.normalScale.set(0.24, 0.24);
  }
  // the island's edge (far out at sea)
  const E = WH - 120;
  addCollider(-E - 10, -E - 10, E + 10, -E, 200); addCollider(-E - 10, E, E + 10, E + 10, 200);
  addCollider(-E - 10, -E, -E, E, 200); addCollider(E, -E, E + 10, E, 200);
  extraCollide.fn = collideTrunks;
  // road pieces outside the city and the towns, bucketed by tile
  edgesByTile = new Map(); nodesByTile = new Map();
  const tileOf = (x, z) => tkey(Math.floor((x + WH) / TSZ), Math.floor((z + WH) / TSZ));
  const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  for (const [a, b] of ROAD_EDGES) {
    if (cityNode(a) && cityNode(b)) continue;
    const ta = townOfNode(a); if (ta && ta === townOfNode(b)) continue;
    push(edgesByTile, tileOf((roadC(a.i) + roadC(b.i)) / 2, (roadC(a.j) + roadC(b.j)) / 2), [a, b]);
  }
  for (const n of ROAD_NODES) if (!cityNode(n) && !townOfNode(n)) push(nodesByTile, tileOf(roadC(n.i), roadC(n.j)), n);
  buildTowns();
  buildSeaPlaces();
  G.terrain = { tiles, trunks, water, mat: terrainMat };
}

// Stream tiles around the camera: build the nearest missing one each frame, hide/free far ones.
export function updateTerrain(cam, far, first = false) {
  water.position.x = Math.round(cam.x / 25) * 25; water.position.z = Math.round(cam.z / 25) * 25;
  waves.offset.set((G.time * 0.03) % 1, (G.time * 0.021) % 1);
  // murky green water in the swamp, blue elsewhere
  const sw = inCity(cam.x, cam.z) ? 0 : biome(cam.x, cam.z).swamp;
  const swk = smooth(0.2, 0.7, sw);
  water.material.color.copy(WATER_BLUE).lerp(WATER_SWAMP, swk); water.material.roughness = 0.12 + swk * 0.5;
  const vegFar = G.quality === 'low' ? 340 : G.quality === 'medium' ? 440 : 540; // about where the haze hides everything
  const rectD = (x0, z0) => Math.hypot(Math.max(x0 - cam.x, 0, cam.x - x0 - TSZ), Math.max(z0 - cam.z, 0, cam.z - z0 - TSZ));
  for (const t of tiles.values()) {
    const d = rectD(t.x0, t.z0);
    if (d > far + 700) { disposeTile(t); continue; }
    t.group.visible = d < far;
  }
  for (const tg of townGroups) tg.grp.visible = Math.hypot(tg.x - cam.x, tg.z - cam.z) < far + 260;
  const ti0 = clamp(Math.floor((cam.x - far + WH) / TSZ), 0, NT - 1), ti1 = clamp(Math.floor((cam.x + far + WH) / TSZ), 0, NT - 1);
  const tj0 = clamp(Math.floor((cam.z - far + WH) / TSZ), 0, NT - 1), tj1 = clamp(Math.floor((cam.z + far + WH) / TSZ), 0, NT - 1);
  let budget = first ? 99 : 1, t0 = performance.now(), busy = false;
  while (budget-- > 0) {
    let best = null, bd = Infinity;
    for (let ti = ti0; ti <= ti1; ti++) for (let tj = tj0; tj <= tj1; tj++) {
      if (tiles.has(tkey(ti, tj))) continue;
      const d = rectD(-WH + ti * TSZ, -WH + tj * TSZ);
      if (d < far && d < bd) { bd = d; best = [ti, tj]; }
    }
    if (!best) break;
    // spread the work: heights one frame, the mesh the next (smoother while driving)
    busy = !first;
    if (!first && !hcache.has(tkey(best[0], best[1]))) { tileHeights(best[0], best[1]); break; }
    const t = buildTile(best[0], best[1]);
    t.group.visible = bd < far;
    if (!first && performance.now() - t0 > 6) break;
  }
  if (busy && !(ring.length > ringI && ring[ringI][0] < 130)) return; // ground first, plants next frame
  if (!inCity(cam.x, cam.z) || LAND - Math.max(Math.abs(cam.x), Math.abs(cam.z)) < vegFar) updateVegetation(cam, vegFar, first);
}

// ---------- world map (top-down image of the island) ----------
export function renderWorldMap(size = 2560) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d');
  const R = 768, small = document.createElement('canvas'); small.width = small.height = R;
  const sx = small.getContext('2d'), img = sx.createImageData(R, R), step = (2 * WH) / R;
  const hrow = new Float32Array(R);
  for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
    const wx = -WH + (i + 0.5) * step, wz = -WH + (j + 0.5) * step, h = terrainHeight(wx, wz);
    const hl = i > 0 ? hrow[i - 1] : h, hu = hrow[i];
    hrow[i] = h;
    const o = (j * R + i) * 4;
    if (h < SEA) {
      const deep = clamp((SEA - h) / 10, 0, 1);
      img.data[o] = 52 - deep * 12; img.data[o + 1] = 110 - deep * 25; img.data[o + 2] = 140 - deep * 15;
    } else {
      groundColor(_c, wx, wz, h, 1);
      _c.convertLinearToSRGB();
      const shade = clamp(1 + ((h - hl) + (h - hu)) * 0.012, 0.7, 1.25);
      img.data[o] = clamp(_c.r * 255 * shade * 0.85, 0, 255); img.data[o + 1] = clamp(_c.g * 255 * shade * 0.85, 0, 255); img.data[o + 2] = clamp(_c.b * 255 * shade * 0.85, 0, 255);
    }
    img.data[o + 3] = 255;
  }
  sx.putImageData(img, 0, 0);
  x.imageSmoothingEnabled = true; x.drawImage(small, 0, 0, size, size);
  const Sc = size / (2 * WH), tx = (v) => (v + WH) * Sc;
  // highways and town streets
  x.strokeStyle = '#55585d'; x.lineCap = 'square'; x.lineWidth = Math.max(2, ROAD * Sc * 1.6);
  x.beginPath();
  for (const [a, b] of ROAD_EDGES) { if (cityNode(a) && cityNode(b)) continue; x.moveTo(tx(roadC(a.i)), tx(roadC(a.j))); x.lineTo(tx(roadC(b.i)), tx(roadC(b.j))); }
  x.stroke();
  x.fillStyle = 'rgba(70,72,78,0.95)';
  for (const cc of colliders) {
    if (inCity(cc.x0, cc.z0) || cc.x1 - cc.x0 > 200 || cc.z1 - cc.z0 > 200 || cc.x1 - cc.x0 < 1 || cc.wall || cc.cars) continue;
    x.fillRect(tx(cc.x0), tx(cc.z0), Math.max(1, (cc.x1 - cc.x0) * Sc), Math.max(1, (cc.z1 - cc.z0) * Sc));
  }
  x.fillStyle = '#9a7a52';
  for (const d of deckList) x.fillRect(tx(d.x0), tx(d.z0), Math.max(1.5, (d.x1 - d.x0) * Sc), Math.max(1.5, (d.z1 - d.z0) * Sc));
  return { canvas: c, scale: Sc, offset: WH };
}
