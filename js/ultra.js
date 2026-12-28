// ULTRA graphics. Everything here runs only while Graphics is set to Ultra; the other modes never use it.
// Scene (HDR, smooth edges) -> contact shadows -> motion blur, light shafts, bloom -> film look -> screen.
// The game's own fog switches to THREE.FogExp2, and the shader parts below exist only for that kind of fog.
import * as THREE from 'three';
import { G } from './state.js';
import { clamp, damp } from './util.js';
import { SEA, WH, TRES, inCity, distRoad, townAt, siteAt } from './land.js';
import { groundAt, groundColor, inYard, heightGrid } from './terrain.js';
import { swapModels } from './scatter.js';
import { STYLES } from './textures.js';
import { ultraModels, leafTexture, grassGeometry, hookLeaves } from './ultramodels.js';
import { Swap } from './ultraswap.js';

// ---------- the main numbers, in one place ----------
export const CFG = {
  far: 1000, haze: 800, bloom: 0.055, shafts: 0.3, ao: 1.0, blur: 0.5, vignette: 0.32, grain: 0.014, exposure: 1.05,
  cloudCover: 0.5, cloudMap: 1024, cloudStrips: 32, waves: 1, grass: true, samples: 4,
  models: true, carDistance: 70, peopleDistance: 45, // detailed cars, people and weapons, and how many metres away they are used
  motion: true, // detailed movement of people, cars, boats, doors and pickups (more numbers in ultraanim.js and ultramotion.js)
};

// ---------- shared sky colour: the sky, the haze and the water all use this ----------
const SH = { top: { x: 0, y: 0, z: 0 }, sun: { x: 0, y: 1, z: 0 }, sunC: { x: 0, y: 0, z: 0 } }; // plain objects: every material shares them
const U = { uHcTop: { value: SH.top }, uHcSun: { value: SH.sun }, uHcSunC: { value: SH.sunC } };
const SKY = `
uniform vec3 uHcTop, uHcSun, uHcSunC;
vec3 hcSky(vec3 d, vec3 hor){
  float up = max(d.y, 0.0), s = max(dot(d, uHcSun), 0.0), low = 1.0 - smoothstep(0.05, 0.5, uHcSun.y);
  vec3 h = mix(hor, mix(hor * vec3(0.5, 0.55, 0.8), hor, 0.2 + 0.8 * pow(dot(d, uHcSun) * 0.5 + 0.5, 2.0)), low * step(-0.12, uHcSun.y));
  return mix(h, uHcTop, 1.0 - exp(-up * 3.4)) + uHcSunC * (0.2 * pow(s, 7.0) + 0.35 * pow(s, 90.0));
}`;
const C = THREE.ShaderChunk;
C.fog_pars_vertex = C.fog_pars_vertex.replace('varying float vFogDepth;', 'varying float vFogDepth;\n#ifdef FOG_EXP2\n varying vec3 vFogW;\n#endif');
C.fog_vertex = C.fog_vertex.replace('vFogDepth = - mvPosition.z;', 'vFogDepth = - mvPosition.z;\n#ifdef FOG_EXP2\n vFogW = mvPosition.xyz * mat3( viewMatrix );\n#endif');
C.fog_pars_fragment = `#ifdef FOG_EXP2
#ifdef USE_FOG
 varying vec3 vFogW;
 ${SKY}
#endif
#endif
` + C.fog_pars_fragment;
const HAZE = `float hcD = length(vFogW); vec3 hcR = vFogW / max(hcD, 1e-3);
 float hcA = 1.0 - exp(-pow(hcD * fogDensity, 1.5) * exp(-max(cameraPosition.y + vFogW.y * 0.5, 0.0) * 0.0035));
 hcA = max(hcA, smoothstep(0.78, 0.97, hcD * ${(1 / CFG.far).toFixed(6)}));`;
C.fog_fragment = `#ifdef FOG_EXP2
#ifdef USE_FOG
 ${HAZE}
 gl_FragColor.rgb = mix(gl_FragColor.rgb, hcSky(normalize(vec3(hcR.x, max(hcR.y, 0.015), hcR.z)), fogColor), hcA);
#endif
#else
${C.fog_fragment}
#endif`;
// The same light for less work, only in Ultra: a shadow is looked up in 16 places, but where 6 of them agree the other 10 do too.
// Lamps that are off, and sides that face away from the light, are skipped.
const cut = (k, from, to) => { if (!C[k].includes(from)) console.warn('Ultra: shader part not found', k); C[k] = C[k].replace(from, to); };
const SPOT = (x, y) => `texture2DCompare( shadowMap, uv + vec2( ${x}, ${y} ), shadowCoord.z )`;
cut('shadowmap_pars_fragment', 'uv -= f * texelSize;', `uv -= f * texelSize;
#ifdef FOG_EXP2
 float hcS = ${[['-dx', '-dy'], ['2.0 * dx', '-dy'], ['-dx', '2.0 * dy'], ['2.0 * dx', '2.0 * dy'], ['0.0', '0.0'], ['dx', 'dy']].map((q) => SPOT(...q)).join(' + ')};
 if (hcS < 0.5) return 1.0 - shadowIntensity; if (hcS > 5.5) return 1.0;
#endif`);
cut('lights_fragment_begin', 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap', `#ifdef FOG_EXP2
 directLight.visible = directLight.visible && dot( geometryNormal, directLight.direction ) > 0.0;
#endif
directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap`);
cut('lights_physical_pars_fragment', 'vec3 irradiance = dotNL * directLight.color;', `vec3 irradiance = dotNL * directLight.color;
#if defined( FOG_EXP2 ) && ! defined( USE_CLEARCOAT )
 if (irradiance == vec3(0.0)) return;
#endif`);
for (const k in THREE.ShaderLib) if (THREE.ShaderLib[k].uniforms.fogColor) Object.assign(THREE.ShaderLib[k].uniforms, U);

// ---------- noise textures ----------
function perlin(n, seed) { // tiling gradient noise on an n x n grid
  const g = new Float32Array(n * n * 2); let s = seed;
  for (let i = 0; i < n * n; i++) { s = (s * 1664525 + 1013904223) >>> 0; const a = (s / 4294967296) * 6.2832; g[i * 2] = Math.cos(a); g[i * 2 + 1] = Math.sin(a); }
  const f = (t) => t * t * t * (t * (t * 6 - 15) + 10), dot = (i, j, x, y) => { const k = ((j % n) * n + (i % n)) * 2; return g[k] * x + g[k + 1] * y; };
  return (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = f(u), b = f(v), p = dot(i, j, u, v), q = dot(i + 1, j, u - 1, v), r = dot(i, j + 1, u, v - 1), t = dot(i + 1, j + 1, u - 1, v - 1); return p + (q - p) * a + (r - p) * b + (p - q - r + t) * a * b; };
}
let T = null;
function textures() {
  if (T) return T;
  // rg = slope of a fine rough surface, b = soft patches, a = cracks
  const N = 512, h = new Float32Array(N * N), d = new Uint8Array(N * N * 4), oct = [8, 16, 32, 64, 128].map((n, k) => [perlin(n, 11 + k * 7), n / N, 0.62 ** k]);
  const soft = [4, 8, 16, 32].map((n, k) => [perlin(n, 91 + k * 5), n / N, 0.55 ** k]), cr = [perlin(6, 5), perlin(12, 17), perlin(24, 29)];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let v = 0; for (const [f, s, a] of oct) v += f(i * s, j * s) * a; h[j * N + i] = v; }
  const u8 = (v) => clamp(Math.round(v * 255), 0, 255);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const o = (j * N + i) * 4, x = h[j * N + ((i + 1) % N)] - h[j * N + ((i + N - 1) % N)], y = h[((j + 1) % N) * N + i] - h[((j + N - 1) % N) * N + i];
    let s = 0; for (const [f, k, a] of soft) s += f(i * k, j * k) * a;
    const wx = cr[2]((i * 24) / N, (j * 24) / N) * 0.35, c = Math.min(Math.abs(cr[0]((i * 6) / N, (j * 6) / N) + wx * 0.3), Math.abs(cr[1]((i * 12) / N, (j * 12) / N) + wx * 0.4) + 0.012);
    d[o] = u8(0.5 + x * 1.1); d[o + 1] = u8(0.5 + y * 1.1); d[o + 2] = u8(0.5 + s * 0.75); d[o + 3] = u8(1 - c * 26);
  }
  const noise = new THREE.DataTexture(d, N, N); noise.wrapS = noise.wrapT = THREE.RepeatWrapping; noise.magFilter = THREE.LinearFilter; noise.minFilter = THREE.LinearMipmapLinearFilter; noise.generateMipmaps = true; noise.anisotropy = G.maxAniso || 4; noise.needsUpdate = true;
  // clouds: a tiling block of billowy noise
  const M = 64, vol = new Uint8Array(M * M * M), rnd = []; let s = 77;
  for (let k = 0; k < 4; k++) { const n = 4 << k, a = new Float32Array(n * n * n); for (let i = 0; i < a.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; a[i] = s / 4294967296; } rnd.push([n, a, 0.55 ** k]); }
  const sm = (t) => t * t * (3 - 2 * t);
  for (let z = 0; z < M; z++) for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
    let v = 0, w = 0;
    for (const [n, a, amp] of rnd) {
      const fx = (x * n) / M, fy = (y * n) / M, fz = (z * n) / M, i = fx | 0, j = fy | 0, k = fz | 0, u = sm(fx - i), p = sm(fy - j), q = sm(fz - k), i1 = (i + 1) % n, j1 = (j + 1) % n, k1 = (k + 1) % n;
      const e = (jj, kk) => a[(kk * n + jj) * n + i] * (1 - u) + a[(kk * n + jj) * n + i1] * u;
      v += amp * ((e(j, k) * (1 - p) + e(j1, k) * p) * (1 - q) + (e(j, k1) * (1 - p) + e(j1, k1) * p) * q); w += amp;
    }
    vol[(z * M + y) * M + x] = u8(v / w);
  }
  const cloud = new THREE.Data3DTexture(vol, M, M, M); cloud.format = THREE.RedFormat; cloud.minFilter = cloud.magFilter = THREE.LinearFilter; cloud.wrapS = cloud.wrapT = cloud.wrapR = THREE.RepeatWrapping; cloud.unpackAlignment = 1; cloud.needsUpdate = true;
  return (T = { noise, cloud, leaf: leafTexture() });
}

