// js/gameplay/enemies.js - enemy kinds on top of index.html's thug pool: thug, knife, brute, gunner, boss, runner,
// burglar. Custom AI (staged / flee / gunner / boss), gunner tracer shots, brute blocking, the web-pin finisher on
// K.O. and police arrests.
import { G, THREE, S, clamp, rand, pick, hdist, lines, gooTex, Audio3D } from './core.js';
import { gooDecal, wrapBands } from './fx.js';
import * as Props from './props.js';

export const KINDS = {
  thug:    { hp: 70,  spd: 1,    wind: 1,    dmg: 1,   scale: 1,    xp: 15 },
  knife:   { hp: 55,  spd: 1.4,  wind: 0.65, dmg: 1.35, scale: 0.97, xp: 20, prop: 'knife', tint: [1, 0.9, 0.85] },
  brute:   { hp: 240, spd: 0.8,  wind: 1.45, dmg: 2.1, scale: 1.32, xp: 45, blocks: true, kb: 0.5, tint: [0.5, 0.48, 0.46] },
  gunner:  { hp: 60,  spd: 0.9,  wind: 1,    dmg: 1,   scale: 1,    xp: 25, prop: 'gun', ai: 'gunner', tint: [0.75, 0.8, 0.95] },
  boss:    { hp: 900, spd: 0.85, wind: 1.5,  dmg: 2.6, scale: 1.75, xp: 400, blocks: true, kb: 0.3, ai: 'boss', tint: [0.42, 0.34, 0.3] },
  runner:  { hp: 40,  spd: 1.5,  wind: 1,    dmg: 0.8, scale: 0.95, xp: 20, ai: 'flee', prop: 'sack' },
  burglar: { hp: 50,  spd: 1.3,  wind: 1,    dmg: 0.9, scale: 1,    xp: 20, prop: 'sack', tint: [0.6, 0.6, 0.6] },
};
// animation adapter: the characters helper's controller (window.game.people.anim(enemy).play(state, opts)) when it
// exists; otherwise nothing (the capsule thugs animate from index.html's windup / swing / hit timers). One place to switch.
export function anim(e, state, opts) {
  const P = G.people; if (!P || !P.anim) return null;
  try { const a = P.anim(e); if (a && a.play) return a.play(state, opts || {}); } catch (err) { if (!anim.warned) { anim.warned = true; console.warn('people.anim failed', err); } }
  return null;
}
// clip length from the controller (to keep telegraph windows in sync), with a fallback
export function clipTime(e, state, fallback) { const P = G.people; try { const a = P && P.anim && P.anim(e); const d = a && a.duration && a.duration(state); if (d > 0) return d; } catch (err) { } return fallback; }
const BLOCKABLE = new Set(['punch', 'onetwo', 'uppercut', 'swingkick']);

