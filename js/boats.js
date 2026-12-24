// Boats: models, floating physics, NPC boats, police boats, marinas (buying boats and the ferry).
import * as THREE from 'three';
import { G, cheat, diff } from './state.js';
import { clamp, wrapAngle, damp, pick, rand, fmtMoney } from './util.js';
import { keyPressed } from './input.js';
import { mergeColored } from './geom.js';
import { Character } from './character.js';
import { TYPES, Vehicle, setBoatClass } from './vehicle.js';
import { npcShoot } from './combat.js';
import { SITES, MAIN, SEA, LAND, terrainHeight, inCity } from './land.js';
import { deckAt, groundHeight, lineOfSight, updateWorld } from './world.js';

// seat: where the driver is (x, y, z from the middle of the boat at the waterline), sit: sitting or standing
Object.assign(TYPES, {
  dinghy: { name: 'Skipper Dinghy', len: 3.8, wid: 1.7, hgt: 0.9, maxSpeed: 13, accel: 6, turn: 1.25, grip: 1.8, draft: 0.35, mass: 500, hp: 500, plane: 0.09, seat: [0, 0.3, -1.05], sit: true },
  jetski: { name: 'Wavecutter', len: 3, wid: 1.2, hgt: 1, maxSpeed: 31, accel: 13, turn: 1.7, grip: 2.4, draft: 0.35, mass: 350, hp: 400, plane: 0.1, seat: [0, 0.72, -0.35], sit: true },
  speedboat: { name: 'Marlin 24', len: 7.2, wid: 2.5, hgt: 1.5, maxSpeed: 37, accel: 12, turn: 1.05, grip: 1.7, draft: 0.6, mass: 1800, hp: 900, plane: 0.11, seat: [0.45, 0.35, -0.5], sit: true },
  fishing: { name: 'Old Salt Trawler', len: 10.5, wid: 3.5, hgt: 3.6, maxSpeed: 16, accel: 4.5, turn: 0.6, grip: 1.6, draft: 1, mass: 8000, hp: 2200, plane: 0.03, seat: [0, 0.45, 1.1] },
  yacht: { name: 'Azure Star Yacht', len: 21, wid: 5.6, hgt: 5.6, maxSpeed: 24, accel: 5, turn: 0.42, grip: 1.6, draft: 1.5, mass: 30000, hp: 5000, plane: 0.03, seat: [0, 3.15, 0.6], cam: 8 },
  policeboat: { name: 'Harbor Patrol', len: 7.8, wid: 2.7, hgt: 2.3, maxSpeed: 39, accel: 14, turn: 1.1, grip: 1.9, draft: 0.6, mass: 2200, hp: 1300, plane: 0.09, police: true, color: 0xf4f6f8, seat: [0, 0.35, -0.1] },
});
for (const k of ['dinghy', 'jetski', 'speedboat', 'fishing', 'yacht', 'policeboat']) TYPES[k].boat = true;
export const BOAT_PRICES = { dinghy: 2500, jetski: 8000, speedboat: 34000, fishing: 48000, yacht: 260000 };
const COLORS = { dinghy: [0xd2562a, 0x8a8f96, 0x3f5f3a], jetski: [0xd01f2e, 0x18a0c8, 0xf0b400, 0x35b24a], speedboat: [0xf4f4f4, 0xb3202a, 0x1f4f9b, 0x1c1f24], fishing: [0x2f6f8f, 0x8f2f2a, 0x2f6f4a], yacht: [0xf7f7f5, 0x1c2a40] };

