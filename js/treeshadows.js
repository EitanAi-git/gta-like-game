// Ultra graphics: keeps the shadows of trees and plants instead of drawing all of them again for every picture.
// They are redrawn piece by piece, a tenth each frame, so a complete fresh set is ready every 10 frames.
// People, cars and buildings still throw a new shadow in every frame, on top of the kept ones.
import * as THREE from 'three';
import { G } from './state.js';
import { shadowPatches, swapped } from './scatter.js';
import { onCaster } from './shadowcull.js';

const FRAMES = 10, REACH = 8;   // redraw over 10 frames, or fewer when the player covers more than 8 m in that time
const START = 60000, STOP = 40000; // only worth it with this many triangles of trees in the area
const AREA = 180;               // the shadow map covers 180 x 180 m
let R = null, shadow = null, draw = null;
let kept = null, next = null;   // { rt, pos, to }: a finished set, and the one being drawn
let job = null, wait = 0, inUse = false, slice = false, fresh = true;
let rects = [], before = [], recording = false;
const meshes = new Map(), last = new THREE.Vector3(1e9, 0, 0), step = new THREE.Vector3();
const _v = new THREE.Vector3(), savePos = new THREE.Vector3(), saveTo = new THREE.Vector3(), none = { test: () => false };
const pretend = { visible: true, layers: none, children: [] }; // stands in for the scene, with only the wanted objects

export function initTreeShadows(renderer, sun) {
  swapped.push(resetTreeShadows); R = renderer; shadow = sun.shadow; const map = renderer.shadowMap; draw = map.render;
  map.render = function (lights, scene, camera) {
    if (lights.length !== 1 || lights[0] !== sun) return draw.call(this, lights, scene, camera);
    if (slice) { slice = false; drawSlice(lights, camera); }
    if (inUse) drawMoving(lights, scene, camera); else { fresh = true; draw.call(this, lights, scene, camera); }
  };
  onCaster((c, r) => { // remember which part of the map every moving thing touches
    if (!recording) return; const s = shadow.mapSize.x, m = shadow.camera; _v.copy(c).applyMatrix4(m.matrixWorldInverse).applyMatrix4(m.projectionMatrix);
    const x = (_v.x * 0.5 + 0.5) * s, y = (_v.y * 0.5 + 0.5) * s, w = ((r + 1) / AREA) * s + 2;
    const a = Math.max(0, Math.floor(x - w)), b = Math.max(0, Math.floor(y - w)), e = Math.min(s, Math.ceil(x + w)), f = Math.min(s, Math.ceil(y + w)); if (e > a && f > b) rects.push([a, b, e, f]);
  });
}
export function resetTreeShadows() { job = null; wait = 0; if (kept) kept.ok = false; inUse = false; }
function free() { for (const c of [kept, next]) if (c) c.rt.dispose(); kept = next = null; for (const m of meshes.values()) m.dispose(); meshes.clear(); resetTreeShadows(); last.x = 1e9; }

