// js/gameplay/encounter.js - shared base for main missions and street crimes: owns its enemies, props, victims
// and sounds; the enemy module calls back trigger() / onKO() on the owner.
import { G, THREE, S, rand, hdist } from './core.js';
import { Enemies, KINDS } from './enemies.js';

export class Encounter {
  constructor(center) {
    this.center = new THREE.Vector3().copy(center);
    this.enemies = []; this.props = []; this.victims = []; this.sounds = [];
    this.state = 'travel'; this.t = 0; this.kos = 0; this.policeCalled = false; this.triggered = false;
  }
  spawn(kind, pos, opts = {}) {
    const e = Enemies.claim(kind, pos, Object.assign({}, opts, { owner: this }));
    if (e) this.enemies.push(e);
    return e;
  }
  trigger() {
    if (this.triggered) return; this.triggered = true;
    if (this.state === 'staged') this.state = 'fight';
    for (const e of this.enemies) if (e.owner === this && e.stage) Enemies.engage(e);
    if (this.onTrigger) this.onTrigger();
  }
  onKO(e) { this.kos++; if (this.onEnemyKO) this.onEnemyKO(e); }
  onHitEnemy(e) { }
  live() { return this.enemies.filter(e => e.owner === this && e.alive && e.state !== 'dead'); }
  // release enemies that are still up (K.O.'d ones stay for the police)
  releaseLive() { for (const e of this.enemies) if (e.owner === this && !e.hold) Enemies.release(e); this.enemies = this.enemies.filter(e => e.owner === this && e.hold); }
  stopSounds() { for (const s of this.sounds) s.stop(); this.sounds = []; }
  disposeProps() { for (const p of this.props) p.dispose(); this.props = []; }
  freeVictims() { for (const v of this.victims) Enemies.freeVictim(v); this.victims = []; }
  addVictim(x, z, yaw, base = 'Kneel') {
    const v = Enemies.takeVictim(); if (!v) return null;
    const y = G.groundHeightAt(x, z, 2) > 0.5 ? G.groundHeightAt(x, z, 2) : (onRoad(x, z) ? 0 : G.city.CURB_H);
    v.person.pos.set(x, y, z); v.person.yaw = yaw; v.person.speed = 0; v.person.setBase(base); v.state = 'cower'; v.t = 0; v.home = new THREE.Vector3(x, y, z);
    this.victims.push(v); return v;
  }
  // rescued: turn to the player, gesture, then walk off
  cheer() {
    for (const v of this.victims) {
      v.state = 'cheer'; v.t = 0; v.person.setBase('Idle');
      try { v.person.play('Talk', { speed: 1 }); } catch (e) { }
      G.popup('THANK YOU!', S.a.copy(v.person.pos).add(S.b.set(0, 2.1, 0)), '#ffffff', 0.7);
    }
  }
  updateVictims(dt) {
    for (const v of this.victims) {
      const p = v.person; v.t += dt;
      if (v.state === 'cower') { p.yaw += 0; }
      else if (v.state === 'cheer') { p.yaw = Math.atan2(G.P.p.x - p.pos.x, G.P.p.z - p.pos.z); if (v.t > 2.6) { v.state = 'leave'; v.t = 0; p.setBase('loco'); v.yaw = p.yaw + Math.PI + rand(-0.6, 0.6); } }
      else if (v.state === 'flee') { p.speed = 4; p.setBase('loco'); p.pos.x += Math.sin(p.yaw) * 4 * dt; p.pos.z += Math.cos(p.yaw) * 4 * dt; if (v.t > 5) { v.state = 'gone'; p.visible = false; } }
      else if (v.state === 'leave') { p.speed = 1.4; p.yaw = v.yaw; p.pos.x += Math.sin(p.yaw) * 1.4 * dt; p.pos.z += Math.cos(p.yaw) * 1.4 * dt; if (v.t > 7) { v.state = 'gone'; p.visible = false; } }
      if (v.state !== 'cower' && v.state !== 'gone') p.pos.y = onRoad(p.pos.x, p.pos.z) ? 0 : (p.pos.y > 1 ? p.pos.y : G.city.CURB_H);
    }
  }
  playerDist() { return hdist(this.center, G.P.p); }
}
export function onRoad(x, z) {
  const c = G.city, l = ((x + c.HALF) % c.PITCH + c.PITCH) % c.PITCH, m = ((z + c.HALF) % c.PITCH + c.PITCH) % c.PITCH;
  return Math.min(l, c.PITCH - l) < c.ROAD || Math.min(m, c.PITCH - m) < c.ROAD;
}
export { KINDS };
