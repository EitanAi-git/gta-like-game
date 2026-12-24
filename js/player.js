// Player: on-foot movement, weapons, entering/exiting vehicles, driving, and the third-person camera.
import * as THREE from 'three';
import { G, cheat, diff } from './state.js';
import { Character } from './character.js';
import { key, keyPressed, mouse, analog } from './input.js';
import { clamp, damp, dampAngle, lerp, wrapAngle } from './util.js';
import { inCity } from './land.js';
import { rayTrunks } from './terrain.js';
import { floorHeight, buildingAt } from './interiors.js';
import { seatPlayer } from './boats.js';
import { deckAt, collideCircle, groundHeight, rayBuildings, SEA } from './world.js';
import { WEAPONS, WEAPON_ORDER, raycast, applyHit, explosion, tracer, muzzleFlash, crime, fireRocket, sprayCone, taserShot } from './combat.js';
import { spawnPed, scareNear } from './peds.js';
import { spawnPickup } from './pickups.js';

const _v = new THREE.Vector3(), _d = new THREE.Vector3();

export class Player {
  constructor(x, z) {
    this.look = { skin: 0xd9a47c, shirt: 0xf3f3f3, pants: 0x2b3a55, hair: 0x1b1b1b, shoes: 0x151515 };
    this.char = new Character(this.look);
    G.scene.add(this.char.root);
    this.pos = new THREE.Vector3(x, groundHeight(x, z), z);
    this.h = 0; this.vx = 0; this.vz = 0; this.vy = 0; this.onGround = true;
    this.health = 100; this.armor = 0; this.money = 500; this.dead = false;
    this.vehicle = null; this.stunT = 0; this.cool = 0; this.reloadT = 0; this.moveSpeed = 0;
    this.inv = {};
    for (const w of WEAPON_ORDER) this.inv[w] = { owned: w === 'fists' || w === 'pistol', ammo: 0, clip: 0 };
    this.inv.pistol.ammo = 48; this.inv.pistol.clip = 12;
    this.threatT = 0; this.sprayT = 0;
    this.cur = 'pistol'; this.lastShot = -10; this.shotCops = false; this.regenT = 0;
  }
  worldPos() { return this.vehicle ? this.vehicle.pos : this.pos; }
  addMoney(n) { this.money = Math.max(0, this.money + n); }
  takeDamage(dmg, src) {
    if (this.dead || cheat('inv')) return;
    dmg *= diff().dmgTaken;
    if (this.armor > 0) { const a = Math.min(this.armor, dmg * 0.7); this.armor -= a; dmg -= a; }
    this.health -= dmg; this.regenT = 6;
    G.hud.damageFlash(Math.min(1, dmg / 30));
    if (this.health <= 0) { this.health = 0; G.onWasted && G.onWasted(); }
  }
  setLook(look) {
    this.look = { ...look };
    const vis = this.char.root.visible;
    G.scene.remove(this.char.root);
    this.char = new Character(this.look);
    this.char.root.visible = vis;
    this.char.root.position.copy(this.pos);
    G.scene.add(this.char.root);
  }
  giveWeapon(id, ammo = 0) {
    const inv = this.inv[id], w = WEAPONS[id];
    inv.owned = true;
    if (w.noReload) inv.ammo += ammo || w.startAmmo || 0;
    else if (w.mag) { inv.ammo += ammo; if (inv.clip === 0) { const t = Math.min(w.mag, inv.ammo); inv.clip = t; inv.ammo -= t; } }
  }
  stun(t) {
    if (this.vehicle || this.dead || cheat('inv')) return;
    this.stunT = Math.max(this.stunT, t); G.hud.damageFlash(0.5);
  }
  knockdown(from, k) {
    if (this.vehicle || this.dead || cheat('inv')) return;
    this.stunT = 0.8 + k; const dx = this.pos.x - from.x, dz = this.pos.z - from.z, d = Math.hypot(dx, dz) || 1;
    this.vx = (dx / d) * 8 * k; this.vz = (dz / d) * 8 * k; this.vy = 4 * k; this.onGround = false;
  }
  respawn(p) {
    if (this.vehicle) this.exitVehicle(true);
    this.dead = false; this.health = 100; this.armor = 0; this.stunT = 0;
    this.pos.set(p.x, groundHeight(p.x, p.z), p.z); this.vx = this.vz = this.vy = 0;
    this.char.root.visible = true; this.char.setDead(false);
    this.shotCops = false;
  }
  weaponList() { return WEAPON_ORDER.filter((w) => this.inv[w].owned); }
  switchWeapon(dir) {
    const list = this.weaponList(); let i = list.indexOf(this.cur);
    i = (i + dir + list.length) % list.length; this.cur = list[i]; this.reloadT = 0;
  }
  muzzlePos() {
    const b = this.vehicle ? this.vehicle.pos : this.pos;
    const fx = Math.sin(this.h), fz = Math.cos(this.h), rx = -fz, rz = fx;
    if (this.vehicle) { const cf = new THREE.Vector3(); G.camera.getWorldDirection(cf); return new THREE.Vector3(b.x + cf.x * 1.2, b.y + 1.5, b.z + cf.z * 1.2); }
    return new THREE.Vector3(b.x + fx * 0.75 + rx * 0.3, b.y + 1.42, b.z + fz * 0.75 + rz * 0.3);
  }
  reload() {
    const inv = this.inv[this.cur], w = WEAPONS[this.cur];
    if (!w.mag || w.noReload || inv.clip >= w.mag || inv.ammo <= 0 || this.reloadT > 0) return;
    this.reloadT = 1.1; G.audio && G.audio.reload();
  }
  fire() {
    const w = WEAPONS[this.cur], inv = this.inv[this.cur];
    const cam = G.camera; cam.getWorldDirection(_d);
    if (w.melee) {
      if (this.vehicle) return;
      this.char.punch(!!w.swing); this.cool = w.rate; this.h = G.cam.yaw; if (G.net) G.net.punch(!!w.swing);
      const fx = Math.sin(this.h), fz = Math.cos(this.h);
      for (const p of G.peds) {
        if (p.dead || p.removed || p.inCar) continue;
        const dx = p.pos.x - this.pos.x, dz = p.pos.z - this.pos.z, d = Math.hypot(dx, dz);
        if (d < w.reach && (dx * fx + dz * fz) / (d || 1) > 0.5) {
          const knock = Math.random() < (w.knock || 0.2);
          p.takeDamage(w.dmg, 'player', new THREE.Vector3(fx, 0, fz), knock ? { fling: new THREE.Vector3(fx * 4, 2.5, fz * 4) } : {});
          if (this.cur === 'knife') G.particles.blood(p.pos.clone().setY(p.pos.y + 1.2), 8);
          if (p.money > 0 && Math.random() < 0.3) { spawnPickup('cash', p.pos.x, p.pos.z, p.money); p.money = 0; }
          G.audio && G.audio.punch(p.pos);
          break;
        }
      }
      return;
    }
    const muzzle = this.muzzlePos();
    if (w.spray) {
      if (this.vehicle) return;
      if (inv.ammo <= 0) { G.audio && G.audio.click(); this.cool = 0.3; return; }
      inv.ammo--; this.cool = w.rate; this.h = G.cam.yaw; this.lastShot = G.time;
      sprayCone(muzzle, _d, w.range, 'player');
      this.sprayT -= w.rate; if (this.sprayT <= 0) { this.sprayT = 0.4; G.audio && G.audio.spray(0.25); }
      return;
    }
    if (w.taser) {
      if (this.vehicle) return;
      this.cool = w.rate; this.h = G.cam.yaw; this.lastShot = G.time;
      taserShot(cam.position.clone(), _d.clone(), w.range, 'player', muzzle);
      return;
    }
    if (this.reloadT > 0) return;
    if (inv.clip <= 0) { if (inv.ammo > 0) this.reload(); else { G.audio && G.audio.click(); this.cool = 0.3; } return; }
    inv.clip--; this.cool = w.rate; this.lastShot = G.time;
    if (!this.vehicle) this.h = G.cam.yaw;
    const o = cam.position.clone();
    if (w.rocket) {
      fireRocket(muzzle.clone().addScaledVector(_d, 0.8), _d.clone(), 'player', this.vehicle);
      G.audio && G.audio.rocket();
    } else {
      const minT = this.vehicle ? 0.5 : G.cam.dist * 0.85;
      for (let k = 0; k < (w.pellets || 1); k++) {
        const s = w.spread * (this.vehicle ? 2 : 1) * (1 + (this.moveSpeed > 3 ? 1 : 0));
        const dir = _d.clone().add(new THREE.Vector3((Math.random() - 0.5) * s * 2, (Math.random() - 0.5) * s * 2, (Math.random() - 0.5) * s * 2)).normalize();
        const hit = raycast(o, dir, w.range, { minT, ignoreVehicle: this.vehicle });
        tracer(muzzle, hit.point);
        if (k === 0 && G.net) G.net.shot(muzzle, hit.point, this.cur);
        applyHit(hit, w.dmg, dir, 'player');
        if (k === 0 && cheat('boom') && hit.type) explosion(hit.point.clone(), 5, 'player', this.vehicle);
      }
      G.audio && G.audio.gun(this.cur, null);
    }
    muzzleFlash(muzzle);
    crime('shot', this.pos);
    scareNear(this.worldPos(), 45);
    G.cam.pitch -= w.recoil; G.cam.shake = Math.min(0.5, G.cam.shake + w.recoil * 2);
    if (inv.clip <= 0 && inv.ammo > 0) this.reload();
  }
  // pointing a gun at people makes them raise their hands
  threaten() {
    const cam = G.camera; cam.getWorldDirection(_d);
    const hit = raycast(cam.position, _d, 20, { minT: G.cam.dist * 0.85 });
    if (hit.type === 'ped' && hit.obj.surrender && !hit.obj.dead) {
      const p = hit.obj;
      if (p.state !== 'handsup' && p.surrender(7)) {
        if (!(G.career.faction === 'police' && G.career.onDuty)) crime('threat', p.pos);
      }
    }
  }
  tryEnterVehicle() {
    let best = null, bd = 2.2;
    for (const v of G.vehicles) {
      if (v.dead || v.removed || v.burning) continue;
      const l = v.toLocal(this.pos.x, this.pos.z);
      const d = Math.hypot(Math.max(0, Math.abs(l.lx) - v.T.wid / 2), Math.max(0, Math.abs(l.lz) - v.T.len / 2));
      if (d < bd) { bd = d; best = v; }
    }
    if (!best) return false;
    const v = best;
    if (v.net && !v.dead && v.absSpeed <= 9) return G.net.enter(v);
    if (v.absSpeed > 9 || v.locked) { if (v.locked) G.hud.notify('This car is on display - buy it inside', '#ffcc66'); return false; }
    return this.enterVehicle(v);
  }
  enterVehicle(v) {
    if (v.driver === 'npc' || v.driver === 'cop') {
      const left = { x: Math.cos(v.h), z: -Math.sin(v.h) };
      const dx = v.pos.x + left.x * (v.T.wid / 2 + 0.8), dz = v.pos.z + left.z * (v.T.wid / 2 + 0.8);
      const p = spawnPed(v.driver === 'cop' ? (v.type === 'swat' ? 'swat' : 'cop') : 'civ', dx, dz);
      const onDuty = G.career.faction === 'police' && G.career.onDuty;
      if (v.driver === 'cop' && onDuty) p.state = 'leave';
      else if (v.driver === 'cop') { p.state = 'combat'; p.aggro = true; crime('carjackCop', v.pos); }
      else { p.flee(this.pos); crime('carjack', v.pos); }
      G.stats.carsStolen++;
    }
    if (v.crew) v.crew = null;
    if (v.owned) G.hud.notify('Your ' + v.T.name, '#7fd3ff');
    v.driver = 'player'; v.ai = null; v.parked = false; v.siren = false;
    this.vehicle = v; this.char.root.visible = !!v.T.boat;
    G.hud.showCarName(v.T.name);
    G.audio && G.audio.door();
    G.cam.lastMouse = -10;
    return true;
  }
  exitVehicle(force = false) {
    const v = this.vehicle; if (!v) return;
    if (!force && v.absSpeed > 12) return;
    const left = { x: Math.cos(v.h), z: -Math.sin(v.h) };
    let placed = null;
    if (v.T.boat) for (let r = 0.75; r < 3.2 && !placed; r += 0.6) for (const side of [1, -1]) { // step onto a pier if there is one
      const o = side * (v.T.wid / 2 + r), p = { x: v.pos.x + left.x * o, z: v.pos.z + left.z * o }; if (deckAt(p.x, p.z)) { placed = p; break; }
    }
    if (!placed) for (const side of [1, -1, 0]) {
      const off = side === 0 ? { x: Math.sin(v.h) * (v.T.len / 2 + 1), z: Math.cos(v.h) * (v.T.len / 2 + 1) } : { x: left.x * side * (v.T.wid / 2 + 0.75), z: left.z * side * (v.T.wid / 2 + 0.75) };
      const p = { x: v.pos.x + off.x, z: v.pos.z + off.z }, ox = p.x, oz = p.z;
      collideCircle(p, 0.35, 0);
      if (Math.hypot(p.x - ox, p.z - oz) < 0.2) { placed = p; break; }
    }
    if (!placed) placed = { x: v.pos.x + left.x * (v.T.wid / 2 + 0.75), z: v.pos.z + left.z * (v.T.wid / 2 + 0.75) };
    const dk = v.T.boat && deckAt(placed.x, placed.z);
    this.pos.set(placed.x, dk ? dk.y : Math.max(groundHeight(placed.x, placed.z), SEA - 1.3), placed.z);
    this.char.root.rotation.set(0, this.h, 0); this.char.legL.rotation.x = this.char.legR.rotation.x = 0;
    this.h = v.h; this.vx = v.vx * 0.3; this.vz = v.vz * 0.3;
    if (!v.net) { v.driver = null; v.ctrl.throttle = 0; v.ctrl.steer = 0; v.ctrl.handbrake = true; }
    this.vehicle = null; this.char.root.visible = true;
    G.audio && G.audio.door();
  }

