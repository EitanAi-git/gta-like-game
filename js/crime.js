// Crimes committed by NPCs: muggings, fights, car thefts, store robberies and shootings.
// Officers on foot respond on their own; a player on police duty gets the call and can make the arrest.
// Each incident is plain data plus ids (see snapshot), so it can later be shared between players.
import { G } from './state.js';
import { key, keyPressed } from './input.js';
import { Marker } from './missions.js';
import { TrafficAI } from './vehicle.js';
import { spawnPed, randomSidewalkSpot, scareNear, NPC_DMG } from './peds.js';
import { npcShootPed } from './combat.js';
import { lineOfSight, inCity } from './world.js';
import { fmtMoney, pick, rand } from './util.js';
import * as THREE from 'three';

export const CRIME_TYPES = {
  fight: { name: 'Street fight', pay: 100, xp: 1, w: 3 },
  mugging: { name: 'Mugging', pay: 200, xp: 1, w: 4 },
  carTheft: { name: 'Car theft', pay: 350, xp: 2, w: 2 },
  storeRobbery: { name: 'Store robbery', pay: 400, xp: 2, w: 2 },
  shooting: { name: 'Shooting', pay: 600, xp: 3, w: 1, lethal: true },
};
const MAX = 2;
const onDuty = () => G.career.faction === 'police' && G.career.onDuty;
const alive = (p) => p && !p.dead && !p.removed;
const free = (p) => alive(p) && !p.net && p.kind === 'civ' && !p.mission && !p.offender && p.state === 'walk';

export class Crimes {
  constructor() { this.list = []; this.nextT = rand(25, 45); this.nextId = 1; this.escort = null; this.cuffT = 0; this.log = []; }
  // what another player's game would need to know
  snapshot() { return this.list.map((c) => ({ id: c.id, type: c.type, stage: c.stage, age: +c.age.toFixed(1), suspect: c.suspect ? c.suspect.id : null, victim: c.victim ? c.victim.id : null, x: Math.round(c.pos.x), z: Math.round(c.pos.z) })); }

  // ---------- starting a crime ----------
  start(type) {
    const pp = G.player.worldPos(), near = (p, a, b) => { const d = Math.hypot(p.pos.x - pp.x, p.pos.z - pp.z); return d > a && d < b; };
    const civs = G.peds.filter((p) => free(p) && near(p, 12, 75));
    const c = { id: this.nextId, type, stage: 'approach', age: 0, t: 0, pos: { x: 0, z: 0 }, suspect: null, victim: null, officers: [], helpT: rand(4, 9) + (onDuty() ? 18 : 0) };
    const offender = (p, weapon) => { p.kind = 'crim'; p.offender = c; p.weapon = weapon; p.acc = 0.3; p.passive = !CRIME_TYPES[type].lethal; p.state = 'scripted'; c.suspect = p; };
    if (type === 'storeRobbery') {
      const st = G.world.poi.stores.filter((s) => { const d = Math.hypot(s.pos.x - pp.x, s.pos.z - pp.z); return d > 25 && d < 260; }).sort(() => Math.random() - 0.5)[0];
      if (!st) return null;
      const at = st.counter || st.pos;
      c.store = st; offender(spawnPed('civ', at.x, at.z), pick(['pistol', 'knife'])); c.suspect.char.setWeapon(c.suspect.weapon); c.stage = 'act'; c.t = rand(9, 14);
    } else {
      if (!civs.length) return null;
      const s = pick(civs);
      if (type === 'carTheft') {
        let best = null, bd = 45;
        for (const v of G.vehicles) if (v.driver === 'npc' && v.ai && !v.mission && !v.armored && !v.T.boat && v.pos.distanceTo(pp) > 12) { const d = v.pos.distanceTo(s.pos); if (d < bd) { bd = d; best = v; } }
        if (!best) return null;
        c.car = best; best.ai.cruise = 0; offender(s, pick(['pistol', 'fists'])); s.char.setWeapon(s.weapon);
      } else {
        let best = null, bd = 30;
        for (const v of G.peds) if (v !== s && free(v)) { const d = v.pos.distanceTo(s.pos); if (d < bd) { bd = d; best = v; } }
        if (!best) return null;
        c.victim = best; offender(s, type === 'shooting' ? 'pistol' : type === 'fight' ? 'fists' : pick(['knife', 'pistol', 'fists']));
      }
    }
    this.nextId++; this.list.push(c); this.where(c);
    return c;
  }
  where(c) { const p = c.car && c.inCar ? c.car.pos : c.suspect.pos; c.pos.x = p.x; c.pos.z = p.z; }
  // the crime becomes known once it actually happens
  report(c) {
    if (c.reported) return; c.reported = true;
    if (!onDuty()) return;
    const d = Math.round(Math.hypot(c.pos.x - G.player.worldPos().x, c.pos.z - G.player.worldPos().z));
    G.hud.notify(`Dispatch: ${CRIME_TYPES[c.type].name.toLowerCase()} in progress, ${d} m away`, '#7fb0ff'); G.audio && G.audio.radio && G.audio.radio();
    this.mark(c);
  }
  mark(c) {
    if (c.marker) c.marker.remove();
    const f = c.inCar ? c.car : c.suspect;
    c.marker = new Marker(f.pos, 0xff4040, { icon: '!', radius: 0.6, height: 0.01, follow: f, label: CRIME_TYPES[c.type].name });
    c.marker.g.children[0].visible = false;
  }
  end(c, why) {
    if (c.over) return; c.over = why;
    if (c.marker) { c.marker.remove(); c.marker = null; }
    if (c.reported && onDuty() && why === 'escaped') G.hud.notify('The suspect got away', '#ffb070');
    if (c.car) { c.car.mission = false; if (c.car.driver === 'npc' && c.car.ai) c.car.ai.cruise = 12; }
    for (const o of c.officers) if (alive(o)) o.state = o.target && o.target !== 'player' && alive(o.target) ? 'combat' : 'leave';
    this.log.push({ type: c.type, why }); if (this.log.length > 20) this.log.shift();
  }

