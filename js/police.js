// Wanted level (5 stars), police dispatch, pursuit AI, foot cops, helicopter and busted logic.
import * as THREE from 'three';
import { G, cheat, diff } from './state.js';
import { clamp, wrapAngle, rand, damp, dampAngle } from './util.js';
import { findPath, nearestNode, nodePos, lineOfSight, randomLaneSpot, neighbors, groundHeight, SEA } from './world.js';
import { inCity } from './land.js';
import { Vehicle, TrafficAI } from './vehicle.js';
import { atSea, policeBoats, standDown, PoliceBoatAI, seaDepth } from './boats.js';
import { spawnPed } from './peds.js';
import { npcShoot, explosion, crime } from './combat.js';

const THRESH = [1, 40, 110, 220, 380];
const HEAT = { mug: 6, runOver: 20, threat: 2, shot: 2, assault: 5, killCiv: 26, hitCop: 30, killCop: 60, carjack: 14, carjackCop: 40, copcar: 6, copcarDestroyed: 45, robStore: 45, robBank: 230, heliDown: 80 };
const NEED_WITNESS = { shot: 1, assault: 1, killCiv: 1, carjack: 1, threat: 1, mug: 1, runOver: 1 };
// Seconds a civilian witness needs to call it in. Crimes not listed (murder, running people over,
// attacking cops, bank jobs...) are reported immediately. A cop who sees anything reacts at once.
const REPORT_DELAY = { robStore: 2, carjack: 3, assault: 3, mug: 4, shot: 4, threat: 5 };

