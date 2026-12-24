// Multiplayer (beta): 2 to 6 players, browser to browser, no game server.
// Every player connects to the host, who passes messages on. Each player's game runs the people and cars it
// created and shares the ones near other players; the others see them as copies ("puppets", with .net set).
// Hits on a puppet are sent to the game that runs it. Messages from others are never trusted: all values are checked.
import * as THREE from 'three';
import { VERSION, G } from './state.js';
import { clamp, wrapAngle, lerp } from './util.js';
import { Link, unpack } from './rtc.js';
import { Room, knock } from './room.js';
import { Ped, scareNear } from './peds.js';
import { TYPES, makeVehicle, TrafficAI } from './vehicle.js';
import { seatChar } from './boats.js';
import { Character } from './character.js';
import { WEAPONS, WEAPON_ORDER, explosion, tracer, muzzleFlash, fireRocket, crime } from './combat.js';
import { spawnPickup } from './pickups.js';
import { clearSpot } from './careers.js';
import { lineOfSight, groundHeight, updateWorld, GANGS, SEA } from './world.js';

export const MAX_PLAYERS = 6;
const COLORS = ['#ffd23f', '#5ec8ff', '#7dff8a', '#ff8f6b', '#d59bff', '#ff9ecb'];
const PED_RANGE = 135, CAR_RANGE = 270, BOAT_RANGE = 480, PLAYER_DELAY = 0.1, NPC_DELAY = 0.18, STALE = 1.6;
const KINDS = ['civ', 'cop', 'swat', 'guard', 'gang', 'target', 'crim'];
const GIVE_STATES = ['walk', 'hang', 'idle', 'flee', 'handsup', 'stunned']; // people who can change hands
const DRIVERS = [null, 'npc', 'cop'];
const now = () => performance.now() / 1000;
const r2 = (v) => Math.round(v * 100) / 100, r1 = (v) => Math.round(v * 10) / 10;
const num = (v, a = -1e5, b = 1e5) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, a, b) : clamp(0, a, b));
const int = (v, a, b) => Math.round(num(v, a, b));
const text = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f]/g, '').trim().slice(0, n);
export const cleanName = (s) => text(s, 14) || 'Player';
const far = (a, x, z) => Math.hypot(a.x - x, a.z - z);
function cleanLook(l) {
  const out = {}; if (!l || typeof l !== 'object') return { shirt: 0xf3f3f3 };
  for (const k of ['skin', 'shirt', 'pants', 'hair', 'shoes', 'cap', 'vest']) if (Number.isInteger(l[k]) && l[k] >= 0 && l[k] <= 0xffffff) out[k] = l[k];
  if (l.sleeve) out.sleeve = true;
  return out;
}

// ---------- smooth movement between the positions that arrive ----------
class Track {
  constructor() { this.b = []; }
  push(t, x, y, z, h, sp) {
    const l = this.b[this.b.length - 1]; if (l && t <= l.t) return;
    if (l && Math.hypot(x - l.x, z - l.z) > 25 + 90 * (t - l.t)) this.b.length = 0; // teleported
    this.b.push({ t, x, y, z, h, sp }); if (this.b.length > 10) this.b.shift();
  }
  at(t, o) {
    const b = this.b, n = b.length; if (!n) return false;
    let i = n - 1; while (i > 0 && b[i].t > t) i--;
    const p = b[i], q = b[i + 1];
    if (q) { const k = clamp((t - p.t) / (q.t - p.t), 0, 1); o.x = lerp(p.x, q.x, k); o.y = lerp(p.y, q.y, k); o.z = lerp(p.z, q.z, k); o.h = p.h + wrapAngle(q.h - p.h) * k; o.sp = lerp(p.sp, q.sp, k); return true; }
    const e = n > 1 ? clamp(t - p.t, 0, 0.25) : 0, w = b[n - 2], d = w ? p.t - w.t : 1; // late: carry on the same way for a moment
    o.x = p.x + (w ? ((p.x - w.x) / d) * e : 0); o.y = p.y; o.z = p.z + (w ? ((p.z - w.z) / d) * e : 0); o.h = p.h + (w ? (wrapAngle(p.h - w.h) / d) * e : 0); o.sp = t - p.t > 0.6 ? 0 : p.sp;
    return true;
  }
}
const S = {};

// Names are page text, not 3D, so they stay sharp at any graphics setting.
function nameTag(name, color) {
  const d = document.createElement('div'); d.className = 'nameTag'; d.textContent = name; d.style.color = color; d.style.display = 'none';
  document.getElementById('hud').prepend(d); return d;
}
const _n = new THREE.Vector3();

