// High-risk, high-reward ways to make money: armored trucks, the Diamond Exchange heist,
// illegal street races with bets, export orders, hit contracts, the casino and businesses.
import * as THREE from 'three';
import { G } from './state.js';
import { jobSpot } from './careers.js';
import { key, keyPressed } from './input.js';
import { Marker } from './missions.js';
import { Vehicle, TrafficAI, TYPES } from './vehicle.js';
import { spawnPed, randomSidewalkSpot, scareNear } from './peds.js';
import { randomLaneSpot, nearestNode, neighbors, nodePos } from './world.js';
import { clamp, wrapAngle, pick, rand, randInt, fmtMoney } from './util.js';

const dist = (p) => { const pp = G.player.worldPos(); return Math.hypot(p.x - pp.x, p.z - pp.z); };
const RED = 0xff4040, GOLD = 0xffd23f, ORANGE = 0xff9a2a, GREEN = 0x7dff8a;

// ---------------- racer AI ----------------
class RacerAI {
  constructor(v, cps, skill) { this.v = v; this.cps = cps; this.i = 0; this.skill = skill; this.stuckT = 0; this.revT = 0; this.delay = 1.2; this.doneAt = 0; }
  progress() { if (this.i >= this.cps.length) return 1e9 - this.doneAt; const c = this.cps[this.i]; return this.i * 10000 - Math.hypot(c.x - this.v.pos.x, c.z - this.v.pos.z); }
  update(dt) {
    const v = this.v, c = v.ctrl;
    if (this.delay > 0) { this.delay -= dt; c.throttle = 0; c.handbrake = true; return; }
    c.handbrake = false;
    if (this.i >= this.cps.length) { c.throttle = v.speed > 1 ? -0.5 : 0; c.steer = 0; return; }
    const cp = this.cps[this.i], dx = cp.x - v.pos.x, dz = cp.z - v.pos.z, d = Math.hypot(dx, dz);
    if (d < 13) { this.i++; if (this.i >= this.cps.length) this.doneAt = G.time; return; }
    const diff = wrapAngle(Math.atan2(dx, dz) - v.h);
    if (this.revT > 0) { this.revT -= dt; c.throttle = -1; c.steer = -Math.sign(diff); return; }
    c.steer = clamp(diff * 2.4, -1, 1);
    const nxt = this.cps[this.i + 1];
    let turn = false;
    if (nxt) { const a1 = Math.atan2(dx, dz), a2 = Math.atan2(nxt.x - cp.x, nxt.z - cp.z); turn = Math.abs(wrapAngle(a2 - a1)) > 0.5; }
    const tgt = turn && d < 35 ? 13 : 60 * this.skill;
    c.throttle = v.speed < tgt ? 1 : -0.6;
    if (Math.abs(diff) > 0.8 && v.speed > 14) c.throttle = -0.7;
    if (Math.abs(v.speed) < 1.5 && c.throttle > 0) { this.stuckT += dt; if (this.stuckT > 1.4) { this.revT = 1.1; this.stuckT = 0; } } else this.stuckT = 0;
  }
}

