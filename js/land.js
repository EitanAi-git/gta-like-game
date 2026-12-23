// The island around Harbor City: world size, road network (city grid + highways + country towns),
// terrain height and biomes. Pure math, no three.js, so every module can use it.
import { clamp } from './util.js';

export const N = 28, CELL = 80, ROAD = 16, BLOCK = 64, SW = 4, HALF = (N * CELL) / 2, LANE = 3.8;
export const LAND = HALF + 80; // edge of the city's beach ring
export const WH = 8480;        // half-size of the island (about 17 km across, ~50x the old land area)
export const SEA = -0.8;       // water level
export const TSZ = 640, TRES = 10; // terrain tile size and grid spacing (metres)
export const roadC = (i) => -HALF + i * CELL;
export const inCity = (x, z) => Math.abs(x) < LAND && Math.abs(z) < LAND;

// ---------- road network ----------
// Highways on the 80 m road lattice: [axis, fixed index, from, to]. 'h' runs along x (fixed j), 'v' along z (fixed i).
export const HIGHWAYS = [
  ['h', 14, -72, 0], ['h', 14, 28, 100], ['v', 14, -72, 0], ['v', 14, 28, 100], // the cross out of the city
  ['h', -36, -36, 64], ['h', 64, -36, 64], ['v', -36, -36, 64], ['v', 64, -36, 64], // ring road (~4 km out)
  ['h', -72, -72, 100], ['h', 100, -72, 100], ['v', -72, -72, 100], ['v', 100, -72, 100], // coast road (~7 km out)
];
// Country towns: node rectangles [i0, j0, i1, j1] (4x4 blocks each).
export const TOWNS = [
  { name: 'Pinewood', r: [12, -52, 16, -48], shops: ['store', 'burger', 'clinic', 'sheriff', 'gas'] },
  { name: 'Timber Creek', r: [-52, 12, -48, 16], shops: ['store', 'gunshop', 'clinic', 'gas'] },
  { name: 'Dust Hollow', r: [-40, 60, -36, 64], shops: ['store', 'burger', 'gunshop', 'sheriff', 'gas'] },
  { name: 'Bayou Springs', r: [12, 76, 16, 80], shops: ['store', 'burger', 'clinic', 'gas'] },
  { name: 'Lakeside', r: [76, 12, 80, 16], shops: ['store', 'burger', 'clinic', 'gunshop', 'gas'] },
];
for (const t of TOWNS) {
  const [i0, j0, i1, j1] = t.r;
  t.x0 = roadC(i0); t.z0 = roadC(j0); t.x1 = roadC(i1); t.z1 = roadC(j1);
  t.cx = (t.x0 + t.x1) / 2; t.cz = (t.z0 + t.z1) / 2;
}
export const REGIONS = [
  { name: 'Frostpeak Mountains', x: 0, z: -6300 },
  { name: 'Whispering Woods', x: -5600, z: -1600 },
  { name: 'Sundown Desert', x: -5200, z: 4600 },
  { name: 'Blackwater Swamp', x: 2400, z: 5600 },
  { name: 'Hollow Dead Forest', x: 4300, z: 3300 },
  { name: 'Greenfield Farms', x: 5600, z: -1800 },
  { name: 'Harbor Bay', x: LAND + 450, z: 560 },
];

const nk = (i, j) => (i + 500) * 2000 + (j + 500);
const ADJ = new Map(), EDGE = new Set();
export const ROAD_NODES = [];
function addNode(i, j) { const k = nk(i, j); if (!ADJ.has(k)) { ADJ.set(k, []); ROAD_NODES.push({ i, j }); } return k; }
function link(a, b) {
  const ka = addNode(a.i, a.j), kb = addNode(b.i, b.j), e = ka < kb ? ka + ':' + kb : kb + ':' + ka;
  if (EDGE.has(e)) return;
  EDGE.add(e); ADJ.get(ka).push({ i: b.i, j: b.j }); ADJ.get(kb).push({ i: a.i, j: a.j });
}
function gridLinks(i0, j0, i1, j1) {
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    if (i < i1) link({ i, j }, { i: i + 1, j }); if (j < j1) link({ i, j }, { i, j: j + 1 });
  }
}
gridLinks(0, 0, N, N);
for (const [ax, k, a, b] of HIGHWAYS) for (let t = a; t < b; t++) ax === 'h' ? link({ i: t, j: k }, { i: t + 1, j: k }) : link({ i: k, j: t }, { i: k, j: t + 1 });
for (const t of TOWNS) gridLinks(...t.r);
// every edge once, for building road meshes
export const ROAD_EDGES = [...EDGE].map((e) => e.split(':').map(Number)).map(([a, b]) => [
  { i: Math.floor(a / 2000) - 500, j: (a % 2000) - 500 }, { i: Math.floor(b / 2000) - 500, j: (b % 2000) - 500 }]);