// Another player: a character in G.peds (so shots, traffic and cops notice them) that follows what they send.
class Peer {
  constructor(id, name, look) {
    this.id = id; this.name = cleanName(name); this.color = COLORS[id % COLORS.length];
    this.track = new Track(); this.off = null; this.seen = now(); this.ents = new Map(); this.defs = new Map();
    this.flags = 0; this.cur = 'fists'; this.ride = null; this.health = 100; this.ping = null; this.known = false;
    this.ped = new Ped('civ', 0, 0, { look: cleanLook(look), health: 1e9 }); this.setup();
    this.tag = nameTag(this.name, this.color);
  }
  setup() { const p = this.ped; p.kind = 'mp'; p.state = 'net'; p.money = 0; p.tough = false; p.net = this; p.isPlayer = true; p.char.root.visible = false; p.removed = false; }
  setLook(l) { G.scene.remove(this.ped.char.root); this.ped.char = new Character(cleanLook(l)); }
  get pos() { return this.ped.pos; }
  get away() { return now() - this.seen > 4; }
  clock(t) { // their clock compared to ours; the smallest gap seen is the most accurate
    const o = now() - t; if (this.off === null || o < this.off || o > this.off + 3) this.off = o; else this.off += (o - this.off) * 0.002; this.seen = now();
  }
  time(delay) { return now() - this.off - delay; }
  update(dt) {
    const p = this.ped, c = p.char, r = c.root; if (this.off === null) return;
    const v = this.ride; if (v && v.removed) this.ride = null;
    if (this.track.at(this.time(PLAYER_DELAY), S)) { p.pos.set(S.x, S.y, S.z); p.h = S.h; p.speed = this.away ? 0 : S.sp; }
    const riding = !!(this.flags & 64), boat = v && v.T.boat, down = !!(this.flags & 2), dead = !!(this.flags & 4), camD = G.camera.position.distanceTo(p.pos);
    p.inCar = riding; p.dead = dead;
    r.visible = !p.hidden && camD < 220 && (!riding || !!boat); if (dead && !down && riding) r.visible = false;
    if (riding && boat) { c.setWeapon(null); seatChar(v, c, dt, this.flags & 32 ? 0.8 : 0); }
    else if (r.visible) {
      r.scale.set(1, 1, 1); r.position.copy(p.pos); r.rotation.set(0, p.h, 0);
      const w = WEAPONS[this.cur];
      if (dead || down) { if (!this.wasDown) c.setDead(true); this.wasDown = true; }
      else {
        if (this.wasDown || c.body.rotation.x) { c.setDead(false); this.wasDown = false; }
        c.setWeapon(this.cur); c.animate(dt, this.flags & 8 ? 0 : p.speed, !!(this.flags & 1) && !w.melee, !!w.twoHand);
        if (this.flags & 8) { c.legL.rotation.x = -0.5; c.legR.rotation.x = 0.3; }
      }
    }
    this.tagUp = riding && v ? v.T.hgt + 0.5 : 2; this.tagOn = camD < 160 && !(P().vehicle && P().vehicle === v);
  }
  placeTag() { // after the camera has moved
    const t = this.tag, c = G.camera; let on = this.tagOn && this.known;
    if (on) {
      _n.copy(this.ped.pos); _n.y += this.tagUp; const d = _n.distanceTo(c.position); _n.project(c); on = _n.z < 1 && Math.abs(_n.x) < 1.1 && Math.abs(_n.y) < 1.1;
      if (on) { t.style.transform = `translate(-50%, -100%) translate(${((_n.x + 1) / 2) * innerWidth}px, ${((1 - _n.y) / 2) * innerHeight}px) scale(${clamp(1.15 - d / 200, 0.7, 1.1).toFixed(2)})`; t.style.opacity = this.away ? 0.45 : 1; }
    }
    if (t.shown !== on) { t.shown = on; t.style.display = on ? 'block' : 'none'; }
  }
  drop(key) { const e = this.ents.get(key); if (!e) return; this.ents.delete(key); if (e === this.ride) this.ride = null; e.remove(); }
  remove() {
    for (const k of [...this.ents.keys()]) this.drop(k);
    this.ped.remove(); this.tag.remove();
  }
}
const P = () => G.player;

export class Net {
  constructor() {
    this.on = false; this.isHost = false; this.id = 0; this.peers = new Map(); this.links = new Map(); this.invites = new Map(); this.pvp = true; this.room = null; this.joining = 0;
    this.sent = new Map(); this.tP = this.tE = this.tS = 0; this.lastHit = null; this.onchange = () => {}; this.log = { in: 0, out: 0 };
  }
  get count() { return this.peers.size + 1; }
  hostName() { return this.peers.get(0)?.name || 'the host'; }

