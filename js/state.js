// Global game state shared between modules (avoids long import chains).

// Shown at the bottom of the main and pause menus: raise it with every update
export const VERSION = '1.15';

// Ignore taps for a moment after a menu opens: on phones the finger that opened it is still down,
// and lifting it would otherwise "click" whatever button appeared underneath (e.g. RESUME).
export function justOpened() { return performance.now() - (G.uiOpenedAt || 0) < 450; }
export function markOpened() { G.uiOpenedAt = performance.now(); }

// Difficulty presets (Settings > Difficulty)
export const DIFFICULTY = {
  easy:   { dmgTaken: 0.6, npcAcc: 0.7, copCount: 0.7, evade: 0.65, reportDelay: 1.6, regenCap: 75, timer: 1.3, reward: 1,
    cop: { hp: 0.7, dmg: 0.7, acc: 0.8, speed: 0.88, dispatch: 1.6, heat: 0.75, bust: 1.5, heliStars: 5 } },
  medium: { dmgTaken: 1, npcAcc: 1, copCount: 1, evade: 1, reportDelay: 1, regenCap: 50, timer: 1, reward: 1,
    cop: { hp: 1, dmg: 1, acc: 1, speed: 1, dispatch: 1, heat: 1, bust: 1, heliStars: 4 } },
  hard:   { dmgTaken: 1.5, npcAcc: 1.3, copCount: 1.35, evade: 1.5, reportDelay: 0.65, regenCap: 25, timer: 0.85, reward: 1.25,
    cop: { hp: 1.35, dmg: 1.2, acc: 1.15, speed: 1.1, dispatch: 0.65, heat: 1.25, bust: 0.75, heliStars: 3 } },
};
// `cop` = how strong police are when they are after the player (police allies are not affected).
export function diff() { return DIFFICULTY[G.settings.difficulty] || DIFFICULTY.medium; }

// God mode (js/god.js): is this cheat switched on right now?
export const cheat = (k) => G.god.on && !!G.god.opts[k];

let lastId = 0;
export const newId = () => ++lastId; // stable ids for people and vehicles

export const G = {
  time: 0,            // seconds since start (unpaused)
  tod: 10.5,          // time of day in hours
  night: 0,           // 0 = day, 1 = full night
  paused: true,
  started: false,
  quality: 'high',
  vehicles: [],
  peds: [],
  pickups: [],
  markers: [],
  cam: { yaw: 0, pitch: 0.28, dist: 1, aim: 0, lastMouse: -10, shake: 0, mode: 1, fov: 72 },
  settings: { sens: 1, invertY: false, volume: 0.7, touchSteer: 'camera', difficulty: 'medium' },
  waypoint: null,
  god: { on: false, opts: {}, before: null },
  net: null,          // js/net.js: set while playing with others
  inputOff: false,    // online: a menu is open but the world keeps going
  stats: { kills: 0, robberies: 0, carsStolen: 0 },
};