// ---------------- jobs (run through the mission system) ----------------
function raceJob(bet) {
  return {
    title: 'Street Race', job: true, noMult: true, reward: 0,
    intro: `Bet: ${fmtMoney(bet)}. Win for ${fmtMoney(bet * 3)}, 2nd place gets your bet back. Cops may crash the party.`,
    start(m) {
      // route along the road grid starting at the road next to the meet
      const rm = G.world.poi.racemeet;
      let n = nearestNode(rm.x, rm.z + 8), prev = null, dir = null;
      this.cps = [];
      for (let k = 0; k < 16; k++) {
        const opts = neighbors(n).filter((q) => !prev || q.i !== prev.i || q.j !== prev.j);
        const straight = dir && opts.find((q) => q.i - n.i === dir.i && q.j - n.j === dir.j);
        const nx = straight && Math.random() < 0.55 ? straight : pick(opts);
        dir = { i: nx.i - n.i, j: nx.j - n.j }; prev = n; n = nx;
        const p = nodePos(n); this.cps.push({ x: p.x, y: 0.02, z: p.z });
      }
      const s = nodePos(nearestNode(rm.x, rm.z + 8));
      this.start = { x: s.x, y: 0.02, z: s.z };
      this.stage = 0; this.bet = bet; this.racers = []; this.pi = 0; this.outT = 0;
      m.objective('Drive to the start line.'); m.target(this.start, ORANGE, { radius: 5, height: 4 });
    },
    update(m, dt) {
      const P = G.player, v = P.vehicle;
      if (this.stage === 0) {
        if (v && dist(this.start) < 9 && v.absSpeed < 4) {
          // line up 3 rivals around the player
          const h = Math.atan2(this.cps[0].x - this.start.x, this.cps[0].z - this.start.z), fx = Math.sin(h), fz = Math.cos(h), rx = -fz, rz = fx;
          const slots = [[3.5, 0], [-3.5, -7], [3.5, -7]];
          for (const [lat, back] of slots) {
            const car = new Vehicle(pick(['sports', 'muscle', 'super', 'sports']), this.start.x + rx * lat + fx * back, this.start.z + rz * lat + fz * back, h, pick([0xff2a2a, 0x2a8aff, 0xffd400, 0x22cc66, 0xff6a00, 0xb040ff]));
            car.driver = 'npc'; car.mission = true; car.ai = new RacerAI(car, this.cps, rand(0.8, 0.97));
            G.vehicles.push(car); this.racers.push(car);
          }
          v.pos.set(this.start.x - rx * 3.5, v.pos.y, this.start.z - rz * 3.5); v.h = h; v.vx = v.vz = 0;
          this.stage = 1; this.copsT = rand(25, 60);
          G.hud.bigMessage('GO!', 'Hit every checkpoint', ORANGE_CSS, 1.5);
          this.showCp(m);
        }
        return;
      }
      if (!v) { this.outT += dt; if (this.outT > 10) return this.lose(m, 'You left your car'); } else this.outT = 0;
      if (v && dist(this.cps[this.pi]) < 13) { this.pi++; G.audio && G.audio.checkpoint(); if (this.pi >= this.cps.length) return this.finish(m); this.showCp(m); }
      this.copsT -= dt;
      if (this.copsT <= 0 && !this.copsCame) { this.copsCame = true; if (Math.random() < 0.45) { G.wanted.setMinStars(2); G.hud.notify('The cops crashed the race!', '#ff7070'); } }
    },
    showCp(m) {
      const ahead = this.racers.filter((r) => r.ai && r.ai.progress && r.ai.progress() > this.pi * 10000 - dist(this.cps[this.pi])).length;
      m.objective(`Checkpoint ${this.pi + 1} / ${this.cps.length} · position ${ahead + 1} / 4`);
      m.target(this.cps[this.pi], ORANGE, { radius: 7, height: 5 });
      m.extraBlip = this.cps[this.pi + 1] || null;
    },
    finish(m) {
      const place = 1 + this.racers.filter((r) => r.ai && r.ai.i >= this.cps.length).length;
      if (place === 1) { this.reward = this.bet * 3; return m.pass('You won the race!'); }
      if (place === 2) { G.player.addMoney(this.bet); return m.finish('2ND PLACE', `Bet refunded: ${fmtMoney(this.bet)}`); }
      return this.lose(m, `You finished ${place}${place === 3 ? 'rd' : 'th'}`);
    },
    lose(m, why) { m.finish('RACE LOST', `${why} — lost ${fmtMoney(this.bet)}`); G.audio && G.audio.missionFail(); },
    cleanup() { for (const r of this.racers || []) { r.mission = false; if (r.ai instanceof RacerAI) { r.ai = null; r.driver = null; } } },
  };
}
const ORANGE_CSS = '#ff9a2a';