  // ---------- connecting ----------
  async invite(name) { // returns the invite code
    this.name = cleanName(name);
    if (!this.on) this.isHost = true; if (!this.isHost) throw new Error('Only the host can invite players.');
    if (this.count >= MAX_PLAYERS) throw new Error(`The game is full (${MAX_PLAYERS} players).`);
    const l = new Link(), code = await l.invite();
    this.invites.set(l.key, l); l.onclose = () => this.invites.delete(l.key);
    while (this.invites.size > 8) this.invites.values().next().value.close();
    return code;
  }
  accept(str) { // the host pastes the friend's reply
    const rep = unpack(str); if (!rep) throw new Error('That doesn\'t look like a full reply code. Copy all of it and try again.');
    if (rep.type === 'invite') throw new Error('That\'s an invite, not a reply. Your friend opens the invite and sends you back a reply code.');
    const l = this.invites.get(rep.key); if (!l) throw new Error('That reply is for an older invite. Send a new invite.');
    if (this.count >= MAX_PLAYERS) throw new Error('The game is full.');
    const p = this.welcome(l); l.accept(rep).catch(() => l.close()); return p;
  }
  // host: wait for a new connection to say who it is, then let them in
  welcome(l) {
    return new Promise((ok, no) => {
      const t = setTimeout(() => { l.close(); no(new Error('Couldn\'t connect. Try again. Some school, work and mobile networks block this.')); }, 25000);
      l.onclose = () => { clearTimeout(t); this.invites.delete(l.key); no(new Error('The connection closed. Try again.')); };
      l.onmessage = (m) => { // first message: who they are
        if (m[0] !== 'hi') return;
        clearTimeout(t); this.invites.delete(l.key);
        const why = m[1] !== VERSION ? `Different game versions: the host has ${VERSION}, you have ${text(m[1], 8)}. Both reload the page.` : this.count >= MAX_PLAYERS ? 'The game is full.' : null;
        if (why) { l.onclose = () => {}; l.send(['no', why]); setTimeout(() => l.close(), 500); no(new Error(why)); return; }
        let id = 1; while (this.peers.has(id)) id++;
        this.isHost = true; this.start(0);
        const list = [[0, this.name, P().look], ...[...this.peers.values()].map((p) => [p.id, p.name, p.look])];
        l.send(['ok', id, list, this.pvp, G.tod]);
        this.links.set(id, l); l.onmessage = (q) => this.relay(id, q); l.onclose = () => this.left(id);
        this.add(id, m[2], m[3]); this.send(['in', id, cleanName(m[2]), cleanLook(m[3])], -1, false, id);
        ok(this.peers.get(id));
      };
    });
  }
  // ---- 6-digit codes ----
  async host(name) { // open a game and get its code
    this.name = cleanName(name); if (this.room) return this.room.code;
    if (this.on && !this.isHost) throw new Error('Leave the game you are in first.');
    const room = new Room((l) => this.arriving(l), () => this.onchange());
    const code = await room.open(); this.room = room; this.isHost = true; return code;
  }
  arriving(l) { // a friend typed our code
    if (this.joining >= MAX_PLAYERS) { l.close(); return; }
    this.joining++; this.welcome(l).catch(() => {}).finally(() => this.joining--);
  }
  async joinCode(code, name) {
    if (this.on || this.room) throw new Error('Leave the game you are in first.');
    this.name = cleanName(name); this.isHost = false; if (this.trying) this.trying.close();
    let stop = false; const wait = (this.trying = { close: () => { stop = true; } });
    let l; try { l = await knock(code); } catch (e) { if (this.trying === wait) this.trying = null; throw e; }
    if (stop || this.on || this.room) { l.close(); throw new Error('Joining was cancelled.'); }
    this.trying = l; const done = this.arrive(l);
    const t = setTimeout(() => l.fail('Couldn\'t connect to your friend\'s game. Some school, work and mobile networks block this. Try other Wi-Fi.'), 20000);
    try { await done; l.done(); } finally { clearTimeout(t); }
  }
  closeRoom() { if (this.room) { this.room.close(); this.room = null; } }
  async newCode() { this.closeRoom(); return this.host(this.name); }
  kick(id) { const l = this.links.get(id); if (!this.isHost || !l) return; l.send([0, ['kick']]); l.onclose = () => {}; this.left(id); setTimeout(() => l.close(), 200); }
  async join(str, name) { // returns { code, done }: the reply for the host, and a promise for when it connects
    const inv = unpack(str); if (!inv) throw new Error('That doesn\'t look like a full invite. Copy all of it and try again.');
    if (inv.type !== 'invite') throw new Error('That\'s a reply code. The host pastes it, not you.');
    if (this.on) throw new Error('Leave the game you are in first.');
    this.name = cleanName(name); this.isHost = false; if (this.trying) this.trying.close();
    const l = (this.trying = new Link()), done = this.arrive(l);
    return { code: await l.reply(inv), done };
  }
  arrive(l) { // guest: a promise for when the host lets us in
    const done = new Promise((ok, no) => {
      l.fail = (why) => { no(new Error(why)); l.close(); };
      l.onopen = () => l.send(['hi', VERSION, this.name, P().look]);
      l.onclose = () => { if (this.trying === l) this.trying = null; no(new Error('The connection closed. Try again.')); };
      l.onmessage = (m) => {
        if (m[0] === 'no') { l.fail(text(m[1], 160)); return; }
        if (m[0] !== 'ok' || !Array.isArray(m[2])) return;
        this.trying = null; this.links.set(0, l); this.start(int(m[1], 1, MAX_PLAYERS - 1)); this.pvp = !!m[3]; G.tod = num(m[4], 0, 24); this.toHost = true;
        l.onmessage = (q) => this.handle(q[0], q[1]); l.onclose = () => this.ended('The host left. You\'re playing alone now.');
        for (const e of m[2].slice(0, MAX_PLAYERS)) if (Array.isArray(e)) this.add(int(e[0], 0, MAX_PLAYERS - 1), e[1], e[2], true);
        ok();
      };
    });
    done.catch(() => {}); return done;
  }
  start(id) {
    if (this.on) return;
    this.on = true; this.id = id; this.sent.clear(); this.lookSent = JSON.stringify(P().look);
    if (id) this.clearStreet();
    G.net = this;
  }
  // The friend's game takes over the street around them, so ours starts empty.
  clearStreet() {
    for (const v of G.vehicles) if (v !== P().vehicle && !v.locked && !v.mission) v.remove();
    for (const p of G.peds) if (!p.mission) p.remove();
    G.vehicles = G.vehicles.filter((v) => !v.removed); G.peds = G.peds.filter((p) => !p.removed);
    for (const s of G.world.parkingSpots) { s.rolled = false; s.v = null; }
  }
  add(id, name, look, old = false) {
    if (id === this.id || this.peers.has(id)) return;
    const p = new Peer(id, name, look); p.look = cleanLook(look); this.peers.set(id, p); G.peds.push(p.ped);
    this.sent.clear(); // tell the new player about everything
    if (!old) G.hud.notify(`${p.name} joined`, p.color); this.onchange();
  }
  left(id) {
    const p = this.peers.get(id); if (!p) return;
    this.links.delete(id); this.peers.delete(id); p.remove(); this.tidy();
    G.hud.notify(`${p.name} left`, p.color);
    if (this.isHost) { this.send(['out', id]); if (!this.peers.size) this.ended(null); }
    this.onchange();
  }
  tidy() {
    G.vehicles = G.vehicles.filter((v) => !v.removed); G.peds = G.peds.filter((v) => !v.removed);
    if (P().vehicle && P().vehicle.removed) P().exitVehicle(true);
  }
  ended(msg) {
    if (!this.on) return;
    this.on = false; G.net = null; for (const l of [...this.links.values()]) { l.onclose = () => {}; l.close(); }
    this.links.clear(); for (const p of this.peers.values()) p.remove(); this.peers.clear(); this.tidy(); this.lastHit = null; this.isHost = !!this.room; this.toHost = false; // a host's code keeps working
    if (msg) { G.hud.notify(msg, '#ffb070'); this.message = msg; } this.onchange();
  }
  leave() {
    this.closeRoom();
    for (const l of [...this.invites.values()]) l.close(); if (this.trying) { this.trying.close(); this.trying = null; }
    if (this.isHost) this.send(['end']); else this.send(['bye'], 0);
    const links = [...this.links.values()]; for (const l of links) l.onclose = () => {};
    const on = this.on; this.links.clear(); setTimeout(() => links.forEach((l) => l.close()), 200); // let the goodbye arrive
    if (on) this.ended(null);
  }

