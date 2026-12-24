// Story missions, free-roam activities (store & bank robberies, gun shop, respray) and world markers.
import * as THREE from 'three';
import { G, diff } from './state.js';
import { key, keyPressed } from './input.js';
import { gradientTexture } from './textures.js';
import { rand, randInt, fmtMoney, pick } from './util.js';
import { Vehicle } from './vehicle.js';
import { spawnPed, scareNear } from './peds.js';
import { spawnPickup } from './pickups.js';
import { crime } from './combat.js';
import { nearestNode, nodePos, neighbors, roadC, LANE, blockRect } from './world.js';

// ----- glowing cylinder markers -----
let gradTex = null;
const coneGeo = new THREE.ConeGeometry(0.45, 0.8, 4); coneGeo.rotateX(Math.PI);
export class Marker {
  constructor(pos, color, opts = {}) {
    gradTex = gradTex || gradientTexture();
    const r = opts.radius || 1.3, h = opts.height || 2.2;
    this.color = color; this.radius = r; this.blip = opts.blip ?? true; this.icon = opts.icon || null; this.label = opts.label || '';
    this.g = new THREE.Group();
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 28, 1, true),
      new THREE.MeshBasicMaterial({ color, map: gradTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
    cyl.position.y = h / 2;
    this.g.add(cyl);
    if (opts.arrow !== false) {
      this.arrow = new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({ color, fog: false }));
      this.arrow.position.y = h + 1.2; this.g.add(this.arrow);
    }
    this.pos = new THREE.Vector3(pos.x, pos.y || 0.2, pos.z);
    this.g.position.copy(this.pos);
    this.follow = opts.follow || null;
    G.scene.add(this.g);
    G.markers.push(this);
    this.visible = true;
  }
  setVisible(v) { this.visible = v; this.g.visible = v; }
  update() {
    if (this.visible) this.g.visible = this.follow || this.icon === '!' || G.camera.position.distanceTo(this.pos) < 260;
    if (this.follow) {
      const p = this.follow.pos; this.pos.set(p.x, p.y, p.z);
      this.g.position.set(p.x, p.y + (this.follow.T ? this.follow.T.hgt + 0.5 : 2.1), p.z);
    }
    if (this.arrow) { this.arrow.rotation.y = G.time * 2; this.arrow.position.y = (this.follow ? 0 : this.g.children[0].geometry.parameters.height + 1.2) + Math.sin(G.time * 3) * 0.2; }
  }
  remove() { G.scene.remove(this.g); G.markers = G.markers.filter((m) => m !== this); }
}

function distTo(p) { const pp = G.player.worldPos(); return Math.hypot(p.x - pp.x, p.z - pp.z); }