// once per frame, after the sun has moved and before anything is drawn
export function stepTreeShadows() {
  const sky = G.sky, sun = sky.sun, aim = sky.aim;
  if (G.quality !== 'ultra' || !sun.castShadow) { if (kept) free(); return; }
  if (kept && kept.rt.width !== shadow.mapSize.x) free();
  if (last.x < 1e8 && last.distanceTo(aim.to) < 30) step.lerp(_v.copy(aim.to).sub(last), 0.3); else step.set(0, 0, 0); last.copy(aim.to);
  if (job && job.at >= job.list.length) { [kept, next] = [next, kept]; kept.ok = true; fresh = true; job = null; }
  if (!job && --wait <= 0) {
    const n = Math.max(1, Math.min(FRAMES, Math.floor(REACH / Math.max(step.length(), 1e-3)))), snap = AREA / shadow.mapSize.x;
    // aim at where the player will be while this set is in use
    const x = Math.round((aim.to.x + step.x * n * 1.5) / snap) * snap, z = Math.round((aim.to.z + step.z * n * 1.5) / snap) * snap;
    const list = shadowPatches(x, z, _v.copy(aim.pos).sub(aim.to).normalize()); let tri = 0; for (const p of list) tri += p.tri;
    if (tri < (kept && kept.ok ? STOP : START)) { wait = FRAMES; if (kept) kept.ok = false; }
    else {
      if (!kept) { kept = make(); next = make(); }
      next.ok = false; next.to.set(x, 0, z); next.pos.copy(aim.pos).sub(aim.to).add(next.to); job = { list, at: 0, each: tri / n };
    }
  }
  slice = !!job;
  inUse = !!(kept && kept.ok && kept.to.distanceTo(aim.to) < 16 && _v.copy(kept.pos).sub(kept.to).sub(aim.pos).add(aim.to).length() < 4);
  place(sun, inUse ? kept : aim);
}
const make = () => ({ rt: new THREE.WebGLRenderTarget(shadow.mapSize.x, shadow.mapSize.y, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), pos: new THREE.Vector3(), to: new THREE.Vector3(), ok: false });
function place(sun, a) { sun.position.copy(a.pos); sun.target.position.copy(a.to); sun.updateMatrixWorld(); sun.target.updateMatrixWorld(); }
function withClear(f, go) { const own = R.clear; R.clear = f; try { go(); } finally { R.clear = own; } }

function drawSlice(lights, camera) {
  const sun = lights[0], first = job.at === 0, use = new Map(); let tri = 0;
  while (job.at < job.list.length && (tri < job.each || !use.size)) { const p = job.list[job.at++]; tri += p.tri; if (use.has(p.t)) use.get(p.t).push(p); else use.set(p.t, [p]); }
  pretend.children = []; for (const [t, ps] of use) pretend.children.push(fill(t, ps));
  savePos.copy(sun.position); saveTo.copy(sun.target.position); const live = shadow.map; place(sun, next); shadow.map = next.rt;
  const go = () => draw.call(R.shadowMap, lights, pretend, camera);
  try { if (first) go(); else withClear(() => {}, go); } finally { shadow.map = live; place(sun, { pos: savePos, to: saveTo }); }
}
function fill(t, ps) {
  let n = 0, m = meshes.get(t.name); for (const p of ps) n += p.n;
  if (!m || m.geometry !== t.geo[0] || m.material !== t.mat || m.instanceMatrix.count < n) {
    if (m) m.dispose(); const cap = Math.max(64, Math.ceil(n * 1.5)); m = new THREE.InstancedMesh(t.geo[0], t.mat, cap); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); // unused, but keeps the same shader as the trees
    m.castShadow = true; m.frustumCulled = false; meshes.set(t.name, m);
  }
  let o = 0; for (const p of ps) { m.instanceMatrix.array.set(p.mats, o); o += p.mats.length; } m.count = n;
  m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, o); m.instanceMatrix.needsUpdate = true; return m;
}
function drawMoving(lights, scene, camera) {
  before = rects; rects = []; if (!shadow.map) fresh = true;
  pretend.children = scene.children.filter((o) => !o.scattered); recording = true;
  try { withClear(restore, () => draw.call(R.shadowMap, lights, pretend, camera)); } finally { recording = false; }
}
// puts the kept tree shadows back where something moving was drawn in the last frame
function restore() {
  const gl = R.getContext(), fb = (t) => R.properties.get(t).__webglFramebuffer, s = shadow.mapSize.x; let area = 0; for (const [a, b, e, f] of before) area += (e - a) * (f - b);
  const list = fresh || area > s * s * 0.7 ? [[0, 0, s, s]] : before; fresh = false;
  R.state.bindFramebuffer(gl.READ_FRAMEBUFFER, fb(kept.rt));
  for (const [a, b, e, f] of list) gl.blitFramebuffer(a, b, e, f, a, b, e, f, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
  R.state.bindFramebuffer(gl.READ_FRAMEBUFFER, fb(shadow.map));
}
