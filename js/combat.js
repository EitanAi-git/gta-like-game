// Weapons, hit detection (rays vs buildings/cars/people), damage, explosions and tracers.
import * as THREE from 'three';
import { G, diff } from './state.js';
import { rayBuildings, lineOfSight } from './world.js';
import { clamp } from './util.js';

export const WEAPONS = {
  fists: { name: 'FISTS', melee: true, dmg: 15, rate: 0.42, reach: 1.7 },
  bat: { name: 'BASEBALL BAT', melee: true, dmg: 36, rate: 0.6, reach: 2.2, swing: true, knock: 0.45, price: 150 },
  knife: { name: 'KNIFE', melee: true, dmg: 48, rate: 0.45, reach: 1.8, price: 250 },
  spray: { name: 'PEPPER SPRAY', spray: true, rate: 0.08, range: 6.5, noReload: true, price: 120, ammoPrice: 40, ammoPack: 100, startAmmo: 100 },
  taser: { name: 'TASER', taser: true, rate: 1.4, range: 15, infinite: true },
  pistol: { name: 'PISTOL', dmg: 30, rate: 0.2, mag: 12, spread: 0.006, range: 160, recoil: 0.012, price: 400, ammoPrice: 60, ammoPack: 36 },
  smg: { name: 'SMG', dmg: 17, rate: 0.075, mag: 30, spread: 0.02, range: 120, auto: true, recoil: 0.006, twoHand: true, price: 1500, ammoPrice: 120, ammoPack: 90 },
  shotgun: { name: 'SHOTGUN', dmg: 15, pellets: 8, rate: 0.85, mag: 6, spread: 0.055, range: 60, recoil: 0.05, twoHand: true, price: 2500, ammoPrice: 100, ammoPack: 16 },
  rifle: { name: 'ASSAULT RIFLE', dmg: 27, rate: 0.1, mag: 30, spread: 0.011, range: 220, auto: true, recoil: 0.008, twoHand: true, price: 5000, ammoPrice: 180, ammoPack: 90 },
  rpg: { name: 'ROCKET LAUNCHER', rocket: true, rate: 1.6, mag: 1, range: 300, recoil: 0.06, twoHand: true, price: 15000, ammoPrice: 600, ammoPack: 3 },
};
export const WEAPON_ORDER = ['fists', 'bat', 'knife', 'spray', 'taser', 'pistol', 'smg', 'shotgun', 'rifle', 'rpg'];

export function crime(type, pos, victim = null) { if (G.wanted) G.wanted.crime(type, pos, victim); }

// ----- tracers & muzzle flash light -----
const tracers = [];
let flashLight = null;
export function initCombat(scene) {
  for (let i = 0; i < 24; i++) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 1], 3));
    const m = new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const l = new THREE.Line(g, m); l.frustumCulled = false; l.visible = false;
    scene.add(l); tracers.push({ l, t: 0 });
  }
  flashLight = new THREE.PointLight(0xffc070, 0, 18, 2);
  scene.add(flashLight);
}
let ti = 0;
export function tracer(a, b, color = 0xffe9a0) {
  const tr = tracers[ti]; ti = (ti + 1) % tracers.length;
  const p = tr.l.geometry.attributes.position;
  p.setXYZ(0, a.x, a.y, a.z); p.setXYZ(1, b.x, b.y, b.z); p.needsUpdate = true;
  tr.l.material.color.set(color); tr.l.material.opacity = 0.9; tr.l.visible = true; tr.t = 0.07;
}
export function muzzleFlash(p) {
  G.particles.flash(p);
  flashLight.position.copy(p); flashLight.intensity = 30;
}
export function updateCombat(dt) {
  updateRockets(dt);
  for (const tr of tracers) if (tr.t > 0) { tr.t -= dt; tr.l.material.opacity = Math.max(0, tr.t / 0.07) * 0.9; if (tr.t <= 0) tr.l.visible = false; }
  if (flashLight.intensity > 0) flashLight.intensity = Math.max(0, flashLight.intensity - dt * 400);
}