  // ---------- messages ----------
  send(m, to = -1, fast = false, skip = null) {
    if (this.isHost) {
      const s = JSON.stringify([0, m]);
      for (const [id, l] of this.links) if ((to === -1 || to === id) && id !== skip) { l.send(s, fast); this.log.out += s.length; }
    } else { const l = this.links.get(0), s = JSON.stringify([to, m]); if (l) { l.send(s, fast); this.log.out += s.length; } }
  }
  relay(from, q) { // host: pass a guest's message on, stamped with who sent it
    const [to, m] = q; if (!Array.isArray(m) || !Number.isInteger(to)) return;
    if (['in', 'out', 'w', 'end', 'ok', 'no', 'kick'].includes(m[0])) return; // only the host may send these
    if (to === -1 || to === 0) this.handle(from, m);
    if (to === 0) return;
    const fast = m[0] === 'p' || m[0] === 'e', s = JSON.stringify([from, m]);
    for (const [id, l] of this.links) if (id !== from && (to === -1 || to === id)) { l.send(s, fast); this.log.out += s.length; }
  }
  handle(from, m) {
    if (!this.on || !Array.isArray(m)) return;
    const p = this.peers.get(from);
    try {
      if (from === 0 && !this.isHost) {
        if (m[0] === 'in') return this.add(int(m[1], 0, MAX_PLAYERS - 1), m[2], m[3]);
        if (m[0] === 'out') return this.left(m[1]);
        if (m[0] === 'kick') return this.ended('The host removed you from the game.');
        if (m[0] === 'end') return this.ended('The host ended the game. You\'re playing alone now.');
        if (m[0] === 'w') { const t = num(m[1], 0, 24); if (Math.abs(t - G.tod) > 0.05) G.tod = t; if (this.pvp !== !!m[2]) { this.pvp = !!m[2]; this.onchange(); } return; }
      }
      const f = p && Object.hasOwn(ON, m[0]) && ON[m[0]]; if (f) f.call(this, p, m);
    } catch (e) { if (!this.warned) { this.warned = true; console.warn('multiplayer message ignored', e); } }
  }
  mine(kind, id) { return (kind === 'v' ? G.vehicles : G.peds).find((e) => e.id === id && !e.net && !e.removed); }
  nearPeer(x, z, r) { for (const p of this.peers.values()) if (p.known && !p.away && far(p.pos, x, z) < r) return true; return false; }
  // Two players on one street: the lower number fills its parking spots.
  spotTaken(s, r) { for (const p of this.peers.values()) if (p.id < this.id && p.known && !p.away && far(p.pos, s.x, s.z) < r) return true; return false; }

