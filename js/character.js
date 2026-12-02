// Low-poly articulated humanoid with procedural animation (walk, run, aim, punch, ragdoll pose).
// Each limb is a single merged, vertex-coloured mesh sharing one material to keep draw calls low.
import * as THREE from 'three';
import { damp } from './util.js';
import { mergeColored } from './geom.js';

const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const G0 = {
  leg: B(0.19, 0.88, 0.21), shoe: B(0.2, 0.1, 0.3), torso: B(0.46, 0.62, 0.26), belt: B(0.47, 0.07, 0.27), neck: B(0.12, 0.08, 0.12),
  head: B(0.25, 0.28, 0.26), hair: B(0.27, 0.09, 0.28), hairBack: B(0.27, 0.2, 0.06), cap: B(0.29, 0.08, 0.3), brim: B(0.27, 0.03, 0.14),
  sleeve: B(0.15, 0.3, 0.16), forearm: B(0.13, 0.32, 0.14), eye: B(0.05, 0.04, 0.02),
};
const gunGeo = B(0.06, 0.28, 0.1); gunGeo.translate(0, -0.7, 0.03);
const MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
const GUN_MAT = new THREE.MeshLambertMaterial({ color: 0x1a1a1a });
const cache = new Map();
function cached(key, build) { if (!cache.has(key)) cache.set(key, build()); return cache.get(key); }

const SKINS = [0xf1c8a5, 0xd9a47c, 0xb57a52, 0x8a5a3a, 0x5e3b25, 0xf4d3b5];
const SHIRTS = [0xc0392b, 0x2980b9, 0x27ae60, 0xf1c40f, 0x8e44ad, 0xecf0f1, 0x34495e, 0xe67e22, 0x16a085, 0x7f8c8d, 0xd35400, 0x1abc9c, 0xff6f91];
const PANTS = [0x2c3e50, 0x1b1b1b, 0x5d4037, 0x34495e, 0x283593, 0x6d6d6d, 0x8d6e63];
const HAIR = [0x1b1b1b, 0x3e2723, 0x6d4c41, 0xc8a165, 0x9e9e9e, 0x8d3d1d];
const r = (a) => a[Math.floor(Math.random() * a.length)];
export function randomLook() { return { skin: r(SKINS), shirt: r(SHIRTS), pants: r(PANTS), hair: r(HAIR) }; }

export class Character {
  constructor(look = randomLook()) {
    this.root = new THREE.Group();
    this.body = new THREE.Group(); // pivot at feet for falling over
    this.root.add(this.body);
    const L = look;
    const legGeo = cached(`leg${L.pants}`, () => mergeColored([{ geo: G0.leg, color: L.pants, pos: [0, -0.44, 0] }, { geo: G0.shoe, color: 0x151515, pos: [0, -0.87, 0.04] }]));
    const torsoGeo = cached(`torso${L.shirt}_${L.skin}`, () => mergeColored([{ geo: G0.torso, color: L.shirt }, { geo: G0.belt, color: 0x222222, pos: [0, -0.28, 0] }, { geo: G0.neck, color: L.skin, pos: [0, 0.33, 0] }]));
    const headGeo = cached(`head${L.skin}_${L.hair}_${L.cap}`, () => {
      const parts = [{ geo: G0.head, color: L.skin }, { geo: G0.eye, color: 0x111111, pos: [-0.06, 0.03, 0.13] }, { geo: G0.eye, color: 0x111111, pos: [0.06, 0.03, 0.13] }];
      if (L.cap) parts.push({ geo: G0.cap, color: L.cap, pos: [0, 0.17, 0] }, { geo: G0.brim, color: L.cap, pos: [0, 0.14, 0.18] });
      else parts.push({ geo: G0.hair, color: L.hair, pos: [0, 0.17, 0] }, { geo: G0.hairBack, color: L.hair, pos: [0, 0.06, -0.12] });
      return mergeColored(parts);
    });
    const armGeo = cached(`arm${L.shirt}_${L.skin}`, () => mergeColored([{ geo: G0.sleeve, color: L.shirt, pos: [0, -0.15, 0] }, { geo: G0.forearm, color: L.skin, pos: [0, -0.45, 0] }]));
    const mesh = (g, shadow) => { const m = new THREE.Mesh(g, MAT); m.castShadow = shadow; return m; };
    this.legL = new THREE.Group(); this.legL.position.set(-0.11, 0.92, 0); this.legL.add(mesh(legGeo, true));
    this.legR = new THREE.Group(); this.legR.position.set(0.11, 0.92, 0); this.legR.add(mesh(legGeo, true));
    this.torso = mesh(torsoGeo, true); this.torso.position.y = 1.23;
    this.head = mesh(headGeo, true); this.head.position.y = 1.7;
    this.armL = new THREE.Group(); this.armL.position.set(-0.31, 1.5, 0); this.armL.add(mesh(armGeo, false));
    this.armR = new THREE.Group(); this.armR.position.set(0.31, 1.5, 0); this.armR.add(mesh(armGeo, false));
    this.gun = new THREE.Mesh(gunGeo, GUN_MAT); this.gun.visible = false; this.armR.add(this.gun);
    this.body.add(this.legL, this.legR, this.torso, this.head, this.armL, this.armR);
    this.phase = Math.random() * 6;
    this.punchT = 0;
    this.aim = 0;
  }
  setWeaponVisible(v, big = false) { this.gun.visible = v; this.gun.scale.set(1, big ? 1.6 : 1, big ? 1.3 : 1); }
  punch() { this.punchT = 0.3; }
  // speed in m/s, aiming 0..1
  animate(dt, speed, aiming = false, twoHand = false) {
    const run = Math.min(speed / 6.5, 1.2);
    this.phase += dt * (speed > 0.2 ? 2.2 + speed * 1.25 : 0);
    const amp = speed > 0.2 ? 0.35 + run * 0.55 : 0;
    const s = Math.sin(this.phase) * amp;
    this.legL.rotation.x = damp(this.legL.rotation.x, s, 18, dt);
    this.legR.rotation.x = damp(this.legR.rotation.x, -s, 18, dt);
    this.body.position.y = speed > 0.2 ? Math.abs(Math.cos(this.phase)) * 0.05 * run : 0;
    this.aim = damp(this.aim, aiming ? 1 : 0, 14, dt);
    const swingR = -s * 0.8, swingL = s * 0.8;
    let rArm = swingR * (1 - this.aim) + (-Math.PI / 2) * this.aim;
    const lArm = swingL * (1 - this.aim * (twoHand ? 1 : 0)) + (twoHand ? (-Math.PI / 2.2) * this.aim : 0);
    if (this.punchT > 0) {
      this.punchT -= dt;
      rArm = (-Math.PI / 2) * Math.sin((1 - this.punchT / 0.3) * Math.PI);
    }
    this.armR.rotation.x = rArm;
    this.armL.rotation.x = lArm;
    this.armL.rotation.z = twoHand ? -0.35 * this.aim : 0.05;
    this.armR.rotation.z = -0.05;
    this.torso.rotation.x = speed > 5 ? 0.12 : 0;
  }
  setDead(on) {
    this.body.rotation.x = on ? -Math.PI / 2 : 0;
    this.body.position.y = on ? 0.14 : 0;
    if (on) { this.legL.rotation.x = 0.1; this.legR.rotation.x = -0.15; this.armL.rotation.x = -2.6; this.armR.rotation.x = -0.4; this.gun.visible = false; }
  }
}