  update(dt) {
    if (this.dead) return;
    this.cool -= dt;
    // regen to 50% when not hurt recently
    this.regenT -= dt;
    const cap = diff().regenCap;
    if (this.regenT <= 0 && this.health < cap) this.health = Math.min(cap, this.health + dt * 2);
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) { const inv = this.inv[this.cur], w = WEAPONS[this.cur]; const take = Math.min(w.mag - inv.clip, inv.ammo); inv.clip += take; inv.ammo -= take; }
    }
    // weapon select
    for (let i = 0; i < WEAPON_ORDER.length; i++) if (keyPressed('Digit' + ((i + 1) % 10)) && this.inv[WEAPON_ORDER[i]].owned) { this.cur = WEAPON_ORDER[i]; this.reloadT = 0; }
    if (!this.inv[this.cur] || !this.inv[this.cur].owned) this.cur = 'fists';
    if (keyPressed('KeyQ')) this.switchWeapon(1);
    if (mouse.wheel && !this.vehicle) this.switchWeapon(mouse.wheel > 0 ? 1 : -1);
    if (keyPressed('KeyR')) this.reload();

    if (this.vehicle) this.updateDriving(dt);
    else this.updateOnFoot(dt);

    // shooting
    const w = WEAPONS[this.cur];
    const trigger = w.auto || w.spray ? mouse.left : mouse.leftPressed;
    this.threatT -= dt;
    if (!this.vehicle && mouse.right && this.threatT <= 0 && w.mag && !w.rocket) { this.threatT = 0.3; this.threaten(); }
    const canShootFromCar = !this.vehicle || (this.cur === 'pistol' || this.cur === 'smg');
    if (trigger && this.cool <= 0 && this.stunT <= 0 && canShootFromCar && !G.uiOpen) this.fire();
  }

  updateDriving(dt) {
    const v = this.vehicle;
    if (v.dead) { this.exitVehicle(true); return; }
    if (v.net) { // passenger in another player's vehicle
      if (keyPressed('KeyF') || keyPressed('Enter')) this.exitVehicle();
      if (this.vehicle) { this.pos.copy(v.pos); this.h = v.h; this.moveSpeed = v.absSpeed; if (!v.T.boat) this.char.root.position.copy(v.pos); }
      return;
    }
    const c = v.ctrl;
    c.throttle = (key('KeyW') || key('ArrowUp') ? 1 : 0) - (key('KeyS') || key('ArrowDown') ? 1 : 0);
    c.steer = (key('KeyA') || key('ArrowLeft') ? 1 : 0) - (key('KeyD') || key('ArrowRight') ? 1 : 0);
    if (analog.active) {
      const mag = Math.min(1, Math.hypot(analog.x, analog.y));
      const keysUsed = c.throttle !== 0 || c.steer !== 0; // GAS/REV buttons or keyboard take priority
      if (G.settings.touchSteer !== 'classic' && !keysUsed) {
        // camera-relative: the car turns to drive the way the stick points on screen (turning around if needed)
        if (mag > 0.2) {
          const yaw = G.cam.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = -fz, rz = fx;
          const wx = fx * -analog.y + rx * analog.x, wz = fz * -analog.y + rz * analog.x;
          const diff = wrapAngle(Math.atan2(wx, wz) - v.h);
          c.steer = clamp(diff * 2.4, -1, 1);
          const k = Math.abs(diff) > 1.6 && v.speed > 10 ? 0.25 : Math.abs(diff) > 0.8 && v.speed > 18 ? 0.55 : 1;
          c.throttle = clamp(mag * 1.15, 0, 1) * k;
        }
      } else {
        // classic: stick left/right steers, up/down is gas/brake
        const dz = (a, z) => (Math.abs(a) < z ? 0 : Math.sign(a) * ((Math.abs(a) - z) / (1 - z)));
        const sx = dz(analog.x, 0.12), sy = dz(analog.y, 0.2);
        if (!c.steer) c.steer = -Math.sign(sx) * Math.pow(Math.abs(sx), 1.6);
        if (!c.throttle) c.throttle = clamp(-sy * 1.3, -1, 1);
      }
    }
    c.handbrake = key('Space');
    if (keyPressed('KeyH')) G.audio && G.audio.horn(v.pos, 1);
    if (keyPressed('KeyG') && v.isPolice) { v.siren = !v.siren; G.hud.notify(v.siren ? 'Siren on' : 'Siren off', '#9fd0ff'); }
    if (keyPressed('KeyF') || keyPressed('Enter')) this.exitVehicle();
    this.pos.copy(v.pos); this.h = v.h; this.moveSpeed = v.absSpeed;
    if (!v.T.boat) this.char.root.position.copy(v.pos);
  }

  // fly cheat: go where the camera looks, through everything
  fly(mx, mz, dt) {
    G.camera.getWorldDirection(_d);
    const v = (key('ShiftLeft') || key('ShiftRight') ? 90 : 35) * dt, fx = Math.sin(G.cam.yaw), fz = Math.cos(G.cam.yaw);
    this.pos.x += (_d.x * mz - fz * mx) * v; this.pos.z += (_d.z * mz + fx * mx) * v;
    this.pos.y += (_d.y * mz + (key('Space') ? 0.7 : 0)) * v;
    this.pos.y = clamp(this.pos.y, Math.max(groundHeight(this.pos.x, this.pos.z), SEA), 600);
    this.vx = this.vz = this.vy = 0; this.moveSpeed = 0; this.onGround = false; this.swimming = this.wading = false; this.stunT = 0;
    this.h = dampAngle(this.h, G.cam.yaw, 12, dt);
    if (keyPressed('KeyF') || keyPressed('Enter')) this.tryEnterVehicle();
    this.char.root.position.copy(this.pos); this.char.root.rotation.y = this.h;
    this.char.setWeapon(this.cur); this.char.animate(dt, 0, G.time - this.lastShot < 0.6 && !WEAPONS[this.cur].melee, !!WEAPONS[this.cur].twoHand);
  }
  updateOnFoot(dt) {
    const cam = G.cam;
    let mx = (key('KeyD') || key('ArrowRight') ? 1 : 0) - (key('KeyA') || key('ArrowLeft') ? 1 : 0);
    let mz = (key('KeyW') || key('ArrowUp') ? 1 : 0) - (key('KeyS') || key('ArrowDown') ? 1 : 0);
    const stickMag = analog.active ? Math.min(1, Math.hypot(analog.x, analog.y)) : 0;
    if (analog.active && !mx && !mz && stickMag > 0.15) { mx = analog.x; mz = -analog.y; }
    if (this.stunT > 0) { mx = mz = 0; this.stunT -= dt; }
    if (cheat('fly')) { this.fly(mx, mz, dt); return; }
    const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw), rx = -fz, rz = fx;
    let wx = fx * mz + rx * mx, wz = fz * mz + rz * mx;
    const l = Math.hypot(wx, wz); if (l > 0) { wx /= l; wz /= l; }
    const aiming = mouse.right && !WEAPONS[this.cur].melee;
    const sprint = key('ShiftLeft') || key('ShiftRight') || stickMag > 0.93;
    let speed = aiming ? 2.6 : sprint ? 7.4 : analog.active && stickMag > 0.15 ? 4.6 * clamp(stickMag * 1.4, 0.4, 1) : 4.6;
    if (this.swimming) speed *= sprint ? 0.42 : 0.5;
    else if (this.wading) speed *= 0.75;
    if (cheat('run') && !aiming) speed *= 2.5;
    const resp = this.onGround || cheat('run') ? 12 : 2;
    if (this.stunT <= 0) { this.vx = damp(this.vx, wx * speed, resp, dt); this.vz = damp(this.vz, wz * speed, resp, dt); }
    else { this.vx = damp(this.vx, 0, 3, dt); this.vz = damp(this.vz, 0, 3, dt); }
    this.pos.x += this.vx * dt; this.pos.z += this.vz * dt;
    this.moveSpeed = Math.hypot(this.vx, this.vz);
    const recentlyShot = G.time - this.lastShot < 0.6;
    if (aiming || recentlyShot) this.h = dampAngle(this.h, cam.yaw, 20, dt);
    else if (l > 0 && this.stunT <= 0) this.h = dampAngle(this.h, Math.atan2(wx, wz), 12, dt);
    // jump / gravity
    let gy = floorHeight(this.pos.x, this.pos.z, this.pos.y);
    // deep water: swim at the surface; shallow water slows you down
    this.swimming = gy < SEA - 1.3; this.wading = !this.swimming && gy < SEA - 0.35;
    if (this.swimming) gy = SEA - 1.3;
    if (this.onGround && keyPressed('Space') && this.stunT <= 0 && !this.swimming) { this.vy = cheat('jump') ? 17 : 5.6; this.onGround = false; }
    this.vy -= (cheat('moon') ? 4 : 18) * dt; this.pos.y += this.vy * dt;
    if (this.pos.y <= gy) { this.pos.y = gy; this.vy = 0; this.onGround = true; }
    else if (this.onGround && this.pos.y - gy < 0.25) this.pos.y = gy;
    // collisions with buildings and vehicles
    collideCircle(this.pos, 0.35, this.pos.y);
    for (const v of G.vehicles) {
      if (v.removed) continue;
      const reach = v.T.len / 2 + 1;
      if (Math.abs(v.pos.x - this.pos.x) > reach || Math.abs(v.pos.z - this.pos.z) > reach) continue;
      if (this.pos.y > v.pos.y + v.T.hgt) continue;
      const lo = v.toLocal(this.pos.x, this.pos.z), hw = v.T.wid / 2 + 0.35, hl = v.T.len / 2 + 0.35;
      if (Math.abs(lo.lx) >= hw || Math.abs(lo.lz) >= hl) continue;
      const sp = v.absSpeed;
      if (sp > 5 && v.driver !== 'player') {
        if (v.driver !== 'remote' || G.net.pvp) {
          if (v.driver === 'remote') G.net.lastHit = { id: v.net.peer.id, t: performance.now() / 1000 };
          this.takeDamage(Math.min(70, sp * 3), 'npc');
          this.knockdown(v.pos, Math.min(1, sp / 15));
          this.vx += v.vx * 0.8; this.vz += v.vz * 0.8;
        }
      }
      const s = Math.sin(v.h), c = Math.cos(v.h), px = hw - Math.abs(lo.lx), pz = hl - Math.abs(lo.lz);
      let nlx = 0, nlz = 0;
      if (px < pz) nlx = Math.sign(lo.lx) * px; else nlz = Math.sign(lo.lz) * pz;
      this.pos.x += nlx * c + nlz * s; this.pos.z += -nlx * s + nlz * c;
    }
    // enter vehicle
    if ((keyPressed('KeyF') || keyPressed('Enter')) && this.stunT <= 0) this.tryEnterVehicle();
    // visuals
    const r = this.char.root;
    r.position.copy(this.pos); r.rotation.y = this.h;
    if (this.stunT > 0) this.char.setDead(true);
    else {
      if (this.char.body.rotation.x !== 0) this.char.setDead(false);
      const w = WEAPONS[this.cur];
      this.char.setWeapon(this.cur);
      this.char.animate(dt, this.onGround ? this.moveSpeed : 0, (aiming || recentlyShot) && !w.melee, !!w.twoHand);
      if (!this.onGround) { this.char.legL.rotation.x = -0.5; this.char.legR.rotation.x = 0.3; }
    }
  }
}

