// Ultra graphics: detailed cars. Same length, width, height and wheel places as the normal cars, so driving and
// crashes are unchanged. Original shapes, not copies of real cars.
import * as THREE from 'three';
import { Shape, surface, steps, mix, smooth } from './ultrashape.js';

const BLACK = [0.012, 0.012, 0.014], PLASTIC = [0.03, 0.03, 0.032], CHROME = [0.72, 0.74, 0.77], WHITE = [0.85, 0.85, 0.85], ONE = [1, 1, 1];
const SHINY = [0.12, 1], GLOSS = [0.12, 0.1], MATT = [0.75, 0], RUBBER = [0.92, 0];

// How each kind of car is shaped. win: windows as [from, to, bottom, top]; 0 = middle of the front, 1 = middle of the back.
const LOOK = {
  sedan: { round: 6.5, bow: 0.17, hood: 0.88, nose: 0.7, belt: 0.93, deck: 0.96, tail: 0.9, cab: [0.235, 0.035, -0.235, -0.4], in: [0.1, 0.27], win: [[0, 0.18, 0, 0.93], [0.235, 0.475, 0.03, 0.9], [0.5, 0.725, 0.03, 0.9], [0.83, 1, 0, 0.92]], doors: [0.93, 0, -1.02], lamp: [0.095, 0.235, 0.7, 0.86], tl: [0.76, 0.9, 0.7, 0.86] },
  hatch: { round: 5.5, bow: 0.2, hood: 0.94, nose: 0.76, belt: 0.95, deck: 1.0, tail: 0.94, cab: [0.255, 0.05, -0.41, -0.478], in: [0.08, 0.23], win: [[0, 0.18, 0, 0.93], [0.235, 0.47, 0.03, 0.9], [0.495, 0.7, 0.05, 0.88], [0.82, 1, 0.06, 0.88]], doors: [0.88, -0.12, -0.98], lamp: [0.1, 0.245, 0.66, 0.88], tl: [0.76, 0.86, 0.6, 0.94] },
  sports: { round: 4.6, bow: 0.28, hood: 0.74, nose: 0.5, belt: 0.79, deck: 0.84, tail: 0.8, cab: [0.17, -0.02, -0.25, -0.44], in: [0.13, 0.33], win: [[0, 0.18, 0, 0.94], [0.235, 0.62, 0.04, 0.9], [0.83, 1, 0, 0.93]], doors: [0.6, -0.72], lamp: [0.11, 0.255, 0.74, 0.88], tl: [0.75, 0.94, 0.74, 0.86], wing: 1 },
  muscle: { round: 8, bow: 0.1, hood: 0.89, nose: 0.76, belt: 0.9, deck: 0.92, tail: 0.88, cab: [0.13, 0.0, -0.27, -0.42], in: [0.12, 0.3], win: [[0, 0.18, 0, 0.93], [0.235, 0.62, 0.04, 0.88], [0.83, 1, 0, 0.92]], doors: [0.5, -0.88], lamp: [0.1, 0.19, 0.6, 0.84], tl: [0.82, 0.95, 0.66, 0.84], stripes: 1, scoop: 1, lip: 1 },
  super: { round: 4, bow: 0.4, hood: 0.7, nose: 0.4, belt: 0.74, deck: 0.8, tail: 0.76, cab: [0.23, 0.02, -0.2, -0.43], in: [0.14, 0.36], win: [[0, 0.18, 0, 0.95], [0.235, 0.6, 0.04, 0.9], [0.84, 1, 0.1, 0.9]], doors: [0.86, -0.5], lamp: [0.14, 0.27, 0.8, 0.9], tl: [0.74, 1, 0.8, 0.86], wing: 1, scoop: 2 },
  pickup: { round: 9, bow: 0.1, hood: 1.08, nose: 0.98, belt: 1.05, deck: 1.05, tail: 1.05, cabZ: [-1.38, -1.95, -3.1, -3.2], in: [0.08, 0.22], win: [[0, 0.18, 0, 0.93], [0.245, 0.51, 0.03, 0.88], [0.535, 0.735, 0.03, 0.88], [0.84, 1, 0.1, 0.85]], doors: [1.2, 0.3, -0.52], lamp: [0.12, 0.215, 0.62, 0.86], tl: [0.79, 0.835, 0.55, 0.92], bed: 1, tough: 1 },
  van: { round: 10, bow: 0.14, hood: 1.12, nose: 0.94, belt: 1.18, deck: 1.18, tail: 1.18, cabZ: [-0.5, -1.2, 0.08, 0.02], in: [0.025, 0.13], win: [[0, 0.178, 0, 0.84], [0.215, 0.335, 0.04, 0.72], [0.85, 0.98, 0.16, 0.68]], doors: [1.75, 0.68, -0.75], lamp: [0.12, 0.215, 0.56, 0.84], tl: [0.795, 0.83, 0.55, 0.95], tough: 1 },
};
const WY = 0.36, SILL = 0.235;