export class Wanted {
  constructor() {
    this.heat = 0; this.stars = 0; this.seen = false; this.lastSeen = new THREE.Vector3();
    this.unseenT = 0; this.evadeT = 0; this.spawnT = 0; this.bustT = 0; this.flashT = 0;
    this.reports = [];
  }
  get searchRadius() { return 45 + this.stars * 30; }
  // Who saw it? Returns { cop: true } for police, { civ: ped } for a civilian, or null.
  witness(pos, exclude = null) {
    for (const p of G.peds) if (p.isCop && !p.dead && !p.removed && p.pos.distanceTo(pos) < 70 && lineOfSight(p.pos.x, 1.6, p.pos.z, pos.x, 1.4, pos.z)) return { cop: true };
    for (const v of G.vehicles) if (v.isPolice && v.driver === 'cop' && v.pos.distanceTo(pos) < 70 && lineOfSight(v.pos.x, 1.5, v.pos.z, pos.x, 1.4, pos.z)) return { cop: true };
    let best = null, bd = 30;
    for (const p of G.peds) {
      if (p.kind !== 'civ' || p.dead || p.removed || p.state === 'stunned' || p === exclude) continue;
      const d = p.pos.distanceTo(pos); if (d < bd) { bd = d; best = p; }
    }
    return best ? { civ: best } : null;
  }
  witnessed(pos) { return !!this.witness(pos); }
  crime(type, pos, victim = null) {
    if (G.player.dead || cheat('cops')) return;
    const C = G.career;
    if (C && C.faction === 'police' && C.onDuty) {
      // officers may fire weapons and commandeer vehicles; serious crimes get you fired
      if (type === 'shot' || type === 'carjack' || type === 'copcar' || type === 'threat') return;
      if (type === 'assault') {
        C.strikes = (C.strikes || 0) + 1;
        G.hud.notify(`Misconduct warning ${C.strikes}/3`, '#ff8080');
        if (C.strikes < 3) return;
        G.careers.fire('Too many misconduct warnings');
      } else G.careers.fire('You committed a crime on duty');
    }
    if (this.stars > 0) { this.apply(type); return; } // already wanted: everything counts at once
    let w = this.witness(pos, victim);
    let delay = REPORT_DELAY[type] ? REPORT_DELAY[type] * diff().reportDelay : 0;
    // nobody else saw it: a mugged/assaulted victim only sometimes calls it in, and slower
    if (!w && victim && !victim.dead && victim.kind === 'civ' && delay && Math.random() < 0.5) { w = { civ: victim }; delay += 4; }
    if (NEED_WITNESS[type] && !w) return;
    if (!delay || (w && w.cop)) { this.apply(type); return; }
    // a civilian (or the shop clerk) needs a few seconds to call it in
    const existing = this.reports.find((r) => r.witness === (w ? w.civ : null));
    if (existing) { existing.heat += HEAT[type] ?? 5; existing.t = Math.min(existing.t, delay); return; }
    this.reports.push({ type, heat: HEAT[type] ?? 5, t: delay, total: delay, witness: w ? w.civ : null });
    if (G.time - (this.lastCallNote || -99) > 4) { this.lastCallNote = G.time; G.hud.notify(w ? 'A witness is calling the cops...' : 'The clerk is calling the cops...', '#ffb070'); }
  }
  // The player's car hit a police car at `speed` m/s. A tap is an accident, a medium bump gets a
  // warning (a second one soon after doesn't), and a hard ram is a crime straight away.
  copRam(speed, v) {
    if (speed < 6 || cheat('cops') || G.time - (this.ramAt ?? -9) < 0.7) return; // several contact points = one crash
    this.ramAt = G.time;
    if (v.driver !== 'cop' && !this.witnessed(v.pos)) return; // empty parked car, nobody saw it
    if (this.stars > 0 || speed >= 11 || G.time - (this.ramWarn ?? -99) < 15) { this.ramWarn = -99; this.crime('copcar', v.pos); return; }
    this.ramWarn = G.time;
    if (!(G.career && G.career.faction === 'police' && G.career.onDuty)) G.hud.notify('Police: "Watch where you\'re driving!"', '#ffb070');
  }
  apply(type, heat = HEAT[type] ?? 5) {
    if (cheat('cops')) return;
    if (type === 'hitCop' || type === 'killCop' || type === 'copcarDestroyed') G.player.shotCops = true;
    this.heat += heat * diff().cop.heat;
    if (this.stars === 0) { this.lastSeen.copy(G.player.worldPos()); this.seen = true; this.unseenT = 0; }
    this.recompute();
  }
  updateReports(dt) {
    if (!this.reports.length) return;
    if (G.player.dead) { this.reports.length = 0; return; }
    for (const r of this.reports) {
      if (r.witness && (r.witness.dead || r.witness.removed)) { r.done = true; continue; } // the call never happened
      r.t -= dt;
      if (r.t <= 0) { r.done = true; this.apply(r.type, r.heat); if (this.stars > 0) G.hud.notify('Crime reported - cops are on the way!', '#ff7070'); }
    }
    this.reports = this.reports.filter((r) => !r.done);
  }
  setMinStars(n) { if (cheat('cops')) return; this.heat = Math.max(this.heat, THRESH[n - 1]); if (this.stars === 0) this.lastSeen.copy(G.player.worldPos()); this.seen = true; this.recompute(); }
  recompute() {
    let s = 0; for (const t of THRESH) if (this.heat >= t) s++;
    if (s > this.stars) { this.flashT = 2; this.evadeT = 0; G.audio && G.audio.starUp(); }
    this.stars = s;
  }
  clear(evaded = false) {
    const had = this.stars;
    this.heat = 0; this.stars = 0; this.evadeT = 0; this.unseenT = 0; this.bustT = 0; this.reports = [];
    G.player.shotCops = false;
    for (const p of G.peds) if (p.isCop && !p.mission && !p.dead && !p.net) p.state = 'leave';
    if (evaded && had) G.hud.notify('You lost the cops!', '#9fd0ff');
  }
  copsSee(pp) {
    for (const p of G.peds) {
      if (!p.isCop || p.dead || p.removed) continue;
      if (p.pos.distanceTo(pp) < 60 && lineOfSight(p.pos.x, p.pos.y + 1.6, p.pos.z, pp.x, pp.y + 1.2, pp.z)) return true;
    }
    for (const v of G.vehicles) {
      if (!v.isPolice || v.driver !== 'cop' || v.dead) continue;
      if (v.pos.distanceTo(pp) < (v.T.boat ? 150 : 75) && lineOfSight(v.pos.x, v.pos.y + 1.5, v.pos.z, pp.x, pp.y + 1.2, pp.z)) return true;
    }
    if (G.heli && !G.heli.dead && Math.hypot(G.heli.pos.x - pp.x, G.heli.pos.z - pp.z) < 70) return true;
    return false;
  }
  update(dt) {
    this.updateReports(dt);
    const P = G.player, pp = P.worldPos();
    if (this.flashT > 0) this.flashT -= dt;
    if (this.stars === 0 || P.dead) {
      // idle police leave; abandoned cop cars despawn when far away
      for (const v of G.vehicles) if (v.isPolice && v.ai instanceof PoliceAI) { v.siren = false; toTraffic(v); }
      standDown();
      if (G.heli) G.heli.leave = true;
      updateHeli(dt);
      return;
    }
    // line of sight bookkeeping
    if (this.copsSee(pp)) { this.seen = true; this.lastSeen.copy(pp); this.unseenT = 0; this.evadeT = 0; }
    else {
      this.seen = false; this.unseenT += dt;
      if (pp.distanceTo(this.lastSeen) > this.searchRadius) this.evadeT += dt;
      if (this.evadeT > (4 + this.stars * 2) * diff().evade || this.unseenT > (30 + this.stars * 6) * diff().evade) this.clear(true);
    }
    if (this.stars === 0) return;
    // dispatch
    let cars = 0, foot = 0;
    for (const v of G.vehicles) if (v.ai instanceof PoliceAI && !v.dead) cars++;
    for (const p of G.peds) if (p.isCop && !p.dead && !p.removed && !p.net) foot++;
    const k = diff().copCount, wantCars = Math.max(1, Math.round([0, 1, 2, 3, 4, 6][this.stars] * k)), wantFoot = Math.max(1, Math.round([0, 2, 4, 6, 9, 12][this.stars] * k));
    const sea = atSea(pp); policeBoats(dt, pp, sea);
    // convert nearby patrol cars into pursuers
    for (const v of G.vehicles) {
      if (v.isPolice && v.driver === 'cop' && v.ai instanceof TrafficAI && v.pos.distanceTo(pp) < 120 && cars < wantCars) { v.ai = new PoliceAI(v); v.siren = true; cars++; }
    }
    this.spawnT -= dt;
    if (!sea && this.spawnT <= 0 && cars < wantCars && foot < wantFoot + 3) {
      this.spawnT = Math.max(1.5, 4.5 - this.stars * 0.6) * diff().cop.dispatch;
      spawnCopCar(this.stars >= 4 && Math.random() < 0.45 ? 'swat' : 'police', pp);
    }
    const heliOn = this.stars >= diff().cop.heliStars;
    if (heliOn && (!G.heli || G.heli.removed)) G.heli = new Heli(pp);
    if (G.heli) G.heli.leave = this.stars < Math.min(4, diff().cop.heliStars);
    updateHeli(dt);
    // re-board: deployed cop cars whose crew came back drive again
    for (const v of G.vehicles) {
      if (!v.crew || v.dead || v.driver) continue;
      const alive = v.crew.filter((p) => !p.dead);
      if (alive.length && alive.every((p) => p.boarded)) { v.driver = 'cop'; v.ai = new PoliceAI(v, true); v.siren = true; v.crew = null; }
    }
    // busted
    const onFoot = !P.vehicle, slow = onFoot || P.vehicle.absSpeed < 1.5;
    let near = false;
    for (const p of G.peds) {
      if (!p.isCop || p.net || p.dead || p.removed || p.state === 'ragdoll' || p.state === 'getup' || p.state === 'board') continue;
      if (Math.hypot(p.pos.x - pp.x, p.pos.z - pp.z) < (onFoot ? 1.9 : P.vehicle.T.wid / 2 + 1.6)) { near = true; break; }
    }
    if (!near) for (const v of G.vehicles) if (v.ai instanceof PoliceBoatAI && !v.dead && v.pos.distanceTo(pp) < v.T.len / 2 + (onFoot ? 0 : P.vehicle.T.wid / 2) + 4.5) { near = true; break; }
    if (near && slow) this.bustT += dt * (P.stunT > 0 ? 2 : 1); else this.bustT = Math.max(0, this.bustT - dt * 2);
    if (this.bustT > (onFoot ? 1.5 : 2.5) * diff().cop.bust) { this.bustT = 0; G.onBusted && G.onBusted(); }
  }
}