export const Enemies = {
  hooks: { ko: null, block: null },
  dmgTaken: 1,          // progression upgrade (Thick Skin) scales gunner / boss damage
  bullets: [], lasers: [], officers: [], pinned: [],
  ready: false,
  init() {
    G.noAmbient = true;   // no more random ambient thugs: missions and street crimes own the pool
    G.filterHit = (e, move, hand) => this.filterHit(e, move, hand);
    G.onHit = (e, move, dmg) => this.onHit(e, move, dmg);
    // tracer pool
    const tg = new THREE.CylinderGeometry(0.035, 0.035, 1.4, 5); tg.rotateX(Math.PI / 2);
    const tm = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.2, 0.8), fog: false });
    for (let i = 0; i < 8; i++) { const m = new THREE.Mesh(tg, tm); m.visible = false; G.scene.add(m); this.bullets.push({ m, p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, alive: false, dmg: 10 }); }
    const lg = new THREE.CylinderGeometry(0.012, 0.012, 1, 4, 1, true); lg.rotateX(Math.PI / 2); lg.translate(0, 0, 0.5);
    for (const e of G.enemies) {
      const m = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 0.1, 0.05), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      m.visible = false; m.frustumCulled = false; G.scene.add(m); this.lasers[e.i] = m;
      e.baseArmColor = e.mat ? e.mat.color.getHex() : 0;
    }
    // boss ground-pound telegraph ring
    this.poundRing = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 0.25, 0.1), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.poundRing.visible = false; G.scene.add(this.poundRing);
    this.ready = true;
  },
  free() { return G.enemies.filter(e => !e.alive && !e.hold).length; },
  active() { return G.enemies.filter(e => e.alive && e.state !== 'dead'); },
  reset() {
    for (const e of G.enemies) this.release(e);
    for (const b of this.bullets) { b.alive = false; b.m.visible = false; }
    for (const o of this.officers) { o.state = 'idle'; if (o.person) o.person.visible = false; }
    this.poundRing.visible = false;
  },
  // take a free enemy from the pool and make it a `kind` at pos
  claim(kind, pos, opts = {}) {
    const e = G.enemies.find(o => !o.alive && !o.hold);
    if (!e) return null;
    G.spawnEnemy(e, false);
    e.p.set(pos.x, pos.y || 0, pos.z); e.roof = opts.roof ?? -1; e.v.set(0, 0, 0); e.grounded = true;
    e.center.set(e.p.x, e.p.y + 0.9, e.p.z);
    this.applyKind(e, kind);
    e.owner = opts.owner || null; e.tag = opts.tag || '';
    e.stage = opts.stage || null; e.ai = e.stage ? stagedAI : this.fightAI(e);
    e.notice = opts.notice || 26;
    e.yaw = opts.yaw ?? Math.atan2(G.P.p.x - e.p.x, G.P.p.z - e.p.z); e.tq.setFromAxisAngle(S.a.set(0, 1, 0), e.yaw);
    return e;
  },
  fightAI(e) { const k = KINDS[e.kind]; return k.ai === 'gunner' ? gunnerAI : k.ai === 'boss' ? bossAI : k.ai === 'flee' ? fleeAI : null; },
  engage(e) { if (!e.alive || e.state === 'dead') return; e.stage = null; e.ai = e.fleeing ? fleeAI : this.fightAI(e); e.attackCd = rand(0.4, 1.4); },
  applyKind(e, kind) {
    const k = KINDS[kind] || KINDS.thug;
    this.stripKind(e);
    e.kind = kind; e.hp = e.hpMax = k.hp; e.spd = k.spd; e.wind = k.wind; e.dmg = k.dmg * (kind === 'gunner' || kind === 'boss' ? this.dmgTaken : this.dmgTaken);
    e.scaleK = k.scale; e.g.scale.setScalar(k.scale);
    e.aimT = rand(1.2, 2.5); e.aim = 0; e.fleeing = kind === 'runner';
    if (e.bodyMat && k.tint) e.bodyMat.color.setRGB(k.tint[0], k.tint[1], k.tint[2]);
    if (e.mat && k.tint) e.mat.color.setHex(e.baseArmColor).multiply(S.c.set(k.tint[0], k.tint[1], k.tint[2]));
    e.extras = [];
    const add = (obj, parent) => { (parent || e.g).add(obj); e.extras.push(obj); };
    if (k.prop === 'knife' && e.armR) add(Props.knife(), e.armR);
    if (k.prop === 'gun' && e.armR) add(Props.pistol(), e.armR);
    if (k.prop === 'sack') add(Props.sack());
    if (kind === 'boss') { e.boss = { pound: 4, charge: 7, act: null, t: 0, adds: 0 }; }
    for (const H of [G.characters, G.people]) if (H && H.setEnemyKind) try { H.setEnemyKind(e, kind); } catch (err) { console.warn(err); }
  },
  stripKind(e) {
    for (const o of e.extras || []) if (o.parent) o.parent.remove(o);
    e.extras = [];
    if (e.wrap) { e.g.remove(e.wrap); e.wrap = null; }
    if (e.goo) { G.scene.remove(e.goo); e.goo = null; }
    if (e.bodyMat) e.bodyMat.color.setRGB(1, 1, 1);
    if (e.mat && e.baseArmColor !== undefined) e.mat.color.setHex(e.baseArmColor);
    e.spd = 1; e.wind = 1; e.dmg = 1; e.boss = null; e.pinned = false; e.koT = 0; e.hold = false; e.arrest = null; e.fleeing = false;
  },
  release(e) {
    this.stripKind(e);
    e.alive = false; e.g.visible = false; e.state = 'ai'; e.ai = null; e.owner = null; e.stage = null; e.windup = 0;
    e.g.scale.setScalar(1);
    if (this.lasers[e.i]) this.lasers[e.i].visible = false;
    for (const H of [G.characters, G.people]) if (H && H.setEnemyKind) try { H.setEnemyKind(e, null); } catch (err) { }
  },

  // ---------------------------------------------------------------- combat hooks
  filterHit(e, move, hand) {
    const k = KINDS[e.kind]; if (!k || !k.blocks) return true;
    if (e.state === 'hit' || e.state === 'yanked' || !e.grounded || e.webbedT > 0 || e.yankT > 0) return true;   // staggered / airborne / webbed: open
    if (!BLOCKABLE.has(move)) return true;   // counters, slams, zip-kicks, yank smash, web shots all land
    if (move === 'swingkick' && e.kind !== 'boss') { /* brute takes swing kicks but barely moves */ return true; }
    // blocked: clank, push the player back a little, tell them what works (first few times)
    e.hitCd = 0.15; if (hand) hand.punchCd = 0.25;
    S.a.subVectors(G.P.p, e.p).setY(0).normalize(); G.P.v.addScaledVector(S.a, 4);
    G.burst(S.b.copy(e.center).addScaledVector(S.a, 0.5), 12, 0xffffff, 4, 0.25, 0.4);
    Audio3D.block(); G.shake = 0.08;
    this.blockN = (this.blockN || 0) + 1;
    anim(e, 'block', { dir: S.a.clone().negate() });
    G.popup(this.blockN <= 3 || this.blockN % 6 === 0 ? 'BLOCKED - YANK / SLAM / COUNTER' : 'BLOCKED', S.c.copy(e.center).add(S.d.set(0, 1.2 * e.scaleK, 0)), '#bbbbbb', 0.8);
    if (this.hooks.block) this.hooks.block(e);
    return false;
  },
  onHit(e, move, dmg) {
    const k = KINDS[e.kind];
    if (k && k.kb && move !== 'yank') { e.v.x *= k.kb; e.v.z *= k.kb; e.v.y *= Math.max(0.5, k.kb); }
    if (e.stage && e.owner && e.owner.trigger) e.owner.trigger();
    if (e.owner && e.owner.onHitEnemy) e.owner.onHitEnemy(e, move, dmg);
    if (e.hp <= 0 && e.owner) {   // keep K.O.'d criminals around: web-pin them, police arrest them
      e.hold = true; e.koT = 0; e.pinned = false; e.koMove = move;
      if (this.lasers[e.i]) this.lasers[e.i].visible = false;
      if (this.hooks.ko) this.hooks.ko(e, move);
      if (e.owner.onKO) e.owner.onKO(e);
    }
    if (this.hooks.hit) this.hooks.hit(e, move, dmg);
  },

  // ---------------------------------------------------------------- per frame
  update(dt, simDt) {
    if (!this.ready) return;
    const P = G.P;
    for (const e of G.enemies) {
      const las = this.lasers[e.i];
      if (!e.alive) { las.visible = false; continue; }
      if (e.state !== 'ai' || !e.alive) { if (e.boss) e.boss.act = null; if (e.kind === 'gunner' && e.aim > 0) { e.aim = 0; } }
      // gunner laser sight
      if (e.kind === 'gunner' && e.aim > 0 && e.state === 'ai') {
        gunPos(e, S.a); las.visible = true; las.position.copy(S.a);
        const len = S.a.distanceTo(e.aimPt); las.lookAt(e.aimPt); las.scale.set(1, 1, len);
        const lock = e.aim < 0.32;
        las.material.opacity = lock ? 0.95 : 0.35 + 0.25 * Math.sin(G.gameTime * 30);
        las.scale.x = las.scale.y = lock ? 2.2 : 1;
      } else las.visible = false;
      if (e.state === 'dead' && e.hold) this.pinUpdate(e, simDt);
    }
    // tracers
    for (const b of this.bullets) {
      if (!b.alive) continue;
      b.life -= simDt; const step = S.a.copy(b.v).multiplyScalar(simDt);
      // segment vs player chest sphere
      const c = S.b.set(P.p.x, P.p.y + 1.2, P.p.z), seg = step.length();
      const t = clamp(S.c.subVectors(c, b.p).dot(step) / Math.max(1e-6, seg * seg), 0, 1);
      const closest = S.d.copy(b.p).addScaledVector(step, t);
      if (closest.distanceTo(c) < 0.55) {
        b.alive = false; b.m.visible = false;
        const fast = Math.hypot(P.v.x, P.v.z) > 14 || P.zip;   // swinging / zipping fast: it whizzes past
        if (!fast) G.hurtPlayer(b.dmg * this.dmgTaken, S.e.copy(b.v).normalize());
        continue;
      }
      b.p.add(step);
      if (b.life <= 0 || b.p.y < 0 || G.insideBuilding(b.p)) { if (b.life > 0) G.burst(b.p, 6, 0xffd080, 3, 0.25, 1); b.alive = false; b.m.visible = false; continue; }
      b.m.position.copy(b.p); b.m.lookAt(S.e.copy(b.p).add(b.v));
    }
    this.updateOfficers(dt);
    // boss pound ring
    if (this.poundRing.visible) { this.poundRing.material.opacity = 0.45 + 0.35 * Math.sin(G.gameTime * 25); }
  },
  fire(e) {
    const b = this.bullets.find(o => !o.alive); if (!b) return;
    gunPos(e, b.p); b.v.subVectors(e.aimPt, b.p).normalize().multiplyScalar(42);
    b.alive = true; b.life = 1.6; b.dmg = 10; b.m.visible = true; b.m.position.copy(b.p);
    G.burst(S.a.copy(b.p), 8, 0xffe0a0, 3, 0.15, 0); Audio3D.gun(b.p);
  },

  // ---------------------------------------------------------------- web pin finisher + arrest
  pinUpdate(e, dt) {
    e.koT += dt;
    if (!e.pinned) {
      if (e.koT > 0.6 && (e.grounded || e.koT > 2.2) && e.v.length() < 4) {
        e.pinned = true; e.floor = G.groundHeightAt(e.p.x, e.p.z, e.p.y + 0.8);
        e.pinYaw = Math.random() * 6.28;
        e.goo = gooDecal(gooTex()); e.goo.rotation.x = -Math.PI / 2; e.goo.rotation.z = e.pinYaw; const s = 2.4 * e.scaleK; e.goo.scale.set(s, s, 1);
        e.goo.position.set(e.p.x, e.floor + 0.03, e.p.z); G.scene.add(e.goo);
        e.wrap = wrapBands(); e.g.add(e.wrap); anim(e, 'pinned');
        G.Sfx.thwip(); G.burst(S.a.set(e.p.x, e.floor + 0.3, e.p.z), 14, 0xffffff, 3, 0.4, 0.5);
        if (!e.noArrest) this.requestArrest(e);
      }
      return;
    }
    // lie flat, webbed to the ground
    e.v.set(0, 0, 0); e.angVel.set(0, 0, 0);
    e.p.set(e.p.x, e.floor - 0.9 + 0.24 * e.scaleK, e.p.z);
    e.tq.setFromAxisAngle(S.a.set(0, 1, 0), e.pinYaw).multiply(S.q.setFromAxisAngle(S.b.set(1, 0, 0), -Math.PI / 2));
    e.center.set(e.p.x, e.floor + 0.3, e.p.z);
    // being arrested: fade out
    if (e.arrest && e.arrest.done) {
      e.arrest.fade += dt; const s = Math.max(0, 1 - e.arrest.fade / 0.5);
      e.g.scale.setScalar(e.scaleK * s); if (e.goo) e.goo.material.opacity = s;
      if (s <= 0) { if (e.goo) e.goo.material.opacity = 1; this.release(e); }
    }
    // swung far away: tidy up
    if (hdist(e.p, G.P.p) > 170) this.release(e);
    else if (e.koT > 40) this.finishArrest(e);
  },
  requestArrest(e) {
    e.arrest = { done: false, fade: 0, t: 0, officer: null };
    if (G.vehicles && G.vehicles.dispatchPolice && !e.owner.policeCalled) { e.owner.policeCalled = true; try { G.vehicles.dispatchPolice(e.p.clone()); } catch (err) { console.warn(err); } }
    const onRoof = e.floor > 1;
    const o = !onRoof && this.officers.find(x => x.state === 'idle' && x.person);
    if (o) {
      // walks in from 26-34 m down the street (from the side away from the player if possible)
      const L = lines(), lx = L.reduce((a, b) => Math.abs(b - e.p.x) < Math.abs(a - e.p.x) ? b : a), lz = L.reduce((a, b) => Math.abs(b - e.p.z) < Math.abs(a - e.p.z) ? b : a);
      const alongZ = Math.abs(e.p.x - lx) < Math.abs(e.p.z - lz);
      let best = null;
      for (const s of [1, -1]) {
        const d = rand(26, 34), x = alongZ ? lx + 5.6 * Math.sign(e.p.x - lx || 1) : e.p.x + s * d, z = alongZ ? e.p.z + s * d : lz + 5.6 * Math.sign(e.p.z - lz || 1);
        if (G.insideBuilding(S.a.set(x, 1, z))) continue;
        const sc = Math.hypot(x - G.P.p.x, z - G.P.p.z); if (!best || sc > best.sc) best = { x, z, sc };
      }
      if (best) {
        o.state = 'run'; o.target = e; o.t = 0; o.person.visible = true; o.person.pos.set(best.x, G.city.CURB_H, best.z); o.person.speed = 0; o.person.setBase('loco');
        e.arrest.officer = o; Audio3D.siren(o.person.pos); return;
      }
    }
    e.arrest.timer = onRoof ? 6 : 9;   // no officer free / reachable: arrest after a moment
  },
  finishArrest(e) {
    if (!e.arrest) e.arrest = { done: false, fade: 0 };
    if (e.arrest.done) return; e.arrest.done = true; e.arrest.fade = 0;
    G.popup('ARRESTED', S.a.set(e.p.x, e.floor + 1.4, e.p.z), '#7fb0ff', 0.7);
  },
  initOfficers() {
    if (this.officers.length || !G.crowd || !G.People || !G.People.police) return;
    try {
      for (let i = 0; i < 3; i++) { const person = G.crowd.add(G.People.police(i)); person.visible = false; this.officers.push({ person, state: 'idle', t: 0, target: null }); }
      for (let i = 0; i < 3; i++) { const person = G.crowd.add(G.People.randomPed()); person.visible = false; this.victims.push({ person, busy: false }); }
    } catch (err) { console.warn('police officers unavailable', err); }
  },
  victims: [],
  takeVictim() { const v = this.victims.find(x => !x.busy); if (!v) return null; v.busy = true; v.t = 0; v.state = 'cower'; v.person.visible = true; return v; },
  freeVictim(v) { if (!v) return; v.busy = false; v.person.visible = false; v.state = 'idle'; },
  updateOfficers(dt) {
    if (!this.officers.length) this.initOfficers();
    for (const e of G.enemies) if (e.hold && e.pinned && e.arrest && !e.arrest.done && e.arrest.timer !== undefined) { e.arrest.timer -= dt; if (e.arrest.timer <= 0) this.finishArrest(e); }
    for (const o of this.officers) {
      if (o.state === 'idle') continue;
      const p = o.person; o.t += dt;
      if (o.state === 'run') {
        const e = o.target;
        if (!e || !e.hold || !e.pinned) { o.state = 'leave'; o.t = 0; continue; }
        const dx = e.p.x - p.pos.x, dz = e.p.z - p.pos.z, d = Math.hypot(dx, dz);
        if (d < 1.0 || o.t > 14) { o.state = 'cuff'; o.t = 0; p.speed = 0; p.setBase('Kneel'); continue; }
        const sp = 4.6; p.pos.x += dx / d * sp * dt; p.pos.z += dz / d * sp * dt; p.yaw = Math.atan2(dx, dz); p.speed = sp;
        const l = ((p.pos.x + G.city.HALF) % G.city.PITCH + G.city.PITCH) % G.city.PITCH, m = ((p.pos.z + G.city.HALF) % G.city.PITCH + G.city.PITCH) % G.city.PITCH;
        p.pos.y = (Math.min(l, G.city.PITCH - l) < G.city.ROAD || Math.min(m, G.city.PITCH - m) < G.city.ROAD) ? 0 : G.city.CURB_H;
      } else if (o.state === 'cuff') {
        if (o.t > 1.6) { if (o.target) this.finishArrest(o.target); o.state = 'leave'; o.t = 0; p.setBase('loco'); o.leaveYaw = p.yaw + Math.PI + rand(-0.5, 0.5); }
      } else if (o.state === 'leave') {
        p.speed = 1.4; p.yaw = o.leaveYaw ?? p.yaw; p.pos.x += Math.sin(p.yaw) * 1.4 * dt; p.pos.z += Math.cos(p.yaw) * 1.4 * dt;
        if (o.t > 6 || hdist(p.pos, G.P.p) > 70) { o.state = 'idle'; p.visible = false; }
      }
    }
  },
};

