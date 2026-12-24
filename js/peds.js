// Pedestrians, cops, gangs, criminals and other NPCs: walking, hanging out, fleeing,
// fighting each other or the player, ragdolls, pepper-spray/taser stuns and surrender.
import * as THREE from 'three';
import { G, cheat, diff, newId } from './state.js';
import { Character, randomLook } from './character.js';
import { clamp, rand, randInt, pick, dampAngle, damp } from './util.js';
import { floorHeight, buildingAt, waypoint } from './interiors.js';
import { blockRect, collideCircle, groundHeight, N, HALF, CELL, lineOfSight, GANGS, gangAtBlock, blockIndex, SEA } from './world.js';
import { crime, npcShoot, npcShootPed } from './combat.js';
import { spawnPickup } from './pickups.js';

const LOOK = {
  cop: { shirt: 0x2b4c8c, pants: 0x1a2238, cap: 0x1a2238, shoes: 0x111111 },
  swat: { shirt: 0x1f2226, pants: 0x1a1c20, cap: 0x0e0f11, vest: 0x2a2d30, shoes: 0x111111, sleeve: true },
  guard: { shirt: 0x3d3f44, pants: 0x202226, shoes: 0x111111 },
  target: { shirt: 0xf2f2f2, pants: 0x7a0f0f, hair: 0x111111 },
  crim: { shirt: 0x3a3a3a, pants: 0x1e1e1e, cap: 0x111111, sleeve: true },
};
const HEALTH = { civ: 60, cop: 100, swat: 170, guard: 110, gang: 90, target: 160, crim: 80 };
const ACC = { cop: 0.42, swat: 0.5, guard: 0.38, gang: 0.33, target: 0.3, crim: 0.3, civ: 0 };
export const NPC_DMG = { pistol: 9, smg: 6, shotgun: 18, rifle: 10, fists: 7, bat: 14, knife: 16 };
const MELEE = { fists: 1, bat: 1, knife: 1 };

function defaultWeapon(kind) {
  switch (kind) {
    case 'cop': return 'pistol';
    case 'swat': return 'smg';
    case 'guard': case 'target': return 'pistol';
    case 'gang': return pick(['pistol', 'pistol', 'bat', 'knife', 'smg', 'fists']);
    case 'crim': return pick(['pistol', 'bat', 'fists', 'knife']);
    default: return 'fists';
  }
}

function cornerPos(i, j, k) {
  const b = blockRect(i, j), m = 2;
  return k === 0 ? { x: b.x0 + m, z: b.z0 + m } : k === 1 ? { x: b.x1 - m, z: b.z0 + m } : k === 2 ? { x: b.x1 - m, z: b.z1 - m } : { x: b.x0 + m, z: b.z1 - m };
}
const CROSS = { 0: [[-1, 0, 1], [0, -1, 3]], 1: [[1, 0, 0], [0, -1, 2]], 2: [[1, 0, 3], [0, 1, 1]], 3: [[-1, 0, 2], [0, 1, 0]] };

