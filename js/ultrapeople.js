// Ultra graphics: detailed people and the things they hold. Joints sit where the normal people have them, so
// moving, aiming and hits are unchanged. Knees and elbows bend here, just for looks.
import * as THREE from 'three';
import { Shape, surface, steps, mix, smooth, rgb } from './ultrashape.js';

const CLOTH = [0.88, 0], SKIN = [0.55, 0], LEATHER = [0.45, 0], TAU = Math.PI * 2;
const shade = (c, k) => rgb(c).map((v) => v * k);
const noise = (a, y) => Math.sin(a * 3 + y * 31) * Math.sin(y * 23 - a * 2) * 0.5 + Math.sin(a * 5 - y * 47) * 0.5;
// a rounded tube through sections [y, width, depth, x, z, squareness]
function limb(sh, sec, color, fin, { fold = 0, n = 14, fine = 2, tone = null } = {}) {
  const R = []; for (let i = 0; i < sec.length - 1; i++) for (let k = 0; k < fine; k++) { const a = sec[Math.max(0, i - 1)], b = sec[i], c = sec[i + 1], d = sec[Math.min(sec.length - 1, i + 2)], t = k / fine; R.push([0, 1, 2, 3, 4, 5].map((q) => { const A = a[q] ?? (q === 5 ? 2 : 0), B = b[q] ?? (q === 5 ? 2 : 0), C = c[q] ?? (q === 5 ? 2 : 0), D = d[q] ?? (q === 5 ? 2 : 0); return q === 0 ? mix(B, C, t) : 0.5 * (2 * B + (C - A) * t + (2 * A - 5 * B + 4 * C - D) * t * t + (3 * B - A - 3 * C + D) * t * t * t); })); }
  R.push([0, 1, 2, 3, 4, 5].map((q) => sec[sec.length - 1][q] ?? (q === 5 ? 2 : 0)));
  const P = R.map(([y, w, d, x, z, e]) => steps(0, TAU, n).map((a, j) => { const A = j === n ? 0 : a, s = Math.sin(A), c = Math.cos(A), k = 2 / Math.max(1.6, e), f = 1 + fold * noise(A, y); return [x + Math.sign(s) * Math.abs(s) ** k * Math.max(0, w) * f, y, z + Math.sign(c) * Math.abs(c) ** k * Math.max(0, d) * f]; }));
  surface(P, (i, j) => { const t = tone && tone((R[i][0] + R[i + 1][0]) / 2, ((j + 0.5) / n) * TAU); return !t ? [sh, color, fin] : t[0] === sh ? t : [sh, t, fin]; });
}