export const isRoadNode = (i, j) => ADJ.has(nk(i, j));
export const cityNode = (n) => n.i >= 0 && n.j >= 0 && n.i <= N && n.j <= N;
export function townOfNode(n) { for (const t of TOWNS) if (n.i >= t.r[0] && n.i <= t.r[2] && n.j >= t.r[1] && n.j <= t.r[3]) return t; return null; }
export function townAt(x, z, m = 0) { for (const t of TOWNS) if (x > t.x0 - m && x < t.x1 + m && z > t.z0 - m && z < t.z1 + m) return t; return null; }
export function neighbors(n) { return ADJ.get(nk(n.i, n.j)) || []; }
export function nearestNode(x, z) {
  const i = Math.round((x + HALF) / CELL), j = Math.round((z + HALF) / CELL);
  if (ADJ.has(nk(i, j))) return { i, j };
  let best = null, bd = Infinity;
  for (const n of ROAD_NODES) {
    const dx = roadC(n.i) - x, dz = roadC(n.j) - z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = n; }
  }
  return { i: best.i, j: best.j };
}
// BFS on the road graph (uniform edge cost). Returns list of nodes from a to b.
export function findPath(a, b) {
  const prev = new Map(), ka = nk(a.i, a.j), kb = nk(b.i, b.j);
  const q = [a]; let qi = 0; prev.set(ka, -1);
  while (qi < q.length) {
    const n = q[qi++];
    if (n.i === b.i && n.j === b.j) break;
    for (const m of neighbors(n)) { const k = nk(m.i, m.j); if (!prev.has(k)) { prev.set(k, nk(n.i, n.j)); q.push(m); } }
  }
  if (!prev.has(kb)) return [a];
  const path = [];
  let k = kb;
  while (k !== -1) { path.push({ i: Math.floor(k / 2000) - 500, j: (k % 2000) - 500 }); k = prev.get(k); }
  return path.reverse();
}
// Random point on a traffic lane between minD and maxD from (px,pz).
export function randomLaneSpot(px, pz, minD, maxD, tries = 40) {
  const lim = maxD + CELL, cand = [];
  for (const n of ROAD_NODES) {
    const dx = roadC(n.i) - px, dz = roadC(n.j) - pz;
    if (Math.abs(dx) < lim && Math.abs(dz) < lim) cand.push(n);
  }
  if (!cand.length) return null;
  for (let k = 0; k < tries; k++) {
    const a = cand[Math.floor(Math.random() * cand.length)], nb = neighbors(a), b = nb[Math.floor(Math.random() * nb.length)];
    const dx = Math.sign(b.i - a.i), dz = Math.sign(b.j - a.j);
    const t = 14 + Math.random() * (CELL - 28);
    const x = roadC(a.i) + dx * t - dz * LANE, z = roadC(a.j) + dz * t + dx * LANE;
    const d = Math.hypot(x - px, z - pz);
    if (d >= minD && d <= maxD) return { x, z, h: Math.atan2(dx, dz), a: { i: a.i, j: a.j }, b: { i: b.i, j: b.j } };
  }
  return null;
}
// Distance to the nearest highway or town (terrain is flattened next to roads).
export function distRoad(x, z) {
  let d = Infinity;
  for (const [ax, k, a, b] of HIGHWAYS) {
    const c = roadC(k), s0 = roadC(a), s1 = roadC(b);
    const along = ax === 'h' ? x : z, across = ax === 'h' ? z : x;
    const o = along < s0 ? s0 - along : along > s1 ? along - s1 : 0, dd = Math.hypot(o, across - c);
    if (dd < d) d = dd;
  }
  for (const t of TOWNS) {
    const dx = Math.max(t.x0 - x, 0, x - t.x1), dz = Math.max(t.z0 - z, 0, z - t.z1), dd = Math.hypot(dx, dz);
    if (dd < d) d = dd;
  }
  return d;
}

