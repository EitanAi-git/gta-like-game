// Smooth low-poly humanoid (capsules + spheres) with procedural animation.
// Each limb is a single merged, vertex-coloured mesh sharing one material to keep draw calls low.
import * as THREE from 'three';
import { damp } from './util.js';
import { mergeColored } from './geom.js';

const cap = (r, len, sx = 1, sz = 1) => { const g = new THREE.CapsuleGeometry(r, len, 4, 10); g.scale(sx, 1, sz); return g; };
const sph = (r, sx = 1, sy = 1, sz = 1, ws = 12, hs = 10, thetaLen = Math.PI) => { const g = new THREE.SphereGeometry(r, ws, hs, 0, Math.PI * 2, 0, thetaLen); g.scale(sx, sy, sz); return g; };
const G0 = {
  thigh: cap(0.1, 0.34), shin: cap(0.085, 0.34), shoe: cap(0.075, 0.16, 1.15, 1),
  torso: cap(0.2, 0.28, 1.15, 0.66), hips: sph(0.2, 1.1, 0.62, 0.72), neck: new THREE.CylinderGeometry(0.06, 0.07, 0.1, 8),
  head: sph(0.13, 1, 1.12, 1.05), nose: new THREE.BoxGeometry(0.04, 0.06, 0.05), eye: sph(0.022, 1, 1, 0.6, 6, 5),
  hair: sph(0.142, 1.02, 1.0, 1.08, 12, 8, Math.PI * 0.55), capTop: sph(0.145, 1.02, 0.85, 1.06, 12, 8, Math.PI * 0.5), brim: new THREE.CylinderGeometry(0.15, 0.15, 0.025, 12, 1, false, -Math.PI / 2, Math.PI),
  ear: sph(0.03, 0.6, 1, 1, 6, 5),
  upper: cap(0.078, 0.22), fore: cap(0.064, 0.24), hand: sph(0.06, 1, 1.2, 0.9, 8, 6),
};
G0.shoe.rotateX(Math.PI / 2);
const MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
const cache = new Map();
function cached(key, build) { if (!cache.has(key)) cache.set(key, build()); return cache.get(key); }

// weapon models held in the right hand (hand at y = -0.62 in arm space; arm points along -y)
const WMAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4 });
const cyl = (r1, r2, h, seg = 8) => new THREE.CylinderGeometry(r1, r2, h, seg);
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const WEAPON_GEO = {
  bat: () => mergeColored([{ geo: cyl(0.05, 0.022, 0.85, 10), color: 0xa8743c, pos: [0, -0.95, 0.12], rot: [-0.25, 0, 0] }]),
  knife: () => mergeColored([{ geo: B(0.03, 0.12, 0.05), color: 0x222222, pos: [0, -0.66, 0.03] }, { geo: B(0.012, 0.2, 0.04), color: 0xd8dde3, pos: [0, -0.82, 0.03] }]),
  spray: () => mergeColored([{ geo: cyl(0.03, 0.03, 0.16), color: 0xe86a1a, pos: [0, -0.7, 0.04] }, { geo: B(0.025, 0.03, 0.025), color: 0x222222, pos: [0, -0.8, 0.04] }]),
  taser: () => mergeColored([{ geo: B(0.05, 0.18, 0.09), color: 0xf2c200, pos: [0, -0.72, 0.04] }, { geo: B(0.04, 0.06, 0.1), color: 0x222222, pos: [0, -0.66, 0.0] }]),
  pistol: () => mergeColored([{ geo: B(0.05, 0.24, 0.07), color: 0x1d1d1f, pos: [0, -0.72, 0.04] }, { geo: B(0.045, 0.06, 0.12), color: 0x2a2a2c, pos: [0, -0.64, -0.02] }]),
  smg: () => mergeColored([{ geo: B(0.06, 0.4, 0.09), color: 0x1d1d1f, pos: [0, -0.78, 0.04] }, { geo: B(0.05, 0.08, 0.16), color: 0x2a2a2c, pos: [0, -0.66, 0.04] }]),
  shotgun: () => mergeColored([{ geo: cyl(0.028, 0.028, 0.75), color: 0x222222, pos: [0, -0.92, 0.06] }, { geo: B(0.06, 0.3, 0.09), color: 0x6b4423, pos: [0, -0.55, 0.06] }]),
  rifle: () => mergeColored([{ geo: B(0.06, 0.75, 0.08), color: 0x26292c, pos: [0, -0.85, 0.05] }, { geo: B(0.05, 0.12, 0.2), color: 0x1d1d1f, pos: [0, -0.7, -0.03] }, { geo: B(0.04, 0.2, 0.06), color: 0x3a3f22, pos: [0, -0.5, 0.05] }]),
  rpg: () => mergeColored([{ geo: cyl(0.075, 0.075, 1.1, 12), color: 0x3d4a2a, pos: [0, -0.75, 0.08] }, { geo: cyl(0.1, 0.06, 0.25, 12), color: 0x5a3a1a, pos: [0, -1.35, 0.08] }]),
};

