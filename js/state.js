// Global game state shared between modules (avoids long import chains).
// Ignore taps for a moment after a menu opens: on phones the finger that opened it is still down,
// and lifting it would otherwise "click" whatever button appeared underneath (e.g. RESUME).
export function justOpened() { return performance.now() - (G.uiOpenedAt || 0) < 450; }
export function markOpened() { G.uiOpenedAt = performance.now(); }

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
  settings: { sens: 1, invertY: false, volume: 0.7, touchSteer: 'camera' },
  waypoint: null,
  stats: { kills: 0, robberies: 0, carsStolen: 0 },
};