function thigh(L) { const s = new Shape(); limb(s, [[0.05, 0.03, 0.05, 0, 0], [0.02, 0.066, 0.088, 0, -0.005], [-0.05, 0.083, 0.102, 0, -0.005], [-0.2, 0.08, 0.088, 0, 0.004], [-0.36, 0.066, 0.07, 0, 0.008], [-0.44, 0.062, 0.066, 0, 0.004], [-0.49, 0.045, 0.048, 0, 0], [-0.5, 0.001, 0.001]], L.pants, CLOTH, { fold: 0.025 }); return s.done(); }
function shin(L, e) {
  const s = new Shape(), shoe = rgb(L.shoes), sport = shoe[0] + shoe[1] + shoe[2] > 0.4, sole = sport ? [0.8, 0.8, 0.78] : [0.02, 0.02, 0.02];
  limb(s, [[0.055, 0.001, 0.001], [0.04, 0.044, 0.046, 0, 0.004], [0, 0.059, 0.063, 0, 0.004], [-0.1, 0.061, 0.068, 0, -0.006], [-0.22, 0.056, 0.062, 0, -0.008], [-0.34, 0.054, 0.062, 0, 0], [-0.4, 0.058, 0.07, 0, 0.006], [-0.405, 0.045, 0.05, 0, 0]], L.pants, CLOTH, { fold: 0.03 });
  const x = e * 0.008, foot = (y0, y1, g, color, fin) => surface(steps(0, 1, 5).map((k) => steps(0, TAU, 22).map((a, j) => { const A = j === 22 ? 0 : a, c = Math.cos(A), q = Math.sin(A), z = c > 0 ? 0.175 * c : 0.085 * c, w = (0.046 - 0.012 * smooth(0.06, -0.08, z) - 0.004 * smooth(0.1, 0.17, z)) * g, lift = 0.012 * smooth(0.1, 0.18, z); const top = y1 === null ? mix(0.105, 0.042, smooth(-0.02, 0.15, z)) : y1, r = y1 === null ? Math.sqrt(Math.max(0, 1 - (k * 0.93) ** 3)) : 1; return [x * (z > 0 ? 1 : 0) + q * w * r, -0.468 + lift + mix(y0, top, k), 0.012 + z * g * (y1 === null ? mix(1, r, 0.6) : 1)]; })), () => [s, color, fin]);
  foot(0, 0.026, 1.05, sole, [0.8, 0]); foot(0.02, null, 1, shoe, LEATHER); s.box(0.06, 0.002, 0.2, sole, x, -0.462, 0.05, [0.9, 0]);
  for (let k = 0; k < 4; k++) s.box(0.045, 0.006, 0.008, sport ? shade(shoe, 0.55) : [0.05, 0.05, 0.05], x * 0.5, -0.372 - k * 0.013, 0.058 + k * 0.022, [0.8, 0], [0.55, 0, 0]);
  return s.done();
}
const INNER = [0.75, 0.75, 0.74];
function torso(L) {
  const s = new Shape(), shirt = rgb(L.shirt), pants = rgb(L.pants), jacket = !!L.sleeve && !L.vest && !L.cap, uniform = !!L.vest || !!L.cap;
  limb(s, [[-0.385, 0.02, 0.04], [-0.37, 0.09, 0.075, 0, -0.004, 2.6], [-0.33, 0.164, 0.1, 0, -0.005, 2.6], [-0.26, 0.18, 0.112, 0, -0.006, 2.4], [-0.17, 0.168, 0.114, 0, -0.002], [-0.1, 0.15, 0.1]], pants, CLOTH, { n: 22, fold: 0.012 });
  limb(s, [[-0.165, 0.169, 0.119, 0, -0.002, 2.2], [-0.13, 0.168, 0.118, 0, -0.002, 2.2]], [0.035, 0.022, 0.014], LEATHER, { n: 22, fine: 1 }); if (!jacket) s.box(0.045, 0.032, 0.01, [0.6, 0.58, 0.5], 0, -0.148, 0.118, [0.25, 1]);
  const hem = jacket ? -0.22 : -0.14;
  limb(s, [[hem, 0.172, 0.122, 0, 0, 2.2], [hem + 0.02, 0.176, 0.126, 0, 0, 2.2], [-0.04, 0.158, 0.112, 0, 0.002, 2.3], [0.06, 0.168, 0.12, 0, 0.006, 2.4], [0.14, 0.186, 0.13, 0, 0.008, 2.5], [0.2, 0.2, 0.122, 0, 0, 2.5], [0.25, 0.202, 0.1, 0, -0.008, 2.3], [0.278, 0.182, 0.085, 0, -0.012, 2.2], [0.312, 0.13, 0.076, 0, -0.012], [0.342, 0.085, 0.07, 0, -0.008], [0.35, 0.066, 0.064, 0, -0.006]], shirt, CLOTH, { n: jacket ? 40 : 30, fold: 0.018, tone: (y, a) => {
    const f = Math.min(a, TAU - a); if (jacket && f < 0.32) return INNER; if (jacket && f < 0.47) return shade(shirt, 0.6); if (y < hem + 0.02) return shade(shirt, 0.7); return null; } });
  limb(s, [[0.3, 0.064, 0.066, 0, -0.008], [0.36, 0.055, 0.058, 0, 0], [0.43, 0.054, 0.058, 0, 0.004], [0.47, 0.05, 0.054, 0, 0.006]], skinOf(L), SKIN, { n: 16 });
  limb(s, [[0.332, 0.086, 0.08, 0, -0.008], [0.346, 0.076, 0.075, 0, -0.007], [jacket || uniform ? 0.38 : 0.354, 0.07, 0.072, 0, -0.006], [0.35, 0.058, 0.06, 0, -0.004]], shade(shirt, 0.8), CLOTH, { n: 18, fine: 1 }); // collar
  const seed = (rgb(L.skin)[0] * 97 + shirt[1] * 51) % 1;
  if (uniform || (!jacket && seed > 0.55)) { for (let k = 0; k < 5; k++) s.ball(0.006, 0.006, 0.003, shade(shirt, 0.5), [0, 0.27 - k * 0.08, [0.09, 0.127, 0.128, 0.118, 0.115][k]], [0.4, 0], 6, 4); s.box(0.07, 0.07, 0.008, shade(shirt, 0.88), 0.085, 0.15, 0.13, CLOTH, [0, 0.25, 0]); }
  if (L.vest) {
    const v = rgb(L.vest), dark = shade(v, 0.6); limb(s, [[-0.1, 0.176, 0.13, 0, 0.002, 2.6], [-0.04, 0.184, 0.142, 0, 0.004, 2.7], [0.1, 0.198, 0.155, 0, 0.006, 2.7], [0.19, 0.196, 0.146, 0, 0.002, 2.6], [0.24, 0.17, 0.118, 0, -0.004, 2.4], [0.25, 0.15, 0.1, 0, -0.004, 2.4]], v, [0.8, 0], { n: 28, tone: (y, a) => (y > 0.1 && Math.abs(Math.sin(a)) > 0.93 ? shade(shirt, 0.6) : null) });
    for (const e of [-1, 0, 1]) { s.box(0.07, 0.085, 0.035, dark, e * 0.085, -0.02, 0.15 - Math.abs(e) * 0.012, [0.8, 0], [0, e * 0.25, 0]); s.box(0.072, 0.02, 0.038, shade(v, 0.45), e * 0.085, 0.02, 0.151 - Math.abs(e) * 0.012, [0.8, 0], [0, e * 0.25, 0]); } s.box(0.03, 0.07, 0.03, [0.02, 0.02, 0.02], -0.11, 0.15, 0.15, [0.5, 0]);
  }
  if (uniform) { s.ball(0.02, 0.025, 0.006, [0.75, 0.62, 0.25], [0.085, 0.17, L.vest ? 0.158 : 0.132], [0.25, 1], 10, 6); for (const [x, z, w, h] of [[0.17, 0.02, 0.035, 0.09], [-0.16, 0.05, 0.035, 0.08], [-0.1, 0.1, 0.05, 0.05], [0.1, -0.1, 0.06, 0.05]]) s.box(w, h, 0.05, [0.018, 0.018, 0.02], x, -0.17, z, LEATHER); }
  return s.done();
}
// head: a ball pushed into shape
const HR = 1.13, skinOf = (L) => { const c = rgb(L.skin), k = smooth(0.15, 0.8, c[1]); return [c[0] * (1 - 0.12 * k), c[1] * (1 - 0.24 * k), c[2] * (1 - 0.3 * k)]; };
const bump = (x, y, X, Y, sx, sy) => Math.exp(-(((x - X) / sx) ** 2) - ((y - Y) / sy) ** 2), both = (x, y, X, Y, sx, sy) => bump(x, y, X, Y, sx, sy) + bump(x, y, -X, Y, sx, sy);
// a few face shapes: [width, jaw, nose length, nose width, lips]
const FACES = [[1, 1, 1, 1, 1], [0.97, 0.86, 0.82, 1.12, 1.15], [1.04, 1.12, 1.1, 1.08, 0.9], [0.97, 0.8, 0.78, 0.92, 1.12], [1.02, 0.92, 0.9, 1, 1.05]]; let F = FACES[0];
function face(th, ph) { // th: 0 at the top, PI at the chin; ph: 0 at the front
  const y = Math.cos(th), r = Math.sin(th) ** (y < 0 ? 0.62 : 0.92), x = r * Math.sin(ph), z = r * Math.cos(ph), front = smooth(0, 0.4, z), jaw = smooth(0, -0.9, y);
  const X = x * 0.076 * F[0] * (1 - 0.24 * (2 - F[1]) * jaw - 0.1 * smooth(-0.7, -1, y)) * (1 + 0.05 * smooth(0.1, 0.6, y)), Y = y * 0.12; let Z = z * (z > 0 ? 0.09 : 0.1) * (1 - 0.07 * smooth(0.6, 1, z)) + (z < 0 ? 0.075 * jaw * -z : 0);
  const k = smooth(0.2, -0.3, y) * smooth(-0.42, -0.31, y); // the bridge of the nose grows towards the tip
  Z += front * (0.0155 * F[2] * k * Math.exp(-((x / (mix(0.095, 0.13, k) * F[3])) ** 2)) + 0.004 * bump(x, y, 0, 0.1, 0.09, 0.14) + 0.0055 * both(x, y, 0.125 * F[3], -0.325, 0.06, 0.05) + 0.004 * bump(x, y, 0, -0.29, 0.09, 0.06) // nose
    + 0.0045 * bump(x, y, 0, 0.24, 0.55, 0.08) - 0.0075 * both(x, y, 0.42, 0.06, 0.2, 0.1) + 0.005 * both(x, y, 0.5, -0.2, 0.22, 0.17) // brow, eye sockets, cheeks
    + 0.005 * bump(x, y, 0, -0.58, 0.34, 0.12) - 0.003 * bump(x, y, 0, -0.71, 0.3, 0.045) + 0.009 * F[1] * bump(x, y, 0, -0.86, 0.36, 0.13)); // mouth and chin
  return [X * HR, Y * HR, Z * HR];
}
export const hairStyle = (L) => { const h = rgb(L.hair), k = rgb(L.skin); return Math.floor(((h[0] * 7.3 + h[2] * 13.7 + k[1] * 29.1 + rgb(L.pants)[2] * 17.9 + rgb(L.shirt)[0] * 5.7) % 1) * 5); };
function headModel(L, style) {
  F = FACES[style];
  const s = new Shape(), skin = skinOf(L), hair = rgb(L.hair), pale = smooth(0.1, 0.5, skin[1]), lip = [skin[0] * 0.82, skin[1] * mix(0.62, 0.52, pale), skin[2] * mix(0.62, 0.55, pale)];
  // more points where the face is, fewer at the back of the head
  const th = [...steps(0.001, 1.25, 8), ...steps(1.25, 2.45, 26).slice(1), ...steps(2.45, Math.PI - 0.001, 6).slice(1)], half = [...steps(0, 0.62, 12), ...steps(0.62, 1.4, 6).slice(1), ...steps(1.4, Math.PI, 8).slice(1)], ph = [...half, ...half.slice(0, -1).reverse().map((a) => TAU - a)], N = ph.length - 1;
  const tint = (i, j) => { const y = Math.cos(th[i]), r = Math.sin(th[i]), x = r * Math.sin(ph[j]), z = r * Math.cos(ph[j]), f = smooth(0, 0.5, z), red = f * (0.16 * both(x, y, 0.5, -0.25, 0.24, 0.18) + 0.14 * bump(x, y, 0, -0.3, 0.14, 0.1)), dark = 1 - f * (0.2 * both(x, y, 0.42, 0.06, 0.2, 0.1) + 0.12 * bump(x, y, 0, -0.42, 0.16, 0.05)) - 0.12 * smooth(-0.75, -1, y); return [skin[0] * dark, skin[1] * dark * (1 - red), skin[2] * dark * (1 - red)]; };
  surface(th.map((t) => ph.map((a, j) => face(t, j === N ? 0 : a))), () => [s, tint, SKIN]);
  // a spot on the face at this width and height (metres), e in front of the skin
  const on = (X, Y, e = 0) => { const y = Y / (0.12 * HR), t = Math.acos(y); let a = X / 0.08, p; for (let i = 0; i < 6; i++) { p = face(t, a); a += (X - p[0]) / 0.082; } p = face(t, a); return [p[0], p[1], p[2] + e]; };
  // lips, with a dark line between them and corners that turn up a little
  const rows = [[0.0068, 0], [0.0042, 0.0022], [0.0006, 0.0008], [-0.0006, 0.0008], [-0.0052, 0.0032], [-0.0088, 0]];
  surface(rows.map(([h, e], i) => steps(-1, 1, 18).map((t) => { const k = Math.sqrt(1 - t * t), bow = i < 2 ? 1 - 0.25 * Math.exp(-((t / 0.17) ** 2)) : 1; return on(t * 0.0245, -0.0795 + h * F[4] * k * bow + 0.0022 * t * t, e * k + 0.0008); })), (i) => [s, i === 2 ? shade(lip, 0.28) : i < 2 ? shade(lip, 0.85) : lip, [0.45, 0]], [0, -0.08, 0]);
  const iris = hair[0] > 0.3 ? [0.1, 0.17, 0.22] : [0.075, 0.035, 0.015], lash = mix(0.35, 0.12, pale);
  for (const e of [-1, 1]) {
    s.ball(0.0035, 0.002, 0.003, shade(skin, 0.22), on(e * 0.0068, -0.0525, -0.0012), SKIN, 8, 5); // nostril
    const cx = e * 0.0345, cy = 0.007, W = 0.0148, up = (t) => 0.0062 * (1 - Math.abs(t) ** 2.2) + 0.0012 * t, lo = (t) => -0.0045 * (1 - Math.abs(t) ** 2.4) + 0.0012 * t; // t: -1 by the nose, 1 at the outside
    const eye = (t, k, out) => on(cx + e * t * W, cy + mix(lo(t), up(t), k), out + 0.0022 * (1 - t * t) * Math.sin(Math.PI * Math.min(1, Math.max(0, k))));
    surface(steps(0, 1, 6).map((k) => steps(-1, 1, 14).map((t) => eye(t, k, 0.0012))), () => [s, (i, j) => shade([0.66, 0.62, 0.59], i > 4 || j < 2 || j > 12 ? 0.55 : 1), [0.18, 0]], [0, 0, 0]);
    const disc = (R, color, out) => surface([0.001, 0.5, 1].map((r) => steps(0, TAU, 18).map((a) => { const t = (Math.cos(a) * r * R) / W, y = Math.min(up(t) - 0.0002, Math.max(lo(t) + 0.0002, 0.0012 + Math.sin(a) * r * R)); return eye(t, (y - lo(t)) / (up(t) - lo(t)), out); })), () => [s, color, [0.1, 0]], [0, 0, 0]);
    disc(0.0062, shade(iris, 0.45), 0.0017); disc(0.0054, iris, 0.0021); disc(0.0026, [0.004, 0.004, 0.004], 0.0025); s.ball(0.0009, 0.0009, 0.0005, [1, 1, 1], eye(e * 0.14, 0.72, 0.0032), [0.1, 0], 6, 4);
    const band = (f, prof, color, fin = SKIN) => surface(prof.map(([dy, z]) => steps(-1.06, 1.06, 14).map((t) => { const q = Math.max(-1, Math.min(1, t)); return on(cx + e * t * W, cy + f(q) + dy * (1 - 0.55 * q * q), z); })), () => [s, color, fin], [0, 0, 0]);
    band(up, [[-0.0006, 0.0034], [0.0006, 0.0044], [0.0012, 0.004]], shade(hair, lash), CLOTH); band(up, [[0.0008, 0.0036], [0.0026, 0.0038], [0.005, 0.0022], [0.0072, 0]], shade(skin, 0.86)); band(lo, [[0.0006, 0.0028], [-0.0012, 0.003], [-0.004, 0]], shade(skin, 0.88)); // lashes and eyelids
    surface([[-1, 0.0006], [0, 0.0026], [1, 0.0006]].map(([k, z]) => steps(0, 1, 12).map((t) => { const h = 0.0032 * (1 - 0.72 * t) * smooth(0, 0.12, t + 0.05); return on(cx + e * mix(-0.0165, 0.0185, t), cy + 0.0205 + 0.0045 * Math.sin(Math.PI * Math.min(1, t * 0.8)) - 0.0025 * t * t + k * h, z); })), () => [s, mix(hair[0], 0.05, 0.4) < hair[0] ? hair.map((v, q) => mix(v, skin[q] * 0.3, 0.45)) : shade(hair, 0.9), CLOTH], [0, 0, 0]); // eyebrow
    s.ball(0.009, 0.029, 0.019, shade(skin, 0.95), [e * 0.0855, -0.012, -0.008], SKIN, 10, 8, [0, e * 0.35, 0]); s.ball(0.005, 0.018, 0.011, shade(skin, 0.65), [e * 0.093, -0.01, -0.004], SKIN, 8, 6, [0, e * 0.35, 0]);
  }
  // hair: 0 cropped, 1 short, 2 full, 3 long, 4 tied back
  const cap = !!L.cap, full = [0.006, 0.014, 0.024, 0.02, 0.013][style], down = cap ? 0.4 : 1; const line = (a) => { const f = Math.cos(a), side = Math.abs(Math.sin(a)); return f > 0.25 ? mix(1.12, 0.93, smooth(0.25, 0.8, f)) : f > -0.1 ? mix(style === 2 || style === 3 ? 1.95 : 1.5, 1.12, smooth(-0.1, 0.25, f)) : (style === 3 ? 2.5 : 2.15) - 0.1 * side; }, wavy = (a) => line(a) + (Math.cos(a) > 0 ? 0.022 * Math.sin(a * 13) : 0);
  const ring = steps(0, TAU, 40), fix = (j) => (j === 40 ? 0 : ring[j]), P = steps(0, 1, 12).map((k, i) => ring.map((_, j) => { const a = fix(j), T = wavy(a) * Math.max(k, 0.001), p = face(T, a), e = full * down * smooth(1.02, 0.72, k) + 0.002, l = Math.hypot(...p) || 1, st = 1 + 0.18 * Math.sin(a * 17 + i * 0.7) * smooth(0, 0.3, k) + 0.12 * Math.sin(a * 9 - i); return p.map((v, q) => v + (v / l) * e * st * (1 - 0.5 * Math.sin(a) ** 2 * smooth(0.35, 0.8, k)) + (q === 1 && style === 2 ? 0.008 * down * (1 - k) : 0)); }));
  surface(P, (i, j) => [s, shade(hair, 0.88 + 0.24 * ((j * 7) % 5) / 5), [0.5, 0]]);
  if (style === 3) limb(s, [[0.03, 0.07, 0.03, 0, -0.075, 2.4], [-0.05, 0.082, 0.036, 0, -0.082, 2.4], [-0.13, 0.085, 0.034, 0, -0.088, 2.4], [-0.21, 0.07, 0.024, 0, -0.1, 2.2], [-0.235, 0.03, 0.01, 0, -0.1]], hair, [0.5, 0], { n: 24, fold: 0.07, tone: (y, a) => shade(hair, 0.85 + 0.25 * Math.abs(Math.sin(a * 6))) });
  if (style === 4) { s.ball(0.036, 0.036, 0.034, hair, [0, 0.05, -0.128], [0.5, 0], 14, 10); s.add(new THREE.TorusGeometry(0.02, 0.006, 6, 14), [0.3, 0.05, 0.08], CLOTH, [0, 0.045, -0.103]); }
  if (cap) {
    const c = rgb(L.cap), t2 = steps(0.001, 1, 10); surface(t2.map((k) => ring.map((_, j) => { const a = fix(j), q = k * 1.22, r = Math.sin(q); return [Math.sin(a) * r * 0.107, 0.038 + Math.cos(q) * 0.112, Math.cos(a) * r * 0.125 - 0.006]; })), (i, j) => [s, j % 10 === 0 ? shade(c, 0.75) : c, CLOTH]);
    surface(steps(0, 1, 6).map((k) => steps(-1, 1, 16).map((a) => [Math.sin(a) * mix(0.1, 0.104, k), 0.083 - 0.028 * k - 0.014 * Math.sin(a) ** 2 * k, Math.cos(a) * mix(0.105, 0.205, k) - 0.004])), () => [s, shade(c, 0.8), CLOTH], [0, -1, 0]); s.ball(0.008, 0.005, 0.008, c, [0, 0.15, -0.006], CLOTH, 8, 5);
    if (L.vest || L.sleeve) s.ball(0.017, 0.02, 0.005, [0.75, 0.62, 0.25], [0, 0.104, 0.108], [0.25, 1], 10, 6, [-0.35, 0, 0]);
  }
  return s.done();
}
const IN = 0.085; // the shoulder joint sits wide; the upper arm is drawn closer to the body
const ELBOW = -0.3;
function upperArm(L, e) {
  const s = new Shape(), long = !!L.sleeve || !!L.vest, x = -e * IN, sl = long ? null : (y) => y < -0.17, m = -e * 0.055; // e = +1 right-hand side
  limb(s, [[0.002, 0.001, 0.001, x * 1.5, -0.008], [-0.004, 0.034, 0.045, x * 1.4, -0.008], [-0.04, 0.054, 0.066, x * 1.1, -0.004], [-0.1, 0.056, 0.062, x * 0.88, 0], [-0.165, 0.056, 0.06, x * 0.74, 0], [-0.175, 0.046, 0.05, x * 0.72, 0], [-0.24, 0.043, 0.046, mix(x, m, 0.9), 0], [-0.3, 0.041, 0.043, m, 0], [-0.33, 0.028, 0.03, m, 0], [-0.338, 0.001, 0.001, m, 0]].map((r) => (long && r[0] < -0.17 ? [r[0], r[1] * 1.14, r[2] * 1.14, r[3], r[4]] : r)), L.shirt, CLOTH, { fold: long ? 0.035 : 0.012, tone: (y) => (sl && sl(y) ? [s, skinOf(L), SKIN] : null) });
  return s.done();
}
function foreArm(L, e) {
  const s = new Shape(), long = !!L.sleeve || !!L.vest, m = -e * 0.055, X = (y) => mix(m, 0, smooth(0, -0.27, y)), k = long ? 1.14 : 1, skin = skinOf(L);
  limb(s, [[0.04, 0.001, 0.001, m], [0.03, 0.028, 0.03, m], [0, 0.041, 0.043, m], [-0.06, 0.044, 0.045, X(-0.06)], [-0.15, 0.036, 0.038, X(-0.15)], [-0.235, 0.027, 0.032, X(-0.235)], [-0.25, 0.025, 0.031, X(-0.25)]].map((r) => [r[0], r[1] * k, r[2] * k, r[3], 0]), long ? L.shirt : skin, long ? CLOTH : SKIN, { fold: long ? 0.03 : 0 });
  limb(s, [[-0.235, 0.024, 0.03, X(-0.235)], [-0.27, 0.021, 0.034, 0, 0.002, 2.4], [-0.31, 0.018, 0.043, 0, 0.004, 2.8], [-0.345, 0.016, 0.042, 0, 0.004, 2.8], [-0.355, 0.008, 0.034, 0, 0.004, 2.4]], skin, SKIN, { n: 14, fine: 2 });
  for (let f = 0; f < 4; f++) { const z = 0.036 - f * 0.0215, l = [0.034, 0.04, 0.037, 0.028][f]; s.add(new THREE.CapsuleGeometry(0.0095, l, 2, 6), skin, SKIN, [-e * 0.003, -0.352 - l * 0.5, z], [0, 0, -e * 0.22]); s.add(new THREE.CapsuleGeometry(0.0085, l * 0.6, 2, 6), skin, SKIN, [-e * 0.017, -0.362 - l * 1.15, z], [0, 0, -e * 0.75]); }
  s.add(new THREE.CapsuleGeometry(0.0115, 0.035, 3, 7), skin, SKIN, [-e * 0.006, -0.3, 0.05], [-0.5, 0, 0]); s.add(new THREE.CapsuleGeometry(0.0095, 0.022, 3, 7), skin, SKIN, [-e * 0.012, -0.338, 0.062], [-0.1, 0, -e * 0.3]);
  if (e < 0) { s.add(new THREE.CylinderGeometry(0.033, 0.033, 0.016, 14).scale(0.92, 1, 1.08), [0.02, 0.02, 0.022], LEATHER, [X(-0.24) , -0.24, 0]); s.add(new THREE.CylinderGeometry(0.014, 0.014, 0.008, 12), [0.55, 0.55, 0.57], [0.2, 1], [0.032, -0.24, 0], [0, 0, Math.PI / 2]); }
  return s.done();
}

