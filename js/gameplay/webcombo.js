// js/gameplay/webcombo.js - two-web combos: put BOTH webs on one enemy (best right after an uppercut / launch), then
//   yank toward you        -> WEB-ZIP KICK (YOU launch along the webs feet-first into him: big launch hit)
//   yank down together     -> WEB SLAM   (whipped into the ground: shockwave staggers everyone near, big hit-stop)
//   yank apart / sideways  -> SWING THROW (swung around you and flung at the nearest other thug or into a wall)
// One web + yank is still the original Web Yank (index.html).
// VR: grip / pull back = zip kick, both controllers sharply down = slam, hands apart or both sideways = throw.
// Desktop: Shift = zip kick, G (or Shift+G) = slam, Shift + A / D = throw.
import { G, THREE, S, clamp, rand } from './core.js';
import { anim } from './enemies.js';

const HOLD = 0.12;   // short window after the grip edge so a simultaneous down / sideways yank wins over the zip kick

export const WebCombo = {
  act: null, pendAt: 0, hinted: false, keys: new Set(), lastG: -9,
  init(Prog, UI) {
    this.Prog = Prog; this.UI = UI;
    const M = G.MOVES;
    M.webslam = { name: 'WEB SLAM', dmg: 40, kb: 2, up: 4, stun: 1.4, heavy: true, color: '#ff5ad0', spark: 0xffb0f0 };
    M.shockwave = { name: 'SHOCKWAVE', dmg: 10, kb: 7, up: 6, stun: 1.0, heavy: true, color: '#d090ff', spark: 0xd0a0ff };
    M.swingthrow = { name: 'SWING THROW', dmg: 22, kb: 0, up: 0, stun: 1.4, heavy: true, color: '#ffa040', spark: 0xffc080 };
    M.throwhit = { name: 'BOWLED OVER', dmg: 18, kb: 9, up: 5, stun: 1.0, heavy: true, color: '#ffa040', spark: 0xffc080 };
    G.webCombo = h => this.hook(h);
    addEventListener('keydown', e => { if (G.mode !== 'desktop') return; this.keys.add(e.code); if (e.code === 'KeyG') this.lastG = G.gameTime; });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    // taut-web overlay (thicker, brighter, trembling) drawn while both webs hold an enemy
    const geo = new THREE.CylinderGeometry(0.028, 0.028, 1, 6, 1, true); geo.rotateX(Math.PI / 2); geo.translate(0, 0, 0.5);
    this.taut = [0, 1].map(() => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.6, 1.7), fog: false })); m.visible = false; m.frustumCulled = false; G.scene.add(m); return m; });
  },
  both() {
    const [a, b] = G.hands, wa = a.web, wb = b.web;
    return wa.active && wb.active && wa.kind === 'enemy' && wb.kind === 'enemy' && wa.enemy === wb.enemy && wa.enemy && wa.enemy.alive && wa.enemy.state !== 'dead' ? wa.enemy : null;
  },
  // called per hand from index.html handActions() for a hand whose web holds an enemy; true = skip the single yank
  hook(h) {
    if (this.act && h.web.enemy === this.act.e) return true;
    const e = this.both(); if (!e) { this.pendAt = 0; return false; }
    if (h.i === 1) return true;   // both hands handled once, on hand 0
    const P = G.P, [L, R] = G.hands;
    P.slamCd = Math.max(P.slamCd, 0.3);   // the down-yank must not trigger the player's own ground slam
    if (!this.hinted) { this.hinted = true; this.UI.announce('BOTH WEBS ON HIM', G.mode === 'vr' ? 'Pull = zip kick   Yank down = slam   Yank apart = throw' : 'Shift = zip kick   G = slam   Shift+A/D = throw', '#9fe8ff', 'small'); }
    const desk = G.mode === 'desktop';
    // gestures
    const down = L.velS.y < -2.2 && R.velS.y < -2.2 || (desk && G.gameTime - this.lastG < 0.25);
    const right = S.a.set(-G.camFwd.z, 0, G.camFwd.x).normalize();   // camera right (horizontal)
    const apart = R.velS.dot(right) - L.velS.dot(right), lat = (R.velS.dot(right) + L.velS.dot(right)) / 2;
    const side = desk ? ((L.grip || R.grip) && (this.keys.has('KeyA') || this.keys.has('KeyD')) ? (this.keys.has('KeyA') ? -1 : 1) : 0)
      : (apart > 3.5 ? (lat >= 0 ? 1 : -1) : Math.abs(lat) > 3 ? Math.sign(lat) : 0);
    const pullEdge = L.edge('grip') || R.edge('grip') || (!desk && (L.grip || R.grip) && (L.velS.dot(S.b.subVectors(e.center, L.pos).normalize()) < -1.5 || R.velS.dot(S.c.subVectors(e.center, R.pos).normalize()) < -1.5));
    if (down && this.Prog.has('webslam')) { this.pendAt = 0; this.start('slam', e); return true; }
    if (side && this.Prog.has('swingthrow')) { this.pendAt = 0; this.start('throw', e, side); return true; }
    if (pullEdge && !this.pendAt) this.pendAt = G.gameTime + HOLD;
    if (this.pendAt && G.gameTime >= this.pendAt) { this.pendAt = 0; this.start('zip', e); }
    return true;
  },
  start(type, e, side = 1) {
    const P = G.P, chest = G.chest;
    const airborne = !e.grounded;
    this.act = { type, e, t: 0, side, airborne, done: false };
    e.hitCd = 0; e.windup = 0;
    haptic(0.8, 60);
    if (type === 'zip') {   // launch the player along both webs, feet first (index.html's enemy zip: zipkick on arrival)
      P.zip = { kind: 'enemy', enemy: e, point: new THREE.Vector3(), t: 0 }; P.onWall = false; P.lunge = null; P.slamming = false;
      if (G.onLaunch) G.onLaunch(S.a.subVectors(e.center, G.chest).normalize(), 18, true);
      G.Sfx.zip(); G.Sfx.thwip();
      this.release(); this.end();
    } else if (type === 'slam') {
      this.act.phase = e.grounded ? 'lift' : 'down'; this.act.floor = G.groundHeightAt(e.p.x, e.p.z, e.p.y + 0.5);
      e.state = 'hit'; e.hitstun = 2; e.grounded = false; e.juggleT = 0;
      anim(e, 'launch');
      G.Sfx.whoosh(); G.Sfx.thwip();
    } else if (type === 'throw') {
      const dx = e.p.x - P.p.x, dz = e.p.z - P.p.z;
      this.act.ang = Math.atan2(dz, dx); this.act.r = clamp(Math.hypot(dx, dz), 2.4, 3.4);
      e.state = 'hit'; e.hitstun = 2; e.grounded = false; e.juggleT = 0;
      anim(e, 'yanked');
      G.Sfx.whoosh(); G.Sfx.zip();
    }
  },
  release() { for (const h of G.hands) if (h.web.active && h.web.kind === 'enemy') G.releaseWeb(h, true); },
  update(dt, simDt) {
    const a = this.act;
    // taut overlay
    const e0 = a && !a.done ? a.e : this.both();
    for (let i = 0; i < 2; i++) {
      const m = this.taut[i], h = G.hands[i];
      if (e0 && h.web.active && h.web.enemy === e0) {
        m.visible = true; m.position.copy(h.pos); const len = h.pos.distanceTo(e0.center); m.lookAt(e0.center);
        const k = a ? 1.6 + 0.4 * Math.sin(G.gameTime * 90) : 1 + 0.15 * Math.sin(G.gameTime * 50 + i);
        m.scale.set(k, k, len);
      } else m.visible = false;
    }
    // thrown enemies bowl over others
    for (const e of G.enemies) {
      if (!e.thrownT) continue;
      e.thrownT -= simDt;
      if (e.thrownT <= 0 || !e.alive || e.state === 'dead' && e.grounded) { e.thrownT = 0; continue; }
      for (const o of G.enemies) {
        if (o === e || !o.alive || o.state === 'dead') continue;
        if (o.center.distanceTo(e.center) < 1.4) {
          S.a.copy(e.v).setY(0).normalize(); o.hitCd = 0; G.hitEnemy(o, 'throwhit', S.a, null);
          e.hitCd = 0; if (e.state !== 'dead') G.hitEnemy(e, 'throwhit', S.a.negate(), null, 0.5);
          e.v.multiplyScalar(0.35); e.thrownT = 0; G.hitStop = Math.max(G.hitStop, 0.1); break;
        }
      }
    }
    if (!a) return;
    const e = a.e, P = G.P;
    a.t += simDt;
    if (!e.alive || (e.state === 'dead' && a.type !== 'slam')) { this.end(); return; }
    if (a.type === 'slam') {
      e.state = 'hit'; e.hitstun = 1.5;
      S.a.set(P.p.x - e.p.x, 0, P.p.z - e.p.z); const d = S.a.length(); if (d > 1e-3) S.a.divideScalar(d);
      if (a.phase === 'lift') {
        e.v.set(S.a.x * 2, 13, S.a.z * 2);
        if (a.t > 0.2 || e.p.y > a.floor + 2.6) { a.phase = 'down'; a.t = 0; G.Sfx.whoosh(); }
      } else {
        e.v.set(S.a.x * Math.min(4, d), -34, S.a.z * Math.min(4, d));
        if (e.p.y <= a.floor + 0.08 || (e.grounded && a.t > 0.04) || a.t > 0.7) this.slamImpact(e, a.floor);
      }
    } else if (a.type === 'throw') {
      // swing the enemy around you (1.3 turns' worth of arc in 0.45 s), webs taut
      const T = 0.45, f = Math.min(1, a.t / T), ang = a.ang + a.side * f * Math.PI * 1.35;
      const r = a.r, cx = P.p.x + Math.cos(ang) * r, cz = P.p.z + Math.sin(ang) * r, cy = P.p.y + 0.6 + Math.sin(f * Math.PI) * 1.2;
      const w = a.side * Math.PI * 1.35 / T * r;
      e.v.set(-Math.sin(ang) * w, 0, Math.cos(ang) * w); e.p.set(cx, cy, cz); e.center.set(cx, cy + 0.9, cz);
      e.state = 'hit'; e.hitstun = 2; e.juggleT = 0.3;
      if (f >= 1) this.throwRelease(e);
    }
  },
  slamImpact(e, floor) {
    const P = G.P, pos = S.d.set(e.p.x, floor + 0.1, e.p.z);
    e.hitCd = 0; G.hitEnemy(e, 'webslam', S.a.set(e.p.x - P.p.x, 0, e.p.z - P.p.z), null, this.act.airborne ? 1.25 : 1);
    if (e.state !== 'dead') { e.v.set(0, 5, 0); e.juggleT = 0.8; } else e.v.set(0, 3, 0);
    for (const o of G.enemies) {
      if (o === e || !o.alive || o.state === 'dead') continue;
      S.b.subVectors(o.p, pos); const dy = Math.abs(S.b.y); S.b.y = 0; const d = S.b.length();
      if (d < 6.5 && dy < 3) { o.hitCd = 0; G.hitEnemy(o, 'shockwave', d > 0.01 ? S.b.divideScalar(d) : S.b.set(0, 0, 1), null, 1 - d / 6.5 * 0.4); }
    }
    G.hitStop = Math.max(G.hitStop, 0.16); G.shake = 0.5; haptic(1, 180);
    G.ring(pos, 56, 0xb8a890, 12); G.ring(pos, 36, 0xff8ae0, 8); G.burst(pos, 50, 0xa89880, 6, 0.9, 0.25);
    G.Sfx.slam(); G.Sfx.punch(true);
    this.release(); this.end();
  },
  throwRelease(e) {
    const P = G.P;
    // aim: the nearest other thug within 70 deg of where you look, else straight ahead
    const f = S.a.copy(G.camFwd).setY(0).normalize(); let best = null, bs = 1e9;
    for (const o of G.enemies) {
      if (o === e || !o.alive || o.state === 'dead') continue;
      S.b.subVectors(o.center, e.center); const d = S.b.length(); if (d > 28 || d < 1) continue;
      S.b.y = 0; S.b.normalize(); const ang = Math.acos(clamp(S.b.dot(f), -1, 1)); if (ang < 70 * Math.PI / 180 && d + ang * 6 < bs) { bs = d + ang * 6; best = o; }
    }
    const dir = best ? S.c.subVectors(best.center, e.center).setY(0).normalize() : S.c.copy(f);
    G.hitEnemy(e, 'swingthrow', dir, null);
    e.v.set(dir.x * 24, 4, dir.z * 24); e.grounded = false; e.juggleT = 0; e.thrownT = 1.3; e.hitstun = 1.4;
    anim(e, 'thrown');
    G.Sfx.whoosh(); haptic(0.9, 80);
    this.release(); this.end();
  },
  end() { if (this.act) this.act.done = true; this.act = null; },
};
function haptic(v, ms) { for (const h of G.hands) { const gp = h.gamepad; try { if (gp && gp.hapticActuators && gp.hapticActuators[0]) gp.hapticActuators[0].pulse(v, ms); } catch (e) { } } }
