// Careers & normal life: police department, gangs, civilian jobs (taxi, food delivery),
// shops (guns, tools, clothes, food), car dealership, owned cars, houses & garages.
import * as THREE from 'three';
import { G, cheat } from './state.js';
import { keyPressed } from './input.js';
import { Marker } from './missions.js';
import { seaPlaces, nearestSite, moorOwned } from './boats.js';
import { Vehicle, makeVehicle, TrafficAI, TYPES } from './vehicle.js';
import { spawnPed, randomSidewalkSpot } from './peds.js';
import { WEAPONS } from './combat.js';
import { buildings, buildingAt } from './interiors.js';
import { groundHeight, collideCircle, SEA, GANGS, gangAtBlock, randomLaneSpot, blockRect, N } from './world.js';
import { CRIME_TYPES } from './crime.js';
import { fmtMoney, pick, rand, randInt } from './util.js';

export const CAR_PRICES = { compact: 9000, sedan: 16000, van: 14000, taxi: 12000, pickup: 22000, muscle: 38000, sports: 95000, super: 220000 };
const CAR_COLORS = [0xc4161c, 0x1f6fd1, 0x111111, 0xf2f2f2, 0x2f8f4a, 0xf2a900, 0x7a3e9d, 0x8a8f96, 0x0f6b6b, 0xff6a00];
const RANKS = {
  police: ['Officer', 'Sergeant', 'Lieutenant', 'Captain', 'Chief'],
  gang: ['Recruit', 'Soldier', 'Enforcer', 'Lieutenant', 'Boss'],
  civ: ['Citizen'],
};
const XP_STEPS = [0, 5, 15, 30, 60];
const COP_LOOK = { shirt: 0x2b4c8c, pants: 0x1a2238, cap: 0x1a2238, shoes: 0x111111 };
const OUTFITS = [
  { name: 'White Tee & Jeans', look: { shirt: 0xf3f3f3, pants: 0x2b3a55, sleeve: false }, price: 50 },
  { name: 'Red Hoodie', look: { shirt: 0xb02020, pants: 0x222222, sleeve: true }, price: 120 },
  { name: 'Track Suit', look: { shirt: 0x2e7d32, pants: 0x2e7d32, sleeve: true, shoes: 0xeeeeee }, price: 150 },
  { name: 'Beach Wear', look: { shirt: 0xffb347, pants: 0x3fa7d6, sleeve: false }, price: 80 },
  { name: 'Leather Jacket', look: { shirt: 0x2a1c14, pants: 0x1b2a4a, sleeve: true, shoes: 0x111111 }, price: 400 },
  { name: 'Business Suit', look: { shirt: 0x1e2430, pants: 0x1e2430, sleeve: true, shoes: 0x111111 }, price: 900 },
  { name: 'Baseball Cap', look: { cap: 0x8b0000 }, price: 40 },
  { name: 'Remove Hat', look: { cap: null }, price: 0 },
];

const dist = (p) => { const pp = G.player.worldPos(); return Math.hypot(p.x - pp.x, p.z - pp.z); };
const nearestOf = (list) => { let b = null, bd = Infinity; for (const p of list) { const d = dist(p); if (d < bd) { bd = d; b = p; } } return b; };