// ----- ray tests -----
function rayOBB(o, d, v) {
  const s = Math.sin(v.h), c = Math.cos(v.h);
  const rx = o.x - v.pos.x, rz = o.z - v.pos.z;
  const ox = rx * c - rz * s, oz = rx * s + rz * c, oy = o.y - v.pos.y;
  const dx = d.x * c - d.z * s, dz = d.x * s + d.z * c, dy = d.y;
  const W = v.T.wid / 2, L = v.T.len / 2;
  let tmin = -Infinity, tmax = Infinity;
  const slab = (oo, dd, lo, hi) => {
    if (Math.abs(dd) < 1e-9) { if (oo < lo || oo > hi) { tmin = Infinity; } return; }
    let t1 = (lo - oo) / dd, t2 = (hi - oo) / dd; if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
  };
  slab(ox, dx, -W, W); slab(oy, dy, 0.25, v.T.hgt); slab(oz, dz, -L, L);
  if (tmax >= Math.max(tmin, 0) && tmin !== Infinity) return Math.max(tmin, 0);
  return null;
}
function rayPed(o, d, p) {
  const r = 0.34, fx = o.x - p.pos.x, fz = o.z - p.pos.z;
  const a = d.x * d.x + d.z * d.z; if (a < 1e-9) return null;
  const b = 2 * (fx * d.x + fz * d.z), c = fx * fx + fz * fz - r * r;
  const disc = b * b - 4 * a * c; if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const top = p.dead || p.state === 'ragdoll' ? 0.5 : 1.88;
  for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
    if (t < 0) continue;
    const y = o.y + d.y * t - p.pos.y;
    if (y >= 0 && y <= top) return { t, head: !p.dead && y > 1.56 };
  }
  return null;
}
function raySphere(o, d, cx, cy, cz, r) {
  const fx = o.x - cx, fy = o.y - cy, fz = o.z - cz;
  const b = fx * d.x + fy * d.y + fz * d.z, c = fx * fx + fy * fy + fz * fz - r * r;
  const disc = b * b - c; if (disc < 0) return null;
  const t = -b - Math.sqrt(disc); return t >= 0 ? t : null;
}
export function raycast(o, d, maxT, opts = {}) {
  const minT = opts.minT || 0;
  let best = { t: rayBuildings(o, d, maxT), type: 'building', obj: null };
  if (best.t >= maxT) best.type = null;
  if (d.y < -1e-4) { const tg = (0.05 - o.y) / d.y; if (tg > minT && tg < best.t) best = { t: tg, type: 'ground' }; }
  for (const v of G.vehicles) {
    if (v === opts.ignoreVehicle || v.removed) continue;
    const t = rayOBB(o, d, v);
    if (t !== null && t > minT && t < best.t) best = { t, type: 'vehicle', obj: v };
  }
  for (const p of G.peds) {
    if (p.removed || p.inCar) continue;
    const r = rayPed(o, d, p);
    if (r && r.t > minT && r.t < best.t) best = { t: r.t, type: 'ped', obj: p, head: r.head };
  }
  if (G.heli && !G.heli.dead) {
    const t = raySphere(o, d, G.heli.pos.x, G.heli.pos.y, G.heli.pos.z, 2.6);
    if (t !== null && t > minT && t < best.t) best = { t, type: 'heli', obj: G.heli };
  }
  best.point = o.clone().addScaledVector(d, Math.min(best.t, maxT));
  return best;
}

// Apply a bullet hit result.
export function applyHit(hit, dmg, dir, src) {
  if (!hit.type) return;
  if (hit.type === 'ped') {
    hit.obj.takeDamage(dmg * (hit.head ? 2.6 : 1), src, dir, { head: hit.head });
    G.particles.blood(hit.point, 6);
  } else if (hit.type === 'vehicle') {
    const v = hit.obj, l = v.toLocal(hit.point.x, hit.point.z);
    const fuel = l.lz < -v.T.len * 0.25 && hit.point.y < v.pos.y + 0.9 ? 1.8 : 1; // shots to the fuel tank
    v.damage(dmg * 3 * fuel, src);
    G.particles.sparks(hit.point, 5);
    if (v.driver === 'npc' && v.ai && v.ai.onHit) v.ai.onHit('player');
  } else if (hit.type === 'heli') {
    hit.obj.damage(dmg, src);
    G.particles.sparks(hit.point, 6);
  } else {
    G.particles.sparks(hit.point, 3);
    G.particles.dust(hit.point, 2);
  }
}

