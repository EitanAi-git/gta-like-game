// Ultra graphics: puts the detailed cars, people and weapons in place of the normal ones near the camera, and puts
// the normal ones back when you are far away or leave Ultra.
import * as THREE from 'three';
import { G } from './state.js';
import { clamp, damp } from './util.js';
import { partMaterial } from './ultrashape.js';
import { carModel, wheelModel, wheelKind } from './ultracars.js';
import { parts, fullLook, heldModel, driverModel, KNEE, ELBOW } from './ultrapeople.js';

const COP = fullLook({ skin: 0xd9a47c, shirt: 0x2b4c8c, pants: 0x1a2238, cap: 0x1a2238, hair: 0x1b1b1b });
const lightbar = () => { const g = new THREE.CapsuleGeometry(0.075, 0.42, 4, 12); g.rotateZ(Math.PI / 2); g.scale(1, 0.95, 1.7); return g; };
const DRIVERS = [[0xf1c8a5, 0x2980b9, 0x6d4c41], [0xb57a52, 0xecf0f1, 0x1b1b1b], [0x8a5a3a, 0xc0392b, 0x1b1b1b], [0xd9a47c, 0x27ae60, 0x3e2723], [0x5e3b25, 0x34495e, 0x1b1b1b], [0xf4d3b5, 0x7f8c8d, 0xc8a165]].map(([skin, shirt, hair]) => fullLook({ skin, shirt, hair }));

export class Swap {
  constructor(carFar, manFar) {
    this.carFar = carFar; this.manFar = manFar; this.geo = new Map(); this.cars = new Map(); this.men = new Map();
    this.mat = partMaterial(); this.glass = new THREE.MeshStandardMaterial({ color: 0x090d10, roughness: 0.04, metalness: 0, envMapIntensity: 2.2, transparent: true, opacity: 0.68, side: THREE.DoubleSide });
    this.part = (k, L) => this.get(parts[k][0](L), () => parts[k][1](L));
  }
  get(key, make) { let g = this.geo.get(key); if (!g) this.geo.set(key, (g = make())); return g; }
  has(o, d, far) { return d < (o ? far + 8 : far); } // a little slack, so nothing flickers at the border

  // ---------- cars ----------
  carIn(v) {
    const m = v.m, T = v.T, M = this.get('car' + v.type, () => carModel(T, v.type)), w = this.get('wheel' + wheelKind(T), () => wheelModel(wheelKind(T))), k = m.body.children, undo = [], put = (o, q, x) => { const a = o[q]; o[q] = x; undo.push(() => { o[q] = a; }); };
    put(k[0], 'geometry', M.paint); put(k[1], 'geometry', M.head); put(k[2], 'geometry', M.tail); for (const o of m.wheels) { put(o, 'geometry', w); put(o, 'material', this.mat); }
    const add = (g, mat) => { const o = new THREE.Mesh(g, mat); m.body.add(o); undo.push(() => m.body.remove(o)); return o; };
    if (m.red) for (const o of k.slice(3, 5)) { put(o, 'geometry', this.get('bar', lightbar)); }
    const trim = add(M.trim, this.mat), glass = add(M.glass, this.glass); trim.receiveShadow = true; glass.renderOrder = 1;
    const c = { undo, glass, M, man: add(M.glass, this.mat), who: null }; c.man.visible = false; c.man.position.set(...M.seat); this.cars.set(v, c); return c;
  }
  carOut(v, c) { for (const f of c.undo.reverse()) f(); this.cars.delete(v); }
  driver(v, c) {
    let L = null; if (v.driver && !v.dead) L = v.driver === 'cop' || (v.T.police && v.driver !== 'player') ? COP : v.driver === 'player' ? fullLook(G.player.look) : v.net?.driver?.ped?.look ? fullLook(v.net.driver.ped.look) : DRIVERS[v.id % DRIVERS.length];
    if (L !== c.who) { const key = L && JSON.stringify(L); if (key !== c.key) { c.key = key; if (L) c.man.geometry = this.get('d' + key, () => driverModel(this.part, L)); } if (v.driver !== 'player') c.who = L; }
    c.man.visible = !!L; c.glass.visible = !v.dead;
  }

