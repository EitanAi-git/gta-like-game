// Ultra graphics: how people move. The game itself only knows simple poses (see character.js). Just before each picture
// is drawn this file works out a detailed pose from them, and right after drawing it puts everything back, so the
// rules of the game and the other graphics modes never notice.
// Axes of a person: z is forward, y is up, and -x is the right-hand side.
import * as THREE from 'three';
import { G } from './state.js';
import { clamp, damp, lerp, wrapAngle } from './util.js';
import { smooth } from './ultrashape.js';
import { SHOULDER } from './ultrapeople.js';

// ---------- the main numbers ----------
export const ANIM = { blend: 11, stride: 0.7, strideRun: 0.95, armWalk: 0.36, armRun: 0.8, lean: 0.2, recoil: 1, fall: 0.62, rise: 0.8, punch: 0.42, stab: 0.46, swing: 0.6, board: 0.36 };

const HIP = 0.92, THIGH = 0.45, SHIN = 0.405, REACH = 0.848, UPPER = 0.3, FORE = 0.33, HAND = -0.62, PI = Math.PI, TAU = PI * 2;
const V = THREE.Vector3, Q = THREE.Quaternion, X = new V(1, 0, 0), _e = new THREE.Euler(), _m = new THREE.Matrix4();
const v1 = new V(), v2 = new V(), v3 = new V(), v4 = new V(), v5 = new V(), v6 = new V(), hold = new V(), grip = new V(), aimAt = new V(), q1 = new Q(), q2 = new Q(), q3 = new Q(), qi = new Q(), gunQ = new Q();
const euler = (q, x, y, z, order = 'YXZ') => q.setFromEuler(_e.set(x, y, z, order));
const wave = (t, s) => (Math.sin(t + s * 7.1) + Math.sin(t * 1.73 + s * 3.7) * 0.6 + Math.sin(t * 0.61 + s) * 0.8) / 2.4; // soft and never quite the same
const LONG = { smg: 0.2, shotgun: 0.33, rifle: 0.28, rpg: 0.28 }, SMALL = { pistol: 1, taser: 1, spray: 1 }, KICK = { pistol: 0.9, smg: 0.4, shotgun: 1.7, rifle: 0.5, rpg: 2, taser: 0.3, spray: 0 };

// Points -y along dir, with +z as close to `front` as possible
function facing(q, dir, front) { v4.copy(dir).negate().normalize(); v6.copy(front).addScaledVector(v4, -front.dot(v4)).normalize(); v5.crossVectors(v4, v6); return q.setFromRotationMatrix(_m.makeBasis(v5, v4, v6)); }
// Two bones from `from` to `to`: turns q and returns how far the middle joint bends. pole: where the elbow or knee points
function reach(q, from, to, pole, a, b, arm) {
  v1.subVectors(to, from); const L = clamp(v1.length(), Math.abs(a - b) + 0.02, (a + b) * 0.9995); v1.normalize();
  v2.copy(pole).addScaledVector(v1, -pole.dot(v1)); if (v2.lengthSq() < 1e-6) v2.set(0, 0, 1); v2.normalize();
  const c = clamp((a * a + L * L - b * b) / (2 * a * L), -1, 1); v3.copy(v1).multiplyScalar(c).addScaledVector(v2, Math.sqrt(1 - c * c));
  facing(q, v3, arm ? v2.negate() : v2); return PI - Math.acos(clamp((a * a + b * b - L * L) / (2 * a * b), -1, 1));
}

// What one person is doing, remembered from picture to picture
export class Mover {
  constructor(ch, joints) {
    this.ch = ch; this.j = joints; this.seed = (ch.root.id * 0.618) % 1; this.t = this.seed * 50; this.phase = this.seed; this.pos = new V().copy(ch.root.position); this.h = ch.root.rotation.y;
    this.vx = this.vz = this.vy = this.speed = this.turn = this.lean = this.bank = 0; this.w = {}; this.spring = 0; this.springV = 0; this.kick = 0; this.hitP = this.hitY = this.hitPV = this.hitYV = 0; this.punchT = 0; this.hits = 0; this.atk = null; this.guard = 0; this.draw = 0; this.weapon = ch.weapon;
    this.theta = 0; this.down = 0; this.fall = null; this.rise = 0; this.back = this.seed < 0.6; this.look = 0; this.nod = 0; this.life = null; this.fire = 0; this.ground = true; this.lowV = 0; this.first = true; this.steer = 0;
    const limb = () => ({ q: new Q(), b: 0, at: new V() }); this.arms = [limb(), limb()]; this.legs = [limb(), limb()]; this.feet = [new Q(), new Q()]; this.spine = new Q(); this.head = new Q(); this.hip = new V(); this.pel = new V(0, HIP, 0); this.bq = new Q(); this.keep = [];
  }
  ease(k, on, rate = ANIM.blend) { const a = this.w[k] ?? 0; return (this.w[k] = this.first ? +on : Math.abs(a - on) < 0.002 ? +on : damp(a, +on, rate, this.dt)); }