function toTraffic(v) {
  v.speedK = 1;
  const n = nearestNode(v.pos.x, v.pos.z), nb = neighbors(n);
  const fx = Math.sin(v.h), fz = Math.cos(v.h);
  let best = nb[0], bd = -2;
  for (const m of nb) { const p = nodePos(m), q = nodePos(n); const dx = p.x - q.x, dz = p.z - q.z, l = Math.hypot(dx, dz); const d = (dx * fx + dz * fz) / l; if (d > bd) { bd = d; best = m; } }
  v.ai = new TrafficAI(v, n, best);
}

function spawnCopCar(type, pp) {
  let s = null;
  const cf = new THREE.Vector3(); G.camera.getWorldDirection(cf);
  for (let k = 0; k < 6 && !s; k++) {
    const c = randomLaneSpot(pp.x, pp.z, 100, 170, 15);
    if (!c) continue;
    const dx = c.x - pp.x, dz = c.z - pp.z, d = Math.hypot(dx, dz);
    if ((dx * cf.x + dz * cf.z) / d < 0.3 || k > 3) s = c;
  }
  // out in the countryside: come from the nearest road, or straight across the fields
  if (!s) s = randomLaneSpot(pp.x, pp.z, 120, 700, 30);
  if (!s && !inCity(pp.x, pp.z)) {
    for (let k = 0; k < 8 && !s; k++) {
      const a = Math.random() * Math.PI * 2, x = pp.x + Math.sin(a) * 160, z = pp.z + Math.cos(a) * 160;
      if (groundHeight(x, z) > SEA + 0.3) s = { x, z };
    }
  }
  if (!s) return;
  for (const v of G.vehicles) if (Math.hypot(v.pos.x - s.x, v.pos.z - s.z) < 10) return;
  const v = new Vehicle(type, s.x, s.z, Math.atan2(pp.x - s.x, pp.z - s.z));
  v.driver = 'cop'; v.siren = true; v.ai = new PoliceAI(v);
  G.vehicles.push(v);
}

