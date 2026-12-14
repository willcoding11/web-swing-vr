// js/gameplay/progression.js - XP, levels, unlocks (applied to the live tuning tables) and the Web Bomb
import { G, THREE, S, clamp, rand, loadSave, writeSave, Audio3D, softTex } from './core.js';

// XP needed to reach each level (index = level - 1)
export const LEVEL_XP = [0, 250, 700, 1350, 2200, 3250, 4500, 6000, 7700, 9600];
export const UNLOCKS = [
  { lvl: 1, id: 'dblzip', name: 'WEB-ZIP KICK', desc: 'Both webs on one enemy + pull: launch yourself feet-first into him' },
  { lvl: 2, id: 'webslam', name: 'WEB SLAM', desc: 'Both webs on one enemy + yank down: smash them into the street, shockwave' },
  { lvl: 2, id: 'swing1', name: 'SWING SPEED I', desc: 'Faster swings: +2 m/s soft cap, stronger pump' },
  { lvl: 3, id: 'combo', name: 'LONGER COMBOS', desc: 'Combo window 2.0 s -> 2.7 s' },
  { lvl: 4, id: 'swingthrow', name: 'SWING THROW', desc: 'Both webs + yank apart / sideways: swing them round and fling them into thugs or walls' },
  { lvl: 4, id: 'zipkick', name: 'POWER ZIP-KICK', desc: 'Web-Zip Kick hits 40% harder and launches further' },
  { lvl: 5, id: 'slam', name: 'SHOCKWAVE+', desc: 'Ground Slam radius 7 m -> 10 m, more damage' },
  { lvl: 6, id: 'webbomb', name: 'WEB BOMB', desc: 'Hits charge your web-shooters. Full charge: next web-shot is an area web bomb' },
  { lvl: 7, id: 'swing2', name: 'SWING SPEED II', desc: 'Even faster swings and zips' },
  { lvl: 8, id: 'skin', name: 'THICK SKIN', desc: 'Take 25% less damage' },
  { lvl: 9, id: 'bomb2', name: 'MEGA BOMB', desc: 'Web Bomb radius 7 m -> 10 m, charges 40% faster' },
  { lvl: 10, id: 'pull', name: 'IRON GRIP', desc: 'Stronger rope pulls and yank-launches (+4 m/s cap)' },
];