// ---------- things to hold: the barrel points along -y, +z is up ----------
const GUN = [0.028, 0.029, 0.031], STEEL = [0.32, 0.33, 0.35], POLY = [0.02, 0.02, 0.021], WOOD = [0.2, 0.085, 0.03], GF = [0.35, 0.8], PF = [0.7, 0], WF = [0.4, 0];
const held = {
  bat: (s) => { s.add(new THREE.LatheGeometry([[0.001, 0.44], [0.024, 0.43], [0.026, 0.415], [0.014, 0.4], [0.0135, 0.2], [0.02, 0.05], [0.031, -0.12], [0.034, -0.3], [0.03, -0.39], [0.001, -0.41]].reverse().map(([r, y]) => new THREE.Vector2(r, y)), 20), [0.42, 0.22, 0.09], WF, [0, -0.95, 0.12], [-0.25, 0, 0]); s.tube(0.0165, 0.0165, 0.2, [0.03, 0.03, 0.035], [0, -0.665, 0.048], [-0.25, 0, 0], PF, 14); },
  knife: (s) => { s.add(new THREE.CapsuleGeometry(0.014, 0.09, 4, 10).scale(0.8, 1, 1.25), POLY, PF, [0, -0.66, 0.03]); s.box(0.018, 0.01, 0.055, STEEL, 0, -0.722, 0.03, GF); const b = new THREE.Shape(); b.moveTo(-0.016, 0); b.lineTo(0.016, 0); b.lineTo(0.017, 0.13); b.quadraticCurveTo(0.012, 0.18, -0.016, 0.2); b.closePath(); s.add(new THREE.ExtrudeGeometry(b, { depth: 0.002, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 1 }), [0.7, 0.71, 0.73], [0.15, 1], [-0.001, -0.725, 0.03], [Math.PI, Math.PI / 2, 0]); },
  spray: (s) => { s.tube(0.021, 0.021, 0.12, [0.62, 0.12, 0.02], [0, -0.68, 0.04], [0, 0, 0], [0.3, 0.2], 18); s.tube(0.0212, 0.0212, 0.04, [0.75, 0.75, 0.73], [0, -0.675, 0.04], [0, 0, 0], [0.4, 0], 18); s.tube(0.021, 0.012, 0.016, STEEL, [0, -0.747, 0.04], [0, 0, 0], GF, 18); s.tube(0.011, 0.01, 0.022, POLY, [0, -0.765, 0.04], [0, 0, 0], PF); s.box(0.008, 0.02, 0.03, [0.6, 0.02, 0.02], 0, -0.765, 0.055, PF); },
  taser: (s) => { s.box(0.034, 0.15, 0.045, [0.72, 0.5, 0.01], 0, -0.715, 0.055, [0.5, 0]); s.box(0.036, 0.035, 0.05, POLY, 0, -0.795, 0.055, PF); s.box(0.03, 0.045, 0.11, POLY, 0, -0.65, -0.005, PF, [0.2, 0, 0]); s.box(0.012, 0.09, 0.012, POLY, 0, -0.71, 0.084, PF); for (const e of [-1, 1]) s.box(0.006, 0.006, 0.03, STEEL, e * 0.01, -0.815, 0.055, GF); s.add(new THREE.TorusGeometry(0.018, 0.004, 6, 14), POLY, PF, [0, -0.695, 0.018], [0, Math.PI / 2, 0]); },
  pistol: (s) => { s.box(0.027, 0.19, 0.03, GUN, 0, -0.705, 0.066, GF); s.box(0.024, 0.15, 0.02, POLY, 0, -0.7, 0.042, PF); s.tube(0.008, 0.008, 0.012, [0.005, 0.005, 0.005], [0, -0.803, 0.068], [0, 0, 0], PF); for (let k = 0; k < 5; k++) s.box(0.0285, 0.003, 0.024, POLY, 0, -0.625 - k * 0.008, 0.066, PF); s.box(0.026, 0.045, 0.105, POLY, 0, -0.636, -0.008, PF, [0.22, 0, 0]); s.box(0.028, 0.05, 0.01, GUN, 0, -0.649, -0.062, PF, [0.22, 0, 0]); s.add(new THREE.TorusGeometry(0.02, 0.0035, 6, 16), POLY, PF, [0, -0.685, 0.022], [0, Math.PI / 2, 0]); s.box(0.004, 0.006, 0.018, STEEL, 0, -0.677, 0.026, GF, [0.3, 0, 0]); s.box(0.004, 0.006, 0.008, STEEL, 0, -0.79, 0.085, GF); s.box(0.018, 0.007, 0.008, POLY, 0, -0.617, 0.085, PF); s.box(0.001, 0.04, 0.014, STEEL, 0.0138, -0.69, 0.072, GF); },
  smg: (s) => { s.box(0.036, 0.27, 0.05, GUN, 0, -0.72, 0.062, GF); s.tube(0.011, 0.011, 0.13, POLY, [0, -0.9, 0.066], [0, 0, 0], GF); s.tube(0.016, 0.016, 0.03, GUN, [0, -0.95, 0.066], [0, 0, 0], GF); s.box(0.03, 0.045, 0.1, POLY, 0, -0.636, -0.005, PF, [0.2, 0, 0]); s.box(0.026, 0.036, 0.19, GUN, 0, -0.76, -0.05, PF, [0.22, 0, 0]); s.box(0.03, 0.035, 0.08, POLY, 0, -0.84, 0.005, PF); s.box(0.02, 0.24, 0.01, POLY, 0, -0.73, 0.092, PF); s.box(0.024, 0.03, 0.03, POLY, 0, -0.66, 0.11, PF); for (const e of [-1, 1]) s.box(0.005, 0.2, 0.01, STEEL, e * 0.014, -0.49, 0.06, GF); s.box(0.034, 0.014, 0.09, POLY, 0, -0.39, 0.035, PF); s.add(new THREE.TorusGeometry(0.02, 0.004, 6, 14), POLY, PF, [0, -0.695, 0.024], [0, Math.PI / 2, 0]); },
  shotgun: (s) => { s.tube(0.0135, 0.0135, 0.62, GUN, [0, -1.0, 0.075], [0, 0, 0], GF, 16); s.tube(0.013, 0.013, 0.5, GUN, [0, -0.96, 0.046], [0, 0, 0], GF, 16); s.box(0.036, 0.2, 0.06, STEEL, 0, -0.66, 0.06, [0.35, 0.9]); s.add(new THREE.CapsuleGeometry(0.024, 0.13, 4, 12), WOOD, WF, [0, -0.94, 0.044]); for (let k = 0; k < 6; k++) s.add(new THREE.TorusGeometry(0.0242, 0.002, 5, 16), shade(WOOD, 0.5), WF, [0, -0.885 - k * 0.02, 0.044], [Math.PI / 2, 0, 0]); limb(s, [[-0.57, 0.017, 0.026, 0, 0.05], [-0.5, 0.017, 0.024, 0, 0.032], [-0.42, 0.018, 0.042, 0, 0.012], [-0.3, 0.02, 0.06, 0, -0.004]], WOOD, WF, { n: 14 }); s.box(0.036, 0.014, 0.12, POLY, 0, -0.296, -0.004, PF); s.add(new THREE.TorusGeometry(0.021, 0.004, 6, 14), GUN, GF, [0, -0.63, 0.018], [0, Math.PI / 2, 0]); s.box(0.004, 0.005, 0.01, [0.7, 0.55, 0.2], 0, -1.3, 0.092, GF); s.box(0.001, 0.06, 0.02, POLY, 0.0185, -0.68, 0.066, PF); },
  rifle: (s) => { s.box(0.034, 0.23, 0.056, GUN, 0, -0.68, 0.058, GF); s.add(new THREE.CylinderGeometry(0.026, 0.026, 0.24, 8), POLY, PF, [0, -0.91, 0.064]); for (let k = 0; k < 5; k++) for (const e of [-1, 1]) s.box(0.003, 0.026, 0.01, [0.004, 0.004, 0.004], e * 0.0245, -0.825 - k * 0.043, 0.064, PF); s.tube(0.009, 0.009, 0.2, GUN, [0, -1.12, 0.066], [0, 0, 0], GF); s.tube(0.013, 0.013, 0.05, GUN, [0, -1.23, 0.066], [0, 0, 0], GF); s.box(0.02, 0.42, 0.01, POLY, 0, -0.8, 0.092, PF); s.tube(0.018, 0.018, 0.11, POLY, [0, -0.68, 0.122], [0, 0, 0], [0.4, 0.2], 16); s.tube(0.015, 0.015, 0.112, [0.05, 0.08, 0.14], [0, -0.68, 0.122], [0, 0, 0], [0.05, 0.6], 16); s.box(0.014, 0.05, 0.02, POLY, 0, -0.68, 0.102, PF);
    s.box(0.024, 0.055, 0.1, GUN, 0, -0.755, -0.01, PF, [-0.15, 0, 0]); s.box(0.023, 0.05, 0.08, GUN, 0, -0.785, -0.085, PF, [-0.4, 0, 0]); s.box(0.028, 0.042, 0.1, POLY, 0, -0.62, -0.015, PF, [0.3, 0, 0]); s.tube(0.014, 0.014, 0.16, GUN, [0, -0.5, 0.066], [0, 0, 0], GF); limb(s, [[-0.52, 0.016, 0.022, 0, 0.056, 3], [-0.42, 0.017, 0.044, 0, 0.034, 3], [-0.34, 0.018, 0.062, 0, 0.018, 3]], POLY, PF, { n: 14 }); s.add(new THREE.TorusGeometry(0.02, 0.004, 6, 14), POLY, PF, [0, -0.67, 0.018], [0, Math.PI / 2, 0]); },
  rpg: (s) => { s.add(new THREE.CylinderGeometry(0.052, 0.052, 1.02, 22, 1, true), [0.055, 0.075, 0.035], PF, [0, -0.72, 0.1]); for (const y of [-0.24, -0.5, -0.95, -1.22]) s.add(new THREE.TorusGeometry(0.053, 0.007, 6, 22), POLY, PF, [0, y, 0.1], [Math.PI / 2, 0, 0]); s.add(new THREE.CylinderGeometry(0.052, 0.085, 0.1, 22, 1, true), POLY, PF, [0, -0.17, 0.1], [Math.PI, 0, 0]); s.add(new THREE.CylinderGeometry(0.066, 0.045, 0.1, 18), [0.13, 0.1, 0.04], PF, [0, -1.27, 0.1]); s.add(new THREE.ConeGeometry(0.066, 0.16, 18), [0.13, 0.1, 0.04], PF, [0, -1.4, 0.1], [Math.PI, 0, 0]); s.tube(0.01, 0.01, 0.03, STEEL, [0, -1.48, 0.1], [0, 0, 0], GF); s.box(0.026, 0.04, 0.12, POLY, 0, -0.64, -0.005, PF, [0.2, 0, 0]); s.box(0.026, 0.04, 0.11, POLY, 0, -0.9, 0, PF); s.box(0.03, 0.1, 0.05, POLY, 0.066, -0.74, 0.15, PF); s.tube(0.018, 0.018, 0.02, [0.05, 0.09, 0.14], [0.066, -0.795, 0.155], [0, 0, 0], [0.05, 0.5]); s.box(0.07, 0.14, 0.03, [0.09, 0.05, 0.025], 0, -0.42, 0.05, PF); },
};
export const heldModel = (id) => { const s = new Shape(); held[id](s); return s.done(); };

