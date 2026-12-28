// GPS routes for the maps: roads on the main island (and round the lakes off the road), straight lines on the small islands,
// and sea lanes from dock to dock in between (by ferry or by boat).
import { SITES, siteXZ, isleAt, inCity, terrainHeight, SEA, MAIN, ROAD_EDGES, CELL, roadC } from './land.js';
import { clamp } from './util.js';

const LANE = 8850, SHORE = 8700; // sea lanes run just off the coast of the main island
const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const len = (p) => { let s = 0; for (let i = 1; i < p.length; i++) s += d2(p[i - 1], p[i]); return s; };

// ---------- on land: along the roads, then round lakes and ponds to places away from the road ----------
const OFF = 3, TURN = 15, NEAR = 60, S = 40; // a metre off the road counts as 3, a corner as 15 m; S = spacing of the off-road grid
let R = null; // the road graph, built once: node i has neighbours nb[i], nbv = 1 where that road runs along z
function roads() {
  if (R) return R;
  const id = new Map(), xs = [], zs = [], nb = [], nbv = [], spots = new Map(), edges = [];
  const node = (n) => { const k = n.i + ',' + n.j; let v = id.get(k); if (v === undefined) { id.set(k, (v = xs.length)); xs.push(roadC(n.i)); zs.push(roadC(n.j)); nb.push([]); nbv.push([]); } return v; };
  for (const [a, b] of ROAD_EDGES) {
    const p = node(a), q = node(b), v = a.i === b.i ? 1 : 0, e = edges.length; edges.push([p, q, v]);
    nb[p].push(q); nbv[p].push(v); nb[q].push(p); nbv[q].push(v);
    for (const [x, z] of [[xs[p], zs[p]], [xs[q], zs[q]], [(xs[p] + xs[q]) / 2, (zs[p] + zs[q]) / 2]]) spots.set(cell(x) * 4096 + cell(z), e);
  }
  return (R = { xs, zs, nb, nbv, spots, edges });
}
const cell = (v) => Math.round((v - roadC(0)) / S) + 1024, at = (c) => (c - 1024) * S + roadC(0);
class Heap { // smallest cost first
  constructor() { this.c = []; this.v = []; }
  push(c, v) { let i = this.c.length; while (i) { const p = (i - 1) >> 1; if (this.c[p] <= c) break; this.c[i] = this.c[p]; this.v[i] = this.v[p]; i = p; } this.c[i] = c; this.v[i] = v; }
  pop() {
    const v = this.v[0]; this.cost = this.c[0]; const c = this.c.pop(), w = this.v.pop(), n = this.c.length; if (!n) return v;
    let i = 0; for (;;) { let k = 2 * i + 1; if (k >= n) break; if (k + 1 < n && this.c[k + 1] < this.c[k]) k++; if (this.c[k] >= c) break; this.c[i] = this.c[k]; this.v[i] = this.v[k]; i = k; }
    this.c[i] = c; this.v[i] = w; return v;
  }
}
const ground = new Map();
function height(k, x, z) { let h = ground.get(k); if (h === undefined) { if (ground.size > 60000) ground.clear(); ground.set(k, (h = terrainHeight(x, z))); } return h; }
const wet = (x, z) => terrainHeight(x, z) < SEA;
function dry(a, b) { const n = Math.ceil(d2(a, b) / 15); for (let i = 1; i < n; i++) if (wet(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false; return true; }
// takes out the corners that aren't needed to stay dry
function smoothen(p) {
  const out = [p[0]]; let i = 0;
  while (i < p.length - 1) { let k = Math.min(p.length - 1, i + 14); while (k > i + 1 && !dry(p[i], p[k])) k--; out.push(p[k]); i = k; }
  return out;
}
// Ways from p to the roads: [{ x, z, e: road, cost, path: p ... road }]. Also looks for a way to `goal` that needs no road.
function access(p, goal) {
  const { xs, zs, edges, spots } = roads(), out = [];
  edges.forEach(([a, b], e) => {
    const x = clamp(p.x, Math.min(xs[a], xs[b]), Math.max(xs[a], xs[b])), z = clamp(p.z, Math.min(zs[a], zs[b]), Math.max(zs[a], zs[b])), q = { x, z }, d = d2(p, q);
    if (d < NEAR && (d < 20 || dry(p, q))) out.push({ x, z, e, cost: d * OFF, path: [p, q] });
  });
  const near = d2(p, goal); out.direct = near < NEAR && dry(p, goal) ? { cost: near * OFF, path: [p, goal] } : null;
  if (out.length) return out;
  const cost = new Map(), from = new Map(), done = new Set(), H = new Heap(), i0 = Math.floor((p.x - roadC(0)) / S) + 1024, j0 = Math.floor((p.z - roadC(0)) / S) + 1024, gk = cell(goal.x) * 4096 + cell(goal.z);
  const walk = (k) => { const r = [goal]; r.pop(); while (k !== -1) { r.push({ x: at(k >> 12), z: at(k & 4095) }); k = from.get(k); } r.push(p); return r.reverse(); };
  for (const [i, j] of [[i0, j0], [i0 + 1, j0], [i0, j0 + 1], [i0 + 1, j0 + 1]]) { const k = i * 4096 + j, q = { x: at(i), z: at(j) }, c = d2(p, q) * (dry(p, q) && !wet(q.x, q.z) ? OFF : 40); cost.set(k, c); from.set(k, -1); H.push(c, k); }
  let stop = Infinity;
  while (H.c.length && done.size < 20000) {
    const k = H.pop(), c = H.cost; if (c > stop) break; if (done.has(k)) continue; done.add(k);
    const i = k >> 12, j = k & 4095, x = at(i), z = at(j), h = height(k, x, z);
    if (k === gk && !out.direct) out.direct = { cost: c, path: [...walk(k), goal] };
    if (spots.has(k)) { out.push({ x, z, e: spots.get(k), cost: c, k }); if (stop === Infinity) stop = c * 1.5 + 600; }
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      if (!a && !b) continue; const n = (i + a) * 4096 + j + b; if (done.has(n)) continue;
      const l = (a && b ? 1.4142 : 1) * S, nx = at(i + a), nz = at(j + b), hn = height(n, nx, nz), mid = height(-(i * 2 + a) * 8192 - (j * 2 + b), (x + nx) / 2, (z + nz) / 2);
      const low = Math.min(hn, mid), w = low < SEA - 0.4 ? 40 : low < SEA ? 14 : OFF + Math.max(0, Math.abs(hn - h) / l - 0.35) * 12, m = c + l * w;
      if (m < (cost.get(n) ?? Infinity)) { cost.set(n, m); from.set(n, k); H.push(m, n); }
    }
  }
  for (const o of out) o.path = walk(o.k);
  return out;
}
function byRoad(a, b) {
  const { xs, zs, nb, nbv, edges } = roads(), A = access(a, b), B = access(b, a), n = xs.length;
  let best = Infinity, end = null; for (const [d, back] of [[A.direct, false], [B.direct, true]]) if (d && d.cost < best) { best = d.cost; end = { path: back ? [...d.path].reverse() : d.path }; }
  // state = node * 2 + direction of the road we came by, so that straight roads win over zigzags
  const cost = new Float64Array(n * 2).fill(Infinity), from = new Int32Array(n * 2).fill(-1), start = new Int32Array(n * 2).fill(-1), goals = new Map(), H = new Heap();
  B.forEach((q, bi) => { const [u, v, ax] = edges[q.e]; for (const m of [u, v]) { if (!goals.has(m)) goals.set(m, []); goals.get(m).push([bi, ax, Math.abs(xs[m] - q.x) + Math.abs(zs[m] - q.z)]); } });
  A.forEach((q, ai) => {
    const [u, v, ax] = edges[q.e]; for (const m of [u, v]) { const s = m * 2 + ax, c = q.cost + Math.abs(xs[m] - q.x) + Math.abs(zs[m] - q.z); if (c < cost[s]) { cost[s] = c; start[s] = ai; H.push(c, s); } }
    for (const r of B) if (r.e === q.e) { const c = q.cost + r.cost + d2(q, r); if (c < best) { best = c; end = { path: [...way(q), ...way(r).reverse()] }; } }
  });
  while (H.c.length) {
    const s = H.pop(), c = H.cost; if (c >= best) break; if (c > cost[s]) continue; const m = s >> 1, ax = s & 1;
    for (const [bi, gx, d] of goals.get(m) || []) { const t = c + d + B[bi].cost + (gx !== ax && d ? TURN : 0); if (t < best) { best = t; end = { s, bi }; } }
    for (let i = 0; i < nb[m].length; i++) { const t = nb[m][i] * 2 + nbv[m][i], k = c + CELL + (nbv[m][i] !== ax ? TURN : 0); if (k < cost[t]) { cost[t] = k; from[t] = s; start[t] = -1; H.push(k, t); } }
  }
  if (!end) return [a, b];
  if (end.path) return tidy(end.path.length > 3 ? smoothen(end.path) : end.path);
  const mid = []; let s = end.s; for (;;) { mid.push({ x: xs[s >> 1], z: zs[s >> 1] }); if (start[s] >= 0) break; s = from[s]; }
  return tidy([...way(A[start[s]]), ...mid.reverse(), ...way(B[end.bi]).reverse()]);
}
const way = (q) => (q.path.length > 2 ? smoothen(q.path) : q.path);
function tidy(p) { // no double points, no points in the middle of a straight road
  const out = []; for (const q of p) {
    const m = out[out.length - 1], l = out[out.length - 2]; if (m && d2(m, q) < 0.5) continue;
    if (l && ((l.x === m.x && m.x === q.x && (m.z - l.z) * (q.z - m.z) > 0) || (l.z === m.z && m.z === q.z && (m.x - l.x) * (q.x - m.x) > 0))) out.pop();
    out.push(q);
  }
  if (out.length < 2) out.push(p[p.length - 1]); return out;
}
// Which bit of land is this? The island object, 'main' or 'sea'.
function region(p) {
  const s = isleAt(p.x, p.z); if (s) return s;
  if (inCity(p.x, p.z) || Math.max(Math.abs(p.x), Math.abs(p.z)) < MAIN - 1700) return 'main';
  return terrainHeight(p.x, p.z) > SEA - 0.6 ? 'main' : 'sea';
}
// does a straight line cross the main island?
function crosses(a, b) {
  let t0 = 0, t1 = 1;
  for (const k of ['x', 'z']) {
    const d = b[k] - a[k];
    if (Math.abs(d) < 1e-6) { if (Math.abs(a[k]) >= SHORE) return false; continue; }
    const u = (-SHORE - a[k]) / d, v = (SHORE - a[k]) / d;
    t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 < t1;
}
function offshore(p) { // the point on the sea lane straight out from p
  if (Math.max(Math.abs(p.x), Math.abs(p.z)) >= LANE) return p;
  return Math.abs(p.x) > Math.abs(p.z) ? { x: Math.sign(p.x) * LANE, z: p.z } : { x: p.x, z: Math.sign(p.z || 1) * LANE };
}
const CORNERS = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, z]) => ({ x: x * LANE, z: z * LANE }));
function bySea(a, b) {
  if (Math.max(Math.abs(a.x), Math.abs(a.z)) < LANE && Math.max(Math.abs(b.x), Math.abs(b.z)) < LANE && d2(a, b) < 900) return [a, b];
  const p = offshore(a), q = offshore(b);
  let mid = null, best = Infinity;
  if (!crosses(p, q)) mid = [];
  else for (let i = 0; i < 4; i++) for (const s of [1, 3]) for (let n = 1; n <= 3; n++) { // round the coast, either way
    const c = []; for (let k = 0; k < n; k++) c.push(CORNERS[(i + s * k) % 4]);
    if (crosses(p, c[0]) || crosses(c[n - 1], q)) continue;
    const l = len([p, ...c, q]); if (l < best) { best = l; mid = c; }
  }
  return [a, ...(p === a ? [] : [p]), ...(mid || []), ...(q === b ? [] : [q]), b];
}
// where you can get from land to sea
function docks(p, r) {
  if (r === 'sea') return [p];
  const l = r === 'main' ? SITES.filter((s) => s.kind === 'marina') : SITES.filter((s) => s.isle === r);
  return l.length ? l.map((s) => siteXZ(s, 0, 0)) : [p];
}
export function gpsRoute(from, to) {
  const a = { x: from.x, z: from.z }, b = { x: to.x, z: to.z }, ra = region(a), rb = region(b);
  if (ra === rb && ra !== 'sea') return ra === 'main' ? byRoad(a, b) : [a, b];
  let best = null, bl = Infinity;
  for (const p of docks(a, ra)) for (const q of docks(b, rb)) {
    const sea = bySea(p, q), l = d2(a, p) + len(sea) + d2(q, b);
    if (l < bl) { bl = l; best = { p, q, sea }; }
  }
  return [...(ra === 'main' ? byRoad(a, best.p) : [a]), ...best.sea, ...(rb === 'main' ? byRoad(best.q, b) : [b])];
}

