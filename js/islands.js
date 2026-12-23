// Everything built by the sea: marinas, the city docks jetty, island villages, the lighthouse, a shipwreck and a buried chest.
import * as THREE from 'three';
import { G } from './state.js';
import { mulberry32 } from './util.js';
import { mergeColored } from './geom.js';
import * as TX from './textures.js';
import { SITES, ISLANDS, siteXZ, SEA } from './land.js';
import { MB, addCollider, addDeck } from './world.js';
import { addCell } from './scatter.js';
import { addPlace, groundAt, house, shopFront } from './terrain.js';

const col = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k);
const DECK = 0.35; // height of the boardwalks
const FACE = (dx, dz) => (dz > 0 ? 's' : dz < 0 ? 'n' : dx > 0 ? 'e' : 'w');

function site(s, rng) {
  const M = G.world.mats, grp = new THREE.Group(), fac = {}, roof = new MB(), prop = new MB(), sw = new MB(), white = col(0xffffff);
  const F = (k) => (fac[k] = fac[k] || new MB());
  const P = (u, v) => siteXZ(s, u, v);
  const R = (u0, u1, v0, v1) => { const a = P(u0, v0), b = P(u1, v1); return [Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z)]; };
  const box = (u0, u1, v0, v1, y0, y1, c, solid = false) => { const r = R(u0, u1, v0, v1); prop.box(r[0], y0, r[1], r[2], y1, r[3], c, 2); if (solid) addCollider(r[0], r[1], r[2], r[3], y1, y0); };
  const sign = (text, x, y, z, w, h, bg, fg, acc, ry = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: TX.signTexture(text, bg, fg, acc), toneMapped: false }));
    m.position.set(x, y, z); m.rotation.y = ry; grp.add(m);
  };
  const board = (text, u, v, w, y, bg = '#14456b') => { // two-sided sign on posts, across the quay
    box(u - 0.1, u + 0.1, v - w / 2, v - w / 2 + 0.2, 0, y, col(0x5a4a3a)); box(u - 0.1, u + 0.1, v + w / 2 - 0.2, v + w / 2, 0, y, col(0x5a4a3a));
    box(u - 0.06, u + 0.06, v - w / 2, v + w / 2, y - 1.3, y, col(0x2a3038));
    for (const k of [1, -1]) { const p = P(u + k * 0.09, v); sign(text, p.x, y - 0.65, p.z, w - 0.2, 1.2, bg, '#ffffff', '#ffd23f', Math.atan2(s.dx * k, s.dz * k)); }
  };
  const planks = [col(0x9a7a52), col(0x8f7049), col(0xa5845a)];
  const deck = (u0, u1, v0, v1) => { // boards laid across the walking direction, on piles
    const long = u1 - u0 > v1 - v0, n = Math.ceil((long ? u1 - u0 : v1 - v0) / 2.5), st = (long ? u1 - u0 : v1 - v0) / n;
    for (let k = 0; k < n; k++) long ? box(u0 + k * st, u0 + (k + 1) * st - 0.05, v0, v1, DECK - 0.22, DECK, planks[k % 3]) : box(u0, u1, v0 + k * st, v0 + (k + 1) * st - 0.05, DECK - 0.22, DECK, planks[k % 3]);
    const r = R(u0, u1, v0, v1); addDeck(r[0], r[1], r[2], r[3], DECK);
  };
  const pile = (u, v, top = 0.9) => box(u - 0.14, u + 0.14, v - 0.14, v + 0.14, -7, top, col(0x5e4a34));
  const big = s.kind === 'marina' || s.kind === 'resort' || s.kind === 'village';

  // quay wall, boardwalk and piers with berths
  const hw = big ? 58 : s.kind === 'city' ? 24 : 16, fine = s.kind === 'marina' || s.kind === 'resort';
  box(0, 0.9, -s.W + 4, s.W - 4, -7, 0.05, col(0x8b8b86));
  deck(-3, 10, -hw, hw);
  for (let v = -hw + 1; v < hw; v += 6) pile(9.6, v, DECK + 0.02);
  const types = fine ? ['speedboat', 'jetski', 'dinghy', 'speedboat', 'fishing', 'jetski', 'yacht', 'speedboat', 'dinghy', 'fishing', 'jetski', 'speedboat'] : ['fishing', 'dinghy', 'dinghy', 'speedboat', 'fishing', 'jetski'];
  const piers = big ? [-45, -15, 15, 45] : [0], len = 48;
  let n = 0; s.berths = [];
  const W = { dinghy: 1.7, jetski: 1.2, speedboat: 2.5, fishing: 3.5, yacht: 5.6 };
  for (const pv of piers) {
    deck(10, 10 + len, pv - 1.3, pv + 1.3);
    for (let u = 12; u <= 10 + len; u += 7) for (const e of [-1, 1]) pile(u, pv + e * 1.45);
    for (const e of [-1, 1]) for (const u of [22, 46]) {
      const t = types[n++ % types.length], off = pv + e * (1.75 + W[t] / 2), p = P(u, off);
      s.berths.push({ x: p.x, z: p.z, h: s.h, type: t });
    }
  }
  // the last pier keeps a free berth for boats you buy or call for
  s.free = (w) => { const p = P(34, piers[piers.length - 1] - 1.9 - w / 2); return { x: p.x, z: p.z, h: s.h }; };
  if (piers.length === 1) s.berths = s.berths.filter((b, k) => k >= 2); // small jetty: keep the free side open
  for (const b of s.berths) G.world.parkingSpots.push({ x: b.x, z: b.z, h: b.h, boat: b.type });

  // office with the two counters (boat sales and the ferry)
  s.ferry = { ...P(-7, 10), y: 0 }; s.sales = { ...P(-7, -10), y: 0 };
  s.land = { ...P(-6, 3), y: 0 };
  if (s.kind === 'city') { s.ferry = { ...P(-7, 6), y: 0 }; s.sales = { ...P(-7, -6), y: 0 }; }
  if (s.kind === 'marina') {
    const slab = (a, b, c, d) => { const r = R(a, b, c, d); sw.top(r[0], r[1], r[2], r[3], 0.05, white); };
    slab(-72, 0, -s.W + 3, s.W - 3); slab(-s.L + 4, -72, 9, s.W - 3); slab(-s.L + 4, -72, -s.W + 3, -9);
    const off = R(-40, -26, 26, 48);
    F('modern').walls(off[0], 0, off[1], off[2], 6, off[3], col(0xf4f6f8), 32, 24); roof.top(off[0], off[1], off[2], off[3], 6, col(0x8a8884), 6);
    addCollider(off[0], off[1], off[2], off[3], 6);
    const shed = R(-44, -24, -56, -28);
    F('warehouse').walls(shed[0], 0, shed[1], shed[2], 8, shed[3], col(0x6f93a8), 32, 24); roof.top(shed[0], shed[1], shed[2], shed[3], 8, col(0x5d6a72), 6);
    addCollider(shed[0], shed[1], shed[2], shed[3], 8);
    for (const v of [-20, 20, 56]) { const p = P(-60, v); G.world.parkingSpots.push({ x: p.x, z: p.z, h: s.h }); }
  }
  board(s.name.toUpperCase(), -14, 0, big ? 11 : 8, 4.6);
  const kiosk = (p, c) => { const q = 1.1; prop.box(p.x - q - 1.6, 0, p.z - q, p.x - 1.6, 2.5, p.z + q, col(c), 2); prop.box(p.x - q - 1.8, 2.5, p.z - q - 0.3, p.x - 1.2, 2.7, p.z + q + 0.3, col(0xf0f0f0), 2); addCollider(p.x - q - 1.6, p.z - q, p.x - 1.6, p.z + q, 2.7); };
  if (s.kind !== 'jetty') kiosk(s.sales, 0x2c7fb8);
  kiosk(s.ferry, 0xd9772b);

  // island villages
  if (s.kind === 'resort' || s.kind === 'village') {
    const fronts = { sea: FACE(s.dx, s.dz) };
    const rows = s.kind === 'resort' ? [[-46, [-66, -44, 44, 66]], [-96, [-64, 64]]] : [[-46, [-66, -44, 44, 66]], [-92, [-66, -42, 42, 66]]];
    for (const [u, vs] of rows) for (const v of vs) {
      const w = 11.8 + rng() * 2, d = 9.8 + rng(), r = R(u - d / 2, u + d / 2, v - w / 2, v + w / 2);
      house(F('house'), roof, prop, r[0], r[1], r[2], r[3], rng() < 0.3 ? 2 : 1, rng() < 0.5, fronts.sea, rng, col);
    }
    const c1 = P(-58, 0), c2 = P(-104, 0), ctx = { F, roof, prop, sign };
    let p = shopFront(ctx, c1.x, c1.z + 7, 20, 14, 6, 'stucco', col(0xffffff), '24/7 MART', '#13803d', '#ffffff', '#ffcf20', 'store');
    G.world.poi.stores.push({ pos: p, counter: p.counter, isle: true, block: { x0: c1.x - 20, x1: c1.x + 20, z0: c1.z - 15, z1: c1.z + 15, cx: c1.x, cz: c1.z } });
    p = shopFront(ctx, c2.x, c2.z + 8, 20, 16, 6, 'stucco', col(0xffe0c0), 'BIG BITE BURGERS', '#c62828', '#ffeb3b', '#ffeb3b', 'burger');
    G.world.poi.burgers.push(p);
  }
  if (s.kind === 'resort') for (let v = -80; v <= 80; v += 8) { // sun beds and umbrellas
    if (Math.abs(v) < 20) continue;
    const c = [0xe8564a, 0xf2b632, 0x3f9fd0][Math.abs(v / 8) % 3], q = P(-20, v);
    box(-21, -19, v - 1.6, v - 0.9, 0.3, 0.42, col(0xf5f2ea)); box(-21, -19, v + 0.9, v + 1.6, 0.3, 0.42, col(0xf5f2ea)); box(-20.05, -19.95, v - 0.05, v + 0.05, 0, 2.4, col(0xe8e8e8));
    const um = new THREE.Mesh(new THREE.ConeGeometry(1.7, 0.7, 8), umMat(c)); um.position.set(q.x, 2.6, q.z); grp.add(um);
  }
  if (s.kind === 'village') for (const v of [-24, -34, 24, 34]) { // drying racks for the nets
    for (const e of [-3, 3]) box(-20.1, -19.9, v + e - 0.1, v + e + 0.1, 0, 2.2, col(0x6b5236));
    box(-20.05, -19.95, v - 3.1, v + 3.1, 2.1, 2.2, col(0x6b5236)); box(-20.03, -19.97, v - 2.8, v + 2.8, 0.7, 2.1, col(0x6f8f88, 0.7));
  }

  // lamps along the boardwalk, a few palms
  const L = { lamp: [], lampHead: [], palmTree: [] }, face = Math.atan2(s.dx, s.dz);
  for (let v = -hw + 4; v <= hw - 4; v += big ? 18 : 12) { const p = P(-4.2, v); const it = { x: p.x, y: 0, z: p.z, ry: face }; L.lamp.push(it); L.lampHead.push(it); }
  if (big && !(s.isle && s.isle.type === 'meadow')) for (let v = -70; v <= 70; v += 20) { if (Math.abs(v) < 12) continue; const p = P(-15, v + 3); L.palmTree.push({ x: p.x, y: 0, z: p.z, s: 0.95 + rng() * 0.3, ry: rng() * 6 }); addCollider(p.x - 0.3, p.z - 0.3, p.x + 0.3, p.z + 0.3, 5); }
  const c0 = P(0, 0); addCell('site' + s.name, c0.x - s.W, c0.z - s.W, s.W * 2, L);

  for (const k in fac) if (!fac[k].empty) grp.add(fac[k].mesh(M.facadeMats[k]));
  if (!roof.empty) grp.add(roof.mesh(M.roofMat));
  if (!sw.empty) grp.add(sw.mesh(M.swMat, false, true));
  grp.add(prop.finish(M.propMat));
  addPlace(grp, s.x, s.z);
}
const um = new Map();
const umMat = (c) => { if (!um.has(c)) um.set(c, new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, side: THREE.DoubleSide })); return um.get(c); };

