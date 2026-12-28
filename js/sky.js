// Sky dome, sun/moon lighting, day-night cycle and reflection environment.
import * as THREE from 'three';
import { initShadowCull } from './shadowcull.js';
import { G } from './state.js';
import { clamp, lerp } from './util.js';

const KEYS = [
  [0, '#03050c', '#0a1120', '#000000'],
  [4.8, '#060a18', '#151d33', '#000000'],
  [6.2, '#46659c', '#f2a460', '#ffb070'],
  [8, '#3a78d0', '#b4d2ee', '#fff2dc'],
  [16.5, '#3a78d0', '#c0d8ee', '#fff2dc'],
  [18.2, '#3b4e8a', '#f39a55', '#ff9a50'],
  [19.4, '#0e1532', '#2a2440', '#000000'],
  [24, '#03050c', '#0a1120', '#000000'],
];
const ca = new THREE.Color(), cb = new THREE.Color();
function sampleKeys(t, idx, out) {
  for (let k = 0; k < KEYS.length - 1; k++) {
    const a = KEYS[k], b = KEYS[k + 1];
    if (t >= a[0] && t <= b[0]) {
      const f = (t - a[0]) / (b[0] - a[0]);
      ca.set(a[idx]); cb.set(b[idx]);
      return out.copy(ca).lerp(cb, f);
    }
  }
  return out.set(KEYS[0][idx]);
}