export const fullLook = (l) => ({ skin: 0xd9a47c, shirt: 0x34495e, pants: 0x2c3e50, hair: 0x1b1b1b, shoes: 0x151515, ...l });
export { ELBOW };
export const KNEE = -0.45;
// every part, with a name to remember it by, so people who dress alike share the same model
export const parts = {
  thigh: [(L) => `t${L.pants}`, thigh], shinL: [(L) => `sL${L.pants}_${L.shoes}`, (L) => shin(L, -1)], shinR: [(L) => `sR${L.pants}_${L.shoes}`, (L) => shin(L, 1)],
  torso: [(L) => `b${L.shirt}_${L.pants}_${L.skin}_${L.vest || 0}_${!!L.sleeve}_${!!L.cap}`, torso], head: [(L) => `h${L.skin}_${L.hair}_${L.cap || 0}_${hairStyle(L)}_${!!(L.vest || L.sleeve)}`, (L) => headModel(L, hairStyle(L))],
  upL: [(L) => `uL${L.shirt}_${L.skin}_${!!(L.sleeve || L.vest)}`, (L) => upperArm(L, -1)], upR: [(L) => `uR${L.shirt}_${L.skin}_${!!(L.sleeve || L.vest)}`, (L) => upperArm(L, 1)],
  loL: [(L) => `fL${L.shirt}_${L.skin}_${!!(L.sleeve || L.vest)}`, (L) => foreArm(L, -1)], loR: [(L) => `fR${L.shirt}_${L.skin}_${!!(L.sleeve || L.vest)}`, (L) => foreArm(L, 1)],
};
// someone sitting at the wheel; the middle of the head is at 0,0,0
export function driverModel(get, L) {
  const s = new Shape(); s.join(get('torso', L), [0, -0.52, -0.02], [-0.08, 0, 0]); s.join(get('head', L));
  for (const e of [-1, 1]) { const up = -0.75, lo = -0.75, y = -0.24, k = e < 0 ? 'L' : 'R'; s.join(get('up' + k, L), [e * 0.3, y, 0], [up, 0, 0]); s.join(get('lo' + k, L), [e * 0.3, y + ELBOW * Math.cos(up), ELBOW * Math.sin(up)], [up + lo, 0, 0]); }
  return s.done();
}
