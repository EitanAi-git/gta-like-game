// Vehicles: procedural models, arcade physics, collisions, damage and traffic AI.
import * as THREE from 'three';
import { G, cheat, newId } from './state.js';
import { clamp, wrapAngle, rand, pick, damp } from './util.js';
import { collideCircle, groundHeight, neighbors, roadC, LANE, randomLaneSpot, SEA, LAND } from './world.js';
import { explosion, crime } from './combat.js';
import { mergeColored } from './geom.js';
import { radialTexture } from './textures.js';

export const TYPES = {
  compact: { name: 'Bravo Hatch', len: 3.9, wid: 1.78, hgt: 1.5, style: 'hatch', maxSpeed: 37, accel: 12, brake: 27, grip: 9, steer: 0.62, mass: 1000, hp: 800 },
  sedan: { name: 'Cruiser', len: 4.7, wid: 1.9, hgt: 1.45, style: 'sedan', maxSpeed: 45, accel: 13, brake: 28, grip: 9, steer: 0.58, mass: 1400, hp: 1000 },
  sports: { name: 'Viper GT', len: 4.4, wid: 1.96, hgt: 1.18, style: 'sports', maxSpeed: 68, accel: 22, brake: 34, grip: 11, steer: 0.56, mass: 1250, hp: 800 },
  muscle: { name: 'Stallion', len: 4.8, wid: 1.95, hgt: 1.3, style: 'sports', maxSpeed: 58, accel: 19, brake: 29, grip: 8.5, steer: 0.55, mass: 1500, hp: 1000 },
  super: { name: 'Zentra X', len: 4.5, wid: 2.0, hgt: 1.1, style: 'sports', maxSpeed: 80, accel: 27, brake: 38, grip: 12.5, steer: 0.56, mass: 1300, hp: 750 },
  pickup: { name: 'Ranchero', len: 5.2, wid: 2.0, hgt: 1.75, style: 'pickup', maxSpeed: 41, accel: 11, brake: 25, grip: 8.5, steer: 0.52, mass: 1900, hp: 1250 },
  armored: { name: 'Armored Truck', len: 6.2, wid: 2.4, hgt: 2.7, style: 'van', maxSpeed: 30, accel: 7, brake: 20, grip: 8, steer: 0.45, mass: 6000, hp: 4000, color: 0x4a5a48 },
  van: { name: 'Haul Van', len: 5.3, wid: 2.1, hgt: 2.35, style: 'van', maxSpeed: 33, accel: 9, brake: 22, grip: 8, steer: 0.5, mass: 2200, hp: 1300 },
  taxi: { name: 'City Cab', len: 4.7, wid: 1.9, hgt: 1.45, style: 'sedan', maxSpeed: 43, accel: 13, brake: 28, grip: 9, steer: 0.58, mass: 1400, hp: 1000, color: 0xf2c200, taxi: true },
  police: { name: 'Police Cruiser', len: 4.8, wid: 1.95, hgt: 1.45, style: 'sedan', maxSpeed: 55, accel: 18, brake: 32, grip: 10, steer: 0.58, mass: 1600, hp: 1300, police: true, color: 0xf4f4f4 },
  swat: { name: 'Enforcer', len: 5.6, wid: 2.2, hgt: 2.4, style: 'van', maxSpeed: 44, accel: 13, brake: 26, grip: 9, steer: 0.5, mass: 3000, hp: 2400, police: true, color: 0x15181c },
};
const COLORS = [0xb0b6bd, 0x1d1f24, 0xe8e8e8, 0x8b1d1d, 0x1f3f8b, 0x2f5d3a, 0xc9a227, 0x5a5f66, 0x7a3e9d, 0xd2691e, 0x3b8ea5, 0x6b4226, 0xa01010, 0x0f6b6b];
const TRAFFIC_TYPES = [['sedan', 30], ['compact', 24], ['taxi', 10], ['van', 10], ['pickup', 10], ['sports', 5], ['muscle', 7], ['super', 1]];

const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const BODY = [1, 1, 1], GLASS = [0.07, 0.09, 0.12], DARK = [0.09, 0.09, 0.1];
// wheel: rounded tyre (lathe) + rim with spokes, one mesh
const wheelGeo = (() => {
  const prof = [[0.2, -0.13], [0.31, -0.135], [0.355, -0.1], [0.365, 0], [0.355, 0.1], [0.31, 0.135], [0.2, 0.13]].map(([r, y]) => new THREE.Vector2(r, y));
  const tyre = new THREE.LatheGeometry(prof, 18); tyre.rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(0.215, 0.215, 0.2, 16); rim.rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(0.07, 0.07, 0.25, 8); hub.rotateZ(Math.PI / 2);
  const parts = [{ geo: tyre, color: 0x141414 }, { geo: rim, color: 0x9aa0a8 }, { geo: hub, color: 0xd0d4da }];
  for (let k = 0; k < 3; k++) parts.push({ geo: new THREE.BoxGeometry(0.24, 0.05, 0.4), color: 0xc8ccd2, pos: [0, 0, 0], rot: [(k / 3) * Math.PI, 0, 0] });
  return mergeColored(parts);
})();
const M = {
  wheel: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.45 }),
  head: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1cc, emissiveIntensity: 0.3 }),
  taxi: new THREE.MeshStandardMaterial({ color: 0xffe066, emissive: 0xffcc00, emissiveIntensity: 0.4 }),
  beam: null,
};
const beamGeo = new THREE.PlaneGeometry(5.5, 11); beamGeo.rotateX(-Math.PI / 2);
const typeGeo = new Map();

