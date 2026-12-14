// js/gameplay/ui.js - minimal gameplay UI: one short announcement line at a time (DOM on desktop, a lazy-follow
// world-space panel in VR), the pause / progress menu (desktop: P or losing pointer lock; VR: turn the left wrist
// to your face + X), and a world-space boss health bar.
import { G, THREE, S, clamp, smooth } from './core.js';

const CSS = `
#gpToast{position:fixed;left:50%;top:9%;transform:translateX(-50%);text-align:center;pointer-events:none;z-index:6;opacity:0;transition:opacity .35s;font-family:system-ui,Segoe UI,Arial,sans-serif}
#gpToast .t1{font-size:30px;font-weight:900;font-style:italic;letter-spacing:2px;text-shadow:0 0 8px #000,2px 2px 0 #000}
#gpToast .t2{font-size:15px;opacity:.9;margin-top:4px;text-shadow:0 0 6px #000,1px 1px 0 #000}
#gpToast.small .t1{font-size:20px}
#gpPause{position:fixed;inset:0;display:none;align-items:center;justify-content:center;z-index:20;background:rgba(5,6,12,.62);font-family:system-ui,Segoe UI,Arial,sans-serif;color:#fff}
#gpPause .card{min-width:420px;max-width:560px;background:rgba(15,17,28,.9);border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:22px 26px}
#gpPause h2{margin:0 0 4px;font-style:italic;letter-spacing:3px;color:#e62429}
#gpPause .row{display:flex;justify-content:space-between;margin:6px 0;font-size:15px}
#gpPause .bar{height:6px;background:rgba(255,255,255,.12);border-radius:3px;overflow:hidden;margin:4px 0 12px}
#gpPause .bar div{height:100%;background:#7fe0ff}
#gpPause ul{list-style:none;padding:0;margin:6px 0 14px;font-size:13px;line-height:1.55}
#gpPause li.off{opacity:.38}
#gpPause li b{color:#ffcf3f}
#gpPause button{font-size:16px;padding:9px 20px;margin:4px 6px 0 0;border:0;border-radius:8px;cursor:pointer;font-weight:700}
#gpPause .go{background:#e62429;color:#fff} #gpPause .alt{background:#2a2f44;color:#ddd}
#gpPause .keys{font-size:12px;opacity:.65;margin-top:10px}
`;

