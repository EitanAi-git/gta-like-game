// HUD: money, wanted stars, health/armor, weapon, clock, minimap with GPS, full map, messages and shop.
import { G, justOpened, markOpened } from './state.js';
import { renderMapImage } from './world.js';
import { gpsRoute } from './gps.js';
import { renderWorldMap } from './terrain.js';
import { TOWNS, REGIONS, HIGHWAYS, roadC, ROAD } from './land.js';
import { fmtMoney, fmtTime, clamp } from './util.js';
import { WEAPONS } from './combat.js';
import { releaseLock, requestLock } from './input.js';

const $ = (id) => document.getElementById(id);

// writing text makes the browser lay the page out again, so only write what changed
const text = (el, v) => { v = String(v); if (el.textContent !== v) el.textContent = v; };
export class HUD {
  constructor() {
    this.el = {
      hud: $('hud'), money: $('money'), stars: $('stars'), clock: $('clock'), weapon: $('weaponName'), ammo: $('ammo'),
      hp: $('hpBar'), armor: $('armorBar'), objective: $('objective'), timer: $('timer'), notify: $('notify'), prompt: $('prompt'),
      progress: $('progress'), progressFill: $('progressFill'), progressLabel: $('progressLabel'),
      speedo: $('speedo'), speed: $('speed'), carName: $('carName'), crosshair: $('crosshair'),
      big: $('bigMsg'), bigTitle: $('bigTitle'), bigSub: $('bigSub'), flash: $('damageFlash'), fps: $('fps'),
      bigMap: $('bigMap'), shop: $('shop'), shopItems: $('shopItems'), reload: $('reloadTxt'), career: $('career'), net: $('netInfo'),
    };
    this.mm = $('minimap').getContext('2d');
    this.map = renderMapImage(2048);
    this.wmap = renderWorldMap(2560); // the whole island (low detail); the city map is drawn on top
    this.moneyShown = 0; this.bigT = 0; this.flashA = 0; this.gpsT = 0; this.route = null;
    this.starEls = [];
    for (let i = 0; i < 5; i++) { const s = document.createElement('span'); s.textContent = '★'; this.el.stars.appendChild(s); this.starEls.push(s); }
    const bm = $('bigMapCanvas');
    this.mapView = { zoom: 1, cx: 0, cz: 0, legend: !G.touch };
    const ptrs = new Map(); let moved = 0, pinch0 = 0, zoom0 = 1;
    const toWorld = (clientX, clientY) => {
      const r = bm.getBoundingClientRect(), V = this.mapView, f = this.mapF();
      return { x: V.cx + (clientX - r.left - r.width / 2) / f, z: V.cz + (clientY - r.top - r.height / 2) / f };
    };
    bm.addEventListener('pointerdown', (e) => {
      try { bm.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0;
      if (ptrs.size === 2) { const [p1, p2] = [...ptrs.values()]; pinch0 = Math.hypot(p1.x - p2.x, p1.y - p2.y); zoom0 = this.mapView.zoom; }
      e.preventDefault();
    });
    bm.addEventListener('pointermove', (e) => {
      const p = ptrs.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (ptrs.size === 2) { const [p1, p2] = [...ptrs.values()]; this.setZoom(zoom0 * Math.hypot(p1.x - p2.x, p1.y - p2.y) / (pinch0 || 1)); }
      else { const f = this.mapF(); this.mapView.cx -= dx / f; this.mapView.cz -= dy / f; this.clampView(); }
      this.drawBigMap();
    });
    const up = (e) => {
      if (!ptrs.has(e.pointerId)) return;
      if (justOpened()) { ptrs.delete(e.pointerId); return; }
      const single = ptrs.size === 1; ptrs.delete(e.pointerId);
      if (single && moved < 10) { // a tap / click
        if (e.button === 2) G.waypoint = null;
        else { const w = toWorld(e.clientX, e.clientY); G.waypoint = { x: w.x, z: w.z }; }
        this.gpsT = 0; this.update(0); this.drawBigMap();
      }
    };
    bm.addEventListener('pointerup', up); bm.addEventListener('pointercancel', (e) => ptrs.delete(e.pointerId));
    bm.addEventListener('wheel', (e) => { e.preventDefault(); this.setZoom(this.mapView.zoom * (e.deltaY < 0 ? 1.25 : 0.8)); this.drawBigMap(); }, { passive: false });
    bm.addEventListener('contextmenu', (e) => e.preventDefault());
    $('mapZoomIn').onclick = () => { if (justOpened()) return; this.setZoom(this.mapView.zoom * 1.5); this.drawBigMap(); };
    $('mapZoomOut').onclick = () => { if (justOpened()) return; this.setZoom(this.mapView.zoom / 1.5); this.drawBigMap(); };
    $('mapCenter').onclick = () => { if (justOpened()) return; const pp = G.player.worldPos(); this.mapView.cx = pp.x; this.mapView.cz = pp.z; this.clampView(); this.drawBigMap(); };
    $('mapLegend').onclick = () => { if (justOpened()) return; this.mapView.legend = !this.mapView.legend; this.drawBigMap(); };
    $('shopClose').addEventListener('click', () => { if (!justOpened()) this.closeMenu(); });
  }
  show(v) { this.el.hud.classList.toggle('hidden', !v); }
  objective(t) { this.el.objective.textContent = t || ''; this.el.objective.style.display = t ? 'block' : 'none'; }
  timer(s) { if (s === null) { this.el.timer.style.display = 'none'; return; } this.el.timer.style.display = 'block'; this.el.timer.textContent = fmtTime(s); this.el.timer.classList.toggle('low', s < 15); }
  notify(text, color = '#fff') {
    const d = document.createElement('div'); d.className = 'note'; d.textContent = text; d.style.color = color;
    this.el.notify.appendChild(d);
    setTimeout(() => d.classList.add('out'), 2600);
    setTimeout(() => d.remove(), 3200);
    while (this.el.notify.children.length > 5) this.el.notify.firstChild.remove();
  }
  bigMessage(title, sub, color = '#fff', dur = 3, wide = false) {
    this.el.bigTitle.textContent = title; this.el.bigTitle.style.color = color;
    this.el.bigSub.textContent = sub || ''; this.el.big.classList.toggle('wide', wide);
    this.el.big.classList.add('on'); this.bigT = dur;
  }
  showCarName(n) { this.el.carName.textContent = n; this.el.carName.classList.remove('fade'); void this.el.carName.offsetWidth; this.el.carName.classList.add('fade'); }
  damageFlash(k) { this.flashA = Math.min(0.7, this.flashA + k * 0.6); }

  // Generic shop / interaction menu. build() returns { title, subtitle, color, items:[{label, desc, price, action, disabled, button}] }
  openMenu(build) {
    if (!this.menuBuild) markOpened();
    this.menuBuild = build;
    G.uiOpen = true; releaseLock();
    this.el.shop.classList.remove('hidden');
    this.renderMenu();
  }
  closeMenu() { if (!this.menuBuild) return; this.menuBuild = null; G.uiOpen = false; this.el.shop.classList.add('hidden'); requestLock(); }
  closeShop() { this.closeMenu(); }
  renderMenu() {
    if (!this.menuBuild) return;
    const P = G.player, box = this.el.shopItems, m = this.menuBuild();
    $('shopTitle').textContent = m.title; $('shopTitle').style.color = m.color || '#ff5a1f';
    $('shopSub').textContent = m.subtitle || '';
    $('shopCash').textContent = fmtMoney(P.money);
    const panel = box.closest('.panel'), top = this.menuTitle === m.title ? panel.scrollTop : 0; this.menuTitle = m.title; // keep your place in long menus
    box.innerHTML = '';
    for (const it of m.items) {
      const row = document.createElement('div'); row.className = 'shopRow';
      const price = it.price ?? null, can = !it.disabled && (price === null || P.money >= price);
      const btn = it.button || (price === null ? 'SELECT' : price === 0 ? 'FREE' : fmtMoney(price));
      row.innerHTML = `<div><b></b><small></small></div><button ${can ? '' : 'disabled'}>${btn}</button>`;
      row.querySelector('b').textContent = it.label; row.querySelector('small').textContent = it.desc || '';
      row.querySelector('button').addEventListener('click', () => {
        if (justOpened()) return;
        if (!this.menuBuild || it.disabled) return;
        if (price) { if (P.money < price) return; P.addMoney(-price); G.audio && G.audio.cash(); }
        it.action && it.action();
        this.renderMenu();
      });
      box.appendChild(row);
    }
    panel.scrollTop = top;
  }
  openMap(on) {
    this.el.bigMap.classList.toggle('hidden', !on);
    if (on) {
      const pp = G.player.worldPos(), V = this.mapView;
      V.zoom = G.touch ? 20 : 10; V.cx = pp.x; V.cz = pp.z; this.clampView();
      this.drawBigMap();
    }
  }
  // pixels per world metre on the big map
  mapF() { const M = this.wmap; return (this.mapSize || 600) / (M.canvas.width / M.scale) * this.mapView.zoom; }
  setZoom(z) { this.mapView.zoom = clamp(z, 1, 70); this.clampView(); }
  clampView() {
    const V = this.mapView, M = this.wmap, half = M.canvas.width / M.scale / 2, vis = (this.mapSize || 600) / this.mapF() / 2;
    const lim = Math.max(0, half - vis);
    V.cx = clamp(V.cx, -lim, lim); V.cz = clamp(V.cz, -lim, lim);
  }

  update(dt) {
    const P = G.player, el = this.el;
    // money counter animates toward the real value
    const diff = P.money - this.moneyShown;
    this.moneyShown = Math.abs(diff) < 1 ? P.money : this.moneyShown + diff * Math.min(1, dt * 6);
    text(el.money, fmtMoney(this.moneyShown));
    // stars
    const W = G.wanted, blink = (W.stars > 0 && !W.seen) || W.flashT > 0;
    const on = !blink || Math.sin(G.time * 12) > -0.2;
    this.starEls.forEach((s, i) => { const c = i < W.stars ? (on ? 'on' : 'on dim') : ''; if (s.className !== c) s.className = c; });
    el.stars.classList.toggle('visible', W.stars > 0);
    if (G.careers) { text(el.career, G.careers.label()); el.career.style.color = G.careers.labelColor(); }
    const N = G.net, ms = N && N.ping(); text(el.net, N ? `BETA · ${N.count} PLAYERS${ms === null ? '' : ` · ${ms} ms`}` : G.roomCode ? `BETA · CODE ${G.roomCode}` : '');
    // bars
    el.hp.style.width = clamp(P.health, 0, 100) + '%';
    el.hp.classList.toggle('low', P.health < 30);
    el.armor.style.width = clamp(P.armor, 0, 100) + '%';
    el.armor.parentElement.style.opacity = P.armor > 0 ? 1 : 0.35;
    // weapon
    const w = WEAPONS[P.cur], inv = P.inv[P.cur];
    text(el.weapon, w.name);
    text(el.ammo, w.melee ? '' : w.infinite ? '∞' : w.noReload ? `${inv.ammo}%` : `${inv.clip} / ${inv.ammo}`);
    el.reload.style.display = P.reloadT > 0 ? 'block' : 'none';
    // clock
    const h = Math.floor(G.tod), m = Math.floor((G.tod - h) * 60);
    text(el.clock, String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0'));
    // speedometer
    if (P.vehicle) { el.speedo.style.display = 'block'; text(el.speed, Math.round(P.vehicle.absSpeed * 3.6)); }
    else el.speedo.style.display = 'none';
    // crosshair
    el.crosshair.style.display = !P.vehicle && !P.dead && (P.cur !== 'fists') && (G.cam.aim > 0.3 || G.time - P.lastShot < 0.6) ? 'block' : (P.vehicle && P.cur !== 'fists' && G.time - P.lastShot < 0.6 ? 'block' : 'none');
    // prompt & progress
    text(el.prompt, G.prompt || ''); el.prompt.style.display = G.prompt ? 'block' : 'none';
    if (G.hold) { el.progress.style.display = 'block'; el.progressFill.style.width = clamp(G.hold.t, 0, 1) * 100 + '%'; text(el.progressLabel, G.hold.label); }
    else el.progress.style.display = 'none';
    // big message
    if (this.bigT > 0) { this.bigT -= dt; if (this.bigT <= 0) el.big.classList.remove('on'); }
    // damage flash
    this.flashA = Math.max(0, this.flashA - dt * 1.2);
    el.flash.style.opacity = this.flashA + (P.health < 25 && !P.dead ? 0.15 + Math.sin(G.time * 5) * 0.08 : 0);
    // gps route
    this.gpsT -= dt;
    const tgt = G.gps ? G.gps.pos : G.waypoint;
    if (this.gpsT <= 0) {
      this.gpsT = 0.5;
      if (tgt) {
        const pp = P.worldPos(), path = gpsRoute(pp, tgt);
        this.route = path;
      } else this.route = null;
    }
    if (G.waypoint && Math.hypot(G.waypoint.x - P.worldPos().x, G.waypoint.z - P.worldPos().z) < 12) { G.waypoint = null; this.route = null; }
    this.drawMinimap();
  }

  blips() {
    const out = [];
    for (const m of G.markers) if (m.visible && m.blip) out.push({ x: m.pos.x, z: m.pos.z, color: '#' + m.color.toString(16).padStart(6, '0'), icon: m.icon, edge: m.icon === '!' || m.icon === 'M' });
    if (G.missions && G.missions.extraBlip) out.push({ x: G.missions.extraBlip.x, z: G.missions.extraBlip.z, color: '#2a7fa8', icon: '' });
    const flash = Math.sin(G.time * 10) > 0;
    for (const v of G.vehicles) if (v.isPolice && v.driver === 'cop' && v.siren) out.push({ x: v.pos.x, z: v.pos.z, color: flash ? '#ff3030' : '#3060ff', dot: 4 });
    for (const p of G.peds) {
      if (p.dead) continue;
      if (p.isCop && G.wanted.stars > 0) out.push({ x: p.pos.x, z: p.pos.z, color: flash ? '#3060ff' : '#ff3030', dot: 2.5 });
      else if (p.aggro && (p.kind === 'gang' || p.kind === 'guard')) out.push({ x: p.pos.x, z: p.pos.z, color: '#ff4040', dot: 2.5 });
    }
    if (G.heli && !G.heli.dead) out.push({ x: G.heli.pos.x, z: G.heli.pos.z, color: flash ? '#ff3030' : '#3060ff', dot: 5 });
    if (G.waypoint) out.push({ x: G.waypoint.x, z: G.waypoint.z, color: '#d040ff', icon: 'W', edge: true });
    if (G.net) out.push(...G.net.blips());
    const poi = G.world.poi;
    for (const h of poi.hospitals) out.push({ x: h.pos.x, z: h.pos.z, color: '#ff5050', icon: '+' });
    out.push({ x: poi.garage.x, z: poi.garage.z, color: '#cccccc', icon: 'L' });
    for (const v of G.vehicles) if (v.owned && v.driver !== 'player' && !v.dead) out.push({ x: v.pos.x, z: v.pos.z, color: '#7fd3ff', dot: 3.5 });
    return out;
  }

  // Draw the island + city maps so that world point (cx,cz) lands on the canvas origin, f pixels per metre.
  // half = half-size of the visible area in canvas pixels: only that part of each image is drawn (much faster).
  paintMap(ctx, cx, cz, f, half) {
    const span = half / f;
    for (const L of [this.wmap, this.map]) {
      const W = L.canvas.width, S = L.scale;
      const sx0 = clamp(Math.floor((cx - span + L.offset) * S), 0, W), sx1 = clamp(Math.ceil((cx + span + L.offset) * S), 0, W);
      const sz0 = clamp(Math.floor((cz - span + L.offset) * S), 0, W), sz1 = clamp(Math.ceil((cz + span + L.offset) * S), 0, W);
      if (sx1 - sx0 < 1 || sz1 - sz0 < 1) continue;
      ctx.imageSmoothingEnabled = L === this.wmap || f < 1.1;
      ctx.drawImage(L.canvas, sx0, sz0, sx1 - sx0, sz1 - sz0, (sx0 / S - L.offset - cx) * f, (sz0 / S - L.offset - cz) * f, ((sx1 - sx0) / S) * f, ((sz1 - sz0) / S) * f);
    }
    ctx.imageSmoothingEnabled = true;
    if (f < 0.15) return;
    // crisp roads outside the city (the island image is low resolution)
    ctx.strokeStyle = '#55585d'; ctx.lineWidth = ROAD * f * 0.9; ctx.lineCap = 'square'; ctx.beginPath();
    const L = (x0, z0, x1, z1) => {
      if (Math.max(x0, x1) < cx - span - 20 || Math.min(x0, x1) > cx + span + 20 || Math.max(z0, z1) < cz - span - 20 || Math.min(z0, z1) > cz + span + 20) return;
      ctx.moveTo((x0 - cx) * f, (z0 - cz) * f); ctx.lineTo((x1 - cx) * f, (z1 - cz) * f);
    };
    for (const [ax, k, a, b] of HIGHWAYS) ax === 'h' ? L(roadC(a), roadC(k), roadC(b), roadC(k)) : L(roadC(k), roadC(a), roadC(k), roadC(b));
    for (const t of TOWNS) {
      for (let i = t.r[0]; i <= t.r[2]; i++) L(roadC(i), t.z0, roadC(i), t.z1);
      for (let j = t.r[1]; j <= t.r[3]; j++) L(t.x0, roadC(j), t.x1, roadC(j));
    }
    ctx.stroke();
  }

  drawMinimap() {
    const ctx = this.mm, S = 220, R = S / 2, P = G.player, pp = P.worldPos(), M = this.map;
    const speed = P.vehicle ? P.vehicle.absSpeed : 0;
    const scale = 1.05 - Math.min(0.5, speed / 80);
    const yaw = G.cam.yaw, rot = -Math.PI / 2 - Math.atan2(Math.cos(yaw), Math.sin(yaw));
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath(); ctx.arc(R, R, R - 3, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#2a5d7c'; ctx.fillRect(0, 0, S, S);
    ctx.translate(R, R); ctx.rotate(rot);
    this.paintMap(ctx, pp.x, pp.z, scale, R * 1.45);
    // GPS route
    if (this.route) {
      ctx.strokeStyle = G.gps ? '#ffd23f' : '#d040ff'; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.globalAlpha = 0.85;
      ctx.beginPath();
      this.route.forEach((p, i) => { const x = (p.x - pp.x) * scale, y = (p.z - pp.z) * scale; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.stroke(); ctx.globalAlpha = 1;
    }
    // wanted search area
    const W = G.wanted;
    if (W.stars > 0 && !W.seen) {
      ctx.strokeStyle = Math.sin(G.time * 8) > 0 ? 'rgba(255,60,60,0.8)' : 'rgba(60,100,255,0.8)'; ctx.lineWidth = 2;
      ctx.fillStyle = 'rgba(255,60,60,0.08)';
      ctx.beginPath(); ctx.arc((W.lastSeen.x - pp.x) * scale, (W.lastSeen.z - pp.z) * scale, W.searchRadius * scale, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
    // blips (upright)
    const cr = Math.cos(rot), sr = Math.sin(rot);
    const place = (x, z, edge) => {
      let rx = (x - pp.x) * scale, rz = (z - pp.z) * scale;
      let sx = rx * cr - rz * sr, sy = rx * sr + rz * cr;
      const d = Math.hypot(sx, sy), max = R - 12;
      if (d > max) { if (!edge) return null; sx = (sx / d) * max; sy = (sy / d) * max; }
      return [R + sx, R + sy];
    };
    for (const b of this.blips()) {
      const p = place(b.x, b.z, b.edge); if (!p) continue;
      if (b.dot) { ctx.fillStyle = b.color; ctx.beginPath(); ctx.arc(p[0], p[1], b.dot, 0, 7); ctx.fill(); continue; }
      ctx.fillStyle = b.color; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(p[0], p[1], 7, 0, 7); ctx.fill(); ctx.stroke();
      if (b.icon) { ctx.fillStyle = '#111'; ctx.font = 'bold 10px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(b.icon, p[0], p[1] + 0.5); }
    }
    // north indicator
    const n = place(pp.x, pp.z - 1000, true);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('N', n[0], n[1]);
    // player arrow
    const ang = Math.atan2(Math.cos(P.h), Math.sin(P.h)) + rot;
    ctx.save(); ctx.translate(R, R); ctx.rotate(ang);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-6, 6); ctx.lineTo(-3, 0); ctx.lineTo(-6, -6); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(R, R, R - 3, 0, 7); ctx.stroke();
  }

  drawBigMap() {
    const c = $('bigMapCanvas'), M = this.map, V = this.mapView;
    // fit the screen, leaving room for the buttons underneath
    const size = Math.max(200, Math.floor(Math.min(innerWidth * 0.96, innerHeight - (G.touch ? 70 : 110))));
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (this.mapSize !== size || c.width !== Math.round(size * dpr)) { c.width = c.height = Math.round(size * dpr); c.style.width = c.style.height = size + 'px'; }
    this.mapSize = size; this.clampView();
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#2a5d7c'; ctx.fillRect(0, 0, size, size);
    const f = this.mapF();
    ctx.save(); ctx.translate(size / 2, size / 2); this.paintMap(ctx, V.cx, V.cz, f, size / 2 + 2); ctx.restore();
    const tx = (x) => size / 2 + (x - V.cx) * f, tz = (z) => size / 2 + (z - V.cz) * f;
    // place names
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const label = (t, x, z, px, c) => {
      const X = tx(x), Y = tz(z); if (X < -80 || Y < -20 || X > size + 80 || Y > size + 20) return;
      ctx.font = `bold ${px}px Arial`; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.strokeText(t, X, Y); ctx.fillStyle = c; ctx.fillText(t, X, Y);
    };
    if (f < 0.9) for (const r of REGIONS) label(r.name, r.x, r.z, 13, '#f2ecd8');
    for (const t of TOWNS) label(t.name, t.cx, t.z0 - 28, 12, '#ffffff');
    if (f < 0.5) label('Harbor City', 0, 0, 14, '#ffd23f');
    if (this.route) {
      ctx.strokeStyle = G.gps ? '#ffd23f' : '#d040ff'; ctx.lineWidth = clamp(2 + f * 3, 2.5, 7); ctx.lineJoin = 'round'; ctx.beginPath();
      this.route.forEach((p, i) => (i ? ctx.lineTo(tx(p.x), tz(p.z)) : ctx.moveTo(tx(p.x), tz(p.z)))); ctx.stroke();
    }
    const r = clamp(6 + f * 6, 6, 13);
    for (const b of this.blips()) {
      const x = tx(b.x), y = tz(b.z);
      if (x < -20 || y < -20 || x > size + 20 || y > size + 20) continue;
      ctx.fillStyle = b.color;
      if (b.dot) { ctx.beginPath(); ctx.arc(x, y, clamp(2.5 + f * 2, 2.5, 6), 0, 7); ctx.fill(); continue; }
      ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#111'; ctx.font = `bold ${Math.round(r * 1.2)}px Arial`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(b.icon || '', x, y + 0.5);
    }
    const P = G.player, pp = P.worldPos();
    ctx.save(); ctx.translate(tx(pp.x), tz(pp.z)); ctx.rotate(Math.atan2(Math.cos(P.h), Math.sin(P.h)));
    const a = clamp(7 + f * 5, 7, 15);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(a * 1.4, 0); ctx.lineTo(-a, a); ctx.lineTo(-a * 0.4, 0); ctx.lineTo(-a, -a); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    // north marker
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(size - 34, 8, 26, 26); ctx.fillStyle = '#fff'; ctx.font = 'bold 15px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('N', size - 21, 21.5);
    if (!V.legend) return;
    const items = [['#ffd23f', 'M', 'Mission'], ['#ff4040', '$', 'Store robbery'], ['#ff4040', 'B', 'Bank vault'], ['#40ff80', 'G', 'Gun shop'], ['#40ff80', 'T', 'Tools & Sports'], ['#40c0ff', 'S', 'Paint & Spray'],
      ['#ff5050', '+', 'Hospital'], ['#4f8cff', 'P', 'Police (join)'], ['#3ccf6a', 'X', 'Gang hangout'], ['#7fd3ff', 'D', 'Car dealer'], ['#ff7ac8', 'C', 'Clothes'], ['#ffa040', 'F', 'Food & delivery'], ['#7fd3ff', 'A', 'Boats'], ['#ffb060', '~', 'Ferry'], ['#7dff8a', 'H', 'Property / home'], ['#cccccc', 'L', 'Lockup'], ['#ff4040', 'J', 'Diamond Exchange'], ['#ffd23f', '7', 'Casino'], ['#ff9a2a', 'R', 'Street races'], ['#7dff8a', '$', 'Business']];
    // two compact columns that fit the map size
    const colW = Math.min(size * 0.48, 190), rowH = clamp(Math.floor((size - 24) / Math.ceil(items.length / 2)), 12, 18);
    ctx.fillStyle = 'rgba(0,0,0,0.72)'; ctx.fillRect(6, 6, colW * 2 + 8, rowH * Math.ceil(items.length / 2) + 10);
    // shrink the font until the longest label fits its column
    let fs = rowH - 4; ctx.font = `${fs}px Arial`;
    while (fs > 8 && ctx.measureText('Diamond Exchange').width > colW - rowH - 10) { fs--; ctx.font = `${fs}px Arial`; }
    items.forEach(([c2, ic, t], i) => {
      const col = i % 2, row = Math.floor(i / 2), x = 16 + col * colW, y = 13 + row * rowH + rowH / 2 - 2;
      ctx.fillStyle = c2; ctx.beginPath(); ctx.arc(x, y, rowH / 2 - 2, 0, 7); ctx.fill();
      ctx.fillStyle = '#111'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(ic, x, y + 0.5);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(t, x + rowH / 2 + 3, y);
    });
  }
}