export class PoliceAI {
  constructor(v, deployed = false) {
    this.v = v; this.path = []; this.pathT = 0; this.stuckT = 0; this.reverseT = 0; this.deployed = deployed; this.deployT = 0;
    this.crewN = v.type === 'swat' ? 4 : 2;
  }
  deploy() {
    const v = this.v;
    this.deployed = true;
    const left = { x: Math.cos(v.h), z: -Math.sin(v.h) }, f = { x: Math.sin(v.h), z: Math.cos(v.h) };
    v.crew = [];
    for (let k = 0; k < this.crewN; k++) {
      const side = k % 2 ? 1 : -1, back = k < 2 ? 0.4 : -1.4;
      const x = v.pos.x + left.x * side * (v.T.wid / 2 + 0.7) + f.x * back, z = v.pos.z + left.z * side * (v.T.wid / 2 + 0.7) + f.z * back;
      const p = spawnPed(v.type === 'swat' ? 'swat' : 'cop', x, z);
      p.state = 'combat'; p.aggro = true; p.car = v; v.crew.push(p);
    }
    v.driver = null; v.ai = null;
  }
  update(dt) {
    const v = this.v, W = G.wanted, P = G.player;
    const tgt = W.seen ? P.worldPos() : W.lastSeen;
    const dx = tgt.x - v.pos.x, dz = tgt.z - v.pos.z, d = Math.hypot(dx, dz);
    let ax, az;
    const nn = nodePos(nearestNode(v.pos.x, v.pos.z)), offRoad = Math.hypot(nn.x - v.pos.x, nn.z - v.pos.z) > 45;
    if ((d < 50 && lineOfSight(v.pos.x, v.pos.y + 1, v.pos.z, tgt.x, tgt.y + 1, tgt.z)) || (offRoad && d < 700)) {
      const pv = P.vehicle;
      ax = tgt.x + (pv && W.seen ? pv.vx * 0.5 : 0); az = tgt.z + (pv && W.seen ? pv.vz * 0.5 : 0);
    } else {
      this.pathT -= dt;
      if (this.pathT <= 0 || !this.path.length) {
        this.pathT = 1.5;
        this.path = findPath(nearestNode(v.pos.x, v.pos.z), nearestNode(tgt.x, tgt.z));
        if (this.path.length > 1) {
          const a = nodePos(this.path[0]), b = nodePos(this.path[1]);
          // skip the first node if we are already heading past it
          if ((b.x - a.x) * (v.pos.x - a.x) + (b.z - a.z) * (v.pos.z - a.z) > 0) this.path.shift();
        }
      }
      while (this.path.length) { const n = nodePos(this.path[0]); if (Math.hypot(n.x - v.pos.x, n.z - v.pos.z) < 9) this.path.shift(); else break; }
      if (this.path.length) { const n = nodePos(this.path[0]); ax = n.x; az = n.z; } else { ax = tgt.x; az = tgt.z; }
    }
    v.speedK = diff().cop.speed;
    const fx = Math.sin(v.h), fz = Math.cos(v.h), onFoot = !P.vehicle, near = !!W.seen && onFoot && d < 60;
    if (near) { // pull up beside someone on foot instead of driving at them
      if (!this.side) this.side = (dx * fz - dz * fx) > 0 ? -1 : 1;
      const l = d || 1, o = this.side * 4.5;
      ax = tgt.x + (dz / l) * o; az = tgt.z - (dx / l) * o;
    } else this.side = 0;
    let turn = wrapAngle(Math.atan2(ax - v.pos.x, az - v.pos.z) - v.h);
    // never plough through people: brake for anyone in the way, and swerve around the player
    const stop = 5 + (v.speed * v.speed) / 26 + v.speed * 0.25;
    let block = Infinity;
    const look = (p, w, isP) => {
      const px = p.x - v.pos.x, pz = p.z - v.pos.z, lz = px * fx + pz * fz, lx = px * fz - pz * fx;
      if (lz < 0 || lz > stop + 3 || Math.abs(lx) > w) return;
      if (lz < block) block = lz;
      if (isP && v.speed > 5) turn = lx > 0 ? -0.5 : 0.5;
    };
    if (v.speed > 1) {
      if (onFoot && !P.dead) look({ x: P.pos.x + P.vx * 0.5, z: P.pos.z + P.vz * 0.5 }, 2.4, true);
      for (const p of G.peds) if (!p.dead && !p.removed && p.state !== 'ragdoll') look(p.pos, 1.5, false);
    }
    if (this.reverseT > 0) {
      this.reverseT -= dt;
      const l = v.toLocal(P.pos.x, P.pos.z), behind = onFoot && l.lz < 0 && l.lz > -9 && Math.abs(l.lx) < 2;
      v.ctrl.throttle = behind ? 0 : -1; v.ctrl.steer = -Math.sign(turn); v.ctrl.handbrake = false; return;
    }
    v.ctrl.steer = clamp(turn * 2.2, -1, 1);
    let thr = 1;
    if (Math.abs(turn) > 0.6 && v.speed > 16) thr = -0.6;
    else if (Math.abs(turn) > 1.4) thr = 0.5;
    v.ctrl.handbrake = Math.abs(turn) > 0.9 && v.speed > 12;
    // slow down in time to stop next to the player
    if (near && v.speed > Math.sqrt(2 * 9 * Math.max(0, d - 11)) + 1) thr = -1;
    if (block < stop) thr = v.speed > 1 ? -1 : 0;
    // stop at the water's edge instead of driving into the sea
    if (!inCity(v.pos.x, v.pos.z) && v.speed > -1 && seaDepth(v.pos.x + fx * (stop + 3), v.pos.z + fz * (stop + 3)) > 0.4) {
      thr = v.speed > 1 ? -1 : 0; v.ctrl.handbrake = true;
      if (Math.abs(v.speed) < 1.5 && d < 70) { v.ctrl.throttle = 0; this.deploy(); return; }
      if (Math.abs(v.speed) < 1.5) { v.ctrl.throttle = 0; return; }
    }
    if (W.seen && d < (onFoot ? 16 : 9) && (onFoot || P.vehicle.absSpeed < 2)) {
      thr = v.speed > 1 ? -1 : 0; v.ctrl.handbrake = false;
      this.deployT += dt;
      if (Math.abs(v.speed) < 2.5 && this.deployT > 0.4) { v.ctrl.throttle = 0; this.deploy(); return; }
    } else this.deployT = 0;
    v.ctrl.throttle = thr;
    if (Math.abs(v.speed) < 1.2 && thr > 0.3) { this.stuckT += dt; if (this.stuckT > 1.3) { this.reverseT = 1.1; this.stuckT = 0; } }
    else this.stuckT = 0;
  }
  onHit() {}
}

