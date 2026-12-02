// Fully synthesized sound effects (no audio files): engine, siren, guns, explosions, UI.
import { G } from './state.js';
import { clamp } from './util.js';

export class GameAudio {
  constructor() { this.ctx = null; this.vol = 0.7; this.last = {}; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = this.vol;
    const comp = c.createDynamicsCompressor(); this.master.connect(comp); comp.connect(c.destination);
    const len = c.sampleRate;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // engine
    this.eng1 = c.createOscillator(); this.eng1.type = 'sawtooth';
    this.eng2 = c.createOscillator(); this.eng2.type = 'square';
    this.engF = c.createBiquadFilter(); this.engF.type = 'lowpass'; this.engF.frequency.value = 600;
    this.engG = c.createGain(); this.engG.gain.value = 0;
    const g2 = c.createGain(); g2.gain.value = 0.4;
    this.eng1.connect(this.engF); this.eng2.connect(g2); g2.connect(this.engF); this.engF.connect(this.engG); this.engG.connect(this.master);
    this.eng1.start(); this.eng2.start();
    // siren
    this.sir = c.createOscillator(); this.sir.type = 'square';
    const sf = c.createBiquadFilter(); sf.type = 'lowpass'; sf.frequency.value = 1800;
    this.sirG = c.createGain(); this.sirG.gain.value = 0;
    this.sir.connect(sf); sf.connect(this.sirG); this.sirG.connect(this.master); this.sir.start();
    // wind / ambience
    const amb = c.createBufferSource(); amb.buffer = this.noise; amb.loop = true;
    const af = c.createBiquadFilter(); af.type = 'lowpass'; af.frequency.value = 400;
    this.ambG = c.createGain(); this.ambG.gain.value = 0.02;
    amb.connect(af); af.connect(this.ambG); this.ambG.connect(this.master); amb.start();
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  att(pos) {
    if (!pos || !G.camera) return 1;
    const d = G.camera.position.distanceTo(pos);
    return clamp(1 / (1 + d * 0.06), 0, 1);
  }
  throttleOk(name, gap) { const t = performance.now(); if (this.last[name] && t - this.last[name] < gap) return false; this.last[name] = t; return true; }
  burst({ dur = 0.2, freq = 1000, q = 1, type = 'bandpass', gain = 0.5, pos = null, attack = 0.002, decay = null, rate = 1 }) {
    if (!this.ctx) return;
    const a = this.att(pos) * gain; if (a < 0.01) return;
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = rate;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(), t = c.currentTime;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + attack); g.gain.exponentialRampToValueAtTime(0.001, t + (decay || dur));
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }
  tone({ freq = 440, freq2 = null, dur = 0.15, type = 'sine', gain = 0.2, delay = 0, pos = null }) {
    if (!this.ctx) return;
    const a = this.att(pos) * gain; if (a < 0.01) return;
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + delay;
    o.type = type; o.frequency.setValueAtTime(freq, t); if (freq2) o.frequency.exponentialRampToValueAtTime(freq2, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  gun(type, pos) {
    if (type === 'shotgun') { this.burst({ dur: 0.45, freq: 700, q: 0.6, gain: 1, pos }); this.tone({ freq: 90, freq2: 40, dur: 0.25, gain: 0.5, pos }); }
    else if (type === 'smg') { this.burst({ dur: 0.1, freq: 1700, q: 0.8, gain: 0.55, pos }); this.tone({ freq: 140, freq2: 60, dur: 0.07, gain: 0.25, pos }); }
    else { this.burst({ dur: 0.22, freq: 1300, q: 0.7, gain: 0.8, pos }); this.tone({ freq: 130, freq2: 50, dur: 0.12, gain: 0.35, pos }); }
  }
  explosion(pos) { this.burst({ dur: 1.8, freq: 300, type: 'lowpass', q: 0.5, gain: 1.4, pos, rate: 0.5 }); this.tone({ freq: 70, freq2: 25, dur: 1, gain: 0.8, pos }); }
  crash(k, pos) { if (!this.throttleOk('crash', 120)) return; this.burst({ dur: 0.35, freq: 900, q: 0.4, gain: 0.3 + k * 0.6, pos, rate: 0.7 }); this.tone({ freq: 80, freq2: 40, dur: 0.2, gain: 0.3 * k, pos, type: 'triangle' }); }
  horn(pos, v = 1) { this.tone({ freq: 392, dur: 0.45, type: 'square', gain: 0.09 * v, pos }); this.tone({ freq: 494, dur: 0.45, type: 'square', gain: 0.07 * v, pos }); }
  punch(pos) { this.burst({ dur: 0.12, freq: 300, type: 'lowpass', gain: 0.6, pos }); }
  thud(pos) { this.burst({ dur: 0.25, freq: 200, type: 'lowpass', gain: 0.8, pos }); }
  scream(pos) { if (!this.throttleOk('scream', 700)) return; const f = 600 + Math.random() * 500; this.tone({ freq: f, freq2: f * 1.3, dur: 0.5, type: 'sawtooth', gain: 0.05, pos }); }
  pickup() { this.tone({ freq: 880, dur: 0.08, gain: 0.15 }); this.tone({ freq: 1320, dur: 0.12, gain: 0.15, delay: 0.07 }); }
  cash() { [1046, 1318, 1568, 2093].forEach((f, i) => this.tone({ freq: f, dur: 0.1, gain: 0.12, delay: i * 0.06, type: 'triangle' })); }
  reload() { this.burst({ dur: 0.05, freq: 3000, gain: 0.3 }); this.burst({ dur: 0.06, freq: 2200, gain: 0.3, attack: 0.002 }); }
  click() { this.tone({ freq: 2000, dur: 0.03, gain: 0.1, type: 'square' }); }
  door() { this.burst({ dur: 0.18, freq: 400, type: 'lowpass', gain: 0.4 }); }
  drill() { if (!this.throttleOk('drill', 110)) return; this.tone({ freq: 180 + Math.random() * 30, dur: 0.12, type: 'sawtooth', gain: 0.08 }); }
  spray(g = 0.3) { this.burst({ dur: g < 0.3 ? 0.45 : 1.2, freq: 5000, type: 'highpass', gain: g }); }
  cough(pos) { if (!this.throttleOk('cough', 300)) return; this.burst({ dur: 0.18, freq: 600, q: 2, gain: 0.35, pos }); this.burst({ dur: 0.15, freq: 500, q: 2, gain: 0.25, pos, attack: 0.05 }); }
  taser() { for (let i = 0; i < 4; i++) this.tone({ freq: 2400 + Math.random() * 800, dur: 0.06, type: 'square', gain: 0.06, delay: i * 0.05 }); this.burst({ dur: 0.3, freq: 4000, gain: 0.15 }); }
  cuffs() { this.tone({ freq: 3200, dur: 0.05, type: 'square', gain: 0.08 }); this.tone({ freq: 2600, dur: 0.05, type: 'square', gain: 0.08, delay: 0.08 }); }
  rocket() { this.burst({ dur: 0.9, freq: 800, type: 'lowpass', gain: 0.9, rate: 0.6 }); this.tone({ freq: 200, freq2: 80, dur: 0.5, gain: 0.3, type: 'sawtooth' }); }
  checkpoint() { this.tone({ freq: 1200, dur: 0.15, gain: 0.2 }); this.tone({ freq: 1800, dur: 0.2, gain: 0.2, delay: 0.1 }); }
  starUp() { if (!this.throttleOk('star', 400)) return; this.tone({ freq: 660, dur: 0.15, gain: 0.15, type: 'square' }); this.tone({ freq: 440, dur: 0.25, gain: 0.15, type: 'square', delay: 0.12 }); }
  missionStart() { [392, 523, 659].forEach((f, i) => this.tone({ freq: f, dur: 0.3, gain: 0.15, delay: i * 0.12, type: 'triangle' })); }
  missionPass() { [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.tone({ freq: f, dur: 0.35, gain: 0.16, delay: i * 0.13, type: 'triangle' })); }
  missionFail() { [392, 349, 311, 262].forEach((f, i) => this.tone({ freq: f, dur: 0.4, gain: 0.16, delay: i * 0.18, type: 'sawtooth' })); }
  wasted() { this.tone({ freq: 220, freq2: 55, dur: 2.5, gain: 0.3, type: 'sawtooth' }); this.tone({ freq: 110, freq2: 40, dur: 2.5, gain: 0.3 }); }
  update(dt) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, P = G.player, v = P && P.vehicle;
    if (v && !G.paused && !P.dead) {
      const s = Math.abs(v.speed), gears = [0, 9, 18, 28, 40, 55, 80];
      let gi = 0; while (gi < gears.length - 2 && s > gears[gi + 1]) gi++;
      const frac = clamp((s - gears[gi]) / (gears[gi + 1] - gears[gi]), 0, 1);
      const f = 45 + frac * 75 + gi * 6 + Math.abs(v.ctrl.throttle) * 8;
      this.eng1.frequency.setTargetAtTime(f, t, 0.05); this.eng2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
      this.engF.frequency.setTargetAtTime(400 + frac * 900 + Math.abs(v.ctrl.throttle) * 500, t, 0.05);
      this.engG.gain.setTargetAtTime(0.06 + Math.abs(v.ctrl.throttle) * 0.07, t, 0.1);
    } else this.engG.gain.setTargetAtTime(0, t, 0.1);
    // nearest siren
    let best = Infinity;
    if (!G.paused) for (const c of G.vehicles) if (c.siren && !c.dead) best = Math.min(best, c.pos.distanceTo(G.camera.position));
    const sv = best < 200 ? 0.06 / (1 + best * 0.03) : 0;
    this.sirG.gain.setTargetAtTime(sv, t, 0.2);
    this.sir.frequency.setTargetAtTime(750 + Math.sin(G.time * 2.6) * 300, t, 0.03);
    this.ambG.gain.setTargetAtTime(G.paused ? 0 : 0.02 + (v ? Math.min(0.05, v.absSpeed * 0.001) : 0), t, 0.3);
  }
}
