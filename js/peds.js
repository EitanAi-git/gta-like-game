// Pedestrians, cops on foot and armed NPCs: walking, fleeing, fighting, ragdolls.
import * as THREE from 'three';
import { G } from './state.js';
import { Character, randomLook } from './character.js';
import { clamp, rand, randInt, pick, wrapAngle, dampAngle, damp } from './util.js';
import { blockRect, collideCircle, groundHeight, N, HALF, CELL, lineOfSight } from './world.js';
import { crime, npcShoot } from './combat.js';
import { spawnPickup } from './pickups.js';

const LOOK = {
  cop: { shirt: 0x2b4c8c, pants: 0x1a2238, cap: 0x1a2238 },
  swat: { shirt: 0x1f2226, pants: 0x1a1c20, cap: 0x0e0f11 },
  guard: { shirt: 0x3d3f44, pants: 0x202226 },
  gang: { shirt: 0x6a1b9a, pants: 0x161616 },
  target: { shirt: 0xf2f2f2, pants: 0x7a0f0f, hair: 0x111111 },
};
const HEALTH = { civ: 60, cop: 100, swat: 170, guard: 110, gang: 90, target: 160 };
const ARMED = { cop: 'pistol', swat: 'smg', guard: 'pistol', gang: 'pistol', target: 'pistol', civ: 'fists' };
const ACC = { cop: 0.42, swat: 0.5, guard: 0.38, gang: 0.33, target: 0.3, civ: 0 };
const DMG = { pistol: 9, smg: 6, shotgun: 18, fists: 7 };

function cornerPos(i, j, k) {
  const b = blockRect(i, j), m = 2;
  return k === 0 ? { x: b.x0 + m, z: b.z0 + m } : k === 1 ? { x: b.x1 - m, z: b.z0 + m } : k === 2 ? { x: b.x1 - m, z: b.z1 - m } : { x: b.x0 + m, z: b.z1 - m };
}
const CROSS = { 0: [[-1, 0, 1], [0, -1, 3]], 1: [[1, 0, 0], [0, -1, 2]], 2: [[1, 0, 3], [0, 1, 1]], 3: [[-1, 0, 2], [0, 1, 0]] };

