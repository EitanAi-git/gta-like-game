// Collectable pickups: cash, health, armor, ammo.
import * as THREE from 'three';
import { G } from './state.js';
import { groundHeight } from './world.js';
import { cashTexture } from './textures.js';
import { fmtMoney } from './util.js';

let mats = null;
function getMats() {
  if (mats) return mats;
  const glow = (c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.35, roughness: 0.4 });
  mats = {
    cash: new THREE.MeshStandardMaterial({ map: cashTexture(), emissive: 0x2a7a2a, emissiveIntensity: 0.3 }),
    white: glow(0xffffff), red: glow(0xe02020), blue: glow(0x2a6cff), ammo: glow(0xd9a400),
  };
  return mats;
}
const geo = {
  cash: new THREE.BoxGeometry(0.5, 0.22, 0.32),
  box: new THREE.BoxGeometry(0.5, 0.5, 0.5),
  crossA: new THREE.BoxGeometry(0.52, 0.16, 0.16), crossB: new THREE.BoxGeometry(0.16, 0.52, 0.16),
  shield: new THREE.BoxGeometry(0.5, 0.6, 0.15),
};

export function spawnPickup(type, x, z, amount = 0, opts = {}) {
  const m = getMats();
  const g = new THREE.Group();
  if (type === 'cash') g.add(new THREE.Mesh(geo.cash, m.cash));
  else if (type === 'health') { const b = new THREE.Mesh(geo.box, m.white); const a = new THREE.Mesh(geo.crossA, m.red); a.position.z = 0.26; const c = new THREE.Mesh(geo.crossB, m.red); c.position.z = 0.26; g.add(b, a, c); }
  else if (type === 'armor') g.add(new THREE.Mesh(geo.shield, m.blue));
  else g.add(new THREE.Mesh(geo.box, m.ammo));
  const y = opts.y ?? groundHeight(x, z);
  g.position.set(x, y + 0.6, z);
  G.scene.add(g);
  const p = { type, amount, mesh: g, pos: g.position, baseY: y + 0.6, ttl: opts.ttl ?? 60, respawn: opts.respawn || 0, spawnX: x, spawnZ: z, hidden: false, hideT: 0, weapon: opts.weapon };
  G.pickups.push(p);
  return p;
}

export function updatePickups(dt) {
  const P = G.player;
  const pp = P.worldPos();
  for (const p of G.pickups) {
    if (p.hidden) {
      p.hideT -= dt;
      if (p.hideT <= 0) { p.hidden = false; p.mesh.visible = true; }
      continue;
    }
    p.mesh.rotation.y += dt * 2;
    p.mesh.position.y = p.baseY + Math.sin(G.time * 3 + p.spawnX) * 0.12;
    if (!p.respawn) { p.ttl -= dt; if (p.ttl <= 0) { p.dead = true; continue; } }
    if (P.dead) continue;
    const r = P.vehicle ? 2.8 : 1.4;
    if (Math.hypot(p.pos.x - pp.x, p.pos.z - pp.z) > r || Math.abs(p.pos.y - pp.y) > 2.2) continue;
    let ok = true;
    if (p.type === 'cash') { P.addMoney(p.amount); G.hud.notify('+' + fmtMoney(p.amount), '#7dff8a'); }
    else if (p.type === 'health') { if (P.health >= 100) ok = false; else { P.health = 100; G.hud.notify('Health restored', '#ff8080'); } }
    else if (p.type === 'armor') { if (P.armor >= 100) ok = false; else { P.armor = 100; G.hud.notify('Body armor', '#80b0ff'); } }
    else if (p.type === 'ammo') { const w = p.weapon || 'pistol'; const inv = P.inv[w]; if (!inv.owned) { inv.owned = true; } inv.ammo += p.amount; G.hud.notify(`+${p.amount} ${w.toUpperCase()} ammo`, '#ffd34d'); }
    if (!ok) continue;
    G.audio && G.audio.pickup();
    if (p.respawn) { p.hidden = true; p.hideT = p.respawn; p.mesh.visible = false; }
    else p.dead = true;
  }
  if (G.pickups.some((p) => p.dead)) {
    for (const p of G.pickups) if (p.dead) G.scene.remove(p.mesh);
    G.pickups = G.pickups.filter((p) => !p.dead);
  }
}
