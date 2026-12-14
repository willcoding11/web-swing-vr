// js/gameplay/core.js - shared helpers for the gameplay modules (missions, crimes, progression)
// Everything game-side comes from the hook object window.game (set up at the end of index.html's main script).
export const G = (window.game = window.game || {});
export let THREE = null;
export const S = {};   // scratch vectors, created once THREE is known

export function whenReady(cb) {
  if (G.scene) { init(); cb(); return; }
  const prev = G.onCoreReady;
  G.onCoreReady = () => { if (prev) prev(); init(); cb(); };
}
function init() {
  if (THREE) return;
  THREE = G.THREE;
  for (const k of ['a', 'b', 'c', 'd', 'e']) S[k] = new THREE.Vector3();
  S.q = new THREE.Quaternion();
}

export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = arr => arr[Math.floor(Math.random() * arr.length)];
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const hdist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const now = () => G.gameTime;

// ------------------------------------------------------------------ save (localStorage)
const SAVE_KEY = 'spideyGameplay.v1';
export function loadSave() {
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); if (s && typeof s === 'object') return s; } catch (e) { }
  return null;
}
export function writeSave(obj) { try { localStorage.setItem(SAVE_KEY, JSON.stringify(obj)); } catch (e) { } }
export function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { } }

// ------------------------------------------------------------------ city sites
// Street centre lines sit at -HALF + k * PITCH (k = 0..N). Building faces are STREET / 2 = 7 m from a centre line.
export function lines() { const c = G.city, a = []; for (let k = 0; k <= c.N; k++) a.push(-c.HALF + k * c.PITCH); return a; }
export function inside(x, y, z) { return G.insideBuilding(S.e.set(x, y, z)); }
// a point on a street (mid-block), optionally beside a facade. Returns { x, z, axis, line, side, face: {x,z,nx,nz} }
export function streetSite(from, minD, maxD, opts = {}) {
  const c = G.city, L = lines();
  let best = null;
  for (let t = 0; t < 80; t++) {
    const axis = Math.random() < 0.5 ? 0 : 1;   // 0 = street runs along z (x = line), 1 = along x (z = line)
    const k = 1 + Math.floor(Math.random() * (L.length - 2)), line = L[k];
    const b = Math.floor(Math.random() * c.N), along = -c.HALF + b * c.PITCH + c.PITCH / 2 + rand(-8, 8);
    const x = axis === 0 ? line : along, z = axis === 0 ? along : line;
    const d = Math.hypot(x - from.x, z - from.z);
    if (d < minD || d > maxD) continue;
    if (opts.avoid && opts.avoid.some(p => Math.hypot(x - p.x, z - p.z) < (p.r || 80))) continue;
    if (opts.ahead && opts.ahead.lengthSq() > 1) { const dx = (x - from.x) / d, dz = (z - from.z) / d; if (dx * opts.ahead.x + dz * opts.ahead.z < 0.2 && t < 60) continue; }
    const side = Math.random() < 0.5 ? -1 : 1;
    // facade: a building must stand 7.6 m off the centre line on that side
    const fx = axis === 0 ? line + side * 7.6 : along, fz = axis === 0 ? along : line + side * 7.6;
    if (opts.facade && !inside(fx, 2, fz)) { if (!inside(axis === 0 ? line - side * 7.6 : along, 2, axis === 0 ? along : line - side * 7.6)) continue; }
    const sd = opts.facade && !inside(fx, 2, fz) ? -side : side;
    best = { x, z, axis, line, along, side: sd, d,
      face: { x: axis === 0 ? line + sd * 6.95 : along, z: axis === 0 ? along : line + sd * 6.95, nx: axis === 0 ? -sd : 0, nz: axis === 0 ? 0 : -sd } };
    break;
  }
  return best;
}
// a flat roof with open sky: { b, x, y, z, hw, hd }
export function roofSite(from, minD, maxD, opts = {}) {
  const c = G.city, cands = [];
  for (let i = 0; i < c.nB; i++) {
    const h = c.bH[i]; if (h < (opts.minH || 14) || h > (opts.maxH || 48)) continue;
    const w = c.bMaxX[i] - c.bMinX[i], dd = c.bMaxZ[i] - c.bMinZ[i];
    if (w < (opts.minSize || 11) || dd < (opts.minSize || 11)) continue;
    const x = (c.bMinX[i] + c.bMaxX[i]) / 2, z = (c.bMinZ[i] + c.bMaxZ[i]) / 2;
    if (Math.abs(x) > c.HALF - 10 || Math.abs(z) > c.HALF - 10) continue;
    const d = Math.hypot(x - from.x, z - from.z); if (d < minD || d > maxD) continue;
    if (opts.avoid && opts.avoid.some(p => Math.hypot(x - p.x, z - p.z) < (p.r || 80))) continue;
    // open sky over most of the roof (skip podiums under a tower tier)
    let ok = true;
    for (const [fx, fz] of [[0, 0], [0.3, 0.3], [-0.3, 0.3], [0.3, -0.3], [-0.3, -0.3]]) if (inside(x + fx * w, h + 1.5, z + fz * dd) || inside(x + fx * w, h + 6, z + fz * dd)) ok = false;
    if (ok) cands.push({ b: i, x, y: h, z, hw: w / 2, hd: dd / 2, d });
  }
  if (!cands.length) return null;
  if (opts.biggest) { cands.sort((a, b) => b.hw * b.hd - a.hw * a.hd); return cands[Math.floor(Math.random() * Math.min(4, cands.length))]; }
  return pick(cands);
}
export function inCity(x, z, m = 6) { const H = G.city.HALF; return Math.abs(x) < H - m && Math.abs(z) < H - m; }