const EXPORT_VALUES = { sports: 18000, super: 32000, muscle: 12000 };
const EXPORT_JOB = {
  title: 'Export Order', job: true, noMult: true, reward: 0,
  intro: 'A buyer overseas wants a specific car. It has a tracker, so expect cops. Deliver it to the docks without a scratch.',
  start(m) {
    const pp = G.player.worldPos();
    const spots = G.world.parkingSpots.filter((s) => !s.police && !s.v && Math.hypot(s.x - pp.x, s.z - pp.z) > 350 && Math.hypot(s.x - pp.x, s.z - pp.z) < 1000);
    const sp = spots.length ? pick(spots) : null;
    if (!sp) return m.cancel();
    this.type = pick(['sports', 'super', 'muscle', 'sports']); this.value = EXPORT_VALUES[this.type];
    this.car = new Vehicle(this.type, sp.x, sp.z, sp.h, pick([0xc4161c, 0x111111, 0xf2a900, 0xffffff, 0x1f6fd1]));
    this.car.parked = true; this.car.mission = true; G.vehicles.push(this.car);
    this.guards = [];
    if (Math.random() < 0.6) for (let k = 0; k < randInt(2, 3); k++) { const g = spawnPed('crim', sp.x + rand(-5, 5), sp.z + rand(-5, 5), { mission: true, weapon: pick(['pistol', 'bat', 'smg']) }); g.state = 'idle'; this.guards.push(g); }
    this.stage = 0;
    m.objective(`Steal the ${TYPES[this.type].name} (worth ${fmtMoney(this.value)}).`); m.target(this.car, RED);
  },
  update(m) {
    const P = G.player, c = this.car;
    if (c.dead) return m.fail('The car was destroyed.');
    for (const g of this.guards) if (!g.dead && !g.aggro && g.pos.distanceTo(P.worldPos()) < 16) { for (const h of this.guards) h.aggro = true; break; }
    if (this.stage === 0 && P.vehicle === c) {
      this.stage = 1; G.wanted.setMinStars(2); G.hud.notify("The car's tracker alerted the cops!", '#ff7070');
      m.objective('Deliver the car to the docks. Damage lowers the price.'); m.target(G.world.poi.docks, GOLD);
    }
    if (this.stage === 1) {
      if (P.vehicle !== c) { if (this.shown !== 1) { this.shown = 1; m.objective('Get back in the car.'); m.target(c, RED); } return; }
      if (this.shown === 1) { this.shown = 0; m.objective('Deliver the car to the docks. Damage lowers the price.'); m.target(G.world.poi.docks, GOLD); }
      if (dist(G.world.poi.docks) < 8 && c.absSpeed < 5) {
        const k = Math.max(0.3, c.health / c.T.hp);
        this.reward = Math.round((this.value * k) / 100) * 100;
        P.exitVehicle(true); c.mission = false;
        setTimeout(() => { c.remove(); G.vehicles = G.vehicles.filter((v) => v !== c); }, 1200);
        return m.pass(k > 0.95 ? 'Mint condition!' : `${Math.round(k * 100)}% condition`);
      }
    }
  },
  cleanup() { if (this.car) this.car.mission = false; for (const g of this.guards || []) g.mission = false; },
};

const HIT_JOB = {
  title: 'Hit Contract', job: true, noMult: true, reward: 0,
  intro: 'A client wants someone gone. The target has armed bodyguards. Take them out, then lose the cops to get paid.',
  start(m) {
    const pp = G.player.worldPos(), s = jobSpot(pp.x, pp.z, 300, 800);
    if (!s) return m.cancel();
    const n = randInt(2, 4);
    this.reward = 5000 + n * 2500;
    this.target = spawnPed('target', s.x, s.z, { mission: true, health: 200 }); this.target.state = 'idle';
    this.guards = [];
    for (let k = 0; k < n; k++) { const g = spawnPed('guard', s.x + rand(-3, 3), s.z + rand(-3, 3), { mission: true, weapon: pick(['smg', 'pistol', 'shotgun']) }); g.state = 'idle'; this.guards.push(g); }
    this.stage = 0;
    m.objective(`Eliminate the target (${n} bodyguards) — ${fmtMoney(this.reward)}.`); m.target(this.target, RED);
  },
  update(m) {
    const pp = G.player.worldPos(), all = [this.target, ...this.guards];
    if (this.stage === 0) {
      if (all.some((p) => p.aggro || p.dead) || this.target.pos.distanceTo(pp) < 22) for (const p of all) if (!p.dead) p.aggro = true;
      if (this.target.aggro && !this.target.dead && this.target.state !== 'flee' && this.target.state !== 'ragdoll' && this.target.state !== 'stunned') this.target.flee(pp, 999);
      if (this.target.dead) { this.stage = 1; m.clearTargets(); G.hud.notify('Target eliminated.', GOLD_CSS); }
      else if (this.target.aggro && this.target.pos.distanceTo(pp) > 260) return m.fail('The target escaped.');
    }
    if (this.stage === 1) {
      if (G.wanted.stars > 0) { if (this.shown !== 1) { this.shown = 1; m.objective('Lose the cops to get paid.'); } }
      else return m.pass('Contract complete');
    }
  },
  cleanup() { for (const p of [this.target, ...(this.guards || [])]) if (p) p.mission = false; },
};
const GOLD_CSS = '#ffd23f';