// Extrude a side-profile shape (x = length axis, y = height) across the car's width with rounded bevels.
function extrudeSide(points, width, bevel = 0.07, arches = null) {
  const sh = new THREE.Shape();
  sh.moveTo(points[0][0], points[0][1]);
  for (let k = 1; k < points.length; k++) sh.lineTo(points[k][0], points[k][1]);
  if (arches) { // bottom edge, front to rear, with wheel arches cut out
    for (const a of arches) { sh.lineTo(a.z + a.r, a.sill); sh.lineTo(a.z + a.r, a.y); sh.absarc(a.z, a.y, a.r, 0, Math.PI, false); sh.lineTo(a.z - a.r, a.sill); }
  }
  sh.closePath();
  const d = Math.max(0.05, width - bevel * 2);
  const g = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 12 });
  g.translate(0, 0, -d / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}
const PROFILES = {
  sedan: { hood: 0.92, deck: 0.96, nose: 0.5, cabF: 0.22, roofF: 0.02, roofR: -0.28, cabR: -0.4 },
  hatch: { hood: 0.95, deck: 1.02, nose: 0.42, cabF: 0.2, roofF: 0.03, roofR: -0.38, cabR: -0.47 },
  sports: { hood: 0.72, deck: 0.82, nose: 0.6, cabF: 0.13, roofF: -0.06, roofR: -0.24, cabR: -0.38 },
};
// Body + cabin + bumpers + glass merged into one geometry per car type; vertex colours multiply the paint colour.
function geometryFor(T) {
  if (typeGeo.has(T.name)) return typeGeo.get(T.name);
  const parts = [];
  const add = (geo, color, pos = [0, 0, 0], rot = [0, 0, 0]) => parts.push({ geo, color, pos, rot });
  const box = (w, h, d, color, x, y, z, rot) => add(B(w, h, d), color, [x, y, z], rot);
  const L = T.len, W = T.wid, H = T.hgt, f = L / 2, r = -L / 2, sill = 0.3, wy = 0.36, ra = 0.46;
  const arches = [{ z: f - 0.85, y: wy, r: ra, sill }, { z: r + 0.85, y: wy, r: ra, sill }];
  let roofY, hoodY, deckY, lampY;
  if (T.style === 'van' || T.style === 'pickup') {
    const van = T.style === 'van';
    hoodY = van ? 1.12 : 1.02; deckY = van ? H : 1.0;
    const cabF = f - (van ? 1.05 : 1.55), cabR = van ? r : f - 2.6;
    if (van) {
      add(extrudeSide([[r + 0.1, sill], [r, sill + 0.15], [r, H - 0.12], [r + 0.12, H], [cabF, H], [f - 0.32, hoodY], [f - 0.05, hoodY - 0.1], [f, hoodY - 0.35], [f, sill + 0.15], [f - 0.1, sill]], W, 0.07, arches), BODY);
      const len = Math.hypot(f - 0.32 - cabF, H - hoodY), ang = Math.asin((H - hoodY) / len);
      box(W * 0.86, 0.04, len * 0.86, GLASS, 0, (H + hoodY) / 2 + 0.05, (cabF + f - 0.32) / 2 + 0.04, [ang, 0, 0]);
      for (const sx of [-1, 1]) box(0.04, H - 1.45, 0.75, GLASS, sx * (W / 2 + 0.03), 1.25 + (H - 1.45) / 2, cabF - 0.45);
      if (T.police) box(W * 1.02, 0.25, L * 0.5, DARK, 0, 1.25, -L * 0.15);
      roofY = H;
    } else {
      // pickup: cab body + open bed
      add(extrudeSide([[r + 0.1, sill], [r, sill + 0.15], [r, deckY], [cabR, deckY], [cabR, H - 0.05], [cabR + 0.15, H], [cabF + 0.55, H], [cabF, hoodY + 0.08], [f - 0.4, hoodY], [f - 0.05, hoodY - 0.1], [f, hoodY - 0.35], [f, sill + 0.15], [f - 0.1, sill]], W, 0.06, arches), BODY);
      box(W * 0.84, 0.04, 0.9, GLASS, 0, (H + hoodY) / 2 + 0.05, cabF + 0.3, [Math.atan2(H - hoodY - 0.08, 0.55), 0, 0]);
      for (const sx of [-1, 1]) box(0.04, 0.42, 1.0, GLASS, sx * (W / 2 + 0.02), H - 0.28, (cabR + cabF + 0.5) / 2);
      box(W * 0.9, 0.04, (cabR - r) * 0.92, DARK, 0, deckY - 0.25, (cabR + r) / 2); // bed floor
      roofY = H;
    }
    lampY = hoodY - 0.2;
  } else {
    const P = PROFILES[T.style] || PROFILES.sedan;
    hoodY = P.hood; deckY = P.deck; roofY = H;
    const cabF = P.cabF * L, cabR = P.cabR * L, roofF = P.roofF * L, roofR = P.roofR * L;
    add(extrudeSide([[r + 0.12, sill], [r, sill + 0.16], [r, deckY - 0.12], [r + 0.2, deckY], [cabR, deckY + 0.02], [cabF, hoodY + 0.04], [f - P.nose, hoodY], [f - 0.08, hoodY - 0.1], [f, hoodY - 0.32], [f, sill + 0.16], [f - 0.12, sill]], W, 0.08, arches), BODY);
    const belt = Math.min(hoodY, deckY) - 0.06;
    add(extrudeSide([[cabR, belt], [cabF, belt], [roofF, roofY - 0.04], [roofR, roofY - 0.04]], W * 0.86, 0.06), GLASS);
    box(W * 0.8, 0.06, (roofF - roofR) * 0.9, BODY, 0, roofY + 0.01, (roofF + roofR) / 2); // roof panel
    for (const sx of [-1, 1]) box(0.06, roofY - belt - 0.05, 0.12, BODY, sx * W * 0.43, (roofY + belt) / 2, (roofF + roofR) / 2 + 0.05); // B pillars
    if (T.police) box(W * 1.01, 0.42, L * 0.36, DARK, 0, sill + 0.35, -L * 0.02);
    if (T.style === 'sports') { box(W * 0.9, 0.05, 0.32, DARK, 0, deckY + 0.22, r + 0.22); for (const sx of [-1, 1]) box(0.06, 0.2, 0.06, DARK, sx * W * 0.35, deckY + 0.1, r + 0.22); }
    for (const sx of [-1, 1]) box(0.14, 0.09, 0.2, BODY, sx * (W / 2 + 0.06), belt + 0.12, cabF - 0.12); // mirrors
    lampY = hoodY - 0.18;
  }
  // bumpers, grille, plates, exhaust
  box(W * 1.0, 0.22, 0.22, DARK, 0, sill + 0.12, f + 0.04);
  box(W * 1.0, 0.22, 0.22, DARK, 0, sill + 0.12, r - 0.04);
  box(W * 0.42, 0.16, 0.05, DARK, 0, lampY - 0.04, f + 0.07);
  box(0.5, 0.12, 0.02, [0.95, 0.95, 0.95], 0, sill + 0.3, f + 0.16);
  box(0.5, 0.12, 0.02, [0.95, 0.95, 0.95], 0, sill + 0.34, r - 0.16);
  const exh = new THREE.CylinderGeometry(0.05, 0.05, 0.2, 8); exh.rotateX(Math.PI / 2); add(exh, DARK, [W * 0.28, sill + 0.05, r - 0.12]);
  const lamp = (z, y) => mergeColored([-1, 1].map((sx) => ({ geo: B(0.42, 0.13, 0.06), color: 0xffffff, pos: [sx * W * 0.33, y, z] })));
  const out = { body: mergeColored(parts), head: lamp(f + 0.06, lampY), tail: lamp(r - 0.06, (T.style === 'van' ? 1.0 : deckY - 0.16)), roofY, hy: lampY };
  for (const p of parts) p.geo.dispose();
  typeGeo.set(T.name, out);
  return out;
}

