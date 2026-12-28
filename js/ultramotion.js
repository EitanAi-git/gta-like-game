// Ultra graphics: how things move. Springs in the cars, boats on the swell, the helicopter leaning into its turns, and
// pickups, arrows and doors that ease in and out. Everything is put back right after each picture (see ultraanim.js).
import * as THREE from 'three';
import { G } from './state.js';
import { clamp, damp } from './util.js';
import { smooth } from './ultrashape.js';

export const MOTION = { squat: 1.5, sway: 1.7, bump: 1, swell: 1 };
const _a = new THREE.Matrix4(), _b = new THREE.Matrix4(), _s = new THREE.Vector3(), PI = Math.PI;
const spring = (o, k, to, stiff, soft, dt) => { const v = k + 'V'; o[v] = (o[v] || 0) + ((to - (o[k] || 0)) * stiff - (o[v] || 0) * soft) * dt; return (o[k] = (o[k] || 0) + o[v] * dt); };

export class Motion {
  constructor(far) { this.far = far; this.keep = []; this.items = new Map(); this.ghosts = []; this.doors = new Map(); this.boats = new Map(); this.tidy = 0; this.disc = null; }
  put(o) { this.keep.push([o, o.position.clone(), o.rotation.clone(), o.scale.clone()]); return o; }
  restore() { for (let i = this.keep.length - 1; i >= 0; i--) { const [o, p, r, s] = this.keep[i]; o.position.copy(p); o.rotation.copy(r); o.scale.copy(s); } this.keep.length = 0; }

  // ---------- cars: the body rides on springs, the wheels stay on the road ----------
  car(v, c, dt) {
    const b = this.put(v.m.body), n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n, sp = Math.abs(v.speed), on = v.driver && !v.dead, t = (c.time = (c.time ?? v.id * 3.7) + dt), side = Math.max(-1, Math.min(1, v.slip * 0.04));
    if (c.last !== undefined && dt > 0) { const jolt = v.speed - c.last; if (Math.abs(jolt) > 4 && Math.abs(jolt) < 80) { c.pV = (c.pV || 0) - clamp(jolt * 0.045, -0.9, 0.9); c.yV = (c.yV || 0) + Math.min(0.9, Math.abs(jolt) * 0.03); } } c.last = v.speed; // a crash rocks the car
    const seated = v.driver ? 1 : 0; if (c.seated !== undefined && c.seated !== seated) { c.yV = (c.yV || 0) + (seated ? -0.22 : 0.16); c.rV = (c.rV || 0) + (seated ? -0.12 : 0.09); } c.seated = seated; // someone gets in or out
    const road = sp > 1 && !v.dead ? (Math.sin(t * 11 + v.pos.x * 0.7) + Math.sin(t * 17.3 + v.pos.z * 0.9)) * 0.0035 * Math.min(1, sp / 18) * MOTION.bump : 0, soft = v.T.mass > 2000 ? 0.75 : 1;
    for (let i = 0; i < n; i++) { spring(c, 'p', clamp(v.pitch * MOTION.squat, -0.075, 0.075) + (v.dead ? 0.03 : 0), 95 * soft, 9, h); spring(c, 'r', clamp(v.roll * MOTION.sway + side * 0.03, -0.1, 0.1) + (v.dead ? 0.035 : 0), 80 * soft, 8, h); spring(c, 'y', road - (v.dead ? 0.07 : 0), 130 * soft, 10, h); }
    c.p = clamp(c.p, -0.11, 0.11); c.r = clamp(c.r, -0.13, 0.13); c.y = clamp(c.y, -0.09, 0.09); const idle = on && sp < 3 ? 0.0009 * (1 - sp / 3) : 0;
    b.rotation.x = c.p + Math.sin(t * 61) * idle * 0.4; b.rotation.z = c.r + Math.sin(t * 53) * idle; b.position.y += c.y + Math.sin(t * 71) * idle * 0.8;
    // the back wheels stop turning when the handbrake is on
    const w = v.m.wheels, lock = !!v.ctrl.handbrake && !!v.driver && sp > 2; if (w.length === 4) { c.slide = (c.slide || 0) + (lock ? (v.speed * dt) / 0.36 : 0); if (c.slide) for (const o of w) if (o.parent.position.z < 0) this.put(o).rotation.x -= c.slide; }
  }