// ---------------- main manager ----------------
export class Hustles {
  constructor(saved = {}) {
    const poi = G.world.poi;
    this.biz = saved.biz || {}; // name -> { safe }
    this.lastHour = Math.floor(G.tod);
    this.jewel = { cd: 0, cases: 0, prog: 0, alarm: false };
    this.raceStake = 1000;
    this.truckT = 60; this.raid = null; this.slotMsg = '';
    this.places = [];
    const place = (pos, color, icon, label, fn) => this.places.push({ pos, marker: new Marker(pos, color, { icon, radius: 1, label }), fn, label });
    place(poi.casino, GOLD, '7', 'Lucky 7 Casino', () => this.casinoMenu());
    for (const b of poi.businesses) place(b.pos, GREEN, '$', b.name, () => this.bizMenu(b));
    this.jewelMarker = new Marker(poi.jewelry.counter || poi.jewelry, RED, { icon: 'J', radius: 1.2 });
    this.raceMarker = new Marker(poi.racemeet, ORANGE, { icon: 'R', radius: 4, height: 3 });
  }
  serialize() { return { biz: this.biz }; }
  menu(title, color, build) { G.hud.openMenu(() => ({ title, color, ...build() })); }

  // ----- phone (J) -----
  phoneMenu() {
    const busy = !!G.missions.active, poi = G.world.poi;
    const wp = (p, name) => { G.waypoint = { x: p.x, z: p.z }; G.hud.closeMenu(); G.hud.notify(`Waypoint set: ${name}`, '#d040ff'); };
    const owned = poi.businesses.filter((b) => this.biz[b.name]);
    const safes = owned.reduce((s, b) => s + this.biz[b.name].safe, 0);
    this.menu('PHONE', '#d040ff', () => ({
      subtitle: busy ? 'Finish your current job to take a contract' : 'High risk, high reward',
      items: [
        { label: 'HIT CONTRACT', desc: 'Kill a guarded target, then lose the cops · $10k–$15k', disabled: busy, button: 'ACCEPT', action: () => { G.hud.closeMenu(); G.missions.startJob(HIT_JOB); } },
        { label: 'EXPORT ORDER', desc: 'Steal a tracked sports car, ship it at the docks · up to $32k', disabled: busy, button: 'ACCEPT', action: () => { G.hud.closeMenu(); G.missions.startJob(EXPORT_JOB); } },
        { label: 'ARMORED TRUCK TIP', desc: 'Locate a cash truck. Stop it, beat the guards, crack the back · $9k–$16k', price: 1000, action: () => this.spawnTruck(true) },
        { label: 'DIAMOND EXCHANGE', desc: this.jewel.cd > 0 ? `Security is on alert — wait ${Math.ceil(this.jewel.cd)}s` : 'Smash 6 display cases · up to $40k · 3-4 stars', button: 'ROUTE', action: () => wp(poi.jewelry, 'Diamond Exchange') },
        { label: 'STREET RACES', desc: 'Bet against 3 racers · win 3x your bet', button: 'ROUTE', action: () => wp(poi.racemeet, 'Race meet') },
        { label: 'LUCKY 7 CASINO', desc: 'Roulette and slots', button: 'ROUTE', action: () => wp(poi.casino, 'Casino') },
        { label: 'BUSINESSES', desc: owned.length ? `${owned.length} owned · ${fmtMoney(safes)} waiting in safes` : 'Buy a car wash, warehouse or nightclub for hourly income', button: 'ROUTE',
          action: () => { const b = owned.find((x) => this.biz[x.name].safe > 0) || owned[0] || poi.businesses[0]; wp(b.pos, b.name); } },
      ],
    }));
  }

