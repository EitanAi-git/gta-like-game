// God mode: switched on in the main menu, then every cheat can be switched on and off in game (K or CHEATS).
// What you owned before is remembered, and comes back when god mode is switched off.
import { G, cheat } from './state.js';
import { TYPES, makeVehicle } from './vehicle.js';
import { BOAT_PRICES, makeBoat, nearestSite, travel } from './boats.js';
import { CAR_PRICES, clearSpot } from './careers.js';
import { WEAPONS } from './combat.js';
import { SITES, ISLANDS, TOWNS } from './land.js';
import { groundHeight, updateWorld, GANGS } from './world.js';

const MONEY = 999999999;
// key: [name, what it does, on when god mode starts]
const CHEATS = {
  money: ['ENDLESS MONEY', 'Buy anything, it never runs out', true],
  inv: ['INVINCIBLE', 'No damage, no knockdowns, no arrest', true],
  ammo: ['ENDLESS AMMO', 'Never reload', true],
  cops: ['NO WANTED LEVEL', 'The police ignore everything you do', true],
  car: ['UNBREAKABLE VEHICLES', 'Your car or boat takes no damage and never floods', true],
  run: ['SUPER SPEED', 'Run and swim 2.5x faster', true],
  jump: ['SUPER JUMP', 'Jump over houses', true],
  rank: ['TOP RANK', 'Highest rank and pay in the police or a gang', true],
  onehit: ['ONE-HIT KILLS', 'Every hit takes out people, and wrecks cars', false],
  boom: ['EXPLOSIVE BULLETS', 'Every shot explodes', false],
  turbo: ['TURBO', 'Cars and boats are much faster', false],
  fly: ['FLY', 'Fly where you look, through walls too. SPACE goes up', false],
  moon: ['MOON GRAVITY', 'Float down slowly after a jump', false],
  slow: ['SLOW MOTION', 'Everything runs at a third of the speed', false],
  clock: ['STOP THE CLOCK', 'The time of day stands still', false],
};
const copy = (o) => JSON.parse(JSON.stringify(o));

export function giveEverything() {
  const P = G.player, C = G.careers, poi = G.world.poi;
  for (const id in P.inv) { P.inv[id].owned = true; const w = WEAPONS[id]; if (w.mag) { P.inv[id].clip = w.mag; P.inv[id].ammo = Math.max(P.inv[id].ammo, 999); } else if (w.spray) P.inv[id].ammo = 999; }
  for (const type of [...Object.keys(CAR_PRICES), ...Object.keys(BOAT_PRICES)]) if (!C.owned.some((c) => c.type === type)) C.owned.push({ type, color: type === 'super' ? 0xd01818 : 0xe8e8e8, id: 'god_' + type });
  for (const p of poi.properties) if (!C.props.includes(p.name)) C.props.push(p.name);
  for (const b of poi.businesses) if (!G.hustles.biz[b.name]) G.hustles.biz[b.name] = { safe: 0 };
}
export function setGod(on) {
  const P = G.player, C = G.careers, g = G.god;
  if (on === g.on) return;
  if (on) {
    g.before = copy({ money: P.money, inv: P.inv, cur: P.cur, owned: C.owned, props: C.props, biz: G.hustles.biz });
    g.on = true; g.opts = {}; for (const k in CHEATS) g.opts[k] = CHEATS[k][2];
    giveEverything(); P.money = MONEY;
  } else {
    const b = g.before; g.on = false; g.opts = {}; g.before = null;
    if (b) { P.money = b.money; for (const k in b.inv) Object.assign(P.inv[k], b.inv[k]); P.cur = b.cur; C.owned = b.owned; C.props = b.props; G.hustles.biz = b.biz; }
  }
  G.onResize && G.onResize(); // the CHEATS touch button comes and goes
  G.save && G.save();
}

export function updateGod() {
  const P = G.player; if (!G.god.on) return;
  if (cheat('money')) P.money = MONEY;
  if (cheat('inv') && !P.dead) { P.health = 100; P.armor = 100; P.stunT = 0; }
  if (cheat('ammo')) for (const id in P.inv) { const w = WEAPONS[id], i = P.inv[id]; if (!i.owned) continue; if (w.mag) { i.clip = w.mag; i.ammo = Math.max(i.ammo, 999); } else if (w.spray) i.ammo = 999; }
  if (cheat('cops') && (G.wanted.stars || G.wanted.heat || G.wanted.reports.length)) G.wanted.clear();
  const v = P.vehicle;
  if (v && cheat('car') && !v.dead) { v.health = v.T.hp; v.burning = false; v.flooded = false; v.floodT = 0; }
}