// ---------- models ----------
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d), cyl = (a, b, h, n = 8) => new THREE.CylinderGeometry(a, b, h, n);
const WHITE = 0xf2f2ee, DARK = 0x1d2025, GLASS = 0x16222c, TEAK = 0xa87b4c, SEAT = 0xe6dccb, STEEL = 0xb9c0c8;
// Hull lofted from cross sections. fb = side height above the water, sheer = extra height at the bow.
function hullGeo(L, W, fb, dr, sheer, bow = 0.45) {
  const N = 12, S = [];
  for (let k = 0; k <= N; k++) {
    const t = k / N, q = Math.max(0, (t - (1 - bow)) / bow), w = (W / 2) * Math.max(0.03, Math.pow(1 - Math.pow(q, 2.1), 0.75)) * (0.92 + 0.08 * Math.min(1, t * 4));
    const yk = -dr + (dr + fb * 0.35) * Math.pow(q, 2.6), yg = fb + sheer * t * t;
    S.push([[0, yk], [w * (0.86 - q * 0.35), yk * 0.35 + q * 0.12], [w, yg], (t - 0.5) * L + q * q * L * 0.02]);
  }
  const p = [], tri = (a, b, c) => p.push(...a, ...b, ...c), at = (s, i, e) => [s[i][0] * e, s[i][1], s[3]];
  for (let k = 0; k < N; k++) for (const e of [-1, 1]) for (let i = 0; i < 2; i++) {
    const a = at(S[k], i, e), b = at(S[k], i + 1, e), c = at(S[k + 1], i + 1, e), d = at(S[k + 1], i, e);
    e > 0 ? (tri(a, c, b), tri(a, d, c)) : (tri(a, b, c), tri(a, c, d));
  }
  for (const e of [-1, 1]) { const s = S[0], a = at(s, 0, e), b = at(s, 1, e), c = at(s, 2, e), d = [0, s[2][1], s[3]]; e > 0 ? (tri(a, b, c), tri(a, c, d)) : (tri(a, c, b), tri(a, d, c)); } // transom
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
  return { g, S };
}
// flat deck between two stations at a height (null = level with the top of the sides)
function deckGeo(S, a, b, y, k = 0.96) {
  const p = [];
  for (let i = a; i < b; i++) {
    const s = S[i], t = S[i + 1], w0 = s[2][0] * k, w1 = t[2][0] * k, y0 = y ?? s[2][1] - 0.02, y1 = y ?? t[2][1] - 0.02;
    p.push(-w0, y0, s[3], w1, y1, t[3], w0, y0, s[3], -w0, y0, s[3], -w1, y1, t[3], w1, y1, t[3]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
  for (let i = 0, n = g.attributes.normal; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}
const geos = new Map();
function geometry(type) {
  if (geos.has(type)) return geos.get(type);
  const T = TYPES[type], L = T.len, W = T.wid, fit = [], paint = [];
  const add = (geo, color, pos, rot) => fit.push({ geo, color, pos, rot });
  const rim = (S, y = 0.03, c = WHITE, a = 0) => { for (let k = a; k < S.length - 1; k++) for (const e of [-1, 1]) { const s = S[k], t = S[k + 1], x0 = s[2][0] * e, x1 = t[2][0] * e, dz = t[3] - s[3], dy = t[2][1] - s[2][1], l = Math.hypot(x1 - x0, dz, dy); const g = B(0.09, 0.08, l + 0.03); g.rotateX(-Math.atan2(dy, Math.hypot(dz, x1 - x0))); g.rotateY(Math.atan2(x1 - x0, dz)); add(g, c, [(x0 + x1) / 2, (s[2][1] + t[2][1]) / 2 + y, (s[3] + t[3]) / 2]); } };
  const rail = (S, a, b, h, k = 0.92) => { for (let i = a; i <= b; i++) for (const e of [-1, 1]) add(cyl(0.02, 0.02, h, 4), STEEL, [S[i][2][0] * e * k, S[i][2][1] + h / 2, S[i][3]]); for (let i = a; i < b; i++) for (const e of [-1, 1]) { const s = S[i], t = S[i + 1], x0 = s[2][0] * e * k, x1 = t[2][0] * e * k, dz = t[3] - s[3], dy = t[2][1] - s[2][1]; const g = B(0.035, 0.035, Math.hypot(x1 - x0, dz) + 0.03); g.rotateX(-Math.atan2(dy, dz)); g.rotateY(Math.atan2(x1 - x0, dz)); add(g, STEEL, [(x0 + x1) / 2, (s[2][1] + t[2][1]) / 2 + h, (s[3] + t[3]) / 2]); } };
  const motor = (x, z, s = 1) => { add(B(0.34 * s, 0.5 * s, 0.5 * s), DARK, [x, 0.75 * s, z]); add(B(0.14 * s, 1.1 * s, 0.24 * s), 0x3a3f46, [x, 0.05, z]); };
  const slope = (w, h, x, y, z, a) => add(B(w, h, 0.05), GLASS, [x, y, z], [a, 0, 0]);
  const wheel = (x, y, z) => { const g = new THREE.TorusGeometry(0.18, 0.025, 5, 12); add(g, DARK, [x, y, z], [-0.5, 0, 0]); };
  let H, stern = -L / 2, topY = T.hgt, lightZ = 0;
  if (type === 'dinghy') {
    H = hullGeo(L, W, 0.42, 0.25, 0.16); paint.push(H.g); add(deckGeo(H.S, 0, 10, 0.1, 0.86), 0x8d8a80); rim(H.S, 0.02, 0x4a4e55);
    for (const z of [-1.1, 0.25]) add(B(W * 0.82, 0.06, 0.32), TEAK, [0, 0.34, z]);
    motor(0, stern - 0.12, 0.75); add(cyl(0.025, 0.025, 0.7, 5), DARK, [0, 0.66, stern + 0.3], [1.4, 0, 0]);
    for (const e of [-1, 1]) add(cyl(0.03, 0.03, 2.2, 5), TEAK, [e * 0.62, 0.42, 0.1], [Math.PI / 2, 0, 0]);
  } else if (type === 'jetski') {
    H = hullGeo(L, W, 0.34, 0.25, 0.2, 0.6); paint.push(H.g); add(deckGeo(H.S, 0, 12, null), 0x23272d); rim(H.S, 0.01, DARK);
    const hood = B(0.6, 0.45, 1.1); paint.push(hood.translate(0, 0.62, 0.65)); add(B(0.36, 0.34, 1.35), DARK, [0, 0.58, -0.5]); add(B(0.32, 0.12, 1.2), 0x3a3f46, [0, 0.8, -0.5]);
    add(B(0.12, 0.35, 0.12), DARK, [0, 0.95, 0.3], [-0.4, 0, 0]); add(cyl(0.025, 0.025, 0.75, 6), DARK, [0, 1.1, 0.24], [0, 0, Math.PI / 2]); slope(0.4, 0.28, 0, 0.98, 0.55, -0.6);
  } else if (type === 'speedboat' || type === 'policeboat') {
    const pol = type === 'policeboat';
    H = hullGeo(L, W, 0.62, 0.42, 0.42); paint.push(H.g); add(deckGeo(H.S, 0, 7, 0.16, 0.86), pol ? 0x59626b : TEAK); add(deckGeo(H.S, 7, 12, null), pol ? 0x2b4c8c : WHITE); rim(H.S, 0.02, pol ? 0x1d3f8f : STEEL);
    add(B(H.S[7][2][0] * 1.62, 0.75, 0.1), pol ? 0x2b4c8c : WHITE, [0, 0.5, H.S[7][3]]);
    if (pol) {
      add(B(1.5, 0.9, 0.5), 0xe8ecf0, [0, 0.6, 0.55]); wheel(0, 1.12, 0.28); slope(1.5, 0.75, 0, 1.4, 0.68, -0.25);
      for (const e of [-1, 1]) { add(cyl(0.035, 0.035, 2, 6), STEEL, [e * 0.8, 1.2, 0.6]); add(cyl(0.035, 0.035, 2, 6), STEEL, [e * 0.8, 1.2, -0.9]); }
      add(B(1.9, 0.08, 1.9), 0xf2f4f6, [0, 2.2, -0.15]); topY = 2.24; lightZ = -0.1;
      for (const e of [-1, 1]) motor(e * 0.45, stern - 0.15); add(B(1.6, 0.45, 0.5), 0x2b4c8c, [0, 0.4, -2.6]); topY = 2.24;
      for (const e of [-1, 1]) add(B(0.03, 0.3, 1.9), 0x1d3f8f, [e * (W / 2 - 0.02), 0.44, -1.6]);
    } else {
      slope(1.95, 0.55, 0, 1.12, H.S[7][3] + 0.05, -0.75); for (const e of [-1, 1]) add(B(0.05, 0.4, 0.8), GLASS, [e * 0.98, 1, H.S[7][3] - 0.42]);
      add(B(0.8, 0.35, 0.35), DARK, [0.45, 0.72, H.S[7][3] - 0.22]); wheel(0.45, 0.88, H.S[7][3] - 0.5);
      for (const e of [-1, 1]) { add(B(0.62, 0.16, 0.6), SEAT, [e * 0.45, 0.4, -0.55]); add(B(0.62, 0.55, 0.12), SEAT, [e * 0.45, 0.7, -0.88], [-0.12, 0, 0]); }
      add(B(W * 0.8, 0.2, 0.6), SEAT, [0, 0.42, stern + 1.25]); add(B(W * 0.8, 0.5, 0.12), SEAT, [0, 0.68, stern + 0.92]); motor(0, stern - 0.2, 1.1);
      add(B(0.08, 0.1, 0.5), STEEL, [0, 1.06, 2.9]);
    }
  } else if (type === 'fishing') {
    H = hullGeo(L, W, 0.95, 0.75, 0.75, 0.4); paint.push(H.g); add(deckGeo(H.S, 0, 9, 0.42, 0.88), 0x8a7a62); add(deckGeo(H.S, 9, 12, null), 0x8a7a62); rim(H.S, 0.03, WHITE);
    add(B(H.S[9][2][0] * 1.6, 0.9, 0.1), WHITE, [0, 0.95, H.S[9][3]]);
    // wheelhouse: open at the back
    for (const e of [-1, 1]) { add(B(0.08, 1.15, 2.1), WHITE, [e * 1.02, 1, 1.35]); add(B(0.07, 0.75, 1.9), GLASS, [e * 1.02, 1.95, 1.4]); add(B(0.1, 2.2, 0.1), WHITE, [e * 1.02, 1.5, 0.35]); }
    add(B(2.1, 1.15, 0.08), WHITE, [0, 1, 2.4]); add(B(1.95, 0.75, 0.07), GLASS, [0, 1.95, 2.4]); add(B(2.5, 0.12, 2.7), 0xc94a3a, [0, 2.7, 1.3]); add(B(1.3, 0.5, 0.4), TEAK, [0, 1.1, 2.1]); wheel(0, 1.45, 1.85);
    add(cyl(0.05, 0.08, 3.2, 6), 0xd8c9a0, [0, 4.1, 0.6]); add(cyl(0.05, 0.05, 3.6, 6), 0xd8c9a0, [0, 3.4, -1.2], [-1, 0, 0]);
    for (const e of [-1, 1]) add(cyl(0.03, 0.05, 4.4, 5), 0xd8c9a0, [e * 1.9, 3, -0.6], [0, 0, -e * 0.7]);
    add(cyl(0.45, 0.45, 1.2, 10), 0x6f8f88, [0, 0.9, -3.6], [0, 0, Math.PI / 2]); for (const [x, z, c] of [[-0.9, -2.2, 0xd8792a], [0.8, -2.5, 0x2f7fb8], [0.9, -1.6, 0xd8792a]]) add(B(0.7, 0.45, 0.55), c, [x, 0.66, z]);
    add(B(0.9, 0.6, 0.1), 0x5a4a3a, [0, 0.5, stern + 0.1]); topY = 2.8;
  } else { // yacht
    H = hullGeo(L, W, 1.7, 1.2, 0.8, 0.5); paint.push(H.g); add(deckGeo(H.S, 0, 12, null), TEAK); rim(H.S, 0.03, STEEL); rail(H.S, 4, 11, 0.8);
    const tier = (w, h, l, y, z) => { add(B(w, h, l), WHITE, [0, y + h / 2, z]); add(B(w + 0.04, h * 0.42, l * 0.86), GLASS, [0, y + h * 0.58, z - 0.1]); };
    tier(4.1, 1.9, 9.5, 1.75, -0.6); add(B(4.6, 0.12, 12.5), WHITE, [0, 3.7, -1.6]);
    for (const e of [-1, 1]) for (const z of [-7.4, -5.6]) add(cyl(0.05, 0.05, 1.95, 6), STEEL, [e * 2.1, 2.7, z]);
    slope(3.9, 1.7, 0, 2.6, 4.45, -0.55); // raked front window
    add(B(3.2, 0.7, 0.5), WHITE, [0, 4.1, 1.5]); slope(3.2, 0.7, 0, 4.7, 1.72, -0.5); wheel(0, 4.4, 1.12);
    for (const e of [-1, 1]) { add(B(0.7, 0.45, 2.6), SEAT, [e * 1.8, 4, -3]); add(cyl(0.05, 0.05, 1.5, 6), WHITE, [e * 1.8, 4.5, -0.8]); } add(B(4, 0.1, 2.4), WHITE, [0, 5.3, -1.2]); add(cyl(0.05, 0.05, 1.4, 5), WHITE, [0, 6, -1.4]); add(new THREE.SphereGeometry(0.35, 10, 8), WHITE, [0.9, 5.6, -1.4]);
    for (const [x, z] of [[-1, 6], [1, 6]]) add(B(0.8, 0.2, 2), SEAT, [x, 2.25, z]); add(B(W * 0.8, 0.12, 1.3), TEAK, [0, 0.35, stern - 0.55]); add(B(2.6, 0.5, 0.9), SEAT, [0, 2, -8.4]);
  }
  const out = { hull: mergeColored(paint.map((geo) => ({ geo, color: [1, 1, 1] }))), fit: mergeColored(fit), topY, lightZ };
  geos.set(type, out);
  return out;
}
const fitMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15, side: THREE.DoubleSide });
const lampGeo = new THREE.SphereGeometry(0.09, 6, 5);

// ---------- the boat ----------
const _w = new THREE.Vector3();
export class Boat extends Vehicle {
  constructor(type, x, z, h, color) {
    super(type, x, z, h, color ?? pick(COLORS[type] || [0xf4f4f4]));
    this.sinkY = 0; this.foamT = 0; this.phase = Math.random() * 6; this.pos.y = SEA; this.crewChar = null;
  }
  makeModel(color) {
    const T = this.T, gs = geometry(this.type), root = new THREE.Group(), body = new THREE.Group(); root.add(body);
    const bodyMat = new THREE.MeshStandardMaterial({ color, vertexColors: true, roughness: 0.35, metalness: 0.2, side: THREE.DoubleSide });
    const hull = new THREE.Mesh(gs.hull, bodyMat), fit = new THREE.Mesh(gs.fit, fitMat); hull.castShadow = fit.castShadow = fit.receiveShadow = true; body.add(hull, fit);
    const tailMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d0, emissiveIntensity: 0.3 });
    const lamp = new THREE.Mesh(lampGeo, tailMat); T.hgt > 2 ? lamp.position.set(0, gs.topY + 0.1, gs.lightZ - (T.police ? 0.6 : 0)) : lamp.position.set(T.wid * 0.3, T.hgt * 0.55, -T.len / 2 + 0.08); body.add(lamp);
    let red = null, blue = null;
    if (T.police) {
      red = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff0000, emissiveIntensity: 0.2 }); blue = new THREE.MeshStandardMaterial({ color: 0x000055, emissive: 0x0044ff, emissiveIntensity: 0.2 });
      const g = B(0.55, 0.14, 0.26), a = new THREE.Mesh(g, red), b = new THREE.Mesh(g, blue); a.position.set(0.36, gs.topY + 0.08, gs.lightZ); b.position.set(-0.36, gs.topY + 0.08, gs.lightZ); body.add(a, b);
    }
    return { root, body, wheels: [], fronts: [], bodyMat, tailMat, red, blue, beam: { visible: false } };
  }
  depthAt(off) { return SEA - groundHeight(this.pos.x + Math.sin(this.h) * off, this.pos.z + Math.cos(this.h) * off); }
  physics(dt) {
    if (this.net) return;
    const T = this.T, c = this.ctrl, fx = Math.sin(this.h), fz = Math.cos(this.h), rx = -fz, rz = fx;
    let vF = this.vx * fx + this.vz * fz, vR = this.vx * rx + this.vz * rz;
    const on = !this.dead && !this.burning && !!this.driver, dry = clamp(1 - (this.under ?? 9) / T.draft, 0, 1), thr = on ? c.throttle * (c.throttle > 0 ? 1 - dry * 0.85 : 1 - dry * 0.3) : 0, k = this.driver === 'cop' ? this.speedK : this.driver === 'player' && cheat('turbo') ? 1.7 : 1;
    const still = !on && Math.abs(vF) < 0.05 && Math.abs(vR) < 0.05 && Math.abs(this.av) < 0.01;
    if (!still || this.under === undefined) this.under = Math.min(this.depthAt(0), this.depthAt(T.len * 0.42), this.depthAt(-T.len * 0.42));
    const ground = Math.max(0, T.draft - this.under); // how far the hull is dug into the sea bed
    this.braking = false;
    if (thr > 0.01) vF += T.accel * k * thr * Math.max(0, 1 - Math.pow(Math.max(vF, 0) / (T.maxSpeed * k), 2)) * dt;
    else if (thr < -0.01) { this.braking = vF > 1; vF += T.accel * (vF > 0 ? 0.9 : 0.55) * thr * dt; vF = Math.max(vF, -T.maxSpeed * 0.2); }
    vF *= Math.exp(-((thr > 0.01 ? 0.03 : 0.22 + Math.abs(vF) * 0.012) + (on && c.handbrake ? 1.3 : 0) + (on ? 0 : 0.5) + ground * 6) * dt);
    vR *= Math.exp(-((on && c.handbrake ? 0.7 : T.grip) + ground * 5) * dt);
    this.steerVis = damp(this.steerVis, on ? c.steer : 0, 5, dt);
    // the rudder needs water flowing past it; a running engine gives some steering at low speed
    const flow = Math.max(clamp(Math.abs(vF) / 7, 0, 1), thr > 0 ? 0.35 * thr : 0) * (vF < -0.4 ? -0.7 : 1);
    this.av = damp(this.av, (this.steerVis * T.turn * flow) / (1 + Math.abs(vF) * 0.018), 3, dt) * Math.exp(-ground * 2 * dt);
    this.h = wrapAngle(this.h + this.av * dt);
    this.vx = fx * vF + rx * vR; this.vz = fz * vF + rz * vR;
    if (ground > 0.02 && !still) { // slide back towards deeper water
      const e = 3, x = this.pos.x, z = this.pos.z, gx = groundHeight(x + e, z) - groundHeight(x - e, z), gz = groundHeight(x, z + e) - groundHeight(x, z - e), l = Math.hypot(gx, gz);
      if (l > 0.05) { const a = Math.min(3, ground * 5) * dt; this.vx -= (gx / l) * a; this.vz -= (gz / l) * a; }
    }
    this.pos.x += this.vx * dt; this.pos.z += this.vz * dt;
    this.speed = vF; this.slip = 0; this.depth = 0;
    if (this.dead) this.sinkY = Math.min(4 + T.hgt, this.sinkY + dt * (0.15 + this.sinkY * 0.25));
    this.pos.y = damp(this.pos.y, SEA + clamp(ground * 0.8, 0, 2.2) - this.sinkY, 6, dt);
  }
  updateVisual(dt) {
    const m = this.m, T = this.T, cam = G.camera.position, camD = cam.distanceTo(this.pos);
    this.root.visible = this.driver === 'player' || !this.hidden && camD < 620 && this.sinkY < 3.8 + T.hgt;
    this.updateCrew(dt);
    if (!this.root.visible) return;
    const t = G.time, k = 1 / (1 + T.mass / 3000), sp = Math.abs(this.speed), rough = 0.5 + 0.5 * Math.min(1, sp / 15);
    const bob = (Math.sin(t * 1.3 + this.phase + this.pos.x * 0.12) * 0.05 + Math.sin(t * 2.1 + this.pos.z * 0.15) * 0.03) * (0.6 + k) * rough;
    this.root.position.set(this.pos.x, this.pos.y + bob, this.pos.z);
    this.root.rotation.order = 'YXZ'; this.root.rotation.y = this.h;
    const slap = sp > 8 ? Math.sin(t * 9 + this.phase) * 0.012 * (sp / 20) * (0.4 + k) : 0;
    this.tPitch = damp(this.tPitch || 0, -T.plane * clamp(this.speed / (T.maxSpeed * 0.6), -0.4, 1) - (this.dead ? Math.min(0.5, this.sinkY * 0.12) : 0), 2.5, dt);
    this.tRoll = damp(this.tRoll || 0, clamp(-this.av * sp * 0.022, -0.35, 0.35) * (0.5 + k * 0.7), 4, dt);
    this.root.rotation.x = this.tPitch + slap + Math.sin(t * 1.1 + this.phase) * 0.018 * (0.3 + k);
    this.root.rotation.z = this.tRoll + Math.sin(t * 0.9 + this.phase * 2) * 0.028 * (0.3 + k);
    m.tailMat.emissiveIntensity = this.dead ? 0 : 0.2 + G.night * 3;
    if (m.red) { const on = this.siren && !this.dead, ph = Math.sin(t * 14) > 0; m.red.emissiveIntensity = on ? (ph ? 6 : 0.2) : 0.2; m.blue.emissiveIntensity = on ? (ph ? 0.2 : 6) : 0.2; }
    // white water behind and beside the hull
    if (sp > 2.5 && camD < 220 && this.sinkY === 0) {
      const gap = G.quality === 'low' ? 2 : 1.1, fx = Math.sin(this.h), fz = Math.cos(this.h), sd = Math.sign(this.speed), w = T.wid;
      this.foamT += sp * dt; // one puff every `gap` metres, whatever the frame rate
      for (let n = Math.min(8, Math.floor(this.foamT / gap)); n > 0; n--) {
        const o = (T.len * 0.5 + n * gap - gap) * sd;
        G.particles.foam(this.pos.x - fx * o, SEA + 0.12, this.pos.z - fz * o, w * 0.5, sp);
        if (sp > 9 && n % 2) for (const e of [-1, 1]) G.particles.spray(this.pos.x + fx * T.len * 0.2 + fz * e * w * 0.5, SEA + 0.2, this.pos.z + fz * T.len * 0.2 - fx * e * w * 0.5, fz * e * sp * 0.13, -fx * e * sp * 0.13, sp);
      }
      this.foamT %= gap;
    }
    this.smokeT -= dt;
    if (this.smokeT <= 0 && this.sinkY < 1.6 && (this.health < T.hp * 0.35 || this.dead || this.burning)) {
      this.smokeT = 0.1; _w.set(this.pos.x, this.pos.y + 1, this.pos.z);
      if (this.burning || this.dead) { G.particles.fire(_w, 1.2); G.particles.fire(_w, 1); }
      G.particles.smoke(_w, this.burning || this.dead || this.health < T.hp * 0.15);
    }
  }
  // someone at the helm for NPC and police boats (the player is posed by seatPlayer)
  updateCrew(dt) {
    const want = !this.dead && (this.driver === 'npc' || this.driver === 'cop') ? this.driver : null;
    if (want !== this.crewKind) {
      if (this.crewChar) { this.m.body.remove(this.crewChar.root); this.crewChar = null; }
      this.crewKind = want;
      if (want) { this.crewChar = new Character(want === 'cop' ? { skin: 0xd9a47c, shirt: 0x2b4c8c, pants: 0x1a2238, cap: 0x1a2238, hair: 0x1b1b1b, vest: 0xe07a1a } : undefined); this.m.body.add(this.crewChar.root); }
    }
    if (this.crewChar) poseAtHelm(this, this.crewChar, dt);
  }
  remove() { if (this.crewChar) this.m.body.remove(this.crewChar.root); super.remove(); }
}
setBoatClass(Boat);
export const makeBoat = (type, x, z, h, color) => { const v = new Boat(type, x, z, h, color); G.vehicles.push(v); return v; };
function poseAtHelm(v, ch, dt, side = 0) {
  const s = [v.T.seat[0] - side, v.T.seat[1], v.T.seat[2]], r = ch.root;
  ch.animate(dt, 0, true, true);
  if (v.T.sit) { ch.legL.rotation.x = ch.legR.rotation.x = -1.35; r.position.set(s[0], s[1] - 0.68, s[2]); } else r.position.set(s[0], s[1], s[2]);
  ch.armL.rotation.set(-1.05, 0, -0.2); ch.armR.rotation.set(-1.05, 0, 0.2);
  ch.torso.rotation.x = 0; r.rotation.set(0, 0, 0);
}
// side: how far beside the driver (a passenger)
export function seatChar(v, ch, dt, side = 0) {
  const r = ch.root; poseAtHelm(v, ch, dt, side);
  v.root.updateMatrixWorld(true); r.updateMatrix(); r.matrix.premultiply(v.m.body.matrixWorld); r.matrix.decompose(r.position, r.quaternion, r.scale);
}
// Show the player at the helm instead of hiding them like in a car.
export function seatPlayer(P, dt) {
  const v = P.vehicle, r = P.char.root; if (!v || !v.T.boat) return;
  P.char.setWeapon(null); P.char.setDead(false);
  seatChar(v, P.char, dt, v.net ? 0.8 : 0);
  r.visible = !P.dead && G.cam.dist > 1.2;
}