// ------------------------------------------------------------------ spatial audio (WebAudio, shares the game's context + master)
export const Audio3D = {
  ctx() { return G.Sfx && G.Sfx.ctx; },
  listener(cam, fwd) {
    const c = this.ctx(); if (!c) return; const L = c.listener, p = G.camWorld, f = G.camFwd;
    const up = S.d.set(0, 1, 0).applyQuaternion(G.camera.getWorldQuaternion(S.q));
    if (L.positionX) { L.positionX.value = p.x; L.positionY.value = p.y; L.positionZ.value = p.z; L.forwardX.value = f.x; L.forwardY.value = f.y; L.forwardZ.value = f.z; L.upX.value = up.x; L.upY.value = up.y; L.upZ.value = up.z; }
    else { L.setPosition(p.x, p.y, p.z); L.setOrientation(f.x, f.y, f.z, up.x, up.y, up.z); }
  },
  panner(pos, ref = 10) {
    const c = this.ctx(); if (!c) return null;
    const p = c.createPanner(); p.panningModel = G.LOW ? 'equalpower' : 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = 1.1; p.maxDistance = 600;
    this.place(p, pos); p.connect(G.Sfx.master); return p;
  },
  place(p, pos) { if (!p) return; if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; } else p.setPosition(pos.x, pos.y, pos.z); },
  // looping alarm: kind 'bell' (shop burglar bell), 'twotone' (bank), 'car' (car alarm honk pattern)
  alarm(pos, kind = 'twotone', vol = 0.1) {
    const c = this.ctx(); if (!c) return { stop() { }, move() { } };
    const pan = this.panner(pos, 12), out = c.createGain(); out.gain.value = 0; out.connect(pan);
    out.gain.linearRampToValueAtTime(vol, c.currentTime + 0.3);
    const o = c.createOscillator(), lfo = c.createOscillator(), lg = c.createGain();
    const nodes = [o, lfo];
    if (kind === 'bell') { o.type = 'square'; o.frequency.value = 1900; lfo.type = 'square'; lfo.frequency.value = 18; lg.gain.value = 0.5; const am = c.createGain(); am.gain.value = 0.5; lfo.connect(lg); lg.connect(am.gain); o.connect(am); am.connect(out); }
    else if (kind === 'car') { o.type = 'sawtooth'; o.frequency.value = 420; lfo.type = 'square'; lfo.frequency.value = 1.6; lg.gain.value = 0.5; const am = c.createGain(); am.gain.value = 0.5; lfo.connect(lg); lg.connect(am.gain); const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400; o.connect(f); f.connect(am); am.connect(out); }
    else { o.type = 'square'; o.frequency.value = 880; lfo.type = 'square'; lfo.frequency.value = 1.4; lg.gain.value = 230; lfo.connect(lg); lg.connect(o.frequency); const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 0.7; o.connect(f); f.connect(out); }
    for (const n of nodes) n.start();
    let stopped = false;
    return {
      move(p) { Audio3D.place(pan, p); },
      stop() { if (stopped) return; stopped = true; const t = c.currentTime; out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(out.gain.value, t); out.gain.linearRampToValueAtTime(0, t + 0.4); for (const n of nodes) n.stop(t + 0.5); setTimeout(() => { try { pan.disconnect(); } catch (e) { } }, 800); },
    };
  },
  // a short synthesized shout ("Help!") at pos: glottal saw through two vowel formants, then a stop
  shout(pos, pitch = 1) {
    const c = this.ctx(); if (!c) return; const pan = this.panner(pos, 6), t = c.currentTime;
    for (let r = 0; r < 2; r++) {
      const t0 = t + r * 0.55, o = c.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(260 * pitch, t0); o.frequency.linearRampToValueAtTime(330 * pitch, t0 + 0.12); o.frequency.linearRampToValueAtTime(220 * pitch, t0 + 0.34);
      const g = c.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.5, t0 + 0.04); g.gain.setValueAtTime(0.5, t0 + 0.26); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.36);
      const f1 = c.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 620; f1.Q.value = 5;
      const f2 = c.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1750; f2.Q.value = 7;
      o.connect(f1); o.connect(f2); f1.connect(g); f2.connect(g); g.connect(pan); o.start(t0); o.stop(t0 + 0.4);
      // the "h" breath
      if (G.Sfx.noise) { const s = c.createBufferSource(); s.buffer = G.Sfx.noise; const ng = c.createGain(); ng.gain.setValueAtTime(0.12, t0 - 0.06); ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.05); const nf = c.createBiquadFilter(); nf.type = 'highpass'; nf.frequency.value = 1500; s.connect(nf); nf.connect(ng); ng.connect(pan); s.start(Math.max(c.currentTime, t0 - 0.06)); s.stop(t0 + 0.08); }
    }
    setTimeout(() => { try { pan.disconnect(); } catch (e) { } }, 2000);
  },
  say(text, dist) {   // speech synthesis where available (a real "Help!"), volume by distance; quiet fallback otherwise
    try { if (!window.speechSynthesis || dist > 70) return; const u = new SpeechSynthesisUtterance(text); u.rate = 1.15; u.pitch = 1.5; u.volume = clamp(1 - dist / 70, 0.15, 1); speechSynthesis.speak(u); } catch (e) { }
  },
  siren(pos) {   // short police "whoop" at pos
    const c = this.ctx(); if (!c) return; const pan = this.panner(pos, 15), t = c.currentTime;
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(500, t); o.frequency.exponentialRampToValueAtTime(1300, t + 0.45); o.frequency.exponentialRampToValueAtTime(600, t + 0.9);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.12, t + 0.05); g.gain.setValueAtTime(0.12, t + 0.8); g.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2500; o.connect(f); f.connect(g); g.connect(pan); o.start(t); o.stop(t + 1.05);
    setTimeout(() => { try { pan.disconnect(); } catch (e) { } }, 1500);
  },
  // UI-ish stingers (non-spatial)
  tone(type, f0, f1, dur, gain, delay = 0) { if (G.Sfx && G.Sfx.ctx) G.Sfx.tone(type, f0, f1, dur, gain, delay); },
  lead() { [392, 523, 659].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.12, i * 0.09)); },
  start() { this.tone('sawtooth', 110, 90, 0.5, 0.12); this.tone('square', 220, 200, 0.35, 0.06, 0.02); this.tone('triangle', 660, 640, 0.3, 0.08, 0.12); },
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone('triangle', f, f, 0.35, 0.12, i * 0.08)); this.tone('sine', 130, 65, 1.0, 0.25); },
  level() { [784, 988, 1175, 1568].forEach((f, i) => this.tone('square', f, f, 0.12, 0.06, i * 0.07)); [392, 494, 587].forEach((f, i) => this.tone('triangle', f, f, 0.6, 0.08, 0.3 + i * 0.02)); },
  small() { this.tone('triangle', 880, 880, 0.12, 0.09); this.tone('triangle', 1320, 1320, 0.18, 0.08, 0.09); },
  block() { this.tone('square', 900, 700, 0.06, 0.08); this.tone('triangle', 1800, 1500, 0.12, 0.07); if (G.Sfx) G.Sfx.nz(0.08, 'highpass', 3000, 2000, 0.25); },
  gun(pos) {
    const c = this.ctx(); if (!c) return; const pan = this.panner(pos, 14), t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = G.Sfx.noise; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(5000, t); f.frequency.exponentialRampToValueAtTime(300, t + 0.18);
    const g = c.createGain(); g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22); s.connect(f); f.connect(g); g.connect(pan); s.start(t, Math.random()); s.stop(t + 0.25);
    const o = c.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.1); const og = c.createGain(); og.gain.setValueAtTime(0.3, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.12); o.connect(og); og.connect(pan); o.start(t); o.stop(t + 0.13);
    setTimeout(() => { try { pan.disconnect(); } catch (e) { } }, 600);
  },
  glass(pos) {
    const c = this.ctx(); if (!c) return; const pan = this.panner(pos, 8), t = c.currentTime;
    for (let i = 0; i < 7; i++) { const o = c.createOscillator(); o.type = 'sine'; const f = 2500 + Math.random() * 3500, d = t + Math.random() * 0.25; o.frequency.setValueAtTime(f, d); const g = c.createGain(); g.gain.setValueAtTime(0.08, d); g.gain.exponentialRampToValueAtTime(0.001, d + 0.2); o.connect(g); g.connect(pan); o.start(d); o.stop(d + 0.22); }
    const s = c.createBufferSource(); s.buffer = G.Sfx.noise; const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2500; const g = c.createGain(); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3); s.connect(f); f.connect(g); g.connect(pan); s.start(t); s.stop(t + 0.32);
    setTimeout(() => { try { pan.disconnect(); } catch (e) { } }, 900);
  },
};