  // ----- casino -----
  casinoMenu() {
    const P = G.player, stakes = [500, 2000, 10000, 50000];
    const REDS = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
    const spin = (bet) => {
      const n = randInt(0, 36), col = n === 0 ? 'GREEN' : REDS.includes(n) ? 'RED' : 'BLACK';
      let win = 0;
      if (bet === 'RED' && col === 'RED') win = this.raceStake * 2;
      if (bet === 'BLACK' && col === 'BLACK') win = this.raceStake * 2;
      if (bet === '7' && n === 7) win = this.raceStake * 36;
      P.addMoney(win);
      this.slotMsg = `Roulette: ${n} ${col} — ${win ? 'you win ' + fmtMoney(win) : 'you lose ' + fmtMoney(this.raceStake)}`;
      G.audio && (win ? G.audio.cash() : G.audio.click());
    };
    const slots = () => {
      const S = ['CHERRY', 'LEMON', 'BELL', 'DIAMOND', '7'], r = [pick(S), pick(S), pick(S)];
      let mult = 0;
      if (r[0] === r[1] && r[1] === r[2]) mult = r[0] === '7' ? 50 : r[0] === 'DIAMOND' ? 25 : 8;
      else if (r[0] === r[1] || r[1] === r[2] || r[0] === r[2]) mult = 1.5;
      const win = Math.round(250 * mult); P.addMoney(win);
      this.slotMsg = `Slots: ${r.join(' | ')} — ${win ? 'you win ' + fmtMoney(win) : 'no luck'}`;
      G.audio && (win ? G.audio.cash() : G.audio.click());
    };
    this.menu('LUCKY 7 CASINO', '#ffd23f', () => ({
      subtitle: this.slotMsg || 'The house always wins... usually',
      items: [
        { label: `STAKE: ${fmtMoney(this.raceStake)}`, desc: 'Tap to change your roulette stake', button: 'CHANGE', action: () => { this.raceStake = stakes[(stakes.indexOf(this.raceStake) + 1) % stakes.length]; } },
        { label: 'ROULETTE: RED', desc: 'Pays 2x · 18 in 37', price: this.raceStake, action: () => spin('RED') },
        { label: 'ROULETTE: BLACK', desc: 'Pays 2x · 18 in 37', price: this.raceStake, action: () => spin('BLACK') },
        { label: 'ROULETTE: LUCKY 7', desc: 'Pays 36x · 1 in 37', price: this.raceStake, action: () => spin('7') },
        { label: 'SLOT MACHINE', desc: 'Three 7s pay 50x, three diamonds 25x, any three 8x', price: 250, action: slots },
      ],
    }));
  }

  // ----- businesses -----
  bizMenu(b) {
    const st = this.biz[b.name];
    this.menu(b.name.toUpperCase(), '#7dff8a', () => {
      if (!this.biz[b.name]) return { subtitle: `Earns ${fmtMoney(b.income)} per in-game hour`, items: [
        { label: 'BUY THIS BUSINESS', desc: 'Income piles up in the safe. Gangs may try to rob it!', price: b.price, action: () => { this.biz[b.name] = { safe: 0 }; G.hud.closeMenu(); G.hud.bigMessage('BUSINESS PURCHASED', b.name, '#7dff8a', 3); G.save && G.save(); } }] };
      const s = this.biz[b.name];
      return { subtitle: `Earns ${fmtMoney(b.income)}/hour · safe holds up to ${fmtMoney(b.income * 10)}`, items: [
        { label: `COLLECT ${fmtMoney(s.safe)}`, desc: 'Empty the safe', disabled: s.safe <= 0, button: 'COLLECT', action: () => { G.player.addMoney(s.safe); G.hud.notify(`Collected ${fmtMoney(s.safe)}`, '#7dff8a'); s.safe = 0; G.audio && G.audio.cash(); G.save && G.save(); } },
      ] };
    });
    return st;
  }
  hourTick() {
    for (const b of G.world.poi.businesses) {
      const s = this.biz[b.name]; if (!s) continue;
      s.safe = Math.min(b.income * 10, s.safe + b.income);
      if (!this.raid && s.safe > b.income * 2 && Math.random() < 0.06) this.startRaid(b);
    }
  }
  startRaid(b) {
    const att = [];
    for (let k = 0; k < 4; k++) { const p = spawnPed('crim', b.pos.x + rand(-6, 6), b.pos.z + rand(2, 6), { mission: true, weapon: pick(['pistol', 'smg', 'bat']) }); p.state = 'idle'; att.push(p); }
    this.raid = { b, t: 100, att, marker: new Marker(b.pos, RED, { icon: '!', radius: 2, height: 3 }) };
    G.hud.bigMessage('BUSINESS RAID', `A crew is robbing your ${b.name}! Get there in 100s to save ${fmtMoney(this.biz[b.name].safe)}.`, '#ff4040', 4, true);
  }
  updateRaid(dt) {
    const r = this.raid; if (!r) return;
    r.t -= dt;
    const alive = r.att.filter((p) => !p.dead && !p.removed);
    if (dist(r.b.pos) < 60) for (const p of alive) p.aggro = true;
    if (!alive.length) { G.hud.notify('Raid defended! Your safe is secure.', '#7dff8a'); this.endRaid(); return; }
    if (r.t <= 0) { this.biz[r.b.name].safe = 0; G.hud.notify(`The crew cleaned out your ${r.b.name} safe.`, '#ff7070'); this.endRaid(); }
    else if (dist(r.b.pos) < 200) G.hud.timer(r.t);
  }
  endRaid() { const r = this.raid; for (const p of r.att) p.mission = false; r.marker.remove(); this.raid = null; if (!G.missions.active || !G.missions.timerOn) G.hud.timer(null); }