// ----- third-person camera -----
const pivot = new THREE.Vector3(), fwd = new THREE.Vector3(), back = new THREE.Vector3(), look = new THREE.Vector3();
export function updateCamera(dt) {
  const c = G.cam, P = G.player, cam = G.camera;
  if (!G.uiOpen) {
    const sens = 0.0022 * G.settings.sens;
    c.yaw -= mouse.dx * sens;
    c.pitch += mouse.dy * sens * (G.settings.invertY ? -1 : 1);
    if (mouse.dx || mouse.dy) c.lastMouse = G.time;
    if (keyPressed('KeyV')) c.mode = (c.mode + 1) % 3;
    if (P.vehicle && mouse.wheel) c.mode = clamp(c.mode + Math.sign(mouse.wheel), 0, 2);
  }
  c.pitch = clamp(c.pitch, -0.7, 1.25);
  const v = P.vehicle;
  const aiming = !v && !P.dead && mouse.right && !WEAPONS[P.cur].melee;
  c.aim = damp(c.aim, aiming ? 1 : 0, 12, dt);
  let dist;
  if (v) {
    pivot.set(v.pos.x, v.pos.y + v.T.hgt + 0.45, v.pos.z);
    dist = [0.7, 1, 1.45][c.mode] * (4.2 + (v.T.cam || v.T.len));
    if (G.time - c.lastMouse > 1.3 && Math.abs(v.speed) > 2) {
      c.yaw = dampAngle(c.yaw, v.speed > 0 ? v.h : v.h, 2.6, dt);
      c.pitch = damp(c.pitch, 0.2, 2, dt);
    }
  } else {
    const rx = -Math.cos(c.yaw), rz = Math.sin(c.yaw), sh = 0.4 + c.aim * 0.3;
    const py = P.dead || P.stunT > 0 ? 0.6 : 1.55;
    pivot.set(P.pos.x + rx * sh, P.pos.y + py, P.pos.z + rz * sh);
    const inside = buildingAt(P.pos.x, P.pos.z) ? 1 : 0; c.inside = damp(c.inside ?? 0, inside, 6, dt);
    dist = lerp(lerp([2.4, 3.4, 5][c.mode], [1.8, 2.3, 2.9][c.mode], c.inside), 1.5, c.aim); // closer indoors
  }
  if (v && v.T.boat) seatPlayer(P, dt);
  const cp = Math.cos(c.pitch);
  fwd.set(Math.sin(c.yaw) * cp, -Math.sin(c.pitch), Math.cos(c.yaw) * cp);
  back.copy(fwd).negate();
  let t = rayBuildings(pivot, back, dist + 0.3, true);
  if (!inCity(pivot.x, pivot.z)) t = Math.min(t, rayTrunks(pivot, back, dist + 0.3));
  const d = Math.max(0.5, Math.min(dist, t - 0.3));
  c.dist = d < c.dist ? d : damp(c.dist, d, 5, dt);
  cam.position.copy(pivot).addScaledVector(back, c.dist);
  if (!v && !P.dead) P.char.root.visible = c.dist > 0.8; // hide the player when the camera is pushed into them
  const gy = Math.max(floorHeight(cam.position.x, cam.position.z, cam.position.y), SEA) + 0.25;
  if (cam.position.y < gy) cam.position.y = gy;
  look.copy(pivot).add(fwd);
  if (c.shake > 0) {
    const s = c.shake * 0.25;
    cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; cam.position.z += (Math.random() - 0.5) * s;
    c.shake = Math.max(0, c.shake - dt * 2.5);
  }
  cam.lookAt(look);
  const fov = v ? 70 + Math.min(22, Math.abs(v.speed) * 0.35) : lerp(72, 50, c.aim);
  if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = damp(cam.fov, fov, 6, dt); cam.updateProjectionMatrix(); }
}