const vert = `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position = p.xyww; gl_Position.z = p.w*0.99999; }`;
const frag = `uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunColor; uniform vec3 moonDir; uniform float night;
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(horizon, top, pow(clamp(h,0.0,1.0), 0.45));
  if (h < 0.0) col = mix(horizon, horizon*0.35, clamp(-h*5.0,0.0,1.0));
  float s = max(dot(d, sunDir), 0.0);
  col += sunColor * (pow(s, 900.0) * 12.0 + pow(s, 10.0) * 0.3);
  float m = max(dot(d, moonDir), 0.0);
  col += vec3(0.85,0.9,1.0) * pow(m, 1400.0) * 4.0 * night;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const LAMP = new THREE.Color(0xffe9cc), LAMPG = new THREE.Color(0x6a5a48);
export class Sky {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer;
    this.uniforms = {
      top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: new THREE.Color() },
      moonDir: { value: new THREE.Vector3(0, 1, 0) }, night: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: vert, fragmentShader: frag, side: THREE.BackSide, depthWrite: false, fog: false });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), mat);
    this.dome.renderOrder = -10; this.dome.frustumCulled = false;
    scene.add(this.dome);

    // stars
    const sp = [];
    for (let i = 0; i < 1500; i++) {
      const v = new THREE.Vector3().randomDirection(); v.y = Math.abs(v.y) * 0.9 + 0.05; v.normalize().multiplyScalar(480);
      sp.push(v.x, v.y, v.z);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
    this.stars = new THREE.Points(sg, this.starMat); this.stars.frustumCulled = false; this.stars.renderOrder = -9;
    scene.add(this.stars);

    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x50463a, 0.9);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -90; sc.right = sc.top = 90; sc.near = 1; sc.far = 500;
    this.sun.shadow.mapSize.set(2048, 2048);
    initShadowCull(this.sun);
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun, this.sun.target);
    scene.fog = new THREE.Fog(0xbcd8f0, 120, 560);

    // environment for reflections
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envDome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), mat);
    const groundEnv = new THREE.Mesh(new THREE.CircleGeometry(90, 24), new THREE.MeshBasicMaterial({ color: 0x3a3a3c }));
    groundEnv.rotation.x = -Math.PI / 2; groundEnv.position.y = -5;
    this.envScene.add(this.envDome, groundEnv);
    this.envRT = null; this.lastEnvNight = -1; this.lastEnvT = -100;
    this.sunDir = new THREE.Vector3(); this.aim = { pos: new THREE.Vector3(), to: new THREE.Vector3() }; // where sun and shadows should be now
    this.update(0, new THREE.Vector3(), true);
  }

  setQuality(q) {
    this.sun.castShadow = q !== 'low';
    const s = q === 'ultra' ? 4096 : q === 'high' ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== s) {
      this.sun.shadow.mapSize.set(s, s);
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    }
    this.scene.fog.far = q === 'low' ? 380 : q === 'medium' ? 470 : 560;
  }

  update(dt, focus, force = false) { // indoors: see interiors.js
    const t = G.tod;
    // sun elevation: rises 6h, sets 18h
    const ang = ((t - 6) / 12) * Math.PI;
    const elev = Math.sin(ang);
    this.sunDir.set(Math.cos(ang) * 0.8, elev, 0.45).normalize();
    const moonDir = new THREE.Vector3(-this.sunDir.x, -this.sunDir.y, 0.3).normalize();
    const night = clamp((0.12 - elev) / 0.3, 0, 1);
    G.night = night;
    const u = this.uniforms;
    sampleKeys(t, 1, u.top.value); sampleKeys(t, 2, u.horizon.value); sampleKeys(t, 3, u.sunColor.value);
    u.sunDir.value.copy(this.sunDir); u.moonDir.value.copy(moonDir); u.night.value = night;
    this.scene.fog.color.copy(u.horizon.value);
    this.starMat.opacity = night * 0.9;

    const useMoon = elev < -0.05;
    const ld = useMoon ? moonDir : this.sunDir;
    this.sun.intensity = useMoon ? 0.6 * night : clamp(elev * 4, 0, 1) * 2.6;
    this.sun.color.set(useMoon ? 0x9fb4ff : 0xffffff).lerp(u.sunColor.value.clone().addScalar(0.3), useMoon ? 0 : 0.35);
    this.hemi.intensity = lerp(0.85, 0.6, night);
    this.hemi.color.set(0xbfd8ff).lerp(new THREE.Color(0x4a5c98), night);
    this.hemi.groundColor.set(0x50463a).lerp(new THREE.Color(0x1a1820), night);
    // lamps are on indoors: people inside aren't lit by moonlight only
    this.inK = (this.inK || 0) + ((G.indoors ? night : 0) - (this.inK || 0)) * Math.min(1, dt * 5);
    if (this.inK > 0.01) { this.hemi.intensity = lerp(this.hemi.intensity, 1.9, this.inK); this.hemi.color.lerp(LAMP, this.inK); this.hemi.groundColor.lerp(LAMPG, this.inK); }

    // shadow camera follows the focus point, snapped to texels to avoid shimmering
    const snap = 180 / this.sun.shadow.mapSize.x;
    const fx = Math.round(focus.x / snap) * snap, fz = Math.round(focus.z / snap) * snap;
    this.sun.target.position.set(fx, 0, fz);
    this.sun.position.set(fx + ld.x * 200, Math.max(ld.y, 0.15) * 200, fz + ld.z * 200);
    this.sun.target.updateMatrixWorld(); this.aim.pos.copy(this.sun.position); this.aim.to.copy(this.sun.target.position);

    this.dome.position.copy(G.camera ? G.camera.position : focus);
    this.stars.position.copy(this.dome.position);

    // window / lamp glow
    if (G.world) {
      const wi = night * 1.0;
      for (const m of G.world.windowMats) m.emissiveIntensity = wi;
      G.world.lampHeadMat.emissiveIntensity = night * 3;
      G.world.poolMat.opacity = night * 0.42;
    }
    // refresh reflection environment occasionally
    if (force || Math.abs(night - this.lastEnvNight) > 0.08 || G.time - this.lastEnvT > 30) {
      this.lastEnvNight = night; this.lastEnvT = G.time;
      const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 400);
      if (this.envRT) this.envRT.dispose();
      this.envRT = rt;
      this.scene.environment = rt.texture;
      this.scene.environmentIntensity = lerp(1, 0.35, night);
    }
  }
}