// ---------- where boats can go ----------
const bay = (x, z) => x > LAND && x < LAND + 850 && z > 60 && z < 1050;
export const openWater = (x, z) => (Math.max(Math.abs(x), Math.abs(z)) > MAIN - 1700 || bay(x, z)) && !inCity(x, z);
export const seaDepth = (x, z) => (inCity(x, z) ? -1 : SEA - terrainHeight(x, z));
const clear = (x, z, d) => seaDepth(x, z) > d && !deckAt(x, z, 3) && Math.abs(x) < 12600 && Math.abs(z) < 12600;
export const atSea = (p) => !inCity(p.x, p.z) && !deckAt(p.x, p.z) && openWater(p.x, p.z) && seaDepth(p.x, p.z) > 1.2;
// a random spot in deep water between a and b metres away, or null
function waterSpot(pp, a, b, hide = true) {
  const cf = G.camera.getWorldDirection(_w), cx = cf.x, cz = cf.z;
  for (let k = 0; k < 10; k++) {
    const an = Math.random() * Math.PI * 2, d = rand(a, b), x = pp.x + Math.sin(an) * d, z = pp.z + Math.cos(an) * d;
    if (hide && d < 240 && Math.sin(an) * cx + Math.cos(an) * cz > 0.3) continue;
    if (openWater(x, z) && clear(x, z, 3) && clear((x + pp.x) / 2 + (x - pp.x) * 0.3, (z + pp.z) / 2 + (z - pp.z) * 0.3, 2) && !G.vehicles.some((v) => Math.hypot(v.pos.x - x, v.pos.z - z) < 25)) return { x, z };
  }
  return null;
}
// Heading closest to `want` with deep water ahead.
const FAN = [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6, 2.3, -2.3, 3.1];
function steerClear(v, want) {
  const look = 16 + v.T.len + Math.abs(v.speed) * 1.7, x = v.pos.x, z = v.pos.z, d = v.T.draft + 0.6;
  for (const o of FAN) {
    const h = want + o, s = Math.sin(h), c = Math.cos(h);
    if (!clear(x + s * look, z + c * look, d) || !clear(x + s * look * 0.5, z + c * look * 0.5, d)) continue;
    let ok = true;
    for (const b of G.vehicles) if (b !== v && b.T.boat && !b.removed) { const dx = b.pos.x - x, dz = b.pos.z - z, l = dx * s + dz * c; if (l > 0 && l < look && Math.abs(dx * c - dz * s) < (b.T.len + v.T.wid) / 2 + 1.5 && b.driver !== 'player') { ok = false; break; } }
    if (ok) return { h, o: Math.abs(o) };
  }
  return { h: want + Math.PI, o: 3.2 };
}

