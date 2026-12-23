// Lightweight CPU particle pools rendered as GPU points (smoke, fire, sparks, blood).
import * as THREE from 'three';
import { G } from './state.js';

const vs = `attribute float size; attribute float alpha; attribute vec3 pcolor; uniform float scale;
varying float vA; varying vec3 vC;
void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv;
  gl_PointSize = size*scale/max(-mv.z,0.1); vA = alpha; vC = pcolor; }`;
const fs = `varying float vA; varying vec3 vC;
void main(){ float d = length(gl_PointCoord-0.5); float a = vA*smoothstep(0.5,0.1,d); if(a<0.01) discard;
  gl_FragColor = vec4(vC, a);
  #include <colorspace_fragment>
}`;

class Pool {
  constructor(scene, max, additive) {
    this.max = max; this.i = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max); this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.a0 = new Float32Array(max);
    this.c0 = new Float32Array(max * 3); this.c1 = new Float32Array(max * 3);
    this.grav = new Float32Array(max); this.drag = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 500 } }, vertexShader: vs, fragmentShader: fs,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 5 : 4;
    scene.add(this.points);
    this.active = 0;
  }
  spawn(o) {
    const k = this.i; this.i = (this.i + 1) % this.max;
    const k3 = k * 3;
    this.pos[k3] = o.x; this.pos[k3 + 1] = o.y; this.pos[k3 + 2] = o.z;
    this.vel[k3] = o.vx || 0; this.vel[k3 + 1] = o.vy || 0; this.vel[k3 + 2] = o.vz || 0;
    this.life[k] = this.maxLife[k] = o.life || 1;
    this.s0[k] = o.size || 0.3; this.s1[k] = o.size1 ?? this.s0[k];
    this.a0[k] = o.alpha ?? 1;
    const c0 = o.color, c1 = o.color1 || o.color;
    this.c0[k3] = c0.r; this.c0[k3 + 1] = c0.g; this.c0[k3 + 2] = c0.b;
    this.c1[k3] = c1.r; this.c1[k3 + 1] = c1.g; this.c1[k3 + 2] = c1.b;
    this.grav[k] = o.gravity || 0; this.drag[k] = o.drag || 0;
    this.active = this.max;
  }
  update(dt) {
    if (!this.active) return;
    let alive = 0;
    for (let k = 0; k < this.max; k++) {
      if (this.life[k] <= 0) { this.alpha[k] = 0; continue; }
      alive++;
      const k3 = k * 3;
      this.life[k] -= dt;
      const t = 1 - Math.max(this.life[k], 0) / this.maxLife[k];
      const dr = Math.exp(-this.drag[k] * dt);
      this.vel[k3] *= dr; this.vel[k3 + 1] = this.vel[k3 + 1] * dr - this.grav[k] * dt; this.vel[k3 + 2] *= dr;
      this.pos[k3] += this.vel[k3] * dt; this.pos[k3 + 1] += this.vel[k3 + 1] * dt; this.pos[k3 + 2] += this.vel[k3 + 2] * dt;
      if (this.pos[k3 + 1] < 0.05 && this.grav[k] > 0) { this.pos[k3 + 1] = 0.05; this.vel[k3 + 1] *= -0.3; this.vel[k3] *= 0.6; this.vel[k3 + 2] *= 0.6; }
      this.size[k] = this.s0[k] + (this.s1[k] - this.s0[k]) * t;
      this.alpha[k] = this.a0[k] * (1 - t) * Math.min(1, t * 8 + 0.3);
      for (let c = 0; c < 3; c++) this.col[k3 + c] = this.c0[k3 + c] + (this.c1[k3 + c] - this.c0[k3 + c]) * t;
    }
    if (!alive) this.active = 0;
    const a = this.geo.attributes;
    a.position.needsUpdate = a.pcolor.needsUpdate = a.size.needsUpdate = a.alpha.needsUpdate = true;
  }
}

const C = (h) => new THREE.Color(h);
const COL = {
  smoke: C(0x555555), smokeDark: C(0x1e1e1e), fire: C(0xffa030), fire2: C(0xff3a10), spark: C(0xffe08a),
  blood: C(0x8a0a0a), dust: C(0x9a8f7a), white: C(0xffffff), flash: C(0xfff0b0),
};