  // ---------- sending ----------
  vState(v) {
    return [v.id, r2(v.pos.x), r2(v.pos.y), r2(v.pos.z), r2(v.h), r1(v.speed), r2(v.steerVis), (v.dead ? 1 : 0) | (v.burning ? 2 : 0) | (v.siren ? 4 : 0) | (v.braking ? 8 : 0) | (Math.max(0, DRIVERS.indexOf(v.driver)) << 4), r2(Math.max(0, v.health / v.T.hp))];
  }
  describe(kind, e) { // sent when something comes near another player, and again when it changes
    const d = kind === 'v' ? [e.type, e.color, e.owned ? 1 : 0] : [KINDS.indexOf(e.kind), e.look, e.weapon, e.gang, e.aggro || e.mission ? 1 : 0], sig = JSON.stringify(d), key = kind + e.id, s = this.sent.get(key);
    if (!s || s.sig !== sig) this.send(['d', kind, e.id, d]);
    this.sent.set(key, { sig, t: now() });
  }
  update(dt) {
    const T = now(), me = P(), pp = me.worldPos();
    for (const p of this.peers.values()) {
      for (const [k, e] of p.ents) if (T - e.net.seen > STALE) p.drop(k);
    }
    if (me.vehicle && me.vehicle.removed) me.exitVehicle(true);
    if (T - this.tP > 0.048) {
      const close = this.nearPeer(pp.x, pp.z, 600) || [...this.peers.values()].some((p) => !p.known);
      if (close || T - this.tP > 0.3) {
        this.tP = T;
        const v = me.vehicle, w = WEAPONS[me.cur], aim = !v && (G.cam.aim > 0.5 || G.time - me.lastShot < 0.6) && !w.melee;
        const f = (aim ? 1 : 0) | (me.stunT > 0 ? 2 : 0) | (me.dead ? 4 : 0) | (!me.onGround && !me.swimming ? 8 : 0) | (v && v.net ? 32 : 0) | (v ? 64 : 0);
        if (v && !v.net) this.describe('v', v);
        this.send(['p', r2(T), r2(pp.x), r2(pp.y), r2(pp.z), r2(me.h), r1(me.moveSpeed), f, WEAPON_ORDER.indexOf(me.cur), Math.round(me.health), v ? (v.net ? [v.net.peer.id, v.net.id] : [this.id, v.id]) : 0, v && !v.net ? this.vState(v) : 0], -1, true);
      }
    }
    if (T - this.tE > 0.1) { this.tE = T; this.sendEntities(T); }
    if (T - this.tS > 1) {
      this.tS = T; this.takeNearby(pp); this.handOver(pp);
      if (this.isHost) this.send(['w', r2(G.tod), this.pvp]);
      for (const p of this.peers.values()) this.send(['ping', r2(T)], p.id);
      const l = JSON.stringify(me.look); if (l !== this.lookSent) { this.lookSent = l; this.send(['look', me.look]); }
      for (const [k, s] of this.sent) if (T - s.t > 3) this.sent.delete(k); // left and maybe back later: describe it again
    }
  }
  sendEntities(T) {
    const vs = [], ps = [];
    for (const v of G.vehicles) if (!v.net && !v.removed && !v.locked && v !== P().vehicle && this.nearPeer(v.pos.x, v.pos.z, v.T.boat ? BOAT_RANGE : CAR_RANGE)) { this.describe('v', v); vs.push(this.vState(v)); }
    for (const p of G.peds) {
      if (p.net || p.removed || p.local || !KINDS.includes(p.kind) || !this.nearPeer(p.pos.x, p.pos.z, PED_RANGE)) continue;
      this.describe('p', p);
      const down = p.dead || p.state === 'ragdoll' || p.state === 'getup' || (p.state === 'stunned' && p.stunKind === 'taser');
      const pose = down ? 1 : p.state === 'handsup' ? 2 : p.state === 'stunned' ? 3 : p.cuffed ? 4 : (p.state === 'combat' || p.state === 'scripted') && p.speed < 0.5 && p.target ? 5 : 0;
      ps.push([p.id, r2(p.pos.x), r2(p.pos.y), r2(p.pos.z), r2(p.h), r1(p.speed), pose | (p.dead ? 8 : 0), Math.round(Math.max(0, p.health))]);
    }
    // small packets: one lost packet only delays a few of them
    for (let i = 0; i < Math.max(vs.length, ps.length); i += 14) this.send(['e', r2(T), vs.slice(i, i + 14), ps.slice(i, i + 14)], -1, true);
  }
  // People right next to us are run by our game, so mugging, aiming at or arresting them feels instant.
  takeNearby(pp) {
    if (P().vehicle) return;
    for (const p of G.peds) if (p.net && !p.isPlayer && !p.dead && (p.kind === 'civ' || p.kind === 'gang')) { const d = far(p.pos, pp.x, pp.z); if (d < 9 && far(p.net.peer.pos, p.pos.x, p.pos.z) > d + 5) this.ask('p', p); }
  }
  // Instead of deleting something we drove away from, give it to a player who is still there.
  handOver(pp) {
    const closest = (e, r) => { let b = null, bd = r; for (const p of this.peers.values()) if (p.known && !p.away) { const d = far(p.pos, e.pos.x, e.pos.z); if (d < bd) { bd = d; b = p; } } return b; };
    for (const v of G.vehicles) if (this.canGive(v) && !v.owned && far(v.pos, pp.x, pp.z) > 190) { const p = closest(v, 170); if (p) this.give('v', v, p, 0); }
    for (const q of G.peds) if (this.canGive(q) && far(q.pos, pp.x, pp.z) > 120) { const p = closest(q, 95); if (p) this.give('p', q, p, 0); }
  }
  canGive(e) {
    if (e.net || e.removed || e.dead || e.mission || e.local) return false;
    if (e.T) return !e.locked && !e.armored && !e.crew && !e.burning && e !== P().vehicle && (!e.ai || e.ai instanceof TrafficAI) && !G.crimes.list.some((c) => c.car === e);
    return (e.kind === 'civ' || e.kind === 'gang') && !e.offender && !e.cuffed && GIVE_STATES.includes(e.state) && !G.crimes.list.some((c) => c.victim === e || c.suspect === e);
  }
  give(kind, e, peer, enter) {
    const d = kind === 'v' ? [e.type, e.color, 0] : [KINDS.indexOf(e.kind), e.look, e.weapon, e.gang, e.aggro ? 1 : 0];
    const x = kind === 'v' ? (e.ai ? [e.ai.a.i, e.ai.a.j, e.ai.b.i, e.ai.b.j] : 0) : [e.state, r1(e.stateT), e.stunKind || '', e.money, e.tough ? 1 : 0];
    this.send(['give', kind, e.id, d, kind === 'v' ? this.vState(e) : [e.id, r2(e.pos.x), r2(e.pos.y), r2(e.pos.z), r2(e.h), 0, 0, Math.round(e.health)], x, enter], peer.id);
    this.sent.delete(kind + e.id); e.remove();
  }
  ask(kind, e, enter = 0) { if (now() - (e.askT || -9) < 0.8) return; e.askT = now(); this.send(['take', kind, e.net.id, enter], e.net.peer.id); }