function buildModel(T, color) {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const L = T.len, W = T.wid, gs = geometryFor(T);
  const bodyMat = new THREE.MeshStandardMaterial({ color, vertexColors: true, metalness: 0.6, roughness: 0.3 });
  const bodyMesh = new THREE.Mesh(gs.body, bodyMat); bodyMesh.castShadow = true; body.add(bodyMesh);
  body.add(new THREE.Mesh(gs.head, M.head));
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0.3 });
  body.add(new THREE.Mesh(gs.tail, tailMat));
  let red = null, blue = null;
  if (T.police) {
    red = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff0000, emissiveIntensity: 0.2 });
    blue = new THREE.MeshStandardMaterial({ color: 0x000055, emissive: 0x0044ff, emissiveIntensity: 0.2 });
    const z = T.style === 'van' ? L * 0.25 : -L * 0.06, lb = B(W * 0.3, 0.13, 0.3);
    const a = new THREE.Mesh(lb, red); a.position.set(W * 0.17, gs.roofY + 0.06, z);
    const b = new THREE.Mesh(lb, blue); b.position.set(-W * 0.17, gs.roofY + 0.06, z);
    body.add(a, b);
  }
  if (T.taxi) { const t = new THREE.Mesh(B(0.6, 0.2, 0.25), M.taxi); t.position.set(0, gs.roofY + 0.1, -L * 0.06); body.add(t); }
  if (!M.beam) M.beam = new THREE.MeshBasicMaterial({ map: radialTexture(), color: 0xfff0c8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const beam = new THREE.Mesh(beamGeo, M.beam); beam.position.set(0, 0.25, L / 2 + 5.2); beam.renderOrder = 2; root.add(beam);
  const wheels = [], fronts = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const piv = new THREE.Group(); piv.position.set(sx * (W / 2 - 0.13), 0.36, sz * (L / 2 - 0.85));
    const w = new THREE.Mesh(wheelGeo, M.wheel);
    piv.add(w); root.add(piv); wheels.push(w); if (sz > 0) fronts.push(piv);
  }
  return { root, body, wheels, fronts, bodyMat, tailMat, red, blue, beam };
}