export class Ped {
  constructor(kind, x, z, opts = {}) {
    this.kind = kind;
    this.char = new Character({ ...randomLook(), ...(LOOK[kind] || {}), ...(opts.look || {}) });
    G.scene.add(this.char.root);
    this.pos = new THREE.Vector3(x, groundHeight(x, z), z);
    this.h = opts.h ?? rand(-3, 3);
    this.health = opts.health ?? HEALTH[kind];
    this.weapon = opts.weapon ?? ARMED[kind];
    this.acc = ACC[kind];
    this.state = 'idle'; this.stateT = 0; this.dead = false; this.removed = false;
    this.speed = 0; this.vel = new THREE.Vector3(); this.spin = 0;
    this.money = kind === 'civ' ? randInt(5, 70) : 0;
    this.tough = kind === 'civ' && Math.random() < 0.15;
    this.fireT = rand(0.6, 1.6); this.burst = 0; this.punchT = 0;
    this.aggro = false; this.mission = !!opts.mission; this.deadT = 0; this.stuckT = 0; this.lastPos = this.pos.clone(); this.sideT = 0; this.side = 1;
    this.walkSpeed = rand(1.2, 1.6);
    this.char.setWeaponVisible(this.weapon !== 'fists', this.weapon === 'smg' || this.weapon === 'shotgun');
    this.char.root.position.copy(this.pos);
    if (kind === 'civ') this.initWalk();
  }
  get isCop() { return this.kind === 'cop' || this.kind === 'swat'; }
  initWalk() {
    const i = clamp(Math.floor((this.pos.x + HALF) / CELL), 0, N - 1), j = clamp(Math.floor((this.pos.z + HALF) / CELL), 0, N - 1);
    this.bi = i; this.bj = j;
    let best = 0, bd = Infinity;
    for (let k = 0; k < 4; k++) { const c = cornerPos(i, j, k); const d = Math.hypot(c.x - this.pos.x, c.z - this.pos.z); if (d < bd) { bd = d; best = k; } }
    this.corner = best; this.dir = Math.random() < 0.5 ? 1 : -1;
    this.target = cornerPos(i, j, best);
    this.state = 'walk';
  }
  nextCorner() {
    const k = this.corner;
    if (Math.random() < 0.25) {
      const opts = CROSS[k].filter(([di, dj]) => this.bi + di >= 0 && this.bi + di < N && this.bj + dj >= 0 && this.bj + dj < N);
      if (opts.length) {
        const [di, dj, nk] = pick(opts);
        this.bi += di; this.bj += dj; this.corner = nk; this.target = cornerPos(this.bi, this.bj, nk); return;
      }
    }
    this.corner = (k + this.dir + 4) % 4;
    this.target = cornerPos(this.bi, this.bj, this.corner);
  }
  flee(from, t = rand(7, 12)) {
    if (this.dead || this.state === 'ragdoll' || this.state === 'getup') return;
    if (this.kind !== 'civ' && this.kind !== 'target') return;
    this.state = 'flee'; this.stateT = t; this.fleeFrom = from.clone ? from.clone() : new THREE.Vector3(from.x, 0, from.z);
    if (Math.random() < 0.3) G.audio && G.audio.scream(this.pos);
  }
  scare(from) {
    if (this.kind === 'civ' && !this.dead && this.state !== 'fight') this.flee(from);
    else if (!this.isCop && this.kind !== 'civ' && !this.dead) this.aggro = true;
  }
  takeDamage(dmg, src, dir, opts = {}) {
    if (this.dead) return;
    this.health -= dmg;
    const killed = this.health <= 0;
    if (src === 'player') {
      if (this.kind === 'civ') crime(killed ? 'killCiv' : 'assault', this.pos);
      else if (this.isCop) crime(killed ? 'killCop' : 'hitCop', this.pos);
      this.aggro = true;
      if (killed) G.stats.kills++;
    }
    if (opts.fling) {
      this.state = 'ragdoll'; this.stateT = 0; this.vel.copy(opts.fling); this.spin = (Math.random() - 0.5) * 12;
      this.killedBy = src;
      return;
    }
    if (killed) { this.die(src); return; }
    if (this.kind === 'civ') {
      if (this.tough && src === 'player' && !opts.explosion) { this.state = 'fight'; this.aggro = true; }
      else this.flee(G.player.worldPos());
    } else if (this.kind === 'target' && this.aggro) this.flee(G.player.worldPos(), 999);
    else if (!this.isCop || G.wanted.stars > 0) this.state = 'combat';
  }
  die(src) {
    if (this.dead) return;
    this.dead = true; this.state = 'dead'; this.deadT = 0; this.health = 0;
    this.char.setDead(true);
    if (this.money > 0 && Math.random() < 0.7) spawnPickup('cash', this.pos.x + 0.5, this.pos.z, this.money, { ttl: 40 });
    if ((this.kind === 'cop' || this.kind === 'guard' || this.kind === 'gang') && Math.random() < 0.5) spawnPickup('ammo', this.pos.x - 0.5, this.pos.z, 12, { ttl: 40, weapon: 'pistol' });
    if (this.kind === 'swat' && Math.random() < 0.6) spawnPickup('ammo', this.pos.x - 0.5, this.pos.z, 30, { ttl: 40, weapon: 'smg' });
  }
  moveToward(tx, tz, speed, dt) {
    const dx = tx - this.pos.x, dz = tz - this.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.05) { this.speed = 0; return d; }
    let mx = dx / d, mz = dz / d;
    if (this.sideT > 0) { this.sideT -= dt; const sx = -mz * this.side, sz = mx * this.side; mx = mx * 0.3 + sx; mz = mz * 0.3 + sz; const l = Math.hypot(mx, mz); mx /= l; mz /= l; }
    this.pos.x += mx * speed * dt; this.pos.z += mz * speed * dt;
    this.h = dampAngle(this.h, Math.atan2(mx, mz), 10, dt);
    this.speed = speed;
    return d;
  }
  update(dt) {
    this.stateT -= dt;
    const P = G.player, pp = P.worldPos();
    switch (this.state) {
      case 'walk': {
        const d = this.moveToward(this.target.x, this.target.z, this.walkSpeed, dt);
        if (d < 0.6) this.nextCorner();
        break;
      }
      case 'flee': {
        const f = this.fleeFrom;
        let dx = this.pos.x - f.x, dz = this.pos.z - f.z; const d = Math.hypot(dx, dz) || 1;
        this.moveToward(this.pos.x + (dx / d) * 5, this.pos.z + (dz / d) * 5, 5.6, dt);
        if (this.stateT <= 0 && this.kind === 'civ') this.initWalk();
        break;
      }
      case 'ragdoll': {
        this.stateT += dt * 2; // counts up while airborne
        this.vel.y -= 20 * dt;
        this.pos.addScaledVector(this.vel, dt);
        this.char.body.rotation.x += this.spin * dt;
        const gy = groundHeight(this.pos.x, this.pos.z);
        if (this.pos.y <= gy && this.vel.y < 0) {
          this.pos.y = gy;
          if (this.vel.length() > 4) { this.vel.y = -this.vel.y * 0.25; this.vel.x *= 0.5; this.vel.z *= 0.5; }
          else {
            this.vel.set(0, 0, 0);
            if (this.health <= 0) this.die(this.killedBy);
            else { this.state = 'getup'; this.stateT = 1.4; this.char.setDead(true); }
          }
        }
        break;
      }
      case 'getup':
        if (this.stateT <= 0) {
          this.char.setDead(false);
          if (this.kind === 'civ') this.flee(pp); else this.state = 'combat';
        }
        break;
      case 'idle':
        this.speed = 0;
        if (this.aggro && this.kind !== 'civ') this.state = this.kind === 'target' ? 'flee' : 'combat';
        if (this.state === 'flee') this.fleeFrom = pp.clone();
        break;
      case 'fight': case 'combat': this.combat(dt); break;
      case 'leave': {
        const dx = this.pos.x - pp.x, dz = this.pos.z - pp.z, d = Math.hypot(dx, dz) || 1;
        this.moveToward(this.pos.x + (dx / d) * 5, this.pos.z + (dz / d) * 5, 1.6, dt);
        break;
      }
      case 'board': {
        const c = this.car;
        if (!c || c.dead || c.removed) { this.state = 'combat'; break; }
        const d = this.moveToward(c.pos.x, c.pos.z, 5.2, dt);
        if (d < 2.8) { this.boarded = true; this.remove(); }
        break;
      }
      case 'dead': this.deadT += dt; break;
    }
    if (this.state !== 'ragdoll' && this.state !== 'dead' && this.state !== 'getup') {
      collideCircle(this.pos, 0.32, this.pos.y);
      const gy = groundHeight(this.pos.x, this.pos.z);
      this.pos.y = damp(this.pos.y, gy, 20, dt);
      // stuck detection: sidestep around obstacles
      if (this.speed > 1) {
        this.stuckT += dt;
        if (this.stuckT > 0.8) {
          if (this.pos.distanceTo(this.lastPos) < 0.4) { this.sideT = 1.2; this.side = Math.random() < 0.5 ? 1 : -1; }
          this.stuckT = 0; this.lastPos.copy(this.pos);
        }
      }
    }
    const r = this.char.root;
    r.position.copy(this.pos); r.rotation.y = this.h;
    r.visible = G.camera.position.distanceTo(this.pos) < 140;
    if (!r.visible) return;
    if (this.state !== 'ragdoll' && this.state !== 'dead' && this.state !== 'getup') {
      const aiming = (this.state === 'combat' && this.weapon !== 'fists' && this.speed < 0.5);
      this.char.animate(dt, this.speed, aiming, this.weapon === 'smg');
    }
  }
  combat(dt) {
    const P = G.player;
    if (P.dead) { this.speed = 0; this.char.animate(dt, 0); return; }
    const tp = P.worldPos();
    const dx = tp.x - this.pos.x, dz = tp.z - this.pos.z, d = Math.hypot(dx, dz);
    // cops board their car when the player drives off
    if (this.isCop && this.car && !this.car.dead && !this.car.removed && P.vehicle && d > 35 && this.pos.distanceTo(this.car.pos) < 60) { this.state = 'board'; return; }
    const arrest = this.isCop && G.wanted.stars <= 1 && !P.shotCops;
    if (this.weapon === 'fists' || arrest || this.state === 'fight') {
      if (d > 1.1) this.moveToward(tp.x, tp.z, arrest ? 4.8 : 5, dt);
      else {
        this.speed = 0; this.h = Math.atan2(dx, dz);
        if (!arrest) {
          this.punchT -= dt;
          if (this.punchT <= 0 && !P.vehicle) { this.punchT = 1; this.char.punch(); P.takeDamage(7, 'npc'); G.audio && G.audio.punch(this.pos); }
        }
      }
      return;
    }
    const los = d < 70 && lineOfSight(this.pos.x, this.pos.y + 1.6, this.pos.z, tp.x, tp.y + 1.1, tp.z);
    const ideal = this.kind === 'swat' ? 16 : 13;
    if (!los || d > ideal + 8) this.moveToward(tp.x, tp.z, 5, dt);
    else { this.speed = 0; this.h = dampAngle(this.h, Math.atan2(dx, dz), 12, dt); }
    this.fireT -= dt;
    if (this.fireT <= 0 && los && d < 60) {
      const w = this.weapon;
      if (w === 'smg') { this.burst = (this.burst + 1) % 6; this.fireT = this.burst === 0 ? rand(0.8, 1.4) : 0.11; }
      else this.fireT = rand(0.7, 1.3);
      const fx = Math.sin(this.h), fz = Math.cos(this.h);
      const muzzle = new THREE.Vector3(this.pos.x + fx * 0.6 + Math.cos(this.h) * 0.25, this.pos.y + 1.45, this.pos.z + fz * 0.6 - Math.sin(this.h) * 0.25);
      npcShoot(muzzle, this.acc, DMG[w] || 8, w);
    }
  }
  remove() {
    if (this.removed) return;
    this.removed = true;
    G.scene.remove(this.char.root);
  }
}