// ------------------------------------------------------------------ shared canvas textures
let _soft = null, _puff = null, _goo = null;
export function softTex() {   // round soft glow
  if (_soft) return _soft;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return (_soft = new THREE.CanvasTexture(cv));
}
export function puffTex() {   // lumpy smoke puff
  if (_puff) return _puff;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
  for (let i = 0; i < 22; i++) {
    const a = Math.random() * 6.28, r = Math.random() * 30, x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r, s = 18 + Math.random() * 26;
    const gr = g.createRadialGradient(x, y, 0, x, y, s); gr.addColorStop(0, 'rgba(255,255,255,0.32)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  }
  const m = g.createRadialGradient(64, 64, 30, 64, 64, 64); m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = m; g.fillRect(0, 0, 128, 128);
  return (_puff = new THREE.CanvasTexture(cv));
}
export function gooTex() {   // web splat (pin decal)
  if (_goo) return _goo;
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d');
  g.translate(128, 128); g.strokeStyle = 'rgba(250,250,250,0.95)'; g.lineCap = 'round';
  const n = 11, rr = [];
  for (let i = 0; i < n; i++) { const a = i / n * 6.28 + Math.random() * 0.3, r = 80 + Math.random() * 40; rr.push([a, r]); g.lineWidth = 3 + Math.random() * 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); g.stroke(); }
  for (let k = 1; k <= 4; k++) { g.lineWidth = 2; g.beginPath(); for (let i = 0; i <= n; i++) { const [a, r] = rr[i % n], q = r * k / 4.6; const x = Math.cos(a) * q, y = Math.sin(a) * q; if (i) g.quadraticCurveTo(Math.cos(a - 0.3) * q * 0.8, Math.sin(a - 0.3) * q * 0.8, x, y); else g.moveTo(x, y); } g.stroke(); }
  g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(0, 0, 26, 0, 6.28); g.fill();
  return (_goo = new THREE.CanvasTexture(cv));
}