let nextId = 1, BoatClass = null;
export const setBoatClass = (c) => { BoatClass = c; }; // boats.js registers itself (it extends Vehicle)
export const makeVehicle = (type, ...a) => new (TYPES[type].boat ? BoatClass : Vehicle)(type, ...a);
export class Vehicle {
  constructor(type, x, z, h, color) {
    this.id = nextId++;
    this.type = type; this.T = TYPES[type];
    color = color ?? this.T.color ?? pick(COLORS); this.color = color;
    this.net = null; // set when another player's game runs this vehicle (js/net.js)
    this.m = this.makeModel(color); this.root = this.m.root;
    G.scene.add(this.root);
    this.pos = new THREE.Vector3(x, groundHeight(x, z), z);
    this.h = h; this.vx = 0; this.vz = 0; this.av = 0;
    this.speed = 0; this.slip = 0; this.steerVis = 0;
    this.health = this.T.hp; this.dead = false; this.burning = false; this.burnT = 0; this.smokeT = 0;
    this.id = newId();
    this.ctrl = { throttle: 0, steer: 0, handbrake: false };
    this.driver = null; this.ai = null; this.siren = false; this.parked = false; this.mission = false; this.speedK = 1;
    this.pitch = 0; this.roll = 0; this.lastVF = 0; this.deadT = 0; this.removed = false;
    this.I = (this.T.len ** 2 + this.T.wid ** 2) / 12;
    this.updateVisual(0.016);
  }
  makeModel(color) { return buildModel(this.T, color); }
  get isPolice() { return !!this.T.police; }
  get absSpeed() { return Math.hypot(this.vx, this.vz); }
  // Collision circles along the car's length.
  circleOffsets() {
    if (this._offs) return this._offs;
    const L = this.T.len, W = this.T.wid;
    const n = Math.max(2, Math.round((L - W) / (W * 0.85)) + 1), sp = (L - W) / (n - 1), out = [];
    for (let k = 0; k < n; k++) out.push(-(L - W) / 2 + k * sp);
    return (this._offs = out);
  }
  toLocal(x, z) { // lz along forward, lx toward the car's left
    const dx = x - this.pos.x, dz = z - this.pos.z, s = Math.sin(this.h), c = Math.cos(this.h);
    return { lx: dx * c - dz * s, lz: dx * s + dz * c };
  }
  physics(dt) {
    if (this.net) return;
    const T = this.T, c = this.ctrl;
    const fx = Math.sin(this.h), fz = Math.cos(this.h), rx = -fz, rz = fx;
    let vF = this.vx * fx + this.vz * fz, vR = this.vx * rx + this.vz * rz;
    const canDrive = !this.dead && !this.burning && !!this.driver && !this.flooded;
    const outside = Math.abs(this.pos.x) > LAND || Math.abs(this.pos.z) > LAND;
    const thr = canDrive ? c.throttle * (this.depth > 1.1 ? 0.25 : this.depth > 0.5 ? 0.6 : 1) : 0;
    this.braking = false;
    if (thr > 0.01) {
      if (vF < -0.5) { vF = Math.min(0, vF + T.brake * thr * dt); this.braking = true; }
      else { const k = this.driver === 'cop' ? this.speedK : this.driver === 'player' && cheat('turbo') ? 1.7 : 1; vF += T.accel * k * thr * Math.max(0, 1 - Math.pow(Math.max(vF, 0) / (T.maxSpeed * k), 2)) * dt; }
    } else if (thr < -0.01) {
      if (vF > 0.5) { vF = Math.max(0, vF + T.brake * thr * dt); this.braking = true; }
      else { vF += T.accel * 0.7 * thr * dt; vF = Math.max(vF, -T.maxSpeed * 0.3); }
    } else {
      const dec = (1.4 + Math.abs(vF) * 0.035) * dt; vF = Math.abs(vF) <= dec ? 0 : vF - Math.sign(vF) * dec;
    }
    const hb = canDrive ? c.handbrake : true;
    if (hb) {
      const dec = (canDrive ? 6 : 9) * dt; vF = Math.abs(vF) <= dec ? 0 : vF - Math.sign(vF) * dec;
      if (canDrive && Math.abs(vF) > 2) this.braking = true;
    }
    const grip = canDrive && c.handbrake ? 1.3 : T.grip;
    vR *= Math.exp(-grip * dt);
    this.steerVis = damp(this.steerVis, canDrive ? c.steer : 0, 8, dt);
    const sf = 1 / (1 + Math.abs(vF) * 0.035);
    let yawRate = (vF * Math.tan(this.steerVis * T.steer * sf)) / (T.len * 0.6);
    // tyre grip limits how hard the car can turn at speed (lateral accel = v * yawRate)
    const maxYaw = (T.grip * 3.6) / Math.max(Math.abs(vF), 1);
    yawRate = clamp(yawRate, -maxYaw, maxYaw) * (canDrive && c.handbrake ? 1.7 : 1);
    this.av = damp(this.av, yawRate, 9, dt);
    this.h = wrapAngle(this.h + this.av * dt);
    let gh = groundHeight(this.pos.x, this.pos.z);
    this.depth = 0;
    if (outside) {
      // hills: gravity pulls the car back on climbs, and water slows / floods it
      const L = T.len * 0.45, hf = groundHeight(this.pos.x + fx * L, this.pos.z + fz * L), hb = groundHeight(this.pos.x - fx * L, this.pos.z - fz * L);
      vF -= 9.8 * Math.sin(Math.atan2(hf - hb, 2 * L)) * dt;
      const depth = (this.depth = SEA - gh);
      if (depth > 0.25) {
        const drag = depth > 1.1 ? 2.6 : depth * 1.6;
        vF *= Math.exp(-drag * dt); vR *= Math.exp(-drag * dt);
        if (Math.abs(vF) > 3 && Math.random() < 0.3) G.particles.tireSmoke({ x: this.pos.x + fx * L, z: this.pos.z + fz * L });
        if (depth > 1.4 && !this.flooded) { this.floodT = (this.floodT || 0) + dt; if (this.floodT > 2.5) { this.flooded = true; if (this.driver === 'player') G.hud.notify('The engine flooded: get out and swim!', '#9fd0ff'); } }
      }
    }
    this.vx = fx * vF + rx * vR; this.vz = fz * vF + rz * vR;
    this.pos.x += this.vx * dt; this.pos.z += this.vz * dt;
    this.speed = vF; this.slip = vR;
    this.pos.y = damp(this.pos.y, gh, 14, dt);
  }
  collideStatic() {
    if (this.net) return;
    const fx = Math.sin(this.h), fz = Math.cos(this.h), r = this.T.wid / 2;
    for (const off of this.circleOffsets()) {
      const p = { x: this.pos.x + fx * off, z: this.pos.z + fz * off }, ox = p.x, oz = p.z;
      const hit = collideCircle(p, r, this.pos.y + 0.3, true);
      if (!hit) continue;
      this.pos.x += p.x - ox; this.pos.z += p.z - oz;
      const pvx = this.vx + this.av * fz * off, pvz = this.vz - this.av * fx * off;
      const vn = pvx * hit.nx + pvz * hit.nz;
      if (vn < 0) {
        const j = -1.3 * vn;
        this.vx += hit.nx * j; this.vz += hit.nz * j;
        this.av += ((hit.nx * j * fz * off - hit.nz * j * fx * off) / this.I) * 0.6;
        this.impact(-vn, p.x - hit.nx * r, p.z - hit.nz * r, null);
      }
    }
  }
  // by: how fast (m/s) the other car drove into this one, 0 if this car did the hitting
  impact(speed, x, z, other, by = speed) {
    if (speed < 4) return;
    const dmg = Math.min(380, speed * speed * 1.1);
    this.damage(dmg, other ? (other.driver === 'player' && by > 0 ? 'player' : 'npc') : 'crash', by);
    if (speed > 6) {
      G.particles.sparks({ x, y: this.pos.y + 0.6, z }, Math.min(20, speed));
      G.audio && G.audio.crash(Math.min(1, speed / 25), this.pos);
    }
    if (this.driver === 'player') G.cam.shake = Math.min(1, G.cam.shake + speed * 0.03);
    if (this.ai && this.ai.onHit) this.ai.onHit(other);
  }
  damage(amount, src, ram = null) {
    if (this.dead || (this.driver === 'player' && cheat('car'))) return;
    if (src === 'player' && ram === null && cheat('onehit')) amount = Math.max(amount, 5000);
    if (!this.net) this.health -= amount;
    if (src === 'player' && this.isPolice) { if (ram !== null) G.wanted.copRam(ram, this); else if (amount > 15) crime('copcar', this.pos); }
    if (this.net) { if (ram === null) G.net.hitCar(this, amount, src); return; } // crashes are worked out by the game that runs it
    if (this.ai && this.ai.onHit && src === 'player') this.ai.onHit('player');
    if (this.health <= 0 && !this.burning) { this.burning = true; this.burnT = 4 + Math.random() * 2; this.lastSrc = src; }
    if (amount > 600) this.explode(src);
  }
  scorch() {
    this.dead = true; this.burning = false; this.health = 0; this.deadT = 0; this.siren = false; this.ai = null;
    this.m.bodyMat.color.set(0x202020); this.m.bodyMat.metalness = 0; this.m.bodyMat.roughness = 1;
    this.m.tailMat.emissiveIntensity = 0;
    if (this.m.red) { this.m.red.emissiveIntensity = 0; this.m.blue.emissiveIntensity = 0; }
  }
  explode(src = this.lastSrc) {
    if (this.net || this.dead || (this.driver === 'player' && cheat('car'))) return;
    this.scorch();
    this.vx += (Math.random() - 0.5) * 3; this.vz += (Math.random() - 0.5) * 3;
    explosion(this.pos.clone().setY(this.pos.y + 0.8), 9, src === 'player' || src === 'peer' ? src : 'npc', this);
    if (src === 'player' && this.isPolice) crime('copcarDestroyed', this.pos);
  }
  updateVisual(dt) {
    const m = this.m;
    const camD = G.camera.position.distanceTo(this.pos);
    this.root.visible = !this.hidden && camD < 300;
    if (!this.root.visible) return;
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.h;
    // tilt with the terrain outside the (flat) city
    let tp = 0, tr = 0;
    if (Math.abs(this.pos.x) > LAND || Math.abs(this.pos.z) > LAND) {
      const fx = Math.sin(this.h), fz = Math.cos(this.h), L = this.T.len * 0.45, W = this.T.wid * 0.45, x = this.pos.x, z = this.pos.z;
      tp = -Math.atan2(groundHeight(x + fx * L, z + fz * L) - groundHeight(x - fx * L, z - fz * L), 2 * L);
      tr = Math.atan2(groundHeight(x + fz * W, z - fx * W) - groundHeight(x - fz * W, z + fx * W), 2 * W);
    }
    this.tPitch = damp(this.tPitch || 0, tp, 10, dt); this.tRoll = damp(this.tRoll || 0, tr, 10, dt);
    this.root.rotation.order = 'YXZ'; this.root.rotation.x = this.tPitch; this.root.rotation.z = this.tRoll;
    const accel = (this.speed - this.lastVF) / Math.max(dt, 1e-3); this.lastVF = this.speed;
    this.pitch = damp(this.pitch, clamp(-accel * 0.0035, -0.05, 0.05), 6, dt);
    this.roll = damp(this.roll, clamp(this.av * this.speed * 0.0035, -0.07, 0.07), 6, dt);
    m.body.rotation.x = this.pitch; m.body.rotation.z = this.roll;
    for (const w of m.wheels) w.rotation.x += (this.speed * dt) / 0.36;
    for (const f of m.fronts) f.rotation.y = this.steerVis * this.T.steer;
    m.beam.visible = G.night > 0.2 && !this.dead && (!!this.driver || this.T.police);
    m.tailMat.emissiveIntensity = this.dead ? 0 : this.braking ? 2.6 : 0.25 + G.night * 1.2;
    if (m.red) {
      const on = this.siren && !this.dead, ph = Math.sin(G.time * 14) > 0;
      m.red.emissiveIntensity = on ? (ph ? 6 : 0.2) : 0.2;
      m.blue.emissiveIntensity = on ? (ph ? 0.2 : 6) : 0.2;
    }
    // smoke / fire effects
    this.smokeT -= dt;
    if (this.smokeT <= 0 && (this.health < this.T.hp * 0.35 || this.dead || this.burning)) {
      this.smokeT = this.dead ? 0.12 : 0.08;
      const fx = Math.sin(this.h), fz = Math.cos(this.h);
      const p = { x: this.pos.x + fx * this.T.len * 0.35, y: this.pos.y + 1, z: this.pos.z + fz * this.T.len * 0.35 };
      if (this.burning || (this.dead && this.deadT < 10)) { G.particles.fire(p, 1.2); G.particles.fire(p, 1); }
      G.particles.smoke(p, this.burning || this.dead || this.health < this.T.hp * 0.15);
    }
    if (Math.abs(this.slip) > 5 && !this.dead && Math.random() < 0.5) {
      const fx = Math.sin(this.h), fz = Math.cos(this.h);
      G.particles.tireSmoke({ x: this.pos.x - fx * this.T.len * 0.35, z: this.pos.z - fz * this.T.len * 0.35 });
    }
  }
  update(dt) {
    if (this.net) { G.net && G.net.stepVehicle(this, dt); return; }
    if (this.ai && !this.dead) this.ai.update(dt);
    if (this.burning) { this.burnT -= dt; if (this.burnT <= 0) this.explode(); }
    if (this.dead) this.deadT += dt;
  }
  remove() {
    if (this.removed) return;
    this.removed = true;
    G.scene.remove(this.root);
    this.m.bodyMat.dispose(); this.m.tailMat.dispose();
    if (this.m.red) { this.m.red.dispose(); this.m.blue.dispose(); }
  }
}

