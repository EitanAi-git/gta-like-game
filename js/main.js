// Entry point: renderer setup, menus, save/load, death/arrest handling and the main loop.
import * as THREE from 'three';
import { VERSION, G, justOpened, markOpened } from './state.js';
import { initInput, endFrame, keyPressed, requestLock, releaseLock, mouse, analog } from './input.js';
import { buildWorld, randomLaneSpot, groundHeight, updateWorld } from './world.js';
import { updateInteriors } from './interiors.js';
import { manageBoats, updateSea } from './boats.js';
import { updateSeaPlaces } from './islands.js';
import { Crimes } from './crime.js';
import { updateCulling } from './culling.js';
import { updateShadowCull } from './shadowcull.js';
import { initTreeShadows, stepTreeShadows } from './treeshadows.js';
import { Sky } from './sky.js';
import { Particles } from './particles.js';
import { initCombat, updateCombat } from './combat.js';
import { Player, updateCamera } from './player.js';
import { Vehicle, updateVehicles, manageTraffic, spawnTraffic, manageParked } from './vehicle.js';
import { updatePeds, spawnPed } from './peds.js';
import { Wanted } from './police.js';
import { Missions } from './missions.js';
import { Careers } from './careers.js';
import { Hustles } from './hustles.js';
import { initTouch, isTouch, updateTouch, openEditor, isIOS, isStandalone } from './touch.js';
import { updatePickups } from './pickups.js';
import { HUD } from './hud.js';
import { GameAudio } from './audio.js';
import { fmtMoney, pick } from './util.js';
import { initNetUI } from './netui.js';
import { account, initAccountUI } from './account.js';
import { ultra, CFG as ULTRA } from './ultra.js';

const SAVE_KEY = 'harborCityHustle_v2';
const DAY_SECONDS = 16 * 60; // one in-game day lasts 16 real minutes
const $ = (id) => document.getElementById(id);

function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY)) || null, b = s && s.god && s.god.on && s.god.before;
    // saved with the old god mode on: go back to what the player really owned
    if (b) Object.assign(s, { money: b.money, inv: b.inv, cur: b.cur, ownedCars: b.owned, props: b.props, biz: b.biz });
    return s;
  } catch (e) { return null; }
}
function writeSave() {
  try {
    const P = G.player;
    localStorage.setItem(SAVE_KEY, JSON.stringify({ money: Math.floor(P.money), missionIndex: G.missions.index, inv: P.inv, cur: P.cur, tod: G.tod, quality: G.quality === 'ultra' ? 'high' : G.quality, settings: G.settings, look: G.careers.civLook ? null : P.look, ...G.careers.serialize(), ...G.hustles.serialize() }));
    account.changed();
  } catch (e) { /* storage unavailable */ }
}
G.save = writeSave;

// ---------- renderer ----------
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
G.maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.1, 900);
G.renderer = renderer; G.scene = scene; G.camera = camera;

G.touch = isTouch;
const saved = loadSave();
if (G.touch && !(saved && saved.quality)) G.quality = 'low';
if (saved) { if (saved.quality) G.quality = saved.quality; if (saved.settings) Object.assign(G.settings, saved.settings); }
// Ultra is remembered per device, so an account's save can't switch it on for a phone
const ULTRA_KEY = 'hch_ultra';
const keepUltra = (on) => { try { if (on) localStorage.setItem(ULTRA_KEY, '1'); else localStorage.removeItem(ULTRA_KEY); } catch (e) { /* storage unavailable */ } };
try { if (localStorage.getItem(ULTRA_KEY)) G.quality = 'ultra'; } catch (e) { /* storage unavailable */ }
canvas.addEventListener('webglcontextlost', () => keepUltra(false)); // too much for this device: start normally next time

let resScale = 1;
function basePR() { return G.quality === 'high' || G.quality === 'ultra' ? Math.min(devicePixelRatio, 1.5) : G.quality === 'medium' ? Math.min(devicePixelRatio, 1) : 0.75; }
let lastW = 0, lastH = 0;
function resize() {
  const w = innerWidth, h = innerHeight;
  lastW = w; lastH = h;
  renderer.setPixelRatio(basePR() * resScale);
  renderer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  if (G.particles) G.particles.resize(h * renderer.getPixelRatio(), camera.fov);
  ultra.resize();
  if (G.onResize) G.onResize();
}
addEventListener('resize', resize);
// phones (iPhone especially) can report the old size right after rotating: check again a few times
addEventListener('orientationchange', () => { for (const t of [60, 250, 600, 1200]) setTimeout(resize, t); });
if (window.visualViewport) visualViewport.addEventListener('resize', resize);

