// Global game state shared between modules (avoids long import chains).
// Ignore taps for a moment after a menu opens: on phones the finger that opened it is still down,
// and lifting it would otherwise "click" whatever button appeared underneath (e.g. RESUME).
export function justOpened() { return performance.now() - (G.uiOpenedAt || 0) < 450; }
export function markOpened() { G.uiOpenedAt = performance.now(); }

// Difficulty presets (Settings > Difficulty)
export const DIFFICULTY = {
  easy:   { dmgTaken: 0.6, npcAcc: 0.7, copCount: 0.7, evade: 0.65, reportDelay: 1.6, regenCap: 75, timer: 1.3, reward: 1 },
  medium: { dmgTaken: 1, npcAcc: 1, copCount: 1, evade: 1, reportDelay: 1, regenCap: 50, timer: 1, reward: 1 },
  hard:   { dmgTaken: 1.5, npcAcc: 1.3, copCount: 1.35, evade: 1.5, reportDelay: 0.65, regenCap: 25, timer: 0.85, reward: 1.25 },
};
export function diff() { return DIFFICULTY[G.settings.difficulty] || DIFFICULTY.medium; }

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
  stats: { kills: 0, robberies: 0, carsStolen: 0 },
};