// ----- story missions -----
const MISSIONS = [
  {
    title: 'Wheels of Fortune', reward: 2500,
    intro: 'Vinnie needs a fast car for a job. Steal the red Viper GT and bring it to the Lockup.',
    start(m) {
      const spots = G.world.parkingSpots.filter((s) => !s.police);
      let best = spots[0], bd = Infinity;
      for (const s of spots) { const d = Math.abs(Math.hypot(s.x - 170, s.z - 210)); if (d < bd) { bd = d; best = s; } }
      this.car = new Vehicle('sports', best.x, best.z, best.h, 0xc4161c);
      this.car.parked = true; this.car.mission = true; G.vehicles.push(this.car);
      this.stage = 0; m.target(this.car, 0x4fc3ff);
      m.objective('Steal the red Viper GT.');
    },
    update(m, dt) {
      const P = G.player, car = this.car;
      if (car.dead) return m.fail('The Viper GT was destroyed.');
      const inCar = P.vehicle === car;
      if (this.stage === 0 && inCar) { this.stage = 1; m.timer(150); }
      if (this.stage >= 1) {
        if (inCar && this.shown !== 1) { this.shown = 1; m.objective('Deliver the Viper GT to the Lockup garage.'); m.target(G.world.poi.garage, 0xffd23f); }
        if (!inCar && this.shown !== 2) { this.shown = 2; m.objective('Get back in the Viper GT.'); m.target(car, 0x4fc3ff); }
        if (m.timeLeft <= 0) return m.fail('You ran out of time.');
        if (inCar && distTo(G.world.poi.garage) < 4.5 && car.absSpeed < 6) {
          const k = Math.max(0.4, car.health / car.T.hp);
          this.reward = Math.round(2500 * k / 50) * 50;
          P.exitVehicle(true); car.mission = false; car.locked = true;
          setTimeout(() => { car.remove(); G.vehicles = G.vehicles.filter((v) => v !== car); }, 1500);
          return m.pass(k < 1 ? 'Damaged car - reduced payout' : 'Mint condition!');
        }
      }
    },
    cleanup() { if (this.car && !this.car.removed) this.car.mission = false; },
  },
  {
    title: 'Special Delivery', reward: 3500,
    intro: 'A package is waiting at the docks. Pick it up and deliver it to the contact in West Park. Expect heat.',
    start(m) {
      this.stage = 0; m.objective('Pick up the package at the docks.'); m.target(G.world.poi.docks, 0xffd23f);
    },
    update(m) {
      const poi = G.world.poi;
      if (this.stage === 0 && distTo(poi.docks) < 3.5) {
        this.stage = 1; G.wanted.setMinStars(2); G.hud.notify('The cops were tipped off!', '#ff7070');
        m.objective('Deliver the package to the contact in West Park.'); m.target(poi.parkMeet, 0xffd23f); m.timer(140);
        G.audio && G.audio.pickup();
      }
      if (this.stage === 1) {
        if (m.timeLeft <= 0) return m.fail('The contact left.');
        if (distTo(poi.parkMeet) < 4) return m.pass();
      }
    },
  },
  {
    title: 'Loose Ends', reward: 6000,
    intro: "Marco 'The Snake' Ruiz has been talking to the cops. He's in East Park with bodyguards. Take him out.",
    start(m) {
      const b = G.world.poi.parkMarco;
      this.marco = spawnPed('target', b.x, b.z, { mission: true });
      this.crew = [];
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2;
        const g = spawnPed('gang', b.x + Math.cos(a) * 4, b.z + Math.sin(a) * 4, { mission: true, weapon: k === 0 ? 'smg' : 'pistol' });
        g.state = 'idle'; this.crew.push(g);
      }
      this.marco.state = 'idle';
      this.stage = 0; m.objective("Kill Marco 'The Snake' Ruiz."); m.target(this.marco, 0xff4040);
    },
    update(m) {
      const all = [this.marco, ...this.crew];
      const pp = G.player.worldPos();
      if (this.stage === 0) {
        const alert = all.some((p) => p.aggro || p.dead) || this.marco.pos.distanceTo(pp) < 20;
        if (alert) for (const p of all) if (!p.dead && !p.aggro) { p.aggro = true; }
        if (this.marco.aggro && !this.marco.dead && this.marco.state !== 'flee' && this.marco.state !== 'ragdoll') this.marco.flee(pp, 999);
        if (this.marco.dead) { this.stage = 1; G.hud.notify('Marco is dead.', '#ffd23f'); m.clearTargets(); }
        else if (this.marco.aggro && this.marco.pos.distanceTo(pp) > 220) return m.fail('Marco got away.');
      }
      if (this.stage === 1) {
        if (G.wanted.stars > 0) { if (this.shown !== 1) { this.shown = 1; m.objective('Lose the cops.'); } }
        else return m.pass();
      }
    },
    cleanup() { for (const p of [this.marco, ...(this.crew || [])]) if (p) p.mission = false; },
  },
  {
    title: 'Downtown Dash', reward: 4000,
    intro: 'Prove you can drive. Hit every checkpoint across the city before time runs out.',
    start(m) { this.stage = 0; m.objective('Get a vehicle.'); },
    update(m) {
      const P = G.player;
      if (this.stage === 0) {
        if (!P.vehicle) return;
        // build a route of checkpoints by walking the road grid
        let n = nearestNode(P.vehicle.pos.x, P.vehicle.pos.z), prev = null;
        this.cps = [];
        let dir = null;
        while (this.cps.length < 9) {
          const opts = neighbors(n).filter((q) => !prev || q.i !== prev.i || q.j !== prev.j);
          const straight = dir && opts.find((q) => q.i - n.i === dir.i && q.j - n.j === dir.j);
          const next = straight && Math.random() < 0.6 ? straight : pick(opts);
          dir = { i: next.i - n.i, j: next.j - n.j }; prev = n; n = next;
          const p = nodePos(n);
          if (!this.cps.length || Math.hypot(p.x - this.cps[this.cps.length - 1].x, p.z - this.cps[this.cps.length - 1].z) > 100 || Math.random() < 0.35) this.cps.push({ x: p.x, y: 0.02, z: p.z });
        }
        let len = distTo(this.cps[0]);
        for (let i = 1; i < this.cps.length; i++) len += Math.hypot(this.cps[i].x - this.cps[i - 1].x, this.cps[i].z - this.cps[i - 1].z);
        this.idx = 0; this.stage = 1; m.timer(Math.round(len / 19 + 12));
        G.hud.bigMessage('GO!', 'Hit every checkpoint', '#4fc3ff', 1.5);
        this.showCp(m);
      }
      if (this.stage === 1) {
        if (m.timeLeft <= 0) return m.fail('Out of time.');
        if (!P.vehicle) { if (this.shown !== 2) { this.shown = 2; m.objective('Get back in a vehicle!'); } }
        else if (this.shown === 2) { this.shown = 0; m.objective(`Checkpoint ${this.idx + 1} / ${this.cps.length}`); }
        if (P.vehicle && distTo(this.cps[this.idx]) < 8) {
          this.idx++; G.audio && G.audio.checkpoint();
          if (this.idx >= this.cps.length) return m.pass();
          this.showCp(m);
        }
      }
    },
    showCp(m) {
      m.objective(`Checkpoint ${this.idx + 1} / ${this.cps.length}`);
      m.target(this.cps[this.idx], 0x4fc3ff, { radius: 6, height: 5 });
      if (this.cps[this.idx + 1]) m.extraBlip = this.cps[this.idx + 1]; else m.extraBlip = null;
    },
  },
  {
    title: 'The Big Score', reward: 50000,
    intro: 'This is it. Crack the vault at Harbor National Bank, grab the cash and lose the heat before coming home.',
    start(m) {
      const bank = G.world.poi.banks[0];
      this.bank = bank; this.stage = 0; this.drill = 0;
      const z = roadC(bank.block.j + 1) - LANE;
      this.car = new Vehicle('muscle', bank.pos.x + 18, z, -Math.PI / 2, 0x111111);
      this.car.parked = true; this.car.mission = true; G.vehicles.push(this.car);
      m.objective('Go to the Harbor National Bank.'); m.target(bank.pos, 0xffd23f);
    },
    update(m, dt) {
      const P = G.player, bank = this.bank;
      if (this.stage === 0 && !P.vehicle && distTo(bank.pos) < 2.2) { this.stage = 1; m.objective('Hold E to drill into the vault.'); }
      if (this.stage === 1) {
        if (distTo(bank.pos) < 2.6 && !P.vehicle) {
          G.prompt = 'Hold E to drill the vault';
          if (key('KeyE')) {
            if (!this.alarm) {
              this.alarm = true; G.wanted.setMinStars(2); G.hud.notify('Silent alarm triggered!', '#ff7070');
              this.guards = [];
              for (let k = 0; k < 4; k++) {
                const g = spawnPed('guard', bank.pos.x + (k - 1.5) * 5, bank.pos.z + 7 + (k % 2) * 2, { mission: false });
                g.state = 'combat'; g.aggro = true; this.guards.push(g);
              }
            }
            this.drill += dt; G.audio && G.audio.drill();
          }
          G.hold = { label: 'DRILLING VAULT', t: this.drill / 12 };
        }
        if (this.drill >= 12) {
          this.stage = 2; G.wanted.setMinStars(4);
          G.hud.bigMessage('$$$', 'You grabbed the cash!', '#7dff8a', 2);
          G.audio && G.audio.cash();
          scareNear(bank.pos, 60);
        }
      }
      if (this.stage === 2) {
        const inCar = !!P.vehicle;
        if (!inCar && this.shown !== 1) { this.shown = 1; if (!this.car.dead) { m.objective('Get to the getaway car.'); m.target(this.car, 0x4fc3ff); } else { m.objective('Steal a car and escape.'); m.clearTargets(); } }
        if (inCar && this.shown !== 2) { this.shown = 2; m.objective('Lose the cops and get back to the Den.'); m.target(G.world.poi.safehouse, 0xffd23f); }
        if (inCar && distTo(G.world.poi.safehouse) < 6) {
          if (G.wanted.stars > 0) G.prompt = 'Lose the cops first!';
          else return m.pass('The crew is rich!');
        }
        if (!inCar && distTo(G.world.poi.safehouse) < 4) {
          if (G.wanted.stars > 0) G.prompt = 'Lose the cops first!'; else return m.pass('The crew is rich!');
        }
      }
    },
    cleanup() { if (this.car && !this.car.removed) this.car.mission = false; },
  },
];

