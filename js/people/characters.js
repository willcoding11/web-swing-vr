// Characters: puts real people (js/people/fighter.js) on index.html's enemy pool and drives their animation from
// the enemy state that index.html / js/gameplay/enemies.js already simulate. Nothing in those files changes:
//
//   window.game.characters.setEnemyKind(e, kind|null)   called by enemies.js applyKind / release (existing hook)
//   window.game.characters.update(dt)                   called once per frame by index.html after updateVisuals
//   window.game.people.makeCriminal(type)               spec for 'thug' | 'knife' | 'brute' | 'gunner' | 'boss' | 'runner' | 'burglar'
//   window.game.people.anim(e)                          -> { play(state, opts), fighter, auto }  explicit control
//                                                         (play() suspends the automatic mapping until the state ends,
//                                                         or set .auto = false to drive everything yourself)
//
// Automatic mapping (per frame, from the enemy fields):
//   e.windup start -> jab / cross / hook / kick chosen per kind, wind-up stretched over e.windup so the strike lands
//   exactly when the counter window closes; e.flash rising = a hit: light -> additive flinch, heavy -> stagger,
//   e.v.y > 5 -> launch / juggle, landing -> knockdown (face up / face down), hitstun over -> get-up (the enemy is
//   kept in 'hit' until it is back on its feet); webbedT -> struggle; 'yanked' -> flail; 'dead' -> ragdoll (pinned
//   K.O.s keep struggling); staged crimes: act 'smash' -> chopping at the ATM / window, 'mug' -> guard
import * as THREE from 'three';
import { People } from './people.js';
import { Fighter } from './fighter.js';

const G = (window.game = window.game || {});
const _v = new THREE.Vector3(), _d = new THREE.Vector3();
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// enemy kind -> look (criminal index or 'burglar') and attack mix
const KIND = {
  thug: { looks: [0, 1, 3, 5, 4], attacks: [['jab', 3], ['cross', 3], ['hook', 2], ['kick', 1]] },
  knife: { looks: [1], attacks: [['hook', 3], ['jab', 2]] },
  brute: { looks: [2], attacks: [['hook', 3], ['kick', 2], ['cross', 1]] },
  gunner: { looks: [5], attacks: [['jab', 1]] },
  boss: { looks: [2], attacks: [['hook', 2], ['kick', 1]] },
  runner: { looks: ['burglar'], attacks: [['hook', 1]] },
  burglar: { looks: ['burglar'], attacks: [['hook', 2], ['jab', 1]] },
};
const wpick = (list) => { const t = list.reduce((s, x) => s + x[1], 0); let r = Math.random() * t; for (const [v, w] of list) if ((r -= w) <= 0) return v; return list[0][0]; };

export function makeCriminal(type = 'thug', rng = Math.random) {
  const K = KIND[type] || KIND.thug, look = K.looks[Math.floor(rng() * K.looks.length)];
  const spec = look === 'burglar' ? People.burglar(rng) : People.criminal(look, rng);
  spec.look = look;
  return spec;
}