// The closest open ground to (x, z) with room for something of radius r: outdoors, dry, fairly flat, nothing in the way.
export function clearSpot(x, z, r, lo, hi) {
  for (let d = lo; d <= hi; d += 3) {
    const n = Math.max(1, Math.round(d * 0.8)), a0 = Math.random() * 7;
    for (let k = 0; k < n; k++) {
      const p = { x: x + Math.sin(a0 + (k / n) * Math.PI * 2) * d, z: z + Math.cos(a0 + (k / n) * Math.PI * 2) * d }, y = groundHeight(p.x, p.z);
      if (y < SEA + 0.4 || buildingAt(p.x, p.z)) continue;
      if ([[r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => Math.abs(groundHeight(p.x + a, p.z + b) - y) > r * 0.45)) continue;
      const q = { x: p.x, z: p.z }; if (collideCircle(q, r, y, true)) continue;
      if (G.vehicles.some((v) => !v.removed && Math.hypot(v.pos.x - p.x, v.pos.z - p.z) < r + v.T.len / 2)) continue;
      return p;
    }
  }
  return null;
}
// A place for a job at the given distance: a sidewalk in the city, someone's front door in towns and on islands.
export function jobSpot(x, z, lo, hi) {
  const s = randomSidewalkSpot(x, z, lo, hi); if (s) return { x: s.x, y: 0.2, z: s.z };
  const near = buildings.map((b) => ({ x: b.out.x, y: b.base, z: b.out.z, d: Math.hypot(b.out.x - x, b.out.z - z) }));
  const ok = near.filter((b) => b.d >= lo && b.d <= hi), any = ok.length ? ok : near.filter((b) => b.d > 40 && b.d < 900);
  return any.length ? pick(any) : null;
}

export class Careers {
  constructor(saved = {}) {
    G.career = Object.assign({ faction: 'civ', xp: 0, onDuty: false, strikes: 0, arrests: 0 }, saved.career || {});
    G.career.onDuty = false;
    this.civLook = saved.civLook || null;
    this.owned = saved.ownedCars || [];
    // the car you start with is yours too
    if (!this.owned.some((c) => c.id === 'starter')) this.owned.unshift({ type: 'muscle', color: 0x1f6fd1, id: 'starter' });
    this.callT = 0;
    this.props = saved.props || ['The Den'];
    this.calloutT = 40; this.lastHour = Math.floor(G.tod);
    const poi = G.world.poi;
    this.places = [];
    const place = (pos, color, icon, label, fn, opts = {}) => this.places.push({ pos, marker: new Marker(pos, color, { icon, radius: opts.radius || 1, height: opts.height, label }), fn, label, car: opts.car });
    for (const p of poi.police) place(p.pos, 0x4f8cff, 'P', 'Police', () => this.policeMenu());
    for (const k in poi.hangouts) place(poi.hangouts[k], GANGS[k].color, 'X', GANGS[k].name, () => this.gangMenu(k));
    for (const p of poi.gunshops) place(p.counter || p, 0x40ff80, 'G', 'Gun shop', () => this.gunMenu());
    for (const p of poi.hardware) place(p.counter || p, 0x40ff80, 'T', 'Tools & Sports', () => this.toolsMenu());
    for (const p of poi.clothing) place(p.counter || p, 0xff7ac8, 'C', 'Clothes', () => this.clothesMenu());
    for (const p of poi.burgers) place(p.counter || p, 0xffa040, 'F', 'Food', () => this.foodMenu());
    place(poi.dealer.pos.counter || poi.dealer.pos, 0x7fd3ff, 'D', 'Car dealer', () => this.dealerMenu());
    for (const pr of poi.properties) place(pr.pos, 0x7dff8a, 'H', pr.name, () => this.propertyMenu(pr));
    seaPlaces(this, place);
    this.chest = !!saved.chest;
    const sh = poi.safehouse;
    this.spawnOwned(this.owned[0], { x: sh.x - 6, z: sh.z + 6, h: Math.PI / 2 });
    // showroom cars
    const show = ['super', 'sports', 'muscle', 'pickup'];
    poi.dealer.show.forEach((s, k) => { const v = new Vehicle(show[k], s.x, s.z, s.h, CAR_COLORS[k]); v.locked = true; v.parked = true; v.mission = true; G.vehicles.push(v); });
  }
  get rank() { if (cheat('rank') && G.career.faction !== 'civ') return 4; let r = 0; XP_STEPS.forEach((x, i) => { if (G.career.xp >= x) r = i; }); return r; }
  get mult() { return 1 + this.rank * 0.25; }
  rankName() { const f = G.career.faction; return (f === 'police' ? RANKS.police : GANGS[f] ? RANKS.gang : RANKS.civ)[Math.min(this.rank, 4)]; }
  label() {
    const C = G.career;
    if (C.faction === 'police') return `POLICE · ${this.rankName()}${C.onDuty ? ' · ON DUTY' : ''}`;
    if (GANGS[C.faction]) return `${GANGS[C.faction].name.toUpperCase()} · ${this.rankName()}`;
    return 'CIVILIAN';
  }
  labelColor() { const f = G.career.faction; return f === 'police' ? '#7fb0ff' : GANGS[f] ? GANGS[f].css : '#cfd6de'; }
  addXP(n) {
    const before = this.rank; G.career.xp += n;
    if (this.rank > before) G.hud.bigMessage('PROMOTED', `You are now ${this.rankName()}`, '#ffd23f', 3);
  }
  // ---------- factions ----------
  rememberLook() { if (!this.civLook) this.civLook = { ...G.player.look }; }
  restoreLook() { if (this.civLook) { G.player.setLook(this.civLook); this.civLook = null; } }
  joinPolice() {
    const C = G.career;
    C.faction = 'police'; C.xp = 0; C.strikes = 0; C.arrests = 0;
    G.hud.bigMessage('WELCOME TO THE FORCE', 'Go on duty to receive callouts and stop crimes you see. Taser (5) and pepper spray (4) are standard issue.', '#4f8cff', 4.5, true);
    this.setDuty(true);
  }
  setDuty(on) {
    const C = G.career, P = G.player;
    C.onDuty = on;
    if (on) {
      this.rememberLook(); P.setLook({ ...P.look, ...COP_LOOK });
      P.giveWeapon('taser'); P.giveWeapon('spray', 100); P.giveWeapon('pistol', 36);
      this.calloutT = 15;
      G.hud.notify('On duty. Callouts incoming.', '#7fb0ff');
    } else { this.restoreLook(); G.hud.notify('Off duty.', '#7fb0ff'); }
  }
  fire(reason) {
    if (G.career.faction !== 'police') return;
    if (G.missions.active && G.missions.active.police) G.missions.fail('You were fired.');
    G.career.onDuty = false; G.career.faction = 'civ'; G.career.xp = 0;
    this.restoreLook();
    G.hud.bigMessage('FIRED', reason, '#ff4040', 4);
  }
  joinGang(k) {
    const C = G.career, g = GANGS[k], P = G.player;
    C.faction = k; C.xp = 0;
    this.rememberLook(); P.setLook({ ...P.look, shirt: g.color, cap: new THREE.Color(g.color).multiplyScalar(0.55).getHex() });
    if (!P.inv.bat.owned) P.giveWeapon('bat');
    G.hud.bigMessage(`WELCOME TO THE ${g.name.toUpperCase()}`, `${g.name} on your turf have your back. ${GANGS[g.rival].name} will shoot on sight.`, g.css, 4.5, true);
  }
  leaveGang() { G.career.faction = 'civ'; G.career.xp = 0; this.restoreLook(); G.hud.notify('You left the gang.', '#ccc'); }

  // ---------- menus ----------
  menu(title, color, build) { G.hud.openMenu(() => ({ title, color, ...build() })); }
  policeMenu() {
    const C = G.career;
    this.menu('POLICE DEPARTMENT', '#4f8cff', () => {
      const items = [];
      if (C.faction === 'police') {
        items.push({ label: C.onDuty ? 'GO OFF DUTY' : 'GO ON DUTY', desc: C.onDuty ? 'Stop receiving callouts' : 'Uniform, taser & spray. Earn pay and callout rewards.', action: () => this.setDuty(!C.onDuty) });
        items.push({ label: `RANK: ${this.rankName().toUpperCase()}`, desc: `${C.arrests} arrests · ${C.xp} XP · pay x${this.mult.toFixed(2)}`, disabled: true, button: 'INFO' });
        items.push({ label: 'REQUEST AMMO', desc: '+36 pistol rounds, refill spray', price: 0, disabled: !C.onDuty, action: () => { G.player.giveWeapon('pistol', 36); G.player.giveWeapon('spray', 100); } });
        items.push({ label: 'RESIGN', desc: 'Leave the police department', action: () => { this.setDuty(false); C.faction = 'civ'; C.xp = 0; G.hud.notify('You resigned.', '#ccc'); } });
      } else {
        const block = GANGS[C.faction] ? 'Gang members cannot join' : G.wanted.stars > 0 ? 'Lose your wanted level first' : null;
        items.push({ label: 'JOIN THE POLICE', desc: block || 'Respond to callouts, arrest criminals and climb the ranks', disabled: !!block, action: () => this.joinPolice() });
      }
      return { subtitle: C.faction === 'police' ? 'Serve and protect' : 'Now hiring', items };
    });
  }
  gangMenu(k) {
    const C = G.career, g = GANGS[k];
    this.menu(g.name.toUpperCase(), g.css, () => {
      const items = [];
      if (C.faction === k) {
        items.push({ label: 'TAKE A JOB', desc: 'Turf wars, deliveries and protection runs', disabled: !!G.missions.active, action: () => { G.hud.closeMenu(); G.missions.startJob(pick(GANG_JOBS)); } });
        items.push({ label: `RANK: ${this.rankName().toUpperCase()}`, desc: `${C.xp} respect · pay x${this.mult.toFixed(2)}`, disabled: true, button: 'INFO' });
        items.push({ label: 'LEAVE THE GANG', desc: 'Go back to civilian life', action: () => this.leaveGang() });
      } else if (C.faction === g.rival) items.push({ label: "YOU'RE NOT WELCOME HERE", desc: 'Rival gang member', disabled: true, button: '—' });
      else {
        const block = C.faction === 'police' ? 'Cops are not welcome' : null;
        items.push({ label: `JOIN THE ${g.name.toUpperCase()}`, desc: block || `Free bat, backup in ${g.name} territory, gang jobs`, disabled: !!block, action: () => this.joinGang(k) });
      }
      return { subtitle: 'Gang hangout', items };
    });
  }
  buyItem(price, fn) { const P = G.player; if (P.money < price) return; P.addMoney(-price); fn(); G.audio && G.audio.cash(); }
  weaponItems(ids) {
    const P = G.player, items = [];
    for (const id of ids) {
      const w = WEAPONS[id], inv = P.inv[id];
      if (!inv.owned) items.push({ label: w.name, desc: w.melee ? 'Melee weapon' : w.mag ? `Includes ${w.mag * 2} rounds` : 'Includes a full can', price: w.price, action: () => { P.giveWeapon(id, w.mag ? w.mag * 2 : 0); P.cur = id; } });
      else if (w.ammoPack) items.push({ label: `${w.name} AMMO`, desc: `+${w.ammoPack} (have ${inv.clip + inv.ammo})`, price: w.ammoPrice, action: () => P.giveWeapon(id, w.ammoPack) });
      else items.push({ label: w.name, desc: 'Owned', disabled: true, button: 'OWNED' });
    }
    return items;
  }
  gunMenu() {
    const P = G.player;
    this.menu('AMMO & ARMS', '#ff5a1f', () => ({ subtitle: 'Guns, ammo and armor', items: [...this.weaponItems(['pistol', 'smg', 'shotgun', 'rifle', 'rpg']),
      { label: 'BODY ARMOR', desc: 'Absorbs damage', price: 300, disabled: P.armor >= 100, action: () => (P.armor = 100) }] }));
  }
  toolsMenu() { this.menu('TOOLS & SPORTS', '#ffcc00', () => ({ subtitle: 'Self defense and sporting goods', items: this.weaponItems(['bat', 'knife', 'spray']) })); }
  clothesMenu() {
    const P = G.player, C = G.career;
    this.menu('THREADS', '#ff7ac8', () => ({
      subtitle: C.onDuty ? 'Go off duty to change clothes' : 'Look the part',
      items: OUTFITS.map((o) => ({ label: o.name.toUpperCase(), desc: o.look.cap === null ? 'Take your hat off' : 'Outfit', price: o.price, disabled: C.onDuty,
        action: () => { const look = { ...P.look, ...o.look }; if (o.look.cap === null) delete look.cap; P.setLook(look); if (this.civLook) this.civLook = { ...this.civLook, ...o.look }; } })),
    }));
  }
  foodMenu() {
    const P = G.player;
    this.menu('BIG BITE BURGERS', '#ffa040', () => ({ subtitle: 'Eat, or earn money delivering food', items: [
      { label: 'BURGER MEAL', desc: '+35 health', price: 12, disabled: P.health >= 100, action: () => (P.health = Math.min(100, P.health + 35)) },
      { label: 'FAMILY FEAST', desc: 'Full health', price: 30, disabled: P.health >= 100, action: () => (P.health = 100) },
      { label: 'DELIVERY SHIFT', desc: 'Deliver orders around the city in any vehicle', disabled: !!G.missions.active, button: 'START', action: () => { G.hud.closeMenu(); G.missions.startJob(DELIVERY_JOB); } },
    ] }));
  }
  dealerMenu() {
    const cars = this.owned.filter((c) => !TYPES[c.type].boat);
    this.menu('PREMIUM MOTORS', '#7fd3ff', () => ({
      subtitle: `You own ${cars.length} car${cars.length === 1 ? '' : 's'} — fetch them from any home garage`,
      items: Object.entries(CAR_PRICES).map(([t, price]) => ({ label: TYPES[t].name.toUpperCase(), desc: `Top speed ${Math.round(TYPES[t].maxSpeed * 3.6)} km/h`, price,
        action: () => { const c = pick(CAR_COLORS); const entry = { type: t, color: c, id: Date.now() + '_' + Math.floor(Math.random() * 1e4) }; this.owned.push(entry);
          const ex = G.world.poi.dealer.exit; this.spawnOwned(entry, ex); G.hud.closeMenu(); G.hud.bigMessage('NEW CAR', `Your ${TYPES[t].name} is waiting out front`, '#7fd3ff', 3); G.save && G.save(); } })),
    }));
  }
  propertyMenu(pr) {
    const owned = this.props.includes(pr.name), P = G.player;
    this.menu(pr.name.toUpperCase(), '#7dff8a', () => {
      if (!owned) return { subtitle: 'For sale', items: [{ label: 'BUY THIS PROPERTY', desc: 'Sleep, save and store your cars here', price: pr.price, action: () => { this.props.push(pr.name); G.hud.closeMenu(); G.hud.bigMessage('PROPERTY PURCHASED', pr.name, '#7dff8a', 3); G.save && G.save(); } }] };
      const items = [{ label: 'SLEEP', desc: 'Sleep until 8:00, restore health and save', disabled: G.wanted.stars > 0, action: () => { G.tod = 8; P.health = 100; G.hud.closeMenu(); G.hud.bigMessage('GOOD MORNING', 'Game saved', '#ffd23f', 2.5); G.save && G.save(); } }];
      const cars = this.owned.filter((c) => !TYPES[c.type].boat);
      for (const c of cars) items.push({ label: `GET ${TYPES[c.type].name.toUpperCase()}`, desc: 'Delivered to your driveway', button: 'GET', action: () => { this.spawnOwned(c, pr.garage); G.hud.closeMenu(); } });
      if (!cars.length) items.push({ label: 'NO CARS IN GARAGE', desc: 'Buy one at Premium Motors', disabled: true, button: '—' });
      return { subtitle: 'Your home', items };
    });
  }
  spawnOwned(entry, spot) {
    for (const v of G.vehicles) if (v.ownedId === entry.id && !v.removed && v.driver !== 'player') v.remove();
    G.vehicles = G.vehicles.filter((v) => !v.removed);
    for (const v of G.vehicles) if (!v.owned && !v.net && v.driver !== 'player' && Math.hypot(v.pos.x - spot.x, v.pos.z - spot.z) < 5) { v.remove(); }
    G.vehicles = G.vehicles.filter((v) => !v.removed);
    const v = makeVehicle(entry.type, spot.x, spot.z, spot.h, entry.color);
    v.owned = true; v.ownedId = entry.id; v.parked = true;
    G.vehicles.push(v);
    return v;
  }

  // Phone menu (C): have one of your cars delivered to the nearest road.
  carMenu() {
    this.menu('YOUR VEHICLES', '#7fd3ff', () => {
      const P = G.player, items = [];
      const wait = Math.ceil(this.callT - G.time);
      for (const c of this.owned) {
        const inst = G.vehicles.find((v) => v.ownedId === c.id && !v.removed);
        const driving = inst && P.vehicle === inst;
        const boat = TYPES[c.type].boat, where = !inst ? 'In storage' : inst.dead ? 'Wrecked' : `${Math.round(inst.pos.distanceTo(P.worldPos()))} m away`;
        items.push({ label: TYPES[c.type].name.toUpperCase(), desc: driving ? "You're driving it" : where + (wait > 0 ? ` · next delivery in ${wait}s` : ''),
          button: boat ? 'TO DOCK' : 'DELIVER', disabled: driving || wait > 0 || G.wanted.stars >= 3, action: () => this.summon(c) });
      }
      return { subtitle: G.wanted.stars >= 3 ? 'Too hot right now: lose some heat first' : 'Cars come to the nearest road, boats to the nearest dock', items };
    });
  }
  summon(c) {
    const P = G.player, pp = P.worldPos();
    if (TYPES[c.type].boat) {
      const q = nearestSite(pp), v = moorOwned(this, c, q); this.callT = G.time + 20;
      G.hud.closeMenu(); G.waypoint = { x: v.pos.x, z: v.pos.z };
      G.hud.notify(`Your ${TYPES[c.type].name} is waiting at ${q.name}`, '#7fd3ff'); return;
    }
    let s = randomLaneSpot(pp.x, pp.z, 8, 35, 80) || randomLaneSpot(pp.x, pp.z, 8, 70, 80);
    if (!s) { // no road around here (islands, wilderness): the nearest open ground outside
      s = clearSpot(pp.x, pp.z, TYPES[c.type].len / 2 + 0.4, 5, 95);
      if (!s) { G.hud.closeMenu(); G.hud.notify('No room for a car here: get to open ground first', '#ff8080'); return; }
      s.h = P.h;
    }
    this.spawnOwned(c, s);
    this.callT = G.time + 20;
    G.hud.closeMenu();
    G.hud.notify(`Your ${TYPES[c.type].name} has been delivered nearby`, '#7fd3ff');
    G.audio && G.audio.horn(new THREE.Vector3(s.x, 0, s.z), 0.6);
  }

  // ---------- per-frame ----------
  update(dt) {
    const P = G.player, C = G.career;
    if (P.dead) return;
    for (const pl of this.places) {
      if (P.vehicle || dist(pl.pos) > 1.8) continue;
      G.prompt = `Press E · ${pl.label}`;
      if (keyPressed('KeyE')) pl.fn();
    }
    // arrest / rob subdued people
    if (!P.vehicle && !G.prompt) {
      let best = null, bd = 2.2;
      for (const p of G.peds) { if (!p.subdued) continue; const d = p.pos.distanceTo(P.pos) - (p.offender && C.onDuty ? 3 : 0); if (d < Math.min(bd, p.offender && C.onDuty ? -0.8 : 2.2)) { bd = d; best = p; } }
      if (best) {
        const cop = C.faction === 'police' && C.onDuty;
        if (cop && !best.isCop) {
          const guilty = best.kind === 'crim' || best.kind === 'gang' || best.aggro || !!best.offender;
          if (G.crimes.holdCuff(best, dt, guilty)) guilty ? this.arrest(best) : this.wrongArrest(best);
        } else if (!cop && (best.kind === 'civ' || best.kind === 'crim') && best.money > 0) {
          G.prompt = 'Press E to rob';
          if (keyPressed('KeyE')) { P.addMoney(best.money); G.hud.notify(`Robbed ${fmtMoney(best.money)}`, '#7dff8a'); best.money = 0; G.audio && G.audio.cash(); G.wanted.crime('mug', best.pos, best); }
        }
      } else if (!(C.faction === 'police' && C.onDuty)) this.mugPrompt();
    }
    // taxi shift
    if (P.vehicle && !P.vehicle.net && P.vehicle.type === 'taxi' && !G.missions.active && !G.prompt) {
      G.prompt = 'Press E to start a taxi shift';
      if (keyPressed('KeyE')) G.missions.startJob(TAXI_JOB);
    }
    // police duty: salary + callouts
    if (C.faction === 'police' && C.onDuty) {
      const hr = Math.floor(G.tod);
      if (hr !== this.lastHour) { const pay = Math.round(60 * this.mult); P.addMoney(pay); G.hud.notify(`Police salary +${fmtMoney(pay)}`, '#7fb0ff'); }
      this.calloutT -= dt;
      if (this.calloutT <= 0 && !G.missions.active && G.wanted.stars === 0) { this.calloutT = rand(40, 70); G.missions.startJob(pick(CALLOUTS)); }
    }
    this.lastHour = Math.floor(G.tod);
  }
  // Walk up to someone and press E to mug them. A gun makes it far more likely to work.
  mugPrompt() {
    const P = G.player;
    let best = null, bd = 1.9;
    for (const p of G.peds) {
      if (p.kind !== 'civ' || p.net || p.dead || p.removed || p.mission || p.money <= 0) continue;
      if (!['walk', 'idle', 'flee'].includes(p.state)) continue;
      const d = p.pos.distanceTo(P.pos); if (d < bd) { bd = d; best = p; }
    }
    if (!best) return;
    // don't steal the E key from shop / mission / robbery markers
    for (const m of G.markers) if (m.visible && !m.follow && Math.hypot(m.pos.x - P.pos.x, m.pos.z - P.pos.z) < m.radius + 1.5) return;
    G.prompt = 'Press E to mug';
    if (!keyPressed('KeyE')) return;
    const w = WEAPONS[P.cur], armed = !w.melee && !w.spray && !w.taser;
    const chance = armed ? 0.92 : P.cur === 'fists' ? 0.6 : 0.8;
    P.h = Math.atan2(best.pos.x - P.pos.x, best.pos.z - P.pos.z);
    if (best.tough && !armed && Math.random() < 0.7) { best.state = 'fight'; best.aggro = true; G.hud.notify('They fight back!', '#ff7070'); }
    else if (Math.random() < chance) {
      best.surrender(2.5);
      const cash = best.money; P.addMoney(cash); best.money = 0;
      G.hud.notify(`Mugged ${fmtMoney(cash)}${cash >= 300 ? ' — a rich one!' : ''}`, '#7dff8a'); G.audio && G.audio.cash();
    } else { best.flee(P.pos); G.hud.notify('They got away!', '#ffb070'); G.audio && G.audio.scream(best.pos); }
    G.wanted.crime('mug', best.pos, best);
  }
  arrest(p) {
    const T = p.offender && CRIME_TYPES[p.offender.type], pay = Math.round((T ? T.pay : 150) * this.mult);
    p.arrestPay = pay; G.crimes.lead(p);
    G.player.addMoney(pay); G.career.arrests++; this.addXP(T ? T.xp : 1);
    G.hud.notify(`${T ? T.name + ' suspect' : 'Suspect'} arrested +${fmtMoney(pay)}`, '#7fb0ff'); G.audio && G.audio.cuffs();
    if (!this.toldEscort) { this.toldEscort = true; G.hud.notify('Walk them to a police car for a bonus, or leave them for pickup', '#cfe0ff'); }
  }
  // cuffing someone who did nothing: they are let go and it goes on your record
  wrongArrest(p) {
    const C = G.career; C.strikes = (C.strikes || 0) + 1; p.char.pose(null); p.state = 'idle'; p.flee(G.player.pos);
    G.audio && G.audio.cuffs();
    if (C.strikes >= 3) this.fire('Too many misconduct warnings'); else G.hud.notify(`They did nothing wrong! Misconduct warning ${C.strikes}/3`, '#ff8080');
  }
  serialize() { return { career: { ...G.career, onDuty: false }, civLook: this.civLook, ownedCars: this.owned, props: this.props, chest: this.chest }; }
}

// ===================== jobs =====================
const RED = 0xff4040, YEL = 0xffd23f, BLUE = 0x4fc3ff;

// --- police callouts ---
const CALLOUTS = [
  {
    title: 'Callout: Fleeing Suspect', job: true, police: true, xp: 2, reward: 600,
    intro: 'A stolen car is fleeing nearby. Stop it, then arrest the driver.',
    start(m) {
      const pp = G.player.worldPos(), s = randomLaneSpot(pp.x, pp.z, 120, 260);
      if (!s) return m.cancel();
      this.car = new Vehicle(pick(['sedan', 'muscle', 'compact']), s.x, s.z, s.h);
      this.car.driver = 'crim'; this.car.ai = new TrafficAI(this.car, s.a, s.b); this.car.ai.cruise = 22; this.car.ai.panic = 1e9; this.car.mission = true;
      G.vehicles.push(this.car);
      this.stage = 0; this.slowT = 0;
      m.objective('Stop the fleeing vehicle.'); m.target(this.car, RED);
    },
    update(m, dt) {
      const pp = G.player.worldPos();
      if (this.stage === 0) {
        const c = this.car, d = c.pos.distanceTo(pp);
        if (c.dead) return m.pass('Suspect died in the wreck', 0.5);
        if (c.ai) c.ai.panic = 1e9;
        this.slowT = d < 25 && c.absSpeed < 2.5 ? this.slowT + dt : 0;
        if (c.health < c.T.hp * 0.55 || this.slowT > 2) {
          c.driver = null; c.ai = null;
          const left = { x: Math.cos(c.h), z: -Math.sin(c.h) };
          this.sus = spawnPed('crim', c.pos.x + left.x * 1.8, c.pos.z + left.z * 1.8, { mission: true, weapon: pick(['fists', 'pistol', 'knife']) });
          this.sus.flee(pp, 999);
          this.stage = 1; m.objective('Arrest the suspect: stun or tackle, then press E.'); m.target(this.sus, RED);
        }
        if (d > 450) return m.fail('The suspect got away.');
      } else {
        if (this.sus.arrested) return m.pass('Suspect in custody');
        if (this.sus.dead) return m.pass('Suspect killed', 0.5);
        if (this.sus.pos.distanceTo(pp) > 300) return m.fail('The suspect got away.');
      }
    },
    cleanup() { if (this.car) this.car.mission = false; if (this.sus) this.sus.mission = false; },
  },
  {
    title: 'Callout: Armed Robbery', job: true, police: true, xp: 3, reward: 900,
    intro: 'Armed robbers are holding up a 24/7 Mart. Neutralize them.',
    start(m) {
      const st = nearestOf(G.world.poi.stores.filter((s) => !s.isle).map((s) => s.pos));
      if (!st || dist(st) > 1200) return m.cancel();
      this.robbers = [];
      for (let k = 0; k < 2 + (Math.random() < 0.5 ? 1 : 0); k++) { const r = spawnPed('crim', st.x + rand(-4, 4), st.z + rand(1, 4), { mission: true, weapon: pick(['pistol', 'smg', 'pistol']) }); r.state = 'idle'; this.robbers.push(r); }
      m.objective('Stop the armed robbery at the 24/7 Mart.'); m.target(st, RED); m.timer(240);
    },
    update(m) {
      if (this.robbers.every((r) => r.dead || r.arrested || r.removed)) return m.pass('Robbery stopped');
      if (m.timeLeft <= 0) return m.fail('The robbers escaped.');
    },
    cleanup() { for (const r of this.robbers || []) r.mission = false; },
  },
  {
    title: 'Callout: Disturbance', job: true, police: true, xp: 1, reward: 350,
    intro: 'A violent drunk is attacking people. Subdue and arrest him.',
    start(m) {
      const pp = G.player.worldPos(), s = jobSpot(pp.x, pp.z, 90, 250);
      if (!s) return m.cancel();
      this.drunk = spawnPed('crim', s.x, s.z, { mission: true, weapon: 'fists', health: 120 }); this.drunk.state = 'idle';
      m.objective('Subdue and arrest the violent drunk (taser or spray, then E).'); m.target(this.drunk, RED);
    },
    update(m) {
      if (this.drunk.arrested) return m.pass('Drunk in custody');
      if (this.drunk.dead) { G.careers.fire('Excessive force on an unarmed suspect'); return m.fail('The suspect died.'); }
    },
    cleanup() { if (this.drunk) this.drunk.mission = false; },
  },
];

// --- gang jobs ---
function rivalSpot() {
  const k = GANGS[G.career.faction].rival, r = GANGS[k].rect, pp = G.player.worldPos();
  let best = null, bd = Infinity;
  for (let t = 0; t < 20; t++) {
    const b = blockRect(randInt(r[0], r[2]), randInt(r[1], r[3]));
    const d = Math.abs(Math.hypot(b.cx - pp.x, b.cz - pp.z) - 400);
    if (d < bd) { bd = d; best = { x: b.x0 + 2, y: 0.2, z: b.cz }; }
  }
  return { gang: k, pos: best };
}
const GANG_JOBS = [
  {
    title: 'Turf War', job: true, xp: 3, reward: 1800,
    intro: 'Hit the rivals on their own turf. Your homies will meet you there.',
    start(m) {
      const { gang, pos } = rivalSpot(); this.pos = pos; this.rivals = []; this.allies = []; this.spawned = false; this.gang = gang;
      m.objective(`Go to ${GANGS[gang].name} turf.`); m.target(pos, RED);
    },
    update(m) {
      if (!this.spawned && dist(this.pos) < 90) {
        this.spawned = true;
        for (let k = 0; k < 6; k++) this.rivals.push(spawnPed('gang', this.pos.x + rand(-3, 3), this.pos.z + rand(-10, 10), { gang: this.gang, mission: true, weapon: pick(['pistol', 'smg', 'bat', 'pistol']) }));
        for (let k = 0; k < 3; k++) this.allies.push(spawnPed('gang', this.pos.x - 30 + rand(-2, 2), this.pos.z + rand(-4, 4), { gang: G.career.faction, mission: true, weapon: 'pistol' }));
        m.objective(`Wipe out the ${GANGS[this.gang].name}.`);
      }
      if (this.spawned && this.rivals.every((r) => r.dead || r.removed)) return m.pass('The block is ours');
    },
    cleanup() { for (const p of [...(this.rivals || []), ...(this.allies || [])]) p.mission = false; },
  },
  {
    title: 'Product Run', job: true, xp: 2, reward: 1300,
    intro: 'Pick up a package and get it to the buyer. Cops might be watching.',
    start(m) {
      const pp = G.player.worldPos(), a = jobSpot(pp.x, pp.z, 150, 400), b = a && jobSpot(a.x, a.z, 450, 800);
      if (!a || !b) return m.cancel();
      this.a = a; this.b = b; this.stage = 0;
      m.objective('Pick up the package.'); m.target(this.a, YEL);
    },
    update(m) {
      if (this.stage === 0 && dist(this.a) < 3) {
        this.stage = 1; if (Math.random() < 0.5) { G.wanted.setMinStars(1); G.hud.notify('A cop saw the handoff!', '#ff7070'); }
        m.objective('Deliver the package to the buyer.'); m.target(this.b, YEL); m.timer(Math.round(dist(this.b) / 14 + 30));
      }
      if (this.stage === 1) { if (m.timeLeft <= 0) return m.fail('The buyer walked.'); if (dist(this.b) < 3.5) return m.pass(); }
    },
  },
  {
    title: 'Protection Money', job: true, xp: 2, reward: 400,
    intro: 'Collect protection money from three local shops.',
    start(m) {
      const pp = G.player.worldPos();
      this.stops = G.world.poi.stores.filter((s) => !s.isle).map((s) => s.pos).sort((a, b) => Math.hypot(a.x - pp.x, a.z - pp.z) - Math.hypot(b.x - pp.x, b.z - pp.z)).slice(0, 3);
      this.i = 0; this.show(m);
    },
    show(m) { m.objective(`Collect from shop ${this.i + 1} / 3 (press E there).`); m.target(this.stops[this.i], YEL); },
    update(m) {
      if (dist(this.stops[this.i]) < 2.5 && !G.player.vehicle) {
        G.prompt = 'Press E to collect';
        if (keyPressed('KeyE')) {
          const cash = Math.round(randInt(150, 300) * G.careers.mult); G.player.addMoney(cash); G.hud.notify(`Collected ${fmtMoney(cash)}`, '#7dff8a'); G.audio && G.audio.cash();
          this.i++; if (this.i >= 3) return m.pass('Everyone paid up'); this.show(m);
        }
      }
    },
  },
];

// --- civilian jobs ---
const TAXI_JOB = {
  title: 'Taxi Shift', job: true, shift: true, reward: 0,
  intro: 'Pick up passengers and drive them where they need to go. Leave the cab to end your shift.',
  start(m) { this.fares = 0; this.earned = 0; this.outT = 0; this.newFare(m); },
  newFare(m) {
    const pp = G.player.worldPos(), s = jobSpot(pp.x, pp.z, 80, 300);
    if (!s) { this.fare = null; return; }
    this.fare = spawnPed('civ', s.x, s.z, { mission: true }); this.fare.state = 'waiting';
    this.stage = 0; m.timerOn = false; G.hud.timer(null);
    m.objective('Pick up the passenger.'); m.target(this.fare, YEL);
  },
  update(m, dt) {
    const v = G.player.vehicle;
    if (!v || v.type !== 'taxi') { this.outT += dt; if (this.outT > 6) return m.finish('SHIFT OVER', `${this.fares} fares · earned ${fmtMoney(this.earned)}`); }
    else this.outT = 0;
    if (!this.fare) return this.newFare(m);
    if (this.stage === 0) {
      if (this.fare.dead || this.fare.removed) return this.newFare(m);
      this.fare.h = Math.atan2(G.player.worldPos().x - this.fare.pos.x, G.player.worldPos().z - this.fare.pos.z);
      if (v && v.pos.distanceTo(this.fare.pos) < 7 && v.absSpeed < 2) {
        this.fare.remove();
        this.dest = jobSpot(v.pos.x, v.pos.z, 300, 900) || { x: 0, y: 0.2, z: 0 };
        this.len = dist(this.dest); this.stage = 1;
        m.objective('Drive the passenger to their destination.'); m.target(this.dest, YEL); m.timer(Math.round(this.len / 12 + 25));
        G.hud.notify('Passenger: "Step on it!"', '#ffd23f');
      }
    } else if (v && dist(this.dest) < 8 && v.absSpeed < 2.5) {
      const tip = m.timeLeft > 0 ? Math.round(this.len * 0.08) : 0, pay = Math.round(40 + this.len * 0.18) + tip;
      G.player.addMoney(pay); this.earned += pay; this.fares++;
      G.hud.notify(`Fare +${fmtMoney(pay)}${tip ? ` (tip ${fmtMoney(tip)})` : ''}`, '#7dff8a'); G.audio && G.audio.cash();
      this.newFare(m);
    }
  },
  cleanup() { if (this.fare && !this.fare.removed) this.fare.mission = false; },
};
const DELIVERY_JOB = {
  title: 'Food Delivery', job: true, reward: 150,
  intro: 'Deliver three orders while the food is still hot. Any vehicle will do.',
  start(m) { this.n = 0; this.stage = -1; m.objective('Get a vehicle.'); },
  next(m) {
    const pp = G.player.worldPos(), s = jobSpot(pp.x, pp.z, 250, 650);
    this.dest = s || { x: 0, y: 0.2, z: 0 };
    m.objective(`Deliver order ${this.n + 1} / 3.`); m.target(this.dest, YEL); m.timer(Math.round(dist(this.dest) / 11 + 20));
  },
  update(m) {
    if (this.stage === -1) { if (G.player.vehicle) { this.stage = 0; this.next(m); } return; }
    if (m.timeLeft <= 0) return m.fail('The food went cold.');
    if (dist(this.dest) < 6) {
      const pay = randInt(60, 110) + Math.round(m.timeLeft * 1.5);
      G.player.addMoney(pay); G.hud.notify(`Delivered +${fmtMoney(pay)}`, '#7dff8a'); G.audio && G.audio.cash();
      this.n++; if (this.n >= 3) return m.pass('Five-star rating!'); this.next(m);
    }
  },
};