  // ---------- boats: a slow swell on top, and a harder slap when going fast. riders move along ----------
  boat(v, dt, riders) {
    let c = this.boats.get(v); if (!c) this.boats.set(v, (c = { t: v.id * 2.1 })); c.t += dt; const t = c.t, k = (MOTION.swell * 1.3) / (1 + v.T.mass / 2600), sp = Math.abs(v.speed), fast = Math.min(1, sp / 16), b = v.m.body, n = Math.max(1, Math.ceil(dt / 0.015));
    if (!v.dead && fast > 0.3 && (c.slap = (c.slap ?? 1) - dt) <= 0) { c.slap = 0.5 + Math.random() * 1.3 - fast * 0.3; c.pV = (c.pV || 0) - 0.55 * fast * k; c.yV = (c.yV || 0) + 0.7 * fast * k; }
    for (let i = 0; i < n; i++) { spring(c, 'p', 0, 34, 6, dt / n); spring(c, 'y', 0, 40, 6, dt / n); spring(c, 'r', clamp(-v.av * sp * 0.004, -0.09, 0.09), 22, 4, dt / n); }
    this.put(b); v.root.updateWorldMatrix(true, false); _a.copy(v.root.matrixWorld); const y = c.y + (Math.sin(t * 0.8 + v.pos.x * 0.05) * 0.055 + Math.sin(t * 1.37) * 0.025) * k, p = c.p + Math.sin(t * 0.8 + 0.9) * 0.022 * k, r = c.r + Math.sin(t * 0.63 + 2) * 0.03 * k;
    b.position.y += y; b.rotation.x += p; b.rotation.z += r; b.updateMatrix(); const ride = riders(v); for (const o of ride) { this.put(o); o.updateMatrix(); _b.copy(_a).invert().premultiply(b.matrix).premultiply(_a); o.matrix.premultiply(_b); o.matrix.decompose(o.position, o.quaternion, _s); }
    return { roll: -(v.root.rotation.z + r) * 0.75, surge: -(v.root.rotation.x + p) * 0.7, steer: v.steerVis || 0 };
  }

  // ---------- the police helicopter ----------
  heli(dt) {
    const h = G.heli; if (!h || h.removed) { if (this.disc) { this.disc.removeFromParent(); this.hv = null; } return; } const g = this.put(h.g), s = Math.sin(h.h), c = Math.cos(h.h), f = h.vel.x * s + h.vel.z * c, r = h.vel.x * c - h.vel.z * s, o = (this.hv ||= { t: 0, h: h.h }); o.t += dt;
    spring(o, 'p', clamp(0.03 + f * 0.013, -0.3, 0.38), 9, 4.2, Math.min(dt, 0.05)); spring(o, 'r', clamp(-r * 0.016, -0.4, 0.4), 9, 4.2, Math.min(dt, 0.05)); const hover = h.dead ? 0 : 1; g.rotation.order = 'YXZ'; g.rotation.set(o.p + Math.sin(o.t * 1.1) * 0.012 * hover + (h.dead ? 0.25 * Math.sin(o.t * 5) : 0), h.h, o.r + Math.sin(o.t * 0.83) * 0.016 * hover + (h.dead ? 0.3 * Math.sin(o.t * 4.1) : 0)); g.position.y += Math.sin(o.t * 0.9) * 0.22 * hover;
    if (!this.disc) { this.disc = new THREE.Mesh(new THREE.RingGeometry(0.5, 5.5, 40), new THREE.MeshBasicMaterial({ color: 0x15181b, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide })); this.disc.rotation.x = -PI / 2; this.disc.position.y = 1.58; } if (this.disc.parent !== h.g) h.g.add(this.disc); // the blur of the fast blades
  }