export function carModel(T, type) {
  const K = { ...(LOOK[type] || LOOK[T.style] || LOOK.sedan) }, L = T.len, W = T.wid, H = T.hgt, f = L / 2, r = -L / 2, Wh = W / 2 + 0.015, sleek = type === 'sports' || type === 'super', RA = sleek ? 0.4 : 0.425, ROLL = sleek ? 0.06 : 0.075;
  if (type === 'armored') K.win = [[0, 0.17, 0.1, 0.62], [0.225, 0.3, 0.12, 0.55]];
  const van = T.style === 'van', cab = K.cabZ ? [f + K.cabZ[0], f + K.cabZ[1], van ? r + K.cabZ[2] : f + K.cabZ[2], van ? r + K.cabZ[3] : f + K.cabZ[3]] : K.cab.map((k) => k * L);
  const paint = new Shape(), trim = new Shape(), glass = new Shape(), head = new Shape(), tail = new Shape(), axles = [f - 0.85, r + 0.85];
  // outline seen from above: s goes from the middle of the front (0) round the side to the middle of the back (1)
  const xk = 0.82, zkOf = (n) => (1 - xk ** n) ** (1 / n);
  const ring = (w, a, b, n, bow, s) => { const zc = (a + b) / 2, l = (a - b) / 2, zk = zkOf(n); let x, z; if (s < 0.2) { x = (s / 0.2) * xk; z = (1 - x ** n) ** (1 / n); } else if (s > 0.8) { x = ((1 - s) / 0.2) * xk; z = -((1 - x ** n) ** (1 / n)); } else { z = zk * (1 - (2 * (s - 0.2)) / 0.6); x = (1 - Math.abs(z) ** n) ** (1 / n); }
    return [x * w, zc + z * l - (z > 0 ? bow * x * x * smooth(0.2, 1, z) : -bow * 0.5 * x * x * smooth(0.2, 1, -z))]; };
  const sOf = (z) => { let a = 0, b = 1; for (let i = 0; i < 26; i++) { const m = (a + b) / 2; if (ring(Wh, f, r, K.round, K.bow, m)[1] > z) a = m; else b = m; } return (a + b) / 2; };
  // height of the shoulder line along the car
  const line = [[f + 0.1, K.nose], [f - 0.12, mix(K.nose, K.hood, 0.35)], [f - 0.45, mix(K.nose, K.hood, 0.8)], [cab[0], K.hood], [cab[0] - 0.35, K.belt], [cab[3] + 0.2, K.deck], [r + 0.2, mix(K.deck, K.tail, 0.4)], [r - 0.1, K.tail]];
  const flat = (z) => { for (let i = 0; i < line.length - 1; i++) if (z >= line[i + 1][0]) { const t = Math.min(1, Math.max(0, (line[i][0] - z) / (line[i][0] - line[i + 1][0]))); return mix(line[i][1], line[i + 1][1], t); } return K.tail; };
  // low cars get raised wings over the wheels
  const top = (z) => { let y = flat(z); for (const a of axles) y = Math.max(y, mix(y, WY + RA + ROLL + 0.03, Math.exp(-(((z - a) / 0.62) ** 4)))); return y; };
  const low = (z) => { for (const a of axles) { const d = Math.abs(z - a); if (d < RA) return WY + Math.sqrt(RA * RA - d * d); } return SILL; };
  // a point on the body: h = 0 at the sill, 1 at the shoulder; e = how far outside the paint
  const body = (s, y, e = 0, sx = 1) => {
    const z0 = ring(Wh, f, r, K.round, K.bow, s)[1], yh = top(z0), h = (y - SILL) / (yh - SILL), q = Math.min(1, Math.max(0, (y - (yh - ROLL)) / ROLL)), roll = ROLL * (1 - Math.sqrt(1 - q * q));
    const side = 0.055 * (1 - smooth(0, 0.22, h)) + 0.022 * smooth(0.3, 0.42, h) * (1 - smooth(0.5, 0.74, h)) + 0.03 * smooth(0.78, 1, h), fr = 0.09 * (1 - smooth(0, 0.3, h)) + 0.12 * smooth(0.45, 1, h) * (van ? 1.6 : 1), rr = 0.08 * (1 - smooth(0, 0.35, h)) + 0.05 * smooth(0.6, 1, h);
    const p = ring(Wh - side - roll + e, f - fr - roll + e, r + rr + roll - e, K.round, K.bow, s); return [sx * p[0], y, p[1]];
  };
  const at = (s, h, e, sx) => { const z = ring(Wh, f, r, K.round, K.bow, s)[1]; return body(s, SILL + h * (top(z) - SILL), e, sx); };
  // the side walls, with round wheel arches
  const sList = [...steps(0, 0.2, 9), ...steps(0.2, 0.8, 46).slice(1), ...steps(0.8, 1, 9).slice(1)];
  for (const a of axles) { for (const k of steps(0, Math.PI, 14)) sList.push(sOf(a + RA * 0.9999 * Math.cos(k))); sList.push(sOf(a + RA + 0.004), sOf(a - RA - 0.004)); }
  const livery = T.police && !van ? [sOf(K.doors[0] * (L / 4.7)), sOf(K.doors[2] * (L / 4.7))] : null; if (livery) sList.push(...livery);
  sList.sort((a, b) => a - b); const S = sList.filter((s, i) => !i || s - sList[i - 1] > 1e-5);
  const rows = [...steps(0, 1, 11).map((k) => ['side', k]), ...[25, 50, 70, 86, 90].map((d) => ['roll', Math.sin((d * Math.PI) / 180)])];
  for (const sx of [1, -1]) surface(rows.map(([kind, k]) => S.map((s) => { const z = ring(Wh, f, r, K.round, K.bow, s)[1], a = low(z), b = top(z) - ROLL; return body(s, kind === 'side' ? mix(a, b, k) : b + ROLL * k, 0, sx); })), (i, j) => (livery && S[j] > livery[0] - 1e-4 && S[j + 1] < livery[1] + 1e-4 && i > 0 ? [trim, [0.012, 0.014, 0.02], GLOSS] : [paint, ONE]), [0, 0.55, 0]);
  // bonnet and boot (or the open bed of a pickup)
  const bulge = (c, z) => { const x = Math.abs(c); return z > cab[0] - 0.1 ? 0.018 * smooth(0.72, 0.6, x) + (K.scoop === 1 ? 0.035 * smooth(0.34, 0.24, x) * smooth(f - 0.25, f - 0.7, z) : 0) : 0.008 * smooth(0.8, 0.6, x); };
  const lid = (s, c, e = 0) => { const p = body(s, top(ring(Wh, f, r, K.round, K.bow, s)[1])), k = p[0] / Wh; const y = mix(p[1], Math.min(p[1], flat(p[2])), smooth(0.98, 0.62, Math.abs(c))); return [c * p[0], y + (0.045 * (1 - c * c) + bulge(c, p[2])) * smooth(0, 0.8, k) + e, p[2]]; };
  const cs = steps(-1, 1, 24), Sl = S.map((s) => [s, lid(s, 1)[2]]), bed = K.bed ? [cab[3] - 0.08, r + 0.14] : null;
  surface(Sl.map(([s]) => cs.map((c) => lid(s, c))), (i, j) => {
    const z = (Sl[i][1] + Sl[i + 1][1]) / 2, x = Math.abs((cs[j] + cs[j + 1]) / 2);
    if (bed && z < bed[0] && z > bed[1] && x < 0.89) return null; if (z < cab[0] - 0.08 && z > cab[3] + 0.1 && x < 0.86) return [trim, BLACK, MATT];
    return K.stripes && x > 0.06 && x < 0.26 && (z > cab[0] || z < cab[3]) ? [trim, [0.02, 0.02, 0.022], [0.25, 0.1]] : [paint, ONE];
  }, [0, -9, 0]);
  if (bed) { const [a, b] = bed, bw = W * 0.445, y = 0.62; trim.box(bw * 2, 0.04, a - b, PLASTIC, 0, y, (a + b) / 2, MATT); for (const e of [-1, 1]) { trim.box(0.03, K.deck - y, a - b, PLASTIC, e * bw, (K.deck + y) / 2, (a + b) / 2, MATT); trim.box(0.07, 0.03, a - b + 0.1, PLASTIC, e * (bw + 0.035), K.deck + 0.015, (a + b) / 2, MATT); } for (const z of [a, b]) trim.box(bw * 2, K.deck - y + 0.02, 0.04, PLASTIC, 0, (K.deck + y) / 2, z, MATT); for (let k = 0; k < 7; k++) trim.box(0.07, 0.015, a - b, BLACK, -bw + 0.22 + k * ((bw * 2 - 0.44) / 6), y + 0.025, (a + b) / 2, MATT); }
  // cabin: windows, pillars and roof
  const yb = Math.min(K.hood, K.belt) - 0.05, yr = H - 0.03, rn = van ? 9 : 5.5, gRoll = van ? 0.12 : 0.07;
  const cabin = (s, t, e = 0, sx = 1) => { const roll = t > 1 ? gRoll * (1 - Math.cos(((t - 1) * Math.PI) / 2)) : 0, y = t > 1 ? yr - gRoll + gRoll * Math.sin(((t - 1) * Math.PI) / 2) : mix(yb, yr - gRoll, t), q = Math.min(1, t), w = mix(Wh - K.in[0], Wh - K.in[1], q ** 1.25);
    const a = mix(cab[0], cab[1], q) + 0.05 * Math.sin(q * 3.1), b = mix(cab[3], cab[2], q) - (van ? 0 : 0.05 * Math.sin(q * 3.1)); const p = ring(w - roll + e, a - roll + e, b + roll - e, rn, 0.12, s); return [sx * p[0], y, p[1]]; };
  const cut = (a, extra) => [...new Set([...a, ...extra].map((x) => +x.toFixed(5)))].sort((p, q) => p - q);
  const gs = cut([...steps(0, 0.2, 6), ...steps(0.2, 0.32, 8), ...steps(0.32, 0.68, 12), ...steps(0.68, 0.8, 8), ...steps(0.8, 1, 6)], K.win.flatMap((w) => [w[0], w[1], w[0] + 0.008, w[1] - 0.008])), gt = cut(steps(0, 1, 7), K.win.flatMap((w) => [w[2], w[3], w[2] + 0.025, w[3] - 0.02])); const gtAll = [...gt, 1.2, 1.4, 1.6, 1.8, 2];
  for (const sx of [1, -1]) surface(gtAll.map((t) => gs.map((s) => cabin(s, t, 0, sx))), (i, j) => {
    const t = (gtAll[i] + gtAll[i + 1]) / 2, s = (gs[j] + gs[j + 1]) / 2; for (const w of K.win) if (s > w[0] && s < w[1] && t > w[2] && t < w[3]) { const edge = (s < w[0] + 0.008 && w[0] > 0) || (s > w[1] - 0.008 && w[1] < 1) || t < w[2] + 0.025 || t > w[3] - 0.02; return edge ? [trim, BLACK, [0.35, 0]] : [glass, ONE, [0.04, 0]]; }
    if (!van && s > 0.44 && s < 0.54 && t < 0.92) return [trim, BLACK, [0.3, 0]]; return [paint, ONE];
  }, [0, yb, (cab[1] + cab[2]) / 2]);
  const roof = (s, c) => { const p = cabin(s, 2); return [c * p[0], p[1] + 0.035 * (1 - c * c) * Math.min(1, p[0] / 0.4), p[2]]; };
  surface(gs.map((s) => steps(-1, 1, 12).map((c) => roof(s, c))), () => [type === 'super' ? trim : paint, type === 'super' ? BLACK : ONE, GLOSS], [0, -9, 0]);
  // patches that follow the body: lamps, grille, shut lines, livery
  const patch = (sh, s0, s1, h0, h1, e, color, fin, ns = 8, nh = 3, fn = at) => { for (const sx of [1, -1]) surface(steps(h0, h1, nh).map((h) => steps(s0, s1, ns).map((s) => fn(s, h, e, sx))), () => [sh, color, fin], [0, 0.5, 0]); };
  const [l0, l1, lh0, lh1] = K.lamp, [t0, t1, th0, th1] = K.tl, mid = (lh0 + lh1) / 2;
  patch(trim, l0, l1, lh0, lh1, 0.004, BLACK, [0.05, 0.3], 12, 4);
  if (type === 'muscle' || type === 'pickup' || van) { patch(head, l0 + 0.012, l1 - 0.03, lh0 + 0.05, lh1 - 0.05, 0.009, ONE, MATT); patch(trim, l1 - 0.022, l1 - 0.004, lh0 + 0.04, lh1 - 0.04, 0.01, [0.9, 0.3, 0.02], GLOSS, 2, 1); }
  else { patch(head, l0 + 0.008, l1 - 0.01, lh1 - 0.045, lh1 - 0.012, 0.009, ONE, MATT, 12, 1); for (const k of [0.25, 0.5, 0.75]) { const m = mix(l0, l1, k); patch(head, m - 0.012, m + 0.012, lh0 + 0.03, lh1 - 0.07, 0.009, ONE, MATT, 2, 1); } }
  patch(trim, t0, t1, th0, th1, 0.004, [0.1, 0.004, 0.004], [0.08, 0.1], 12, 3); patch(tail, t0 + 0.006, t1 - 0.004, th1 - 0.055, th1 - 0.015, 0.009, ONE, MATT, 12, 1); if (th1 - th0 > 0.1) { patch(tail, t0 + 0.006, t0 + 0.03, th0 + 0.02, th1 - 0.03, 0.009, ONE, MATT, 3, 2); if (t1 < 0.99) patch(trim, t1 - 0.05 > t0 ? t1 - 0.04 : t1 - 0.012, t1 - 0.006, th0 + 0.02, Math.min(th1 - 0.075, th0 + 0.08), 0.009, [0.6, 0.6, 0.6], GLOSS, 3, 1); }
  // grille, air intakes, bumpers
  const g1 = l0 - 0.012, big = K.tough || type === 'muscle';
  patch(trim, 0, g1, type === 'super' ? 0.5 : big ? 0.5 : 0.52, big ? lh1 - 0.02 : lh0 + 0.08, 0.004, BLACK, [0.5, 0.2]); if (type !== 'super') for (const k of big ? [0.2, 0.4, 0.6, 0.8] : [0.3, 0.55, 0.8]) { const a = big ? 0.5 : 0.52, b = big ? lh1 - 0.02 : lh0 + 0.08, h = mix(a, b, k); patch(trim, 0, g1 - 0.004, h - 0.008, h + 0.008, 0.012, big ? CHROME : [0.2, 0.2, 0.21], SHINY, 6, 1); }
  patch(trim, 0, 0.15, 0.1, type === 'super' || type === 'sports' ? 0.36 : 0.26, 0.004, BLACK, MATT); patch(trim, 0, 0.255, 0, 0.055, 0.012, PLASTIC, MATT, 14, 1); patch(trim, 0.16, 0.2, 0.14, 0.26, 0.005, BLACK, GLOSS, 4, 2); patch(trim, 0.745, 1, 0, 0.13, 0.006, PLASTIC, MATT, 14, 2);
  if (K.tough) { patch(trim, 0, 0.225, 0.12, 0.4, 0.03, type === 'pickup' ? CHROME : PLASTIC, type === 'pickup' ? [0.2, 1] : MATT, 14, 3); patch(trim, 0.775, 1, 0.1, 0.34, 0.03, type === 'pickup' ? CHROME : PLASTIC, type === 'pickup' ? [0.2, 1] : MATT, 14, 3); }
  // sills, door gaps, handles
  const sF = sOf(axles[0] - RA - 0.03), sR = sOf(axles[1] + RA + 0.03); patch(trim, sF, sR, 0, 0.1, 0.006, PLASTIC, MATT, 10, 2);
  const seam = (s0, s1, h0, h1) => patch(trim, s0, s1, h0, h1, 0.0015, BLACK, MATT, s1 - s0 > 0.03 ? 14 : 1, h1 - h0 > 0.05 ? 10 : 1), ds = 0.0011;
  K.doors.forEach((z, i) => { const s = sOf(z * (van || K.bed ? 1 : L / 4.7)), ok = low(z) === SILL; seam(s, s + ds, ok ? 0.13 : 0.62, 0.95); if (i) { const p = at(s - 0.03, 0.8, 0.016); for (const e of [-1, 1]) trim.box(0.022, 0.028, 0.15, K.tough ? PLASTIC : CHROME, e * p[0], p[1], p[2], K.tough ? MATT : SHINY); } }); if (K.doors.length > 1) seam(Math.max(sF, sOf(K.doors[0])), Math.min(sR, sOf(K.doors[K.doors.length - 1])), 0.125, 0.133);
  const strip = (c0, c1, sa, sb, n) => surface(steps(sa, sb, n).map((s) => [lid(s, c0, 0.003), lid(s, c1, 0.003)]), () => [trim, BLACK, MATT], [0, -9, 0]);
  const hs = sOf(cab[0] + 0.02), hn = sOf(f - 0.2); if (!sleek) for (const e of [-1, 1]) strip(e * 0.885, e * 0.893, hn, hs, 14); if (!K.bed && !van && type !== 'hatch') { const a = sOf(cab[3] - 0.02), b = sOf(r + 0.1); for (const e of [-1, 1]) strip(e * 0.84, e * 0.848, a, b, 8); }
  // wheel arches
  for (const a of axles) for (const sx of [1, -1]) {
    const X = (z, y, e) => body(sOf(z), Math.min(y, top(z) - 0.01), e, sx), A = steps(-0.12, Math.PI + 0.12, 26);
    surface([[0, 0.002], [0.004, 0.016], [0.045, 0.012], [0.055, 0.001]].map(([d, e]) => A.map((k) => X(a + (RA + d) * Math.cos(k), Math.max(SILL, WY + (RA + d) * Math.sin(k)), e))), () => [K.tough ? trim : paint, K.tough ? PLASTIC : ONE, MATT], [0, WY, a]);
    const xo = Wh - 0.05; surface([xo, xo - 0.2, xo - 0.42].map((x) => A.map((k) => [sx * x, Math.max(0.2, WY + RA * Math.sin(k)), a + RA * Math.cos(k)])), () => [trim, BLACK, [1, 0]]); trim.box(0.02, 0.55, RA * 2, BLACK, sx * (xo - 0.42), 0.5, a, [1, 0]);
  }
  trim.box(W * 0.64, 0.05, L * 0.9, BLACK, 0, SILL + 0.03, 0, [1, 0]);
  // mirrors, number plates, exhausts, aerial, wipers
  const mir = cabin(0.25, van ? 0.14 : 0.1); for (const e of [-1, 1]) { (K.tough ? trim : paint).ball(0.1, van ? 0.14 : 0.07, 0.065, K.tough ? PLASTIC : ONE, [e * (mir[0] + 0.15), mir[1] + 0.06, mir[2] - 0.04], MATT, 14, 10); trim.box(0.13, 0.03, 0.05, BLACK, e * (mir[0] + 0.05), mir[1] + 0.02, mir[2] - 0.02, MATT); trim.box(0.14, van ? 0.2 : 0.09, 0.012, CHROME, e * (mir[0] + 0.15), mir[1] + 0.06, mir[2] - 0.1, [0.03, 1]); }
  const pf = at(0, 0.36, K.tough ? 0.045 : 0.02), pr = at(1, K.tough ? 0.5 : 0.42, 0.02); trim.box(0.52, 0.115, 0.012, WHITE, 0, pf[1], pf[2], [0.5, 0]); trim.box(0.52, 0.115, 0.012, WHITE, 0, pr[1], pr[2], [0.5, 0]);
  for (let k = 0; k < 6; k++) for (const p of [pf, pr]) trim.box(0.035, 0.065, 0.016, [0.03, 0.04, 0.1], -0.17 + k * 0.068, p[1], p[2], [0.5, 0]);
  const ex = at(0.93, 0.05, 0)[2]; for (const e of T.style === 'sports' ? [-1, 1] : [1]) for (const d of type === 'super' ? [0, 0.1] : [0]) trim.add(new THREE.CylinderGeometry(0.042, 0.042, 0.16, 14, 1, true), CHROME, [0.2, 1], [e * W * (type === 'super' ? 0.12 : 0.3) + d * e, SILL + 0.05, ex - 0.02], [Math.PI / 2, 0, 0]);
  if (!van && !T.taxi && !T.police) paint.ball(0.018, 0.05, 0.07, ONE, [0, roof(0.9, 0)[1] + 0.02, roof(0.93, 0)[2]], MATT, 8, 6);
  for (const e of [-0.25, 0.4]) { const a = cabin(0.02, 0.06, 0.02), n = Math.atan2(cab[0] - cab[1], yr - yb); trim.box(0.5, 0.012, 0.018, BLACK, e, a[1] + 0.05, a[2] - 0.01, MATT, [-n * 0.4, 0, 0.12]); }
  if (K.wing) { const z = r + 0.2, y = K.deck + (type === 'super' ? 0.24 : 0.17); trim.add(new THREE.CapsuleGeometry(0.03, W * 0.8, 4, 10).scale(0.5, 1, 4), PLASTIC, [0.25, 0.1], [0, y, z], [0, 0, Math.PI / 2]); for (const e of [-1, 1]) trim.box(0.025, y - K.deck + 0.02, 0.14, PLASTIC, e * W * 0.3, (y + K.deck) / 2, z + 0.02, MATT); }
  if (K.lip) paint.add(new THREE.CapsuleGeometry(0.03, W * 0.72, 4, 8).scale(1, 1, 2), ONE, MATT, [0, K.tail + 0.075, r + 0.16], [0, 0, Math.PI / 2]);
  if (K.scoop === 2) patch(trim, sOf(-0.55), sOf(-0.95), 0.45, 0.8, 0.006, BLACK, MATT, 6, 4);
  // inside: seats, dashboard, steering wheel
  const seat = [W * 0.2, 0, van ? cab[1] - 0.35 : K.bed ? cab[1] - 0.15 : mix(cab[1], cab[2], 0.12)], leather = [0.05, 0.045, 0.042];
  for (const [e, z] of van || K.bed || T.style === 'sports' ? [[1, 0], [-1, 0]] : [[1, 0], [-1, 0], [1, -0.85], [-1, -0.85]]) { const h = Math.min(0.34, H - yb - 0.24); trim.add(new THREE.CapsuleGeometry(0.06, 0.32, 4, 10).scale(1, 1, 1), leather, [0.6, 0], [e * W * 0.2, yb + h * 0.75, seat[2] + z - 0.2], [0, 0, Math.PI / 2]); trim.box(0.44, h * 0.8, 0.12, leather, e * W * 0.2, yb + h * 0.36, seat[2] + z - 0.17, [0.6, 0], [-0.12, 0, 0]); trim.ball(0.12, 0.075, 0.05, leather, [e * W * 0.2, yb + h + 0.08, seat[2] + z - 0.23], [0.6, 0]); }
  const dz = mix(cab[0], cab[1], 0.25); trim.box(W * 0.74, 0.1, 0.3, [0.035, 0.035, 0.037], 0, yb + 0.07, dz - 0.12, MATT); trim.add(new THREE.TorusGeometry(0.17, 0.016, 8, 24), BLACK, MATT, [W * 0.2, yb + 0.13, dz - 0.34], [-0.4, 0, 0]);
  // paint schemes
  if (T.police) { const dark = T.color === 0x15181c; patch(trim, sF, sR, 0.52, 0.57, 0.006, dark ? [0.5, 0.5, 0.5] : [0.75, 0.6, 0.15], GLOSS, 14, 1); trim.box(W * 0.68, 0.05, 0.34, BLACK, 0, H + 0.02, van ? L * 0.25 : -L * 0.06, GLOSS); if (!van) for (const e of [-1, 1]) { const p = at(0.0, 0.5, 0.09); trim.box(0.05, 0.42, 0.05, BLACK, e * 0.32, p[1], p[2], MATT); } }
  if (T.taxi) for (let k = 0; k < 40; k++) for (const w of [0, 1]) if ((k + w) % 2) { const a = mix(sF, sR, k / 40); patch(trim, a, mix(sF, sR, (k + 1) / 40), 0.5 + w * 0.05, 0.55 + w * 0.05, 0.006, BLACK, GLOSS, 1, 1); }
  return { paint: paint.done(), trim: trim.done(), glass: glass.done(), head: head.done(), tail: tail.done(), seat: [seat[0], H - (van ? Math.max(0.55, H - 1.75) : 0.235), seat[2] - 0.05], wheel: [W * 0.2, yb + 0.13, dz - 0.34], yb };
}