export class BoatAI {
  constructor(v) { this.v = v; this.h = v.h; this.t = 0; this.want = v.h; this.turnT = rand(8, 20); this.panic = 0; this.stuck = 0; this.cruise = v.T.maxSpeed * rand(0.3, 0.5); }
  onHit(o) { if (o === 'player' || (o && o.driver === 'player')) { this.panic = 14; const p = G.player.worldPos(); this.want = Math.atan2(this.v.pos.x - p.x, this.v.pos.z - p.z); } }
  update(dt) {
    const v = this.v; if (!v.driver || v.driver === 'player') return;
    this.turnT -= dt; if (this.turnT < 0) { this.turnT = rand(10, 25); this.want += rand(-1.2, 1.2); }
    this.t -= dt; if (this.t <= 0) { this.t = 0.3; const r = steerClear(v, this.want); this.h = r.h; this.o = r.o; if (r.o > 1) this.want = r.h; }
    if (this.panic > 0) this.panic -= dt;
    const df = wrapAngle(this.h - v.h);
    // don't run over swimmers
    const P = G.player; let block = false;
    if (!P.vehicle && !P.dead) { const l = v.toLocal(P.pos.x, P.pos.z); block = l.lz > 0 && l.lz < 10 + v.speed * 2 && Math.abs(l.lx) < v.T.wid / 2 + 1.5; }
    v.ctrl.steer = clamp(df * 2, -1, 1); v.ctrl.handbrake = false;
    const goal = block ? 0 : (this.panic > 0 ? v.T.maxSpeed : this.cruise) * (Math.abs(df) > 0.8 ? 0.4 : 1);
    v.ctrl.throttle = clamp((goal - v.speed) * 0.5, -1, 1);
    if (block) v.ctrl.handbrake = true;
    this.stuck = v.absSpeed < 0.7 && !block ? this.stuck + dt : 0; if (this.stuck > 3) { v.ctrl.throttle = -1; if (this.stuck > 6) this.stuck = 0; }
  }
}
// Police boats: chase, pull up alongside, and shoot like the officers on land do.
export class PoliceBoatAI {
  constructor(v) { this.v = v; this.t = 0; this.h = v.h; this.fireT = 2; this.stuck = 0; this.side = Math.random() < 0.5 ? -1 : 1; }
  onHit() {}
  update(dt) {
    const v = this.v, W = G.wanted, P = G.player, pv = P.vehicle, tgt = W.seen ? P.worldPos() : W.lastSeen;
    v.speedK = diff().cop.speed;
    const tv = pv && W.seen ? { x: pv.vx, z: pv.vz } : { x: 0, z: 0 };
    let dx = tgt.x - v.pos.x, dz = tgt.z - v.pos.z; const d = Math.hypot(dx, dz), gap = 2.6 + v.T.wid / 2 + (pv ? pv.T.wid / 2 : 0);
    const lead = Math.min(2, d / 30), l = d || 1; // aim beside the target, not at it
    dx += tv.x * lead + (dz / l) * gap * this.side; dz += tv.z * lead - (dx / l) * gap * this.side;
    this.t -= dt; if (this.t <= 0) { this.t = 0.2; this.h = steerClear(v, Math.atan2(dx, dz)).h; }
    const df = wrapAngle(this.h - v.h), ts = Math.hypot(tv.x, tv.z);
    let goal = v.T.maxSpeed * v.speedK; if (d < 60) goal = Math.min(goal, ts + Math.max(0, d - gap - 2) * 0.55); if (Math.abs(df) > 0.9) goal = Math.min(goal, 9);
    const lo = !pv && !P.dead ? v.toLocal(P.pos.x, P.pos.z) : null, block = lo && lo.lz > 0 && lo.lz < 8 + v.speed * 1.6 && Math.abs(lo.lx) < v.T.wid / 2 + 1.4;
    if (block) goal = 0;
    v.ctrl.steer = clamp(df * 2.4, -1, 1); v.ctrl.throttle = clamp((goal - v.speed) * 0.6, -1, 1); v.ctrl.handbrake = !!block;
    this.stuck = v.absSpeed < 0.6 && d > 25 ? this.stuck + dt : 0; if (this.stuck > 2.5) { v.ctrl.throttle = -1; if (this.stuck > 5) this.stuck = 0; }
    this.fireT -= dt;
    if (this.fireT <= 0 && W.seen && !P.dead && d < 55 && (W.stars >= 3 || P.shotCops) && lineOfSight(v.pos.x, v.pos.y + 2, v.pos.z, tgt.x, tgt.y + 1.4, tgt.z)) {
      this.fireT = rand(0.7, 1.4); npcShoot(new THREE.Vector3(v.pos.x, v.pos.y + 1.9, v.pos.z), 0.42, 8, 'pistol', true);
    }
  }
}