  // ---------- per frame ----------
  update(dt) {
    const P = G.player;
    this.nextT -= dt;
    if (this.nextT <= 0) {
      this.nextT = onDuty() ? rand(18, 34) : rand(40, 80);
      if (this.list.length < MAX && !P.dead && !G.missions.active && G.wanted.stars === 0 && inCity(P.worldPos().x, P.worldPos().z)) {
        let tot = 0; for (const k in CRIME_TYPES) tot += CRIME_TYPES[k].w;
        for (let tries = 0; tries < 4; tries++) {
          let r = Math.random() * tot, type = 'mugging';
          for (const k in CRIME_TYPES) if ((r -= CRIME_TYPES[k].w) < 0) { type = k; break; }
          if (this.start(type)) break;
        }
      }
    }
    for (const c of this.list) { c.age += dt; this.step(c, dt); }
    if (this.list.some((c) => c.over)) this.list = this.list.filter((c) => !c.over);
    this.police(dt);
  }
  step(c, dt) {
    const s = c.suspect, v = c.victim, pp = G.player.worldPos();
    if (s.arrested || s.cuffed) return this.end(c, 'arrested');
    if (s.dead) return this.end(c, 'dead');
    if (!c.inCar && s.removed) return this.end(c, 'escaped');
    this.where(c);
    const far = Math.hypot(c.pos.x - pp.x, c.pos.z - pp.z);
    if (far > (onDuty() ? 330 : 170) || c.age > 240) { if (alive(s) && !c.inCar) s.remove(); return this.end(c, 'escaped'); }
    if (c.stage !== 'flee' && !c.inCar && s.state !== 'scripted') c.stage = 'flee'; // interrupted by gunfire, a taser, a car...
    if (c.stage === 'approach') {
      c.t += dt;
      const goal = c.car || v;
      if (c.car && c.car.ai) c.car.ai.cruise = 0; // the driver stops for them
      if (c.t > 25 || (c.car ? c.car.removed || c.car.driver !== 'npc' : !alive(v))) return this.flee(c);
      const reach = c.car ? c.car.T.wid / 2 + 1.1 : c.type === 'shooting' ? 9 : 1.3;
      const d = s.moveToward(goal.pos.x, goal.pos.z, c.car ? 6 : 3.4, dt, goal.pos.y);
      if (d < reach + (c.car ? 1.2 : 0)) {
        s.speed = 0; s.h = Math.atan2(goal.pos.x - s.pos.x, goal.pos.z - s.pos.z); s.char.setWeapon(s.weapon);
        if (c.car) { this.stealCar(c); return; }
        c.stage = 'act'; c.t = c.type === 'mugging' ? 3 : c.type === 'fight' ? 9 : 6; c.hitT = 0.3;
        if (c.type === 'mugging') v.surrender(4);
        this.report(c);
      }
    } else if (c.stage === 'act') {
      c.t -= dt; s.speed = 0;
      if (c.type === 'storeRobbery') { if (!c.reported) { this.report(c); if (far < 45) scareNear(s.pos, 14); } if (c.t <= 0) { s.money += 400; this.flee(c); } return; }
      if (!alive(v)) return this.flee(c);
      const d = Math.hypot(v.pos.x - s.pos.x, v.pos.z - s.pos.z);
      s.h = Math.atan2(v.pos.x - s.pos.x, v.pos.z - s.pos.z);
      c.hitT -= dt;
      if (c.type === 'fight') {
        if (d > 1.3) s.moveToward(v.pos.x, v.pos.z, 4.6, dt);
        else {
          if (v.state !== 'scripted' && v.state !== 'flee' && v.state !== 'ragdoll') { v.state = 'scripted'; v.speed = 0; }
          v.h = Math.atan2(s.pos.x - v.pos.x, s.pos.z - v.pos.z);
          if (c.hitT <= 0) { c.hitT = 0.8; s.char.punch(); if (Math.random() < 0.5) v.char.punch(); G.audio && G.audio.punch(v.pos); v.takeDamage(6, 'npc'); if (alive(v) && c.t > 2) v.state = 'scripted'; }
        }
      } else if (c.type === 'shooting' && c.hitT <= 0) {
        c.hitT = rand(0.7, 1.2);
        if (lineOfSight(s.pos.x, s.pos.y + 1.5, s.pos.z, v.pos.x, v.pos.y + 1.2, v.pos.z)) npcShootPed(new THREE.Vector3(s.pos.x + Math.sin(s.h) * 0.6, s.pos.y + 1.45, s.pos.z + Math.cos(s.h) * 0.6), v, 0.35, NPC_DMG.pistol, 'pistol');
        scareNear(s.pos, 40);
      }
      if (c.t <= 0) {
        if (c.type === 'mugging') { s.money += v.money; v.money = 0; v.flee(s.pos); }
        else if (alive(v) && v.state === 'scripted') v.flee(s.pos);
        this.flee(c);
      }
    } else if (c.inCar) this.driveAway(c, dt);
    this.officers(c, dt);
  }
  flee(c) {
    const s = c.suspect; c.stage = 'flee';
    if (c.victim && alive(c.victim) && c.victim.state === 'scripted') c.victim.flee(s.pos);
    if (!alive(s) || s.cuffed) return;
    if (s.state === 'scripted' || s.state === 'idle') { if (CRIME_TYPES[c.type].lethal) { s.state = 'combat'; } else { s.state = 'flee'; s.stateT = 999; s.fleeFrom = G.player.worldPos().clone(); } }
    this.report(c);
  }
  stealCar(c) {
    const v = c.car, s = c.suspect, l = { x: Math.cos(v.h), z: -Math.sin(v.h) };
    const d = spawnPed('civ', v.pos.x + l.x * (v.T.wid / 2 + 0.8), v.pos.z + l.z * (v.T.wid / 2 + 0.8)); d.flee(v.pos);
    v.driver = 'crim'; v.mission = true; v.ai = new TrafficAI(v, v.ai.a, v.ai.b); v.ai.cruise = 19;
    c.inCar = true; c.stage = 'drive'; c.slowT = 0; s.remove(); s.removed = true;
    this.report(c); if (c.marker) this.mark(c);
  }
  driveAway(c, dt) {
    const v = c.car, P = G.player, d = v.pos.distanceTo(P.worldPos());
    if (v.dead || v.removed) return this.end(c, v.dead ? 'dead' : 'escaped');
    c.slowT = d < 25 && onDuty() && v.absSpeed < 2.5 ? c.slowT + dt : 0;
    if (v.health > v.T.hp * 0.6 && c.slowT < 2) return;
    // bail out and run
    v.driver = null; v.ai = null; v.mission = false; c.inCar = false; c.stage = 'flee';
    const l = { x: Math.cos(v.h), z: -Math.sin(v.h) }, old = c.suspect;
    const s = spawnPed('crim', v.pos.x + l.x * (v.T.wid / 2 + 0.8), v.pos.z + l.z * (v.T.wid / 2 + 0.8), { weapon: old.weapon });
    s.offender = c; s.passive = true; c.suspect = s; s.flee(P.worldPos(), 999);
    if (c.marker) this.mark(c);
  }