// ---------- full-screen passes ----------
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quadScene = new THREE.Scene();
const quad = new THREE.Mesh(new THREE.BufferGeometry(), null); quad.frustumCulled = false; quadScene.add(quad);
quad.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const VS = 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (uniforms, fragmentShader) => new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: 'varying vec2 vUv;\n' + fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
const v = (value = null) => ({ value });

// Clouds are drawn into a map of the whole sky, a strip per frame. dir <-> map: the horizon is a circle.
const CLOUDS = `
uniform highp sampler3D uVol; uniform float uT, uCover; uniform vec2 uCam; uniform vec3 uHor; uniform float uNight;
${SKY}
float dens(vec3 p, bool fine){
  float h = (p.y - 620.0) / 520.0; if (h < 0.0 || h > 1.0) return 0.0;
  vec3 q = p * 0.00034 + vec3(uT * 0.0011, 0.0, uT * 0.0004);
  float n = texture(uVol, q).r * 0.72 + texture(uVol, q * 2.7 + 0.31).r * 0.28;
  float d = smoothstep(1.0 - uCover, 1.16 - uCover, n + 0.03) * smoothstep(0.0, 0.12, h) * smoothstep(1.0, 0.3, h);
  if (fine && d > 0.0) d = clamp(d - (1.0 - d) * texture(uVol, q * 11.0).r * 0.75, 0.0, 1.0);
  return d;
}
void main(){
  vec2 m = vUv * 2.0 - 1.0; float r2 = dot(m, m); vec3 rd = normalize(vec3(2.0 * m.x, max(1.0 - r2, 0.012), 2.0 * m.y));
  gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); if (r2 > 1.05) return;
  bool sunUp = uHcSun.y > -0.06; vec3 sd = sunUp ? normalize(vec3(uHcSun.x, max(uHcSun.y, 0.05), uHcSun.z)) : normalize(vec3(-uHcSun.x, -uHcSun.y, 0.3));
  float t0 = 620.0 / rd.y, t1 = min(1140.0 / rd.y, t0 + 5200.0), dt = (t1 - t0) / 56.0;
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), left = 1.0, far = 0.0, c = dot(rd, sd);
  float phase = 0.55 + 1.1 * pow(max(c, 0.0), 8.0); vec3 sum = vec3(0.0);
  vec3 sunL = sunUp ? uHcSunC * 1.9 + 0.12 * uHor : vec3(0.05, 0.06, 0.09), amb = uHor * 0.42 + uHcTop * 0.5;
  for (int i = 0; i < 56; i++) {
    float t = t0 + (float(i) + jit) * dt; vec3 p = vec3(uCam.x, 0.0, uCam.y) + rd * t; float d = dens(p, true);
    if (d < 0.01) continue;
    float s = 0.0; for (int j = 1; j <= 4; j++) s += dens(p + sd * float(j * j) * 14.0, false) * float(2 * j - 1);
    float h = (p.y - 620.0) / 520.0, k = exp(-d * dt * 0.011);
    vec3 L = amb * (0.55 + 0.6 * h) + sunL * phase * (exp(-s * 0.34) + 0.18 * exp(-s * 0.07));
    sum += left * (1.0 - k) * L; far += left * (1.0 - k) * t; left *= k; if (left < 0.02) break;
  }
  far /= max(1.0 - left, 1e-3); float fade = exp(-far * 0.00021) * smoothstep(0.02, 0.12, rd.y); // far ones melt into the haze
  gl_FragColor = vec4(sum * fade, 1.0 - (1.0 - left) * fade);
}`;
const CLOUDMAP = `
uniform sampler2D uC0, uC1; uniform float uCm;
vec4 hcClouds(vec3 d){ d.y = max(d.y, 0.0); vec2 q = d.xz / (1.0 + d.y) * 0.5 + 0.5; return mix(texture2D(uC0, q), texture2D(uC1, q), uCm); }`;
const DOME = `varying vec3 vDir; uniform vec3 uHor, uMoon; uniform float uNight, uDisc, uT;
${SKY}${CLOUDMAP}
float h31(vec3 p){ p = fract(p * vec3(0.1031, 0.103, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
void main(){
  vec3 d = normalize(vDir); vec3 col = hcSky(d, uHor); float edge = smoothstep(-0.02, 0.06, d.y);
  if (uDisc > 0.0) {
    float s = dot(d, uHcSun); col += uHcSunC * (smoothstep(0.99985, 0.99994, s) * 22.0 + pow(max(s, 0.0), 1500.0) * 3.0) * edge;
    if (uNight > 0.02) {
      vec3 g = d * 210.0, id = floor(g), f = fract(g) - 0.5; float r = h31(id), tw = 0.75 + 0.25 * sin(uT * (2.0 + r * 5.0) + r * 60.0);
      float band = exp(-pow(dot(d, normalize(vec3(0.5, 0.35, -0.8))) * 3.2, 2.0)); // the milky way
      col += (step(0.9955 - band * 0.004, r) * smoothstep(0.42, 0.05, length(f)) * tw * (0.35 + 1.6 * fract(r * 977.0)) * mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.85, 0.7), fract(r * 313.0)) + band * vec3(0.006, 0.007, 0.012)) * uNight * edge;
      float m = dot(d, uMoon); vec3 mx = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0))), my = cross(mx, uMoon); vec2 q = vec2(dot(d, mx), dot(d, my)) / 0.022;
      float disc = smoothstep(1.0, 0.93, length(q)) * step(0.0, m), sea = smoothstep(0.55, 0.2, length(q - vec2(-0.3, 0.25))) + smoothstep(0.35, 0.1, length(q - vec2(0.35, -0.1)));
      col = mix(col, vec3(1.5, 1.55, 1.6) * (1.0 - 0.35 * sea), disc * uNight); col += vec3(0.5, 0.6, 0.8) * pow(max(m, 0.0), 260.0) * 0.12 * uNight;
    }
  }
  vec4 c = hcClouds(d); col = col * c.a + c.rgb;
  if (uDisc > 0.0) { if (d.y < 0.0) col = mix(col, uHor * 0.35, clamp(-d.y * 5.0, 0.0, 1.0)); }
  else { // only seen in reflections: a soft skyline and the street below it
    float a = atan(d.x, d.z) * 9.0, i = floor(a), r = fract(sin(i * 91.7) * 4375.5), r2 = fract(sin(floor(a * 0.43 + 0.3) * 37.1) * 9137.3), top = max(0.03 + 0.17 * r * r, 0.02 + 0.24 * r2 * r2);
    vec3 tower = (uHor * 0.42 + uHcTop * 0.12) * (0.65 + 0.5 * r) * (0.86 + 0.14 * step(0.5, fract(d.y * 60.0))); col = mix(col, tower, smoothstep(top + 0.012, top - 0.012, d.y) * 0.9);
    col = mix(col, uHor * 0.17, smoothstep(0.02, -0.25, d.y));
  }
  gl_FragColor = vec4(col, 1.0);
}`;