// ---------- noise ----------
function hash(i, j) {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export const hash2 = hash;
function vnoise(x, z) {
  const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, z, oct = 4) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let k = 0; k < oct; k++) { s += a * vnoise(x * f + k * 17.31, z * f - k * 9.13); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------- biomes ----------
// Weights of each biome at a point: mountains (north), forest (west), desert (south-west),
// swamp (south), dead forest (south-east), farms & lakes (east) and meadows in between.
const W = { mtn: 0, forest: 0, desert: 0, swamp: 0, farm: 0, dead: 0, meadow: 0 };
const DEAD = { x: 4300, z: 3300 }; // the dead forest, between the farms and the swamp
export function biome(x, z) {
  const wx = x + (fbm(x * 0.0004 + 50, z * 0.0004) - 0.5) * 1800, wz = z + (fbm(x * 0.0004, z * 0.0004 + 80) - 0.5) * 1800;
  const mtn = smooth(2300, 4000, -wz);
  const desertZ = smooth(900, 2300, wz);
  const desert = smooth(1500, 3000, -wx) * desertZ;
  const swamp = smooth(2300, 3800, wz) * (1 - smooth(1500, 3000, -wx));
  const forest = smooth(1700, 3200, -wx) * (1 - desertZ) * (1 - mtn);
  const farm = smooth(1700, 3200, wx) * (1 - mtn) * (1 - swamp);
  const dead = 1 - smooth(1350, 2050, Math.hypot(wx - DEAD.x, wz - DEAD.z)), live = 1 - dead;
  const sum = (mtn + desert + swamp + forest + farm) * live + dead, meadow = Math.max(0, 1 - sum), tot = sum + meadow;
  const k = live / tot;
  W.mtn = mtn * k; W.forest = forest * k; W.desert = desert * k; W.swamp = swamp * k; W.farm = farm * k; W.dead = dead / tot; W.meadow = meadow / tot;
  return W;
}
export function dominant(w) {
  let best = 'meadow', bv = -1;
  for (const k in w) if (w[k] > bv) { bv = w[k]; best = k; }
  return best;
}

// Raw terrain height (no city / road shaping), metres.
function rawHeight(x, z, w) {
  let h = 0;
  if (w.meadow > 0.01) h += w.meadow * (1 + fbm(x * 0.002, z * 0.002) * 16);
  if (w.forest > 0.01) h += w.forest * (3 + fbm(x * 0.0022 + 9, z * 0.0022) * 34);
  if (w.mtn > 0.01) {
    const r = 1 - Math.abs(2 * fbm(x * 0.0011 + 3, z * 0.0011 - 7, 5) - 1);
    h += w.mtn * (20 + r * r * (120 + 260 * smooth(2600, 6000, -z)) + fbm(x * 0.004, z * 0.004) * 20);
  }
  if (w.desert > 0.01) {
    const n = fbm(x * 0.0016 + 41, z * 0.0016);
    const dune = Math.abs(Math.sin(x * 0.018 + z * 0.006 + fbm(x * 0.003, z * 0.003) * 8)) * 4;
    h += w.desert * (2 + dune + smooth(0.6, 0.64, n) * 38 + n * 6);
  }
  if (w.swamp > 0.01) h += w.swamp * (SEA + 0.5 + (fbm(x * 0.007 + 13, z * 0.007) - 0.5) * 2.8);
  if (w.farm > 0.01) h += w.farm * (1.5 + fbm(x * 0.0015 - 3, z * 0.0015) * 7);
  if (w.dead > 0.01) h += w.dead * (1.2 + fbm(x * 0.0028 + 70, z * 0.0028) * 15);
  // lakes (not in the desert or high up)
  const L = fbm(x * 0.0011 + 300, z * 0.0011 - 200, 3), lw = (1 - w.desert) * (1 - w.mtn * 0.6) * (1 - w.swamp);
  if (L > 0.6 && lw > 0) h -= (L - 0.6) * 140 * lw;
  return Math.max(h, -12);
}
// Terrain height outside the city, with roads flattened, the city ring, Harbor Bay and the open sea at the edge.
export function terrainHeight(x, z) {
  const m = Math.max(Math.abs(x), Math.abs(z));
  if (m < LAND) return -0.03;
  const w = biome(x, z);
  let h = rawHeight(x, z, w);
  const d = distRoad(x, z);
  h *= smooth(12.5, 32 + Math.abs(h) * 0.9, d); // roads and towns sit on flat ground at 0
  h *= smooth(LAND, LAND + 450, m);              // blend into the city's beach
  // Harbor Bay, east of the city by the docks
  const bay = smooth(LAND - 10, LAND + 120, x) * (1 - smooth(LAND + 650, LAND + 950, x)) * smooth(50, 220, z) * (1 - smooth(850, 1100, z));
  if (bay > 0) h = h + (-7 - h) * bay;
  // coastline: the island ends in sandy beaches and sea
  const mc = m + (fbm(x * 0.0008 + 7, z * 0.0008 + 3) - 0.5) * 700;
  const e = smooth(WH - 1000, WH - 350, mc);
  if (e > 0) h = h + (-14 - h) * e;
  return h;
}
