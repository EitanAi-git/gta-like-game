// Ultra graphics: puts the detailed cars, people and weapons in place of the normal ones near the camera, and puts
// the normal ones back when you are far away or leave Ultra.
import * as THREE from 'three';
import { G } from './state.js';
import { clamp } from './util.js';
import { partMaterial, smooth } from './ultrashape.js';
import { carModel, wheelModel, wheelKind } from './ultracars.js';
import { parts, fullLook, heldModel, heldIds, driverModel, KNEE, ELBOW, ANKLE, SHOULDER } from './ultrapeople.js';
import { TYPES } from './vehicle.js';
import { Mover, Driver, ANIM } from './ultraanim.js';
import { Motion } from './ultramotion.js';

const COP = fullLook({ skin: 0xd9a47c, shirt: 0x2b4c8c, pants: 0x1a2238, cap: 0x1a2238, hair: 0x1b1b1b });
const lightbar = () => { const g = new THREE.CapsuleGeometry(0.075, 0.42, 4, 12); g.rotateZ(Math.PI / 2); g.scale(1, 0.95, 1.7); return g; };
const DRIVERS = [[0xf1c8a5, 0x2980b9, 0x6d4c41], [0xb57a52, 0xecf0f1, 0x1b1b1b], [0x8a5a3a, 0xc0392b, 0x1b1b1b], [0xd9a47c, 0x27ae60, 0x3e2723], [0x5e3b25, 0x34495e, 0x1b1b1b], [0xf4d3b5, 0x7f8c8d, 0xc8a165]].map(([skin, shirt, hair]) => fullLook({ skin, shirt, hair }));

export class Swap {
  constructor(carFar, manFar) {
    this.carFar = carFar; this.manFar = manFar; this.geo = new Map(); this.cars = new Map(); this.men = new Map(); this.posed = []; this.motion = new Motion(carFar); this.first = true;
    this.mat = partMaterial(); this.glass = new THREE.MeshStandardMaterial({ color: 0x090d10, roughness: 0.04, metalness: 0, envMapIntensity: 2.2, transparent: true, opacity: 0.68, side: THREE.DoubleSide });
    this.part = (k, L) => this.get(parts[k][0](L), () => parts[k][1](L));
    // building a car model takes long enough to feel, so all of them are made now and not in the middle of the game
    for (const k in TYPES) if (!TYPES[k].boat) this.carGeo(k, TYPES[k]);
    for (const id of heldIds) this.get('w' + id, () => heldModel(id)); for (const L of [COP, ...DRIVERS]) this.driverGeo(L);
  }
  get(key, make) { let g = this.geo.get(key); if (!g) this.geo.set(key, (g = make())); return g; }
  carGeo(type, T) { return [this.get('car' + type, () => carModel(T, type)), this.get('wheel' + wheelKind(T), () => wheelModel(wheelKind(T)))]; }
  driverGeo(L) { return this.get('d' + JSON.stringify(L), () => driverModel(this.part, L)); }
  // builds a few body parts a frame; true once this person's are all there
  ready(L, until) { for (const k in parts) if (!this.geo.has(parts[k][0](L))) { if (performance.now() > until) return false; this.part(k, L); } return true; }
  has(o, d, far) { return d < (o ? far + 8 : far); } // a little slack, so nothing flickers at the border

  // ---------- cars ----------
  carIn(v) {
    const m = v.m, T = v.T, [M, w] = this.carGeo(v.type, T), k = m.body.children, undo = [], put = (o, q, x) => { const a = o[q]; o[q] = x; undo.push(() => { o[q] = a; }); };
    put(k[0], 'geometry', M.paint); put(k[1], 'geometry', M.head); put(k[2], 'geometry', M.tail); for (const o of m.wheels) { put(o, 'geometry', w); put(o, 'material', this.mat); }
    const add = (g, mat) => { const o = new THREE.Mesh(g, mat); m.body.add(o); undo.push(() => m.body.remove(o)); return o; };
    if (m.red) for (const o of k.slice(3, 5)) { put(o, 'geometry', this.get('bar', lightbar)); }
    const trim = add(M.trim, this.mat), glass = add(M.glass, this.glass); trim.receiveShadow = true; glass.renderOrder = 1;
    const c = { undo, glass, M, man: add(M.glass, this.mat), who: null }; c.man.visible = false; c.man.position.set(...M.seat); this.cars.set(v, c); return c;
  }
  carOut(v, c) { for (const f of c.undo.reverse()) f(); this.cars.delete(v); }
  driver(v, c) {
    let L = null; if (v.driver && !v.dead) L = v.driver === 'cop' || (v.T.police && v.driver !== 'player') ? COP : v.driver === 'player' ? fullLook(G.player.look) : v.net?.driver?.ped?.look ? fullLook(v.net.driver.ped.look) : DRIVERS[v.id % DRIVERS.length];
    if (L !== c.who) { const key = L && JSON.stringify(L); if (key !== c.key) { c.key = key; if (L) c.man.geometry = this.driverGeo(L); } if (v.driver !== 'player') c.who = L; }
    c.man.visible = !!L; c.look = L; c.glass.visible = !v.dead;
  }