  // ---------- things our player does to other players and their people and cars ----------
  enter(v) { // F next to a car that another game runs
    const me = P();
    if (v.driver === 'remote') { me.vehicle = v; me.char.root.visible = !!v.T.boat; G.hud.notify(`Riding with ${v.net.driver ? v.net.driver.name : 'a friend'} · F to get out`, '#9fd0ff'); G.audio.door(); G.cam.lastMouse = -10; return true; }
    this.ask('v', v, 1); return true;
  }
  hitPed(p, dmg, src, opts) {
    const f = opts.fling, fl = f ? [r1(f.x), r1(f.y), r1(f.z)] : 0, mine = src === 'player';
    if (p.isPlayer) {
      if (opts.explosion || opts.vehicle || p.dead || (mine && !this.pvp)) return; // they work out blasts and cars themselves
      if (mine) crime(p.net.health - dmg <= 0 ? 'killCiv' : 'assault', p.pos);
      if (src !== 'peer') this.send(['hurt', r1(Math.min(dmg, 400)), fl, mine ? 1 : 0], p.net.id);
      return;
    }
    if (mine) { p.crimeFromPlayer(p.health - dmg <= 0, opts); if (p.health - dmg <= 0 && p.health > 0) G.stats.kills++; }
    p.health -= dmg; if (!opts.explosion) this.send(['h', p.net.id, r1(Math.min(dmg, 9999)), fl, mine ? 1 : 0], p.net.peer.id);
  }
  stunPed(p, kind, t, src) {
    if (src !== 'player' || p.dead) return;
    if (p.isPlayer) { if (this.pvp && kind === 'taser') this.send(['zap'], p.net.id); return; }
    p.crimeFromPlayer(false); this.send(['stun', p.net.id, kind === 'taser' ? 1 : 0], p.net.peer.id);
  }
  hitCar(v, amount, src) { if (src === 'player' || (src === 'npc' && v === P().vehicle)) this.send(['hv', v.net.id, r1(Math.min(amount, 5000)), src === 'player' ? 1 : 0], v.net.peer.id); }
  shot(a, b, weapon) { if (this.nearPeer(a.x, a.z, 220)) this.send(['s', r1(a.x), r1(a.y), r1(a.z), r1(b.x), r1(b.y), r1(b.z), WEAPON_ORDER.indexOf(weapon)]); }
  rocket(a, d) { if (this.nearPeer(a.x, a.z, 350)) this.send(['rk', r1(a.x), r1(a.y), r1(a.z), r2(d.x), r2(d.y), r2(d.z)]); }
  punch(swing) { if (this.nearPeer(P().pos.x, P().pos.z, 120)) this.send(['pu', swing ? 1 : 0]); }
  boom(p, r, src) { if (this.nearPeer(p.x, p.z, 350)) this.send(['b', r1(p.x), r1(p.y), r1(p.z), r1(r), src === 'player' ? 1 : 0]); }
  loot(to, type, x, z, amount, o) { this.send(['drop', type, r1(x), r1(z), amount, o.weapon || '', r1(o.y)], to); }
  died() { const h = this.lastHit; const by = h && now() - h.t < 6 ? h.id : -1; this.lastHit = null; this.send(['died', by]); const k = this.peers.get(by); if (k) G.hud.notify(`${k.name} wasted you`, k.color); }
  goTo(id) { // join a friend, with your car if you're in one
    const p = this.peers.get(id), me = P(); if (!p || !p.known) return;
    const v = me.vehicle && !me.vehicle.T.boat ? me.vehicle : null; if (me.vehicle && !v) me.exitVehicle(true);
    const s = clearSpot(p.pos.x, p.pos.z, v ? v.T.len / 2 + 0.4 : 0.6, v ? 5 : 2.5, 120) || p.pos, y = groundHeight(s.x, s.z);
    if (v) { v.pos.set(s.x, y, s.z); v.vx = v.vz = 0; }
    me.pos.set(s.x, y, s.z); me.vx = me.vz = me.vy = 0;
    G.camera.position.set(s.x - Math.sin(G.cam.yaw) * 5, y + 3, s.z - Math.cos(G.cam.yaw) * 5); updateWorld(G.camera.position, G.camera.far, true); // load the streets there before the next frame
    G.hud.closeMenu(); G.hud.notify(`You're with ${p.name}`, p.color);
  }
  blips() { const out = []; for (const p of this.peers.values()) if (p.known) out.push({ x: p.pos.x, z: p.pos.z, color: p.color, icon: p.name[0].toUpperCase(), edge: true }); return out; }
  placeTags() { for (const p of this.peers.values()) p.placeTag(); }
  ping() { let s = 0, n = 0; for (const p of this.peers.values()) if (p.ping !== null) { s += p.ping; n++; } return n ? Math.round(s / n) : null; }

  // ---------- copies of other games' people and cars ----------
  puppet(peer, kind, id) {
    const key = kind + id, d = peer.defs.get(key); let e = peer.ents.get(key); if (!d) return null;
    if (!e) {
      if (peer.ents.size > 160) return null;
      if (kind === 'v') { e = makeVehicle(d[0], 0, 0, 0, d[1]); e.owned = false; G.vehicles.push(e); }
      else { e = new Ped(d[0], 0, 0, { look: d[1], weapon: d[2], gang: d[3] }); e.state = 'net'; e.money = 0; e.aggro = d[4]; G.peds.push(e); }
      e.net = { peer, id, kind, track: new Track(), seen: now(), f: 0, driver: null }; e.root ? (e.root.visible = false) : (e.char.root.visible = false);
      peer.ents.set(key, e);
    }
    return e;
  }
  gotVehicle(peer, t, a, driver = null) {
    if (!Array.isArray(a) || !Number.isInteger(a[0])) return;
    const x = num(a[1]), z = num(a[3]), pp = P().worldPos();
    if (far(pp, x, z) > 700 && !(driver && P().vehicle && P().vehicle.net && P().vehicle.net.id === a[0])) return;
    const v = this.puppet(peer, 'v', a[0]); if (!v) return;
    const n = v.net, f = int(a[7], 0, 63); n.track.push(t, x, num(a[2], -100, 2000), z, num(a[4], -10, 10), num(a[5], -200, 200)); n.seen = now(); n.driver = driver; n.f = f;
    v.steerVis = num(a[6], -1, 1); v.health = num(a[8], 0, 1) * v.T.hp; v.burning = !!(f & 2) && !(f & 1); v.siren = !!(f & 4); v.braking = !!(f & 8); v.driver = driver ? 'remote' : DRIVERS[f >> 4] ?? null;
    if ((f & 1) && !v.dead) { v.scorch(); if (P().vehicle === v) { P().takeDamage(999, 'explosion'); if (P().vehicle === v) P().exitVehicle(true); } }
    return v;
  }
  stepVehicle(v, dt) {
    const n = v.net; if (n.peer.off === null || !n.track.at(n.peer.time(n.driver ? PLAYER_DELAY : NPC_DELAY), S)) return;
    v.av = dt > 0 ? clamp(wrapAngle(S.h - v.h) / dt, -4, 4) : 0; v.h = wrapAngle(S.h); v.pos.set(S.x, S.y, S.z); v.speed = S.sp; v.vx = Math.sin(v.h) * S.sp; v.vz = Math.cos(v.h) * S.sp;
    if (v.dead) { v.deadT += dt; if (v.T.boat) v.sinkY = Math.max(0, SEA - S.y); }
  }
  stepPed(p, dt) {
    if (p.isPlayer) { p.net.update(dt); return; }
    const n = p.net, c = p.char, r = c.root; if (n.peer.off === null || !n.track.at(n.peer.time(NPC_DELAY), S)) return;
    p.pos.set(S.x, S.y, S.z); p.h = S.h; p.speed = S.sp;
    r.position.copy(p.pos); r.rotation.y = p.h; r.visible = !p.hidden && G.camera.position.distanceTo(p.pos) < 140; if (!r.visible) return;
    const pose = n.f & 7;
    if (pose !== n.pose) { if (n.pose === 1) c.setDead(false); c.pose(null); if (pose === 1) c.setDead(true); else { c.setWeapon(pose === 4 ? null : p.weapon); if (pose >= 2 && pose <= 4) c.pose(['handsup', 'cover', 'cuffed'][pose - 2]); } n.pose = pose; }
    if (pose === 0 || pose >= 4) { c.animate(dt, p.speed, pose === 5 && !WEAPONS[p.weapon].melee, !!WEAPONS[p.weapon].twoHand); if (pose === 4) { c.armL.rotation.set(0.55, 0, 0.45); c.armR.rotation.set(0.55, 0, -0.45); } }
  }
}