// ------------------------------------------------------------------ AI behaviours (return true = handled, false = default chase)
function steer(e, tx, tz, dt) { if (e.grounded) { const a = Math.min(1, dt * 8); e.v.x += (tx - e.v.x) * a; e.v.z += (tz - e.v.z) * a; } }
function clampRoof(e) { if (e.roof >= 0 && e.grounded) { const c = G.city, b = e.roof; e.p.x = clamp(e.p.x, c.bMinX[b] + 0.6, c.bMaxX[b] - 0.6); e.p.z = clamp(e.p.z, c.bMinZ[b] + 0.6, c.bMaxZ[b] - 0.6); } }
function gunPos(e, out) {
  const s = e.scaleK || 1, cy = Math.cos(e.yaw), sy = Math.sin(e.yaw);
  return out.set(e.p.x + (sy * 0.55 + cy * 0.36) * s, e.p.y + (1.45) * s, e.p.z + (cy * 0.55 - sy * 0.36) * s);
}

// staged: holds its mark doing its thing (mugging, smashing an ATM, loading the van) until it notices the player
function stagedAI(e, dt) {
  const st = e.stage; if (!st) return false;
  const dx = st.x - e.p.x, dz = st.z - e.p.z, d = Math.hypot(dx, dz);
  steer(e, d > 0.4 ? dx / d * 2.2 : 0, d > 0.4 ? dz / d * 2.2 : 0, dt);
  e.yaw = Math.atan2(st.lx - e.p.x, st.lz - e.p.z);
  st.t = (st.t || 0) - dt;
  if (st.act && st.t <= 0) {
    st.t = rand(0.6, 1.3); e.swingT = 0.25; anim(e, st.act === 'smash' ? 'smash' : 'jab');
    if (st.act === 'smash' && Math.random() < 0.5) { G.burst(S.a.set(st.lx, 1.2, st.lz), 10, 0xffd080, 4, 0.35, 1); }
  }
  clampRoof(e);
  const P = G.P, pd = Math.hypot(P.p.x - e.p.x, P.p.z - e.p.z);
  if (pd < e.notice && Math.abs(P.p.y - e.p.y) < 14 && e.owner && e.owner.trigger) e.owner.trigger();
  return true;
}