  // ---------- look at the game: what is this person doing? ----------
  sense(dt, who) {
    const ch = this.ch, r = ch.root, p = r.position; this.dt = dt; this.t += dt; const a = ch.armL.rotation, bx = ch.body.rotation.x;
    const down = Math.abs(bx) > 0.5, fly = who?.state === 'ragdoll', is = down || fly ? '' : a.x < -2.9 ? 'up' : a.x === -2.5 && a.z === 0.5 ? 'cover' : a.x === 0.55 && a.z === 0.45 ? 'cuff' : a.x === -1.05 && a.z === -0.2 ? 'helm' : ''; this.is = is;
    if (dt > 0) {
      let dx = p.x - this.pos.x, dz = p.z - this.pos.z, dy = p.y - this.pos.y, dh = wrapAngle(r.rotation.y - this.h); if (Math.hypot(dx, dy, dz) > 3 || is === 'helm') dx = dz = dy = dh = 0; this.pos.copy(p); this.h = r.rotation.y; const s = Math.sin(this.h), c = Math.cos(this.h), o = this.vz;
      this.vx = damp(this.vx, (dx * c - dz * s) / dt, 14, dt); this.vz = damp(this.vz, (dx * s + dz * c) / dt, 14, dt); this.vy = dy / dt; this.speed = Math.hypot(this.vx, this.vz); if (this.speed < 0.05) this.speed = 0; this.turn = damp(this.turn, clamp(dh / dt, -8, 8), 8, dt);
      this.lean = damp(this.lean, clamp(((this.vz - o) / dt) * 0.012, -0.16, 0.2), 7, dt); this.bank = damp(this.bank, clamp(this.turn * this.speed * 0.012, -0.22, 0.22), 7, dt);
    }
    const me = who === G.player, ground = me ? who.onGround || who.swimming : !(who?.net?.flags & 8); if (!ground) this.lowV = Math.min(this.lowV, this.vy); if (ground && !this.ground) { this.springV -= Math.min(3.4, 0.6 - this.lowV * 0.3); this.lowV = 0; } this.ground = ground;
    this.springV += (-this.spring * 210 - this.springV * 19) * dt; this.spring = clamp(this.spring + this.springV * dt, -0.34, 0.06);
    // getting hurt
    const hp = who?.health; if (hp !== undefined) { if (this.life !== null && hp < this.life - 2) { const k = clamp((this.life - hp) / 25, 0.4, 1.3); this.hitPV += (Math.random() < 0.7 ? -5.6 : 5) * k; this.hitYV += (Math.random() - 0.5) * 15 * k; } this.life = hp; }
    this.hitPV += (-this.hitP * 160 - this.hitPV * 15) * dt; this.hitP += this.hitPV * dt; this.hitYV += (-this.hitY * 160 - this.hitYV * 15) * dt; this.hitY += this.hitYV * dt;
    // shooting
    const fire = me ? who.lastShot : who?.fireT ?? 0, aims = ch.aim > 0.5; if (!this.first && aims && (me ? fire > this.fire : fire > this.fire + 0.05)) this.kick = Math.min(1.6, this.kick + (KICK[ch.weapon] ?? 0) * ANIM.recoil); this.fire = fire; this.kick = damp(this.kick, 0, 13, dt);
    if (ch.weapon !== this.weapon) { this.weapon = ch.weapon; if (ch.weapon && ch.weapon !== 'fists' && !this.first) this.draw = 1; } this.draw = Math.max(0, this.draw - dt / 0.36);
    // hitting
    if (ch.punchT > this.punchT + 0.01) { const w = ch.weapon, kind = w === 'bat' ? 'swing' : w === 'knife' ? 'stab' : LONG[w] || SMALL[w] ? 'push' : ['jab', 'cross', 'hook', 'cross'][this.hits++ % 4]; this.atk = { kind, t: 0, dur: kind === 'swing' ? ANIM.swing : kind === 'stab' ? ANIM.stab : ANIM.punch }; this.guard = 1.6; } this.punchT = Math.max(0, ch.punchT);
    if (this.atk && (this.atk.t += dt / this.atk.dur) >= 1) this.atk = null; this.guard = Math.max(0, this.guard - dt); if (who?.state === 'fight') this.guard = Math.max(this.guard, 0.3);
    // falling, lying and getting up
    const left = me ? who.stunT : who?.state === 'getup' || who?.state === 'stunned' ? who.stateT : null, alive = !who?.dead;
    if (fly) { this.theta = bx; this.down = 1; this.fall = null; this.rise = 0; this.fly = true; }
    else if (down) {
      if (this.down === 0 || this.fly || this.first) { let to = this.back && !(this.speed > 3.5 && !this.fly) ? -PI / 2 : PI / 2; if (this.fly) { this.theta = wrapAngle(this.theta); to = this.theta < 0 ? -PI / 2 : PI / 2; if (Math.abs(this.theta) < 0.4) to = this.back ? -PI / 2 : PI / 2; } this.fall = { t: this.first ? 1 : 0, from: this.fly ? this.theta : 0, to, h: this.fly ? this.pel.y : HIP, dur: this.fly ? 0.3 : ANIM.fall, low: this.fly }; this.down = 1; this.rise = 0; this.fly = false; }
      if (this.fall && this.fall.t < 1) this.fall.t = Math.min(1, this.fall.t + dt / this.fall.dur); if (alive && left !== null && left < ANIM.rise) this.rise = Math.max(this.rise, 1 - left / ANIM.rise);
    } else if (this.down) { this.fly = false; if (!this.fall) this.fall = { t: 1, from: 0, to: wrapAngle(this.theta) < 0 ? -PI / 2 : PI / 2, h: HIP, dur: 1 }; this.rise += dt / 0.3; if (this.rise >= 1) { this.down = 0; this.rise = 0; this.fall = null; this.theta = 0; this.back = !this.back; } }
  }

