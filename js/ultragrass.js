// Grass for the ULTRA graphics mode, modelled on photos of a real mown lawn: short and dense, blades lying in every
// direction with cut-off tips, straw and orange tips between the green, clover patches and a few fallen leaves.
//   close (to ~16 m): real blades   ->   to ~50 m: small tufts   ->   everywhere: a ground picture painted blade by blade
import * as THREE from 'three';
import { G } from './state.js';
import { mulberry32 } from './util.js';
import { SEA, CELL as ROAD, HALF, inCity, distRoad, townAt, siteAt } from './land.js';
import { groundAt, groundColor, inYard } from './terrain.js';
import { blockRect, queryColliders } from './world.js';
import { buildingAt } from './interiors.js';
import { hookLeaves } from './ultramodels.js';

// colours measured in the photos (sRGB)
const GREEN = [[82, 108, 48], [96, 124, 58], [104, 128, 70], [122, 148, 78], [88, 116, 66], [142, 164, 108]], STRAW = [[158, 145, 108], [176, 160, 122], [140, 122, 92], [190, 176, 142]], ORANGE = [[164, 118, 70], [150, 104, 76], [170, 140, 70]];
const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), css = (c, k = 1) => `rgb(${c.map((v) => Math.min(255, Math.round(v * k))).join()})`;

