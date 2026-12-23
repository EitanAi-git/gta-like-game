// GPS routes for the maps: roads on the main island, straight lines on the small islands,
// and sea lanes from dock to dock in between (by ferry or by boat).
import { SITES, siteXZ, isleAt, inCity, terrainHeight, SEA, MAIN, nearestNode, findPath, roadC } from './land.js';

const LANE = 8850, SHORE = 8700; // sea lanes run just off the coast of the main island
const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const len = (p) => { let s = 0; for (let i = 1; i < p.length; i++) s += d2(p[i - 1], p[i]); return s; };

function byRoad(a, b) {
  const na = nearestNode(a.x, a.z), nb = nearestNode(b.x, b.z), pa = { x: roadC(na.i), z: roadC(na.j) }, pb = { x: roadC(nb.i), z: roadC(nb.j) };
  if (d2(a, b) <= d2(a, pa) + d2(b, pb)) return [a, b]; // quicker straight across than via a road
  return [a, ...findPath(na, nb).map((n) => ({ x: roadC(n.i), z: roadC(n.j) })), b];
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