const SKINS = [0xf1c8a5, 0xd9a47c, 0xb57a52, 0x8a5a3a, 0x5e3b25, 0xf4d3b5];
const SHIRTS = [0xc0392b, 0x2980b9, 0x27ae60, 0xf1c40f, 0x8e44ad, 0xecf0f1, 0x34495e, 0xe67e22, 0x16a085, 0x7f8c8d, 0xd35400, 0x1abc9c, 0xff6f91];
const PANTS = [0x2c3e50, 0x1b1b1b, 0x5d4037, 0x34495e, 0x283593, 0x6d6d6d, 0x8d6e63];
const HAIR = [0x1b1b1b, 0x3e2723, 0x6d4c41, 0xc8a165, 0x9e9e9e, 0x8d3d1d];
const r = (a) => a[Math.floor(Math.random() * a.length)];
export function randomLook() { return { skin: r(SKINS), shirt: r(SHIRTS), pants: r(PANTS), hair: r(HAIR), shoes: r([0x151515, 0x3a2a1a, 0xeeeeee, 0x1b2a4a]) }; }

export class Character {
  constructor(look = randomLook()) {
    this.root = new THREE.Group(); this.root.userData.char = this; this.look = look; // Ultra finds people this way
    this.body = new THREE.Group(); // pivot at feet for falling over
    this.root.add(this.body);
    const L = { shoes: 0x151515, ...look };
    const legGeo = cached(`leg${L.pants}_${L.shoes}`, () => mergeColored([
      { geo: G0.thigh, color: L.pants, pos: [0, -0.24, 0] }, { geo: G0.shin, color: L.pants, pos: [0, -0.63, 0] }, { geo: G0.shoe, color: L.shoes, pos: [0, -0.86, 0.05] }]));
    const torsoGeo = cached(`torso${L.shirt}_${L.skin}_${L.pants}_${L.vest || 0}`, () => {
      const parts = [{ geo: G0.torso, color: L.shirt, pos: [0, 0.03, 0] }, { geo: G0.hips, color: L.pants, pos: [0, -0.27, 0] }, { geo: G0.neck, color: L.skin, pos: [0, 0.36, 0] }];
      if (L.vest) parts.push({ geo: cap(0.205, 0.2, 1.17, 0.7), color: L.vest, pos: [0, 0.06, 0] });
      return mergeColored(parts);
    });
    const headGeo = cached(`head${L.skin}_${L.hair}_${L.cap}`, () => {
      const parts = [{ geo: G0.head, color: L.skin }, { geo: G0.nose, color: L.skin, pos: [0, -0.01, 0.135] },
        { geo: G0.eye, color: 0x111111, pos: [-0.05, 0.03, 0.122] }, { geo: G0.eye, color: 0x111111, pos: [0.05, 0.03, 0.122] },
        { geo: G0.ear, color: L.skin, pos: [-0.13, 0, 0] }, { geo: G0.ear, color: L.skin, pos: [0.13, 0, 0] }];
      if (L.cap) parts.push({ geo: G0.capTop, color: L.cap, pos: [0, 0.04, -0.005] }, { geo: G0.brim, color: L.cap, pos: [0, 0.06, 0.06] });
      else parts.push({ geo: G0.hair, color: L.hair, pos: [0, 0.02, -0.01] });
      return mergeColored(parts);
    });
    const armGeo = cached(`arm${L.shirt}_${L.skin}_${L.sleeve || 0}`, () => mergeColored([
      { geo: G0.upper, color: L.shirt, pos: [0, -0.16, 0] }, { geo: G0.fore, color: L.sleeve ? L.shirt : L.skin, pos: [0, -0.43, 0] }, { geo: G0.hand, color: L.skin, pos: [0, -0.63, 0] }]));
    const mesh = (g, shadow) => { const m = new THREE.Mesh(g, MAT); m.castShadow = shadow; return m; };
    this.legL = new THREE.Group(); this.legL.position.set(-0.1, 0.92, 0); this.legL.add(mesh(legGeo, true));
    this.legR = new THREE.Group(); this.legR.position.set(0.1, 0.92, 0); this.legR.add(mesh(legGeo, true));
    this.torso = mesh(torsoGeo, true); this.torso.position.y = 1.2;
    this.head = mesh(headGeo, true); this.head.position.y = 1.72;
    this.armL = new THREE.Group(); this.armL.position.set(-0.3, 1.48, 0); this.armL.add(mesh(armGeo, false));
    this.armR = new THREE.Group(); this.armR.position.set(0.3, 1.48, 0); this.armR.add(mesh(armGeo, false));
    this.body.add(this.legL, this.legR, this.torso, this.head, this.armL, this.armR);
    this.weapons = {}; this.weapon = null;
    this.phase = Math.random() * 6;
    this.punchT = 0; this.swing = false;
    this.aim = 0;
  }
  setWeapon(id) {
    if (id === this.weapon) return;
    if (this.weapon && this.weapons[this.weapon]) this.weapons[this.weapon].visible = false;
    this.weapon = id;
    if (!id || id === 'fists' || !WEAPON_GEO[id]) return;
    if (!this.weapons[id]) {
      const m = new THREE.Mesh(cached('w_' + id, WEAPON_GEO[id]), WMAT);
      this.armR.add(m); this.weapons[id] = m;
    }
    this.weapons[id].visible = true;
  }
  // kept for compatibility
  setWeaponVisible(v, big = false) { this.setWeapon(v ? (big ? 'smg' : 'pistol') : null); }
  punch(swing = false) { this.punchT = swing ? 0.45 : 0.3; this.swing = swing; this.punchDur = this.punchT; }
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
    let rArm = swingR * (1 - this.aim) + (-Math.PI / 2) * this.aim, rZ = -0.05;
    const lArm = swingL * (1 - this.aim * (twoHand ? 1 : 0)) + (twoHand ? (-Math.PI / 2.2) * this.aim : 0);
    if (this.punchT > 0) {
      this.punchT -= dt;
      const k = Math.sin((1 - this.punchT / this.punchDur) * Math.PI);
      if (this.swing) { rArm = -Math.PI * 0.75 + k * 0.9; rZ = -0.6 + k * 1.2; }
      else rArm = (-Math.PI / 2) * k;
    }
    this.armR.rotation.x = rArm;
    this.armR.rotation.z = rZ;
    this.armL.rotation.x = lArm;
    this.armL.rotation.z = twoHand ? -0.35 * this.aim : 0.05;
    this.torso.rotation.x = speed > 5 ? 0.12 : 0;
  }
  // hands over the face (pepper sprayed) / hands up (surrender)
  pose(kind) {
    this.legL.rotation.x = this.legR.rotation.x = 0;
    if (kind === 'cover') { this.armL.rotation.set(-2.5, 0, 0.5); this.armR.rotation.set(-2.5, 0, -0.5); this.head.rotation.x = 0.3; }
    else if (kind === 'cuffed') { this.armL.rotation.set(0.55, 0, 0.45); this.armR.rotation.set(0.55, 0, -0.45); this.head.rotation.x = 0.25; }
    else if (kind === 'handsup') { this.armL.rotation.set(-3.0, 0, 0.25); this.armR.rotation.set(-3.0, 0, -0.25); this.head.rotation.x = 0; }
    else this.head.rotation.x = 0;
  }
  setDead(on) {
    this.body.rotation.x = on ? -Math.PI / 2 : 0;
    this.body.position.y = on ? 0.14 : 0;
    this.head.rotation.x = 0;
    if (on) { this.legL.rotation.x = 0.1; this.legR.rotation.x = -0.15; this.armL.rotation.x = -2.6; this.armR.rotation.x = -0.4; this.setWeapon(null); }
  }
}