  // ---------- arms and legs ----------
  arm(i, w, x, z, b, y = 0) { if (w <= 0) return; const s = i ? 1 : -1, A = this.arms[i]; q1.copy(this.spine).multiply(euler(q2, x, y * s, z * s, 'XZY')); if (w >= 1) { A.q.copy(q1); A.b = b; } else { A.q.slerp(q1, w); A.b = lerp(A.b, b, w); } } // simple swing: x back and forth, z away from the body, b elbow, y turns the arm around itself
  hand(i, w, to, px, py, pz) { if (w <= 0) return; const A = this.arms[i], b = reach(q1, A.at, to, hold.set(px, py, pz), UPPER, FORE, true); if (w >= 1) { A.q.copy(q1); A.b = b; } else { A.q.slerp(q1, w); A.b = lerp(A.b, b, w); } } // hand to a place
  handAt(i, out) { const A = this.arms[i]; out.set(0, -FORE, 0).applyQuaternion(qi.setFromAxisAngle(X, -A.b)); out.y -= UPPER; return out.applyQuaternion(A.q).add(A.at); }
  onBody(x, y, z, out) { return out.set(x, y - HIP, z).applyQuaternion(this.spine).add(this.hip); } // a place that moves with the upper body

  // ---------- the pose ----------
  pose(dt, who, extra) {
    if (this.first) this.dt = dt; this.sense(dt, who); const ch = this.ch, t = this.t, sd = this.seed, is = this.is, gun = ch.weapon, me = who === G.player, long = LONG[gun], small = SMALL[gun], sp = this.speed;
    const up = this.ease('up', is === 'up'), cover = this.ease('cover', is === 'cover'), cuff = this.ease('cuff', is === 'cuff'), helm = this.ease('helm', is === 'helm', 30), sit = this.ease('sit', is === 'helm' && ch.legL.rotation.x < -1.1, 30), swim = this.ease('swim', !this.down && !!(who?.swimming), 6), air = this.ease('air', !this.ground && !this.down, 13), melee = !long && !small;
    const reload = me && who.reloadT > 0 && !who.vehicle ? 1 - who.reloadT / 1.1 : -1, aim = Math.max(ch.aim > 0.01 && !helm && !this.down ? smooth(0, 1, ch.aim) : 0, this.ease('load', reload >= 0 && !this.down, 14) * 0.55) * (long || small ? 1 : 0), guard = this.ease('guard', melee && gun !== 'bat' && this.guard > 0 && sp < 4 && !is && !this.down, 12), busy = Math.max(up, cover, cuff, helm);
    // --- walking and running: the feet stand still on the ground and the body travels over them
    const v = sp, run = smooth(1.7, 4, v), sprint = smooth(4.6, 7.4, v), stance = lerp(lerp(0.62, 0.36, run), 0.26, sprint), stride = Math.max(0.12, lerp(ANIM.stride, lerp(0.86, ANIM.strideRun, sprint), run) * Math.min(1, Math.sqrt(v / 1.1))), go = smooth(0.08, 0.5, v), pivot = (1 - go) * clamp(Math.abs(this.turn) * 0.4 - 0.15, 0, 1);
    this.phase = (this.phase + dt * (go > 0 ? (v * stance) / stride : 0) + dt * pivot * 1.5) % 1; const dx = v > 0.05 ? this.vx / v : 0, dz = v > 0.05 ? this.vz / v : 1, ph = this.phase, cyc = Math.cos(TAU * (ph + 0.5 - 0.05)), live = is === 'helm' ? 0.4 : 1;
    const breath = Math.sin(t * (1.5 + run)) * live, shift = wave(t * 0.35, sd) * (1 - go) * (1 - busy), atk = this.atk, k = atk ? atk.t : 0, hitK = atk ? smooth(0.08, 0.32, k) * (1 - smooth(0.45, 1, k)) : 0, wind = atk ? smooth(0, 0.1, k) * (1 - smooth(0.12, 0.3, k)) : 0;
    const hurt = who?.health !== undefined && !this.down ? 1 - smooth(12, 34, me ? who.health : who.health * 0.6) : 0, small2 = (1 - aim * 0.5) * (1 - cuff * 0.5);
    const hip = this.hip.set(shift * 0.025 - Math.cos(TAU * (ph - stance / 2)) * 0.018 * go * (1 - run), HIP - 0.004 - 0.008 * go - 0.03 * run - 0.03 * run * go * Math.cos(2 * TAU * (ph - stance / 2)) - guard * 0.055 - aim * 0.03 - cover * 0.07 - up * 0.02 - hurt * 0.03 + this.spring + breath * 0.003 + (guard ? Math.abs(Math.sin(t * 6)) * 0.012 * guard : 0), guard * 0.02 + hitK * 0.1 - cover * 0.05);
    let bend = 0.015 + ANIM.lean * run * (0.6 + 0.6 * sprint) * (dz > -0.3 ? 1 : -0.6) + this.lean * go + breath * 0.012 + cover * 0.42 + cuff * 0.12 + hurt * 0.16 + guard * 0.12 + this.hitP - this.spring * 0.9 + sit * -0.06, twist = (0.09 + 0.1 * run) * cyc * go * small2 + this.hitY + shift * 0.05, tilt = -shift * 0.03 - this.bank + Math.cos(TAU * (ph - stance / 2)) * 0.022 * go;
    if (cover) { const cough = Math.max(0, Math.sin(t * 2.3 + sd * 9)) ** 6 * Math.sin(t * 26); bend += cover * (0.1 * cough + 0.05 * wave(t * 2, sd)); twist += cover * 0.16 * wave(t * 1.4, sd + 2); }
    const pitch = this.aimPitch(who); twist = lerp(twist, twist * 0.4 + (long ? -0.6 : gun === 'spray' ? 0.25 : -0.12), aim); bend = lerp(bend, bend * 0.5 + pitch * 0.45 + 0.05 - this.kick * 0.07, aim); if (guard) twist = lerp(twist, -0.32, guard * (1 - hitK));
    if (atk) { const turn = { jab: -0.62, cross: 0.72, hook: 0.35, stab: 0.62, push: -0.5, swing: 0 }[atk.kind], start = { jab: 0.1, cross: -0.5, hook: -0.75, stab: -0.6, push: 0.1, swing: 0 }[atk.kind]; twist = lerp(lerp(twist, start, wind), turn, hitK); bend += hitK * 0.1; }
    let swing = 0; if (atk && atk.kind === 'swing') { swing = lerp(1.75, -1.7, smooth(0.14, 0.46, k)); const w = smooth(0, 0.12, k) * (1 - smooth(0.7, 1, k)); twist = lerp(twist, -swing * 0.5, w); bend = lerp(bend, 0.16, w); }
    if (air) { bend = lerp(bend, 0.12 + clamp(-this.vy * 0.02, -0.08, 0.2), air); twist *= 1 - air * 0.6; } if (extra?.crouch) { bend += extra.crouch * 0.65; hip.y -= extra.crouch * 0.3; }
    if (helm) { bend = lerp(bend, (sit ? 0.08 : 0.04) + (extra?.surge || 0), helm); tilt = lerp(tilt, extra?.roll || 0, helm); twist = lerp(twist, -this.steer * 0.12, helm); this.steer = damp(this.steer, extra?.steer || 0, 8, dt); }
    // --- where the whole body is: standing, swimming, falling or lying
    const pel = this.pel; let lie = 0, th = 0, roll = 0; pel.copy(hip);
    if (swim) { const fast = smooth(0.4, 2, sp); this.crawl = damp(this.crawl ?? 0, fast, 5, dt); const c = this.crawl; th = swim * (0.2 + 0.98 * c); pel.y += swim * (0.02 + 0.2 * c + 0.025 * Math.sin(t * 2)); pel.z -= swim * (0.05 + 0.4 * c); roll = swim * c * 0.22 * Math.sin(t * 5.4); bend *= 1 - swim * 0.8; twist *= 1 - swim; tilt *= 1 - swim; }
    if (this.down) {
      const f = this.fall; let y = 0.135; if (!f) { th = this.theta; lie = 1; y = damp(this.first ? HIP : pel.y0 ?? HIP, 0.24 + 0.66 * Math.abs(Math.cos(th)), 14, dt); }
      else { const e = f.t; th = lerp(f.from, f.to, f.low ? smooth(0, 1, e) : e * e * (1.12 - 0.12 * e)) ; y = lerp(f.h, 0.135, f.low ? smooth(0, 0.8, e) : e ** 1.7) + (e > 0.86 && e < 1 ? Math.sin(((e - 0.86) / 0.14) * PI) * 0.035 : 0); lie = f.low ? 1 : smooth(0.15, 0.85, e); this.theta = th; }
      const u = smooth(0, 1, this.rise); if (u) { th *= 1 - smooth(0.05, 0.62, u); y = u < 0.5 ? lerp(y, 0.5, smooth(0.05, 0.5, u)) : lerp(0.5, HIP - 0.012, smooth(0.5, 1, u)); lie *= 1 - smooth(0.12, 0.5, u); bend = lerp(bend, 0.75 * Math.sin(PI * smooth(0.2, 1, u)), 1 - lie); }
      pel.y0 = y; pel.set(0, y, -Math.sin(th) * 0.32 * lie); hip.set(0, y, 0); bend *= 1 - lie; twist *= 1 - lie; tilt *= 1 - lie;
    } else pel.y0 = undefined;
    euler(this.bq, th, 0, roll); euler(this.spine, bend, twist, tilt); const shake = this.down && who?.state === 'stunned' && who.stunKind === 'taser' && !this.rise ? 1 : 0;
    // --- head: keeps level, looks where it matters
    let ly = 0, lp = 0; if (me && !who.vehicle && !this.down) { ly = clamp(wrapAngle(G.cam.yaw - this.h), -1.05, 1.05) * (Math.abs(wrapAngle(G.cam.yaw - this.h)) > 2.3 ? 0 : 0.85); lp = clamp((G.cam.pitch - 0.2) * 0.5, -0.3, 0.35); }
    else if (!this.down && !is) { ly = clamp(wave(t * 0.42, sd * 5) * 1.5, -0.8, 0.8) * (1 - run * 0.7) * (1 - aim) * (1 - guard); lp = wave(t * 0.5, sd * 3) * 0.08; const P = G.player; if (P && who && !P.vehicle && sp < 2.4) { const x = P.pos.x - this.pos.x, z = P.pos.z - this.pos.z, d = Math.hypot(x, z), a = wrapAngle(Math.atan2(x, z) - this.h); if (d < 4.5 && Math.abs(a) < 1.35) ly = lerp(ly, clamp(a, -1, 1), smooth(4.5, 3, d) * (sd > 0.25 ? 1 : 0)); } }
    if (is === 'helm') ly = -(extra?.steer || 0) * -0.35; if (aim) { ly *= 1 - aim; lp = lerp(lp, pitch * 0.85, aim); } if (guard) ly *= 1 - guard;
    this.look = damp(this.look, ly, 7, dt); this.nod = damp(this.nod, lp + cuff * 0.42 + cover * 0.55 + (swim ? -swim * (0.12 + 0.8 * (this.crawl || 0)) : 0), 9, dt); const H = this.head; if (lie) { euler(H, (th > 0 ? -0.05 : 0.08), this.back ? 0.5 : th > 0 ? 1.15 : -0.6, 0); q1.copy(H); euler(H, this.nod, this.look, 0); H.slerp(q1, lie); } else euler(H, this.nod + bend * 0.25 + this.hitP * 0.8, this.look + twist * 0.15, tilt * 0.3 + (long ? aim * 0.1 : 0)); if (shake) H.multiply(euler(q1, Math.sin(t * 47) * 0.06, Math.sin(t * 39) * 0.06, 0));
    // --- legs
    qi.copy(this.bq).invert(); for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, L = this.legs[i], f = (ph + (i ? 0.5 : 0)) % 1; let along, lift, tip; const fwd = clamp(dz * 1.4, -0.6, 1);
      if (f < stance) { const q = f / stance; along = stride * (0.5 - q); lift = 0; tip = -0.3 * (1 - smooth(0, 0.2, q)) * (1 - run * 0.8) + smooth(0.55, 1, q) * lerp(0.5, 0.75, run); } else { const q = (f - stance) / (1 - stance), e = q * q * (3 - 2 * q); along = stride * (e - 0.5); lift = lerp(0.075, 0.2 + 0.14 * sprint, run) * Math.sin(PI * q ** 0.8); tip = lerp(lerp(0.5, 0.75, run), -0.3 * (1 - run * 0.6), smooth(0.1, 0.95, q)) + run * 0.85 * Math.sin(PI * q) * (1 - q); }
      tip *= go * fwd; lift = lift * go + pivot * 0.05 * Math.max(0, Math.sin(TAU * f)); const plant = 0.105 + (1 - go) * 0.012 + guard * 0.04 + aim * 0.035 * (1 - go) + cover * 0.03 - run * 0.045, stag = (1 - go) * (guard * s * 0.17 + aim * s * (long ? 0.15 : 0.06) + (sd - 0.5) * s * 0.07 + cover * s * 0.06), pv = tip > 0 ? 0.125 : -0.07, ct = Math.cos(tip), st = Math.sin(tip), yaw = s * (0.13 - run * 0.1) - (guard + aim * (long ? 1 : 0.3)) * (i ? 0 : 0.45) * (1 - go);
      const A = v5.set(s * plant + dx * along * go * 0.8, lift + 0.065 * ct + pv * st, stag + dz * along * go + pv + 0.065 * st - pv * ct); if (hip.y > A.y + 0.4 && !this.down) { const h2 = (A.x - hip.x - s * 0.1) ** 2 + (A.z - hip.z) ** 2, most = A.y + Math.sqrt(Math.max(0.05, REACH * REACH - h2)); if (most < hip.y && air < 0.5 && swim < 0.5) { hip.y = most; if (!swim) pel.y = most; } }
      L.foot = L.foot || new V(); L.foot.copy(A); L.tip = tip; L.yaw = yaw;
    }
    const low = hip.y; for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, L = this.legs[i], A = L.foot, F = this.feet[i]; if (this.down || th || swim) A.sub(pel).applyQuaternion(qi.copy(this.bq).invert()).add(hip);
      euler(q3, 0, twist * -0.3 * go, 0); L.at.set(s * 0.1, 0, 0).applyQuaternion(q3).add(hip); L.at.y = low; L.b = reach(L.q, L.at, A, hold.set(L.yaw * 1.1, 0, 1), THIGH, SHIN, false); euler(F, L.tip, L.yaw, 0);
      const set = (w, x, z, b, toe) => { if (w <= 0) return; euler(q1, x, 0, z * s, 'XYZ'); L.q.slerp(q1, w); L.b = lerp(L.b, b, w); q2.copy(q1).multiply(q3.setFromAxisAngle(X, b + toe)); F.slerp(q2, w); };
      if (air) { const lead = s > 0 ? 1 : 0, open = smooth(1, -5, this.vy); set(air, lerp(lead ? -1.05 : 0.35, lead ? -0.45 : -0.1, open), 0.06, lerp(lead ? 1.35 : 1.0, 0.45, open), lead ? 0.1 : 0.45); }
      if (sit) set(sit, -1.42, 0.12, 1.42, 0); if (swim) { const c = this.crawl || 0; set(swim, lerp(-0.55 + 0.35 * Math.sin(t * 3.2 + s * 1.5), 0.32 * Math.sin(t * 9 + (i ? PI : 0)), c), lerp(0.3, 0.04, c), lerp(0.9 + 0.4 * Math.sin(t * 3.2 + s * 1.5 + 1), 0.3 - 0.2 * Math.sin(t * 9 + (i ? PI : 0) + 0.8), c), 0.75); }
      if (lie) { const loose = this.fall ? 0 : 1, one = (i === 0) === sd > 0.5; set(lie, (th < 0 ? (one ? -0.42 : -0.03) : one ? 0.05 : -0.02) + loose * 0.6 * wave(t * 8, i + sd) + shake * 0.07 * Math.sin(t * 43 + i), 0.12 + (one ? 0.14 : 0.05), (one ? (th < 0 ? 0.85 : 0.5) : 0.08) + loose * (0.5 + 0.4 * wave(t * 7, i + 3)), th < 0 ? 0.45 : 1.1); }
    }
    // --- arms
    for (let i = 0; i < 2; i++) this.onBody(i ? SHOULDER : -SHOULDER, 1.48, 0, this.arms[i].at);
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, c = Math.cos(TAU * (ph + (i ? 0.5 : 0) - 0.05)), A = lerp(ANIM.armWalk, ANIM.armRun, run) * go * small2; // the arm swings against the leg on its own side
      this.arm(i, 1, A * c + 0.02 + go * 0.05 + run * 0.12 + breath * 0.012 - bend * 0.6, 0.15 + run * 0.06 + breath * 0.01 + shift * s * 0.03, lerp(0.15 + 0.13 * go * (1 - c), 1.3 - 0.22 * c, run), run * -0.25);
      if (air) this.arm(i, air, -0.45 - clamp(this.vy, -5, 5) * 0.05, 0.75 + clamp(-this.vy * 0.05, 0, 0.4), 0.75); if (swim) { const c2 = this.crawl || 0, w = t * 5.4 + (i ? PI : 0); if (c2 < 0.98) this.arm(i, swim, -0.85, 0.75 + 0.35 * Math.sin(t * 2.6), 0.55 + 0.3 * Math.cos(t * 2.6)); if (c2 > 0.02) this.arm(i, swim * c2, w % TAU, 0.12, 0.25 + 0.75 * Math.max(0, Math.sin(w))); }
      if (guard) this.hand(i, guard, v6.set(s * 0.12, hip.y + 0.55 + Math.sin(t * 5 + i) * 0.012, 0.3 + (i ? 0.09 : 0) + hip.z).clone(), s * 0.5, -1, 0);
      if (up) this.hand(i, up, this.onBody(s * 0.33 + wave(t * 3, i) * 0.012, 1.9 + wave(t * 5, i + sd) * 0.012, 0.09, grip), s, -0.5, -0.1); if (cover) this.hand(i, cover, this.onBody(s * (0.06 + 0.02 * Math.sin(t * 9 + i * 2)), 1.7 + 0.02 * Math.cos(t * 9), 0.17, grip), s * 0.7, -1, 0.2); if (cuff) this.hand(i, cuff, this.onBody(s * 0.045, 1.0, -0.17, grip), s, 0, -0.7);
      if (helm) { const a = this.steer * 0.9, r = 0.17; this.hand(i, helm, grip.set(s * r * Math.cos(a), 1.12 + s * r * Math.sin(a), 0.5), s * 0.5, -1, 0); }
      if (extra?.crouch) this.hand(i, extra.crouch * 0.8, this.onBody(s * 0.24, 1.15, 0.42, grip), s * 0.6, -1, 0);
      if (lie) { const loose = this.fall ? 1 - smooth(0.3, 1, this.fall.t) : 1, one = i === 0; this.arm(i, this.fall && !this.fall.low ? smooth(0, 0.4, this.fall.t) * Math.max(lie, 0.5) : lie, lerp(th < 0 ? 0.08 : one ? -0.1 : 0.05, -1.2 + wave(t * 7, i + sd) * 1.1, loose) + shake * 0.08 * Math.sin(t * 45 + i * 2), lerp(one ? 1.35 : 0.6, 0.9, loose), lerp(one ? 1.05 : 0.45, 0.6 + 0.4 * wave(t * 9, i + 2), loose), 1.5 * (1 - loose)); }
      if (this.rise > 0) { const u = smooth(0, 1, this.rise), w = smooth(0.1, 0.35, u) * (1 - smooth(0.6, 0.95, u)); if (i) this.hand(i, w, grip.set(0.34, 0.12, 0.16).sub(pel).applyQuaternion(qi.copy(this.bq).invert()).add(hip), 0.4, 0, -1); else this.hand(i, w, v6.copy(this.legs[0].foot).setY(this.legs[0].foot.y + 0.45).clone(), -0.6, 0, -1); }
    }
    this.weaponPose(dt, who, { aim, pitch, long, small, reload, run, go, cyc, swing, k, hitK, wind, busy: Math.max(busy, swim, this.down ? 1 : 0, air * 0.5), breath });
    this.first = false;
  }
  aimPitch(who) { // up or down towards the target
    let p = 0; if (who === G.player) p = clamp(G.cam.pitch, -0.7, 0.75); else if (who?.targetPos && who.target) { const a = who.targetPos(); if (a) p = clamp(-Math.atan2(a.y - who.pos.y, Math.hypot(a.x - who.pos.x, a.z - who.pos.z)), -0.6, 0.6); }
    return (this.ap = damp(this.ap ?? p, p, 14, this.dt));
  }

  // ---------- what is in the hands ----------
  weaponPose(dt, who, o) {
    const id = this.ch.weapon, gun = id && id !== 'fists' ? this.ch.weapons[id] : null, atk = this.atk, hip = this.hip, t = this.t; this.gun = gun; let free = 1 - o.busy; const q = gunQ;
    if (atk && !(atk.kind === 'swing' || atk.kind === 'stab')) { // fists
      const i = atk.kind === 'cross' ? 0 : 1, s = i ? 1 : -1, w = Math.max(o.hitK, o.wind * 0.7); if (atk.kind === 'hook') { const a = lerp(1.5, -0.25, smooth(0.1, 0.36, o.k)); grip.set(Math.sin(a) * 0.5, hip.y + 0.6, Math.cos(a) * 0.5 + 0.06); this.hand(i, w, grip, 1, 0.15, -0.4); } else { grip.set(s * lerp(0.2, 0.03, o.hitK), hip.y + lerp(0.5, 0.6, o.hitK), lerp(0.05, 0.72, o.hitK) + hip.z); this.hand(i, w, grip, s * 0.4, -1, 0); }
    }
    if (!gun) return; const A = this.arms[0]; let w = 0; // how much the weapon points somewhere by itself (the rest: it follows the hand)
    if (o.long) { // two hands: across the chest, or at the shoulder
      const a = o.aim, rpg = id === 'rpg', kick = this.kick, p = o.pitch - kick * 0.09 + (o.reload >= 0 ? -0.3 * Math.sin(PI * o.reload) : 0); w = free;
      hold.set(rpg ? -0.03 : 0.62, rpg ? 0.12 : -0.42 + 0.1 * o.run, rpg ? 1 : 0.7).normalize(); aimAt.set(0, -Math.sin(p), Math.cos(p)); aimAt.lerpVectors(hold, aimAt, a).normalize(); facing(q, aimAt, v3.set(0, 1, 0.25 * (1 - a) + Math.sin(p)));
      if (o.reload >= 0) q.multiply(q2.setFromAxisAngle(v3.set(0, 1, 0), -0.45 * Math.sin(PI * o.reload)));
      const c = Math.cos(p), s = Math.sin(p), up = rpg ? -0.09 : -0.045, out = 0.29 - kick * 0.05; v1.set(-0.18, hip.y + 0.555 + up * c - out * s, hip.z - 0.02 + up * s + out * c); if (rpg) v2.set(-0.24, hip.y + 0.47 + 0.012 * o.cyc * o.go, 0.27); else v2.set(-0.19 + 0.035 * o.cyc * o.go, hip.y + 0.26 + o.breath * 0.004, 0.2 + 0.02 * o.run); const H = v2.lerp(v1, a).clone();
      this.hand(0, w, H, -0.55, -1, -0.15); const y = -LONG[id], two = grip.set(0, y, 0.035).applyQuaternion(q).add(H), load = this.loadHand(o.reload, two, H, q, id); this.hand(1, w * (rpg ? Math.max(a, 0) : 1), load, 0.45, -1, 0);
    } else if (o.small && o.aim > 0) {
      const p = o.pitch - this.kick * 0.22 + (o.reload >= 0 ? -0.35 * Math.sin(PI * o.reload) : 0), c = Math.cos(p), s = Math.sin(p), one = id === 'spray', out = (one ? 0.5 : 0.47) - this.kick * 0.055 - (o.reload >= 0 ? 0.14 * Math.sin(PI * o.reload) : 0), up = 0.015 + this.kick * 0.025; w = o.aim * free;
      facing(q, aimAt.set(0, -s, c), v3.set(0, 1, s)); const H = v1.set(one ? -0.2 : -0.13, hip.y + 0.555 + up * c - out * s, hip.z + up * s + out * c).clone(); this.hand(0, w, H, -0.5, -1, 0); if (!one) this.hand(1, w, this.loadHand(o.reload, grip.set(0.025, -0.025, -0.02).applyQuaternion(q).add(H), H, q, id), 0.5, -1, 0);
    } else if (id === 'bat') { // over the shoulder, both hands when swinging
      const sw = atk && atk.kind === 'swing' ? smooth(0, 0.12, o.k) * (1 - smooth(0.72, 1, o.k)) : 0; w = free; const H = v1.set(-0.27, hip.y + 0.3 + 0.015 * o.cyc * o.go, 0.22 + 0.03 * o.cyc * o.go); aimAt.set(0.02, 0.8, -0.6);
      if (sw) { const a = o.swing, b = a + lerp(1.25, -0.5, smooth(0.16, 0.44, o.k)); H.lerp(v2.set(-Math.sin(a) * 0.36, hip.y + lerp(0.52, 0.3, smooth(0.14, 0.4, o.k)), Math.cos(a) * 0.32 + 0.12), sw); aimAt.lerp(v2.set(-Math.sin(b), lerp(0.75, 0.02, smooth(0.14, 0.32, o.k)), Math.cos(b)), sw); }
      const at = H.clone(); facing(q, aimAt.normalize(), v3.set(0, 0.35, 1)); this.hand(0, w, at, -0.7, -1, -0.2); if (sw) this.hand(1, w * sw, grip.copy(aimAt).multiplyScalar(-0.085).add(at), 0.6, -1, 0);
    } else if (id === 'knife') { // low and ready, then a quick thrust
      const st = atk ? Math.max(o.hitK, o.wind) : 0, near = Math.max(st, this.w.guard || 0); w = near * free; if (w) { const H = v1.set(lerp(-0.22, -0.3, o.wind), hip.y + 0.32, lerp(0.26, 0.0, o.wind)); H.lerp(v2.set(-0.03, hip.y + 0.46, 0.68), o.hitK); const at = H.clone(); facing(q, aimAt.set(0.1, 0.12 * (1 - o.hitK), 1).normalize(), v3.set(0, 1, 0)); this.hand(0, w, at, -0.6, -1, -0.3); }
    }
    if (this.draw > 0 && free > 0) { const d = Math.sin(PI * Math.min(1, this.draw)) * free * 0.9 + (this.draw > 0.5 ? 0.1 : 0); this.hand(0, d, this.onBody(-0.25, o.long || id === 'bat' ? 1.55 : 0.98, o.long || id === 'bat' ? -0.16 : -0.04, grip), -0.8, 0, -0.8); w *= 1 - d * 0.7; }
    // the weapon follows the hand
    this.handAt(0, grip); q3.copy(A.q).multiply(qi.setFromAxisAngle(X, -A.b)); if (w < 1) q3.slerp(q, w); else q3.copy(q); this.gunQ = (this.gunQ || new Q()).copy(q3); this.gunAt = (this.gunAt || new V()).set(0, -HAND, 0).applyQuaternion(q3).add(grip);
  }
  loadHand(k, hand, H, q, id) { // the left hand fetches a new magazine and pushes it in
    if (k < 0) return hand; const mag = v2.set(0, id === 'rpg' ? -0.75 : id === 'pistol' ? -0.02 : id === 'shotgun' ? -0.1 : -0.15, id === 'rpg' ? 0.1 : -0.12).applyQuaternion(q).add(H).clone(), belt = this.onBody(0.2, 0.98, 0.1, v3).clone(), a = smooth(0.05, 0.2, k), b = smooth(0.25, 0.42, k), c = smooth(0.48, 0.66, k), d = smooth(0.78, 0.95, k);
    if (k > 0.68 && k < 0.74) this.kick = Math.max(this.kick, 0.25); return hand.lerp(mag, a).lerp(belt, b).lerp(mag, c).lerp(v3.set(0.025, id === 'pistol' || id === 'taser' ? -0.025 : -(LONG[id] || 0), 0.0).applyQuaternion(q).add(H), d);
  }

  // ---------- put it on the model for one picture, and take it off again ----------
  apply() {
    const ch = this.ch, j = this.j, K = this.keep, hip = this.hip, put = (o) => { K.push(o, o.position.x, o.position.y, o.position.z, o.rotation.x, o.rotation.y, o.rotation.z); return o; }; K.length = 0;
    const b = put(ch.body); b.quaternion.copy(this.bq); b.position.copy(this.pel).sub(v1.copy(hip).applyQuaternion(this.bq));
    const t = put(ch.torso); t.quaternion.copy(this.spine); t.position.set(0, 0.28, 0).applyQuaternion(this.spine).add(hip);
    const h = put(ch.head); h.quaternion.copy(this.spine).slerp(q1.identity(), 0.6).multiply(this.head); h.position.set(0, 0.685, 0.004).applyQuaternion(this.spine).add(hip).add(v1.set(0, 0.115, 0).applyQuaternion(h.quaternion));
    for (let i = 0; i < 2; i++) {
      const a = put(i ? ch.armR : ch.armL), A = this.arms[i], l = put(i ? ch.legR : ch.legL), L = this.legs[i]; a.position.copy(A.at); a.quaternion.copy(A.q); j.elbow[i].rotation.x = -A.b; l.position.copy(L.at); l.quaternion.copy(L.q); j.knee[i].rotation.x = L.b; j.foot[i].quaternion.copy(q1.copy(L.q).multiply(q2.setFromAxisAngle(X, L.b)).invert()).multiply(this.feet[i]);
    }
    if (this.gun && this.gunQ && this.gun.parent === ch.armR) { const g = put(this.gun), A = this.arms[1]; q1.copy(A.q).invert(); g.quaternion.copy(q1).multiply(this.gunQ); g.position.copy(this.gunAt).sub(A.at).applyQuaternion(q1); }
  }
  restore() { const K = this.keep; for (let i = 0; i < K.length; i += 7) { K[i].position.set(K[i + 1], K[i + 2], K[i + 3]); K[i].rotation.set(K[i + 4], K[i + 5], K[i + 6]); } K.length = 0; }
}