  // ---------- pickups, mission arrows, doors, the treasure chest ----------
  things(cam, dt) {
    const now = new Set();
    for (const p of G.pickups) {
      now.add(p); let c = this.items.get(p); if (!c) this.items.set(p, (c = { t: this.ready ? 0 : 9, hidden: p.hidden })); if (c.hidden && !p.hidden) c.t = 0; if (!c.hidden && p.hidden) this.ghost(p, cam); c.hidden = p.hidden; if (p.hidden || cam.distanceToSquared(p.pos) > 6400) continue;
      c.t += dt; const m = this.put(p.mesh), a = Math.min(1, c.t / 0.5), pop = 1 - (1 - a) ** 3 * Math.cos(a * 9), late = !p.respawn && p.ttl < 4 ? 0.8 + 0.2 * Math.abs(Math.sin(p.ttl * 5)) * smooth(0, 0.4, p.ttl) : 1, bob = Math.sin(G.time * 2.1 + p.spawnX); m.scale.setScalar(Math.max(0.02, pop * late * (p.respawn ? 1 : smooth(0, 0.35, p.ttl)))); m.position.y = p.baseY + bob * 0.09 + Math.sin(PI * a) * 0.35 * (a < 1 ? 1 : 0); m.rotation.set(Math.sin(G.time * 1.7 + p.spawnZ) * 0.12, m.rotation.y + Math.sin(G.time * 1.3 + p.spawnX) * 0.35, Math.cos(G.time * 1.5 + p.spawnX) * 0.1);
    }
    for (const p of this.items.keys()) if (!now.has(p)) { if (!this.items.get(p).hidden && p.ttl > 0) this.ghost(p, cam); this.items.delete(p); }
    this.ghosts = this.ghosts.filter((g) => { g.t += dt / 0.32; if (g.t >= 1) { g.m.removeFromParent(); return false; } const P = G.player.worldPos(), k = g.t * g.t; g.m.position.set(g.x + (P.x - g.x) * k, g.y + Math.sin(PI * Math.min(1, g.t * 1.2)) * 0.5 + (P.y + 1 - g.y) * k, g.z + (P.z - g.z) * k); g.m.rotation.y += dt * 14; g.m.scale.setScalar(Math.max(0.02, 1.15 * (1 - k))); return true; }); // it flies to you and shrinks
    for (const m of G.markers) if (m.arrow && m.g.visible) { const a = this.put(m.arrow), t = (G.time * 1.25) % 1, j = 4 * t * (1 - t), land = Math.max(0, 1 - Math.min(t, 1 - t) * 9); a.position.y = (m.follow ? 0 : m.g.children[0].geometry.parameters.height + 1.2) - 0.18 + j * 0.42; a.scale.set(1 + land * 0.16, 1 - land * 0.2, 1 + land * 0.16); }
    // doors start and stop gently; fully open and fully closed stay exactly where they were
    for (const o of G.scene.children) if (o.userData.ry !== undefined && o.visible) { const f = clamp(Math.abs(o.rotation.y - o.userData.ry) / 1.75, 0, 1), c = this.doors.get(o) || { f, g: f }; this.doors.set(o, c); if (dt > 0 && Math.abs(f - c.f) > 1e-5) c.open = f > c.f; c.f = f; if (f <= 0 || f >= 1) { c.g = f; continue; } c.g = damp(c.g, c.open ? f * f : 1 - (1 - f) ** 2, 28, dt); this.put(o).rotation.y = o.userData.ry + Math.sign(o.rotation.y - o.userData.ry) * 1.75 * c.g; }
    const ch = G.world?.poi?.chest; if (ch) { const f = clamp(-ch.lid.rotation.x / 1.9, 0, 1); if (f > 0.001 && f < 0.999) this.put(ch.lid).rotation.x = -1.9 * (f * f + Math.sin(f * PI) * 0.06 * f); }
    if ((this.tidy += dt) > 5) { this.tidy = 0; for (const o of this.doors.keys()) if (!o.parent) this.doors.delete(o); for (const v of this.boats.keys()) if (v.removed) this.boats.delete(v); } this.ready = true;
  }
  ghost(p, cam) { if (this.ghosts.length > 5 || cam.distanceToSquared(p.pos) > 900 || G.player.dead || G.player.worldPos().distanceTo(p.pos) > 5) return; const m = p.mesh.clone(); m.visible = true; G.scene.add(m); this.ghosts.push({ m, t: 0, x: p.pos.x, y: p.pos.y, z: p.pos.z }); }
  dispose() { this.restore(); for (const g of this.ghosts) g.m.removeFromParent(); this.ghosts = []; if (this.disc) { this.disc.removeFromParent(); this.disc.geometry.dispose(); this.disc.material.dispose(); } }
}