// ----- traffic AI: follows the right-hand lane through the road grid -----
export class TrafficAI {
  constructor(v, a, b) {
    this.v = v; this.a = a; this.b = b; this.c = this.pickNext(a, b);
    this.cruise = rand(10, 14); this.blockedT = 0; this.ignoreT = 0; this.panic = 0; this.honkT = 0;
    this.compute();
  }
  pickNext(a, b) {
    const nb = neighbors(b).filter((n) => !(n.i === a.i && n.j === a.j));
    if (!nb.length) return a;
    const straight = nb.find((n) => n.i - b.i === b.i - a.i && n.j - b.j === b.j - a.j);
    if (straight && Math.random() < 0.55) return straight;
    return pick(nb);
  }
  compute() {
    const { a, b, c } = this;
    const d1 = { x: Math.sign(b.i - a.i), z: Math.sign(b.j - a.j) }, r1 = { x: -d1.z, z: d1.x };
    const d2 = { x: Math.sign(c.i - b.i), z: Math.sign(c.j - b.j) }, r2 = { x: -d2.z, z: d2.x };
    this.d1 = d1;
    this.hwy = a.i < 0 || a.j < 0 || a.i > 28 || a.j > 28;
    this.S = { x: roadC(a.i) + r1.x * LANE, z: roadC(a.j) + r1.z * LANE };
    const bx = roadC(b.i), bz = roadC(b.j);
    this.turning = !(d2.x === d1.x && d2.z === d1.z);
    this.P = this.turning ? { x: bx + (r1.x + r2.x) * LANE, z: bz + (r1.z + r2.z) * LANE } : { x: bx + r1.x * LANE, z: bz + r1.z * LANE };
    this.segLen = (this.P.x - this.S.x) * d1.x + (this.P.z - this.S.z) * d1.z;
  }
  onHit(other) { if (this.v.isPolice) return; if (other === 'player' || (other && other.driver === 'player')) this.panic = 12; }
  obstacle(peopleOnly = false) {
    const v = this.v, fx = Math.sin(v.h), fz = Math.cos(v.h), range = 6 + Math.abs(v.speed) * 1.4;
    let best = Infinity;
    const check = (x, z, w) => {
      const dx = x - v.pos.x, dz = z - v.pos.z, lz = dx * fx + dz * fz;
      if (lz < 1 || lz > range) return;
      if (Math.abs(dx * fz - dz * fx) < w) best = Math.min(best, lz);
    };
    if (!peopleOnly) for (const o of G.vehicles) if (o !== v && !o.removed) check(o.pos.x, o.pos.z, 2.3);
    for (const p of G.peds) if (!p.dead && p.state !== 'ragdoll' && !p.inCar) check(p.pos.x, p.pos.z, 1.7);
    const P = G.player; if (!P.vehicle && !P.dead) check(P.pos.x, P.pos.z, 1.7);
    return best;
  }
  update(dt) {
    const v = this.v;
    if (!v.driver || v.driver === 'player') return;
    const x = v.pos.x, z = v.pos.z;
    const t = (x - this.S.x) * this.d1.x + (z - this.S.z) * this.d1.z;
    if (this.segLen - t < 5) { this.a = this.b; this.b = this.c; this.c = this.pickNext(this.a, this.b); this.compute(); return; }
    const look = clamp(t + 5 + Math.abs(v.speed) * 0.45, 0, this.segLen);
    const tx = this.S.x + this.d1.x * look, tz = this.S.z + this.d1.z * look;
    const diff = wrapAngle(Math.atan2(tx - x, tz - z) - v.h);
    v.ctrl.steer = clamp(diff * 2.5, -1, 1);
    let target = this.panic > 0 ? 24 : this.cruise * (this.hwy ? 1.9 : 1);
    const remain = this.segLen - t;
    if (this.turning && remain < 30) target = Math.min(target, 6.5 + remain * 0.2);
    if (Math.abs(diff) > 0.5) target = Math.min(target, 6);
    if (this.ignoreT > 0) this.ignoreT -= dt;
    {
      const ob = this.obstacle(this.ignoreT > 0); // even an impatient driver doesn't run people over
      if (ob < Infinity) target = Math.min(target, Math.max(0, (ob - 5) * 0.9));
    }
    this.honkT -= dt;
    if (target < 0.5 && Math.abs(v.speed) < 0.6) {
      this.blockedT += dt;
      if (this.blockedT > 3 && this.honkT <= 0) { this.honkT = 4 + Math.random() * 3; G.audio && G.audio.horn(v.pos, 0.4); }
      if (this.blockedT > 7) { this.ignoreT = 2.5; this.blockedT = 0; }
    } else this.blockedT = Math.max(0, this.blockedT - dt);
    v.ctrl.throttle = clamp((target - v.speed) * 0.35, -1, 1);
    v.ctrl.handbrake = false;
    if (this.panic > 0) this.panic -= dt;
  }
}