// ----- helicopter -----
const heliMat = new THREE.MeshStandardMaterial({ color: 0x1c2733, metalness: 0.5, roughness: 0.4 });
const heliGlass = new THREE.MeshStandardMaterial({ color: 0x0d1520, metalness: 0.9, roughness: 0.1 });
export class Heli {
  constructor(pp) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(1.5, 14, 10), heliMat); body.scale.set(1, 0.9, 1.7);
    const glass = new THREE.Mesh(new THREE.SphereGeometry(1.1, 12, 8), heliGlass); glass.position.set(0, 0.2, 1.3); glass.scale.set(1, 0.8, 0.9);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 5), heliMat); tail.position.set(0, 0.3, -4);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.2, 0.8), heliMat); fin.position.set(0, 0.8, -6.3);
    this.rotor = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 11), new THREE.MeshStandardMaterial({ color: 0x111111 })); this.rotor.position.y = 1.55;
    this.rotor2 = this.rotor.clone(); this.rotor2.rotation.y = Math.PI / 2; this.rotor.add(this.rotor2); this.rotor2.position.set(0, 0, 0);
    this.tailRotor = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.6, 0.15), new THREE.MeshStandardMaterial({ color: 0x111111 })); this.tailRotor.position.set(0.25, 0.8, -6.3);
    for (const sx of [-1, 1]) { const skid = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 3), heliMat); skid.position.set(sx * 0.9, -1.5, 0); g.add(skid); }
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.1), new THREE.MeshBasicMaterial({ color: 0xff2020 })); light.position.set(0, 0.6, -6.6);
    g.add(body, glass, tail, fin, this.rotor, this.tailRotor, light);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    // searchlight beam
    const beamGeo = new THREE.CylinderGeometry(0.4, 6, 1, 20, 1, true); beamGeo.translate(0, -0.5, 0);
    this.beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xfff6d0, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.spot = new THREE.Mesh(new THREE.CircleGeometry(6, 24), new THREE.MeshBasicMaterial({ color: 0xfff3c0, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.spot.rotation.x = -Math.PI / 2;
    G.scene.add(g, this.beam, this.spot);
    this.g = g;
    const a = Math.random() * Math.PI * 2;
    this.pos = new THREE.Vector3(pp.x + Math.cos(a) * 180, 0, pp.z + Math.sin(a) * 180);
    this.pos.y = Math.max(groundHeight(this.pos.x, this.pos.z), 0) + 45;
    this.vel = new THREE.Vector3(); this.h = 0; this.health = 700; this.dead = false; this.removed = false;
    this.fireT = 2; this.leave = false; this.fallT = 0; this.spin = 0; this.leaveT = 0;
  }
  damage(d, src) {
    if (this.dead) return;
    this.health -= d;
    if (this.health <= 0) { this.dead = true; this.spin = 3; if (src === 'player') crime('heliDown', this.pos); G.hud.notify('Police chopper down!', '#ffb060'); }
  }
  update(dt) {
    const W = G.wanted, P = G.player, tgt = W.seen ? P.worldPos() : W.lastSeen;
    this.rotor.rotation.y += dt * 30; this.tailRotor.rotation.x += dt * 40;
    if (this.dead) {
      this.vel.y -= 14 * dt; this.pos.addScaledVector(this.vel, dt); this.h += this.spin * dt; this.spin += dt * 3;
      G.particles.smoke(this.pos, true, 1.5); G.particles.fire(this.pos, 1.5);
      if (this.pos.y <= groundHeight(this.pos.x, this.pos.z) + 1) { explosion(this.pos.clone(), 12, 'player'); this.remove(); }
    } else {
      let goal;
      if (this.leave) { this.leaveT += dt; goal = new THREE.Vector3(this.pos.x + 100, 80, this.pos.z + 100); if (this.leaveT > 20) { this.remove(); return; } }
      else { const t = G.time * 0.25; goal = new THREE.Vector3(tgt.x + Math.cos(t) * 28, 34, tgt.z + Math.sin(t) * 28); }
      // stay above hills and mountains
      goal.y += Math.max(0, groundHeight(this.pos.x, this.pos.z), groundHeight(goal.x, goal.z), groundHeight(this.pos.x + this.vel.x * 2, this.pos.z + this.vel.z * 2));
      const want = goal.sub(this.pos); const dist = want.length();
      want.normalize().multiplyScalar(Math.min(28, dist * 0.8));
      this.vel.x = damp(this.vel.x, want.x, 1.5, dt); this.vel.y = damp(this.vel.y, want.y, 1.5, dt); this.vel.z = damp(this.vel.z, want.z, 1.5, dt);
      this.pos.addScaledVector(this.vel, dt);
      this.h = dampAngle(this.h, Math.atan2(tgt.x - this.pos.x, tgt.z - this.pos.z), 2, dt);
      this.fireT -= dt;
      if (!this.leave && W.seen && this.fireT <= 0) {
        this.fireT = 0.14;
        if (Math.random() < 0.08) this.fireT = 1.6;
        const pp = P.worldPos();
        if (this.pos.distanceTo(pp) < 90 && lineOfSight(this.pos.x, this.pos.y - 1.6, this.pos.z, pp.x, pp.y + 1, pp.z))
          npcShoot(new THREE.Vector3(this.pos.x, this.pos.y - 1.6, this.pos.z), 0.25, 6, 'smg', true);
      }
    }
    this.g.position.copy(this.pos); this.g.rotation.set(-this.vel.z * 0.0 + 0.08, this.h, 0);
    // search light
    const showBeam = !this.dead && !this.leave;
    this.beam.visible = this.spot.visible = showBeam;
    if (showBeam) {
      const gx = tgt.x, gz = tgt.z, gy = groundHeight(gx, gz) + 0.06;
      this.spot.position.set(gx, gy, gz);
      const from = new THREE.Vector3(this.pos.x, this.pos.y - 1.5, this.pos.z), to = new THREE.Vector3(gx, gy, gz);
      const len = from.distanceTo(to);
      this.beam.position.copy(from); this.beam.scale.set(1, len, 1);
      this.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), to.sub(from).normalize());
      const k = 0.3 + G.night * 0.7;
      this.beam.material.opacity = 0.03 + 0.05 * k; this.spot.material.opacity = 0.08 + 0.24 * k;
    }
  }
  remove() {
    this.removed = true; this.dead = true;
    G.scene.remove(this.g, this.beam, this.spot);
    if (G.heli === this) G.heli = null;
  }
}
function updateHeli(dt) { if (G.heli && !G.heli.removed) G.heli.update(dt); }