// flee: run away from the player along the street grid (purse snatchers, burglars once spotted)
function fleeAI(e, dt) {
  if (!e.fleeAnim) { e.fleeAnim = true; anim(e, 'flee'); }
  const P = G.P, c = G.city, L = lines();
  const lx = L.reduce((a, b) => Math.abs(b - e.p.x) < Math.abs(a - e.p.x) ? b : a), lz = L.reduce((a, b) => Math.abs(b - e.p.z) < Math.abs(a - e.p.z) ? b : a);
  const onX = Math.abs(e.p.x - lx) < 6.5, onZ = Math.abs(e.p.z - lz) < 6.5;
  let ax = e.p.x - P.p.x, az = e.p.z - P.p.z; const al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
  if (!e.fdir) e.fdir = { x: 0, z: 0, at: '' };
  const node = onX && onZ ? lx + ',' + lz : '';
  if (node && node !== e.fdir.at && Math.hypot(e.p.x - lx, e.p.z - lz) < 4) {   // at an intersection: pick the street most away from the player
    e.fdir.at = node; const opts = [];
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (Math.abs(lx + x * 30) < c.HALF - 4 && Math.abs(lz + z * 30) < c.HALF - 4) opts.push([x, z, x * ax + z * az + Math.random() * 0.3]);
    opts.sort((a, b) => b[2] - a[2]); if (opts.length) { e.fdir.x = opts[0][0]; e.fdir.z = opts[0][1]; }
  } else if (!e.fdir.x && !e.fdir.z) {
    if (onX && !onZ) e.fdir.z = Math.sign(az) || 1; else if (onZ && !onX) e.fdir.x = Math.sign(ax) || 1; else { e.fdir.x = Math.sign(ax); }
  }
  // keep to the street, a few metres off the centre line
  let tx = e.fdir.x, tz = e.fdir.z;
  if (tz && onX) tx = clamp((lx + 3 * (e.side || 1) - e.p.x) * 0.5, -0.6, 0.6);
  if (tx && onZ && !tz) tz = clamp((lz + 3 * (e.side || 1) - e.p.z) * 0.5, -0.6, 0.6);
  if (!onX && !onZ) { tx = (lx - e.p.x); tz = (lz - e.p.z); }
  const l = Math.hypot(tx, tz) || 1, sp = G.T.enemySpeed * e.spd;
  steer(e, tx / l * sp, tz / l * sp, dt); e.yaw = Math.atan2(e.v.x, e.v.z);
  if (Math.abs(e.p.x) > c.HALF - 3 || Math.abs(e.p.z) > c.HALF - 3) { e.fdir.x = -e.fdir.x; e.fdir.z = -e.fdir.z; }
  return true;
}