  // ---------- people ----------
  manIn(ch) {
    const L = fullLook(ch.look), undo = [], put = (o, q, x) => { const a = o[q]; o[q] = x; undo.push(() => { o[q] = a; }); };
    const swap = (mesh, g) => { put(mesh, 'geometry', g); put(mesh, 'material', this.mat); }, joint = (limb, g, y) => { const o = new THREE.Mesh(g, this.mat); o.position.y = y; o.castShadow = true; limb.add(o); undo.push(() => limb.remove(o)); return o; };
    swap(ch.torso, this.part('torso', L)); swap(ch.head, this.part('head', L));
    for (const [s, k] of [['L', ch.legL], ['R', ch.legR]]) swap(k.children[0], this.part('thigh', L)); swap(ch.armL.children[0], this.part('upL', L)); swap(ch.armR.children[0], this.part('upR', L));
    put(ch.armL.position, 'x', -SHOULDER); put(ch.armR.position, 'x', SHOULDER);
    const knee = [ch.legL, ch.legR].map((o) => joint(o, this.part('shin', L), KNEE)), foot = knee.map((o, i) => joint(o, this.part(i ? 'footR' : 'footL', L), ANKLE)), elbow = [joint(ch.armL, this.part('loL', L), ELBOW), joint(ch.armR, this.part('loR', L), ELBOW)];
    const c = { undo, put, move: new Mover(ch, { knee, foot, elbow }), held: new Set() };
    this.men.set(ch, c); return c;
  }
  manOut(ch, c) { for (const f of c.undo.reverse()) f(); this.men.delete(ch); }
  held(ch, c) { for (const id in ch.weapons) if (!c.held.has(id)) { c.held.add(id); c.put(ch.weapons[id], 'geometry', this.get('w' + id, () => heldModel(id))); c.put(ch.weapons[id], 'material', this.mat); } }