// ----- vehicle-vehicle collisions -----
function collidePair(a, b) {
  if (a.net && b.net) return;
  const reach = (a.T.len + b.T.len) / 2 + 0.5;
  const dx0 = a.pos.x - b.pos.x, dz0 = a.pos.z - b.pos.z;
  if (dx0 * dx0 + dz0 * dz0 > reach * reach) return;
  const afx = Math.sin(a.h), afz = Math.cos(a.h), bfx = Math.sin(b.h), bfz = Math.cos(b.h);
  const ra = a.T.wid / 2, rb = b.T.wid / 2, ma = a.net ? 1e9 : a.dead ? a.T.mass * 2 : a.T.mass, mb = b.net ? 1e9 : b.dead ? b.T.mass * 2 : b.T.mass; // only our own cars get pushed
  for (const oa of a.circleOffsets()) for (const ob of b.circleOffsets()) {
    const ax = a.pos.x + afx * oa, az = a.pos.z + afz * oa, bx = b.pos.x + bfx * ob, bz = b.pos.z + bfz * ob;
    const dx = ax - bx, dz = az - bz, d2 = dx * dx + dz * dz, rs = ra + rb;
    if (d2 >= rs * rs || d2 < 1e-6) continue;
    const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, pen = rs - d;
    const wa = mb / (ma + mb), wb = ma / (ma + mb);
    a.pos.x += nx * pen * wa; a.pos.z += nz * pen * wa;
    b.pos.x -= nx * pen * wb; b.pos.z -= nz * pen * wb;
    const vrel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
    if (vrel < 0) {
      const aIn = Math.max(0, -(a.vx * nx + a.vz * nz)), bIn = Math.max(0, b.vx * nx + b.vz * nz); // who drove into whom
      const j = (-(1.25) * vrel) / (1 / ma + 1 / mb);
      a.vx += (nx * j) / ma; a.vz += (nz * j) / ma; b.vx -= (nx * j) / mb; b.vz -= (nz * j) / mb;
      a.av += (((nx * j) / ma) * afz * oa - ((nz * j) / ma) * afx * oa) / a.I * 0.5;
      b.av -= (((nx * j) / mb) * bfz * ob - ((nz * j) / mb) * bfx * ob) / b.I * 0.5;
      const cx = (ax + bx) / 2, cz = (az + bz) / 2;
      a.impact(-vrel * wa * 1.4, cx, cz, b, bIn > aIn ? bIn : 0); b.impact(-vrel * wb * 1.4, cx, cz, a, aIn > bIn ? aIn : 0);
    }
  }
}