// ---------- the cheats menu ----------
const menu = (title, build) => G.hud.openMenu(() => ({ title, color: '#ffd23f', ...build() }));
const note = (t) => G.hud.notify(t, '#ffd23f');
const back = { label: '← ALL CHEATS', button: 'BACK', action: () => cheatMenu() };
const go = (label, desc, fn) => ({ label, desc, button: 'OPEN', action: fn });

function toggle(k) {
  const g = G.god, on = (g.opts[k] = !g.opts[k]);
  if (k === 'money' && !on && g.before) G.player.money = g.before.money;
  if (k === 'fly' && on && G.player.vehicle) G.player.exitVehicle(true);
}
export function cheatMenu() {
  if (!G.god.on) return;
  menu('CHEATS', () => ({
    subtitle: 'God mode is on. Switch it off in the main menu.',
    items: [
      go('SPAWN A VEHICLE', 'Any car or boat, right now', vehicleMenu),
      go('TELEPORT', 'Your waypoint, towns, islands, shops', teleportMenu),
      go('POLICE & JOBS', 'Set your stars, switch sides, win the current mission', policeMenu),
      go('TIME OF DAY', 'Morning, noon, sunset or night', timeMenu),
      { label: 'GIVE ME EVERYTHING', desc: 'All weapons, vehicles, homes and businesses', button: 'GIVE', action: () => { giveEverything(); note('You own everything'); } },
      { label: 'FIX & HEAL', desc: 'Full health and armor, and repair your vehicle', button: 'FIX', action: () => { const P = G.player, v = P.vehicle; P.health = P.armor = 100; if (v && !v.dead) { v.health = v.T.hp; v.burning = v.flooded = false; } note('Good as new'); } },
      ...Object.keys(CHEATS).map((k) => ({ label: CHEATS[k][0], desc: CHEATS[k][1], button: cheat(k) ? 'ON' : 'OFF', off: !cheat(k), action: () => toggle(k) })),
    ],
  }));
}
function vehicleMenu() {
  menu('SPAWN A VEHICLE', () => ({ subtitle: 'You get straight in. Boats take you to the nearest dock.', items: [back, ...Object.keys(TYPES).map((t) => ({ label: TYPES[t].name.toUpperCase(), desc: `${Math.round(TYPES[t].maxSpeed * 3.6)} km/h${TYPES[t].boat ? ' · boat' : TYPES[t].police ? ' · police' : ''}`, button: 'SPAWN', action: () => spawn(t) }))] }));
}
export function spawn(type) {
  const P = G.player, T = TYPES[type], pp = P.worldPos();
  let v = null;
  if (T.boat) {
    const s = nearestSite(pp), b = s.free(T.wid);
    if (P.vehicle) P.exitVehicle(true);
    v = makeBoat(type, b.x, b.z, b.h);
  } else {
    const s = clearSpot(pp.x, pp.z, T.len / 2 + 0.4, 0, 90);
    if (!s) return note('No room here for a car');
    if (P.vehicle) P.exitVehicle(true);
    v = makeVehicle(type, s.x, s.z, P.h); G.vehicles.push(v);
  }
  v.parked = false; v.driver = 'player'; P.vehicle = v; P.pos.copy(v.pos); P.char.root.visible = !!T.boat;
  G.cam.yaw = v.h; G.god.opts.fly = false;
  view(v.pos); G.hud.closeMenu(); G.hud.showCarName(T.name);
}
function view(p) { // load the world around the new place before the next frame
  const f = { x: Math.sin(G.cam.yaw), z: Math.cos(G.cam.yaw) };
  G.camera.position.set(p.x - f.x * 5, p.y + 3, p.z - f.z * 5); updateWorld(G.camera.position, G.camera.far, true);
}
export function teleport(x, z, name) {
  const P = G.player, v = P.vehicle && !P.vehicle.T.boat ? P.vehicle : null;
  if (P.vehicle && !v) P.exitVehicle(true);
  const s = clearSpot(x, z, v ? v.T.len / 2 + 0.4 : 0.6, 0, 120) || { x, z }, y = groundHeight(s.x, s.z);
  if (v) { v.pos.set(s.x, y, s.z); v.vx = v.vz = 0; }
  P.pos.set(s.x, y, s.z); P.vx = P.vz = P.vy = 0;
  view(P.pos); G.hud.closeMenu(); note(`Teleported to ${name}`);
}
function teleportMenu() {
  menu('TELEPORT', () => {
    const poi = G.world.poi, w = G.waypoint, t = G.gps && G.gps.pos, at = (label, p) => ({ label: label.toUpperCase(), desc: '', button: 'GO', action: () => teleport(p.x, p.z, label) });
    return { subtitle: 'Your car comes along', items: [back,
      { label: 'MY WAYPOINT', desc: w ? 'The purple marker on your map' : 'Set one on the map first', button: 'GO', disabled: !w, action: () => { G.waypoint = null; teleport(w.x, w.z, 'your waypoint'); } },
      { label: 'CURRENT OBJECTIVE', desc: t ? 'Where your job wants you' : 'No job right now', button: 'GO', disabled: !t, action: () => teleport(t.x, t.z, 'your objective') },
      at('The Den', poi.safehouse), at(poi.banks[0].name, poi.banks[0].pos), at('Diamond Exchange', poi.jewelry), at('Car dealer', poi.dealer.pos), at('Lucky 7 Casino', poi.casino), at('Police HQ', poi.police[0].pos),
      ...poi.properties.filter((p) => !p.starter).map((p) => at(p.name, p.pos)),
      ...SITES.map((s) => ({ label: s.name.toUpperCase(), desc: s.isle ? 'Island' : 'Harbor', button: 'GO', action: () => { if (G.player.vehicle) G.player.exitVehicle(true); G.hud.closeMenu(); travel(s, true); } })),
      ...ISLANDS.filter((s) => !s.dock).map((s) => ({ ...at(s.name, s), desc: 'Island without a dock' })),
      ...TOWNS.map((q) => ({ ...at(q.name, { x: q.cx, z: q.cz }), desc: 'Town' })),
    ] };
  });
}
function policeMenu() {
  menu('POLICE & JOBS', () => {
    const C = G.careers, m = G.missions, join = (label, k, fn) => ({ label, desc: G.career.faction === k ? 'You are in' : 'No questions asked', button: 'JOIN', disabled: G.career.faction === k, action: () => { if (G.career.onDuty) C.setDuty(false); G.wanted.clear(); G.hud.closeMenu(); fn(); } });
    return { subtitle: `Wanted level: ${G.wanted.stars} of 5`, items: [back,
      ...[0, 1, 2, 3, 4, 5].map((n) => ({ label: n ? `${n} STAR${n > 1 ? 'S' : ''}` : 'NO STARS', desc: n ? 'Turns the NO WANTED LEVEL cheat off' : 'Lose the police', button: 'SET', disabled: G.wanted.stars === n, action: () => { G.wanted.clear(); if (n) { G.god.opts.cops = false; G.wanted.setMinStars(n); } } })),
      { label: 'WIN CURRENT MISSION', desc: m.active ? m.active.title : 'No mission or job right now', button: 'WIN', disabled: !m.active, action: () => { G.hud.closeMenu(); m.pass(); } },
      join('JOIN THE POLICE', 'police', () => C.joinPolice()), ...Object.keys(GANGS).map((k) => join(`JOIN THE ${GANGS[k].name.toUpperCase()}`, k, () => C.joinGang(k))),
    ] };
  });
}
function timeMenu() {
  menu('TIME OF DAY', () => ({ subtitle: 'STOP THE CLOCK keeps it there', items: [back, ...[['MORNING', 8], ['NOON', 12.5], ['SUNSET', 18.6], ['NIGHT', 23]].map(([label, h]) => ({ label, desc: `${Math.floor(h)}:${h % 1 ? '30' : '00'}`, button: 'SET', action: () => { G.tod = h; G.hud.closeMenu(); } }))] }));
}