  // ---------- officers on patrol ----------
  officers(c, dt) {
    const s = c.suspect;
    if (!c.reported || c.inCar || c.over) return;
    c.helpT -= dt;
    if (c.helpT <= 0 && !c.sent) {
      c.sent = true;
      let spot = null; // come from somewhere with a clear way to the suspect
      for (let k = 0; k < 12; k++) { const q = randomSidewalkSpot(c.pos.x, c.pos.z, 22, 60); if (!q) continue; if (!spot) spot = q; if (lineOfSight(q.x, 1.4, q.z, c.pos.x, 1.4, c.pos.z)) { spot = q; break; } }
      if (spot) for (let k = 0; k < 2; k++) { const o = spawnPed('cop', spot.x + k * 1.2, spot.z); o.state = 'scripted'; o.unit = c.id; c.officers.push(o); }
    }
    const lethal = CRIME_TYPES[c.type].lethal || s.aggro;
    for (const o of c.officers) {
      if (!alive(o) || o.state === 'ragdoll' || o.state === 'getup' || o.state === 'stunned' || G.wanted.stars > 0) continue;
      if (lethal && !s.subdued) { if (o.state === 'scripted') { o.state = 'combat'; o.target = s; } continue; }
      if (o.state !== 'scripted') { if (o.target === s || !o.target || !alive(o.target)) o.state = 'scripted'; else continue; }
      const d = o.moveToward(s.pos.x, s.pos.z, 8.2, dt, s.pos.y);
      if (d < 1.4) { // cuffed by an officer, who walks them away
        this.cuff(s); s.escortBy = o; o.state = 'leave'; o.escorting = s;
        if (c.marker) G.hud.notify('Another officer caught the suspect', '#7fb0ff');
        return;
      }
    }
  }
  cuff(p) { p.cuffed = true; p.arrested = true; p.passive = true; p.target = null; p.aggro = false; p.state = 'cuffed'; p.speed = 0; p.char.body.rotation.z = 0; p.char.setDead(false); p.char.setWeapon(null); p.char.pose('cuffed'); }

