// js/gameplay/missions.js - the main-encounter chain ("bad guy groups"). One mission at a time, marked by the beacon.
// travel (beacon) -> staged (crew visible doing their thing, within 150 m) -> fight (waves) -> complete (slow-mo, XP,
// police) -> next lead. After the five story missions, "heat" remixes keep coming with more and tougher enemies.
import { G, THREE, S, clamp, rand, pick, hdist, smooth, streetSite, roofSite, inCity, Audio3D, gooTex, lines } from './core.js';
import { Encounter } from './encounter.js';
import { Enemies, KINDS } from './enemies.js';
import { Beacon, Chevron } from './fx.js';
import * as Props from './props.js';

export const MISSIONS = [
  { id: 'corner', title: 'CORNER CREW', line: 'A gang is mugging someone. Take them down.', site: 'street', dist: [95, 150],
    waves: [['thug', 'thug', 'thug', 'thug'], ['thug', 'knife', 'knife']], xp: 300 },
  { id: 'atm', title: 'NIGHT DEPOSIT', line: 'Robbers are cracking an ATM. Watch the knives.', site: 'facade', dist: [150, 230],
    waves: [['knife', 'thug', 'knife', 'thug'], ['gunner', 'thug', 'knife', 'thug']], xp: 450 },
  { id: 'roof', title: 'ROOFTOP DEAL', line: 'Shooters on the roof: dodge the laser, web-yank them.', site: 'roof', dist: [150, 240],
    waves: [['gunner', 'thug', 'thug', 'gunner', 'knife'], ['brute', 'thug', 'knife']], xp: 600 },
  { id: 'van', title: 'ARMORED VAN', line: 'Heist crew escaping. Web-shoot the van to stop it.', site: 'street', dist: [140, 210], van: true,
    waves: [['brute', 'gunner', 'knife', 'thug'], ['gunner', 'thug', 'knife', 'thug']], xp: 750 },
  { id: 'boss', title: 'THE BULLDOZER', line: 'The crew boss. He blocks punches: yank, slam, counter.', site: 'roof', big: true, dist: [170, 260], boss: true,
    waves: [['thug', 'thug', 'gunner', 'knife']], adds: [['thug', 'gunner', 'knife'], ['brute', 'gunner', 'thug']], xp: 1200 },
];
const STORY = MISSIONS.length;

