// js/gameplay/crimes.js - random street crimes you stumble upon while swinging: purse snatchers who run, muggings,
// shop burglaries (they bolt when they see you), ATM smash-and-grabs and car thefts. One at a time, spawned ahead of
// you 50-90 m away (away from the current mission), announced by sound (alarm / "Help!"), a small "!" marker only
// within 70 m. Stopping one = a little XP, the victim thanks you, police come and arrest the webbed crooks.
import { G, THREE, S, clamp, rand, pick, hdist, streetSite, Audio3D } from './core.js';
import { Encounter } from './encounter.js';
import { Enemies, KINDS } from './enemies.js';
import { CrimeMarker } from './fx.js';
import * as Props from './props.js';

export const CRIMES = {
  snatch:   { name: 'PURSE SNATCHER', xp: 70, facade: false, sound: 'help' },
  mugging:  { name: 'MUGGING', xp: 80, facade: true, sound: 'help' },
  burglary: { name: 'BURGLARY', xp: 90, facade: true, sound: 'bell' },
  atm:      { name: 'ATM SMASH', xp: 100, facade: true, sound: 'twotone' },
  carjack:  { name: 'CAR THEFT', xp: 90, facade: false, sound: 'car' },
};
const ORDER = ['snatch', 'mugging', 'burglary', 'atm', 'carjack'];