  update(cam, dt, all) {
    let budget = all ? 1e9 : 3; const seen = new Set(), t0 = performance.now(), spare = () => budget > 0 && (all || performance.now() - t0 < 5);
    for (const v of G.vehicles) {
      if (v.crewChar) seen.add(v.crewChar); if (v.T.boat) continue; let c = this.cars.get(v); const near = this.has(c, cam.distanceTo(v.pos), this.carFar);
      if (!near || v.removed) { if (c) this.carOut(v, c); continue; } if (!c) { if (v.hidden || !spare()) continue; budget--; c = this.carIn(v); } this.driver(v, c);
    }
    for (const [v, c] of this.cars) if (v.removed) this.carOut(v, c);
    for (const o of G.scene.children) if (o.userData.char) seen.add(o.userData.char);
    for (const ch of seen) { ch.root.updateWorldMatrix(true, false); const p = _v.setFromMatrixPosition(ch.root.matrixWorld), c = this.men.get(ch); if (!this.has(c, cam.distanceTo(p), this.manFar)) { if (c) this.manOut(ch, c); continue; } if (c) this.held(ch, c); else if (ch.root.visible && spare() && (all || cam.distanceTo(p) < 18 || this.ready(fullLook(ch.look), t0 + 2))) { budget--; this.held(ch, this.manIn(ch)); } }
    for (const [ch, c] of this.men) if (!seen.has(ch)) this.manOut(ch, c);
  }
  // ---------- movement: everyone and everything in its detailed pose, only while the picture is drawn ----------
  pose(cam, dt) {
    if (this.posed.length || this.motion.keep.length) this.unpose(); dt = Math.min(dt, 0.1); const M = this.motion, P = G.player, who = this.who || (this.who = new Map()), at = this.at || (this.at = new Map()); who.clear(); at.clear();
    who.set(P.char, P); for (const p of G.peds) who.set(p.char, p); M.things(cam, dt); M.heli(dt);
    this.getIn(P, dt);
    for (const v of G.vehicles) {
      if (!v.root.visible || v.removed) continue;
      if (v.T.boat) { if (cam.distanceToSquared(v.pos) < 40000) { const on = []; if (P.vehicle === v) on.push(P.char.root); for (const p of G.peds) if (p.net?.ride === v) on.push(p.char.root); const x = M.boat(v, dt, () => on); if (v.crewChar) at.set(v.crewChar, x); for (const o of on) at.set(o.userData.char, x); } continue; }
      const c = this.cars.get(v); if (c) { M.car(v, c, dt); this.atWheel(v, c, cam, dt); }
    }
    for (const [ch, c] of this.men) { const o = c.move, show = ch.root.visible; if (!show && !c.lift) continue; o.pose(dt, who.get(ch), c.lift || at.get(ch)); o.apply(); this.posed.push(o); }
  }
  unpose() { for (const o of this.posed) o.restore(); this.posed.length = 0; this.motion.restore(); if (this.back) { this.back(); this.back = null; } }
  // close to the camera the driver really steers; further away one simple model does
  atWheel(v, c, cam, dt) {
    const near = c.man.visible && cam.distanceToSquared(v.pos) < (c.rig ? 784 : 625), L = c.look; if (c.rig && (!near || c.rigKey !== c.key)) { v.m.body.remove(c.rig.group); c.rig = null; }
    if (near && !c.rig) { c.rig = new Driver(this.part, L, this.mat, c.M.seat, c.M.wheel); c.rigKey = c.key; v.m.body.add(c.rig.group); if (!c.rigUndo) c.undo.push((c.rigUndo = () => { if (c.rig) v.m.body.remove(c.rig.group); c.rig = null; })); }
    if (c.rig) { c.man.visible = false; c.rig.pose(dt, v, c.r || 0, c.p || 0); }
  }
  // the player climbs in and out instead of just vanishing
  getIn(P, dt) {
    const c = this.men.get(P.char), r = P.char.root, v = P.vehicle && !P.vehicle.T.boat ? P.vehicle : null; if (!c) { this.car = v; this.lastPos = null; return; }
    if (v && v !== this.car && this.lastPos && !this.first) { const l = v.toLocal(this.lastPos.x, this.lastPos.z); c.board = { v, t: 0, x: l.lx, z: l.lz, y: this.lastPos.y - v.pos.y, h: r.rotation.y - v.h, out: false }; } else if (!v && this.car && !P.dead && !this.first) { const l = this.car.toLocal(P.pos.x, P.pos.z); if (!this.car.removed) c.board = { v: this.car, t: 0, x: l.lx, z: l.lz, y: P.pos.y - this.car.pos.y, h: r.rotation.y - this.car.h, out: true }; }
    this.car = v; this.first = false; if (!v) this.lastPos = (this.lastPos || new THREE.Vector3()).copy(r.position); c.lift = null; const b = c.board; if (!b) return; b.t += dt / ANIM.board; const cc = this.cars.get(b.v); if (b.t >= 1 || !cc || b.v.removed || Math.hypot(b.x, b.z) > 6) { c.board = null; return; }
    const q = b.out ? (1 - b.t) ** 3 : b.t * b.t, S = cc.M.seat, vis = r.visible, p = r.position.clone(), h = r.rotation.y, lx = b.x + (S[0] - b.x) * q, lz = b.z + (S[2] - b.z) * q, s = Math.sin(b.v.h), o = Math.cos(b.v.h); if (b.out && !vis) return;
    r.visible = true; r.position.set(b.v.pos.x + lx * o + lz * s, b.v.pos.y + b.y + (S[1] - 1.35 - b.y) * q, b.v.pos.z - lx * s + lz * o); r.rotation.y = b.v.h + b.h * (1 - q); if (!b.out && cc) cc.man.visible = false; c.lift = { crouch: b.out ? 1 - smooth(0.3, 1, b.t) : smooth(0, 0.6, b.t) }; this.back = () => { r.visible = vis; r.position.copy(p); r.rotation.y = h; };
  }
  dispose() { this.unpose(); this.motion.dispose(); for (const [v, c] of this.cars) this.carOut(v, c); for (const [h, c] of this.men) this.manOut(h, c); for (const g of this.geo.values()) for (const x of g.dispose ? [g] : [g.paint, g.trim, g.glass, g.head, g.tail]) x.dispose(); this.mat.dispose(); this.glass.dispose(); }
}
const _v = new THREE.Vector3();