// Contact shadows: corners, under cars, between buildings.
const AO = `uniform sampler2D tDepth; uniform vec2 uPx, uTan; uniform float uNear, uFar;
float zAt(vec2 u){ float d = texture2D(tDepth, u).x; return uNear * uFar / (uFar - d * (uFar - uNear)); }
vec3 at(vec2 u){ float z = zAt(u); return vec3((u * 2.0 - 1.0) * uTan * z, z); }
void main(){
  vec3 p = at(vUv); gl_FragColor = vec4(1.0); if (p.z > 150.0) return;
  vec3 r = at(vUv + vec2(uPx.x, 0.0)), l = at(vUv - vec2(uPx.x, 0.0)), t = at(vUv + vec2(0.0, uPx.y)), b = at(vUv - vec2(0.0, uPx.y));
  vec3 dx = abs(r.z - p.z) < abs(p.z - l.z) ? r - p : p - l, dy = abs(t.z - p.z) < abs(p.z - b.z) ? t - p : p - b, n = normalize(cross(dy, dx)); if (dot(n, p) > 0.0) n = -n;
  float R = 0.35 + p.z * 0.022, rot = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), o = 0.0;
  for (int i = 0; i < 14; i++) {
    float f = (float(i) + 0.5) / 14.0, a = float(i) * 2.39996 + rot; vec2 q = vUv + vec2(cos(a), sin(a)) * f * R / (uTan * p.z) * 0.5;
    vec3 e = at(q) - p; float d2 = dot(e, e); o += max(dot(e, n) - 0.02 - p.z * 0.0012, 0.0) / (d2 + 0.02) * smoothstep(R * R * 1.6, 0.0, d2) * R;
  }
  float k = exp(-o * 0.27); gl_FragColor = vec4(mix(k, 1.0, smoothstep(70.0, 150.0, p.z)));
}`;
const DOWN = `uniform sampler2D tMap; uniform vec2 uPx; uniform float uFirst;
vec3 s(vec2 o){ vec3 c = min(texture2D(tMap, vUv + o * uPx).rgb, vec3(30.0)); if (uFirst > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= max(l - 1.1, 0.0) / max(l, 1e-3) / (1.0 + l * 0.08); } return c; }
void main(){ gl_FragColor = vec4((s(vec2(0.0)) * 4.0 + s(vec2(1.0)) + s(vec2(-1.0)) + s(vec2(1.0, -1.0)) + s(vec2(-1.0, 1.0))) / 8.0, 1.0); }`;
const UP = `uniform sampler2D tMap, tAdd; uniform vec2 uPx;
void main(){ vec3 c = vec3(0.0); for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) c += texture2D(tMap, vUv + vec2(i, j) * uPx).rgb * float((2 - abs(i)) * (2 - abs(j))); gl_FragColor = vec4(c / 16.0 + texture2D(tAdd, vUv).rgb, 1.0); }`;
const SHAFTS = `uniform sampler2D tDepth, tMap; uniform vec2 uSun; uniform float uAsp;
void main(){ vec2 st = (uSun - vUv) / 40.0; float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), a = 0.0, w = 1.0; vec2 q = vUv + st * j;
  for (int i = 0; i < 40; i++) { vec2 k = clamp(q, 0.001, 0.999); vec2 e = (k - uSun) * vec2(uAsp, 1.0); a += step(0.99999, texture2D(tDepth, k).x) * w * exp(-dot(e, e) * 9.0) * min(dot(texture2D(tMap, k).rgb, vec3(0.33)), 2.0); q += st; w *= 0.965; }
  gl_FragColor = vec4(vec3(a / 24.0), 1.0); }`;
const FINAL = `uniform sampler2D tMap, tDepth, tAO, tBloom, tShaft; uniform mat4 uInv, uPrev; uniform vec2 uPx; uniform vec3 uRay;
uniform float uNear, uFar, uBloom, uBlur, uKeep, uExp, uVig, uGrain, uT, uAOk;
vec3 fit(vec3 x){ vec3 a = x * (x + 0.0245786) - 0.000090537, b = x * (0.983729 * x + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 c){ c *= uExp / 0.6; // the same film curve as the other modes
  c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
  return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * fit(c), 0.0, 1.0); }
void main(){
  float d = texture2D(tDepth, vUv).x, z = uNear * uFar / (uFar - d * (uFar - uNear)), n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 c = texture2D(tMap, vUv).rgb;
  if (uBlur > 0.0) { // the world smears with fast camera moves; the player and their car stay sharp
    vec4 w = uInv * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0), p = uPrev * vec4(w.xyz / w.w, 1.0); vec2 vel = (vUv - (p.xy / p.w * 0.5 + 0.5)) * uBlur * smoothstep(uKeep, uKeep * 1.7, z); float l = length(vel); vel *= min(1.0, 0.022 / max(l, 1e-5));
    if (l > 0.0006) { vec3 s = c; float t = 1.0; for (int i = 0; i < 8; i++) { vec2 q = clamp(vUv + vel * ((float(i) + n) / 8.0 - 0.5), 0.001, 0.999); float e = texture2D(tDepth, q).x, k = step(uKeep, uNear * uFar / (uFar - e * (uFar - uNear))); s += min(texture2D(tMap, q).rgb, vec3(20.0)) * k; t += k; } c = s / t; }
  }
  float ao = 0.0, aw = 0.0; for (int i = -1; i <= 2; i++) for (int j = -1; j <= 2; j++) { vec2 q = vUv + (vec2(i, j) - 0.5) * uPx * 2.0; float e = texture2D(tDepth, q).x, k = exp(-abs(uNear * uFar / (uFar - e * (uFar - uNear)) - z) / (0.12 + z * 0.02)) + 1e-4; ao += texture2D(tAO, q).x * k; aw += k; }
  c *= mix(1.0, ao / aw, uAOk);
  c += texture2D(tBloom, vUv).rgb * uBloom + uRay * texture2D(tShaft, vUv).x;
  c = aces(max(c, 0.0)); float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 1.05) * mix(vec3(0.965, 0.99, 1.045), vec3(1.025, 1.0, 0.965), smoothstep(0.08, 0.65, l));
  vec2 q = vUv - 0.5; c *= 1.0 - uVig * dot(q, q); c += (fract(sin(dot(gl_FragCoord.xy + fract(uT) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * uGrain * (0.1 + 1.5 * l);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
  #include <colorspace_fragment>
}`;