// called by the wanted system: boats join in when the chase is on the water
export function policeBoats(dt, pp, sea) {
  const W = G.wanted; let n = 0;
  for (const v of G.vehicles) if (v.ai instanceof PoliceBoatAI && !v.dead) { if (v.pos.distanceTo(pp) > 480) v.remove(); else n++; }
  if (!sea || W.stars < 2) return n;
  const want = Math.max(1, Math.round([0, 0, 1, 2, 3, 4][W.stars] * diff().copCount));
  W.boatT = (W.boatT ?? 3) - dt;
  if (n < want && W.boatT <= 0) {
    W.boatT = 5 * diff().cop.dispatch; const s = waterSpot(pp, 110, 190);
    if (s) { const v = makeBoat('policeboat', s.x, s.z, Math.atan2(pp.x - s.x, pp.z - s.z)); v.driver = 'cop'; v.siren = true; v.ai = new PoliceBoatAI(v); const pv = G.player.vehicle, sp = 12 + (pv ? pv.absSpeed : 0); v.vx = Math.sin(v.h) * sp; v.vz = Math.cos(v.h) * sp; }
  }
  return n;
}
export function standDown() { for (const v of G.vehicles) if (v.ai instanceof PoliceBoatAI) { v.siren = false; v.speedK = 1; v.ai = new BoatAI(v); } }