// gunner: keeps 8-20 m away, strafes, aims with a laser sight (arm up + orange glow = telegraph), locks, fires
function gunnerAI(e, dt) {
  const P = G.P, dx = P.p.x - e.p.x, dz = P.p.z - e.p.z, d = Math.hypot(dx, dz), dy = P.p.y - e.p.y;
  e.yaw = Math.atan2(dx, dz);
  const chest = S.b.set(P.p.x, P.p.y + 1.2, P.p.z);
  if (e.aim > 0) {
    e.aim -= dt; e.windup = 0.3;   // windup > 0 raises the gun arm and flashes the body orange (index.html visuals); punching now = COUNTER
    if (e.aim > 0.32) e.aimPt.lerp(chest, Math.min(1, dt * 6));   // tracks you, then locks for the last 0.32 s
    else if (!e.locked) { e.locked = true; G.Sfx.sense(); G.flash.sense = 0.35; }
    if (e.aim <= 0) { e.windup = 0; e.locked = false; Enemies.fire(e); anim(e, 'shoot'); e.aimT = rand(1.8, 3.2); }
    steer(e, 0, 0, dt); clampRoof(e); return true;
  }
  e.aimT -= dt;
  const engaged = d < 48 && Math.abs(dy) < 30;
  if (engaged && e.aimT <= 0 && Enemies.lasers.filter((l, i) => l.visible).length < 2) {
    gunPos(e, S.a); const dir = S.c.subVectors(chest, S.a); const len = dir.length(); dir.divideScalar(len);
    const hit = G.raycastCity(S.a, dir, len);
    if (hit < 0) { e.aim = clipTime(e, 'aim', 1.0); anim(e, 'aim', { target: chest }); e.locked = false; e.aimPt = e.aimPt || new THREE.Vector3(); e.aimPt.copy(chest).add(S.d.set(rand(-1, 1), rand(-0.5, 1), rand(-1, 1))); }
    else e.aimT = 0.6;
  }
  // spacing: back off when close, close in when far, strafe in between
  let tx = 0, tz = 0; const sp = G.T.enemySpeed * 0.75;
  if (engaged && d > 0.1) {
    const ux = dx / d, uz = dz / d; e.strafe = e.strafe || (Math.random() < 0.5 ? 1 : -1);
    if (d < 7) { tx = -ux * sp; tz = -uz * sp; }
    else if (d > 20 && Math.abs(dy) < 3.5) { tx = ux * sp; tz = uz * sp; }
    else { tx = -uz * e.strafe * sp * 0.45; tz = ux * e.strafe * sp * 0.45; if (Math.random() < dt * 0.4) e.strafe *= -1; }
  }
  steer(e, tx, tz, dt); clampRoof(e);
  return true;
}