// NPC shooting at the player: probabilistic hit model.
const _m = new THREE.Vector3(), _t = new THREE.Vector3();
export function npcShoot(from, acc, dmg, weapon = 'pistol', cop = false) {
  const P = G.player;
  if (P.dead) return;
  if (cop) { acc *= diff().cop.acc; dmg *= diff().cop.dmg; }
  const v = P.vehicle;
  _t.copy(P.worldPos()); _t.y += v ? 1 : 1.2;
  const dist = from.distanceTo(_t);
  const moving = v ? Math.min(1, v.absSpeed / 25) : Math.min(1, P.moveSpeed / 7);
  const chance = acc * diff().npcAcc * clamp(1.25 - dist / 45, 0.1, 1) * (1 - moving * 0.45) * (v ? 0.85 : 1);
  _m.copy(_t);
  if (Math.random() < chance) {
    if (v) { v.damage(dmg * 1.6, 'npc'); P.takeDamage(dmg * 0.3, 'npc'); }
    else P.takeDamage(dmg, 'npc');
  } else {
    _m.x += (Math.random() - 0.5) * 3; _m.y += (Math.random() - 0.3) * 1.5; _m.z += (Math.random() - 0.5) * 3;
  }
  shotFx(from, weapon);
}
function shotFx(from, weapon) {
  tracer(from, _m, 0xffd27a);
  G.particles.flash(from);
  G.audio && G.audio.gun(weapon, from);
  if (G.net) G.net.shot(from, _m, weapon);
}

// NPC shooting at another NPC
export function npcShootPed(from, target, acc, dmg, weapon = 'pistol', src = 'npc') {
  _t.copy(target.pos); _t.y += 1.2;
  const dist = from.distanceTo(_t);
  const chance = acc * clamp(1.25 - dist / 45, 0.1, 1) * (target.speed > 3 ? 0.6 : 1);
  _m.copy(_t);
  if (Math.random() < chance) { target.takeDamage(dmg * 1.5, src, null, { from }); G.particles.blood(_t, 4); }
  else { _m.x += (Math.random() - 0.5) * 3; _m.y += (Math.random() - 0.3) * 1.5; _m.z += (Math.random() - 0.5) * 3; }
  shotFx(from, weapon);
}

// ----- rockets -----
const rockets = [];
const rocketGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.6, 8); rocketGeo.rotateX(Math.PI / 2);
const rocketMat = new THREE.MeshBasicMaterial({ color: 0x556b2f });
export function fireRocket(from, dir, src, ignoreVehicle = null) {
  const m = new THREE.Mesh(rocketGeo, rocketMat);
  m.position.copy(from); m.lookAt(from.clone().add(dir));
  G.scene.add(m);
  if (G.net && src === 'player') G.net.rocket(from, dir);
  rockets.push({ m, pos: from.clone(), dir: dir.clone(), t: 0, src, ignoreVehicle });
}
function updateRockets(dt) {
  for (const r of rockets) {
    const step = 60 * dt;
    const hit = raycast(r.pos, r.dir, step, { ignoreVehicle: r.ignoreVehicle });
    r.t += dt;
    if ((hit.type && hit.t <= step) || r.t > 5) {
      const at = hit.type ? hit.point.clone().addScaledVector(r.dir, -0.3) : r.pos.clone();
      if (r.src !== 'ghost') explosion(at, 9, r.src); // ghost: another player's rocket, their game sends the blast
      G.scene.remove(r.m); r.dead = true; continue;
    }
    r.pos.addScaledVector(r.dir, step); r.m.position.copy(r.pos);
    G.particles.fire(r.pos, 0.4); if (Math.random() < 0.7) G.particles.smoke(r.pos, false, 0.5);
  }
  for (let i = rockets.length - 1; i >= 0; i--) if (rockets[i].dead) rockets.splice(i, 1);
}