export class Particles {
  constructor(scene) {
    this.normal = new Pool(scene, 1400, false);
    this.add = new Pool(scene, 900, true);
  }
  resize(h, fov) {
    const s = h / (2 * Math.tan((fov * Math.PI) / 360));
    this.normal.mat.uniforms.scale.value = s; this.add.mat.uniforms.scale.value = s;
  }
  update(dt) { this.normal.update(dt); this.add.update(dt); }
  smoke(p, dark = false, big = 1) {
    this.normal.spawn({ x: p.x + (Math.random() - 0.5) * 0.6, y: p.y, z: p.z + (Math.random() - 0.5) * 0.6, vx: (Math.random() - 0.5) * 0.8, vy: 1.5 + Math.random(), vz: (Math.random() - 0.5) * 0.8,
      life: 1.6 + Math.random(), size: 0.6 * big, size1: 2.6 * big, alpha: 0.55, color: dark ? COL.smokeDark : COL.smoke, color1: COL.smokeDark, drag: 0.6 });
  }
  fire(p, big = 1) {
    this.add.spawn({ x: p.x + (Math.random() - 0.5) * 0.8 * big, y: p.y, z: p.z + (Math.random() - 0.5) * 0.8 * big, vx: (Math.random() - 0.5), vy: 2 + Math.random() * 2, vz: (Math.random() - 0.5),
      life: 0.45 + Math.random() * 0.3, size: 0.9 * big, size1: 0.3, alpha: 0.9, color: COL.fire, color1: COL.fire2, drag: 1 });
  }
  sparks(p, n = 6, color = COL.spark) {
    for (let i = 0; i < n; i++) this.add.spawn({ x: p.x, y: p.y, z: p.z, vx: (Math.random() - 0.5) * 7, vy: Math.random() * 5, vz: (Math.random() - 0.5) * 7,
      life: 0.25 + Math.random() * 0.25, size: 0.12, size1: 0.04, color, gravity: 14 });
  }
  dust(p, n = 4) {
    for (let i = 0; i < n; i++) this.normal.spawn({ x: p.x, y: p.y, z: p.z, vx: (Math.random() - 0.5) * 2, vy: Math.random() * 2, vz: (Math.random() - 0.5) * 2,
      life: 0.6, size: 0.2, size1: 0.7, alpha: 0.5, color: COL.dust, drag: 2 });
  }
  blood(p, n = 8) {
    for (let i = 0; i < n; i++) this.normal.spawn({ x: p.x, y: p.y, z: p.z, vx: (Math.random() - 0.5) * 3, vy: Math.random() * 3, vz: (Math.random() - 0.5) * 3,
      life: 0.5 + Math.random() * 0.3, size: 0.14, size1: 0.08, color: COL.blood, gravity: 10 });
  }
  flash(p) {
    this.add.spawn({ x: p.x, y: p.y, z: p.z, life: 0.06, size: 0.7, size1: 0.3, color: COL.flash });
  }
  foam(x, y, z, w, sp) {
    for (let i = 0; i < 2; i++) this.normal.spawn({ x: x + (Math.random() - 0.5) * w, y, z: z + (Math.random() - 0.5) * w, vx: (Math.random() - 0.5) * 1.2, vy: 0, vz: (Math.random() - 0.5) * 1.2,
      life: 1.4 + Math.min(1.4, sp * 0.06), size: 0.35 + w * 0.3, size1: 1 + w * 0.9, alpha: 0.5, color: COL.white, color1: COL.white, drag: 1 });
  }
  spray(x, y, z, vx, vz, sp) {
    this.normal.spawn({ x, y, z, vx: vx + (Math.random() - 0.5), vy: 0.8 + Math.random() * sp * 0.06, vz: vz + (Math.random() - 0.5), life: 0.55, size: 0.25, size1: 0.9, alpha: 0.45, color: COL.white, color1: COL.white, gravity: 6 });
  }
  tireSmoke(p) {
    this.normal.spawn({ x: p.x, y: 0.3, z: p.z, vx: (Math.random() - 0.5), vy: 0.6, vz: (Math.random() - 0.5), life: 1.2, size: 0.6, size1: 2.2, alpha: 0.3, color: COL.white, color1: COL.smoke, drag: 1 });
  }
  explosion(p) {
    for (let i = 0; i < 50; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(4 + Math.random() * 10); v.y = Math.abs(v.y) + 1;
      this.add.spawn({ x: p.x, y: p.y + 0.5, z: p.z, vx: v.x, vy: v.y, vz: v.z, life: 0.5 + Math.random() * 0.5, size: 2.5, size1: 0.6, color: COL.fire, color1: COL.fire2, drag: 3 });
    }
    for (let i = 0; i < 30; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(2 + Math.random() * 4); v.y = Math.abs(v.y) * 2;
      this.normal.spawn({ x: p.x, y: p.y + 1, z: p.z, vx: v.x, vy: v.y, vz: v.z, life: 2.5 + Math.random() * 1.5, size: 2, size1: 6, alpha: 0.6, color: COL.smokeDark, color1: COL.smoke, drag: 1.2 });
    }
    this.sparks(p, 30);
  }
}