// ---------- pictures ----------
// one mown blade: bent, flat cut end or a point
function blade(x, px, py, a, len, w, col, tip, k, cut) {
  const dx = Math.cos(a), dy = Math.sin(a), nx = -dy * w, ny = dx * w, ex = px + dx * len, ey = py + dy * len, e = cut ? 0.75 : 0.08;
  const g = x.createLinearGradient(px, py, ex, ey); g.addColorStop(0, css(col, k * 0.62)); g.addColorStop(0.45, css(col, k)); g.addColorStop(0.8, css(tip || col, k * 1.04)); g.addColorStop(1, css(tip || col, k * 1.1));
  x.fillStyle = g; x.beginPath(); x.moveTo(px - nx * 0.7, py - ny * 0.7); x.lineTo(px + dx * len * 0.6 - nx, py + dy * len * 0.6 - ny); x.lineTo(ex - nx * e, ey - ny * e); x.lineTo(ex + nx * e, ey + ny * e); x.lineTo(px + dx * len * 0.6 + nx, py + dy * len * 0.6 + ny); x.lineTo(px + nx * 0.7, py + ny * 0.7); x.fill();
  x.strokeStyle = css(col, k * 1.22); x.lineWidth = w * 0.35; x.beginPath(); x.moveTo(px + dx * len * 0.15, py + dy * len * 0.15); x.lineTo(px + dx * len * 0.92, py + dy * len * 0.92); x.stroke(); // the lighter rib
}
const pick = (r, l) => l[Math.floor(r() * l.length)];
function turfPicture(dry, seed) { // about 1.7 m of lawn seen from above; repeats without a seam
  const N = 1024, c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d'), r = mulberry32(seed); x.fillStyle = dry ? 'rgb(58,52,34)' : 'rgb(34,42,20)'; x.fillRect(0, 0, N, N);
  for (let i = 0, n = 6500; i < n; i++) {
    const t = i / n, s = r(), straw = s < (dry ? 0.56 : 0.2) * (1.35 - 0.7 * t), col = straw ? pick(r, STRAW) : pick(r, GREEN), tip = !straw && r() < (dry ? 0.3 : 0.1) ? pick(r, ORANGE) : null;
    const px = r() * N, py = r() * N, a = r() * 6.283, len = 34 + r() * 52, w = 2.1 + r() * 2.3, k = 0.42 + 0.68 * t + (r() - 0.5) * 0.24, cut = r() < 0.6;
    for (const ox of px < 90 ? [0, N] : px > N - 90 ? [0, -N] : [0]) for (const oy of py < 90 ? [0, N] : py > N - 90 ? [0, -N] : [0]) blade(x, px + ox, py + oy, a, len, w, col, tip, k, cut);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function tuftPicture() { // a tuft seen from the side
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d'), r = mulberry32(99);
  for (let n = 0; n < 190; n++) { const straw = r() < 0.22, L = (50 + r() * 175) * (straw ? 0.8 : 1); blade(x, 30 + r() * 452, 258, -1.5708 + (r() - 0.5) * 1.5, L, 4 + r() * 3.5, straw ? pick(r, STRAW) : pick(r, GREEN), !straw && r() < 0.16 ? pick(r, ORANGE) : null, 0.55 + (n / 190) * 0.5, r() < 0.65); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function tufts() { // three crossed pictures, 1 unit high
  const P = [], N = [], C = [], U = [];
  for (let i = 0; i < 3; i++) { const a = (i / 3) * 3.1416 + 0.3, c = Math.cos(a) * 0.42, s = Math.sin(a) * 0.42; for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { const k = u * 2 - 1, l = (v - 0.3) * 0.12; P.push(c * k + s * l, v, s * k - c * l); N.push(0, 1, 0); C.push(1, 1, 1); U.push(u, v); } }
  return build({ position: P, normal: N, color: C, uv: U });
}
export function turfTextures() { return { green: turfPicture(false, 71), dry: turfPicture(true, 72), tuft: tuftPicture() }; }

// The same calculation in every surface shader: turf(position, dryness), and where the lawn is dry
export const TURF = `uniform sampler2D uHcTg, uHcTd;
vec3 hcTurf(vec2 p, float dry, float pick){ const mat2 R = mat2(0.454, -0.891, 0.891, 0.454); vec2 a = p * 0.59, b = R * p * 0.47 + 0.3;
  vec3 g = mix(texture2D(uHcTg, a).rgb, texture2D(uHcTg, b).rgb, pick), d = mix(texture2D(uHcTd, a).rgb, texture2D(uHcTd, b).rgb, pick); return mix(g, d, dry) * 0.86; }
`;
export const DRY = 'smoothstep(0.5, 0.68, texture2D(uHcN, hcP.xz * 0.033 + 0.61).b)';
const REF = 0.17, lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
export const TINT = `clamp(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) / ${REF}, 0.5, 1.12)`;

// ---------- close-up models ----------
function build(list) { const g = new THREE.BufferGeometry(); for (const k in list) g.setAttribute(k, new THREE.Float32BufferAttribute(list[k], k === 'uv' ? 2 : 3)); g.computeBoundingSphere(); return g; }
// A handful of blades. uv.x = random number of the blade, uv.y = how far along it. Height 1 = one blade length.
function sod() {
  const r = mulberry32(17), P = [], N = [], UV = [];
  for (let i = 0; i < 24; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 0.3, x0 = Math.cos(a) * d, z0 = Math.sin(a) * d, b = r() * 6.283, c = Math.cos(b), s = Math.sin(b), lie = r() < 0.45 ? 0.75 + r() * 0.5 : 0.15 + r() * 0.6, L = 0.6 + r() * 0.65, w = 0.0045 + r() * 0.0035, id = (i + 0.5) / 24, tw = (r() - 0.5) * 1.2;
    const at = (t) => { const th = lie * (0.55 + 0.75 * t); return [x0 + c * Math.sin(th) * L * t * 0.11, Math.max(0.05, Math.cos(th) * L * t), z0 + s * Math.sin(th) * L * t * 0.11]; };
    const n = [(-s * tw + c * 0.2) * 0.55, 1, (c * tw + s * 0.2) * 0.55], l = Math.hypot(...n), nn = n.map((v) => v / l), row = [0, 0.5, 1].map((t, k) => { const p = at(t), h = w * [0.8, 1, r() < 0.6 ? 0.75 : 0.1][k]; return [[p[0] - s * h, p[1], p[2] + c * h], [p[0] + s * h, p[1], p[2] - c * h], t]; });
    for (let k = 0; k < 2; k++) { const [A, B, t0] = row[k], [D, E, t1] = row[k + 1]; for (const [p, t] of [[A, t0], [B, t0], [E, t1], [A, t0], [E, t1], [D, t1]]) { P.push(...p); N.push(...nn); UV.push(id, t); } }
  }
  return build({ position: P, normal: N, uv: UV });
}
function clover() { // three round leaflets on a stem, a dozen together
  const r = mulberry32(23), P = [], N = [], C = [], c = new THREE.Color();
  for (let i = 0; i < 13; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 0.24, x = Math.cos(a) * d, z = Math.sin(a) * d, y = 0.045 + r() * 0.035, R = 0.013 + r() * 0.011, rot = r() * 6.283; c.setRGB(0.32 + r() * 0.06, 0.47 + r() * 0.08, 0.25 + r() * 0.05, THREE.SRGBColorSpace);
    for (let k = 0; k < 3; k++) { const q = rot + k * 2.094, tl = 0.15 + r() * 0.3, pt = (u, v) => { const X = u * Math.cos(q) - v * Math.sin(q), Z = u * Math.sin(q) + v * Math.cos(q); return [x + X, y + u * tl, z + Z]; };
      const ring = [[0, 0], [0.75, 0.62], [1.45, 0.72], [1.85, 0.3], [1.75, 0], [1.85, -0.3], [1.45, -0.72], [0.75, -0.62]].map(([u, v]) => pt(u * R, v * R)), n = [-Math.cos(q) * tl, 1, -Math.sin(q) * tl];
      for (let t = 1; t < 7; t++) for (const [p, m] of [[ring[0], 0.72], [ring[t], 1.05], [ring[t + 1], 1.05]]) { P.push(...p); N.push(...n); C.push(c.r * m, c.g * m, c.b * m); } }
  }
  return build({ position: P, normal: N, color: C });
}
function fallen() { // a curled dry leaf
  const P = [], N = [], C = [], w = [0.004, 0.022, 0.028, 0.02, 0.002], c = new THREE.Color(0x7d5230), S = 4, pt = (k, s) => { const t = k / S, y = 0.03 + Math.abs(s) * w[k] * 0.55 + 0.035 * (t - 0.4) ** 2 * 4; return [(t - 0.5) * 0.12, y, s * w[k]]; };
  for (let k = 0; k < S; k++) for (const s of [-1, 1]) for (const [i, u] of [[k, 0], [k + 1, 0], [k + 1, s], [k, 0], [k + 1, s], [k, s]]) { P.push(...pt(i, u)); N.push(0, 0.9, -s * 0.44); const m = u ? 1.1 : 0.7; C.push(c.r * m, c.g * m, c.b * m); }
  return build({ position: P, normal: N, color: C });
}
function hookTurf(mat, blades) {
  const time = { value: 0 }; mat.onBeforeRender = () => { time.value = (performance.now() / 1000) % 3600; };
  const v3 = (c) => { const k = new THREE.Color().setRGB(...c.map((v) => v / 255), THREE.SRGBColorSpace); return `vec3(${k.r.toFixed(4)}, ${k.g.toFixed(4)}, ${k.b.toFixed(4)})`; };
  mat.onBeforeCompile = (s) => {
    s.uniforms.uWt = time;
    s.vertexShader = s.vertexShader.replace('void main() {', `uniform float uWt; ${blades ? 'attribute float aDry;' : ''}\nvoid main() {`).replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 hcO = instanceMatrix[3].xyz; transformed *= 1.0 - smoothstep(12.5, 16.5, distance(hcO.xz, cameraPosition.xz));
      ${blades ? 'transformed.xz += vec2(sin(uWt * 2.1 + hcO.x * 0.6 + hcO.z * 0.3), cos(uWt * 1.7 + hcO.z * 0.7)) * 0.012 * uv.y * uv.y * (0.6 + 0.4 * sin(uWt * 0.4 + hcO.x * 0.05));' : ''}`);
    if (blades) s.vertexShader = s.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
      float hcI = fract(uv.x * 7.31 + instanceMatrix[3].x * 3.7 + instanceMatrix[3].z * 5.3), hcJ = fract(hcI * 41.7), hcK = fract(hcI * 17.3);
      vec3 hcC = hcJ < 0.25 ? ${v3(GREEN[0])} : hcJ < 0.55 ? ${v3(GREEN[1])} : hcJ < 0.8 ? ${v3(GREEN[3])} : ${v3(mixc(GREEN[5], GREEN[3], 0.4))};
      if (hcI < 0.1 + 0.45 * aDry) hcC = mix(${v3(STRAW[2])}, ${v3(STRAW[1])}, hcJ); else if (hcK < 0.1 + 0.25 * aDry) hcC = mix(hcC, ${v3(ORANGE[0])}, smoothstep(0.45, 0.85, uv.y));
      vColor *= hcC * (0.2 + 0.85 * sqrt(uv.y));`);
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.specularColor *= 0.6; material.specularF90 = 0.12;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * vec3(1.1, 1.1, 0.5) * uHcSunC * (0.02 + 0.3 * pow(max(dot(normalize(vFogW), uHcSun), 0.0), 4.0)) * smoothstep(-0.02, 0.15, uHcSun.y);');
  };
  mat.customProgramCacheKey = () => 'ultraturf' + blades;
}

// ---------- where grass grows ----------
// Height of the lawn at a point, or null: city lawns and parks, town gardens, and the wild ground outside.
const _g = new THREE.Color(), spot = { y: 0, r: 1, g: 1, b: 1, wild: 0 };
function blocked(x, z, m) { if (buildingAt(x, z)) return true; for (const c of queryColliders(x, z, m)) if (c.y0 < 0.6 && x > c.x0 - m && x < c.x1 + m && z > c.z0 - m && z < c.z1 + m) return true; return false; }
function grows(x, z, lawns, town, drives) {
  if (lawns) {
    for (const l of lawns) if (x > l[0] + 0.12 && x < l[2] - 0.12 && z > l[1] + 0.12 && z < l[3] - 0.12) { for (const d of drives) if (x > d[0] - 0.1 && x < d[2] + 0.1 && z > d[1] - 0.1 && z < d[3] + 0.1) return false; if (blocked(x, z, 0.1)) return false; spot.y = l[4]; spot.r = spot.g = spot.b = 1; spot.wild = 0; return true; }
    return false;
  }
  const y = groundAt(x, z); if (y < SEA + 0.35) return false;
  if (town && townAt(x, z)) { const b = blockRect(Math.floor((x + HALF) / ROAD), Math.floor((z + HALF) / ROAD)); if (x < b.x0 + 3.1 || x > b.x1 - 3.1 || z < b.z0 + 3.1 || z > b.z1 - 3.1 || blocked(x, z, 0.1)) return false; spot.wild = 0; }
  else { if (distRoad(x, z) < 11.5 || (town && townAt(x, z, 4)) || siteAt(x, z, 2) || inYard(x, z)) return false; spot.wild = 1; }
  groundColor(_g, x, z, y, 1); if (_g.g - Math.max(_g.r, _g.b) < 0.02 + Math.random() * 0.02) return false;
  const L = 0.158 * _g.r + 0.823 * _g.g + 0.022 * _g.b, k = Math.min(1.12, Math.max(0.5, lum(_g) / REF)), h = (v) => k * (0.6 + (0.4 * v) / L); // the land's own colour shows through a little
  spot.y = y; spot.r = h(_g.r); spot.g = h(_g.g); spot.b = h(_g.b); return true;
}

export class Grass {
  constructor(scene, U, noise, tuftTex) {
    this.scene = scene; this.nd = noise.image.data; this.near = this.layer(4, 4, 72); this.far = this.layer(10, 5, 200);
    const std = (o) => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8, envMapIntensity: 0.7, ...o });
    const bm = std({}), cm = std({ vertexColors: true, roughness: 0.6 }), tm = std({ map: tuftTex, alphaTest: 0.35, vertexColors: true, roughness: 0.9 }); hookTurf(bm, true); hookTurf(cm, false); hookLeaves(tm, U, true);
    this.blades = this.mesh(sod(), bm, this.near, 72); this.blades.geometry.setAttribute('aDry', (this.dry = new THREE.InstancedBufferAttribute(new Float32Array(this.near.cells * 72), 1)));
    this.clover = this.mesh(clover(), cm, this.near, 16); this.leaves = this.mesh(fallen(), cm, this.near, 3); this.tufts = this.mesh(tufts(), tm, this.far, 200);
  }
  layer(S, H, per) { const n = H * 2 + 1; return { S, H, n, per, cells: n * n, slot: new Array(n * n).fill('') }; }
  mesh(geo, mat, L, per) {
    const im = new THREE.InstancedMesh(geo, mat, L.cells * per); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.instanceMatrix.array.fill(0); im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(L.cells * per * 3), 3);
    im.frustumCulled = false; im.receiveShadow = true; im.matrixAutoUpdate = false; im.userData.per = per; this.scene.add(im); return im;
  }
  dispose() { for (const m of [this.blades, this.clover, this.leaves, this.tufts]) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); m.dispose(); } }
  noise(x, z, f, o) { const N = 512, w = (v) => ((Math.floor((v * f + o) * N) % N) + N) % N; return this.nd[(w(z) * N + w(x)) * 4 + 2] / 255; }
  put(im, n, x, y, z, w, h, rot, r, g, b) {
    const m = im.instanceMatrix.array, c = im.instanceColor.array, o = n * 16, cs = Math.cos(rot) * w, sn = Math.sin(rot) * w; m[o] = cs; m[o + 2] = -sn; m[o + 5] = h; m[o + 8] = sn; m[o + 10] = cs; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1; c[n * 3] = r; c[n * 3 + 1] = g; c[n * 3 + 2] = b;
  }
  clear(im, k) { const p = im.userData.per; im.instanceMatrix.array.fill(0, k * p * 16, (k + 1) * p * 16); }
  sent(im, k, all) { const p = im.userData.per; if (!all) { im.instanceMatrix.addUpdateRange(k * p * 16, p * 16); im.instanceColor.addUpdateRange(k * p * 3, p * 3); } im.instanceMatrix.needsUpdate = im.instanceColor.needsUpdate = true; }
  update(cam, all) { this.walk(this.near, cam, all ? 1e9 : 4, all); this.walk(this.far, cam, all ? 1e9 : 2, all); }
  walk(L, cam, budget, all) {
    const { S, H, n: W, slot } = L, ci = Math.floor(cam.x / S), cj = Math.floor(cam.z / S), mod = (a) => ((a % W) + W) % W;
    for (let r = 0; r <= H && budget > 0; r++) for (let i = -r; i <= r && budget > 0; i++) for (let j = -r; j <= r && budget > 0; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue; const a = ci + i, b = cj + j, k = mod(b) * W + mod(a), key = a + ',' + b; if (slot[k] === key) continue;
      slot[k] = key; budget--; this.fill(L, k, a * S, b * S, all);
    }
  }
  fill(L, k, x0, z0, all) {
    const { S, per } = L, near = L === this.near, list = near ? [this.blades, this.clover, this.leaves] : [this.tufts]; for (const im of list) { this.clear(im, k); this.sent(im, k, all); } if (near) { if (!all) this.dry.addUpdateRange(k * per, per); this.dry.needsUpdate = true; }
    const x1 = x0 + S, z1 = z0 + S, mx = x0 + S / 2, mz = z0 + S / 2, over = (l) => l[0] < x1 && l[2] > x0 && l[1] < z1 && l[3] > z0, W = G.world; let lawns = null, drives = null;
    if (inCity(mx, mz)) { lawns = W.lawns.filter(over); if (!lawns.length) return; drives = W.drives.filter(over); }
    const town = !lawns && !!townAt(mx, mz, S + 5); if (!lawns && !town && distRoad(mx, mz) < 11.5 - S * 0.71) return;
    const rnd = mulberry32(((x0 * 7919) ^ (z0 * 104729)) >>> 0); let nc = 0, nl = 0;
    for (let i = 0; i < per; i++) {
      const x = x0 + rnd() * S, z = z0 + rnd() * S, rot = rnd() * 6.283, q = rnd(), q2 = rnd(); if (!grows(x, z, lawns, town, drives)) continue;
      const { y, wild } = spot, dn = this.noise(x, z, 0.033, 0.61), dt = Math.min(1, Math.max(0, (dn - 0.5) / 0.18)), dry = dt * dt * (3 - 2 * dt) * (1 - 0.4 * wild), long = this.noise(x, z, 0.012, 0.2), t = 0.85 + q * 0.3, R = spot.r * t, Gn = spot.g * t, B = spot.b * t, n = k * per + i;
      if (near) {
        this.put(this.blades, n, x, y, z, 1 + q2 * 0.35, (0.045 + q * 0.025 + wild * (0.03 + 0.11 * long)) * (1 - 0.3 * dry), rot, R, Gn, B); this.dry.array[n] = dry;
        const cl = this.noise(x, z, 0.057, 0.13); if (nc < 16 && cl > 0.63) this.put(this.clover, k * 16 + nc++, x, y - 0.01 + wild * 0.02, z, 0.85 + q * 0.5, 0.9 + q2 * 0.5 + wild * 0.6, rot, R, Gn, B);
        else if (nl < 3 && q2 > 0.985) { const c = 0.7 + q * 0.6; this.put(this.leaves, k * 3 + nl++, x, y + wild * 0.03, z, 0.8 + q * 0.6, 1, rot, c, c * (0.75 + q * 0.4), c * 0.8); }
      } else { const s = 0.72; this.put(this.tufts, n, x, y - 0.02, z, 0.65 + q2 * 0.5, (0.07 + 0.04 * q + wild * (0.03 + 0.16 * long)) * (1 - 0.25 * dry), rot, s * R * (1 + 0.45 * dry), s * Gn * (1 + 0.1 * dry), s * B * (1 + 0.35 * dry)); }
    }
  }
}