  // ----- armored trucks -----
  spawnTruck(tip) {
    const pp = G.player.worldPos(), s = randomLaneSpot(pp.x, pp.z, tip ? 110 : 150, tip ? 220 : 230, 60);
    if (!s) { if (tip) G.player.addMoney(1000); return; }
    const v = new Vehicle('armored', s.x, s.z, s.h);
    v.driver = 'npc'; v.ai = new TrafficAI(v, s.a, s.b); v.ai.cruise = 11;
    v.armored = { alert: false, stopped: false, looted: false, prog: 0, marker: new Marker(v.pos, RED, { follow: v, icon: '$', radius: 0.6, height: 0.01 }), life: 420 };
    v.armored.marker.g.children[0].visible = false;
    G.vehicles.push(v);
    if (tip) { G.hud.closeMenu(); G.hud.notify('Armored truck spotted nearby — look for the red $ on your map.', '#ffd23f'); }
  }
  updateTrucks(dt) {
    const P = G.player;
    for (const v of G.vehicles) {
      const a = v.armored; if (!a || a.done) continue;
      a.life -= dt;
      if (v.dead || v.removed) { if (!a.looted && v.dead) G.hud.notify('The cash burned with the truck!', '#ff7070'); a.marker.remove(); a.done = true; continue; }
      if (!a.alert && v.health < v.T.hp - 25) { a.alert = true; G.wanted.setMinStars(2); if (v.ai) v.ai.panic = 1e9; G.hud.notify('The armored truck called for backup!', '#ff7070'); }
      if (!a.alert && (a.life <= 0 || dist(v.pos) > 700) && dist(v.pos) > 150) { a.marker.remove(); a.done = true; v.armored = null; continue; }
      if (a.alert && !a.stopped && v.health < v.T.hp * 0.5) {
        a.stopped = true; v.driver = null; v.ai = null; v.mission = true;
        const left = { x: Math.cos(v.h), z: -Math.sin(v.h) };
        for (const side of [1, -1]) { const g = spawnPed('guard', v.pos.x + left.x * side * 2, v.pos.z + left.z * side * 2, { weapon: pick(['smg', 'shotgun']) }); g.aggro = true; g.state = 'combat'; }
        G.hud.notify('The truck is disabled! Crack the back doors.', '#ffd23f');
      }
      if (a.stopped && !a.looted && !P.vehicle) {
        const fx = Math.sin(v.h), fz = Math.cos(v.h), back = { x: v.pos.x - fx * (v.T.len / 2 + 1), z: v.pos.z - fz * (v.T.len / 2 + 1) };
        if (Math.hypot(back.x - P.pos.x, back.z - P.pos.z) < 2.5) {
          G.prompt = 'Hold E to crack the back doors';
          if (key('KeyE')) {
            a.prog += dt; G.hold = { label: 'CRACKING DOORS', t: a.prog / 6 }; G.audio && G.audio.drill();
            if (a.prog >= 6) {
              const cash = randInt(9000, 16000); P.addMoney(cash); a.looted = true; a.done = true; a.marker.remove(); v.mission = false;
              G.wanted.setMinStars(3); scareNear(v.pos, 50);
              G.hud.bigMessage('CASH GRABBED', `+${fmtMoney(cash)} — now get away!`, '#7dff8a', 3); G.audio && G.audio.cash(); G.stats.robberies++;
            }
          }
        }
      }
    }
  }