export function updateVehicles(dt) {
  const steps = dt > 1 / 50 ? 2 : 1, sdt = dt / steps;
  for (const v of G.vehicles) v.update(dt);
  for (let s = 0; s < steps; s++) {
    for (const v of G.vehicles) { v.physics(sdt); v.collideStatic(); }
    const n = G.vehicles.length;
    for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) collidePair(G.vehicles[i], G.vehicles[k]);
  }
  M.head.emissiveIntensity = 0.3 + G.night * 3;
  M.taxi.emissiveIntensity = 0.3 + G.night * 1.5;
  if (M.beam) M.beam.opacity = G.night * 0.22;
  for (const v of G.vehicles) v.updateVisual(dt);
}

let spawnCooldown = 0;
export function manageTraffic(dt) {
  const P = G.player.worldPos();
  const desired = G.quality === 'low' ? 12 : G.quality === 'medium' ? 18 : 26;
  let count = 0;
  for (const v of G.vehicles) {
    const d = Math.hypot(v.pos.x - P.x, v.pos.z - P.z);
    if (v.net) { if (d < 210 && (v.driver === 'npc' || v.driver === 'cop')) count++; continue; }
    if (v.ai instanceof TrafficAI && (v.driver === 'npc' || v.driver === 'cop')) { count++; if (d > 240 && !(v.armored && !v.armored.done)) v.remove(); }
    else if (v.dead && v.deadT > 20 && d > 60) v.remove();
    else if (!v.driver && !v.parked && !v.mission && !v.owned && d > 260) v.remove();
  }
  if (G.vehicles.some((v) => v.removed)) G.vehicles = G.vehicles.filter((v) => !v.removed);
  spawnCooldown -= dt;
  if (count < desired && spawnCooldown <= 0) {
    spawnCooldown = 0.15;
    const s = randomLaneSpot(P.x, P.z, 90, 210, 10);
    if (!s) return;
    const cam = G.camera, cf = new THREE.Vector3(); cam.getWorldDirection(cf);
    const dx = s.x - P.x, dz = s.z - P.z, d = Math.hypot(dx, dz);
    if (d < 170 && (dx * cf.x + dz * cf.z) / d > 0.2) return;
    for (const v of G.vehicles) if (Math.hypot(v.pos.x - s.x, v.pos.z - s.z) < 14) return;
    spawnTraffic(s);
  }
}
export function spawnTraffic(s) {
  let tot = 0; for (const t of TRAFFIC_TYPES) tot += t[1];
  let r = Math.random() * tot, type = 'sedan';
  for (const t of TRAFFIC_TYPES) { if ((r -= t[1]) < 0) { type = t[0]; break; } }
  if (Math.random() < 0.08) type = 'police';
  const v = new Vehicle(type, s.x, s.z, s.h);
  v.driver = type === 'police' ? 'cop' : 'npc'; v.ai = new TrafficAI(v, s.a, s.b);
  v.vx = Math.sin(s.h) * 9; v.vz = Math.cos(s.h) * 9;
  G.vehicles.push(v);
  return v;
}