export const UI = {
  queue: [], cur: null, paused: false,
  init(Prog, getMissionInfo, resetAll, UNLOCKS) {
    this.Prog = Prog; this.info = getMissionInfo; this.resetAll = resetAll; this.UNLOCKS = UNLOCKS;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.toast = document.createElement('div'); this.toast.id = 'gpToast'; this.toast.innerHTML = '<div class="t1"></div><div class="t2"></div>'; document.body.appendChild(this.toast);
    // VR announcement panel (world space, lazily follows the head)
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256;
    this.vrTex = new THREE.CanvasTexture(cv); this.vrTex.colorSpace = THREE.SRGBColorSpace; this.vrCv = cv;
    this.vrPanel = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.4), new THREE.MeshBasicMaterial({ map: this.vrTex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
    this.vrPanel.renderOrder = 1002; this.vrPanel.visible = false; G.scene.add(this.vrPanel);
    // pause menu
    this.pause = document.createElement('div'); this.pause.id = 'gpPause'; document.body.appendChild(this.pause);
    addEventListener('keydown', e => {
      if (G.mode !== 'desktop') return;
      if (e.code === 'KeyP' || (e.code === 'Escape' && this.paused) || e.code === 'Tab') { e.preventDefault(); this.setPaused(!this.paused); }
    });
    document.addEventListener('pointerlockchange', () => {
      if (G.mode === 'desktop' && !document.pointerLockElement && this.hadLock && !this.paused) this.setPaused(true);
      this.hadLock = !!document.pointerLockElement;
    });
    // VR wrist menu
    const wc = document.createElement('canvas'); wc.width = 512; wc.height = 320;
    this.wTex = new THREE.CanvasTexture(wc); this.wTex.colorSpace = THREE.SRGBColorSpace; this.wCv = wc;
    this.wrist = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.1), new THREE.MeshBasicMaterial({ map: this.wTex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
    this.wrist.renderOrder = 1003; this.wrist.visible = false; this.wristA = 0; this.wristDrawT = 0;
    // boss bar (world-space sprite)
    const bc = document.createElement('canvas'); bc.width = 512; bc.height = 96;
    this.bTex = new THREE.CanvasTexture(bc); this.bTex.colorSpace = THREE.SRGBColorSpace; this.bCv = bc;
    this.bossBar = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.bTex, transparent: true, depthTest: false, fog: false })); this.bossBar.renderOrder = 996; this.bossBar.visible = false; G.scene.add(this.bossBar);
  },
  // kind: 'title' (mission start / complete), 'level', 'small' (xp, hints)
  announce(t1, t2 = '', color = '#ffffff', kind = 'title') {
    const dur = kind === 'small' ? 2.2 : 3.4;
    if (this.queue.length > 3) this.queue.shift();
    this.queue.push({ t1, t2, color, kind, dur });
  },
  showNext() {
    const a = this.cur = this.queue.shift(); a.t = 0;
    const t1 = this.toast.querySelector('.t1'), t2 = this.toast.querySelector('.t2');
    t1.textContent = a.t1; t1.style.color = a.color; t2.textContent = a.t2; this.toast.className = a.kind === 'small' ? 'small' : '';
    const g = this.vrCv.getContext('2d'); g.clearRect(0, 0, 1024, 256);
    g.textAlign = 'center'; g.lineWidth = 10; g.strokeStyle = 'rgba(0,0,0,0.85)';
    g.font = `italic 900 ${a.kind === 'small' ? 64 : 84}px system-ui, Arial`; g.fillStyle = a.color; g.strokeText(a.t1, 512, 110); g.fillText(a.t1, 512, 110);
    if (a.t2) { g.font = '600 44px system-ui, Arial'; g.lineWidth = 8; g.fillStyle = '#e8e8e8'; g.strokeText(a.t2, 512, 185); g.fillText(a.t2, 512, 185); }
    this.vrTex.needsUpdate = true;
    if (G.mode === 'vr') this.placeVR(true);
  },
  placeVR(snap) {
    const f = S.a.copy(G.camFwd); f.y = 0; if (f.lengthSq() < 1e-4) f.set(0, 0, -1); f.normalize();
    const target = S.b.copy(G.camWorld).addScaledVector(f, 2.3); target.y = G.camWorld.y + 0.35;
    if (snap) this.vrPanel.position.copy(target); else this.vrPanel.position.lerp(target, 0.06);
    this.vrPanel.lookAt(G.camWorld);
  },
  update(dt) {
    if (!this.cur && this.queue.length) this.showNext();
    const a = this.cur;
    if (a) {
      a.t += dt; const op = clamp(Math.min(a.t / 0.2, (a.dur - a.t) / 0.5), 0, 1);
      if (G.mode === 'vr') { this.toast.style.opacity = 0; this.vrPanel.visible = op > 0.01; this.vrPanel.material.opacity = op; this.placeVR(false); }
      else { this.toast.style.opacity = op; this.vrPanel.visible = false; }
      if (a.t > a.dur) { this.cur = null; this.toast.style.opacity = 0; this.vrPanel.visible = false; }
    }
    if (G.mode === 'vr') this.updateWrist(dt);
    else if (this.wrist.parent) this.wrist.visible = false;
  },
  // ---------------------------------------------------------------- pause / progress
  setPaused(on) {
    this.paused = on; G.paused = on;
    if (G.mode === 'desktop') {
      this.pause.style.display = on ? 'flex' : 'none';
      if (on) { this.renderPause(); if (document.pointerLockElement) document.exitPointerLock(); }
      else { try { const r = G.renderer.domElement.requestPointerLock && G.renderer.domElement.requestPointerLock(); if (r && r.catch) r.catch(() => { }); } catch (e) { } }
    }
    if (G.Sfx && G.Sfx.ctx) { if (on) G.Sfx.windG && (G.Sfx.windG.gain.value = 0); }
    this.drawWrist(true);
  },
  renderPause() {
    const P = this.Prog, st = P.st, nx = P.next(), mi = this.info();
    const lis = this.UNLOCKS.map(u => `<li class="${P.has(u.id) ? '' : 'off'}"><b>L${u.lvl}</b> ${u.name} - ${u.desc}</li>`).join('');
    this.pause.innerHTML = `<div class="card"><h2>PAUSED</h2>
      <div class="row"><span>${mi.title}</span><span style="opacity:.7">${mi.step}</span></div>
      <div class="row"><span>Level ${st.level}</span><span>${st.xp} XP${nx ? ' / next unlock at L' + nx.lvl : ''}</span></div>
      <div class="bar"><div style="width:${Math.round(P.levelFrac() * 100)}%"></div></div>
      <div class="row" style="font-size:13px;opacity:.8"><span>Missions ${st.missionsDone} | Crimes stopped ${st.crimes} | K.O.s ${st.kos}</span><span>Best combo ${st.bestCombo}</span></div>
      <ul>${lis}</ul>
      <button class="go" id="gpResume">Resume</button><button class="alt" id="gpReset">Reset progress</button>
      <div class="keys">P / Tab: pause and progress. Follow the red light column to the next crew; orange "!" = street crime nearby.</div></div>`;
    this.pause.querySelector('#gpResume').onclick = () => this.setPaused(false);
    const rb = this.pause.querySelector('#gpReset');
    rb.onclick = () => { if (rb.dataset.sure) { this.resetAll(); this.setPaused(false); } else { rb.dataset.sure = 1; rb.textContent = 'Click again to wipe progress'; } };
  },
  // VR: turn the inside of your left wrist toward your face -> progress panel; X toggles pause while it shows
  updateWrist(dt) {
    const h = G.hands[0];
    if (this.wrist.parent !== h.mesh) { h.mesh.add(this.wrist); this.wrist.position.set(0, -0.055, 0.15); this.wrist.rotation.set(Math.PI / 2, 0, Math.PI); }
    let want = 0;
    if (h.tracked || G.paused) {
      this.wrist.getWorldPosition(S.a); const n = S.b.set(0, 0, 1).applyQuaternion(this.wrist.getWorldQuaternion(S.q));
      const toHead = S.c.subVectors(G.camWorld, S.a); const d = toHead.length(); toHead.divideScalar(d);
      if (d < 0.75 && n.dot(toHead) > 0.55) want = 1;
    }
    if (this.paused) want = 1;
    this.wristA += (want - this.wristA) * Math.min(1, dt * 10);
    this.wrist.visible = this.wristA > 0.05; this.wrist.material.opacity = this.wristA;
    this.wristDrawT -= dt; if (this.wrist.visible && this.wristDrawT <= 0) { this.wristDrawT = 0.5; this.drawWrist(); }
    // X (left controller button 4) toggles pause while the panel is up
    const gp = h.gamepad, x = !!(gp && gp.buttons[4] && gp.buttons[4].pressed);
    if (x && !this.prevX && this.wristA > 0.5) this.setPaused(!this.paused);
    this.prevX = x;
  },
  drawWrist(force) {
    if (!this.wCv) return;
    const P = this.Prog, st = P.st, mi = this.info(), nx = P.next(), g = this.wCv.getContext('2d');
    g.clearRect(0, 0, 512, 320); g.fillStyle = 'rgba(12,14,24,0.88)'; g.beginPath(); g.roundRect ? g.roundRect(0, 0, 512, 320, 28) : g.rect(0, 0, 512, 320); g.fill();
    g.textAlign = 'left'; g.fillStyle = this.paused ? '#ffcf3f' : '#e62429'; g.font = 'italic 900 40px system-ui, Arial'; g.fillText(this.paused ? 'PAUSED' : 'WEB SLINGER', 26, 54);
    g.fillStyle = '#fff'; g.font = '700 30px system-ui, Arial'; g.fillText(mi.title, 26, 104);
    g.fillStyle = '#bbb'; g.font = '500 24px system-ui, Arial'; g.fillText(mi.step, 26, 138);
    g.fillStyle = '#fff'; g.font = '700 28px system-ui, Arial'; g.fillText('Level ' + st.level + '   ' + st.xp + ' XP', 26, 190);
    g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(26, 204, 460, 12); g.fillStyle = '#7fe0ff'; g.fillRect(26, 204, 460 * P.levelFrac(), 12);
    g.fillStyle = '#ccc'; g.font = '500 22px system-ui, Arial'; g.fillText(nx ? 'Next: L' + nx.lvl + ' ' + nx.name : 'All moves unlocked', 26, 252);
    g.fillStyle = '#888'; g.font = '500 20px system-ui, Arial'; g.fillText((this.paused ? 'X: resume' : 'X: pause') + '   crimes ' + st.crimes + '   best combo ' + st.bestCombo, 26, 294);
    this.wTex.needsUpdate = true;
  },
  // ---------------------------------------------------------------- boss bar
  bossBarUpdate(e, name) {
    if (!e || !e.alive || e.state === 'dead') { this.bossBar.visible = false; this.lastBossHp = -1; return; }
    const hp = Math.max(0, e.hp / e.hpMax);
    if (Math.abs(hp - (this.lastBossHp ?? -1)) > 0.004) {
      this.lastBossHp = hp; const g = this.bCv.getContext('2d'); g.clearRect(0, 0, 512, 96);
      g.textAlign = 'center'; g.font = 'italic 900 34px system-ui, Arial'; g.lineWidth = 7; g.strokeStyle = '#000'; g.fillStyle = '#ffcf3f'; g.strokeText(name, 256, 38); g.fillText(name, 256, 38);
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(56, 54, 400, 18); g.fillStyle = '#e62429'; g.fillRect(59, 57, 394 * hp, 12);
      this.bTex.needsUpdate = true;
    }
    const d = Math.max(3, e.center.distanceTo(G.camWorld)), s = clamp(d * 0.09, 1, 5);
    this.bossBar.position.set(e.p.x, e.p.y + 2.2 * e.scaleK + 0.25 * s, e.p.z); this.bossBar.scale.set(s, s * 0.1875, 1);
    this.bossBar.visible = true;
  },
};