// ---------- someone at the wheel of a car (0,0,0 is the middle of the head) ----------
export class Driver {
  constructor(part, L, mat, seat, wheel) {
    this.group = new THREE.Group(); this.group.position.set(...seat); const mesh = (k) => { const o = new THREE.Mesh(part(k, L), mat); this.group.add(o); return o; };
    this.torso = mesh('torso'); this.head = mesh('head'); this.up = [mesh('upL'), mesh('upR')]; this.lo = [mesh('loL'), mesh('loR')].map((o, i) => { this.up[i].add(o); o.position.y = -UPPER; return o; }); this.wheel = new V(wheel[0] - seat[0], wheel[1] - seat[1], wheel[2] - seat[2]); this.steer = this.back = this.g = 0; this.t = Math.random() * 20;
  }
  pose(dt, v, roll, pitch) {
    this.t += dt; this.steer = damp(this.steer, v.steerVis || 0, 12, dt); this.back = damp(this.back, v.speed < -1 ? 1 : 0, 5, dt); const st = this.steer, bk = this.back, t = this.t; euler(this.torso.quaternion, -0.1 + pitch * 2.2 + Math.sin(t * 1.5) * 0.008, bk * -0.35 + st * 0.05, clamp(-roll * 2.4, -0.2, 0.2)); const q = this.torso.quaternion, b = v1.set(0, -0.8, -0.05).clone(); this.torso.position.set(0, 0.28, 0).applyQuaternion(q).add(b);
    this.head.position.set(0, 0.685, 0).applyQuaternion(q).add(b); euler(this.head.quaternion, 0.02 + pitch * 1.2, st * 0.4 - bk * 1.0 + wave(t * 0.5, 1) * 0.12, roll * 1.5); this.head.position.add(v1.set(0, 0.115, 0).applyQuaternion(this.head.quaternion));
    for (let i = 0; i < 2; i++) { const s = i ? 1 : -1, a = st * 1.1 + 0.25 * s, at = v6.set(s * SHOULDER, 0.56, 0).applyQuaternion(q).add(b).clone(), c = Math.cos(a) * 0.165 * s, y = Math.sin(a) * 0.165 * s; const bend = reach(this.up[i].quaternion, at, grip.set(this.wheel.x + c, this.wheel.y + y * 0.92 + 0.01, this.wheel.z - y * 0.39 - 0.02), hold.set(s * 0.45, -1, -0.1), UPPER, FORE, true); this.up[i].position.copy(at); this.lo[i].rotation.x = -bend; }
  }
}