// ---------- water ----------
function waterGeometry() { // rings: fine near the camera, coarse far away
  const R = 110, A = 144, p = [0, 0, 0], ix = [];
  for (let r = 0; r < R; r++) { const d = 0.5 * Math.pow(1.0766, r); for (let a = 0; a < A; a++) { const t = (a / A) * 6.283185; p.push(Math.cos(t) * d, 0, Math.sin(t) * d); } }
  for (let a = 0; a < A; a++) ix.push(0, 1 + ((a + 1) % A), 1 + a);
  for (let r = 0; r < R - 1; r++) for (let a = 0; a < A; a++) { const b = (a + 1) % A, i = 1 + r * A; ix.push(i + a, i + b, i + A + a, i + b, i + A + b, i + A + a); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); return g;
}
const HG = `uniform sampler2D uH; uniform vec3 uHb; float ground(vec2 p){ vec2 q = (p - uHb.xy) / uHb.z; vec2 e = abs(q - 0.5); return max(e.x, e.y) > 0.495 ? -14.0 : texture2D(uH, q).r; }`;
const WVS = `uniform float uT, uAmp; varying vec3 vW, vN; varying float vDep; ${HG}
void wave(vec2 d, float a, float len, vec2 p, inout vec3 o, inout vec3 n){ float k = 6.2831853 / len, f = k * dot(d, p) - sqrt(9.8 * k) * uT, c = cos(f), s = sin(f); o += vec3(-d.x * a * s, a * c, -d.y * a * s); n += vec3(d.x * k * a * s, 0.0, d.y * k * a * s); }
void main(){
  vec3 w = vec3(position.x + cameraPosition.x, ${SEA.toFixed(3)}, position.z + cameraPosition.z); vDep = ${SEA.toFixed(3)} - ground(w.xz);
  float r = length(position.xz), k = uAmp * smoothstep(0.1, 5.0, vDep); vec3 o = vec3(0.0); vN = vec3(0.0, 1.0, 0.0);
  wave(normalize(vec2(0.8, 0.6)), 0.052 * k * smoothstep(500.0, 100.0, r), 27.0, w.xz, o, vN); wave(normalize(vec2(-0.35, 0.94)), 0.036 * k * smoothstep(300.0, 60.0, r), 16.0, w.xz, o, vN);
  wave(normalize(vec2(0.97, -0.25)), 0.024 * k * smoothstep(160.0, 40.0, r), 9.3, w.xz, o, vN); wave(normalize(vec2(0.3, -0.95)), 0.013 * k * smoothstep(80.0, 20.0, r), 5.1, w.xz, o, vN);
  vW = w + o; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const WFS = `uniform float uT, uAmp, fogDensity, uNight; uniform vec3 uHor, uCol, uMoon; uniform sampler2D uN; varying vec3 vW, vN; varying float vDep; ${HG}${SKY}${CLOUDMAP}