export const Prog = {
  st: null, base: null, focus: 0, focusReadyShown: false,
  init(Enemies, ui) {
    this.E = Enemies; this.ui = ui;
    const T = G.T, M = G.MOVES;
    this.base = { softSpeed: T.softSpeed, maxSpeed: T.maxSpeed, swingPump: T.swingPump, comboWindow: T.comboWindow, slamRadius: T.slamRadius, zipSpeed: T.zipSpeed, pullGain: T.pullGain, yankMax: T.yankMax, yankGain: T.yankGain,
      zipDmg: M.zipkick.dmg, zipKb: M.zipkick.kb, zipUp: M.zipkick.up, slamDmg: M.slam.dmg };
    M.webbomb = { name: 'WEB BOMB', dmg: 14, kb: 4, up: 4, stun: 1.4, heavy: true, color: '#ffffff', spark: 0xffffff };
    const s = loadSave() || {};
    this.st = { xp: s.xp || 0, level: 1, mission: s.mission || 0, heat: s.heat || 0, crimes: s.crimes || 0, kos: s.kos || 0, bestCombo: s.bestCombo || 0, missionsDone: s.missionsDone || 0, seenIntro: !!s.seenIntro };
    this.st.level = this.levelFor(this.st.xp);
    this.apply();
    this.initBomb();
    G.onFireShot = h => this.fireBomb(h);
    let lastCombo = 0;
    this.comboWatch = () => {   // combo bonus XP when a big combo ends
      const c = G.combo.count;
      if (c === 0 && lastCombo >= 10) this.addXP(Math.round(lastCombo * 2.5), null);
      if (c > this.st.bestCombo) this.st.bestCombo = c;
      lastCombo = c;
    };
  },
  levelFor(xp) { let l = 1; for (let i = 0; i < LEVEL_XP.length; i++) if (xp >= LEVEL_XP[i]) l = i + 1; return l; },
  has(id) { const u = UNLOCKS.find(x => x.id === id); return !!u && this.st.level >= u.lvl; },
  next() { return UNLOCKS.find(u => u.lvl > this.st.level) || null; },
  levelFrac() { const l = this.st.level; if (l >= LEVEL_XP.length) return 1; return clamp((this.st.xp - LEVEL_XP[l - 1]) / (LEVEL_XP[l] - LEVEL_XP[l - 1]), 0, 1); },
  apply() {
    const T = G.T, M = G.MOVES, b = this.base;
    T.softSpeed = b.softSpeed + (this.has('swing1') ? 2 : 0) + (this.has('swing2') ? 2.5 : 0);
    T.maxSpeed = b.maxSpeed + (this.has('swing1') ? 2 : 0) + (this.has('swing2') ? 3 : 0);
    T.swingPump = b.swingPump + (this.has('swing1') ? 1 : 0) + (this.has('swing2') ? 1 : 0);
    T.zipSpeed = b.zipSpeed + (this.has('swing2') ? 5 : 0);
    T.comboWindow = this.has('combo') ? 2.7 : b.comboWindow;
    M.zipkick.dmg = b.zipDmg * (this.has('zipkick') ? 1.4 : 1); M.zipkick.kb = b.zipKb * (this.has('zipkick') ? 1.35 : 1); M.zipkick.up = b.zipUp * (this.has('zipkick') ? 1.15 : 1);
    T.slamRadius = this.has('slam') ? 10 : b.slamRadius; M.slam.dmg = b.slamDmg * (this.has('slam') ? 1.25 : 1);
    T.pullGain = b.pullGain + (this.has('pull') ? 0.4 : 0); T.yankMax = b.yankMax + (this.has('pull') ? 4 : 0); T.yankGain = b.yankGain + (this.has('pull') ? 0.6 : 0);
    if (this.E) this.E.dmgTaken = this.has('skin') ? 0.75 : 1;
  },
  save() { writeSave(this.st); },
  addXP(n, reason) {
    if (!n) return;
    const before = this.st.level;
    this.st.xp += n; this.st.level = this.levelFor(this.st.xp);
    if (this.st.level > before) {
      this.apply();
      for (const u of UNLOCKS) if (u.lvl > before && u.lvl > 1 && u.lvl <= this.st.level) this.ui.announce('LEVEL ' + u.lvl + ' - ' + u.name, u.desc, '#7fe0ff', 'level');
      Audio3D.level();
    }
    this.save();
  },

  // ---------------------------------------------------------------- Web Bomb (charged by hits)
  initBomb() {
    const geo = new THREE.IcosahedronGeometry(0.3, 1), mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.bomb = { m: new THREE.Mesh(geo, mat), p: new THREE.Vector3(), v: new THREE.Vector3(), t: 0, alive: false, target: null };
    this.bomb.m.visible = false; G.scene.add(this.bomb.m);
    // web-shooter glow on both hands while charged (re-attached if the hand meshes get swapped)
    this.glows = [0, 1].map(() => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex(), color: new THREE.Color(1.6, 1.8, 2.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); s.scale.set(0.09, 0.09, 1); s.position.set(0, -0.045, 0.07); s.visible = false; return s; });
  },
  charge(move) {
    if (!this.has('webbomb') || this.focus >= 1) return;
    const M = G.MOVES[move]; this.focus = Math.min(1, this.focus + (M && M.heavy ? 0.075 : 0.045) * (this.has('bomb2') ? 1.4 : 1));
    if (this.focus >= 1) { Audio3D.small(); if (!this.focusReadyShown || Math.random() < 0.25) { this.focusReadyShown = true; this.ui.announce('WEB BOMB READY', G.mode === 'vr' ? 'Click a thumbstick' : 'Press F', '#ffffff', 'small'); } }
  },
  fireBomb(h) {
    if (!this.has('webbomb') || this.focus < 1 || this.bomb.alive) return false;
    this.focus = 0;
    const b = this.bomb; b.alive = true; b.t = 0; b.p.copy(h.aimO); b.v.copy(h.aimD).multiplyScalar(38); b.m.visible = true;
    // home on the enemy nearest the aim line
    let best = null, ba = 0.35;
    for (const e of G.enemies) { if (!e.alive || e.state === 'dead') continue; S.a.subVectors(e.center, h.aimO); const d = S.a.length(); if (d > 50) continue; const a = Math.acos(clamp(S.a.dot(h.aimD) / d, -1, 1)); if (a < ba) { ba = a; best = e; } }
    b.target = best; G.Sfx.thwip(); G.Sfx.zip();
    return true;
  },
  updateBomb(dt) {
    for (let i = 0; i < 2; i++) { const g = this.glows[i], m = G.hands[i].mesh; if (g.parent !== m) m.add(g); g.visible = this.focus >= 1; if (g.visible) { const s = 0.07 + 0.03 * Math.sin(G.gameTime * 10); g.scale.set(s, s, 1); } }
    const b = this.bomb; if (!b.alive) return;
    b.t += dt;
    if (b.target && b.target.alive && b.target.state !== 'dead') { S.a.subVectors(b.target.center, b.p).normalize().multiplyScalar(38); b.v.lerp(S.a, Math.min(1, dt * 10)); }
    b.p.addScaledVector(b.v, dt); b.m.position.copy(b.p); b.m.rotation.x += dt * 9; b.m.rotation.y += dt * 7;
    let hit = b.t > 1.4 || b.p.y < 0.2 || G.insideBuilding(b.p);
    for (const e of G.enemies) if (e.alive && e.state !== 'dead' && b.p.distanceTo(e.center) < 1.1) hit = true;
    if (!hit) return;
    b.alive = false; b.m.visible = false;
    const R = this.has('bomb2') ? 10 : 7;
    G.ring(b.p, 60, 0xffffff, 14); G.ring(b.p, 30, 0xbfe8ff, 7); G.burst(b.p, 40, 0xffffff, 8, 0.6, 0.4); G.Sfx.slam(); G.shake = 0.3;
    for (const e of G.enemies) {
      if (!e.alive || e.state === 'dead') continue;
      S.b.subVectors(e.center, b.p); const d = S.b.length(); if (d > R) continue;
      S.b.y = 0; if (S.b.lengthSq() < 1e-4) S.b.set(0, 0, 1); S.b.normalize();
      e.hitCd = 0; G.hitEnemy(e, 'webbomb', S.b, null, 1 - d / R * 0.3);
      e.webbedT = 3.5;
    }
  },
  update(dt) { this.comboWatch(); this.updateBomb(dt); },
};