  // ----- Diamond Exchange -----
  updateJewel(dt) {
    const J = this.jewel, P = G.player, out = G.world.poi.jewelry, pos = out.counter || out;
    if (J.cd > 0) { J.cd -= dt; this.jewelMarker.setVisible(J.cd <= 0); if (J.cd <= 0) { J.cases = 0; J.alarm = false; } return; }
    if (P.vehicle || dist(pos) > 2.2 || P.dead) return;
    G.prompt = `Hold E to smash display cases (${J.cases}/6)`;
    if (!key('KeyE')) return;
    if (!J.alarm) {
      J.alarm = true; G.wanted.setMinStars(3); G.hud.notify('Silent alarm! Security is coming.', '#ff7070');
      for (let k = 0; k < 3; k++) { const g = spawnPed('guard', out.x + (k - 1) * 4, out.z + 4, { weapon: pick(['pistol', 'smg']) }); g.aggro = true; g.state = 'combat'; }
      scareNear(pos, 40);
    }
    J.prog += dt; G.hold = { label: `SMASHING CASE ${J.cases + 1}/6`, t: J.prog / 2.5 };
    if (J.prog >= 2.5) {
      J.prog = 0; J.cases++;
      const cash = randInt(4500, 7500); P.addMoney(cash); G.hud.notify(`Diamonds +${fmtMoney(cash)}`, '#bfe8ff');
      G.audio && G.audio.crash(0.8, pos); G.particles.sparks({ x: pos.x, y: 1.2, z: pos.z + 1 }, 12, new THREE.Color(0xbfe8ff));
      if (J.cases === 3) { G.wanted.setMinStars(4); G.hud.notify('SWAT has been dispatched!', '#ff7070'); }
      if (J.cases >= 6) { J.cd = 600; G.stats.robberies++; G.hud.bigMessage('DIAMONDS SECURED', 'Now lose the heat!', '#bfe8ff', 3); }
    }
  }

  // ----- street race meet -----
  updateRaceMeet() {
    const P = G.player, rm = G.world.poi.racemeet;
    if (G.missions.active || dist(rm) > 7) return;
    if (!P.vehicle) { G.prompt = 'Bring a car to race'; return; }
    G.prompt = 'Press E to enter a street race';
    if (!keyPressed('KeyE')) return;
    const bets = [1000, 5000, 25000];
    this.menu('MIDNIGHT RUNNERS', ORANGE_CSS, () => ({
      subtitle: 'Pick your bet. 1st pays 3x, 2nd gets the bet back.',
      items: bets.map((b) => ({ label: `RACE FOR ${fmtMoney(b)}`, desc: `Win ${fmtMoney(b * 3)}`, price: b, action: () => { G.hud.closeMenu(); G.missions.startJob(raceJob(b)); } })),
    }));
  }

  update(dt) {
    const P = G.player;
    if (P.dead) return;
    if (keyPressed('KeyJ') && !G.uiOpen) { this.phoneMenu(); return; }
    for (const pl of this.places) {
      if (P.vehicle || dist(pl.pos) > 1.8) continue;
      G.prompt = `Press E · ${pl.label}`;
      if (keyPressed('KeyE')) pl.fn();
    }
    this.updateJewel(dt);
    this.updateRaceMeet();
    this.updateTrucks(dt);
    this.updateRaid(dt);
    // random armored trucks
    this.truckT -= dt;
    if (this.truckT <= 0) { this.truckT = 90; if (Math.random() < 0.35 && !G.vehicles.some((v) => v.armored && !v.armored.done)) this.spawnTruck(false); }
    const hr = Math.floor(G.tod);
    if (hr !== this.lastHour) { this.lastHour = hr; this.hourTick(); }
  }
}