void main(){
  vec3 vFogW = vW - cameraPosition; ${HAZE}
  float dep = max(${SEA.toFixed(3)} - ground(vW.xz), 0.0) + (vW.y - ${SEA.toFixed(3)}); vec2 p = vW.xz;
  vec2 g = (texture2D(uN, p * 0.011 + uT * vec2(0.006, 0.004)).rg - 0.5) * 0.7 + (texture2D(uN, p.yx * 0.027 - uT * vec2(0.011, 0.007)).rg - 0.5) * 0.55 * smoothstep(420.0, 40.0, hcD) + (texture2D(uN, p * 0.083 + uT * vec2(-0.02, 0.026)).rg - 0.5) * 0.4 * smoothstep(90.0, 5.0, hcD);
  float gust = texture2D(uN, p * 0.0013 + uT * 0.0006).b; vec3 n = normalize(vN + vec3(g.x, 0.0, g.y) * (0.35 + 0.65 * gust) * (0.4 + 0.6 * uAmp) * mix(1.0, 0.45, smoothstep(60.0, 600.0, hcD)));
  float nv = max(dot(n, -hcR), 0.0), F = 0.02 + 0.98 * pow(1.0 - nv, 5.0); F *= mix(1.0, 0.72, smoothstep(50.0, 400.0, hcD)); // rough water far away reflects less of the horizon
  vec3 R = reflect(hcR, n); R.y = sqrt(R.y * R.y + 0.004); R = normalize(R); vec4 cl = hcClouds(R); vec3 refl = hcSky(R, uHor) * cl.a + cl.rgb;
  vec3 amb = (uHor + uHcTop) * 0.45 + uHcSunC * 0.55 * max(uHcSun.y, 0.0) + 0.004;
  vec3 deep = uCol * vec3(0.42, 0.62, 0.55), shal = mix(uCol, vec3(0.10, 0.42, 0.40), 0.55 * uAmp) * 1.5, body = mix(shal, deep, 1.0 - exp(-dep * 0.42)) * amb;
  body += uHcSunC * vec3(0.02, 0.10, 0.09) * uAmp * pow(max(dot(hcR, uHcSun), 0.0), 3.0) * smoothstep(-0.02, 0.12, vW.y - ${SEA.toFixed(3)}); // light through the crests
  vec3 c = mix(body, refl, F); float s = max(dot(R, uHcSun), 0.0);
  c += uHcSunC * min(pow(s, 260.0) * 9.0 + pow(s, 28.0) * 0.18, 9.0) * smoothstep(-0.03, 0.05, uHcSun.y) + vec3(0.6, 0.7, 0.9) * pow(max(dot(R, uMoon), 0.0), 160.0) * 0.8 * uNight;
  float fn = texture2D(uN, p * 0.05 + uT * 0.01).b, f2 = texture2D(uN, p * 0.21 - uT * 0.014).b;
  float foam = (smoothstep(0.55, 0.0, dep + (fn - 0.5) * 0.7) + 0.7 * smoothstep(0.75, 1.0, sin(dep * 5.0 + uT * 1.1 + fn * 7.0)) * smoothstep(1.7, 0.3, dep)) * smoothstep(0.38, 0.62, f2) * uAmp;
  c = mix(c, amb * 1.35, clamp(foam, 0.0, 0.85) * smoothstep(400.0, 80.0, hcD));
  float a = max(1.0 - exp(-dep * mix(2.2, 1.0, uAmp)), max(F, foam));
  c = mix(c, hcSky(normalize(vec3(hcR.x, 0.015, hcR.z)), uHor), hcA); gl_FragColor = vec4(c, clamp(max(a, hcA), 0.0, 1.0));
}`;

// ---------- surface detail: added to the game's own materials while Ultra is on ----------
const NZ = 'uniform sampler2D uHcN;\nvec3 hcG = vec3(0.0); float hcRgh = 0.0;\n';
const POS = 'vec3 hcP = cameraPosition + vFogW; float hcL = length(vFogW); vec3 hcWN = inverseTransformDirection(normalize(vNormal), viewMatrix);\n';
const HOOKS = {
  terrain: `${POS} float big = texture2D(uHcN, hcP.xz * 0.0031).b, mid = texture2D(uHcN, hcP.xz * 0.021 + 0.37).b; const mat2 TW = mat2(0.788, -0.616, 0.616, 0.788); vec4 fine = texture2D(uHcN, TW * hcP.xz * 0.137); // turned, so no rows show
    float green = smoothstep(0.0, 0.05, diffuseColor.g - max(diffuseColor.r, diffuseColor.b)), steep = smoothstep(0.86, 0.7, hcWN.y + (mid - 0.5) * 0.25), nearK = smoothstep(120.0, 10.0, hcL), snow = smoothstep(0.55, 0.75, min(diffuseColor.r, diffuseColor.b));
    diffuseColor.rgb *= 0.62 + 0.42 * big + 0.36 * mid; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * mix(vec3(1.22, 1.02, 0.62), vec3(0.72, 0.95, 0.85), big), green * 0.75);
    float bare = green * smoothstep(0.62, 0.76, mid) * 0.6; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.095, 0.055), bare);
    vec3 pr = abs(hcWN.x) > abs(hcWN.z) ? hcP.zyx : hcP.xyz; vec4 rk = texture2D(uHcN, pr.xy * vec2(0.045, 0.11)), rk2 = texture2D(uHcN, pr.xy * 0.31);
    float layer = 0.5 + 0.5 * sin(hcP.y * 1.7 + rk.b * 9.0); vec3 rock = mix(vec3(0.17, 0.15, 0.13), vec3(0.32, 0.29, 0.25), rk.b * 0.7 + layer * 0.3) * (0.75 + 0.5 * rk2.b) * (1.0 - 0.45 * rk.a);
    diffuseColor.rgb = mix(diffuseColor.rgb, rock, steep * 0.85); float tiny = smoothstep(17.0, 2.0, hcL); vec4 tn = texture2D(uHcN, TW * TW * hcP.xz * 0.61); diffuseColor.rgb *= 0.86 + 0.28 * mix(0.5, fine.b, nearK); diffuseColor.rgb *= mix(1.0, 0.72 + 0.56 * tn.b, tiny * (1.0 - 0.6 * snow));
    float wet = smoothstep(${(SEA + 0.75).toFixed(2)}, ${(SEA + 0.1).toFixed(2)}, hcP.y + (mid - 0.5) * 0.35); diffuseColor.rgb *= 1.0 - 0.42 * wet;
    vec2 gg = (texture2D(uHcN, hcP.xz * 0.035).rg - 0.5) * 0.55 + (fine.rg - 0.5) * 0.9 * nearK + (tn.rg - 0.5) * 0.9 * tiny; hcG = vec3(gg.x, 0.0, gg.y) * (1.0 - 0.6 * snow) * (1.0 - steep); vec2 rg = (rk.rg - 0.5) * 1.5 + (rk2.rg - 0.5) * nearK; hcG += (abs(hcWN.x) > abs(hcWN.z) ? vec3(0.0, rg.y, rg.x) : vec3(rg.x, rg.y, 0.0)) * steep;
    hcRgh = -0.6 * wet - 0.32 * snow - 0.12 * steep;`,
  road: `${POS} float mid = texture2D(uHcN, hcP.xz * 0.023).b, big = texture2D(uHcN, hcP.xz * 0.006 + 0.2).b; vec4 f = texture2D(uHcN, hcP.xz * 0.45); float nearK = smoothstep(90.0, 8.0, hcL), paint = smoothstep(0.12, 0.3, max(diffuseColor.r, diffuseColor.g));
    float crack = texture2D(uHcN, hcP.xz * 0.052 + 0.13).a * smoothstep(0.5, 0.62, big) * (1.0 - paint * 0.6) * smoothstep(140.0, 30.0, hcL);
    diffuseColor.rgb *= 0.55 + 0.5 * mid + 0.3 * big; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.05, 1.0, 0.92), 0.8); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.45 + 0.9 * f.b), paint * 0.55); diffuseColor.rgb *= (1.0 - 0.6 * crack) * mix(1.0, 0.62 + 0.5 * texture2D(uHcN, hcP.xz * 1.3).b + 0.35 * f.b, nearK);
    float patchy = smoothstep(0.56, 0.6, mid) * smoothstep(0.45, 0.6, big); diffuseColor.rgb *= 1.0 - 0.2 * patchy; hcRgh = -0.22 * patchy - 0.2 * smoothstep(0.4, 0.75, mid) - 0.12 * paint;
    vec2 g = (f.rg - 0.5) * 0.7 * nearK * (1.0 - 0.6 * patchy); hcG = vec3(g.x, 0.0, g.y);`,
  floor: `${POS} float mid = texture2D(uHcN, hcP.xz * 0.027).b, big = texture2D(uHcN, hcP.xz * 0.007).b; vec4 f = texture2D(uHcN, hcP.xz * 0.37); float nearK = smoothstep(80.0, 8.0, hcL);
    vec2 slab = floor(hcP.xz * 0.5); float id = fract(sin(dot(slab, vec2(12.99, 78.23))) * 43758.5); diffuseColor.rgb *= (0.62 + 0.4 * mid + 0.3 * big) * (0.92 + 0.14 * id) * vec3(1.03, 1.0, 0.95);
    float crack = texture2D(uHcN, hcP.xz * 0.06 + 0.41).a * smoothstep(0.55, 0.65, big) * nearK; diffuseColor.rgb *= 1.0 - 0.4 * crack; float stain = smoothstep(0.6, 0.7, texture2D(uHcN, hcP.zx * 0.05).b); diffuseColor.rgb *= 1.0 - 0.18 * stain; hcRgh = -0.15 * stain;
    vec2 g = (f.rg - 0.5) * 0.45 * nearK; hcG = vec3(g.x, 0.0, g.y) * step(0.5, hcWN.y);`,
  lawn: `${POS} float mid = texture2D(uHcN, hcP.xz * 0.03).b, big = texture2D(uHcN, hcP.xz * 0.006).b; vec4 f = texture2D(uHcN, hcP.xz * 0.33); float nearK = smoothstep(80.0, 8.0, hcL);
    diffuseColor.rgb *= 0.55 + 0.45 * mid + 0.35 * big; diffuseColor.rgb *= mix(vec3(1.3, 1.05, 0.6), vec3(0.8, 0.95, 0.8), big); diffuseColor.rgb *= 0.7 + 0.6 * mix(0.5, f.b, nearK); vec2 g = (f.rg - 0.5) * 1.3 * nearK; hcG = vec3(g.x, 0.0, g.y);`,
  solid: `${POS} vec3 a = abs(hcWN); vec2 q = a.y > 0.6 ? hcP.xz : a.x > a.z ? hcP.zy : hcP.xy; float mid = texture2D(uHcN, q * 0.05).b, streak = texture2D(uHcN, q * vec2(0.3, 0.03)).b; vec4 f = texture2D(uHcN, q * 0.4); float nearK = smoothstep(80.0, 8.0, hcL);
    diffuseColor.rgb *= (0.72 + 0.42 * mid) * mix(1.0, 0.75 + 0.45 * streak, step(a.y, 0.6)) * (0.88 + 0.24 * mix(0.5, f.b, nearK)); vec2 g = (f.rg - 0.5) * 0.4 * nearK; hcG = a.y > 0.6 ? vec3(g.x, 0.0, g.y) : a.x > a.z ? vec3(0.0, g.y, g.x) : vec3(g.x, g.y, 0.0); hcRgh = (mid - 0.5) * 0.3;`,
};
const facadeHook = (s, glassy) => `${POS} vec3 hcT = normalize(cross(vec3(0.0, 1.0, 0.0), hcWN)); vec2 hc = vMapUv * 8.0, cell = floor(hc), q = (hc - cell) * 64.0, aa = max(fwidth(hc) * 64.0, 0.001);
  float win = smoothstep(${s.ix.toFixed(1)} - aa.x, ${s.ix.toFixed(1)} + aa.x, min(q.x, 64.0 - q.x)) * smoothstep(${s.iy.toFixed(1)} - aa.y, ${s.iy.toFixed(1)} + aa.y, min(q.y, 64.0 - q.y)); ${s.ix ? '' : `win = smoothstep(${s.iy.toFixed(1)} - aa.y, ${s.iy.toFixed(1)} + aa.y, min(q.y, 64.0 - q.y));`}
  ${s.sparse ? 'win *= 1.0 - min(mod(7.0 - mod(cell.y, 8.0), 3.0), 1.0);' : ''} win *= step(abs(hcWN.y), 0.5);
  float al = dot(hcP, hcT), sg = sign(dFdx(al) * dFdx(vMapUv.x) + dFdy(al) * dFdy(vMapUv.x)); vec2 pane = floor(vec2(al * 0.25, hcP.y / 3.0)); float id = fract(sin(dot(pane + cell, vec2(127.1, 311.7))) * 43758.5), id2 = fract(id * 57.31);
  float mid = texture2D(uHcN, vec2(al, hcP.y) * 0.02).b, streak = texture2D(uHcN, vec2(al * 0.22, hcP.y * 0.018)).b; vec4 f = texture2D(uHcN, vec2(al, hcP.y) * 0.3); float nearK = smoothstep(90.0, 10.0, hcL);
  vec3 wall = diffuseColor.rgb * (0.6 + 0.35 * mid + 0.35 * streak) * mix(0.72, 1.0, smoothstep(0.0, 3.5, hcP.y)) * (0.9 + 0.2 * mix(0.5, f.b, nearK));
  // a simple room behind each window
  vec3 vd = vFogW / hcL, rd = vec3(dot(vd, hcT) * sg / 4.0, vd.y / 3.0, max(-dot(vd, hcWN), 0.02) / 5.0); vec3 o = vec3(q / 64.0, 0.0), iv = 1.0 / (abs(rd) + 1e-4), tt = (step(vec3(0.0), rd) - o) * sign(rd) * iv; float tm = min(tt.x, min(tt.y, tt.z)); vec3 hit = o + rd * tm;
  vec3 tone = mix(vec3(0.34, 0.31, 0.27), mix(vec3(0.22, 0.27, 0.31), vec3(0.36, 0.25, 0.18), id2), id), room = tone * (tm == tt.y ? (rd.y > 0.0 ? 1.4 : 0.45) : 1.0) * (1.0 - 0.6 * hit.z);
  if (tm == tt.z) { room *= 0.75 + 0.5 * step(0.62, fract(hit.x * 2.0 + id)) * step(0.3, hit.y) * step(hit.y, 0.7); room *= mix(1.0, 0.35, step(hit.y, 0.3) * step(fract(hit.x * 1.5 + id2), 0.6)); }
  float blind = step(0.68, id2) * step(1.0 - 0.75 * id, q.y / 64.0); room = mix(room, vec3(0.5, 0.48, 0.43) * (0.8 + 0.2 * sin(q.y * 2.2)), blind * (1.0 - smoothstep(0.3, 1.0, aa.y))); room = mix(tone * 0.6, room, smoothstep(170.0, 60.0, hcL));
  float recess = 1.0 - 0.5 * smoothstep(5.0, 0.0, 64.0 - ${s.iy.toFixed(1)} - q.y) * nearK, frame = ${glassy ? '0.0' : 'smoothstep(0.35, 0.6, min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)))'};
  hcWin = win * (1.0 - frame); hcRoom = room * recess; diffuseColor.rgb = mix(wall, vec3(${glassy ? '0.36, 0.46, 0.54' : '0.13, 0.155, 0.18'}), hcWin);
  vec2 g = mix((f.rg - 0.5) * 0.35 * nearK, (vec2(id, id2) - 0.5) * 0.045 + (texture2D(uHcN, vec2(al, hcP.y) * 0.06 + id).rg - 0.5) * 0.03, hcWin); hcG = hcT * g.x + vec3(0.0, g.y, 0.0);`;

export class Ultra {
  constructor() {
    this.on = false; this.undo = []; this.rt = null; this.prev = new THREE.Matrix4(); this.first = true; this.inside = 0; this.t = 0;
    const m = {}; m.ao = pass({ tDepth: v(), uPx: v(new THREE.Vector2()), uTan: v(new THREE.Vector2()), uNear: v(0.1), uFar: v(1000) }, AO);
    m.down = pass({ tMap: v(), uPx: v(new THREE.Vector2()), uFirst: v(0) }, DOWN); m.up = pass({ tMap: v(), tAdd: v(), uPx: v(new THREE.Vector2()) }, UP);
    m.shafts = pass({ tDepth: v(), tMap: v(), uSun: v(new THREE.Vector2()), uAsp: v(1) }, SHAFTS);
    m.final = pass({ tMap: v(), tDepth: v(), tAO: v(), tBloom: v(), tShaft: v(), uInv: v(new THREE.Matrix4()), uPrev: v(new THREE.Matrix4()), uPx: v(new THREE.Vector2()), uRay: v(new THREE.Vector3()), uNear: v(0.1), uFar: v(1000), uBloom: v(0), uBlur: v(0), uKeep: v(6), uExp: v(1), uVig: v(0), uGrain: v(0), uT: v(0), uAOk: v(1) }, FINAL);
    this.m = m;
  }
  supported() { const r = G.renderer; return r.capabilities.isWebGL2 !== false && (r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float')); }

  enable(on) {
    if (on === this.on) return; this.on = on;
    if (!on) { for (const f of this.undo.reverse()) f(); this.undo = []; this.freeTargets(); return; }
    const t = textures(), sc = G.scene, sky = G.sky, su = sky.uniforms, put = (o, k, val) => { const old = o[k]; o[k] = val; this.undo.push(() => { o[k] = old; }); };
    put(sc, 'fog', Object.assign(new THREE.FogExp2(0xffffff, 1 / CFG.haze), { near: 0, far: 0 }));
    // sky and clouds
    const mk = () => new THREE.WebGLRenderTarget(CFG.cloudMap, CFG.cloudMap, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });
    this.cl = [mk(), mk(), mk()]; this.strip = -1;
    this.cu = { uC0: v(this.cl[0].texture), uC1: v(this.cl[1].texture), uCm: v(1) }; this.time = v(0);
    this.cloudMat = pass({ ...U, uVol: v(t.cloud), uT: this.time, uCover: v(CFG.cloudCover), uCam: v(new THREE.Vector2()), uHor: su.horizon, uNight: su.night }, CLOUDS);
    const dome = (disc) => new THREE.ShaderMaterial({ uniforms: { ...U, ...this.cu, uHor: su.horizon, uMoon: su.moonDir, uNight: su.night, uDisc: v(disc), uT: this.time }, side: THREE.BackSide, depthWrite: false, fog: false, vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position = p.xyww; }', fragmentShader: DOME, depthFunc: THREE.LessEqualDepth });
    const d1 = dome(1), d0 = dome(0); put(sky.dome, 'material', d1); put(sky.envDome, 'material', d0); put(sky.stars, 'visible', false); put(sky.envScene.children[1], 'visible', false); this.undo.push(() => { d1.dispose(); d0.dispose(); this.cloudMat.dispose(); for (const r of this.cl) r.dispose(); });
    sky.lastEnvNight = -1; this.undo.push(() => { sky.lastEnvNight = -1; });
    // water, and the height map it needs to know how deep it is
    const n = (this.hn = 128), hd = (this.hd = new Uint16Array(n * n)), ht = (this.ht = new THREE.DataTexture(hd, n, n, THREE.RedFormat, THREE.HalfFloatType)); ht.magFilter = ht.minFilter = THREE.LinearFilter; this.hb = new THREE.Vector3(0, 0, n * TRES); this.hx = null; this.hT = 0; hd.fill(THREE.DataUtils.toHalfFloat(-14));
    const old = G.terrain.water; put(old, 'visible', false);
    const wm = (this.wm = new THREE.ShaderMaterial({ uniforms: { ...U, ...this.cu, uT: this.time, uAmp: v(1), uH: v(ht), uHb: v(this.hb), uHor: su.horizon, uMoon: su.moonDir, uNight: su.night, uCol: v(old.material.color), uN: v(t.noise), fogDensity: v(1 / CFG.haze) }, vertexShader: WVS, fragmentShader: WFS, transparent: true }));
    const w = new THREE.Mesh(waterGeometry(), wm); w.frustumCulled = false; w.renderOrder = 1; sc.add(w); this.undo.push(() => { sc.remove(w); w.geometry.dispose(); wm.dispose(); ht.dispose(); });
    // surfaces
    const M = G.world.mats, hook = (mat, code, extra = {}, more = null) => {
      const keep = {}; for (const k in extra) { keep[k] = mat[k]; mat[k] = extra[k]; }
      mat.onBeforeCompile = (s) => {
        s.uniforms.uHcN = { value: t.noise };
        s.fragmentShader = s.fragmentShader.replace('void main() {', NZ + (more ? 'float hcWin = 0.0; vec3 hcRoom = vec3(0.0);\n' : '') + 'void main() {').replace('#include <color_fragment>', '#include <color_fragment>\n{' + code + '}')
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + hcRgh, 0.08, 1.0);' + (more ? '\n' + more.rough : ''))
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>' + (more ? '\n' + more.metal : ''))
          .replace('#include <normal_fragment_maps>', `${more ? 'vec3 hcFlat = normal;\n' : ''}#include <normal_fragment_maps>\n${more ? 'normal = normalize(mix(normal, hcFlat, hcWin));' : ''} normal = normalize(normal + mat3(viewMatrix) * hcG);`)
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + (more ? '\n' + more.glow : ''));
      };
      mat.dispose(); // forget the shaders of an earlier Ultra session: three.js would reuse them without the texture below, and the ground would show zebra crossings or windows
      const key = 'ultra' + code.length + (more ? 'f' : ''); mat.customProgramCacheKey = () => key; mat.needsUpdate = true;
      this.undo.push(() => { delete mat.onBeforeCompile; delete mat.customProgramCacheKey; Object.assign(mat, keep); mat.needsUpdate = true; });
    };
    hook(G.terrain.mat, HOOKS.terrain); hook(M.roadMat, HOOKS.road, { bumpMap: M.roadMat.map, bumpScale: 0.6 }); hook(M.interMat, HOOKS.road, { bumpMap: M.interMat.map, bumpScale: 0.6 });
    hook(M.swMat, HOOKS.floor, { bumpMap: M.swMat.map, bumpScale: 1.2 }); hook(M.grassMat, HOOKS.lawn, { bumpMap: M.grassMat.map, bumpScale: 1.5 }); hook(M.roofMat, HOOKS.solid); hook(M.propMat, HOOKS.solid);
    for (const k in M.facadeMats) { const mat = M.facadeMats[k], glassy = k === 'glass'; hook(mat, facadeHook(STYLES[k], glassy), { bumpMap: mat.map, bumpScale: 2 }, {
      rough: 'roughnessFactor = mix(roughnessFactor, 0.06, hcWin);', metal: `metalnessFactor = mix(metalnessFactor, ${glassy ? '0.92' : '0.8'}, hcWin);`,
      glow: `float hcDay = clamp(uHcSun.y * 3.0 + 0.15, 0.0, 1.0); vec3 hcLit = totalEmissiveRadiance; totalEmissiveRadiance = mix(hcLit, hcLit * (0.25 + 3.0 * hcRoom), hcWin) + hcRoom * hcWin * ${glassy ? '0.08' : '0.13'} * hcDay;` }); }
    // car and boat paint: glossier, with the sky and the city in it
    this.painted = new Set(); this.undo.push(() => { for (const p of this.painted) if (p.roughness !== 1) Object.assign(p, p.userData.plain); this.painted = null; });
    // plants
    const plants = ultraModels(t.leaf, U); swapModels(plants.types); this.undo.push(() => { swapModels(null); plants.dispose(); });
    if (CFG.models) { this.swap = new Swap(CFG.carDistance, CFG.peopleDistance); this.undo.push(() => { this.swap.dispose(); this.swap = null; }); }
    if (CFG.grass) this.makeGrass(sc, t);
    const caster = sky.sun.shadow; put(caster, 'radius', 1.6);
    this.first = true; this.resize();
  }

  paint() {
    for (const c of G.vehicles) { const p = c.m && c.m.bodyMat; if (!p || c.dead || this.painted.has(p)) continue; p.userData.plain = { metalness: p.metalness, roughness: p.roughness, envMapIntensity: p.envMapIntensity }; p.metalness = 0.5; p.roughness = 0.14; p.envMapIntensity = 1.7; this.painted.add(p); }
    if (this.painted.size > 300) { const live = new Set(G.vehicles.map((c) => c.m && c.m.bodyMat)); for (const p of this.painted) if (!live.has(p)) this.painted.delete(p); }
  }
  // ---------- grass around the camera ----------
  // one mesh per 10 x 10 m patch: patches behind the camera are skipped, and the nearest are drawn first so they hide what is behind them
  makeGrass(sc, t) {
    const CELLS = 11, PER = 230, geo = grassGeometry(), mat = new THREE.MeshStandardMaterial({ map: t.leaf, alphaTest: 0.35, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }); hookLeaves(mat, U, true);
    const all = new THREE.Group(), cells = []; all.matrixAutoUpdate = false;
    for (let k = 0; k < CELLS * CELLS; k++) {
      const im = new THREE.InstancedMesh(geo, mat, PER); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(PER * 3), 3);
      im.boundingSphere = new THREE.Sphere(); im.receiveShadow = true; im.matrixAutoUpdate = false; im.count = 0; im.visible = false; im.renderOrder = -1; all.add(im); cells.push(im); // before the ground
    }
    sc.add(all); this.grass = { all, cells, CELLS, PER, slot: new Array(CELLS * CELLS).fill('') }; this.undo.push(() => { sc.remove(all); for (const im of cells) im.dispose(); geo.dispose(); mat.dispose(); this.grass = null; });
  }
  growGrass(cam, all) {
    const { cells, CELLS, PER, slot } = this.grass, S = 10, ci = Math.floor(cam.x / S), cj = Math.floor(cam.z / S), H = CELLS >> 1; let budget = all ? 999 : 2;
    this.grass.all.visible = !inCity(cam.x, cam.z) || Math.max(Math.abs(cam.x), Math.abs(cam.z)) > 1000; if (!this.grass.all.visible) return;
    for (let r = 0; r <= H && budget; r++) for (let i = -r; i <= r && budget; i++) for (let j = -r; j <= r && budget; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      const a = ci + i, b = cj + j, k = (((b % CELLS) + CELLS) % CELLS) * CELLS + (((a % CELLS) + CELLS) % CELLS), key = a + ',' + b; if (slot[k] === key) continue;
      slot[k] = key; budget--; const im = cells[k], m = im.instanceMatrix.array, c = im.instanceColor.array; let s = ((a * 73856093) ^ (b * 19349663)) >>> 0; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
      const mx = (a + 0.5) * S, mz = (b + 0.5) * S, skip = inCity(mx, mz) || distRoad(mx, mz) < 4; let live = 0, lo = 1e9, hi = -1e9;
      for (let n = 0; n < PER && !skip; n++) {
        const o = live * 16, q = live * 3;
        const x = (a + rnd()) * S, z = (b + rnd()) * S, sz = rnd(), rot = rnd() * 6.28, y = groundAt(x, z); if (y < SEA + 0.35) continue;
        groundColor(_c, x, z, y, 1); const g = _c.g - Math.max(_c.r, _c.b); if (g < 0.02 + sz * 0.02 || distRoad(x, z) < 11.5 || townAt(x, z, 4) || siteAt(x, z, 2) || inYard(x, z)) continue;
        const w = 0.75 + sz * 0.5, h = (0.5 + rnd() * 0.6) * (0.75 + 0.5 * Math.sin(x * 0.11 + Math.cos(z * 0.09) * 2) ** 2), cs = Math.cos(rot) * w, sn = Math.sin(rot) * w;
        m.fill(0, o, o + 16); m[o] = cs; m[o + 2] = -sn; m[o + 5] = h; m[o + 8] = sn; m[o + 10] = cs; m[o + 12] = x; m[o + 13] = y - 0.03; m[o + 14] = z; m[o + 15] = 1;
        const t = 0.9 + rnd() * 0.5; c[q] = _c.r * t * 1.05; c[q + 1] = _c.g * t * 0.85; c[q + 2] = _c.b * t * 0.7; live++; lo = Math.min(lo, y); hi = Math.max(hi, y);
      }
      im.count = live; if (live) { im.boundingSphere.center.set(mx, (lo + hi) / 2 + 0.3, mz); im.boundingSphere.radius = Math.hypot(S * 0.7072 + 1.2, (hi - lo) / 2 + 0.6); im.instanceMatrix.needsUpdate = im.instanceColor.needsUpdate = true; }
    }
    for (const im of cells) { const c = im.boundingSphere.center; im.visible = im.count > 0 && Math.hypot(c.x - cam.x, c.z - cam.z) - im.boundingSphere.radius < 52; } // blades shrink to nothing at 52 m
  }

  // ---------- screen buffers ----------
  freeTargets() { if (!this.rt) return; this.rt.depthTexture.dispose(); this.rt.dispose(); this.aoT.dispose(); this.shT.dispose(); for (const r of [...this.bl, ...this.bu]) r.dispose(); this.rt = null; }
  resize() {
    if (!this.on) return; const s = G.renderer.getDrawingBufferSize(new THREE.Vector2()), w = Math.max(2, s.x), h = Math.max(2, s.y);
    if (this.rt && this.rt.width === w && this.rt.height === h) return; this.freeTargets();
    const hdr = (a, b, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, a | 0), Math.max(1, b | 0), { type: THREE.HalfFloatType, depthBuffer: false, ...o });
    this.rt = hdr(w, h, { depthBuffer: true, samples: CFG.samples, depthTexture: new THREE.DepthTexture(w, h) });
    this.aoT = hdr(w / 2, h / 2, { type: THREE.UnsignedByteType }); this.shT = hdr(w / 4, h / 4); this.bl = []; this.bu = [];
    for (let k = 1; k <= 6; k++) { this.bl.push(hdr(w / 2 ** k, h / 2 ** k)); if (k < 6) this.bu.push(hdr(w / 2 ** k, h / 2 ** k)); }
  }
  draw(mat, target) { const r = G.renderer; quad.material = mat; r.setRenderTarget(target); r.render(quadScene, quadCam); }

  drawClouds(all) {
    const N = CFG.cloudStrips, S = CFG.cloudMap; let from = 0, to = S;
    if (!all) { this.strip++; if (this.strip >= N) { this.cl.push(this.cl.shift()); this.cu.uC0.value = this.cl[0].texture; this.cu.uC1.value = this.cl[1].texture; this.strip = 0; } from = Math.floor((this.strip * S) / N); to = Math.floor(((this.strip + 1) * S) / N); }
    if (this.strip <= 0 || all) { this.cloudMat.uniforms.uCam.value.set(G.camera.position.x, G.camera.position.z); this.cloudT = this.t; }
    this.cu.uCm.value = all ? 1 : this.strip / N; const T0 = this.time.value; this.time.value = this.cloudT;
    for (const r of all ? this.cl : [this.cl[2]]) { r.scissorTest = true; r.scissor.set(0, from, S, to - from); this.draw(this.cloudMat, r); }
    this.time.value = T0; if (all) this.strip = -1;
  }

  render(dt) {
    const r = G.renderer, cam = G.camera, sky = G.sky, su = sky.uniforms, m = this.m, cp = cam.position, auto = r.autoClear; this.t += dt; this.time.value = this.t % 3600;
    this.resize(); r.autoClear = true;
    const set = (o, c) => { o.x = c.r ?? c.x; o.y = c.g ?? c.y; o.z = c.b ?? c.z; }; set(SH.top, su.top.value); set(SH.sunC, su.sunColor.value); set(SH.sun, su.sunDir.value);
    const jump = Math.abs(G.tod - (this.tod ?? -9)) > 0.1; this.tod = G.tod;
    if (this.first || jump) { this.drawClouds(true); sky.lastEnvNight = -1; } else this.drawClouds(false);
    // water depth map: follows the camera, refreshed while new ground is still loading
    const n = this.hn, gi = Math.round((cp.x + WH) / TRES) - n / 2, gj = Math.round((cp.z + WH) / TRES) - n / 2;
    if (this.first || this.hx === null || Math.abs(gi - this.hx) > 12 || Math.abs(gj - this.hz) > 12 || (this.hMiss && this.t > this.hT)) {
      this.hMiss = heightGrid(this.hd, gi, gj, n, THREE.DataUtils.toHalfFloat); this.hx = gi; this.hz = gj; this.hT = this.t + 0.7; this.ht.needsUpdate = true; this.hb.set(-WH + (gi - 0.5) * TRES, -WH + (gj - 0.5) * TRES, n * TRES);
    }
    const wc = G.terrain.water.material; this.wm.uniforms.uAmp.value = CFG.waves * clamp(1 - (wc.roughness - 0.12) / 0.5, 0.05, 1); // the swamp is still
    this.paint(); if (this.swap) this.swap.update(cp, dt, this.first);
    if (this.grass) this.growGrass(cp, this.first);
    // stronger sun, darker shade (put back right after drawing)
    this.inside = damp(this.inside, G.indoors ? 1 : 0, 5, dt); const out = 1 - this.inside, h0 = sky.hemi.intensity, s0 = sky.sun.intensity; sky.hemi.intensity = h0 * (1 - 0.42 * out); sky.sun.intensity = s0 * (1 + 0.28 * out);
    if (this.swap && CFG.motion) this.swap.pose(cp, G.paused ? 0 : dt);
    r.setRenderTarget(this.rt); r.render(G.scene, cam); if (this.swap) this.swap.unpose(); sky.hemi.intensity = h0; sky.sun.intensity = s0;
    this.calls = r.info.render.calls; this.tris = r.info.render.triangles;
    const w = this.rt.width, h = this.rt.height, col = this.rt.texture, dep = this.rt.depthTexture, ty = Math.tan((cam.fov * Math.PI) / 360);
    let u = m.ao.uniforms; u.tDepth.value = dep; u.uPx.value.set(2 / w, 2 / h); u.uTan.value.set(ty * cam.aspect, ty); u.uNear.value = cam.near; u.uFar.value = cam.far; this.draw(m.ao, this.aoT);
    // bloom: only what is brighter than white
    u = m.down.uniforms; let src = col; this.bl.forEach((t, k) => { u.tMap.value = src; u.uFirst.value = k ? 0 : 1; u.uPx.value.set(0.5 / t.width, 0.5 / t.height); this.draw(m.down, t); src = t.texture; });
    u = m.up.uniforms; for (let k = 4; k >= 0; k--) { u.tMap.value = src; u.tAdd.value = this.bl[k].texture; const p = k === 4 ? this.bl[5] : this.bu[k + 1]; u.uPx.value.set(1 / p.width, 1 / p.height); this.draw(m.up, this.bu[k]); src = this.bu[k].texture; }
    // light shafts, only when looking towards the sun
    _v.copy(su.sunDir.value).multiplyScalar(500).add(cp).project(cam); cam.getWorldDirection(_w); const face = clamp(_w.dot(su.sunDir.value) * 1.6 - 0.35, 0, 1) * clamp(su.sunDir.value.y * 12 + 0.8, 0, 1) * (1 - su.night.value) * out;
    const f = m.final.uniforms; f.uRay.value.set(0, 0, 0);
    if (face > 0.01 && _v.z < 1) { u = m.shafts.uniforms; u.tDepth.value = dep; u.tMap.value = col; u.uSun.value.set(_v.x * 0.5 + 0.5, _v.y * 0.5 + 0.5); u.uAsp.value = cam.aspect; this.draw(m.shafts, this.shT); const c = su.sunColor.value; f.uRay.value.set(c.r, c.g, c.b).multiplyScalar(CFG.shafts * face); }
    f.tMap.value = col; f.tDepth.value = dep; f.tAO.value = this.aoT.texture; f.tBloom.value = src; f.tShaft.value = this.shT.texture; f.uPx.value.set(1 / w, 1 / h); f.uNear.value = cam.near; f.uFar.value = cam.far;
    _m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); f.uInv.value.copy(_m).invert(); const cut = this.first || this.last?.distanceTo(cp) > 12; f.uPrev.value.copy(cut ? _m : this.prev); this.prev.copy(_m); this.last = (this.last || new THREE.Vector3()).copy(cp);
    f.uBlur.value = G.settings.blur === false || G.paused ? 0 : CFG.blur * clamp((1 / 60) / Math.max(dt, 0.004), 0.2, 2); const pv = G.player?.vehicle; f.uKeep.value = pv ? (G.cam.dist || 6) + pv.T.len * 0.75 : (G.cam.dist || 3) + 1.2;
    f.uBloom.value = CFG.bloom; f.uExp.value = CFG.exposure; f.uVig.value = CFG.vignette; f.uGrain.value = CFG.grain; f.uT.value = this.t; f.uAOk.value = CFG.ao;
    this.draw(m.final, null); r.autoClear = auto; this.first = false;
  }
}
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _m = new THREE.Matrix4(), _c = new THREE.Color();
export const ultra = new Ultra();