// ----- pepper spray & taser -----
const SPRAY_COL = new THREE.Color(0xff8a2a);
export function sprayCone(origin, dir, range, src) {
  for (let k = 0; k < 3; k++) {
    const sp = 6 + Math.random() * 4;
    G.particles.normal.spawn({ x: origin.x, y: origin.y, z: origin.z, vx: dir.x * sp + (Math.random() - 0.5) * 1.5, vy: dir.y * sp + (Math.random() - 0.5) * 1.5, vz: dir.z * sp + (Math.random() - 0.5) * 1.5,
      life: 0.6, size: 0.15, size1: 0.9, alpha: 0.45, color: SPRAY_COL, drag: 2.5 });
  }
  for (const p of G.peds) {
    if (p.dead || p.removed) continue;
    const dx = p.pos.x - origin.x, dy = p.pos.y + 1.5 - origin.y, dz = p.pos.z - origin.z, d = Math.hypot(dx, dy, dz);
    if (d > range || d < 0.01) continue;
    if ((dx * dir.x + dy * dir.y + dz * dir.z) / d < 0.86) continue;
    if (!lineOfSight(origin.x, origin.y, origin.z, p.pos.x, p.pos.y + 1.5, p.pos.z)) continue;
    p.stun('pepper', 7, src);
  }
}
export function taserShot(origin, dir, range, src, muzzle) {
  const hit = raycast(origin, dir, range, { minT: G.cam.dist * 0.85 });
  tracer(muzzle, hit.point, 0x6fd0ff);
  G.particles.sparks(hit.point, 6, new THREE.Color(0x8fdcff));
  G.audio && G.audio.taser();
  if (G.net) G.net.shot(muzzle, hit.point, 'taser');
  if (hit.type === 'ped') hit.obj.stun('taser', 6, src);
}

// ----- explosions -----
// remote: this blast came from another player's game (which shows it to everyone already)
export function explosion(pos, radius, src, sourceVehicle = null, remote = false) {
  if (G.net && !remote) G.net.boom(pos, radius, src);
  G.particles.explosion(pos);
  flashLight.position.copy(pos); flashLight.intensity = 400;
  G.audio && G.audio.explosion(pos);
  const P = G.player;
  const pd = pos.distanceTo(P.worldPos());
  G.cam.shake = Math.min(1.5, G.cam.shake + Math.max(0, 1.4 - pd / 40));
  for (const p of G.peds) {
    if (p.dead || (p.net && remote)) continue;
    const d = p.pos.distanceTo(pos);
    if (d < radius) {
      const k = 1 - d / radius;
      const dir = p.pos.clone().sub(pos).setY(0).normalize();
      p.takeDamage(260 * k, src, dir, { fling: new THREE.Vector3(dir.x * 12 * k, 6 + 6 * k, dir.z * 12 * k), explosion: true });
    }
  }
  for (const v of G.vehicles) {
    if (v === sourceVehicle || v.removed) continue;
    if (v.net) { if (src === 'player' && v.isPolice && v.pos.distanceTo(pos) < radius) crime('copcar', v.pos); continue; }
    const d = v.pos.distanceTo(pos);
    if (d < radius + 2) {
      const k = Math.max(0, 1 - d / (radius + 2));
      v.damage(900 * k, src);
      const nx = (v.pos.x - pos.x) / (d || 1), nz = (v.pos.z - pos.z) / (d || 1);
      v.vx += nx * 14 * k; v.vz += nz * 14 * k; v.av += (Math.random() - 0.5) * 3 * k;
    }
  }
  if (!P.dead && !(src === 'peer' && G.net && !G.net.pvp)) {
    if (P.vehicle && P.vehicle === sourceVehicle) P.takeDamage(999, 'explosion');
    else if (pd < radius) {
      const k = 1 - pd / radius;
      P.takeDamage((P.vehicle ? 50 : 140) * k, 'explosion');
      if (!P.vehicle) P.knockdown(pos, k);
    }
  }
  if (G.heli && !G.heli.dead && G.heli.pos.distanceTo(pos) < radius + 3) G.heli.damage(500, src);
}
export { lineOfSight };
