// Plants for the ULTRA graphics mode: real leaves instead of solid shapes. Same sizes and trunks as the normal
// models, so collisions still match. Each entry of ultraModels().types is [close-up model, light model].
import * as THREE from 'three';
import { mulberry32 } from './util.js';

// ---------- leaf texture: four pictures in one ----------
// top left: leafy twig, top right: needle branch, bottom left: palm leaf, bottom right: reeds (its corner is solid, for trunks)
export function leafTexture() {
  const N = 1024, H = 512, c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d'), r = mulberry32(4242), g = (l) => `rgb(${l},${l},${l})`;
  const leaf = (px, py, a, len, w, l) => { x.save(); x.translate(px, py); x.rotate(a); x.fillStyle = g(l); x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(len * 0.45, -w, len, 0); x.quadraticCurveTo(len * 0.45, w, 0, 0); x.fill(); x.strokeStyle = g(l * 0.78); x.lineWidth = 1.5; x.beginPath(); x.moveTo(0, 0); x.lineTo(len * 0.9, 0); x.stroke(); x.restore(); };
  for (let k = 0; k < 190; k++) { const a = r() * 6.28, d = Math.sqrt(r()) * 205, px = 256 + Math.cos(a) * d, py = 256 + Math.sin(a) * d; leaf(px, py, a + (r() - 0.5) * 2, 34 + r() * 26, 10 + r() * 6, 120 + (k / 190) * 100 + r() * 35); }
  x.save(); x.translate(H, 0); // needles
  for (let k = 0; k < 9; k++) { const y0 = 480 - k * 48, L = 225 - k * 19; for (const s of [-1, 1]) { const ex = 256 + s * L, ey = y0 - 50 + r() * 60; x.strokeStyle = g(90); x.lineWidth = 5; x.beginPath(); x.moveTo(256, y0); x.lineTo(ex, ey); x.stroke();
    for (let n = 0; n < 60; n++) { const t = n / 60, qx = 256 + (ex - 256) * t, qy = y0 + (ey - y0) * t, l = 34 * (1 - t * 0.5), l2 = 120 + r() * 130; x.strokeStyle = g(l2); x.lineWidth = 3.4; for (const u of [-1, 1]) { x.beginPath(); x.moveTo(qx, qy); x.lineTo(qx + s * l * 0.6, qy + u * l); x.stroke(); } } } }
  x.restore(); x.save(); x.translate(0, H); // palm leaf, stem along the middle
  for (let n = 0; n < 74; n++) { const t = n / 74, px = 14 + t * 484, L = 215 * Math.sin(Math.min(1, t * 1.7 + 0.22) * 1.571) * (1 - t * t * 0.75); for (const s of [-1, 1]) leaf(px, 256, s * (1.15 - t * 0.6), L, 7.5, 125 + r() * 110); }
  x.strokeStyle = g(210); x.lineWidth = 7; x.beginPath(); x.moveTo(4, 256); x.lineTo(500, 256); x.stroke();
  x.restore(); x.save(); x.translate(H, H); // grass
  for (let n = 0; n < 95; n++) { const b = 40 + r() * 432, L = 190 + r() * 290, e = (r() - 0.5) * 190, w = 6 + r() * 6, l = 110 + r() * 130, gr = x.createLinearGradient(0, 512, 0, 512 - L); gr.addColorStop(0, g(l * 0.5)); gr.addColorStop(1, g(l)); x.fillStyle = gr; x.beginPath(); x.moveTo(b - w, 512); x.quadraticCurveTo(b - w + e * 0.15, 512 - L * 0.6, b + e, 512 - L); x.quadraticCurveTo(b + w + e * 0.3, 512 - L * 0.5, b + w, 512); x.fill(); }
  x.clearRect(0, 0, 40, 40); x.fillStyle = '#fff'; x.fillRect(0, 0, 32, 32); x.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const CELL = { leaf: [0, 0.5], needle: [0.5, 0.5], palm: [0, 0], grass: [0.5, 0] }, SOLID = [0.5 + 14 / 1024, 0.5 - 14 / 1024];

// ---------- building models ----------
class Builder {
  constructor(seed = 1) { this.p = []; this.n = []; this.u = []; this.c = []; this.r = mulberry32(seed); }
  tri(a, n, u, c) { for (let k = 0; k < 3; k++) { this.p.push(...a[k]); this.n.push(...n[k]); this.u.push(...u[k]); this.c.push(...c[k]); } }
  solid(geo, hex, o = {}) { // bark, rock, stems
    const g = geo.index ? geo.toNonIndexed() : geo.clone(); _e.set(...(o.rot || [0, 0, 0])); _m.makeRotationFromEuler(_e).setPosition(...(o.pos || [0, 0, 0])); g.applyMatrix4(_m); _k.set(hex);
    const P = g.attributes.position, Nn = g.attributes.normal; for (let i = 0; i < P.count; i++) { this.p.push(P.getX(i), P.getY(i), P.getZ(i)); this.n.push(Nn.getX(i), Nn.getY(i), Nn.getZ(i)); this.u.push(...SOLID); this.c.push(_k.r, _k.g, _k.b); } g.dispose(); return this;
  }
  // a leaf picture: middle, right and up half-axes, shading normals from `nrm(point)`, brightness `k`
  card(cell, m, a, b, hex, nrm, k = 1) {
    const [u0, v0] = CELL[cell], e = 0.004, q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => { const p = [0, 1, 2].map((i) => m[i] + a[i] * s + b[i] * t); return [p, nrm(p), [u0 + (s < 0 ? e : 0.5 - e), v0 + (t < 0 ? e : 0.5 - e)]]; });
    _k.set(hex); const c = [_k.r * k, _k.g * k, _k.b * k]; for (const t of [[0, 1, 2], [0, 2, 3]]) this.tri(t.map((i) => q[i][0]), t.map((i) => q[i][1]), t.map((i) => q[i][2]), [c, c, c]);
  }
  // a cloud of leaf cards filling an ellipsoid; the shading normals point outwards so it reads as one round crown
  crown(cx, cy, cz, rx, ry, count, size, hex, cell = 'leaf') {
    const nrm = (p) => { const v = [(p[0] - cx) / rx, (p[1] - cy) / ry + 0.25, (p[2] - cz) / rx], l = Math.hypot(...v) || 1; return v.map((e) => e / l); };
    for (let i = 0; i < count; i++) {
      const y = 1 - (2 * (i + 0.5)) / count, a = i * 2.39996 + this.r() * 0.5, q = Math.sqrt(1 - y * y), d = 0.62 + this.r() * 0.3, n = [Math.cos(a) * q, y, Math.sin(a) * q], m = [cx + n[0] * rx * d, cy + y * ry * d, cz + n[2] * rx * d];
      _a.set(n[0], n[1], n[2]).addScaledVector(_b.set(this.r() - 0.5, this.r() - 0.5, this.r() - 0.5), 1.1).normalize(); _b.set(0, 1, 0.01).cross(_a).normalize(); _d.crossVectors(_a, _b); const t = this.r() * 6.28, s = size * (0.8 + this.r() * 0.45), ca = Math.cos(t) * s, sa = Math.sin(t) * s;
      this.card(cell, m, [_b.x * ca + _d.x * sa, _b.y * ca + _d.y * sa, _b.z * ca + _d.z * sa], [_d.x * ca - _b.x * sa, _d.y * ca - _b.y * sa, _d.z * ca - _b.z * sa], hex, nrm, (0.62 + 0.42 * (y * 0.5 + 0.5)) * (0.85 + this.r() * 0.3));
    }
    return this;
  }
  // branches of a fir: tiers of drooping needle cards around the trunk
  fir(y0, y1, r0, tiers, per, hex) {
    for (let i = 0; i < tiers; i++) { const f = i / (tiers - 1), y = y0 + (y1 - y0) * f, R = r0 * (1 - f * 0.86);
      for (let k = 0; k < per; k++) { const a = (k / per) * 6.283 + i * 1.7 + this.r() * 0.3, cx = Math.cos(a), cz = Math.sin(a), dr = 0.42 + this.r() * 0.16, L = R * (0.88 + this.r() * 0.25), hw = L * 0.52;
        this.card('needle', [cx * L * 0.5, y - L * 0.5 * dr, cz * L * 0.5], [-cz * hw, 0, cx * hw], [cx * L * 0.52, -L * 0.52 * dr, cz * L * 0.52], hex, (p) => { const l = Math.hypot(p[0], p[2], R * 0.55) || 1; return [p[0] / l, (R * 0.55) / l, p[2] / l]; }, (0.7 + 0.4 * f) * (0.85 + this.r() * 0.3)); } }
    return this;
  }
  palm(cx, cy, cz, n, len, hex) { // leaves that rise and then bend down, two pieces each
    for (let k = 0; k < n; k++) { const a = (k / n) * 6.283 + this.r() * 0.3, c = Math.cos(a), s = Math.sin(a), up = 0.45 - (k % 3) * 0.32, L = len * (0.85 + this.r() * 0.3), w = len * 0.24, [u0, v0] = CELL.palm;
      const at = (t) => [cx + c * L * t * (1 - 0.12 * t), cy + L * (up * t - 0.75 * t * t), cz + s * L * t * (1 - 0.12 * t)]; _k.set(hex); const b = 0.85 + this.r() * 0.35, col = [_k.r * b, _k.g * b, _k.b * b], S = 4;
      for (let i = 0; i < S; i++) { const p = at(i / S), q = at((i + 1) / S), e = (o, t, d) => [o[0] - s * w * d, o[1] - 0.28 * w * Math.abs(d), o[2] + c * w * d], ux = (t) => u0 + 0.004 + 0.492 * t, N = [c * 0.35, 0.9, s * 0.35];
        for (const d of [-1, 1]) { const A = p, B = q, D = e(q, 0, d), E = e(p, 0, d), vA = v0 + 0.25, vB = v0 + 0.25 + d * 0.245, U0 = ux(i / S), U1 = ux((i + 1) / S); this.tri([A, B, D], [N, N, N], [[U0, vA], [U1, vA], [U1, vB]], [col, col, col]); this.tri([A, D, E], [N, N, N], [[U0, vA], [U1, vB], [U0, vB]], [col, col, col]); } } }
    return this;
  }
  tuft(n, w, h, hex, cell = 'grass', k = 1) { for (let i = 0; i < n; i++) { const a = (i / n) * 3.1416 + 0.3, c = Math.cos(a) * w, s = Math.sin(a) * w; this.card(cell, [0, h, 0], [c, 0, s], [s * 0.25, h, -c * 0.25], hex, () => [0, 1, 0], k); } return this; }
  done() { const g = new THREE.BufferGeometry(); for (const [k, a, s] of [['position', this.p, 3], ['normal', this.n, 3], ['uv', this.u, 2], ['color', this.c, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, s)); g.computeBoundingSphere(); return g; }
}
const _e = new THREE.Euler(), _m = new THREE.Matrix4(), _k = new THREE.Color(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
const cyl = (r0, r1, h, s = 7) => { const g = new THREE.CylinderGeometry(r0, r1, h, s, 1, true); g.translate(0, h / 2, 0); return g; };

function rockGeometry() {
  const g = new THREE.IcosahedronGeometry(1, 3), P = g.attributes.position, h = (x, y, z) => Math.sin(x * 2.1 + y * 1.3) * Math.cos(z * 1.9 - y * 0.8) * 0.16 + Math.sin(x * 5.3 + z * 4.1) * Math.sin(y * 4.7 + x) * 0.06;
  const f = [[0.8, 0.5, 0.33, 0.78], [-0.6, 0.6, -0.5, 0.74], [0.1, -0.2, 0.97, 0.8], [-0.9, 0.1, 0.4, 0.82], [0.3, 0.9, -0.3, 0.84], [0.5, -0.1, -0.86, 0.79]]; // flat broken faces
  for (let i = 0; i < P.count; i++) { let x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = 1 + h(x, y, z); for (const [a, b, c, d] of f) { const t = x * a + y * b + z * c; if (t * k > d) k = d / t + (k - d / t) * 0.12; } P.setXYZ(i, x * k * 1.25, y * k * 0.8 + 0.35, z * k * 1.05); }
  g.computeVertexNormals(); return g;
}

// leaves: colour from the model, light shining through them, and wind
export function hookLeaves(mat, U, grass = false) {
  const time = (mat.userData.t = { value: 0 });
  mat.onBeforeRender = () => { time.value = (performance.now() / 1000) % 3600; };
  mat.onBeforeCompile = (s) => {
    s.uniforms.uWt = time;
    s.vertexShader = s.vertexShader.replace('void main() {', 'uniform float uWt; varying float vHcLeaf;\nvoid main() {').replace('#include <begin_vertex>', `#include <begin_vertex>
      vHcLeaf = step(0.006, distance(uv, vec2(${SOLID[0].toFixed(5)}, ${SOLID[1].toFixed(5)})));
      vec3 hcO = instanceMatrix[3].xyz; float hcH = max(position.y, 0.0), hcG = 0.6 + 0.4 * sin(uWt * 0.35 + hcO.x * 0.02);
      ${grass ? `float hcFar = distance(hcO.xz, cameraPosition.xz); transformed *= smoothstep(9.0, 15.0, hcFar) * (1.0 - smoothstep(32.0, 50.0, hcFar)); // closer than this there are real blades
      vec2 hcW = vec2(sin(uWt * 1.7 + hcO.x * 0.35 + hcO.z * 0.2), cos(uWt * 1.3 + hcO.z * 0.3)) * 0.1 * hcG * hcH;`
    : `vec2 hcW = vec2(sin(uWt * 0.9 + hcO.x * 0.13), cos(uWt * 0.7 + hcO.z * 0.11)) * 0.0035 * hcH * hcH * hcG + vHcLeaf * vec2(sin(uWt * 2.6 + position.y * 2.0 + hcO.x), cos(uWt * 2.2 + position.x * 2.3 + hcO.z)) * 0.035 * hcG;`}
      transformed.xz += hcW;`);
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying float vHcLeaf;\nvoid main() {')
      .replace('#include <map_fragment>', `vec4 hcM = texture2D(map, vMapUv${grass ? ', -1.0' : ''}); hcM.rgb /= max(hcM.a, 0.08); // the empty parts of the picture are black: take that out again
        vec2 hcMu = vMapUv * 1024.0; float hcLod = 0.5 * log2(max(dot(dFdx(hcMu), dFdx(hcMu)), dot(dFdy(hcMu), dFdy(hcMu)))); hcM.a *= 1.0 + max(hcLod, 0.0) * 0.22; // keep leaves full far away
        diffuseColor.rgb *= ${grass ? 'min(hcM.rgb, 1.0) * 1.05' : 'mix(vec3(1.0), 0.2 + 0.86 * min(hcM.rgb, 1.2), vHcLeaf)'}; diffuseColor.a *= mix(1.0, hcM.a, vHcLeaf);`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n if (vHcLeaf > 0.5) normal = normalize(vNormal);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.specularColor *= mix(1.0, 0.35, vHcLeaf); material.specularF90 = mix(1.0, 0.12, vHcLeaf);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vHcLeaf * diffuseColor.rgb * vec3(1.15, 1.1, 0.5) * uHcSunC * (0.02 + 0.26 * pow(max(dot(normalize(vFogW), uHcSun), 0.0), 4.0)) * smoothstep(-0.02, 0.15, uHcSun.y);');
  };
  mat.customProgramCacheKey = () => 'ultraleaf' + grass;
}

export function ultraModels(map, U) {
  const mat = new THREE.MeshStandardMaterial({ map, alphaTest: 0.35, vertexColors: true, roughness: 0.9, envMapIntensity: 0.55, side: THREE.DoubleSide }); hookLeaves(mat, U);
  const B = (s) => new Builder(s), bark = 0x4a3a2c, geos = [], T = {};
  const add = (name, near, far) => { const a = near.done(), b = far ? far.done() : null; geos.push(a); if (b) geos.push(b); T[name] = { geo: [a, b], mat }; };
  add('oak', B(1).solid(cyl(0.17, 0.36, 3.2, 8), bark).solid(cyl(0.05, 0.14, 1.9, 5), bark, { pos: [0.05, 2.4, 0], rot: [0.3, 0, -0.75] }).solid(cyl(0.05, 0.13, 1.8, 5), bark, { pos: [-0.05, 2.5, 0], rot: [-0.4, 0, 0.7] })
    .crown(0, 4.4, 0, 1.95, 1.75, 46, 0.78, 0x5b8a34).crown(1.15, 3.7, 0.5, 1.45, 1.2, 28, 0.7, 0x4f7d30).crown(-1.0, 3.9, -0.7, 1.4, 1.2, 28, 0.7, 0x669638),
    B(2).solid(cyl(0.2, 0.32, 3, 3), bark).crown(0.05, 4.1, 0, 2.3, 2.0, 16, 1.35, 0x588633));
  add('tree', B(3).solid(cyl(0.13, 0.27, 2.9, 8), bark).solid(cyl(0.04, 0.11, 1.5, 5), bark, { pos: [0, 2.2, 0], rot: [0.2, 0, -0.7] }).solid(cyl(0.04, 0.1, 1.4, 5), bark, { pos: [0, 2.3, 0], rot: [-0.3, 0, 0.7] })
    .crown(0, 4.0, 0, 1.75, 1.6, 46, 0.7, 0x5f9238).crown(0.9, 3.4, 0.5, 1.2, 1.0, 22, 0.6, 0x558433).crown(-0.8, 3.5, -0.6, 1.2, 1.0, 22, 0.6, 0x6a9c3e),
    B(4).solid(cyl(0.16, 0.26, 2.8, 3), bark).crown(0.05, 4.0, 0, 2.0, 1.8, 16, 1.15, 0x5d8f38));
  add('pine', B(5).solid(cyl(0.05, 0.26, 8.3, 7), 0x5a4636).fir(1.9, 8.7, 2.45, 15, 7, 0x47703a).crown(0, 5.2, 0, 0.5, 3.4, 26, 0.55, 0x3c5f30, 'needle'), B(6).solid(cyl(0.12, 0.25, 3, 3), 0x5a4636).fir(2.4, 8.4, 2.5, 6, 4, 0x3e6538));
  add('swampTree', B(7).solid(cyl(0.24, 0.74, 5, 9), 0x4a4336).crown(0, 5.3, 0, 3.2, 1.3, 52, 0.85, 0x465428).crown(1.3, 4.7, -0.6, 2.1, 1.0, 26, 0.75, 0x3e4a24)
    .crown(1.7, 3.8, 0.9, 0.35, 1.2, 9, 0.4, 0x5c683e).crown(-1.6, 3.9, -0.4, 0.35, 1.2, 9, 0.4, 0x5c683e).crown(-0.7, 3.8, 1.7, 0.3, 1.1, 8, 0.4, 0x5c683e), B(8).solid(cyl(0.25, 0.65, 5, 3), 0x4a4336).crown(0.25, 5.1, -0.1, 3.4, 1.5, 16, 1.5, 0x445227));
  add('jungleTree', B(9).solid(cyl(0.26, 0.52, 8, 9), 0x57482f).solid(cyl(0.05, 0.3, 1.8, 4), 0x57482f, { pos: [0.5, -0.1, 0], rot: [0, 0, 0.3] }).solid(cyl(0.05, 0.3, 1.8, 4), 0x57482f, { pos: [-0.4, -0.1, 0.3], rot: [-0.3, 0, -0.3] })
    .crown(0, 8.4, 0, 3.6, 1.5, 52, 1.0, 0x3f7a2e).crown(1.6, 7.1, 0.8, 2.4, 1.1, 24, 0.85, 0x4c8a34).crown(-1.5, 6.7, -0.7, 2.2, 1.0, 24, 0.85, 0x376d2b), B(10).solid(cyl(0.28, 0.5, 8, 3), 0x57482f).crown(0.1, 7.9, 0, 4.0, 1.9, 16, 1.75, 0x3f7a2e));
  const trunk = (b, n) => b.solid(cyl(0.16, 0.28, 3.4, n), 0x86704f, { rot: [0, 0, -0.06] }).solid(cyl(0.12, 0.17, 3.2, n), 0x8c7655, { pos: [0.2, 3.3, 0], rot: [0, 0, -0.14] });
  add('palmTree', trunk(B(11), 8).palm(0.65, 6.45, 0, 13, 3.3, 0x64963e), trunk(B(12), 3).palm(0.65, 6.45, 0, 6, 3.4, 0x64963e));
  const city = (b, n) => { for (let k = 0; k < 6; k++) b.solid(new THREE.CylinderGeometry(0.17 - k * 0.012, 0.2 - k * 0.012, 1.3, n), k % 2 ? 0x86704f : 0x7a6547, { pos: [k * k * 0.03, 0.65 + k * 1.2, 0], rot: [0, 0, -k * 0.04] }); return b; };
  add('palm', city(B(13), 8).palm(0.75, 7.3, 0, 13, 3.4, 0x5f9440), city(B(14), 3).palm(0.75, 7.3, 0, 6, 3.5, 0x5f9440));
  add('bush', B(15).crown(0, 0.55, 0, 1.1, 0.75, 22, 0.5, 0x5a8636), B(16).crown(0, 0.55, 0, 1.1, 0.75, 6, 0.85, 0x5a8636));
  add('fern', B(17).palm(0, 0.15, 0, 9, 1.25, 0x5a9a40));
  add('reeds', B(18).tuft(4, 0.55, 1.1, 0x8b9a52), B(19).tuft(2, 0.6, 1.1, 0x8b9a52));
  const rk = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), rg = rockGeometry(); { const n = rg.attributes.position.count, c = new Float32Array(n * 3); _k.set(0x8a857c); for (let i = 0; i < n; i++) { const k = 0.7 + 0.35 * Math.min(1, Math.max(0, rg.attributes.position.getY(i))); c[i * 3] = _k.r * k; c[i * 3 + 1] = _k.g * k; c[i * 3 + 2] = _k.b * k; } rg.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
  geos.push(rg); T.rock = { geo: [rg, null], mat: rk };
  return { types: T, dispose() { for (const g of geos) g.dispose(); mat.dispose(); rk.dispose(); } };
}