// tyre with tread, a rim with double spokes, a brake disc
export function wheelModel(kind) {
  const w = new Shape(), tough = kind === 'tough', spokes = tough ? 6 : kind === 'sports' ? 10 : 5, rr = kind === 'sports' ? 0.262 : tough ? 0.21 : 0.24, turn = [0, 0, Math.PI / 2], alloy = tough ? [0.3, 0.31, 0.32] : kind === 'sports' ? [0.09, 0.09, 0.1] : [0.55, 0.56, 0.58], fin = [0.28, 0.9];
  const lathe = (pts, color, f, seg = 36) => w.add(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg), color, f, [0, 0, 0], turn);
  const side = [[rr, 0.105], [rr + 0.012, 0.122], [0.33, 0.132], [0.35, 0.122], [0.362, 0.1]], tread = [[0.363, 0.09], [0.363, 0.055], [0.352, 0.052], [0.352, 0.042], [0.365, 0.039], [0.365, 0.006], [0.354, 0.004]];
  const half = [...side, ...tread]; lathe([...half.map(([r, y]) => [r, -y]), ...half.reverse()], [0.018, 0.018, 0.019], RUBBER);
  lathe([[rr, -0.105], [rr - 0.02, -0.09], [rr - 0.03, 0], [rr - 0.02, 0.09], [rr, 0.105], [rr + 0.008, 0.115]], alloy, fin); lathe([[0.02, 0], [0.165, 0], [0.165, 0.02], [0.02, 0.02]], [0.35, 0.35, 0.36], [0.35, 1], 24);
  for (const e of [-1, 1]) {
    for (let k = 0; k < spokes; k++) for (const d of kind === 'sports' || tough ? [0] : [-0.13, 0.13]) { const a = (k / spokes) * Math.PI * 2 + d, l = rr - 0.045; w.box(0.022, tough ? 0.075 : 0.026, l, alloy, e * 0.088, -Math.sin(a) * (l / 2 + 0.03), Math.cos(a) * (l / 2 + 0.03), fin, [a, 0, 0]); }
    w.tube(0.05, 0.062, 0.035, alloy, [e * 0.09, 0, 0], [0, 0, (-e * Math.PI) / 2], fin, 16); for (let k = 0; k < 5; k++) { const a = (k / 5) * 6.283; w.tube(0.008, 0.008, 0.012, CHROME, [e * 0.108, Math.sin(a) * 0.036, Math.cos(a) * 0.036], turn, SHINY, 6); }
  }
  return w.done();
}
export const wheelKind = (T) => (T.style === 'sports' ? 'sports' : T.style === 'van' || T.style === 'pickup' ? 'tough' : 'road');