const SEEKING = new Set(['combat', 'fight', 'scripted', 'cuffed', 'board']); // states that follow someone into a building
export class Ped {
  constructor(kind, x, z, opts = {}) {
    this.kind = kind; this.id = newId();
    // crime.js: offender = the incident they are wanted for, passive = runs instead of fighting police
    this.offender = null; this.passive = false; this.cuffed = false;
    this.gang = opts.gang || null;
    let look = { ...randomLook(), ...(LOOK[kind] || {}) };
    if (kind === 'gang' && this.gang) { const g = GANGS[this.gang]; look = { ...look, shirt: g.color, cap: new THREE.Color(g.color).multiplyScalar(0.55).getHex() }; }
    this.look = { ...look, ...(opts.look || {}) };
    this.char = new Character(this.look);
    this.net = null; // set when another player's game runs this person (js/net.js)
    G.scene.add(this.char.root);
    this.pos = new THREE.Vector3(x, groundHeight(x, z), z);
    this.home = this.pos.clone();
    this.h = opts.h ?? rand(-3, 3);
    this.health = opts.health ?? HEALTH[kind];
    // difficulty makes police tougher or weaker, but not when they are on your side
    this.copK = 1;
    if (this.isCop && !(G.career && G.career.faction === 'police' && G.career.onDuty)) { this.health *= diff().cop.hp; this.copK = diff().cop.speed; }
    this.weapon = opts.weapon ?? defaultWeapon(kind);
    this.acc = ACC[kind];
    this.state = 'idle'; this.stateT = 0; this.dead = false; this.removed = false;
    this.speed = 0; this.vel = new THREE.Vector3(); this.spin = 0;
    this.money = kind === 'civ' ? (Math.random() < 0.06 ? randInt(300, 900) : randInt(20, 180)) : kind === 'gang' || kind === 'crim' ? randInt(20, 150) : 0;
    this.tough = kind === 'civ' && Math.random() < 0.15;
    this.fireT = rand(0.6, 1.6); this.burst = 0; this.punchT = 0; this.thinkT = Math.random() * 0.4;
    this.target = null;
    this.aggro = false; this.mission = !!opts.mission; this.deadT = 0; this.stuckT = 0; this.lastPos = this.pos.clone(); this.sideT = 0; this.side = 1;
    this.walkSpeed = rand(1.2, 1.6);
    this.char.setWeapon(this.weapon);
    this.char.root.position.copy(this.pos);
    if (kind === 'civ') this.initWalk();
    else if (kind === 'gang') this.state = 'hang';
  }
  get isCop() { return this.kind === 'cop' || this.kind === 'swat'; }
  get subdued() { return !this.dead && (this.state === 'stunned' || this.state === 'handsup' || this.state === 'getup'); }
  initWalk() {
    const b = blockIndex(this.pos.x, this.pos.z);
    this.bi = b.i; this.bj = b.j;
    let best = 0, bd = Infinity;
    for (let k = 0; k < 4; k++) { const c = cornerPos(b.i, b.j, k); const d = Math.hypot(c.x - this.pos.x, c.z - this.pos.z); if (d < bd) { bd = d; best = k; } }
    this.corner = best; this.dir = Math.random() < 0.5 ? 1 : -1;
    this.target = null; this.walkTo = cornerPos(b.i, b.j, best);
    this.state = 'walk';
  }
  nextCorner() {
    const k = this.corner;
    if (Math.random() < 0.25) {
      const opts = CROSS[k].filter(([di, dj]) => this.bi + di >= 0 && this.bi + di < N && this.bj + dj >= 0 && this.bj + dj < N);
      if (opts.length) {
        const [di, dj, nk] = pick(opts);
        this.bi += di; this.bj += dj; this.corner = nk; this.walkTo = cornerPos(this.bi, this.bj, nk); return;
      }
    }
    this.corner = (k + this.dir + 4) % 4;
    this.walkTo = cornerPos(this.bi, this.bj, this.corner);
  }
  flee(from, t = rand(7, 12)) {
    if (this.net) return;
    if (this.dead || this.state === 'ragdoll' || this.state === 'getup' || this.state === 'stunned') return;
    if (this.kind !== 'civ' && this.kind !== 'target' && this.kind !== 'crim') return;
    this.state = 'flee'; this.stateT = t; this.fleeFrom = new THREE.Vector3(from.x, 0, from.z);
    if (Math.random() < 0.3) G.audio && G.audio.scream(this.pos);
  }
  scare(from) {
    if (this.net) return;
    if (this.dead || this.cuffed || this.state === 'scripted' || this.state === 'stunned' || this.state === 'handsup' || this.state === 'waiting') return;
    if (this.kind === 'civ' && this.state !== 'fight') this.flee(from);
    else if (this.kind === 'gang' || this.kind === 'guard' || this.kind === 'crim') { if (!this.target) this.state = 'combat'; }
  }
  // hands up when threatened with a gun
  surrender(t = 6) {
    if (this.net) { if (!this.isPlayer) G.net.ask('p', this); return false; } // ours in a moment
    if (this.dead || this.state === 'ragdoll' || this.state === 'stunned' || this.state === 'getup') return false;
    if (this.kind !== 'civ' && this.kind !== 'crim') return false;
    if (this.cuffed) return false;
    if (this.offender && !this.passive && Math.random() < 0.7) return false;
    if (this.kind === 'crim' && this.state === 'combat' && Math.random() < 0.6) return false;
    this.state = 'handsup'; this.stateT = t; this.speed = 0; this.char.pose('handsup');
    return true;
  }
  stun(kind, t, src) {
    if (this.net) { G.net.stunPed(this, kind, t, src); return; }
    if (this.dead || this.cuffed) return;
    if (src === 'player') this.crimeFromPlayer(false);
    this.stunKind = kind; this.state = 'stunned'; this.stateT = t; this.speed = 0;
    if (kind === 'taser') this.char.setDead(true); else this.char.pose('cover');
    G.audio && G.audio.cough(this.pos);
  }
  crimeFromPlayer(killed, opts = {}) {
    const C = G.career, cop = C && C.faction === 'police' && C.onDuty;
    if (this.kind === 'civ') crime(killed ? 'killCiv' : opts.vehicle ? 'runOver' : 'assault', this.pos, this);
    else if (this.isCop) crime(killed ? 'killCop' : 'hitCop', this.pos);
    else if (killed && !this.aggro && !this.mission && !(cop && (this.kind === 'crim' || this.kind === 'gang'))) crime('killCiv', this.pos);
    if (this.kind !== 'civ') this.aggro = true;
  }
  takeDamage(dmg, src, dir, opts = {}) {
    if (this.net) { G.net.hitPed(this, dmg, src, opts); return; }
    if (this.dead) return;
    if (src === 'player' && cheat('onehit')) dmg = 9999;
    this.health -= dmg;
    const killed = this.health <= 0;
    if (src === 'player') {
      this.crimeFromPlayer(killed, opts);
      if (killed) { G.stats.kills++; G.onPedKilled && G.onPedKilled(this); }
    } else if (src === 'npc' && opts.from && !this.dead && this.kind !== 'civ' && !this.target) this.state = 'combat';
    if (opts.fling) {
      this.state = 'ragdoll'; this.stateT = 0; this.vel.copy(opts.fling); this.spin = (Math.random() - 0.5) * 12;
      this.killedBy = src;
      return;
    }
    if (killed) { this.die(src); return; }
    if (this.cuffed) return;
    if (this.state === 'stunned' || this.state === 'handsup') this.state = 'idle';
    if (this.kind === 'civ') {
      if (this.tough && src === 'player' && !opts.explosion) { this.state = 'fight'; this.aggro = true; }
      else this.flee(opts.by ? opts.by.pos : G.player.worldPos());
    } else if (this.kind === 'target' && this.aggro) this.flee(G.player.worldPos(), 999);
    else if (!this.isCop || G.wanted.stars > 0 || this.aggro) this.state = 'combat';
  }
  die(src) {
    if (this.dead) return;
    this.dead = true; this.state = 'dead'; this.deadT = 0; this.health = 0;
    this.char.setDead(true);
    const drop = this.looter !== undefined && G.net ? (...a) => G.net.loot(this.looter, ...a) : spawnPickup; // whoever did it gets the money
    if (this.money > 0 && Math.random() < 0.7) drop('cash', this.pos.x + 0.5, this.pos.z, this.money, { ttl: 40, y: this.pos.y });
    if ((this.isCop || this.kind === 'guard' || this.kind === 'gang' || this.kind === 'crim') && this.weapon !== 'fists' && Math.random() < 0.5) {
      const w = this.weapon === 'smg' ? 'smg' : this.weapon === 'bat' ? 'bat' : this.weapon === 'knife' ? 'knife' : 'pistol';
      drop('ammo', this.pos.x - 0.5, this.pos.z, w === 'smg' ? 30 : 12, { ttl: 40, weapon: w, y: this.pos.y });
    }
  }
  // ty: height of the goal, so people use stairs. Returns the straight distance to the goal.
  moveToward(tx, tz, speed, dt, ty = this.pos.y) {
    if (this.swimming) speed *= 0.45;
    let dx = tx - this.pos.x, dz = tz - this.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) { this.speed = 0; return dist; }
    if (buildingAt(this.pos.x, this.pos.z) || (SEEKING.has(this.state) && buildingAt(tx, tz))) { // through doors
      const w = waypoint(this.pos, this.pos.y, { x: tx, z: tz }, ty); dx = w.x - this.pos.x; dz = w.z - this.pos.z;
    }
    const d = Math.hypot(dx, dz) || 0.01;
    let mx = dx / d, mz = dz / d;
    if (this.sideT > 0) { this.sideT -= dt; const sx = -mz * this.side, sz = mx * this.side; mx = mx * 0.3 + sx; mz = mz * 0.3 + sz; const l = Math.hypot(mx, mz); mx /= l; mz /= l; }
    this.pos.x += mx * speed * dt; this.pos.z += mz * speed * dt;
    this.h = dampAngle(this.h, Math.atan2(mx, mz), 10, dt);
    this.speed = speed;
    return dist;
  }
  hostileToPlayer() {
    const C = G.career, P = G.player;
    if (P.dead) return false;
    if (this.aggro) return true;
    if (this.isCop) return G.wanted.stars > 0;
    const d = this.pos.distanceTo(P.worldPos());
    if (this.kind === 'gang') return !!this.gang && C.faction !== this.gang && GANGS[this.gang].rival === C.faction && d < 24;
    if (this.kind === 'crim') return !this.passive && !this.cuffed && C.faction === 'police' && C.onDuty && d < 30;
    return false;
  }
  hostileToPed(o) {
    if (o === this || o.dead || o.removed || o.state === 'ragdoll') return false;
    if (this.kind === 'gang' && o.kind === 'gang') return this.gang !== o.gang;
    if (this.isCop) return (o.kind === 'crim' && !o.passive && !o.cuffed && !o.subdued && o.state !== 'scripted') || ((o.kind === 'gang' || o.kind === 'guard') && o.target === 'player' && G.career.faction === 'police');
    if (this.kind === 'crim') return o.isCop && !this.passive && !this.cuffed;
    if (this.kind === 'gang' && this.target === null && o.isCop) return false;
    return false;
  }
  pickTarget() {
    let best = null, bd = 32;
    if (this.hostileToPlayer()) { best = 'player'; bd = this.pos.distanceTo(G.player.worldPos()); }
    if (this.kind === 'civ' || this.kind === 'target') return best;
    if (this.foe) { // another player attacked them
      const d = this.pos.distanceTo(this.foe.pos);
      if (this.foe.dead || this.foe.removed || d > 70) this.foe = null; else if (!best || d < bd) { best = this.foe; bd = d; }
    }
    for (const o of G.peds) {
      if (!this.hostileToPed(o)) continue;
      const d = this.pos.distanceTo(o.pos);
      if (d < bd * 0.8) { bd = d; best = o; }
    }
    return best;
  }
  update(dt) {
    if (this.net) { G.net && G.net.stepPed(this, dt); return; }
    this.stateT -= dt;
    const P = G.player, pp = P.worldPos();
    // periodically re-evaluate who to fight
    this.thinkT -= dt;
    if (this.thinkT <= 0 && !this.dead) {
      this.thinkT = 0.4;
      if (['hang', 'idle', 'combat', 'fight', 'walk'].includes(this.state) && this.kind !== 'civ') {
        const t = this.pickTarget();
        this.target = t;
        if (t && this.state !== 'combat' && this.state !== 'fight') this.state = this.kind === 'target' ? 'flee' : 'combat';
        if (this.state === 'flee') this.fleeFrom = pp.clone();
      }
    }
    switch (this.state) {
      case 'walk': {
        const d = this.moveToward(this.walkTo.x, this.walkTo.z, this.walkSpeed, dt);
        if (d < 0.6) this.nextCorner();
        break;
      }
      case 'hang': {
        if (!this.wander || this.stateT <= 0) { this.wander = { x: this.home.x + rand(-4, 4), z: this.home.z + rand(-4, 4) }; this.stateT = rand(3, 8); }
        const d = Math.hypot(this.wander.x - this.pos.x, this.wander.z - this.pos.z);
        if (d > 0.5) this.moveToward(this.wander.x, this.wander.z, 1.1, dt); else this.speed = 0;
        break;
      }
      case 'flee': {
        const f = this.fleeFrom;
        const dx = this.pos.x - f.x, dz = this.pos.z - f.z, d = Math.hypot(dx, dz) || 1;
        this.moveToward(this.pos.x + (dx / d) * 5, this.pos.z + (dz / d) * 5, this.kind === 'crim' ? 6.2 : 5.6, dt);
        if (this.kind === 'crim' && this.fleeFrom !== pp) this.fleeFrom.copy(pp);
        if (this.stateT <= 0 && this.kind === 'civ') this.initWalk();
        break;
      }
      case 'handsup':
        this.speed = 0;
        if (this.stateT <= 0) { this.char.pose(null); this.char.setWeapon(this.weapon); if (this.kind === 'civ') this.flee(pp); else this.state = 'combat'; }
        break;
      case 'stunned':
        this.speed = 0;
        if (this.stunKind === 'taser') this.char.body.rotation.z = Math.sin(G.time * 45) * 0.06;
        else { this.pos.x += Math.sin(G.time * 2 + this.h) * dt * 0.4; this.pos.z += Math.cos(G.time * 1.7 + this.h) * dt * 0.4; }
        if (this.stateT <= 0) {
          this.char.body.rotation.z = 0; this.char.setDead(false); this.char.pose(null); this.char.setWeapon(this.weapon);
          if (this.kind === 'civ') this.flee(pp); else { this.aggro = this.aggro || this.kind !== 'cop'; this.state = 'combat'; }
        }
        break;
      case 'ragdoll': {
        this.stateT += dt * 2;
        this.vel.y -= 20 * dt;
        this.pos.addScaledVector(this.vel, dt);
        this.char.body.rotation.x += this.spin * dt;
        const gy = Math.max(floorHeight(this.pos.x, this.pos.z, this.pos.y), SEA - 1.5);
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
          this.char.setDead(false); this.char.setWeapon(this.cuffed ? null : this.weapon);
          if (this.cuffed) { this.state = 'cuffed'; this.char.pose('cuffed'); }
          else if (this.kind === 'civ') this.flee(pp); else this.state = 'combat';
        }
        break;
      case 'scripted': break; // crime.js moves them
      case 'cuffed': {
        // walks along with whoever arrested them, or waits to be collected
        const o = this.escortBy, pl = G.crimes && G.crimes.escort === this;
        const to = pl ? G.player.pos : o && !o.dead && !o.removed ? o.pos : null;
        this.speed = 0;
        if (to && Math.hypot(to.x - this.pos.x, to.z - this.pos.z) > 1.5) this.moveToward(to.x, to.z, Math.hypot(to.x - this.pos.x, to.z - this.pos.z) > 4 ? 5.5 : 2.4, dt, to.y);
        if (o && o.removed) this.remove();
        if (!to && (this.leaveT = (this.leaveT ?? 20) - dt) <= 0 && (this.leaveT < -40 || !inView(this.pos.x, this.pos.z, pp, 60))) this.remove();
        break;
      }
      case 'idle': case 'waiting':
        this.speed = 0;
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
    const still = this.state === 'ragdoll' || this.state === 'dead' || this.state === 'getup' || (this.state === 'stunned' && this.stunKind === 'taser');
    if (!still) {
      collideCircle(this.pos, 0.32, this.pos.y);
      const fy = floorHeight(this.pos.x, this.pos.z, this.pos.y);
      this.pos.y = damp(this.pos.y, Math.max(fy, SEA - 1.3), 20, dt); // swim in deep water
      this.swimming = fy < SEA - 1.3;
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
    r.visible = !this.hidden && !this.indoorsHidden && G.camera.position.distanceTo(this.pos) < 140;
    if (!r.visible) return;
    if (!still && this.state !== 'stunned' && this.state !== 'handsup') {
      const aiming = this.state === 'combat' && !MELEE[this.weapon] && this.speed < 0.5;
      this.char.animate(dt, this.speed, aiming || (this.state === 'scripted' && !MELEE[this.weapon] && this.kind === 'crim' && this.speed < 0.5), this.weapon === 'smg' || this.weapon === 'rifle' || this.weapon === 'shotgun');
      if (this.cuffed) { this.char.armL.rotation.set(0.55, 0, 0.45); this.char.armR.rotation.set(0.55, 0, -0.45); }
    }
  }
  targetPos() {
    if (this.target === 'player') return G.player.worldPos();
    if (this.target && !this.target.dead && !this.target.removed) return this.target.pos;
    return null;
  }
  combat(dt) {
    const P = G.player;
    if (this.target === 'player' && P.dead) this.target = null;
    if (this.target && this.target !== 'player' && (this.target.dead || this.target.removed)) this.target = null;
    if (!this.target && this.state === 'combat') {
      // nothing to fight: go back to normal behaviour
      if (this.kind === 'gang') { this.state = 'hang'; this.home.copy(this.pos); }
      else if (this.isCop && G.wanted.stars === 0) this.state = this.mission ? 'idle' : 'leave';
      else if (this.kind === 'crim') this.flee(P.worldPos(), 30);
      else if (!this.isCop) this.state = 'idle';
      if (!this.isCop || G.wanted.stars === 0) { this.speed = 0; this.char.animate(dt, 0); return; }
      this.target = 'player';
    }
    if (this.state === 'fight') this.target = 'player';
    const tp = this.targetPos(); if (!tp) { this.state = 'idle'; return; }
    const vsPlayer = this.target === 'player';
    const dx = tp.x - this.pos.x, dz = tp.z - this.pos.z, d = Math.hypot(dx, dz);
    // cops board their car when the player drives off
    if (vsPlayer && this.isCop && this.car && !this.car.dead && !this.car.removed && P.vehicle && d > 35 && this.pos.distanceTo(this.car.pos) < 60) { this.state = 'board'; return; }
    const arrest = vsPlayer && this.isCop && G.wanted.stars <= 1 && !P.shotCops;
    if (MELEE[this.weapon] || arrest || this.state === 'fight') {
      if (d > 1.2) this.moveToward(tp.x, tp.z, (arrest ? 4.8 : 5) * this.copK, dt, tp.y);
      else {
        this.speed = 0; this.h = Math.atan2(dx, dz);
        this.punchT -= dt;
        if (this.punchT <= 0) {
          this.punchT = 1;
          if (arrest) {
            if (!P.vehicle && Math.random() < 0.3) { P.stun(2.5); this.char.punch(); G.audio && G.audio.taser(); }
          } else {
            this.char.punch(this.weapon === 'bat'); const dmg = NPC_DMG[this.weapon] || 7;
            if (vsPlayer) { if (!P.vehicle) P.takeDamage(dmg, 'npc'); } else this.target.takeDamage(dmg * 1.5, 'npc', null, { from: this.pos });
            G.audio && G.audio.punch(this.pos);
          }
        }
      }
      return;
    }
    const los = d < 70 && lineOfSight(this.pos.x, this.pos.y + 1.6, this.pos.z, tp.x, tp.y + 1.1, tp.z);
    const ideal = this.kind === 'swat' ? 16 : 13;
    if (!los || d > ideal + 8) this.moveToward(tp.x, tp.z, this.isCop && !vsPlayer ? 8 : 5 * this.copK, dt, tp.y); // officers sprint after criminals
    else { this.speed = 0; this.h = dampAngle(this.h, Math.atan2(dx, dz), 12, dt); }
    this.fireT -= dt;
    if (this.fireT <= 0 && los && d < 60) {
      const w = this.weapon;
      if (w === 'smg' || w === 'rifle') { this.burst = (this.burst + 1) % 6; this.fireT = this.burst === 0 ? rand(0.8, 1.4) : 0.11; }
      else this.fireT = rand(0.7, 1.3);
      const fx = Math.sin(this.h), fz = Math.cos(this.h);
      const muzzle = new THREE.Vector3(this.pos.x + fx * 0.6 - fz * 0.25, this.pos.y + 1.45, this.pos.z + fz * 0.6 + fx * 0.25);
      if (vsPlayer) npcShoot(muzzle, this.acc, NPC_DMG[w] || 8, w, this.isCop);
      else npcShootPed(muzzle, this.target, this.acc, NPC_DMG[w] || 8, w);
    }
  }
  remove() {
    if (this.removed) return;
    this.removed = true;
    G.scene.remove(this.char.root);
  }
}

// ----- population & car impacts -----
let spawnT = 0, gangT = 0;
export function randomSidewalkSpot(px, pz, minD, maxD, filter = null) {
  const c = blockIndex(px, pz), span = Math.ceil(maxD / CELL) + 1;
  for (let t = 0; t < 16; t++) {
    const i = clamp(c.i + randInt(-span, span), 0, N - 1), j = clamp(c.j + randInt(-span, span), 0, N - 1);
    if (filter && !filter(i, j)) continue;
    const k = Math.floor(Math.random() * 4), a = cornerPos(i, j, k), b = cornerPos(i, j, (k + 1) % 4), f = Math.random();
    const x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, d = Math.hypot(x - px, z - pz);
    if (d >= minD && d <= maxD) return { x, z, i, j };
  }
  return null;
}
export function spawnPed(kind, x, z, opts) {
  const p = new Ped(kind, x, z, opts);
  G.peds.push(p);
  return p;
}
function inView(x, z, pp, maxD) {
  const cf = new THREE.Vector3(); G.camera.getWorldDirection(cf);
  const dx = x - pp.x, dz = z - pp.z, d = Math.hypot(dx, dz);
  return d < maxD && (dx * cf.x + dz * cf.z) / d > 0.3;
}
export function updatePeds(dt) {
  const P = G.player, pp = P.worldPos();
  for (const p of G.peds) if (!p.removed) p.update(dt);

  // vehicles hitting people
  for (const v of G.vehicles) {
    if (v.removed || v.driver === 'remote') continue; // another player's car: their game decides who it hits
    const sp = v.absSpeed, reach = v.T.len / 2 + 1;
    for (const p of G.peds) {
      if (p.removed || p.dead || p.state === 'ragdoll' || (p.net && (v.driver !== 'player' || p.inCar))) continue;
      if (Math.abs(p.pos.x - v.pos.x) > reach || Math.abs(p.pos.z - v.pos.z) > reach) continue;
      const l = v.toLocal(p.pos.x, p.pos.z), hw = v.T.wid / 2 + 0.3, hl = v.T.len / 2 + 0.3;
      if (Math.abs(l.lx) >= hw || Math.abs(l.lz) >= hl) continue;
      // nudging a cop with a slow car is an accident, not an attack
      if (sp > (p.isCop && v.driver === 'player' && G.wanted.stars === 0 ? 7 : 4.5)) {
        const src = v.driver === 'player' ? 'player' : 'npc';
        const fl = new THREE.Vector3(v.vx * 0.9 + (Math.random() - 0.5) * 3, 3 + sp * 0.22, v.vz * 0.9 + (Math.random() - 0.5) * 3);
        p.takeDamage(sp * sp * 0.6, src, null, { fling: fl, vehicle: true });
        v.vx *= 0.94; v.vz *= 0.94;
        G.audio && G.audio.thud(p.pos);
        G.particles.blood(p.pos.clone().setY(p.pos.y + 1), 10);
      } else {
        const s = Math.sin(v.h), c = Math.cos(v.h);
        const px = hw - Math.abs(l.lx), pz = hl - Math.abs(l.lz);
        let nlx = 0, nlz = 0;
        if (px < pz) nlx = Math.sign(l.lx) * px; else nlz = Math.sign(l.lz) * pz;
        p.pos.x += nlx * c + nlz * s; p.pos.z += -nlx * s + nlz * c;
        if (sp > 1.5 && p.kind === 'civ' && p.state === 'walk') p.flee(v.pos);
      }
    }
  }

  // population management
  const desired = G.quality === 'low' ? 18 : G.quality === 'medium' ? 28 : 40;
  let civs = 0, gangs = 0;
  for (const p of G.peds) {
    if (p.removed) continue;
    const d = Math.hypot(p.pos.x - pp.x, p.pos.z - pp.z);
    if (p.net) { if (d < 130) { if (p.kind === 'civ') civs++; else if (p.kind === 'gang') gangs++; } continue; }
    if (p.kind === 'civ' && !p.mission) { civs++; if (d > 150) p.remove(); }
    if (p.kind === 'gang' && !p.mission) { gangs++; if (d > 170) p.remove(); }
    if (p.dead && (p.deadT > 45 || (p.deadT > 8 && d > 60))) p.remove();
    if (!p.mission && (p.isCop || p.kind === 'guard' || p.kind === 'crim') && G.wanted.stars === 0 && d > (p.offender || p.unit ? 330 : 90) && !p.target) p.remove();
    if (!p.mission && p.cuffed && d > 90) p.remove();
    if (p.unit && p.state === 'leave' && d > 80) p.remove();
  }
  spawnT -= dt;
  if (civs < desired && spawnT <= 0) {
    spawnT = 0.1;
    const s = randomSidewalkSpot(pp.x, pp.z, 55, 125);
    if (s && !inView(s.x, s.z, pp, 90)) spawnPed('civ', s.x, s.z);
  }
  // gang members hang out in their territory
  gangT -= dt;
  if (gangT <= 0 && gangs < 12) {
    gangT = 1.5;
    const s = randomSidewalkSpot(pp.x, pp.z, 50, 130, (i, j) => !!gangAtBlock(i, j));
    if (s && !inView(s.x, s.z, pp, 80)) {
      const gang = gangAtBlock(s.i, s.j), n = randInt(2, 4);
      for (let k = 0; k < n; k++) spawnPed('gang', s.x + rand(-2, 2), s.z + rand(-2, 2), { gang });
    }
  }
  if (G.peds.some((p) => p.removed)) G.peds = G.peds.filter((p) => !p.removed);
}

// Gunfire / explosions scare nearby civilians.
export function scareNear(pos, radius = 45) {
  for (const p of G.peds) if (!p.dead && Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z) < radius) p.scare(pos);
}