let boatT = 0;
export function manageBoats(dt) {
  boatT -= dt; if (boatT > 0) return; boatT = 0.8;
  const pp = G.player.worldPos(); let n = 0;
  for (const v of G.vehicles) if (v.ai instanceof BoatAI) { if (v.pos.distanceTo(pp) > 460) v.remove(); else n++; }
  if (!openWater(pp.x, pp.z)) return;
  if (n < (G.quality === 'low' ? 2 : G.quality === 'medium' ? 3 : 4)) {
    const s = waterSpot(pp, 150, 330); if (!s) return;
    const r = Math.random(), t = r < 0.3 ? 'speedboat' : r < 0.52 ? 'jetski' : r < 0.78 ? 'fishing' : r < 0.9 ? 'yacht' : r < 0.96 ? 'dinghy' : 'policeboat';
    const v = makeBoat(t, s.x, s.z, Math.random() * 6.28); v.driver = t === 'policeboat' ? 'cop' : 'npc'; v.ai = new BoatAI(v);
  }
}

// ---------- climbing out of the water ----------
export function climbOut(P) {
  if (!P.swimming || P.stunT > 0) return;
  const d = deckAt(P.pos.x, P.pos.z, 1.6); if (!d) return;
  if (!G.prompt) G.prompt = 'Press SPACE to climb out';
  if (keyPressed('Space')) { P.pos.set(clamp(P.pos.x, d.x0 + 0.5, d.x1 - 0.5), d.y, clamp(P.pos.z, d.z0 + 0.5, d.z1 - 0.5)); P.vy = 0; P.swimming = false; }
}