function applyQuality(q) {
  if (q === 'ultra' && !ultra.supported()) q = 'high';
  G.quality = q; resScale = 1; ultra.enable(q === 'ultra');
  if (G.sky) G.sky.setQuality(q);
  camera.far = q === 'ultra' ? ULTRA.far : q === 'low' ? 430 : q === 'medium' ? 540 : 680; camera.updateProjectionMatrix();
  resize();
}

// Ultra has its own way to draw a frame (js/ultra.js)
function draw(dt) { stepTreeShadows(); updateShadowCull(); if (ultra.on) ultra.render(dt); else renderer.render(scene, camera); }

// ---------- build the game ----------
initInput(canvas);
try { initTouch(); } catch (e) { console.error('touch controls failed to start', e); } // never block the game
const sky = new Sky(scene, renderer); G.sky = sky; initTreeShadows(renderer, sky.sun);
buildWorld(scene);
G.particles = new Particles(scene);
initCombat(scene);
const poi = G.world.poi;
const player = new Player(poi.safehouse.x, poi.safehouse.z + 3);
G.player = player;
player.h = Math.PI; G.cam.yaw = Math.PI;
if (saved) {
  player.money = saved.money ?? 500;
  if (saved.inv) for (const k in saved.inv) if (player.inv[k]) Object.assign(player.inv[k], saved.inv[k]);
  if (saved.look) player.setLook(saved.look); else if (saved.civLook) player.setLook(saved.civLook);
  if (saved.cur && player.inv[saved.cur]?.owned) player.cur = saved.cur;
  if (typeof saved.tod === 'number') G.tod = saved.tod;
}
G.wanted = new Wanted();
G.hud = new HUD();
G.audio = new GameAudio();
G.audio.setVolume(G.settings.volume);
G.missions = new Missions(saved || {});
G.careers = new Careers(saved || {});
G.hustles = new Hustles(saved || {});
G.crimes = new Crimes();

// a ride right outside the safehouse
// (the starter car is an owned car, spawned by Careers so it can be summoned later)
// initial traffic & pedestrians
for (let i = 0; i < 16; i++) { const s = randomLaneSpot(player.pos.x, player.pos.z, 25, 200); if (s && !G.vehicles.some((v) => v.pos.distanceTo(new THREE.Vector3(s.x, 0, s.z)) < 12)) spawnTraffic(s); }
for (let i = 0; i < 25; i++) {
  const x = player.pos.x + (Math.random() - 0.5) * 160, z = player.pos.z + (Math.random() - 0.5) * 160;
  if (groundHeight(x, z) > 0) { const p = spawnPed('civ', x, z); if (p.pos.distanceTo(player.pos) < 4) p.remove(); }
}
applyQuality(G.quality);
// headlights of the player's car (one persistent spotlight: no shader recompiles)
const headlight = new THREE.SpotLight(0xfff1d6, 0, 55, 0.5, 0.75, 1.3);
scene.add(headlight, headlight.target);
function updateHeadlight() {
  const v = player.vehicle;
  if (!v || G.night < 0.15 || v.dead) { headlight.intensity = 0; return; }
  const fx = Math.sin(v.h), fz = Math.cos(v.h);
  headlight.position.set(v.pos.x + fx * v.T.len * 0.5, v.pos.y + 0.8, v.pos.z + fz * v.T.len * 0.5);
  headlight.target.position.set(v.pos.x + fx * 25, 0, v.pos.z + fz * 25);
  headlight.target.updateMatrixWorld();
  headlight.intensity = 70 * G.night;
}