// ----- mission manager & activities -----
export class Missions {
  constructor(saved = {}) {
    this.index = saved.missionIndex || 0;
    this.active = null; this.targets = []; this.timeLeft = 0; this.timerOn = false; this.extraBlip = null;
    const poi = G.world.poi;
    this.giver = new Marker(poi.safehouse, 0xffd23f, { icon: 'M', label: 'Mission' });
    this.activities = [];
    poi.stores.forEach((s) => this.activities.push({ kind: 'store', pos: s.counter || s.pos, marker: new Marker(s.counter || s.pos, 0xff4040, { icon: '$', radius: 1 }), cd: 0 }));
    poi.banks.forEach((b, i) => this.activities.push({ kind: 'bank', pos: b.pos, bank: b, idx: i, marker: new Marker(b.pos, 0xff4040, { icon: 'B', radius: 1.2 }), cd: 0, prog: 0 }));
    poi.sprays.forEach((p) => this.activities.push({ kind: 'spray', pos: p, marker: new Marker(p, 0x40c0ff, { icon: 'S', radius: 3, height: 3 }) }));
    // pickups around the city
    for (const h of poi.hospitals) spawnPickup('health', h.pos.x + 3, h.pos.z, 0, { respawn: 60 });
    for (const pl of poi.police) spawnPickup('armor', pl.pos.x - 4, pl.pos.z, 0, { respawn: 90 });
    poi.parks.forEach((pk, i) => spawnPickup(i % 3 === 0 ? 'armor' : 'health', pk.x + 6, pk.z, 0, { respawn: 90 }));
    for (const g of poi.gunshops) spawnPickup('ammo', g.x + 2, g.z + 1, 24, { respawn: 60, weapon: 'pistol' });
    for (let k = 0; k < 40; k++) { const b = blockRect(Math.floor(Math.random() * 28), Math.floor(Math.random() * 28)); spawnPickup('cash', b.x0 + 2, b.z0 + 2, 250, { respawn: 300 }); }
  }
  // --- helpers used by missions ---
  objective(t) { G.hud.objective(t); }
  target(p, color, opts = {}) {
    this.clearTargets();
    const follow = p.T || p.char ? p : null;
    const mk = new Marker(follow ? p.pos : p, color, { ...opts, follow, radius: follow ? 0.6 : opts.radius, height: follow ? 0.01 : opts.height, icon: '!', arrow: true });
    if (follow) mk.g.children[0].visible = false;
    this.targets.push(mk);
    G.gps = mk;
  }
  clearTargets() { for (const t of this.targets) t.remove(); this.targets = []; G.gps = null; this.extraBlip = null; }
  timer(s) { this.timeLeft = Math.round(s * diff().timer); this.timerOn = true; }
  startJob(def) {
    if (this.active) return;
    this.active = Object.create(def); this.active.reward = def.reward;
    this.giver.setVisible(false);
    G.hud.bigMessage(def.title.toUpperCase(), def.intro, def.police ? '#4f8cff' : '#7dff8a', 3.5, true);
    G.audio && G.audio.missionStart();
    this.active.start(this);
  }
  cancel() { if (!this.active) return; const a = this.active; this.end(); if (a.police && G.careers) G.careers.calloutT = 10; }
  finish(title, sub) { G.hud.bigMessage(title, sub, '#ffd23f', 3.5); this.end(); }
  start(i) {
    const def = MISSIONS[i];
    this.active = Object.create(def); this.active.reward = def.reward;
    this.giver.setVisible(false);
    G.hud.bigMessage(def.title.toUpperCase(), def.intro, '#ffd23f', 4.5, true);
    this.active.start(this);
    G.audio && G.audio.missionStart();
  }
  end() {
    if (this.active && this.active.cleanup) this.active.cleanup();
    this.active = null; this.clearTargets(); this.timerOn = false; G.hud.objective(''); G.hud.timer(null);
    this.giver.setVisible(this.index < MISSIONS.length);
  }
  pass(sub = '', mult = 1) {
    const a = this.active;
    const r = Math.round(a.reward * mult * diff().reward * (a.job && !a.noMult && G.careers ? G.careers.mult : 1));
    G.player.addMoney(r);
    G.hud.bigMessage(a.job ? 'JOB COMPLETE' : 'MISSION PASSED', `${fmtMoney(r)}${sub ? ' — ' + sub : ''}`, '#ffd23f', 4);
    G.audio && G.audio.missionPass();
    if (a.job) { if (a.xp && G.careers) G.careers.addXP(a.xp); this.end(); G.save && G.save(); return; }
    this.index++;
    this.end();
    if (this.index >= MISSIONS.length) setTimeout(() => G.hud.bigMessage('HARBOR CITY IS YOURS', 'All missions complete. Keep robbing banks and causing chaos!', '#7dff8a', 6), 4500);
    G.save && G.save();
  }
  fail(reason) {
    if (!this.active) return;
    G.hud.bigMessage(this.active.job ? 'JOB FAILED' : 'MISSION FAILED', reason, '#ff4040', 4);
    G.audio && G.audio.missionFail();
    this.end();
  }
  get missionCount() { return MISSIONS.length; }