export const Crimes = {
  cur: null, old: [], nextT: 14, count: 0,
  init(Prog, UI, Missions) {
    this.Prog = Prog; this.UI = UI; this.M = Missions; this.marker = new CrimeMarker();
  },
  reset() { if (this.cur) this.end(this.cur, true); this.cur = null; for (const o of this.old) this.dispose(o); this.old = []; this.nextT = 14; },
  canSpawn() {
    const m = this.M.cur;
    if (m && (m.state === 'staged' || m.state === 'fight' || m.state === 'chase')) return false;
    return Enemies.free() >= 4;
  },
  spawn(type) {
    const P = G.P, def = CRIMES[type]; if (!def) return null;
    const ahead = S.a.set(P.v.x, 0, P.v.z); if (ahead.lengthSq() > 1) ahead.normalize();
    const avoid = []; if (this.M.cur) avoid.push({ x: this.M.cur.center.x, z: this.M.cur.center.z, r: 100 });
    const site = streetSite(P.p, 45, 90, { ahead, avoid, facade: def.facade }) || streetSite(P.p, 35, 120, { avoid, facade: def.facade });
    if (!site) return null;
    const c = new Encounter(new THREE.Vector3(site.x, 0, site.z));
    Object.assign(c, { type, def, site, state: 'staged', t: 0, engaged: false, shoutT: 0 });
    c.onTrigger = () => this.onTrigger(c);
    const F = this.M.frame(site), CH = G.city.CURB_H;
    const yawA = Math.atan2(-F.A.z, F.A.x), yawFace = Math.atan2(-F.N.x, -F.N.z);
    const place = (p, pos, yaw) => { p.group.position.copy(pos); p.group.rotation.y = yaw; c.props.push(p); return p; };
    if (type === 'snatch') {
      const vp = F.at(0, 5.4, CH); c.center.copy(vp);
      c.addVictim(vp.x, vp.z, yawFace + Math.PI, 'Idle');
      const e = c.spawn('runner', F.at(2.5, 3, 0)); if (e) { e.side = 1; c.runner = e; }
      c.state = 'fight'; c.triggered = true;
    } else if (type === 'mugging') {
      const vp = F.at(0, 6.3, CH); c.center.copy(vp);
      c.addVictim(vp.x, vp.z, yawFace + Math.PI, 'Kneel');
      for (let i = 0; i < 2; i++) { const p = F.at(i ? 1.1 : -1.1, 4.9, CH); c.spawn(i ? 'knife' : 'thug', p, { stage: { x: p.x, z: p.z, lx: vp.x, lz: vp.z, act: 'mug' }, notice: 24 }); }
    } else if (type === 'burglary') {
      const fp = F.at(0, 6.4, CH); c.center.copy(fp);
      Audio3D.glass(S.b.copy(fp).setY(1.5)); for (let i = 0; i < 3; i++) G.burst(S.b.set(fp.x + rand(-1, 1), 1 + rand(0, 1.5), fp.z), 14, 0xcfe8ff, 4, 0.6, 1);
      const n = Math.random() < 0.5 ? 1 : 2;
      for (let i = 0; i < n; i++) { const p = F.at(i ? 1.4 : -0.8, 5.8, CH); const e = c.spawn('burglar', p, { stage: { x: p.x, z: p.z, lx: fp.x + F.N.x * 2, lz: fp.z + F.N.z * 2, act: 'smash' }, notice: 30 }); if (e) { e.fleeing = true; e.side = i ? 1 : -1; } }
    } else if (type === 'atm') {
      const fp = F.at(0, 6.65, CH); c.center.copy(F.at(0, 5.6, CH));
      place(Props.atm({ smashed: true }), fp, yawFace);
      for (let i = 0; i < 2; i++) { const p = F.at(i ? 0.7 : -0.7, 5.7, CH); c.spawn(i ? 'thug' : 'knife', p, { stage: { x: p.x, z: p.z, lx: fp.x, lz: fp.z, act: 'smash' }, notice: 24 }); }
    } else if (type === 'carjack') {
      const cp = F.at(0, 3.4, 0); c.center.copy(cp);
      place(Props.car({ color: pick([0x7a1414, 0x1d2f55, 0xc8c2b0, 0x2f4a3a]), alarm: true }), cp, yawA);
      const d = F.at(0, 2.2, 0); c.spawn('thug', d, { stage: { x: d.x, z: d.z, lx: cp.x, lz: cp.z, act: 'smash' }, notice: 22 });
      const l = F.at(-3.5, 5, CH); c.spawn('knife', l, { stage: { x: l.x, z: l.z, lx: l.x - F.A.x * 5, lz: l.z - F.A.z * 5, act: null }, notice: 22 });
    }
    if (!c.enemies.length) { this.dispose(c); return null; }
    // the audio cue that makes you look
    if (def.sound === 'help') { Audio3D.shout(S.b.copy(c.center).setY(1.6), rand(0.95, 1.25)); Audio3D.say('Help!', hdist(c.center, P.p)); c.shoutT = 4; }
    else c.sounds.push(Audio3D.alarm(S.b.copy(c.center).setY(2.5), def.sound, def.sound === 'car' ? 0.08 : 0.1));
    c.onEnemyKO = () => { };
    this.cur = c; this.count++;
    if (G.mode === 'vr' || true) { /* no text on spawn: sound + marker only (minimal UI) */ }
    return c;
  },
  onTrigger(c) {
    c.engaged = true;
    for (const v of c.victims) if (v.state === 'cower' && c.type !== 'snatch') { /* stays down until saved */ }
    G.alarm(c.center);
  },
  end(c, quiet) {
    c.stopSounds(); c.releaseLive();
    this.old.push(c); this.cur = null; this.nextT = rand(16, 30);
  },
  dispose(c) { c.stopSounds(); c.releaseLive(); c.disposeProps(); c.freeVictims(); },
  update(dt, simDt) {
    const P = G.P;
    if (!this.cur) {
      this.nextT -= simDt;
      if (this.nextT <= 0) { if (this.canSpawn()) { const pool = ORDER.filter(t => t !== this.lastType); const t = this.count === 0 ? pick(['mugging', 'burglary', 'snatch']) : pick(pool); this.lastType = t; if (!this.spawn(t)) this.nextT = 3; } else this.nextT = 4; }
    }
    const c = this.cur;
    if (c) {
      c.t += simDt; c.updateVictims(simDt); for (const p of c.props) p.update(simDt);
      const d = c.playerDist();
      if (c.runner && c.runner.alive && c.runner.state !== 'dead') c.center.set(c.runner.p.x, c.runner.p.y, c.runner.p.z);
      // repeat the shout until you get close
      if (c.def.sound === 'help' && !c.engaged) { c.shoutT -= simDt; if (c.shoutT <= 0 && d > 15) { c.shoutT = rand(3.5, 5); const v = c.victims[0]; Audio3D.shout(v ? S.b.copy(v.person.pos).setY(1.6) : S.b.copy(c.center).setY(1.6)); } }
      if (d < 35) c.engaged = true;
      if (c.engaged) G.alarm(c.center);
      const live = c.live();
      if (live.length === 0 && c.kos > 0) this.success(c);
      else {
        // escape / ignored
        const runnerFar = c.runner && live.length && hdist(c.runner.p, P.p) > 130;
        const ignored = !c.engaged && c.t > 55 && d > 100;
        if (runnerFar || ignored || c.t > 120) { if (c.engaged) this.UI.announce('THEY GOT AWAY', '', '#aaaaaa', 'small'); for (const v of c.victims) { v.state = 'leave'; v.t = 0; v.yaw = v.person.yaw; } this.end(c, true); }
      }
    }
    this.marker.update(dt, this.cur ? S.c.copy(this.cur.center) : null, !!this.cur && (!this.cur.runner || this.cur.live().length > 0));
    for (const o of this.old) { o.updateVictims(simDt); for (const p of o.props) p.update(simDt); }
    this.old = this.old.filter(o => { if (o.playerDist() > 120 || this.old.length > 3) { this.dispose(o); return false; } return true; });
  },
  success(c) {
    const st = this.Prog.st; st.crimes++;
    Audio3D.small();
    this.UI.announce(c.def.name + ' STOPPED', '+' + c.def.xp + ' XP', '#ffcf3f', 'small');
    this.Prog.addXP(c.def.xp, 'crime');
    c.cheer();
    if (G.vehicles && G.vehicles.dispatchPolice && !c.policeCalled) { c.policeCalled = true; try { G.vehicles.dispatchPolice(c.center.clone()); } catch (e) { } }
    this.end(c, false);
  },
};