// ---------- menus ----------
const menu = $('menu'), pause = $('pause');
function setupSettings(root) {
  const q = root.querySelector('.q-quality'), s = root.querySelector('.q-sens'), inv = root.querySelector('.q-invert'), vol = root.querySelector('.q-vol'), fps = root.querySelector('.q-fps');
  q.value = G.quality; s.value = G.settings.sens; inv.checked = G.settings.invertY; vol.value = G.settings.volume; fps.checked = !!G.settings.fps;
  const bl = root.querySelector('.q-blur'); bl.checked = G.settings.blur !== false; bl.onchange = () => { G.settings.blur = bl.checked; };
  q.onchange = () => {
    applyQuality(q.value); if (q.value === 'ultra' && G.quality !== 'ultra') G.hud.notify('Ultra doesn\'t work on this device', '#ffb070');
    keepUltra(G.quality === 'ultra'); showQuality(); writeSave();
  };
  s.oninput = () => { G.settings.sens = +s.value; };
  inv.onchange = () => { G.settings.invertY = inv.checked; };
  vol.oninput = () => { G.settings.volume = +vol.value; G.audio.setVolume(+vol.value); };
  const df = root.querySelector('.q-diff');
  if (df) { df.value = G.settings.difficulty || 'medium'; df.onchange = () => { G.settings.difficulty = df.value; for (const o of document.querySelectorAll('.q-diff')) o.value = df.value; writeSave(); }; }
  const st = root.querySelector('.q-steer');
  if (st) { st.value = G.settings.touchSteer || 'camera'; st.onchange = () => { G.settings.touchSteer = st.value; }; }
  fps.onchange = () => { G.settings.fps = fps.checked; $('fps').style.display = fps.checked ? 'block' : 'none'; };
}
function showQuality() { for (const o of document.querySelectorAll('.q-quality')) o.value = G.quality; for (const o of document.querySelectorAll('.ultraOnly')) o.classList.toggle('hidden', G.quality !== 'ultra'); }
setupSettings(menu); setupSettings(pause); showQuality();
for (const el of document.querySelectorAll('.version')) el.textContent = `Version ${VERSION}`;
$('fps').style.display = G.settings.fps ? 'block' : 'none';
$('btnPlay').textContent = saved ? 'CONTINUE' : 'PLAY';
$('btnNew').style.display = saved ? 'inline-block' : 'none';
$('missionProgress').textContent = saved ? `Missions completed: ${Math.min(saved.missionIndex || 0, G.missions.missionCount)} / ${G.missions.missionCount} · ${fmtMoney(saved.money || 0)}` : '';
function startGame(quiet = false) { // quiet: a multiplayer game starts behind its menu
  G.audio.init();
  if (quiet !== true) goFullscreen();
  menu.classList.add('hidden');
  G.hud.show(true);
  G.started = true; G.paused = quiet === true;
  if (quiet !== true) requestLock();
  if (!G.missions.index && !G.missions.active) {
    setTimeout(() => G.hud.bigMessage('HARBOR CITY', 'Walk into the yellow marker at the Den to start your first job.', '#ffd23f', 5, true), 400);
  }
}
function goFullscreen() {
  if (G.touch && !isStandalone()) {
    // Android & iPad: real fullscreen + landscape lock. iPhone Safari has no fullscreen API for pages
    // (Add to Home Screen gives a fullscreen app instead - see the tip shown on the menu).
    const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
    try {
      const r = req && req.call(el, { navigationUI: 'hide' });
      const lock = () => { try { const o = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'); if (o && o.catch) o.catch(() => {}); } catch (e) { /* not supported */ } };
      if (r && r.then) r.then(lock).catch(() => {}); else lock();
    } catch (e) { /* not allowed */ }
  }
}
$('btnPlay').onclick = startGame;
$('btnNew').onclick = () => { try { localStorage.removeItem(SAVE_KEY); account.changed(); } catch (e) { /* ignore */ } location.reload(); };
let resumedAt = 0;
function setPaused(p) {
  if (!G.started) return;
  if (p && !G.paused) markOpened();
  if (!p) resumedAt = performance.now();
  G.paused = p;
  pause.classList.toggle('hidden', !p);
  if (p) { releaseLock(); writeSave(); } else { requestLock(); }
}
G.onUnlock = () => { if (!G.mapOpen) setPaused(true); };
// ---------- touch controls editor & iPhone fullscreen tip ----------
let editorFrom = null;
const openCustomize = (from) => {
  if (justOpened()) return;
  editorFrom = from;
  (from === 'pause' ? pause : menu).classList.add('hidden');
  openEditor();
};
$('btnCustomize').onclick = () => openCustomize('pause');
$('btnCustomize2').onclick = () => openCustomize('menu');
G.onTouchEditorClosed = () => { markOpened(); (editorFrom === 'pause' ? pause : menu).classList.remove('hidden'); };
const iosTip = $('iosTip');
const showIosTip = () => { markOpened(); iosTip.classList.remove('hidden'); };
$('iosTipOk').onclick = () => { if (justOpened()) return; iosTip.classList.add('hidden'); try { localStorage.setItem('hch_iosTip', '1'); } catch (e) { /* ignore */ } };
$('btnIosTip').onclick = () => showIosTip();
if (isIOS && G.touch && !isStandalone()) { let seen = null; try { seen = localStorage.getItem('hch_iosTip'); } catch (e) { /* ignore */ } if (!seen) setTimeout(showIosTip, 600); }
if (isStandalone()) document.body.classList.add('standalone');
$('btnResume').onclick = () => { if (!justOpened()) setPaused(false); };
$('btnSave').onclick = () => { if (justOpened()) return; writeSave(); account.push(); G.hud.notify('Game saved', '#9fd0ff'); $('btnSave').textContent = 'SAVED ✓'; setTimeout(() => ($('btnSave').textContent = 'SAVE GAME'), 1200); };
$('btnQuit').onclick = async () => { if (justOpened()) return; writeSave(); $('btnQuit').textContent = 'SAVING…'; await Promise.race([account.push(), new Promise((r) => setTimeout(r, 2500))]); location.reload(); };
document.getElementById('mapClose').onclick = () => { if (!justOpened()) toggleMap(false); };
document.getElementById('mapClear').onclick = () => { if (justOpened()) return; G.waypoint = null; G.hud.drawBigMap(); };
function toggleMap(on) {
  if (on) markOpened();
  G.mapOpen = on; G.paused = on; G.uiOpen = on;
  G.hud.openMap(on);
  if (on) releaseLock(); else requestLock();
}

initNetUI({
  start: () => { if (!G.started) startGame(true); },
  play: () => { if (!G.started) startGame(); else { goFullscreen(); setPaused(false); } },
  back: () => { (G.started ? pause : menu).classList.remove('hidden'); markOpened(); },
  hide: () => { menu.classList.add('hidden'); pause.classList.add('hidden'); if (G.started) { G.paused = true; releaseLock(); } },
});

initAccountUI({ back: () => { menu.classList.remove('hidden'); markOpened(); }, hide: () => menu.classList.add('hidden') });

// ---------- death & arrest ----------
let deathT = 0, deathKind = null;
G.onWasted = () => {
  if (player.dead) return;
  if (player.vehicle) player.exitVehicle(true);
  player.dead = true; player.char.setDead(true); deathT = 4.5; deathKind = 'wasted';
  G.hud.bigMessage('WASTED', '', '#d42c2c', 4.2);
  if (G.net) G.net.died();
  G.audio.wasted();
};
G.onBusted = () => {
  if (player.dead) return;
  if (player.vehicle) player.exitVehicle(true);
  player.dead = true; deathT = 4; deathKind = 'busted';
  G.hud.bigMessage('BUSTED', '', '#4f8cff', 3.8);
  G.audio.wasted();
};
function respawnAfterDeath() {
  const wasted = deathKind === 'wasted';
  const fee = wasted ? Math.min(player.money, 200 + Math.floor(player.money * 0.05)) : Math.min(player.money, 300 + Math.floor(player.money * 0.1));
  player.addMoney(-fee);
  const pp = player.pos, near = (list) => list.reduce((b, p) => (Math.hypot(p.spawn.x - pp.x, p.spawn.z - pp.z) < Math.hypot(b.spawn.x - pp.x, b.spawn.z - pp.z) ? p : b));
  const spot = (wasted ? near(poi.hospitals) : near(poi.police)).spawn;
  if (G.career.onDuty) G.careers.setDuty(false);
  player.respawn({ x: spot.x, z: spot.z });
  if (!wasted) { for (const k of ['smg', 'shotgun']) { player.inv[k].ammo = Math.floor(player.inv[k].ammo / 2); } }
  G.wanted.clear();
  for (const p of G.peds) if ((p.isCop || p.aggro) && !p.net) p.remove();
  for (const v of G.vehicles) if (v.isPolice && !v.net && (v.ai || v.crew)) v.remove();
  G.vehicles = G.vehicles.filter((v) => !v.removed);
  if (G.heli) G.heli.remove();
  G.cam.yaw = Math.PI; G.cam.pitch = 0.25;
  if (G.missions.active) G.missions.fail(wasted ? 'You died.' : 'You got busted.');
  G.hud.notify(`${wasted ? 'Hospital bill' : 'Bail'}: -${fmtMoney(fee)}`, '#ff8080');
  deathKind = null;
  writeSave();
}

// ---------- main loop ----------
const clock = new THREE.Clock();
let fpsAcc = 0, fpsN = 0, slowT = 0, fastT = 0, saveT = 0, menuT = 0;
const P0 = new THREE.Vector3();
function frame() {
  requestAnimationFrame(frame);
  if (innerWidth !== lastW || innerHeight !== lastH) resize(); // never get stuck at a stale size
  const raw = clock.getDelta();
  let dt = Math.min(raw, 0.05);
  // fps + dynamic resolution to keep it smooth
  fpsAcc += raw; fpsN++;
  if (fpsAcc > 0.5) {
    const fps = fpsN / fpsAcc; $('fps').textContent = Math.round(fps) + ' FPS';
    if (G.started && !G.paused) {
      if (fps < 45) { slowT += fpsAcc; fastT = 0; } else if (fps > 58) { fastT += fpsAcc; slowT = 0; } else { slowT = fastT = 0; }
      if (slowT > 2 && resScale > 0.6) { resScale = Math.max(0.6, resScale - 0.1); resize(); slowT = 0; }
      if (fastT > 6 && resScale < 1) { resScale = Math.min(1, resScale + 0.1); resize(); fastT = 0; }
    }
    fpsAcc = 0; fpsN = 0;
  }

  if (!G.started) { // attract mode: slow orbit over the city
    menuT += dt;
    const a = menuT * 0.05;
    camera.position.set(Math.cos(a) * 260, 140, Math.sin(a) * 260); camera.lookAt(0, 20, 0);
    sky.update(dt, P0);
    updateWorld(camera.position, camera.far);
    for (const v of G.vehicles) v.updateVisual(dt);
    draw(dt);
    endFrame();
    return;
  }
  if (keyPressed('KeyM') && (G.mapOpen || (!G.uiOpen && !G.paused))) toggleMap(!G.mapOpen);
  if (G.mapOpen && keyPressed('Escape')) toggleMap(false);
  // ignore the pause button for a moment after resuming (a double-tap on RESUME must not pause again)
  if (!G.paused && keyPressed('KeyP') && performance.now() - resumedAt > 800) setPaused(true);
  if (G.uiOpen && !G.mapOpen && keyPressed('Escape')) G.hud.closeMenu();
  if (keyPressed('KeyC') && !G.uiOpen && !G.paused && !player.dead) G.careers.carMenu();
  const menuOpen = G.paused || !!G.hud.menuBuild;
  if (menuOpen && !G.net) { try { updateTouch(); } catch (e) { /* keep running */ } draw(dt); endFrame(); return; }

  // online the world can't stop for one player: menus only switch your controls off
  G.inputOff = menuOpen;
  if (menuOpen) { mouse.left = mouse.right = mouse.leftPressed = false; mouse.dx = mouse.dy = mouse.wheel = 0; analog.active = false; }
  if (G.net) G.net.update(dt);

  if (player.dead) { if (!G.net) dt *= 0.45; deathT -= raw; if (deathT <= 0 && deathKind) respawnAfterDeath(); }
  G.time += dt;
  G.tod = (G.tod + (dt * 24) / DAY_SECONDS) % 24;
  G.prompt = null; G.hold = null;

  player.update(dt);
  updateVehicles(dt);
  manageTraffic(dt);
  manageParked(dt);
  manageBoats(dt);
  updatePeds(dt);
  G.wanted.update(dt);
  G.careers.update(dt);
  G.crimes.update(dt);
  updateInteriors(dt);
  updateSea(dt);
  G.hustles.update(dt);
  G.missions.update(dt);
  updatePickups(dt);
  if (!G.prompt && !player.vehicle && !player.dead) {
    for (const v of G.vehicles) {
      if (v.dead || v.removed) continue;
      const l = v.toLocal(player.pos.x, player.pos.z);
      if (Math.abs(l.lx) < v.T.wid / 2 + 1.6 && Math.abs(l.lz) < v.T.len / 2 + 1.2) { G.prompt = v.driver === 'remote' ? `Press F to ride with ${v.net.driver ? v.net.driver.name : 'your friend'}` : `Press F to ${v.driver ? 'jack' : 'enter'} the ${v.T.name}`; break; }
    }
  }
  updateCamera(dt);
  updateCulling();
  if (G.net) G.net.placeTags();
  updateWorld(camera.position, camera.far);
  updateHeadlight();
  updateSeaPlaces(dt);
  sky.update(dt, player.worldPos());
  G.particles.update(dt);
  updateCombat(dt);
  G.audio.update(dt);
  G.hud.update(dt);
  G.inputOff = false;
  try { updateTouch(); } catch (e) { /* keep running */ }
  draw(dt);
  endFrame();
  saveT += dt; if (saveT > 20) { saveT = 0; writeSave(); }
}
$('loading').classList.add('hidden');
menu.classList.remove('hidden');
frame();
addEventListener('beforeunload', () => { if (G.started) writeSave(); });
// expose for debugging in the console
window.G = G;