// boss: heavy melee (default AI), plus a ground pound (jump it) and a charge (sidestep it: he stuns himself on walls)
function bossAI(e, dt) {
  const b = e.boss, P = G.P, dx = P.p.x - e.p.x, dz = P.p.z - e.p.z, d = Math.hypot(dx, dz), dy = P.p.y - e.p.y;
  const near = d < 34 && Math.abs(dy) < 6;
  const ring = Enemies.poundRing;
  if (b.act) {
    const a = b.act; a.t += dt;
    if (a.type === 'pound') {
      e.windup = 0.05 + Math.min(0.6, a.t * 0.5); steer(e, 0, 0, dt); e.yaw = Math.atan2(dx, dz);
      ring.visible = true; ring.position.set(e.p.x, e.p.y + 0.08, e.p.z); const r = 1 + 7.5 * Math.min(1, a.t / 1.15); ring.scale.set(r, 1, r);
      if (a.t >= 1.15) {
        ring.visible = false; e.windup = 0; e.swingT = 0.25; b.act = null; b.pound = rand(6.5, 9.5);
        G.ring(S.a.set(e.p.x, e.p.y + 0.2, e.p.z), 56, 0xff6040, 15); G.ring(S.a, 30, 0xffffff, 8); G.Sfx.slam(); G.shake = 0.4;
        if (d < 8.5 && dy < 1.2 && dy > -2) G.hurtPlayer(16 * Enemies.dmgTaken, S.b.set(dx, 0, dz).normalize());
      }
      return true;
    }
    if (a.type === 'charge') {
      if (a.t < 0.8) { e.windup = 0.12; e.yaw = Math.atan2(dx, dz); a.dir = a.dir || new THREE.Vector3(); a.dir.set(dx, 0, dz).normalize(); steer(e, 0, 0, dt); if (Math.random() < dt * 8) G.burst(S.a.set(e.p.x, e.p.y + 0.1, e.p.z), 6, 0xaaaaaa, 3, 0.3, 0.4); return true; }
      e.windup = 0;
      const sp = 17; e.v.x = a.dir.x * sp; e.v.z = a.dir.z * sp; e.yaw = Math.atan2(a.dir.x, a.dir.z);
      if (a.last) { const moved = Math.hypot(e.p.x - a.last.x, e.p.z - a.last.z); if (a.t > 1.0 && moved < sp * dt * 0.3) { stun(e, 'STUNNED!'); return true; } }
      a.last = a.last || new THREE.Vector3(); a.last.copy(e.p);
      if (d < 1.9 && Math.abs(dy) < 1.8 && !a.hit) { a.hit = true; if (!(P.zip || P.p.y - e.p.y > 1.1)) G.hurtPlayer(22 * Enemies.dmgTaken, a.dir); }
      if (a.t > 2.1) { b.act = null; b.charge = rand(8, 11); e.v.multiplyScalar(0.2); }
      clampRoof(e);
      if (e.roof >= 0) { const c = G.city, r = e.roof; if (e.p.x <= c.bMinX[r] + 0.7 || e.p.x >= c.bMaxX[r] - 0.7 || e.p.z <= c.bMinZ[r] + 0.7 || e.p.z >= c.bMaxZ[r] - 0.7) if (a.t > 0.95) stun(e, 'STUNNED!'); }
      return true;
    }
  }
  ring.visible = false;
  b.pound -= dt; b.charge -= dt;
  if (near && d < 6.5 && b.pound <= 0 && e.windup <= 0) { b.act = { type: 'pound', t: 0 }; anim(e, 'pound'); G.Sfx.sense(); G.flash.sense = 0.5; return true; }
  if (near && d > 8 && b.charge <= 0 && e.windup <= 0) { b.act = { type: 'charge', t: 0 }; anim(e, 'charge'); G.Sfx.sense(); G.flash.sense = 0.5; G.popup('CHARGE!', S.a.set(e.p.x, e.p.y + 3.4, e.p.z), '#ff6040', 0.9); return true; }
  // default heavy melee chase, but he engages from the whole roof
  if (e.roof >= 0 && !(G.P.roof === e.roof) && d > 6) { steer(e, 0, 0, dt); e.yaw = Math.atan2(dx, dz); return true; }
  return false;
}
function stun(e, label) {
  const b = e.boss; if (b) { b.act = null; b.charge = rand(8, 11); }
  anim(e, 'stun');
  e.windup = 0; e.state = 'hit'; e.hitstun = 2.6; e.v.set(-e.v.x * 0.15, 3, -e.v.z * 0.15); e.grounded = false; e.angVel.set(rand(-1, 1), 0, rand(-1, 1)).multiplyScalar(2);
  G.burst(S.a.copy(e.center).add(S.b.set(0, 1, 0)), 30, 0xffffff, 6, 0.5, 0.5); G.Sfx.punch(true); G.shake = 0.3;
  G.popup(label, S.a.set(e.p.x, e.p.y + 3.6, e.p.z), '#ffcf3f', 1);
}