export const Characters = {
  recs: new Map(),        // enemy -> rec
  free: new Map(),        // look -> [Fighter]
  scene: null, enabled: true, stats: { fighters: 0, active: 0 },
  init(scene, opts = {}) {
    this.scene = scene; this.opts = opts;
    G.characters = this;
    // (enemies.js may already have claimed enemies before we loaded: pick them up)
    for (const e of G.enemies || []) if (e.alive && e.kind) this.setEnemyKind(e, e.kind);
  },
  // pre-build the fighter variants (geometry + one fighter per look) a little at a time
  prewarm(looks = [0, 1, 2, 3, 4, 5, 'burglar'], each = 1) {
    const jobs = [];
    for (const l of looks) for (let i = 0; i < each; i++) jobs.push(l);
    return new Promise(res => {
      const step = () => {
        const l = jobs.shift();
        if (l === undefined) return res();
        const f = this._make(l); f.root.visible = false; this._free(l).push(f);
        setTimeout(step, 0);
      };
      step();
    });
  },
  _free(look) { let a = this.free.get(look); if (!a) this.free.set(look, a = []); return a; },
  _make(look) {
    const spec = look === 'burglar' ? People.burglar() : People.criminal(look);
    const f = new Fighter(spec, { scene: this.scene, shadow: this.opts.shadow !== false, gravity: (G.T && G.T.gravity) || 20,
      collide: G.insideBuilding ? (p) => G.insideBuilding(p) : null });
    f.look = look; this.stats.fighters++;
    return f;
  },
  setEnemyKind(e, kind) {
    const old = this.recs.get(e);
    if (old) this._release(e, old);
    if (!kind || !this.enabled || !this.scene) return;
    const K = KIND[kind] || KIND.thug, look = pick(K.looks);
    const f = this._free(look).pop() || this._make(look);
    f.root.visible = true;
    // a fresh face per spawn
    const c = Object.assign({}, f.spec.colors, { skin: pick(People.SKIN) });
    f.setColors(c);
    f.play('revive');
    const rec = { e, f, kind, look, prev: { flash: 0, state: e.state, grounded: true, windup: 0, webbedT: 0, yanked: false, v: new THREE.Vector3(), aim: 0 }, airT: 0, auto: true, manualUntil: 0, hidden: [], props: [] };
    // hide the old procedural thug (body, visor, arms); keep the web blob / wraps / extras
    for (const ch of e.g.children) if (ch.isMesh && ch !== e.blob && ch.visible !== false) { rec.hidden.push(ch); ch.visible = false; }
    // props: knife / pistol from the arm into the right hand, the sack prop is already part of the burglar outfit
    for (const o of e.extras || []) {
      if (o.parent === e.armR) {
        const hand = f.hand('R'); hand.add(o);
        o.position.set(0, 0.075 / f.boneScale, 0.015 / f.boneScale); o.rotation.set(Math.PI, 0, 0); o.scale.setScalar(1 / f.boneScale);
        rec.props.push(o);
      } else if (look === 'burglar' && o.isMesh && o.geometry && o.geometry.type === 'SphereGeometry') { o.visible = false; rec.props.push(o); }
    }
    f.update(0, { pos: e.p, vel: e.v, grounded: true, face: e.yaw, scale: e.scaleK || 1 });
    f.rootYaw = e.yaw;
    this.recs.set(e, rec);
  },
  _release(e, rec) {
    for (const ch of rec.hidden) ch.visible = true;
    for (const o of rec.props) { if (o.parent && o.parent !== e.g && o.parent !== e.armR) o.removeFromParent(); o.visible = true; }
    rec.f.root.visible = false; rec.f.play('revive');
    this._free(rec.look).push(rec.f);
    this.recs.delete(e);
  },
  anim(e) {
    const rec = this.recs.get(e); if (!rec) return null;
    return {
      fighter: rec.f,
      get auto() { return rec.auto; }, set auto(v) { rec.auto = v; },
      // also accepts the state names js/gameplay/enemies.js uses (smash, aim, shoot, block, pound, charge, stun,
      // flee, yanked, thrown, pinned); unknown states are ignored
      play: (state, opts = {}) => {
        const f = rec.f, now = G.gameTime || 0, hold = (s) => { rec.manualUntil = now + s; };
        switch (state) {
          case 'smash': f.play('clip', { clip: 'Chop', speed: 1.4, lower: 1, fade: 0.15 }); hold(0.7); break;
          case 'aim': f.play('clip', { clip: 'PistolIdle', loop: true, lower: 0, fade: 0.2 }); break;
          case 'shoot': f._impulse(_d.set(-Math.sin(f.rootYaw), 0, -Math.cos(f.rootYaw)), 0.35, 'head'); break;
          case 'block': f.play('hit', { dir: opts.dir, strength: 0.3, zone: 'body' }); hold(0.3); break;
          case 'pound': f.play('clip', { clip: 'Chop', speed: 0.8, lower: 1, fade: 0.2 }); hold(1.2); break;
          case 'charge': case 'flee': f.play('stance'); break;
          case 'stun': f.play('stagger', { strength: 1.2, zone: 'head' }); hold(0.8); break;
          case 'yanked': f.play('yank', { toward: G.P ? G.P.p : null }); break;
          case 'launch': f.play('launch', { dir: opts.dir, strength: 1 }); break;
          case 'thrown': f.play('launch', { dir: opts.dir, strength: 1.6, flip: true }); break;
          case 'pinned': if (f.state !== 'ko') f.play('struggle'); break;
          default: if (['stance', 'jab', 'cross', 'hook', 'kick', 'hit', 'stagger', 'juggle', 'knockdown', 'getup', 'ko', 'struggle', 'yank', 'clip'].includes(state)) {
            f.play(state, state === 'jab' && opts.windup === undefined ? Object.assign({ windup: 0.05 }, opts) : opts); hold(opts.duration ?? 0.6);
          }
        }
        return f;
      },
      duration: (state) => ({ aim: 1.0, smash: 0.7, pound: 1.2, jab: rec.f.clipLen('Jab'), getup: rec.f.clipLen('GetUp') }[state] || 0),
    };
  },
  update(dt) {
    let n = 0;
    for (const [e, rec] of this.recs) {
      if (!e.alive && !e.hold) { rec.f.root.visible = false; continue; }
      n++;
      this._drive(e, rec, dt);
    }
    this.stats.active = n;
  },
  // ------------------------------------------------------------------------------------------------ mapping ----
  _drive(e, rec, dt) {
    const f = rec.f, P = rec.prev, now = G.gameTime || 0;
    const auto = rec.auto && now >= rec.manualUntil;
    const scale = e.scaleK || 1;
    // the death fade (index.html shrinks e.g) -> hide
    if (e.state === 'dead' && !e.hold && e.g.scale.x < 0.55) { f.root.visible = false; return; }
    f.root.visible = e.g.visible !== false || e.state === 'dead';
    if (!e.grounded) rec.airT += dt; else rec.airT = 0;
    const hitNow = e.flash > P.flash + 0.05;
    if (auto) {
      // ---- hits
      if (e.state === 'dead') {
        if (f.state !== 'ko') {
          _v.copy(e.v); const h = Math.hypot(_v.x, _v.z); if (h > 7) { _v.x *= 7 / h; _v.z *= 7 / h; } _v.y = clamp(_v.y, -2, 3.2);
          f.play('ko', { vel: _v, zone: this._zone(e) });
        }
      } else if (e.webbedT > P.webbedT + 0.5) f.play('struggle');
      else if (e.state === 'yanked' && !P.yanked) f.play('yank', { toward: G.P ? G.P.p : null });
      else if (hitNow) {
        _d.set(e.v.x - P.v.x, 0, e.v.z - P.v.z);
        if (_d.lengthSq() < 1) _d.set(e.v.x, 0, e.v.z);
        if (_d.lengthSq() < 1e-3 && G.P) _d.set(e.p.x - G.P.p.x, 0, e.p.z - G.P.p.z);
        const kb = Math.hypot(e.v.x, e.v.z), s = clamp(kb / 8, 0.25, 2.2), zone = this._zone(e);
        if (f.state === 'air') f.play('juggle', { dir: _d, strength: s, zone });
        else if (e.v.y > 5.2) f.play('launch', { dir: _d, strength: s, zone, flip: e.v.y > 8.5 && kb > 12 });
        else if (f.state === 'down' || f.state === 'getup') f.play('hit', { dir: _d, strength: s * 0.6, zone });
        else if (kb > 8.5 || s > 1.05) f.play('stagger', { dir: _d, strength: s, zone });
        else f.play('hit', { dir: _d, strength: s, zone });
      } else if (P.yanked && e.state !== 'yanked' && f.state === 'yank') f.play('launch', { dir: _d.set(e.v.x, 0, e.v.z), strength: 0.4 });
      // ---- airborne / landing
      if (f.state === 'air' && e.grounded && rec.airT === 0 && f.stateT > 0.12) f.play('land', { down: true });
      else if (f.state !== 'air' && f.state !== 'ko' && rec.airT > ((f.state === 'down' || f.state === 'getup') ? 0.3 : 0.55) && e.state !== 'ai') f.play('launch', { dir: _d.set(e.v.x, 0, e.v.z), strength: 0.4 });
      if (f.state === 'struggle' && e.webbedT <= 0) f.play('stance');
      // ---- on the floor: keep the enemy down until the get-up has finished
      if (f.state === 'down' || f.state === 'getup') {
        if (e.state === 'hit' || e.state === 'ai') { e.state = 'hit'; e.hitstun = Math.max(e.hitstun, 0.12); e.windup = 0; }
        if (f.state === 'down' && f.downT > (rec.downFor || (rec.downFor = 0.8 + Math.random() * 0.6)) && e.grounded && e.webbedT <= 0 && e.state !== 'dead') { f.play('getup'); rec.downFor = 0; }
      }
      // ---- attacks
      if (e.state === 'ai' && f.state !== 'down' && f.state !== 'getup') {
        const gunner = e.kind === 'gunner' && e.aim > 0;
        if (gunner) { if (!f.top || f.top.name !== 'PistolIdle') f.play('clip', { clip: 'PistolIdle', loop: true, lower: 0, fade: 0.2 }); }
        else if (P.aim > 0 && e.aim <= 0 && f.top && f.top.name === 'PistolIdle') f.play('stance');
        if (!gunner && e.windup > 0 && P.windup <= 0) {
          const boss = e.boss && e.boss.act;
          if (boss && boss.type === 'pound') f.play('clip', { clip: 'Chop', speed: 0.8, lower: 1, fade: 0.2 });
          else if (!boss) f.play(wpick((KIND[e.kind] || KIND.thug).attacks), { windup: e.windup });
        }
        if (f.attack) f.setWindup(e.windup);
        // staged crimes
        const act = e.stage && e.stage.act;
        if (act === 'smash' && (!f.top || f.top.name !== 'Chop')) f.play('clip', { clip: 'Chop', loop: true, lower: 1, fade: 0.25 });
        else if (act !== 'smash' && f.top && f.top.name === 'Chop' && !(e.boss && e.boss.act)) f.play('stance');
      }
      // after the get-up: hand the visual root offset back to the simulation (the hips moved during the clip)
      if (f.state === 'stance' && (f.rootOff.x || f.rootOff.z) && !f.overlays.some(o => o.offIn || o.offOut)) { e.p.x += f.rootOff.x; e.p.z += f.rootOff.z; f.rootOff.set(0, 0, 0); }
    }
    // ---- feed the fighter
    const dist = G.P ? Math.hypot(G.P.p.x - e.p.x, G.P.p.z - e.p.z) : 99;
    const guard = e.fleeing || e.kind === 'runner' ? 0 : (dist < 14 || e.state !== 'ai' ? 1 : 0.25);
    f.update(dt, { pos: e.p, vel: e.v, grounded: e.grounded, face: e.yaw, scale, guard, floor: e.p.y, struggle: e.hold && e.pinned ? 1 : e.hold ? 0.25 : 0 });
    // K.O.: the body is where the ragdoll lies (pin decals, police arrests use e.p)
    if (f.state === 'ko' && f.ragdoll.active && e.hold) { const c = f.ragdoll.p[0]; e.p.x = c.x; e.p.z = c.z; }
    // telegraph / hit flash: copy the game's emissive (orange pulse during the wind-up, white flash on hit)
    if (e.mat) f.mat.emissive.copy(e.mat.emissive).multiplyScalar(0.16);   // subtle: the wind-up pulse + hit flash still read
    P.flash = e.flash; P.state = e.state; P.grounded = e.grounded; P.windup = e.windup; P.webbedT = e.webbedT; P.yanked = e.state === 'yanked'; P.v.copy(e.v); P.aim = e.aim || 0;
  },
  // head or body: the punching hand's height at the moment of the hit
  _zone(e) {
    const hs = G.hands || [], now = G.gameTime || 0;
    for (const h of hs) if (now - (h.lastPunchT ?? -9) < 0.12 && h.pos) return h.pos.y > e.p.y + 1.38 * (e.scaleK || 1) ? 'head' : 'body';
    return Math.random() < 0.5 ? 'head' : 'body';
  },
};
export default Characters;