// ----- population & car impacts -----
let spawnT = 0;
function randomSidewalkSpot(px, pz, minD, maxD) {
  for (let t = 0; t < 12; t++) {
    const i = Math.floor(Math.random() * N), j = Math.floor(Math.random() * N);
    const k = Math.floor(Math.random() * 4), a = cornerPos(i, j, k), b = cornerPos(i, j, (k + 1) % 4), f = Math.random();
    const x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, d = Math.hypot(x - px, z - pz);
    if (d >= minD && d <= maxD) return { x, z };
  }
  return null;
}
export function spawnPed(kind, x, z, opts) {
  const p = new Ped(kind, x, z, opts);
  G.peds.push(p);
  return p;
}
export function updatePeds(dt) {
  const P = G.player, pp = P.worldPos();
  for (const p of G.peds) if (!p.removed) p.update(dt);

  // vehicles hitting people
  for (const v of G.vehicles) {
    if (v.removed) continue;
    const sp = v.absSpeed, reach = v.T.len / 2 + 1;
    for (const p of G.peds) {
      if (p.removed || p.dead || p.state === 'ragdoll') continue;
      if (Math.abs(p.pos.x - v.pos.x) > reach || Math.abs(p.pos.z - v.pos.z) > reach) continue;
      const l = v.toLocal(p.pos.x, p.pos.z), hw = v.T.wid / 2 + 0.3, hl = v.T.len / 2 + 0.3;
      if (Math.abs(l.lx) >= hw || Math.abs(l.lz) >= hl) continue;
      if (sp > 4.5) {
        const src = v.driver === 'player' ? 'player' : 'npc';
        const fl = new THREE.Vector3(v.vx * 0.9 + (Math.random() - 0.5) * 3, 3 + sp * 0.22, v.vz * 0.9 + (Math.random() - 0.5) * 3);
        p.takeDamage(sp * sp * 0.6, src, null, { fling: fl });
        v.vx *= 0.94; v.vz *= 0.94;
        G.audio && G.audio.thud(p.pos);
        G.particles.blood(p.pos.clone().setY(p.pos.y + 1), 10);
        if (src === 'player' && p.kind === 'civ') crime(p.health <= 0 ? 'killCiv' : 'assault', p.pos);
      } else {
        const s = Math.sin(v.h), c = Math.cos(v.h);
        const px = hw - Math.abs(l.lx), pz = hl - Math.abs(l.lz);
        let nlx = 0, nlz = 0;
        if (px < pz) nlx = Math.sign(l.lx) * px; else nlz = Math.sign(l.lz) * pz;
        // local -> world: lx axis = (cos h, -sin h), lz axis = (sin h, cos h)
        p.pos.x += nlx * c + nlz * s; p.pos.z += -nlx * s + nlz * c;
        if (sp > 1.5 && p.kind === 'civ' && p.state === 'walk') p.flee(v.pos);
      }
    }
  }

  // population management
  const desired = G.quality === 'low' ? 18 : G.quality === 'medium' ? 28 : 40;
  let civs = 0;
  for (const p of G.peds) {
    if (p.removed) continue;
    const d = Math.hypot(p.pos.x - pp.x, p.pos.z - pp.z);
    if (p.kind === 'civ' && !p.mission) { civs++; if (d > 150) p.remove(); }
    if (p.dead && (p.deadT > 45 || (p.deadT > 8 && d > 60))) p.remove();
    if (!p.mission && p.kind !== 'civ' && G.wanted.stars === 0 && d > 90) p.remove();
  }
  spawnT -= dt;
  if (civs < desired && spawnT <= 0) {
    spawnT = 0.1;
    const s = randomSidewalkSpot(pp.x, pp.z, 55, 125);
    if (s) {
      const cf = new THREE.Vector3(); G.camera.getWorldDirection(cf);
      const dx = s.x - pp.x, dz = s.z - pp.z, d = Math.hypot(dx, dz);
      if (!(d < 90 && (dx * cf.x + dz * cf.z) / d > 0.3)) spawnPed('civ', s.x, s.z);
    }
  }
  if (G.peds.some((p) => p.removed)) G.peds = G.peds.filter((p) => !p.removed);
}

// Gunfire / explosions scare nearby civilians.
export function scareNear(pos, radius = 45) {
  for (const p of G.peds) if (!p.dead && Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z) < radius) p.scare(pos);
}