// Parked cars appear in parking spots / driveways near the player and vanish far away.
let parkT = 0;
const PARK_TYPES = ['sedan', 'compact', 'muscle', 'sports', 'van', 'sedan', 'compact', 'pickup', 'pickup'];
export function manageParked(dt) {
  parkT -= dt; if (parkT > 0) return; parkT = 0.8;
  const P = G.player.worldPos();
  for (const s of G.world.parkingSpots) {
    if (s.v && (s.v.removed || s.v.driver || Math.hypot(s.v.pos.x - s.x, s.v.pos.z - s.z) > 3)) s.v = null;
    const d = Math.hypot(s.x - P.x, s.z - P.z);
    if (d < 170) {
      if (s.rolled) continue;
      s.rolled = true;
      if (G.net && G.net.spotTaken(s, 200)) continue;
      if (s.v || Math.random() > (s.police ? 0.9 : 0.55)) continue;
      if (G.vehicles.some((v) => Math.hypot(v.pos.x - s.x, v.pos.z - s.z) < 5)) continue;
      const v = makeVehicle(s.boat || (s.police ? 'police' : pick(PARK_TYPES)), s.x, s.z, s.h);
      v.parked = true; v.spot = s; s.v = v; G.vehicles.push(v);
    } else if (d > 240) {
      s.rolled = false;
      if (s.v && !s.v.owned && !s.v.mission && !s.v.driver) { s.v.remove(); s.v = null; }
    }
  }
  if (G.vehicles.some((v) => v.removed)) G.vehicles = G.vehicles.filter((v) => !v.removed);
}