  update(dt) {
    const P = G.player;
    for (const m of G.markers) m.update();
    if (P.dead) return;
    // mission giver
    if (!this.active && this.index < MISSIONS.length && distTo(G.world.poi.safehouse) < 2.2 && !P.vehicle) {
      G.prompt = `Press E to start mission: ${MISSIONS[this.index].title}`;
      if (keyPressed('KeyE')) { this.start(this.index); return; }
    }
    if (this.active) {
      if (this.timerOn) { this.timeLeft -= dt; G.hud.timer(this.timeLeft); }
      this.active.update(this, dt);
    }
    this.updateActivities(dt);
  }
  updateActivities(dt) {
    const P = G.player;
    for (const a of this.activities) {
      if (a.cd > 0) { a.cd -= dt; a.marker.setVisible(a.cd <= 0); continue; }
      const busy = a.kind === 'bank' && ((a.idx === 0 && this.index <= 4) || (this.active && this.active.bank === a.bank));
      a.marker.setVisible(!busy);
      if (busy) continue;
      const d = distTo(a.pos);
      if (a.kind === 'spray') {
        if (d > 4 || !P.vehicle || P.vehicle.net) continue;
        const v = P.vehicle;
        if (G.wanted.stars > 0 && G.wanted.seen) { G.prompt = 'The cops can see you!'; continue; }
        G.prompt = 'Press E to respray ($100)';
        if (keyPressed('KeyE')) {
          if (P.money < 100) { G.hud.notify('Not enough cash', '#ff7070'); continue; }
          P.addMoney(-100); v.health = v.T.hp; v.burning = false;
          v.m.bodyMat.color.setHSL(Math.random(), 0.6, 0.35);
          if (G.wanted.stars > 0) G.wanted.clear();
          G.hud.notify('New paint job! Wanted level cleared.', '#40c0ff'); G.audio && G.audio.spray();
          a.cd = 20;
        }
        continue;
      }
      if (d > 2 || P.vehicle || G.prompt) { if (a.kind === 'bank' && a.prog > 0 && d > 8) a.prog = 0; continue; }
      if (a.kind === 'store') {
        G.prompt = 'Hold E to rob the register';
        if (key('KeyE')) {
          a.prog = (a.prog || 0) + dt; G.hold = { label: 'EMPTYING REGISTER', t: a.prog / 4 };
          if (a.prog >= 4) {
            const cash = randInt(300, 900); P.addMoney(cash); a.prog = 0; a.cd = 150;
            G.hud.notify(`Robbed the store: +${fmtMoney(cash)}`, '#7dff8a'); G.audio && G.audio.cash();
            crime('robStore', a.pos); G.stats.robberies++; scareNear(a.pos, 30);
          }
        }
      } else if (a.kind === 'bank') {
        G.prompt = 'Hold E to crack the vault';
        if (key('KeyE')) {
          if (!a.alarm) {
            a.alarm = true; G.wanted.setMinStars(3); G.hud.notify('Bank alarm!', '#ff7070');
            for (let k = 0; k < 3; k++) { const g = spawnPed('guard', a.pos.x + (k - 1) * 5, a.pos.z + 7); g.state = 'combat'; g.aggro = true; }
          }
          a.prog += dt; G.hold = { label: 'CRACKING VAULT', t: a.prog / 10 }; G.audio && G.audio.drill();
          if (a.prog >= 10) {
            const cash = randInt(8000, 16000); P.addMoney(cash); a.prog = 0; a.alarm = false; a.cd = 300;
            crime('robBank', a.pos); G.stats.robberies++; scareNear(a.pos, 60);
            G.hud.bigMessage('BANK ROBBED', `+${fmtMoney(cash)} — now escape!`, '#7dff8a', 3); G.audio && G.audio.cash();
          }
        }
      }
    }
  }
}