function cleanDef(kind, d) {
  if (!Array.isArray(d)) return null;
  if (kind === 'v') return Object.hasOwn(TYPES, d[0]) ? [d[0], int(d[1], 0, 0xffffff)] : null;
  const k = KINDS[d[0]]; if (!k) return null;
  return [k, cleanLook(d[1]), Object.hasOwn(WEAPONS, d[2]) ? d[2] : 'fists', Object.hasOwn(GANGS, d[3]) ? d[3] : null, !!d[4]];
}
const vec = (a) => (Array.isArray(a) ? new THREE.Vector3(num(a[0], -40, 40), num(a[1], -10, 25), num(a[2], -40, 40)) : null);

// ---------- what to do with each message (this = Net, p = who sent it) ----------
const ON = {
  p(p, m) { // where a player is
    p.clock(num(m[1], 0, 1e9)); const t = num(m[1], 0, 1e9);
    p.track.push(t, num(m[2]), num(m[3], -100, 2000), num(m[4]), num(m[5], -10, 10), num(m[6], 0, 200));
    if (!p.known) { p.known = true; p.track.at(t, S); p.ped.pos.set(S.x, S.y, S.z); this.onchange(); if (this.toHost && p.id === 0) { this.toHost = false; if (!G.missions.active) this.goTo(0); } }
    p.flags = int(m[7], 0, 127); p.cur = WEAPON_ORDER[m[8]] || 'fists'; p.health = num(m[9], 0, 200);
    const r = m[10], own = Array.isArray(r) && r[0] === p.id;
    if (own && Array.isArray(m[11])) p.ride = this.gotVehicle(p, t, m[11], p) || null;
    else if (Array.isArray(r)) p.ride = r[0] === this.id ? G.vehicles.find((v) => v.id === r[1] && !v.net) || null : this.peers.get(r[0])?.ents.get('v' + r[1]) || null;
    else p.ride = null;
  },
  e(p, m) { // people and cars
    if (p.off === null) return; const t = num(m[1], 0, 1e9), pp = P().worldPos();
    if (Array.isArray(m[2])) for (const a of m[2].slice(0, 20)) this.gotVehicle(p, t, a);
    if (Array.isArray(m[3])) for (const a of m[3].slice(0, 20)) {
      if (!Array.isArray(a) || !Number.isInteger(a[0]) || far(pp, num(a[1]), num(a[3])) > 170) continue;
      const q = this.puppet(p, 'p', a[0]); if (!q) continue;
      q.net.track.push(t, num(a[1]), num(a[2], -100, 2000), num(a[3]), num(a[4], -10, 10), num(a[5], 0, 20)); q.net.seen = now(); q.net.f = int(a[6], 0, 15); q.dead = !!(a[6] & 8); q.health = num(a[7], 0, 1000);
    }
  },
  d(p, m) {
    if ((m[1] !== 'v' && m[1] !== 'p') || !Number.isInteger(m[2])) return;
    const d = cleanDef(m[1], m[3]); if (!d) return; const key = m[1] + m[2], e = p.ents.get(key);
    p.defs.delete(key); p.defs.set(key, d); if (p.defs.size > 2500) p.defs.delete(p.defs.keys().next().value);
    if (e && m[1] === 'p') { e.kind = d[0]; e.weapon = d[2]; e.aggro = d[4]; e.net.pose = -1; } else if (e) e.m.bodyMat.color.set(d[1]);
  },
  look(p, m) { p.look = cleanLook(m[1]); p.setLook(m[1]); },
  ping(p, m) { this.send(['pong', num(m[1], 0, 1e9)], p.id); },
  pong(p, m) { const ms = (now() - num(m[1], 0, 1e9)) * 1000; if (ms >= 0 && ms < 20000) p.ping = p.ping === null ? ms : p.ping + (ms - p.ping) * 0.3; },
  bye(p) { if (this.isHost) { const l = this.links.get(p.id); this.left(p.id); if (l) { l.onclose = () => {}; l.close(); } } },
  take(p, m) { // another player wants to drive our car or deal with someone next to them
    const e = this.mine(m[1], m[2]); if (!e) return;
    if (this.canGive(e) && far(e.pos, p.pos.x, p.pos.z) < 25) this.give(m[1], e, p, m[3] ? 1 : 0); else if (m[3]) this.send(['nope'], p.id);
  },
  nope() { G.hud.notify('Your friend needs this one', '#ffcc66'); },
  give(p, m) {
    const kind = m[1], d = (kind === 'v' || kind === 'p') && cleanDef(kind, m[3]), a = m[4], x = m[5]; if (!d || !Array.isArray(a)) return;
    p.drop(kind + m[2]); this.tidy();
    if (kind === 'v') {
      if (G.vehicles.length > 260) return;
      const v = makeVehicle(d[0], num(a[1]), num(a[3]), num(a[4], -10, 10), d[1]), f = int(a[7], 0, 63); v.pos.y = num(a[2], -100, 2000); v.health = Math.max(1, num(a[8], 0, 1) * v.T.hp);
      v.driver = DRIVERS[f >> 4] ?? null; v.speed = num(a[5], -90, 90); v.vx = Math.sin(v.h) * v.speed; v.vz = Math.cos(v.h) * v.speed; G.vehicles.push(v);
      if (v.driver && Array.isArray(x) && !v.T.boat) { const n = x.map((q) => int(q, -400, 400)); try { v.ai = new TrafficAI(v, { i: n[0], j: n[1] }, { i: n[2], j: n[3] }); } catch (e) { v.driver = null; } }
      else if (v.driver) v.driver = null;
      if (!v.driver) { v.parked = true; const s = G.world.parkingSpots.find((q) => far(v.pos, q.x, q.z) < 3); if (s) { s.v = v; s.rolled = true; v.spot = s; } else v.parked = false; }
      const me = P(); if (m[6] && !me.vehicle && !me.dead && far(v.pos, me.pos.x, me.pos.z) < 12) me.enterVehicle(v);
    } else {
      if (G.peds.length > 260) return;
      const q = new Ped(d[0], num(a[1]), num(a[3]), { look: d[1], weapon: d[2], gang: d[3], h: num(a[4], -10, 10) }); q.pos.y = num(a[2], -100, 2000); q.health = num(a[7], 1, 500); q.aggro = d[4]; G.peds.push(q);
      if (Array.isArray(x) && GIVE_STATES.includes(x[0])) {
        q.money = int(x[3], 0, 1000); q.tough = !!x[4];
        if (x[0] === 'flee') q.flee(p.pos); else if (x[0] === 'handsup' || x[0] === 'stunned') { q.state = x[0]; q.stateT = num(x[1], 0, 15); q.stunKind = x[2] === 'taser' ? 'taser' : 'pepper'; if (x[0] === 'handsup') q.char.pose('handsup'); else if (q.stunKind === 'taser') q.char.setDead(true); else q.char.pose('cover'); }
      }
    }
  },
  h(p, m) { // they hit one of our people
    const e = this.mine('p', m[1]); if (!e || e.dead) return; const dmg = num(m[2], 0, 9999), f = vec(m[3]);
    if (m[4]) { e.foe = p.ped; if (e.health - dmg <= 0) e.looter = p.id; }
    e.takeDamage(dmg, m[4] ? 'peer' : 'npc', null, { ...(f ? { fling: f } : {}), by: p.ped });
  },
  stun(p, m) { const e = this.mine('p', m[1]); if (e) { e.foe = p.ped; e.stun(m[2] ? 'taser' : 'pepper', m[2] ? 6 : 7, 'peer'); } },
  hv(p, m) { const v = this.mine('v', m[1]); if (v) { v.damage(num(m[2], 0, 5000), m[3] ? 'peer' : 'npc'); if (v.ai && v.ai.onHit) v.ai.onHit('player'); } },
  hurt(p, m) {
    const me = P(); if (document.hidden || me.dead || !G.started || (m[3] && !this.pvp)) return;
    if (m[3]) this.lastHit = { id: p.id, t: now() };
    const f = vec(m[2]); me.takeDamage(num(m[1], 0, 400), 'peer'); if (f && !me.vehicle && !me.dead) me.knockdown({ x: me.pos.x - f.x, z: me.pos.z - f.z }, 0.4);
  },
  zap() { if (this.pvp && !document.hidden) P().stun(3); },
  s(p, m) {
    const w = WEAPON_ORDER[m[7]]; if (!w) return; const a = new THREE.Vector3(num(m[1]), num(m[2]), num(m[3])), b = new THREE.Vector3(num(m[4]), num(m[5]), num(m[6])); if (far(a, G.camera.position.x, G.camera.position.z) > 260) return;
    tracer(a, b, w === 'taser' ? 0x6fd0ff : 0xffe9a0); if (w === 'taser') { G.audio.taser(); return; }
    muzzleFlash(a); G.audio.gun(w, a); G.particles.sparks(b, 3); scareNear(a, 45);
  },
  rk(p, m) { fireRocket(new THREE.Vector3(num(m[1]), num(m[2]), num(m[3])), new THREE.Vector3(num(m[4], -1, 1), num(m[5], -1, 1), num(m[6], -1, 1)).normalize(), 'ghost', p.ride); },
  pu(p, m) { p.ped.char.punch(!!m[1]); },
  b(p, m) {
    const a = new THREE.Vector3(num(m[1]), num(m[2], -100, 2000), num(m[3])); if (m[5] && this.pvp && far(a, P().worldPos().x, P().worldPos().z) < 12) this.lastHit = { id: p.id, t: now() };
    explosion(a, num(m[4], 0, 12), m[5] ? 'peer' : 'npc', null, true);
  },
  drop(p, m) { if ((m[1] === 'cash' || m[1] === 'ammo') && G.pickups.length < 300) spawnPickup(m[1], num(m[2]), num(m[3]), int(m[4], 0, 1000), { ttl: 40, y: num(m[6], -100, 2000), ...(m[1] === 'ammo' ? { weapon: Object.hasOwn(WEAPONS, m[5]) ? m[5] : 'pistol' } : {}) }); },
  died(p, m) { const by = m[1] === this.id ? 'You' : this.peers.get(m[1])?.name; G.hud.notify(by ? `${by} wasted ${p.name}` : `${p.name} died`, p.color); if (m[1] === this.id) G.stats.kills++; },
};
export const session = new Net();