  // ---------- people ----------
  manIn(ch) {
    const L = fullLook(ch.look), undo = [], put = (o, q, x) => { const a = o[q]; o[q] = x; undo.push(() => { o[q] = a; }); };
    const swap = (mesh, g) => { put(mesh, 'geometry', g); put(mesh, 'material', this.mat); }, joint = (limb, g, y) => { const o = new THREE.Mesh(g, this.mat); o.position.y = y; o.castShadow = true; limb.add(o); undo.push(() => limb.remove(o)); return o; };
    swap(ch.torso, this.part('torso', L)); swap(ch.head, this.part('head', L));
    for (const [s, k] of [['L', ch.legL], ['R', ch.legR]]) swap(k.children[0], this.part('thigh', L)); swap(ch.armL.children[0], this.part('upL', L)); swap(ch.armR.children[0], this.part('upR', L));
    const c = { undo, put, kL: joint(ch.legL, this.part('shinL', L), KNEE), kR: joint(ch.legR, this.part('shinR', L), KNEE), eL: joint(ch.armL, this.part('loL', L), ELBOW), eR: joint(ch.armR, this.part('loR', L), ELBOW), phase: ch.phase, run: 0, held: new Set() };
    this.men.set(ch, c); return c;
  }
  manOut(ch, c) { for (const f of c.undo.reverse()) f(); this.men.delete(ch); }
  bend(ch, c, dt) {
    for (const id in ch.weapons) if (!c.held.has(id)) { c.held.add(id); c.put(ch.weapons[id], 'geometry', this.get('w' + id, () => heldModel(id))); c.put(ch.weapons[id], 'material', this.mat); }
    if (dt <= 0) return; const rate = (ch.phase - c.phase) / dt; c.phase = ch.phase; const amp = rate > 0.1 ? clamp((rate - 2.2) / 1.25 / 6.5, 0.15, 1.2) : 0; c.run = damp(c.run, amp, 12, dt);
    const a = ch.legL.rotation.x, b = ch.legR.rotation.x, lying = Math.abs(ch.body.rotation.x) > 0.5, sit = !lying && a < -1.1 && b < -1.1, cs = Math.cos(ch.phase), knee = (s) => (sit ? 1.35 : lying ? 0.35 : c.run * (0.18 + 1.25 * Math.max(0, -s * cs) ** 1.3)), arm = (r, straight) => (straight || lying || Math.abs(r.x) > 1 || Math.abs(r.z) > 0.3 ? 0 : -(0.16 + 0.95 * c.run));
    c.kL.rotation.x = knee(1); c.kR.rotation.x = knee(-1); const w = ch.weapon && ch.weapon !== 'fists', k = Math.min(1, dt * 14);
    c.eL.rotation.x += (arm(ch.armL.rotation, false) - c.eL.rotation.x) * k; c.eR.rotation.x += (arm(ch.armR.rotation, w || ch.punchT > 0) - c.eR.rotation.x) * k;
  }

  update(cam, dt, all) {
    let budget = all ? 1e9 : 3; const seen = new Set(), t0 = performance.now(), spare = () => budget > 0 && (all || performance.now() - t0 < 5);
    for (const v of G.vehicles) {
      if (v.crewChar) seen.add(v.crewChar); if (v.T.boat) continue; let c = this.cars.get(v); const near = this.has(c, cam.distanceTo(v.pos), this.carFar);
      if (!near || v.removed) { if (c) this.carOut(v, c); continue; } if (!c) { if (v.hidden || !spare()) continue; budget--; c = this.carIn(v); } this.driver(v, c);
    }
    for (const [v, c] of this.cars) if (v.removed) this.carOut(v, c);
    for (const o of G.scene.children) if (o.userData.char) seen.add(o.userData.char);
    for (const ch of seen) { ch.root.updateWorldMatrix(true, false); const p = _v.setFromMatrixPosition(ch.root.matrixWorld), c = this.men.get(ch); if (!this.has(c, cam.distanceTo(p), this.manFar)) { if (c) this.manOut(ch, c); continue; } if (c) this.bend(ch, c, dt); else if (ch.root.visible && spare()) { budget--; this.bend(ch, this.manIn(ch), 0); } }
    for (const [ch, c] of this.men) if (!seen.has(ch)) this.manOut(ch, c);
  }
  dispose() { for (const [v, c] of this.cars) this.carOut(v, c); for (const [h, c] of this.men) this.manOut(h, c); for (const g of this.geo.values()) for (const x of g.dispose ? [g] : [g.paint, g.trim, g.glass, g.head, g.tail]) x.dispose(); this.mat.dispose(); this.glass.dispose(); }
}
const _v = new THREE.Vector3();