let beam = null, lampMat = null, chest = null;
function lighthouse(s) {
  const y = groundAt(s.x, s.z), parts = [], cyl = (a, b, h, n = 20) => new THREE.CylinderGeometry(a, b, h, n);
  for (let k = 0; k < 5; k++) { const r0 = 3.4 - k * 0.32; parts.push({ geo: cyl(r0 - 0.32, r0, 4.4), color: k % 2 ? 0xc8322b : 0xf3f1ea, pos: [0, 2.2 + k * 4.4, 0] }); }
  parts.push({ geo: cyl(2.6, 2.6, 0.4), color: 0x2b2f36, pos: [0, 22.2, 0] }, { geo: cyl(1.5, 1.5, 2.2, 12), color: 0x9fc6e0, pos: [0, 23.5, 0] }, { geo: new THREE.ConeGeometry(2, 1.6, 16), color: 0xc8322b, pos: [0, 25.4, 0] },
    { geo: new THREE.BoxGeometry(1.4, 2.4, 0.3), color: 0x4a2d1a, pos: [0, 1.2, 3.3] }, { geo: new THREE.BoxGeometry(7, 3.4, 6), color: 0xefeae0, pos: [8, 1.7, 0] }, { geo: new THREE.BoxGeometry(7.8, 0.4, 6.8), color: 0x7a2e22, pos: [8, 3.6, 0] });
  const g = new THREE.Group(), m = new THREE.Mesh(mergeColored(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }));
  m.castShadow = m.receiveShadow = true; g.add(m);
  lampMat = new THREE.MeshBasicMaterial({ color: 0xfff1c0 }); const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 8), lampMat); lamp.position.y = 23.5; lamp.scale.setScalar(1.6); g.add(lamp);
  const bg = new THREE.CylinderGeometry(0.6, 9, 150, 14, 1, true); bg.translate(0, -75, 0); bg.rotateX(-Math.PI / 2 - 0.04);
  beam = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ color: 0xfff1c0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); beam.position.y = 23.5; g.add(beam);
  g.position.set(s.x, y - 0.1, s.z);
  addCollider(s.x - 2.7, s.z - 2.7, s.x + 2.7, s.z + 2.7, y + 26, y - 3); addCollider(s.x + 4.5, s.z - 3, s.x + 11.5, s.z + 3, y + 3.8, y - 3);
  addPlace(g, s.x, s.z);
}
// an old wooden ship broken on the beach of the dead island
function wreck(s) {
  let x = s.x, z = s.z; // walk out to the shore
  for (let d = 0; d < s.r * 1.3; d += 5) { const px = s.x + d * 0.6, pz = s.z + d * 0.8; if (groundAt(px, pz) < SEA + 0.5) { x = px; z = pz; break; } }
  const parts = [], B = (w, h, d) => new THREE.BoxGeometry(w, h, d), w1 = 0x5a4630, w2 = 0x4a3a28;
  for (let k = 0; k < 9; k++) { const t = k / 8, r = 3.2 * Math.sqrt(1 - Math.pow(Math.abs(t - 0.45) * 1.7, 2.4) || 0) || 0.6; for (const e of [-1, 1]) parts.push({ geo: B(0.28, 4.2 - (k % 3) * 0.7, 0.28), color: w2, pos: [e * r, 1.7, (t - 0.5) * 20], rot: [0, 0, -e * 0.28] }); }
  for (const e of [-1, 1]) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) if ((k * 7 + r * 3 + (e > 0 ? 1 : 0)) % 5) parts.push({ geo: B(0.12, 0.62, 4.6), color: k % 2 ? w1 : w2, pos: [e * (2.4 + r * 0.24), 0.5 + r * 0.7, -7.3 + k * 4.7], rot: [0, k === 3 ? -e * 0.32 : 0, 0] });
  parts.push({ geo: B(0.5, 0.5, 21), color: w2, pos: [0, 0, 0] }, { geo: new THREE.CylinderGeometry(0.2, 0.32, 9, 7), color: w1, pos: [0.6, 3.6, 1], rot: [0.5, 0, 0.45] }, { geo: B(4.4, 0.12, 6), color: w1, pos: [0, 1.6, -6], rot: [0.05, 0, 0.1] });
  const m = new THREE.Mesh(mergeColored(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })); m.castShadow = true;
  const g = new THREE.Group(); g.add(m); g.position.set(x, groundAt(x, z) - 0.4, z); g.rotation.set(0.05, 0.6, 0.18); addCollider(x - 2.4, z - 2.4, x + 2.4, z + 2.4, 3); addPlace(g, x, z);
}
function treasure(s) {
  const y = groundAt(s.x, s.z), B = (w, h, d) => new THREE.BoxGeometry(w, h, d), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2 });
  const g = new THREE.Group(), base = new THREE.Mesh(mergeColored([{ geo: B(1.3, 0.55, 0.8), color: 0x6b4226, pos: [0, 0.27, 0] }, { geo: B(1.34, 0.08, 0.84), color: 0xc9a227, pos: [0, 0.5, 0] }, { geo: B(1.1, 0.06, 0.6), color: 0xffcf40, pos: [0, 0.53, 0] },
    { geo: B(3.4, 0.05, 0.5), color: 0x8d2f22, pos: [0, 0.03, 2.4], rot: [0, 0.78, 0] }, { geo: B(3.4, 0.05, 0.5), color: 0x8d2f22, pos: [0, 0.03, 2.4], rot: [0, -0.78, 0] }]), mat);
  const lid = new THREE.Group(), lm = new THREE.Mesh(mergeColored([{ geo: B(1.3, 0.28, 0.8), color: 0x7a4c2c, pos: [0, 0.14, 0.4] }, { geo: B(0.2, 0.2, 0.06), color: 0xc9a227, pos: [0, 0.05, 0.82] }]), mat);
  lid.add(lm); lid.position.set(0, 0.54, -0.4); g.add(base, lid); g.position.set(s.x, y, s.z);
  addPlace(g, s.x, s.z);
  chest = G.world.poi.chest = { x: s.x, y, z: s.z, lid, open: false };
}

export function buildSeaPlaces() {
  const rng = mulberry32(9191);
  for (const s of SITES) site(s, rng);
  for (const s of ISLANDS) { if (s.type === 'rock') lighthouse(s); else if (s.type === 'dead') wreck(s); else if (s.kind === 'treasure') treasure(s); }
  G.world.poi.sites = SITES;
}
export function updateSeaPlaces(dt) {
  if (beam) { beam.rotation.y += dt * 0.7; beam.material.opacity = G.night * 0.13; lampMat.color.setHex(0xfff1c0).multiplyScalar(0.7 + G.night * 2); }
  if (chest) chest.lid.rotation.x += ((chest.open ? -1.9 : 0) - chest.lid.rotation.x) * Math.min(1, dt * 4);
}