  // ---------- the player as police ----------
  police(dt) {
    const P = G.player, pp = P.pos;
    if (this.escort && (!alive(this.escort) || P.dead || !onDuty())) { if (alive(this.escort)) this.pickup(this.escort); this.escort = null; }
    if (!onDuty() || P.dead) return;
    const e = this.escort;
    if (e) {
      if (P.vehicle || Math.hypot(e.pos.x - pp.x, e.pos.z - pp.z) > 22 || (this.escortT -= dt) <= 0) { this.escort = null; this.pickup(e); return; }
      if (!G.prompt) {
        const car = G.vehicles.find((v) => v.isPolice && !v.T.boat && !v.dead && !v.removed && v.absSpeed < 2 && Math.hypot(v.pos.x - e.pos.x, v.pos.z - e.pos.z) < 5);
        if (car) {
          G.prompt = 'Press E to put the suspect in the police car';
          if (keyPressed('KeyE')) {
            const bonus = Math.round((e.arrestPay || 150) * 0.5); P.addMoney(bonus); G.careers.addXP(1); this.escort = null; e.remove();
            G.hud.notify(`Suspect secured +${fmtMoney(bonus)}`, '#7fb0ff'); G.audio && G.audio.door();
          }
        }
      }
      return;
    }
    if (P.vehicle || G.prompt) return;
    // tackle someone who is committing a crime or running from one
    let best = null, bd = 2.1;
    for (const p of G.peds) if (alive(p) && !p.net && p.offender && !p.cuffed && !p.subdued && p.state !== 'ragdoll') { const d = p.pos.distanceTo(pp); if (d < bd) { bd = d; best = p; } }
    if (best) {
      G.prompt = 'Press E to tackle the suspect';
      if (keyPressed('KeyE')) {
        P.h = Math.atan2(best.pos.x - pp.x, best.pos.z - pp.z); P.char.punch();
        if (Math.random() < 0.75) { best.takeDamage(4, 'npc', null, { fling: new THREE.Vector3(Math.sin(P.h) * 3, 2, Math.cos(P.h) * 3) }); G.audio && G.audio.thud(best.pos); } else G.hud.notify('They slipped away!', '#ffb070');
      }
    }
  }
  // Called by careers.js when the player holds E on someone who can't resist. Returns true once cuffed.
  holdCuff(p, dt, guilty) {
    if (this.cuffP !== p) { this.cuffP = p; this.cuffT = 0; }
    G.prompt = guilty ? 'Hold E to cuff' : 'Hold E to cuff (no crime seen!)';
    if (!key('KeyE')) { this.cuffT = 0; return false; }
    this.cuffT += dt; G.hold = { label: 'CUFFING', t: this.cuffT / 1.1 };
    p.stateT = Math.max(p.stateT, 0.6); // they stay down while you do it
    if (this.cuffT < 1.1) return false;
    this.cuffT = 0; this.cuffP = null;
    return true;
  }
  lead(p) { this.cuff(p); this.escort = p; this.escortT = 40; }
  // a patrol comes to collect a suspect who was left behind
  pickup(p) { p.leaveT = 6; }
}