// ---------- marinas ----------
export const nearestSite = (p) => SITES.reduce((b, s) => (Math.hypot(s.x - p.x, s.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? s : b));
export function moorOwned(careers, entry, s) { return careers.spawnOwned(entry, s.free(TYPES[entry.type].wid)); }
function salesMenu(c, s) {
  c.menu('BOATS', '#7fd3ff', () => {
    const items = Object.entries(BOAT_PRICES).map(([t, price]) => ({ label: TYPES[t].name.toUpperCase(), desc: `Top speed ${Math.round(TYPES[t].maxSpeed * 3.6)} km/h`, price,
      action: () => { const e = { type: t, color: pick(COLORS[t]), id: Date.now() + '_' + Math.floor(Math.random() * 1e4) }; c.owned.push(e); moorOwned(c, e, s); G.hud.closeMenu(); G.hud.bigMessage('NEW BOAT', `Your ${TYPES[t].name} is tied up at the last pier`, '#7fd3ff', 3.5); G.save && G.save(); } }));
    for (const e of c.owned) if (TYPES[e.type].boat) items.push({ label: `GET ${TYPES[e.type].name.toUpperCase()}`, desc: 'Yours: brought to the last pier', button: 'GET', action: () => { moorOwned(c, e, s); G.hud.closeMenu(); } });
    return { subtitle: s.name, items };
  });
}
export const ferryPrice = (a, b) => Math.round((40 + Math.hypot(a.x - b.x, a.z - b.z) / 60) / 5) * 5;
function ferryMenu(c, s) {
  c.menu('HARBOR FERRY', '#ffb060', () => ({
    subtitle: G.wanted.stars > 0 ? 'Not while the police are after you' : `From ${s.name}`,
    items: SITES.filter((q) => q !== s).map((q) => ({ label: q.name.toUpperCase(), desc: `${(Math.hypot(q.x - s.x, q.z - s.z) / 1000).toFixed(1)} km`, price: s.isle ? Math.min(ferryPrice(s, q), Math.max(0, G.player.money)) : ferryPrice(s, q), disabled: G.wanted.stars > 0, action: () => { G.hud.closeMenu(); travel(q); } })),
  }));
}
export function travel(q, quick = false) {
  const P = G.player;
  P.pos.set(q.land.x, 0.05, q.land.z); P.vx = P.vz = P.vy = 0; P.h = q.h; G.cam.yaw = q.h; G.cam.pitch = 0.2;
  if (!quick) G.tod = (G.tod + 0.75) % 24; // the crossing takes a while
  G.camera.position.set(q.land.x - q.dx * 4, 3, q.land.z - q.dz * 4); updateWorld(G.camera.position, G.camera.far, true);
  G.hud.bigMessage(q.name.toUpperCase(), quick ? '' : 'You stepped off the ferry', '#ffb060', 3); if (!quick) G.audio && G.audio.horn(P.pos, 0.6);
}
export function seaPlaces(careers, place) {
  for (const s of SITES) {
    if (s.kind !== 'jetty') place(s.sales, 0x7fd3ff, 'A', 'Boats', () => salesMenu(careers, s));
    place(s.ferry, 0xffb060, '~', 'Ferry', () => ferryMenu(careers, s));
  }
}
const CHEST = 15000;
export function updateSea(dt) {
  const c = G.world.poi.chest, P = G.player;
  if (c && !P.vehicle && !P.dead) {
    c.open = !!G.careers.chest;
    if (!c.open && Math.hypot(c.x - P.pos.x, c.z - P.pos.z) < 2) {
      G.prompt = 'Press E to open the chest';
      if (keyPressed('KeyE')) { G.careers.chest = true; P.addMoney(CHEST); G.hud.bigMessage('BURIED TREASURE', `+${fmtMoney(CHEST)}`, '#ffd23f', 4); G.audio && G.audio.cash(); G.save && G.save(); }
    }
  }
  climbOut(P);
}

