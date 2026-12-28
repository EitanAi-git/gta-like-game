// Leaves things out of the shadow map when their shadow can't land anywhere on the screen. The picture stays the same.
// A shadow falls along the sunlight, so an object and the place where its shadow lands form a tilted tube:
// if that whole tube is outside the view, nobody can see the shadow.
import * as THREE from 'three';
import { G } from './state.js';

const FLOOR = -20; // nothing visible lies lower than this
const view = new THREE.Frustum(), pv = new THREE.Matrix4(), ball = new THREE.Sphere(), L = new THREE.Vector3();
let far = 0, told = null;
export const onCaster = (f) => { told = f; }; // f(middle, radius) is called for everything that goes into the shadow map
function light() { const s = G.sky.sun; return L.copy(s.position).sub(s.target.position).normalize(); }

export function initShadowCull(sun) {
  const f = sun.shadow.getFrustum(), inLight = f.intersectsObject;
  // three.js asks this once for every object it could draw into the shadow map
  f.intersectsObject = function (o) { if (!inLight.call(this, o) || (G.sky && !lands(o))) return false; if (told && far) told(ball.center, ball.radius); return true; };
}
// once per frame, after the camera and the sun have moved
export function updateShadowCull() {
  const cam = G.camera; cam.updateMatrixWorld(); view.setFromProjectionMatrix(pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); light(); far = 1;
}
function lands(o) {
  if (!far) return true;
  if (o.boundingSphere !== undefined) { if (o.boundingSphere === null) o.computeBoundingSphere(); ball.copy(o.boundingSphere); } else { if (o.geometry.boundingSphere === null) o.geometry.computeBoundingSphere(); ball.copy(o.geometry.boundingSphere); }
  ball.applyMatrix4(o.matrixWorld);
  const c = ball.center, r = ball.radius + 1.5, t = Math.max(0, c.y + r - FLOOR) / L.y, x = c.x - L.x * t, y = c.y - L.y * t, z = c.z - L.z * t;
  for (const p of view.planes) if (p.distanceToPoint(c) < -r && p.normal.x * x + p.normal.y * y + p.normal.z * z + p.constant < -r) return false;
  return true;
}

// The same for a patch of trees or lamps, looked at from above and with some room, because those lists are only
// rebuilt when the camera has moved or turned a little. (fx, fz) = view direction, half = half the view angle.
const TALL = 30, DROP = 30;
export function patchLands(x, z, r, cam, fx, fz, half) {
  const T = G.sky.sun.target.position, flat = Math.hypot(L.x, L.z) || 1e-6, dx = x - T.x, dz = z - T.z, R = r + 10;
  if (Math.abs((dx * L.z - dz * L.x) / flat) > 90 + R) return false; // outside the area that gets shadows
  if (Math.abs(((dx * L.x + dz * L.z) / flat) * L.y) > 90 + R + TALL + DROP) return false;
  const len = Math.min(((TALL + DROP) * flat) / L.y, 260), n = Math.ceil(len / 10), sx = -L.x / flat, sz = -L.z / flat;
  for (let i = 0; i <= n; i++) {
    const s = (len * i) / (n || 1), a = x + sx * s - cam.x, b = z + sz * s - cam.z, d = Math.hypot(a, b);
    if (d < R + 12) return true;
    if (Math.acos(Math.max(-1, Math.min(1, (a * fx + b * fz) / d))) < half + Math.asin(Math.min(1, (R + 5) / d))) return true;
  }
  return false;
}
export const sunMoved = (o) => { light(); return Math.abs(L.x - o.x) + Math.abs(L.y - o.y) + Math.abs(L.z - o.z) > 0.02 ? (o.copy(L), true) : false; };