// The route the maps show. It is only worked out again for a new target or when you leave it; the part behind you goes away.
const now = { route: null, to: null, i: 0, t: -1e9, wait: 1.5 };
export function followRoute(p, to, boat, time) {
  const a = { x: p.x, z: p.z }, land = boat && region(a) === 'main' ? [a, { x: to.x, z: to.z }] : null; if (land) { now.route = null; return land; } // in a boat on a lake or the bay
  const moved = now.to ? d2(now.to, to) : 1e9;
  if (!now.route || moved > 15) begin(a, to, time);
  let hit = nearest(a);
  if (hit.d > 45 && Math.abs(time - now.t) > now.wait) { begin(a, to, time); hit = nearest(a); }
  now.i = hit.i; const rest = now.route.slice(hit.i + 1);
  if (moved > 0.5 && rest.length) rest[rest.length - 1] = { x: to.x, z: to.z };
  return hit.d > 12 ? [a, hit.q, ...rest] : [a, ...rest];
}
function begin(a, to, time) { const s = performance.now(); now.route = gpsRoute(a, to); now.wait = clamp((performance.now() - s) / 8, 1.5, 6); // long searches less often
  now.to = { x: to.x, z: to.z }; now.i = 0; now.t = time; }
function nearest(a) {
  const r = now.route; let best = null;
  for (let i = now.i; i < Math.min(r.length - 1, now.i + 6); i++) {
    const p = r[i], q = r[i + 1], dx = q.x - p.x, dz = q.z - p.z, k = clamp(((a.x - p.x) * dx + (a.z - p.z) * dz) / (dx * dx + dz * dz || 1), 0, 1), m = { x: p.x + dx * k, z: p.z + dz * k }, d = d2(a, m);
    if (!best || d < best.d - 0.01) best = { d, i, q: m };
  }
  return best || { d: 0, i: 0, q: a };
}