export const Missions = {
  cur: null, old: [], slowmo: 0, nextT: 0,
  init(Prog, UI) {
    this.Prog = Prog; this.UI = UI;
    this.beacon = new Beacon(0xff3b22); this.chevron = new Chevron();
  },
  info() {
    const m = this.cur, st = this.Prog.st;
    if (!m) return { title: st.mission >= STORY ? 'CITY HEAT ' + (st.heat + 1) : 'Next lead incoming', step: '' };
    const step = m.state === 'travel' ? Math.round(m.playerDist()) + ' m away - follow the red light' : m.state === 'chase' ? 'Stop the van (' + (m.van ? m.van.strands : 0) + '/4 webs)' : m.state === 'done' ? 'Busted!' : 'Wave ' + (m.wave + 1) + ' / ' + m.def.waves.length + (m.def.boss ? ' + boss' : '');
    return { title: (m.heat ? 'HEAT ' + m.heat + ': ' : 'MISSION ' + (m.index + 1) + '/' + STORY + ': ') + m.def.title, step };
  },
  reset() {
    if (this.cur) this.abandon(this.cur);
    for (const o of this.old) o.disposeProps(); this.old = [];
    this.cur = null; this.nextT = 1.2; this.slowmo = 0; G.timeScale = 1;
  },
  // ---------------------------------------------------------------- build a mission
  def(index) {
    if (index < STORY) return { def: MISSIONS[index], heat: 0 };
    const heat = index - STORY + 1, base = MISSIONS[(heat - 1) % 4];
    const up = k => k === 'thug' && Math.random() < 0.3 + heat * 0.05 ? pick(['knife', 'gunner']) : k;
    const waves = base.waves.map(w => w.map(up).concat(heat > 1 ? ['thug'] : []).concat(heat > 3 ? ['knife'] : []));
    if (heat >= 2) waves.push(heat >= 4 ? ['brute', 'gunner', 'knife', 'brute'] : ['brute', 'gunner', 'knife']);
    return { def: Object.assign({}, base, { waves, xp: base.xp + 150 * heat, title: base.title }), heat };
  },
  assign(index, opts = {}) {
    const { def, heat } = this.def(index);
    const P = G.P, avoid = this.old.map(o => ({ x: o.center.x, z: o.center.z, r: 70 }));
    let site = null;
    const [d0, d1] = opts.near ? [40, 90] : def.dist;
    for (let k = 0; k < 4 && !site; k++) {
      const a = d0 * (1 - k * 0.2), b = d1 * (1 + k * 0.3);
      site = def.site === 'roof' ? roofSite(P.p, a, b, { avoid, biggest: def.big, minH: def.big ? 12 : 14, maxH: def.big ? 40 : 48, minSize: def.big ? 20 : 11 })
        : streetSite(P.p, a, b, { avoid, facade: def.site === 'facade' });
    }
    if (!site) { site = streetSite({ x: 0, z: 0 }, 0, 400, {}); def.site = 'street'; }
    const m = new Encounter(new THREE.Vector3(site.x, site.y || 0, site.z));
    Object.assign(m, { index, def, heat, site, wave: 0, waveT: 0, addsDone: 0, boss: null });
    m.onTrigger = () => this.onTrigger(m);
    m.onEnemyKO = e => this.onKO(m, e);
    m.state = 'travel';
    this.cur = m;
    this.buildProps(m);
    this.beacon.place(m.center.x, m.center.y, m.center.z); this.beacon.show(true);
    if (!opts.silent) { this.UI.announce(m.heat ? 'NEW LEAD - HEAT ' + m.heat : 'NEW LEAD', def.title + ' - follow the red light', '#ff6a50', 'small'); Audio3D.lead(); }
    return m;
  },
  // street frame helpers: u = along the street, v = across (towards the facade side)
  frame(site) {
    const A = site.axis === 0 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0), N = site.axis === 0 ? new THREE.Vector3(site.side, 0, 0) : new THREE.Vector3(0, 0, site.side);
    const O = site.axis === 0 ? new THREE.Vector3(site.line, 0, site.along) : new THREE.Vector3(site.along, 0, site.line);
    return { A, N, O, at: (u, v, y = 0) => new THREE.Vector3().copy(O).addScaledVector(A, u).addScaledVector(N, v).setY(y) };
  },
  buildProps(m) {
    const s = m.site, id = m.def.id;
    const place = (p, pos, yaw) => { p.group.position.copy(pos); p.group.rotation.y = yaw; m.props.push(p); return p; };
    if (s.axis !== undefined) {
      const F = m.F = this.frame(s);
      if (id === 'corner') {
        m.center.copy(F.at(0, 5.0, 0)); m.focus = F.at(0, 5.6);
        const yawA = Math.atan2(-F.A.z, F.A.x);
        place(Props.car({ burning: true }), F.at(9, -2.6), yawA + 0.25);
        place(Props.barrelFire(18), F.at(-6, 5.8, G.city.CURB_H), 0);
      } else if (id === 'atm') {
        m.center.copy(F.at(0, 5.6, 0));
        const yawFace = Math.atan2(-F.N.x, -F.N.z);   // ATM's +z faces the street (away from the facade)
        place(Props.atm({ smashed: true }), F.at(0, 6.65, G.city.CURB_H), yawFace);
        place(Props.car({ color: 0x1d2f55, alarm: true }), F.at(-7, 2.3), Math.atan2(-F.A.z, F.A.x));
        m.focus = F.at(0, 6.2);
      } else if (id === 'van') {
        m.center.copy(F.at(0, 2.3, 0));
        const v = Props.armoredVan(); m.props.push(v);
        m.van = { prop: v, x: 0, z: 0, fx: 0, fz: 0, yaw: 0, speed: 0, strands: 0, state: 'parked', node: '', webs: [], kickCd: 0 };
        // parked in the lane on the near side, facing along +A
        const p0 = F.at(0, 2.3); m.van.x = p0.x; m.van.z = p0.z; m.van.fx = F.A.x; m.van.fz = F.A.z;
        m.van.axis = s.axis; m.van.dir = 1; m.van.line = s.line;
        m.focus = F.at(-4, 2.3);
      } else {
        m.center.copy(F.at(0, 4.5, 0)); m.focus = F.at(0, 4.5);
      }
    } else {   // roof
      const y = s.y;
      m.focus = new THREE.Vector3(s.x, y, s.z);
      if (m.def.id === 'boss') place(Props.bossYard(s.hw - 1.5, s.hd - 1.5), new THREE.Vector3(s.x, y, s.z), 0);
      else place(Props.deal(), new THREE.Vector3(s.x, y, s.z), Math.random() * 6.28);
    }
  },
  // crew appears when the player gets within 150 m: they are doing their thing, the beacon still marks them
  stage(m) {
    const s = m.site, id = m.def.id, w = m.def.waves[0];
    if (Enemies.free() < w.length + (m.def.boss ? 1 : 0)) return false;
    m.state = 'staged'; m.wave = 0;
    if (s.axis !== undefined) {
      const F = m.F;
      if (id === 'corner') {
        const v = m.addVictim(m.focus.x, m.focus.z, Math.atan2(-F.N.x, -F.N.z), 'Kneel');
        w.forEach((k, i) => { const a = (i / (w.length - 1) - 0.5) * 2.2, p = F.at(Math.sin(a) * 1.9, 5.6 - Math.cos(a) * 1.9, G.city.CURB_H); m.spawn(k, p, { stage: { x: p.x, z: p.z, lx: m.focus.x, lz: m.focus.z, act: i < 2 ? 'mug' : null } }); });
      } else if (id === 'atm') {
        const a = F.at(0, 6.4); m.sounds.push(Audio3D.alarm(S.a.copy(a).setY(3), 'twotone', 0.12));
        w.forEach((k, i) => { const p = i < 2 ? F.at(i ? 0.7 : -0.7, 5.6, G.city.CURB_H) : F.at(i === 2 ? -4 : 4, 3.2); m.spawn(k, p, { stage: { x: p.x, z: p.z, lx: i < 2 ? a.x : p.x - F.N.x * 5, lz: i < 2 ? a.z : p.z - F.N.z * 5, act: i < 2 ? 'smash' : null } }); });
      } else if (id === 'van') {
        // crew loading the van; they jump in and drive off when they spot you
        w.forEach((k, i) => { const p = F.at(-4.2 - (i % 2) * 1.2, 2.3 + (i < 2 ? -1 : 1) * 0.9); m.spawn(k, p, { stage: { x: p.x, z: p.z, lx: m.van.x, lz: m.van.z, act: null }, notice: 34 }); });
      }
    } else {
      const R = Math.min(s.hw, s.hd) - 1.6;
      if (m.def.boss) {
        m.boss = m.spawn('boss', new THREE.Vector3(s.x, s.y, s.z), { roof: s.b, stage: { x: s.x, z: s.z, lx: s.x + 1, lz: s.z }, notice: 30 });
      }
      w.forEach((k, i) => {
        const a = i / w.length * 6.28 + 0.4, r = k === 'gunner' ? R : R * 0.55, p = new THREE.Vector3(s.x + Math.cos(a) * r, s.y, s.z + Math.sin(a) * r);
        const look = k === 'gunner' ? { lx: p.x + Math.cos(a) * 5, lz: p.z + Math.sin(a) * 5 } : { lx: s.x, lz: s.z };
        m.spawn(k, p, { roof: s.b, stage: { x: p.x, z: p.z, lx: look.lx, lz: look.lz, act: null }, notice: k === 'gunner' ? 40 : 30 });
      });
    }
    return true;
  },
  onTrigger(m) {
    Audio3D.start();
    this.UI.announce((m.heat ? 'HEAT ' + m.heat + ': ' : '') + m.def.title, m.def.line, '#ff4a3a', 'title');
    if (m.def.van && m.van.state === 'parked') {   // crew jumps in, the van takes off
      for (const e of m.enemies) if (e.alive && e.state !== 'dead') { G.burst(e.center, 6, 0xcccccc, 2, 0.3, 0.5); Enemies.release(e); }
      m.enemies = []; m.van.state = 'drive'; m.van.speed = 0; m.state = 'chase';
      this.UI.announce('STOP THE VAN', G.mode === 'vr' ? 'Web-shoot it 4 times (thumbstick click)' : 'Web-shoot it 4 times (F)', '#ffcf3f', 'small');
      return;
    }
    for (const v of m.victims) { v.state = 'cower'; }
    G.alarm(m.center);
  },
  onKO(m, e) {
    if (e.kind === 'boss') { this.UI.bossBarUpdate(null); }
  },
  nextWave(m) {
    const s = m.site, w = m.def.waves[m.wave];
    if (Enemies.free() < 1) return false;
    m.state = 'fight';
    w.forEach((k, i) => {
      let p;
      if (s.axis !== undefined) { const side = i % 2 ? 1 : -1, F = m.F; p = F.at(side * rand(18, 26), rand(-2, 4.5)); if (G.insideBuilding(S.a.copy(p).setY(1))) p = F.at(side * 20, 0); }
      else { const a = Math.random() * 6.28; p = new THREE.Vector3(s.x + Math.cos(a) * (s.hw - 1), s.y, s.z + Math.sin(a) * (s.hd - 1)); }
      const e = m.spawn(k, p, { roof: s.axis === undefined ? s.b : -1 });
      if (e) G.burst(S.a.copy(p).setY(p.y + 1), 10, 0x999999, 3, 0.4, 0.5);
    });
    this.UI.announce('MORE INCOMING', 'Wave ' + (m.wave + 1) + ' / ' + m.def.waves.length, '#ffb070', 'small');
    return true;
  },
  // ---------------------------------------------------------------- per frame
  update(dt, simDt) {
    // completion slow-mo (real time)
    if (this.slowmo > 0) { this.slowmo -= dt; G.timeScale = this.slowmo > 0.5 ? 0.28 : 0.28 + (0.5 - this.slowmo) / 0.5 * 0.72; if (this.slowmo <= 0) G.timeScale = 1; }
    const m = this.cur;
    if (!m) { this.nextT -= dt; if (this.nextT <= 0) this.assign(this.Prog.st.mission); this.beacon.update(dt); this.chevron.update(dt, null, false); this.tidyOld(); return; }
    m.t += simDt; m.updateVictims(simDt);
    for (const p of m.props) p.update(simDt);
    const d = m.playerDist();
    if (m.state === 'travel') {
      if (d < 150 && this.stage(m)) { /* staged */ }
    } else if (m.state === 'staged') {
      if (d > 260) this.unstage(m);
    } else if (m.state === 'chase') {
      this.updateVan(m, simDt);
    } else if (m.state === 'fight') {
      if (d > 300) { this.unstage(m); }
      else if (m.live().length === 0) {
        m.waveT += simDt;
        const more = m.wave + 1 < m.def.waves.length;
        if (m.def.boss && m.boss && m.boss.alive && m.boss.state !== 'dead') { /* boss still up: adds handled below */ }
        else if (more && m.waveT > 1.4) { m.wave++; m.waveT = 0; this.nextWave(m); }
        else if (!more) this.complete(m);
      } else m.waveT = 0;
      // boss adds at 66% / 33%
      if (m.boss && m.boss.alive && m.boss.state !== 'dead' && m.def.adds) {
        const f = m.boss.hp / m.boss.hpMax;
        if ((m.addsDone === 0 && f < 0.66) || (m.addsDone === 1 && f < 0.33)) {
          const w = m.def.adds[m.addsDone++]; const s = m.site;
          w.forEach(k => { const a = Math.random() * 6.28, p = new THREE.Vector3(s.x + Math.cos(a) * (s.hw - 1), s.y, s.z + Math.sin(a) * (s.hd - 1)); m.spawn(k, p, { roof: s.b }); });
          this.UI.announce('GET HIM, BOYS!', 'Bulldozer calls for backup', '#ff8a3d', 'small');
        }
      }
    }
    if (m.boss) this.UI.bossBarUpdate(m.state === 'fight' && m.boss.owner === m ? m.boss : null, 'THE BULLDOZER');
    // beacon follows the van while it runs; marks the crew otherwise
    const bp = m.van && m.state === 'chase' ? S.c.set(m.van.x, 0, m.van.z) : m.center;
    this.beacon.place(bp.x, bp.y, bp.z);
    this.beacon.show(m.state !== 'done' && (m.state !== 'fight' || d > 60));
    this.beacon.update(dt);
    this.chevron.update(dt, S.d.set(bp.x, bp.y + 10, bp.z), m.state !== 'done' && d > 60);
    if (m.state === 'done') { m.doneT += dt; if (m.doneT > 5) { this.old.push(m); this.cur = null; this.nextT = 1.5; } }
    this.tidyOld();
  },
  tidyOld() {
    for (const o of this.old) { o.updateVictims(G.gameTime ? 1 / 60 : 0); for (const p of o.props) p.update(1 / 60); }
    // remove finished scenes once out of sight range
    this.old = this.old.filter(o => { if (o.playerDist() > 130 || this.old.length > 3) { o.disposeProps(); o.freeVictims(); o.stopSounds(); return false; } return true; });
  },
  unstage(m) {   // player left: put the crew away, keep the lead
    m.releaseLive(); m.freeVictims(); m.stopSounds(); m.state = 'travel'; m.triggered = false; m.wave = 0; m.addsDone = 0; m.boss = null;
    if (m.van) { const F = m.F, p0 = F.at(0, 2.3); Object.assign(m.van, { x: p0.x, z: p0.z, fx: F.A.x, fz: F.A.z, axis: m.site.axis, dir: 1, line: m.site.line, speed: 0, strands: 0, state: 'parked', node: '' }); m.van.prop.doorOpen = 0; m.van.prop.smoke.mesh.visible = false; }
    this.UI.bossBarUpdate(null);
  },
  abandon(m) { m.releaseLive(); m.disposeProps(); m.freeVictims(); m.stopSounds(); this.UI.bossBarUpdate(null); },
  complete(m) {
    m.state = 'done'; m.doneT = 0; m.stopSounds();
    const st = this.Prog.st;
    this.slowmo = 1.7; G.hitStop = 0.12;
    Audio3D.win();
    this.UI.announce(m.def.title + ' BUSTED', '+' + m.def.xp + ' XP', '#7fff9f', 'title');
    this.Prog.addXP(m.def.xp, 'mission');
    st.missionsDone++;
    st.mission = m.index + 1; if (m.heat) st.heat = m.heat;
    if (m.index + 1 === STORY) this.UI.announce('THE CREW IS FINISHED', 'The city heats up: tougher crews from now on', '#ffcf3f', 'title');
    this.Prog.save();
    m.cheer();
    if (G.vehicles && G.vehicles.dispatchPolice && !m.policeCalled) { m.policeCalled = true; try { G.vehicles.dispatchPolice(m.center.clone()); } catch (e) { console.warn(e); } }
    this.UI.bossBarUpdate(null);
  },
  // ---------------------------------------------------------------- the armored van chase
  updateVan(m, dt) {
    const v = m.van, prop = v.prop, F = m.F, c = G.city, L = lines();
    v.kickCd -= dt;
    if (v.state === 'drive') {
      const target = 13 * (1 - v.strands / 4);
      v.speed += (target - v.speed) * Math.min(1, dt * 1.5);
      // move along the current street
      const step = v.speed * dt;
      const along = v.axis === 0 ? v.z : v.x;
      const next = along + v.dir * step;
      // crossing a cross-street centre line: maybe turn
      for (const n of L) {
        if ((along - n) * (next - n) <= 0 && v.node !== n + ':' + v.line) {
          v.node = n + ':' + v.line;
          const opts = [];
          const cur = { axis: v.axis, dir: v.dir, line: v.line };
          if (Math.abs(n + v.dir * 30) < c.HALF - 4) opts.push(cur, cur);   // straight (weighted)
          for (const dd of [1, -1]) if (Math.abs(v.line + dd * 30) < c.HALF - 4) opts.push({ axis: 1 - v.axis, dir: dd, line: n });
          // prefer turns that keep away from the player
          const o = opts.length ? opts[Math.floor(Math.random() * opts.length)] : { axis: v.axis, dir: -v.dir, line: v.line };
          if (o.axis !== v.axis) { if (v.axis === 0) v.z = n; else v.x = n; v.axis = o.axis; v.line = o.line; v.dir = o.dir; v.node = n + ':' + v.line; }
          else v.dir = o.dir;
          break;
        }
      }
      if (v.axis === 0) { v.z += v.dir * step; v.x += ((v.line - v.dir * 2.3) - v.x) * Math.min(1, dt * 3); v.fx += (0 - v.fx) * Math.min(1, dt * 5); v.fz += (v.dir - v.fz) * Math.min(1, dt * 5); }
      else { v.x += v.dir * step; v.z += ((v.line + v.dir * 2.3) - v.z) * Math.min(1, dt * 3); v.fz += (0 - v.fz) * Math.min(1, dt * 5); v.fx += (v.dir - v.fx) * Math.min(1, dt * 5); }
      v.yaw = Math.atan2(-v.fz, v.fx);
      // web-shots stick to it (with a little homing so it is fair at speed)
      const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw);
      for (const s of G.shots) {
        if (!s.alive) continue;
        const dx = s.p.x - v.x, dz = s.p.z - v.z, d = Math.hypot(dx, dz);
        if (!s.target && d < 70 && d > 2) { S.a.set(v.x - s.p.x, 1.4 - s.p.y, v.z - s.p.z).normalize(); if (S.a.dot(S.b.copy(s.v).normalize()) > 0.9) s.v.lerp(S.a.multiplyScalar(45), Math.min(1, dt * 10)); }
        const lx = dx * cy - dz * sy, lz = dx * sy + dz * cy;   // into van space (+x forward)
        if (Math.abs(lx + 0.3) < 3.4 && Math.abs(lz) < 1.5 && s.p.y < 3.2) { s.alive = false; s.m.visible = false; this.vanHit(m, 1); }
      }
      // swing-kick / slam into it
      const P = G.P, pd = Math.hypot(P.p.x - v.x, P.p.z - v.z);
      if (pd < 4 && P.p.y < 4.5 && v.kickCd <= 0 && (P.v.length() > 12 || P.slamming)) { v.kickCd = 1; this.vanHit(m, P.slamming ? 2 : 1); P.v.multiplyScalar(-0.3); P.v.y = 8; }
      if (v.strands >= 4) this.vanStop(m);
    } else if (v.state === 'stopped') {
      prop.doorOpen = Math.min(1, prop.doorOpen + dt * 2.5);
      v.t += dt;
      if (v.t > 0.5 && !v.out) {
        v.out = true;
        const w = m.def.waves[0], cy = Math.cos(v.yaw), sy = Math.sin(v.yaw);
        w.forEach((k, i) => { const lx = -3.6 - i * 0.6, lz = (i % 2 ? 1 : -1) * 0.8; const p = new THREE.Vector3(v.x + lx * cy + lz * sy, 0, v.z - lx * sy + lz * cy); const e = m.spawn(k, p); if (e) { e.v.set(-cy * 4, 3, sy * 4); e.grounded = false; } });
        m.state = 'fight'; m.wave = 0; m.triggered = true;
        G.alarm(S.a.set(v.x, 0, v.z));
      }
    }
    prop.group.position.set(v.x, 0, v.z); prop.group.rotation.y = v.yaw;
    // dragging web strands
    for (const wb of v.webs) {
      const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw), rx = v.x - cy * 3, rz = v.z + sy * 3;
      wb.anchor.set(rx - cy * 6 + wb.off * sy, 0.05, rz + sy * 6 + wb.off * cy);
      wb.m.position.set(rx + wb.off * 0.2 * sy, 1.4 + wb.h, rz + wb.off * 0.2 * cy); wb.m.lookAt(wb.anchor); wb.m.scale.set(1, 1, wb.m.position.distanceTo(wb.anchor));
    }
  },
  vanHit(m, n) {
    const v = m.van; if (v.state !== 'drive') return;
    const before = v.strands; v.strands = Math.min(4, v.strands + n);
    for (let i = before; i < v.strands; i++) {
      v.prop.addGoo(gooTex());
      const geo = new THREE.CylinderGeometry(0.03, 0.03, 1, 4, 1, true); geo.rotateX(Math.PI / 2); geo.translate(0, 0, 0.5);
      const mm = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xf4f4f4 })); mm.frustumCulled = false; v.prop.group.parent.add(mm);
      v.webs.push({ m: mm, anchor: new THREE.Vector3(), off: rand(-2, 2), h: rand(-0.5, 0.5) });
    }
    G.Sfx.thwip(); G.Sfx.punch(true); G.shake = 0.12;
    G.popup('VAN WEBBED ' + v.strands + '/4', S.a.set(v.x, 3.6, v.z), '#ffffff', 1);
  },
  vanStop(m) {
    const v = m.van; v.state = 'stopped'; v.t = 0; v.out = false; v.speed = 0;
    v.prop.smoke.mesh.visible = true; G.Sfx.slam(); G.shake = 0.3;
    G.burst(S.a.set(v.x, 0.5, v.z), 30, 0xbbbbbb, 5, 0.6, 0.3);
    this.UI.announce('VAN STOPPED', 'Here comes the crew', '#ffcf3f', 'small');
    // move the encounter centre to where the van stopped (waves come from there)
    m.center.set(v.x, 0, v.z);
    const ax = Math.abs(v.fx) > 0.5 ? 1 : 0;
    m.site = Object.assign({}, m.site, { axis: ax, line: ax === 0 ? v.line : v.line, along: ax === 0 ? v.z : v.x, side: 1 });
    m.F = this.frame(m.site);
    for (const wb of v.webs) { wb.m.parent && wb.m.parent.remove(wb.m); } v.webs = [];
  },
};
