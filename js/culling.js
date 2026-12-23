// Skips drawing and animating people and cars that can't be seen: off screen, or fully behind buildings.
// They keep moving and thinking, so gameplay is unchanged.
import * as THREE from 'three';
import { G } from './state.js';
import { lineOfSight } from './world.js';

const fr = new THREE.Frustum(), pv = new THREE.Matrix4(), sph = new THREE.Sphere();
function blocked(c, p, w, h) {
  // middle, both sides and the top, a bit wider than the object so it shows just before it comes into view
  const dx = p.x - c.x, dz = p.z - c.z, l = Math.hypot(dx, dz) || 1, sx = (dz / l) * w, sz = (-dx / l) * w;
  return !lineOfSight(c.x, c.y, c.z, p.x, p.y + 1, p.z) && !lineOfSight(c.x, c.y, c.z, p.x + sx, p.y + 1.3, p.z + sz)
    && !lineOfSight(c.x, c.y, c.z, p.x - sx, p.y + 1.3, p.z - sz) && !lineOfSight(c.x, c.y, c.z, p.x, p.y + h, p.z);
}
function test(o, c, r, w, h, keep) {
  const d = c.distanceTo(o.pos);
  if (d < 14) { o.hidden = false; return; }
  sph.center.set(o.pos.x, o.pos.y + 1, o.pos.z); sph.radius = r;
  if (!fr.intersectsSphere(sph)) { o.hidden = d > keep; o.blockN = 0; o.seeT = 0; return; } // near ones still cast shadows into view
  if (d < 24) { o.hidden = false; return; }
  if ((o.seeT ?? 0) > G.time) return;
  if (o.seeT === 0) o.hidden = false; // just came on screen: show it until proven hidden
  o.seeT = G.time + 0.12 + Math.random() * 0.08;
  if (blocked(c, o.pos, w, h)) { if (++o.blockN >= 2) o.hidden = true; } else { o.hidden = false; o.blockN = 0; }
}
export function updateCulling() {
  const cam = G.camera, c = cam.position, keep = G.quality === 'low' ? 16 : 45;
  cam.updateMatrixWorld();
  fr.setFromProjectionMatrix(pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  for (const p of G.peds) { p.blockN ??= 0; test(p, c, 2.2, 1.4, 2.2, keep); }
  for (const v of G.vehicles) { v.blockN ??= 0; if (v.driver === 'player') { v.hidden = false; continue; } test(v, c, v.T.len / 2 + 2, v.T.len / 2 + 1.2, v.T.hgt + 1, keep); }
}
