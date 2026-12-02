// Merge simple primitives into one vertex-coloured geometry (fewer draw calls = less lag).
import * as THREE from 'three';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();
const _c = new THREE.Color();
// parts: [{ geo, color (hex or [r,g,b] multiplier), pos:[x,y,z], rot:[x,y,z] }]
export function mergeColored(parts) {
  const pos = [], nrm = [], col = [];
  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
    _e.set(...(part.rot || [0, 0, 0])); _q.setFromEuler(_e); _p.set(...(part.pos || [0, 0, 0]));
    _m.compose(_p, _q, _s);
    g.applyMatrix4(_m);
    if (Array.isArray(part.color)) _c.setRGB(...part.color); else _c.set(part.color);
    const pa = g.attributes.position.array, na = g.attributes.normal.array;
    for (let i = 0; i < pa.length; i += 3) {
      pos.push(pa[i], pa[i + 1], pa[i + 2]); nrm.push(na[i], na[i + 1], na[i + 2]);
      col.push(_c.r, _c.g, _c.b);
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}
