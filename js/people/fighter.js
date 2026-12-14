// Fighter: a fully skinned, individually animated person for enemies in a fight (criminals, burglars, police).
// The crowd uses baked VAT instancing (people.js); the few people actually fighting the player get this instead:
// a real SkinnedMesh with a three.js AnimationMixer plus procedural layers, so they can blend anything:
//
//  - base blend tree, split into upper and lower body: combat stance (guard, weight shift) / walk / jog / sprint,
//    forwards or backpedalling, cadence locked to ground speed; strafing = legs along the travel direction with
//    the torso twisted back toward the target
//  - overlay clips with tuned crossfades (attacks, hit reactions, knockdown, get-up ...). An overlay can drive
//    only the upper body while the legs keep stepping (attack on the move, stumble steps while being knocked back)
//  - attacks (jab / cross / hook / kick) with a time-warped wind-up: the clip's anticipation is stretched over the
//    telegraph window (synced to the game's counter window) and the strike lands exactly when it ends
//  - additive hit reactions: angular springs on spine / neck / head / arms, impulses add up so rapid combo hits
//    never restart a clip; direction (front / back / left / right) and head vs body from the hit
//  - airborne tumble (launch / juggle / land), knockdown, lying face-up or face-down, matching get-up
//    (face-down rolls over first), web struggle, yank flail
//  - K.O.: verlet ragdoll on 18 main joints (rigid torso, joint limits, ground and wall collision, momentum
//    from the hit), mapped back onto the bones, then settles; pinned K.O.s keep struggling on the ground
//
// API
//   const f = new Fighter(spec, { scene })        spec from People.criminal(i) / burglar() / police(i) / randomPed()
//   f.root (Object3D at the feet), f.setYaw(rad), f.update(dt, { pos, vel, grounded, face })
//   f.play(state, opts)   'stance' | 'jab' | 'cross' | 'hook' | 'kick' | 'hit' | 'stagger' | 'launch' | 'juggle'
//                         | 'knockdown' | 'getup' | 'ko' | 'struggle' | 'yank' | 'clip' (any clip by opts.clip)
//   f.state, f.busy (true while a non-interruptible overlay plays), f.hand('R'), f.flash(r, g, b)
import * as THREE from 'three';
import { clone as cloneSkel } from '../../vendor/addons/utils/SkeletonUtils.js';
import { People } from './people.js';

const SN = (n) => THREE.PropertyBinding.sanitizeNodeName(n);
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const PIVOT = 0.95;             // tumble pivot height (pelvis)
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _m = new THREE.Matrix4();

// tuned crossfade times (s) into each overlay; 'out' = blend back to the stance / locomotion
const FADE = {
  jab: 0.1, cross: 0.1, hook: 0.12, kick: 0.12, hit: 0.06, stagger: 0.08, knockdown: 0.1, getup: 0.22, rollover: 0.15,
  struggle: 0.2, yank: 0.1, air: 0.12, land: 0.12, clip: 0.2, out: 0.25, outAttack: 0.18, outHit: 0.22,
};
const LOCO = [{ k: 'stance', at: 0 }, { k: 'Walk', at: 1.3, dist: 1.3 }, { k: 'Jog', at: 4.6, dist: 4.7 }, { k: 'Sprint', at: 7.8, dist: 5.5 }];

// ------------------------------------------------------------------------------------------- per-body rig ----
const isUpper = (bn) => /spine00[23]|spine\.00[23]|neck|head|shoulder|arm|hand|f_|thumb|_04_leaf/.test(bn);
function bone(model, name) { return model.getObjectByName(SN(name)) || model.getObjectByName(name); }

function bakeTransforms(model, Bd) {
  for (const [n, p, q, sc] of Bd.full.bakeLocal || []) { const o = model.getObjectByName(n); if (o) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(sc); } }
  model.updateMatrixWorld(true);
}
function rigFor(Bd) {
  if (Bd._rig) return Bd._rig;
  const R = { clips: {}, meta: {}, Bd };
  const model = cloneSkel(Bd.full.scene);
  const drop = []; model.traverse(n => { if (n.isMesh) drop.push(n); }); drop.forEach(n => n.removeFromParent());
  bakeTransforms(model, Bd);
  const mixer = new THREE.AnimationMixer(model);
  const B = (n) => bone(model, n);
  model.updateMatrixWorld(true);
  R.LX = Math.sign(B('DEF-thigh.L').getWorldPosition(_v).x) || 1;
  for (const [n, c] of Object.entries(Bd.clips)) R.clips[n] = c;
  const sample = (name, t) => {
    mixer.stopAllAction();
    const a = mixer.clipAction(R.clips[name]); a.reset().play(); a.timeScale = 0; a.time = t; a.weight = 1;
    mixer.update(0); model.updateMatrixWorld(true);
  };
  R.sample = sample; R.model = model; R.B = B;
  // world-axis rotation of a bone about its own pivot (character space: +Z forward, +Y up, LX = left side sign)
  const rot = (bn, axis, deg) => {
    const b = typeof bn === 'string' ? B(bn) : bn;
    b.parent.getWorldQuaternion(_q2);
    _q.setFromAxisAngle(axis, deg * Math.PI / 180);
    _q3.copy(_q2).invert().multiply(_q).multiply(_q2);
    b.quaternion.premultiply(_q3);
    b.updateMatrixWorld(true);
  };
  // author a clip from keyed poses: base clip pose + bone rotations (+ hips world offset)
  const bones = []; model.traverse(n => { if (n.isBone) bones.push(n); });
  const hips = B('DEF-hips');
  R.author = (name, keys, loop = false) => {
    const times = keys.map(k => k.t), Q = bones.map(() => []), P = [];
    for (const k of keys) {
      sample(k.base[0], k.base[1]);
      if (k.hips) { const w = hips.getWorldPosition(_v).add(_v2.fromArray(k.hips)); hips.position.copy(hips.parent.worldToLocal(w)); hips.updateMatrixWorld(true); }
      for (const [bn, ax, deg] of k.rot || []) rot(bn, ax, deg);
      bones.forEach((b, i) => Q[i].push(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w));
      P.push(hips.position.x, hips.position.y, hips.position.z);
    }
    const tracks = bones.map((b, i) => new THREE.QuaternionKeyframeTrack(b.name + '.quaternion', times, Q[i]));
    tracks.push(new THREE.VectorKeyframeTrack(hips.name + '.position', times, P));
    const c = new THREE.AnimationClip(name, times[times.length - 1], tracks);
    R.clips[name] = c; R.meta[name] = { loop };
    return c;
  };
  const L = R.LX, Rt = -R.LX;   // +X rotation sign helpers: left side is at x = LX
  const g = ['Guard', 0.2], idle = ['Idle', 0];
  // ---- front kick (right leg), keyed on the guard pose; the support leg is counter-rotated to stay planted
  R.author('Kick', [
    { t: 0, base: g },
    { t: 0.17, base: g, rot: [['DEF-hips', X, -7], ['DEF-hips', Y, L * 8], ['DEF-thigh.L', X, 7], ['DEF-thigh.R', X, -62], ['DEF-shin.R', X, 95], ['DEF-foot.R', X, -15], ['DEF-spine.003', X, 5], ['DEF-upper_arm.R', X, 12]] },
    { t: 0.29, base: g, rot: [['DEF-hips', X, -15], ['DEF-hips', Y, L * 16], ['DEF-thigh.L', X, 15], ['DEF-thigh.R', X, -78], ['DEF-shin.R', X, 6], ['DEF-foot.R', X, 30], ['DEF-spine.002', X, 6], ['DEF-spine.003', X, 6], ['DEF-upper_arm.R', X, 30], ['DEF-upper_arm.L', X, -15]] },
    { t: 0.42, base: g, rot: [['DEF-hips', X, -8], ['DEF-hips', Y, L * 9], ['DEF-thigh.L', X, 8], ['DEF-thigh.R', X, -60], ['DEF-shin.R', X, 90], ['DEF-foot.R', X, -10], ['DEF-spine.003', X, 4]] },
    { t: 0.66, base: g },
  ]);
  R.meta.Kick.impact = 0.29; R.meta.Kick.antic = 0.12; R.meta.Kick.side = 'R';
  // ---- airborne: back arched, chin tucked, arms flung, knees bent (flailing noise is added at runtime)
  R.author('Air', [{ t: 0, base: idle, rot: [['DEF-spine.002', X, -10], ['DEF-spine.003', X, -8], ['DEF-neck', X, 18], ['DEF-head', X, 12],
    ['DEF-upper_arm.L', Z, L * 75], ['DEF-upper_arm.R', Z, Rt * 75], ['DEF-upper_arm.L', X, -25], ['DEF-upper_arm.R', X, -35], ['DEF-forearm.L', X, -40], ['DEF-forearm.R', X, -30],
    ['DEF-thigh.L', X, -40], ['DEF-thigh.R', X, -20], ['DEF-shin.L', X, 60], ['DEF-shin.R', X, 35]] }, { t: 1, base: idle, rot: [['DEF-spine.002', X, -10], ['DEF-spine.003', X, -8], ['DEF-neck', X, 18], ['DEF-head', X, 12],
    ['DEF-upper_arm.L', Z, L * 75], ['DEF-upper_arm.R', Z, Rt * 75], ['DEF-upper_arm.L', X, -25], ['DEF-upper_arm.R', X, -35], ['DEF-forearm.L', X, -40], ['DEF-forearm.R', X, -30],
    ['DEF-thigh.L', X, -40], ['DEF-thigh.R', X, -20], ['DEF-shin.L', X, 60], ['DEF-shin.R', X, 35]] }], true);
  // ---- lying face-down (prone): body along +Z, head turned, arms bent by the head
  sample('Idle', 0); const hip0 = hips.getWorldPosition(new THREE.Vector3());
  const prone = [['DEF-hips', X, 90], ['DEF-thigh.L', X, 12], ['DEF-thigh.R', X, 18], ['DEF-thigh.L', Z, L * 6], ['DEF-thigh.R', Z, Rt * 4], ['DEF-foot.L', X, 35], ['DEF-foot.R', X, 35],
    ['DEF-upper_arm.L', X, -120], ['DEF-upper_arm.R', X, -95], ['DEF-upper_arm.L', Y, L * 25], ['DEF-upper_arm.R', Y, Rt * 30], ['DEF-forearm.L', X, -95], ['DEF-forearm.R', X, -100],
    ['DEF-neck', X, -25], ['DEF-head', Y, L * 70]];
  const proneHips = [0, 0.16 - hip0.y, 0];
  R.author('Prone', [{ t: 0, base: idle, hips: proneHips, rot: prone }, { t: 1, base: idle, hips: proneHips, rot: prone }], true);
  // ---- roll from prone onto the back, ending in the get-up's first pose turned 180 deg (the fighter then flips
  //      its yaw by pi and plays GetUp, so the hand-over is seamless)
  sample('GetUp', 0); const gu0 = hips.getWorldPosition(new THREE.Vector3());
  R.author('RollOver', [
    { t: 0, base: idle, hips: proneHips, rot: prone },
    { t: 0.28, base: idle, hips: [0, 0.22 - hip0.y, 0], rot: [['DEF-hips', X, 90], ['DEF-hips', Z, L * 95], ['DEF-upper_arm.L', X, -60], ['DEF-upper_arm.R', X, -40], ['DEF-forearm.L', X, -80], ['DEF-forearm.R', X, -60], ['DEF-thigh.L', X, -30], ['DEF-shin.L', X, 50]] },
    { t: 0.55, base: ['GetUp', 0], hips: [-2 * gu0.x, 0, -2 * gu0.z], rot: [['DEF-hips', Y, 180]] },
  ]);
  // ---- web struggle (standing, stuck in goo): arms pinned, torso wrenching side to side
  const st = (s) => [['DEF-spine.001', Y, s * 14], ['DEF-spine.003', Y, s * 18], ['DEF-spine.003', Z, -s * 6], ['DEF-head', Y, -s * 20], ['DEF-neck', X, 10],
    ['DEF-upper_arm.L', Z, L * (12 + 8 * s)], ['DEF-upper_arm.R', Z, Rt * (12 - 8 * s)], ['DEF-upper_arm.L', X, -20], ['DEF-upper_arm.R', X, -20], ['DEF-forearm.L', X, -95 + 15 * s], ['DEF-forearm.R', X, -95 - 15 * s], ['DEF-thigh.L', X, -8], ['DEF-shin.L', X, 12], ['DEF-shin.R', X, 12]];
  R.author('Struggle', [{ t: 0, base: idle, rot: st(-1) }, { t: 0.35, base: idle, rot: st(0.2) }, { t: 0.6, base: idle, rot: st(1) }, { t: 0.95, base: idle, rot: st(-0.2) }, { t: 1.2, base: idle, rot: st(-1) }], true);
  // ---- clip metadata: impact time + striking side for the attacks, hips travel for the floor clips
  const hand = { L: B('DEF-hand.L'), R: B('DEF-hand.R') };
  for (const n of ['Jab', 'Cross', 'Hook']) {
    const c = R.clips[n]; if (!c) continue;
    let best = { z: -1e9 }, z0 = {};
    for (let t = 0; t <= c.duration + 1e-4; t += 1 / 60) {
      sample(n, t);
      const ch = B('DEF-spine.003').getWorldPosition(_v2);
      for (const s of ['L', 'R']) { const p = hand[s].getWorldPosition(_v); const r = Math.hypot(p.x - ch.x, p.z - ch.z); if (z0[s] === undefined) z0[s] = r; const gain = r - z0[s]; if (gain > best.z) best = { z: gain, t, s }; }
    }
    let antic = best.t * 0.45, mn = 1e9;
    for (let t = 0; t <= best.t; t += 1 / 60) { sample(n, t); const ch = B('DEF-spine.003').getWorldPosition(_v2), p = hand[best.s].getWorldPosition(_v), z = Math.hypot(p.x - ch.x, p.z - ch.z); if (z < mn - 0.002) { mn = z; antic = t; } }
    // the UAL punches are thrown from a bladed stance, not along +Z: measure the strike direction at the impact
    // (fist relative to the chest) so the fighter can turn into the target while it plays
    sample(n, best.t); const ch = B('DEF-spine.003').getWorldPosition(new THREE.Vector3()), fp = hand[best.s].getWorldPosition(new THREE.Vector3());
    R.meta[n] = { impact: best.t, antic: Math.min(antic, best.t * 0.75), side: best.s, loop: false, yawOff: -Math.atan2(fp.x - ch.x, fp.z - ch.z) };
  }
  for (const n of ['Knockback', 'GetUp', 'Death', 'RollOver', 'Prone']) {
    const c = R.clips[n]; if (!c) continue;
    sample(n, 0); const a = hips.getWorldPosition(new THREE.Vector3());
    sample(n, c.duration); const b = hips.getWorldPosition(new THREE.Vector3());
    R.meta[n] = Object.assign(R.meta[n] || {}, { hips0: a, hips1: b });
  }
  // upper / lower body sub-clips (two copies each so a clip can restart while its old instance fades out)
  R.sub = {};
  for (const [n, c] of Object.entries(R.clips)) {
    const mk = (up, k) => { const s = new THREE.AnimationClip(n + (up ? '_U' : '_L') + k, c.duration, c.tracks.filter(t => isUpper(t.name.slice(0, t.name.lastIndexOf('.'))) === up)); return s; };
    R.sub[n] = [[mk(true, 0), mk(false, 0)], [mk(true, 1), mk(false, 1)]];
  }
  mixer.stopAllAction();
  Bd._rig = R;
  return R;
}

// ------------------------------------------------------------------------------------------- material ----
const fgeoCache = new Map();
function fighterGeometry(V) {
  let g = fgeoCache.get(V.key);
  if (g) return g;
  g = V.geo[0].clone();
  const j = g.attributes.aJ.array, si = new Uint16Array(j.length);
  for (let i = 0; i < j.length; i++) si[i] = Math.round(j[i]);
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(g.attributes.aW.array, 4));
  g.deleteAttribute('aJ'); g.deleteAttribute('aW');
  g.computeBoundingSphere();
  fgeoCache.set(V.key, g);
  return g;
}
function fighterMaterial(Bd, colors) {
  const src = Bd.mat;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0, map: src.map, side: THREE.DoubleSide });
  if (People.envMap) { m.envMap = People.envMap; m.envMapIntensity = People.envIntensity; }
  People.materials.add(m);
  const slots = [new THREE.Vector3(1, 1, 1)];
  for (const k of ['skin', 'hair', 'top', 'pants', 'shoes', 'hat', 'accent']) { const c = new THREE.Color(colors[k] || '#ffffff'); slots.push(new THREE.Vector3(c.r, c.g, c.b)); }
  m.userData.slots = slots;
  const eyeTex = Bd.full.eyes && Bd.full.eyes.material.map, inv = (1 / People.DETAIL_MEAN).toFixed(4);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSlot = { value: slots }; sh.uniforms.eyeMap = { value: eyeTex };
    sh.vertexShader = 'attribute float aSlot; attribute float aMode; uniform vec3 uSlot[8]; varying float vMode;\n' + sh.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
  vColor.rgb *= uSlot[int(aSlot + 0.5)]; vMode = aMode;`);
    sh.fragmentShader = 'uniform sampler2D eyeMap; varying float vMode;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
#ifdef USE_MAP
  if (vMode > 1.5) diffuseColor.rgb *= texture2D(eyeMap, vMapUv).rgb;
  else if (vMode > 0.5) diffuseColor.rgb *= texture2D(map, vMapUv).rgb * ${inv};
#endif`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  if (vMode > 0.5 && vMode < 1.5) roughnessFactor = 0.55; else if (vMode > 1.5) roughnessFactor = 0.3;');
  };
  m.customProgramCacheKey = () => 'spidey-fighter';
  return m;
}

// ------------------------------------------------------------------------------------------- ragdoll ----
// joints: bone heads (+ head top, toes). sticks keep bone lengths, a fully braced torso stays rigid.
const RD = {
  pts: ['DEF-hips', 'DEF-spine.003', 'DEF-neck', '@head', 'DEF-upper_arm.L', 'DEF-forearm.L', 'DEF-hand.L', 'DEF-upper_arm.R', 'DEF-forearm.R', 'DEF-hand.R',
    'DEF-thigh.L', 'DEF-shin.L', 'DEF-foot.L', 'DEF-thigh.R', 'DEF-shin.R', 'DEF-foot.R', 'DEF-toe.L', 'DEF-toe.R', '@handL', '@handR'],
  rigid: [[0, 1, 2, 4, 7, 10, 13]],
  sticks: [[2, 3], [1, 3], [4, 3], [7, 3], [4, 5], [5, 6], [7, 8], [8, 9], [10, 11], [11, 12], [13, 14], [14, 15], [12, 16], [11, 16], [15, 17], [14, 17], [6, 18], [5, 18], [9, 19], [8, 19]],
  // joint limits as minimum distances (fraction of the straight length): elbows, knees, neck, hips
  mins: [[4, 6, 0.45], [7, 9, 0.45], [10, 12, 0.5], [13, 15, 0.5], [0, 3, 0.85], [1, 11, 0.55], [1, 14, 0.55]],
  rad: [0.12, 0.13, 0.08, 0.1, 0.07, 0.05, 0.04, 0.07, 0.05, 0.04, 0.09, 0.06, 0.05, 0.09, 0.06, 0.05, 0.03, 0.03, 0.03, 0.03],
};
class Ragdoll {
  constructor(f) {
    this.f = f; const n = RD.pts.length;
    this.p = Array.from({ length: n }, () => new THREE.Vector3()); this.o = Array.from({ length: n }, () => new THREE.Vector3());
    this.sticks = []; this.mins = [];
    this.active = false; this.sleep = 0; this.w = 0;
  }
  // world position of joint i from the current skeleton
  jointPos(i, out) {
    const f = this.f, n = RD.pts[i];
    if (n === '@head') { const h = f.b.head; return h.localToWorld(out.set(0, 0.22 / f.boneScale, 0)); }
    if (n === '@handL' || n === '@handR') { const h = n === '@handL' ? f.b.handL : f.b.handR; return h.localToWorld(out.set(0, 0.09 / f.boneScale, 0)); }
    return f.B(n).getWorldPosition(out);
  }
  start(vel, hitPoint) {
    const f = this.f; f.root.updateMatrixWorld(true);
    const n = RD.pts.length;
    for (let i = 0; i < n; i++) {
      this.jointPos(i, this.p[i]);
      // initial velocity: animation velocity + the hit, upper body thrown harder (makes it rotate)
      const prev = f.prevJ && f.prevJ[i];
      const k = i <= 9 || i >= 18 ? 1.08 : 0.88;
      _v.copy(vel).multiplyScalar(k);
      if (hitPoint && i === hitPoint) _v.multiplyScalar(1.3);
      if (prev) _v.add(_v2.subVectors(this.p[i], prev).multiplyScalar(f.prevDt > 0 ? 1 / f.prevDt : 0).clampLength(0, 6));
      this.o[i].copy(this.p[i]).addScaledVector(_v, -1 / 60);
    }
    this.sticks.length = 0; this.mins.length = 0;
    for (const g of RD.rigid) for (let a = 0; a < g.length; a++) for (let b = a + 1; b < g.length; b++) this.sticks.push([g[a], g[b], this.p[g[a]].distanceTo(this.p[g[b]]), 1]);
    for (const [a, b] of RD.sticks) this.sticks.push([a, b, this.p[a].distanceTo(this.p[b]), b === 3 ? 0.6 : 1]);
    const len = (a, b, c) => this.p[a].distanceTo(this.p[b]) + this.p[b].distanceTo(this.p[c]);
    for (const [a, c, fr] of RD.mins) {
      const mid = a === 4 ? 5 : a === 7 ? 8 : a === 10 ? 11 : a === 13 ? 14 : -1;
      const L = mid >= 0 ? len(a, mid, c) : this.p[a].distanceTo(this.p[c]);
      this.mins.push([a, c, L * fr]);
    }
    // rest frames for mapping back onto bones
    const B = f.rd = {};
    const frame = (up0, side0, out) => { const u = _v.copy(up0).normalize(), s = _v2.copy(side0); s.addScaledVector(u, -s.dot(u)).normalize(); const fw = _v3.crossVectors(s, u); return out.makeBasis(s, u, fw); };
    B.hipsQ = f.b.hips.getWorldQuaternion(new THREE.Quaternion()); B.chestQ = f.b.chest.getWorldQuaternion(new THREE.Quaternion()); B.headQ = f.b.head.getWorldQuaternion(new THREE.Quaternion());
    B.hipsF = frame(_v.subVectors(this.p[1], this.p[0]).clone(), _v2.subVectors(this.p[13], this.p[10]).clone(), new THREE.Matrix4());
    B.chestF = frame(_v.subVectors(this.p[2], this.p[1]).clone(), _v2.subVectors(this.p[7], this.p[4]).clone(), new THREE.Matrix4());
    B.headF = frame(_v.subVectors(this.p[3], this.p[2]).clone(), _v2.subVectors(this.p[7], this.p[4]).clone(), new THREE.Matrix4());
    B.limbs = [['upper_arm.L', 4, 5], ['forearm.L', 5, 6], ['hand.L', 6, 18], ['upper_arm.R', 7, 8], ['forearm.R', 8, 9], ['hand.R', 9, 19], ['thigh.L', 10, 11], ['shin.L', 11, 12], ['foot.L', 12, 16], ['thigh.R', 13, 14], ['shin.R', 14, 15], ['foot.R', 15, 17]]
      .map(([n, a, b]) => ({ bone: f.B('DEF-' + n), a, b, q0: f.B('DEF-' + n).getWorldQuaternion(new THREE.Quaternion()), d0: _v.subVectors(this.p[b], this.p[a]).normalize().clone() }));
    B.mid = ['DEF-spine.001', 'DEF-spine.002', 'DEF-neck', 'DEF-shoulder.L', 'DEF-shoulder.R'].map(n => ({ bone: f.B(n), q0: f.B(n).getWorldQuaternion(new THREE.Quaternion()) }));
    this.floor = f.floorY; this.active = true; this.sleep = 0; this.t = 0; this.acc = 0;
  }
  step(dt, collide) {
    const G = this.f.gravity, n = this.p.length;
    this.acc += Math.min(dt, 0.05); this.t += dt;
    while (this.acc >= 1 / 90) {
      this.acc -= 1 / 90; const h = 1 / 90;
      let ke = 0;
      for (let i = 0; i < n; i++) {
        const p = this.p[i], o = this.o[i];
        const vx = (p.x - o.x) * 0.997, vy = (p.y - o.y) * 0.997, vz = (p.z - o.z) * 0.997;
        ke += vx * vx + vy * vy + vz * vz;
        o.copy(p); p.x += vx; p.y += vy - G * h * h; p.z += vz;
        if (this.f.struggle > 0 && (i === 6 || i === 9 || i === 12 || i === 15 || i === 3)) {   // pinned K.O.: limbs keep fighting the web
          const s = this.f.struggle, t = this.t * 7 + i * 1.7;
          p.x += Math.sin(t) * 0.0016 * s; p.z += Math.cos(t * 1.3) * 0.0016 * s; p.y += Math.max(0, Math.sin(t * 0.9)) * 0.0022 * s;
        }
      }
      for (let it = 0; it < 6; it++) {
        for (const [a, b, L, k] of this.sticks) {
          const pa = this.p[a], pb = this.p[b];
          _v.subVectors(pb, pa); const d = _v.length() || 1e-6, diff = (d - L) / d * 0.5 * k;
          pa.addScaledVector(_v, diff); pb.addScaledVector(_v, -diff);
        }
        for (const [a, b, L] of this.mins) {
          const pa = this.p[a], pb = this.p[b];
          _v.subVectors(pb, pa); const d = _v.length() || 1e-6; if (d >= L) continue;
          const diff = (d - L) / d * 0.5; pa.addScaledVector(_v, diff); pb.addScaledVector(_v, -diff);
        }
        // knees bend forward only (pelvis frame)
        _v2.subVectors(this.p[13], this.p[10]); _v3.subVectors(this.p[1], this.p[0]);
        const fw = _v.crossVectors(_v2, _v3).normalize().multiplyScalar(this.f.rig.LX > 0 ? 1 : -1);
        for (const [hp, kn, an] of [[10, 11, 12], [13, 14, 15]]) {
          const mid = _v2.addVectors(this.p[hp], this.p[an]).multiplyScalar(0.5), dk = _v3.subVectors(this.p[kn], mid).dot(fw);
          if (dk < 0.02) this.p[kn].addScaledVector(fw, 0.02 - dk);
        }
        for (let i = 0; i < n; i++) {
          const p = this.p[i], o = this.o[i], r = RD.rad[i];
          if (p.y < this.floor + r) {
            p.y = this.floor + r;
            o.x = lerp(o.x, p.x, 0.25); o.z = lerp(o.z, p.z, 0.25);   // ground friction
            if (o.y < p.y) o.y = p.y + (o.y - p.y) * -0.2;            // small bounce
          }
          if (collide && collide(p)) { p.x = o.x; p.z = o.z; }
        }
      }
      if (ke < 0.000004 * n && this.t > 0.6 && this.f.struggle <= 0) this.sleep += h; else this.sleep = 0;
    }
  }
  // write the joint positions back onto the skeleton
  apply(w) {
    const f = this.f, B = f.rd, P = this.p;
    const frame = (up0, side0, out) => { const u = _v.copy(up0).normalize(), s = _v2.copy(side0); s.addScaledVector(u, -s.dot(u)).normalize(); const fw = _v3.crossVectors(s, u); return out.makeBasis(s, u, fw); };
    const delta = (F0, up, side) => { frame(up, side, _m); const q = new THREE.Quaternion().setFromRotationMatrix(_m); const q0 = new THREE.Quaternion().setFromRotationMatrix(F0); return q.multiply(q0.invert()); };
    const Rh = delta(B.hipsF, _v.subVectors(P[1], P[0]).clone(), _v2.subVectors(P[13], P[10]).clone());
    const Rc = delta(B.chestF, _v.subVectors(P[2], P[1]).clone(), _v2.subVectors(P[7], P[4]).clone());
    const Rd = delta(B.headF, _v.subVectors(P[3], P[2]).clone(), _v2.subVectors(P[7], P[4]).clone());
    const world = new Map();
    world.set(f.b.hips, Rh.clone().multiply(B.hipsQ));
    world.set(B.mid[0].bone, new THREE.Quaternion().slerpQuaternions(Rh, Rc, 0.35).multiply(B.mid[0].q0));
    world.set(B.mid[1].bone, new THREE.Quaternion().slerpQuaternions(Rh, Rc, 0.7).multiply(B.mid[1].q0));
    world.set(f.b.chest, Rc.clone().multiply(B.chestQ));
    world.set(B.mid[2].bone, new THREE.Quaternion().slerpQuaternions(Rc, Rd, 0.5).multiply(B.mid[2].q0));
    world.set(f.b.head, Rd.clone().multiply(B.headQ));
    world.set(B.mid[3].bone, Rc.clone().multiply(B.mid[3].q0)); world.set(B.mid[4].bone, Rc.clone().multiply(B.mid[4].q0));
    for (const L of B.limbs) { _v.subVectors(P[L.b], P[L.a]).normalize(); _q.setFromUnitVectors(L.d0, _v); world.set(L.bone, _q.clone().multiply(L.q0)); }
    // hierarchy order: parents before children
    const order = [f.b.hips, B.mid[0].bone, B.mid[1].bone, f.b.chest, B.mid[2].bone, f.b.head, B.mid[3].bone, B.mid[4].bone, ...B.limbs.map(l => l.bone)];
    const pw = new THREE.Quaternion();
    for (const b of order) {
      const target = world.get(b);
      if (world.has(b.parent)) pw.copy(world.get(b.parent)); else b.parent.getWorldQuaternion(pw);
      _q.copy(pw).invert().multiply(target);
      if (w < 1) b.quaternion.slerp(_q, w); else b.quaternion.copy(_q);
      if (w < 1) { b.parent.getWorldQuaternion(pw); world.set(b, pw.multiply(b.quaternion).clone()); }
    }
    // pelvis position
    _v.copy(P[0]); f.b.hips.parent.worldToLocal(_v);
    if (w < 1) f.b.hips.position.lerp(_v, w); else f.b.hips.position.copy(_v);
  }
  centre(out) { return out.copy(this.p[0]); }
}

// ------------------------------------------------------------------------------------------- fighter ----
export class Fighter {
  constructor(spec, opts = {}) {
    const Bd = People.bodies[spec.body];
    this.spec = spec; this.Bd = Bd; this.rig = rigFor(Bd);
    const V = People.getVariant(spec);
    this.root = new THREE.Group(); this.root.name = 'fighter';
    this.pivot = new THREE.Group(); this.pivot.position.y = PIVOT; this.root.add(this.pivot);
    this.model = cloneSkel(Bd.full.scene); this.model.position.y = -PIVOT; this.pivot.add(this.model);
    let body = null; this.model.traverse(n => { if (n.isSkinnedMesh && n.material.name === 'M_Body') body = n; });
    const skel = body.skeleton;
    const drop = []; this.model.traverse(n => { if (n.isMesh) drop.push(n); }); drop.forEach(n => n.removeFromParent());
    bakeTransforms(this.model, Bd);
    this.mat = fighterMaterial(Bd, spec.colors || {});
    this.mesh = new THREE.SkinnedMesh(fighterGeometry(V), this.mat);
    this.mesh.frustumCulled = false; this.mesh.castShadow = opts.shadow !== false; this.mesh.name = 'fighter-mesh';
    this.model.add(this.mesh); this.mesh.bind(skel, new THREE.Matrix4());
    this.B = (n) => bone(this.model, n);
    this.b = { hips: this.B('DEF-hips'), s1: this.B('DEF-spine.001'), s2: this.B('DEF-spine.002'), chest: this.B('DEF-spine.003'), neck: this.B('DEF-neck'), head: this.B('DEF-head'),
      uaL: this.B('DEF-upper_arm.L'), uaR: this.B('DEF-upper_arm.R'), faL: this.B('DEF-forearm.L'), faR: this.B('DEF-forearm.R'), handL: this.B('DEF-hand.L'), handR: this.B('DEF-hand.R'),
      thL: this.B('DEF-thigh.L'), thR: this.B('DEF-thigh.R'), shL: this.B('DEF-shin.L'), shR: this.B('DEF-shin.R') };
    this.model.updateMatrixWorld(true);
    this.boneScale = this.b.hips.getWorldScale(_v).x;
    this.hipsRest = this.b.hips.position.clone();   // procedural offsets are re-applied every frame from here
    this.restQ = []; this.model.traverse(n => { if (n.isBone) this.restQ.push([n, n.quaternion.clone()]); });   // bones without tracks would accumulate
    this.mixer = new THREE.AnimationMixer(this.model);
    this.acts = new Map();
    this.scale = spec.scale || 1; this.root.scale.setScalar(this.scale);
    // state
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.grounded = true;
    this.yaw = 0; this.face = null; this.rootYaw = 0; this.speed = 0; this.back = 0; this.phase = Math.random();
    this.guard = 1; this.guardT = 1;
    this.overlays = [];          // { name, k, t, w, target, fade, speed, loop, lower, timeFn, hold, end }
    this.state = 'stance'; this.stateT = 0; this.busy = false;
    this.spring = { tp: 0, tr: 0, ty: 0, hp: 0, hr: 0, vtp: 0, vtr: 0, vty: 0, vhp: 0, vhr: 0, dip: 0, vdip: 0 };
    this.tumble = { th: 0, w: 0, target: 0, axisYaw: 0 };
    this.pivotQ = new THREE.Quaternion(); this.pivotLift = 0;
    this.rootOff = new THREE.Vector3();      // visual root offset (floor clips move the hips; consumed by the owner)
    this.flail = 0; this.struggle = 0; this.t = Math.random() * 100;
    this.gravity = opts.gravity || 20; this.floorY = 0; this.collide = opts.collide || null;
    this.ragdoll = new Ragdoll(this); this.rdW = 0;
    this.prevJ = null; this.prevDt = 0;
    this.attack = null; this.lying = 0;     // lying: +1 face-up, -1 face-down
    if (opts.scene) opts.scene.add(this.root);
    this._loco();
    this.update(0);
  }
  hand(side = 'R') { return side === 'L' ? this.b.handL : this.b.handR; }
  flash(r, g, b) { this.mat.emissive.setRGB(r, g, b); }
  setColors(colors) { const s = this.mat.userData.slots; ['skin', 'hair', 'top', 'pants', 'shoes', 'hat', 'accent'].forEach((k, i) => { const c = new THREE.Color(colors[k] || '#ffffff'); s[i + 1].set(c.r, c.g, c.b); }); }
  dispose() { this.root.removeFromParent(); this.mixer.stopAllAction(); People.materials.delete(this.mat); this.mat.dispose(); }

  // ---- actions
  _act(clip) { let a = this.acts.get(clip); if (!a) { a = this.mixer.clipAction(clip); a.play(); a.timeScale = 0; a.weight = 0; a.enabled = true; a.setLoop(THREE.LoopRepeat, Infinity); this.acts.set(clip, a); } return a; }
  _pair(name, k = 0) { const s = this.rig.sub[name]; return s ? [this._act(s[k][0]), this._act(s[k][1])] : null; }
  _loco() {
    this.loco = {};
    for (const n of ['Walk', 'Jog', 'Sprint', 'Guard', 'Idle']) this.loco[n] = this._pair(n);
  }
  clipLen(n) { const c = this.rig.clips[n]; return c ? c.duration : 0; }
  // start an overlay clip; o: { fade, speed, loop, hold, lower (0..1 or 'auto'), from, timeFn, end }
  overlay(name, o = {}) {
    if (!this.rig.clips[name]) return null;
    const fade = o.fade ?? FADE.clip;
    for (const ov of this.overlays) { ov.target = 0; ov.fade = Math.min(ov.fade || fade, fade); }
    // reuse a pair that is not in use (each clip has two)
    const used = new Set(this.overlays.filter(v => v.name === name && v.w > 0.001).map(v => v.k));
    const k = used.has(0) ? (used.has(1) ? 0 : 1) : 0;
    if (used.has(k)) this.overlays = this.overlays.filter(v => !(v.name === name && v.k === k));
    const ov = { name, k, pair: this._pair(name, k), t: o.from || 0, w: o.w0 || 0, target: 1, fade, speed: o.speed ?? 1, loop: o.loop ?? !!(this.rig.meta[name] && this.rig.meta[name].loop),
      lower: o.lower ?? 1, timeFn: o.timeFn || null, hold: !!o.hold, end: o.end || null, outFade: o.outFade ?? FADE.out, dur: this.clipLen(name),
      cut: !!o.cut, offIn: o.offIn || null, offOut: null };
    this.overlays.push(ov);
    return ov;
  }
  get top() { for (let i = this.overlays.length - 1; i >= 0; i--) if (this.overlays[i].target > 0) return this.overlays[i]; return null; }
  _clearOverlays(fade = FADE.out) { for (const ov of this.overlays) { ov.target = 0; ov.fade = fade; } }

  // ---- high level states
  play(state, o = {}) {
    const S = this.spring, prevState = this.state;
    if (this.state === 'ko' && state !== 'revive') return;
    const setState = (s) => { this.state = s; this.stateT = 0; };
    switch (state) {
      case 'stance': case 'loco': setState('stance'); this.busy = false; this._clearOverlays(o.fade ?? FADE.out); this.attack = null; break;
      case 'jab': case 'cross': case 'hook': case 'kick': {
        const clip = { jab: 'Jab', cross: 'Cross', hook: 'Hook', kick: 'Kick' }[state], M = this.rig.meta[clip];
        const W = Math.max(0.05, o.windup ?? 0.45), strike = o.strike ?? 1.25;
        const A = this.attack = { clip, W, wind: W, t: 0, M, strike, impactT: null, hitT: W + (M.impact - M.antic) / strike };
        // time warp: wind-up stretches 0 -> anticipation pose (ease in, then a held coil), strike plays fast to the
        // impact, recovery at normal speed
        const ov = this.overlay(clip, { fade: FADE[state], lower: clip === 'Kick' ? 1 : 'auto', outFade: FADE.outAttack, timeFn: (t) => {
          const w = A.wind;   // remaining wind-up (may be driven from outside via setWindup)
          if (w > 0) { const p = clamp(1 - w / A.W, 0, 1); const e = p < 0.7 ? smooth(0, 0.7, p) * 0.92 : 0.92 + (p - 0.7) / 0.3 * 0.08; return e * M.antic; }
          if (A.impactT === null) A.impactT = t;
          const s = t - A.impactT, toImp = (M.impact - M.antic) / strike;
          return s < toImp ? M.antic + s * strike : M.impact + (s - toImp) * (o.recover ?? 1);
        }, end: () => this.play('stance', { fade: FADE.outAttack }) });
        ov.speed = 1; setState('attack'); this.busy = false;
        break;
      }
      case 'hit': {   // additive: springs; a short upper-body flinch clip if none is playing
        const s = clamp(o.strength ?? 0.5, 0.1, 2), zone = o.zone || 'body';
        this._impulse(o.dir, s, zone);
        if (this.state === 'down' || this.state === 'air' || this.state === 'getup' || this.state === 'ko') break;
        const t = this.top, flinch = zone === 'head' ? 'HitHead' : 'HitChest';
        if (!t || (t.name !== 'HitHead' && t.name !== 'HitChest') || t.t > 0.28) {
          this.overlay(flinch, { fade: FADE.hit, lower: 0.35, speed: 1.15, outFade: FADE.outHit, end: () => this.play('stance', { fade: FADE.outHit }) });
          setState('hit');
        }
        this.attack = null;
        break;
      }
      case 'stagger': {   // heavy hit on the ground: bigger springs, slower flinch, legs stumble (locomotion runs backwards)
        const s = clamp(o.strength ?? 1, 0.5, 2.5);
        this._impulse(o.dir, s * 1.4, o.zone || 'head');
        if (this.state === 'down' || this.state === 'air' || this.state === 'ko') break;
        this.overlay(o.zone === 'body' ? 'HitChest' : 'HitHead', { fade: FADE.stagger, lower: 0, speed: 0.7, outFade: FADE.outHit, end: () => this.play('stance', { fade: FADE.outHit }) });
        S.vdip -= 0.5 * s; setState('stagger'); this.attack = null;
        break;
      }
      case 'launch': case 'juggle': {
        const dir = _v.copy(o.dir || Z).setY(0); if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1); dir.normalize();
        const s = clamp(o.strength ?? 1, 0.3, 3);
        if (this.state !== 'air') {
          // face the attacker and fall backwards, unless hit from behind (then fall forwards)
          const fwd = _v2.set(Math.sin(this.rootYaw), 0, Math.cos(this.rootYaw));
          const fromBehind = fwd.dot(dir) > 0.35;
          const T = this.tumble;
          T.dirSign = fromBehind ? -1 : 1;
          T.yaw = fromBehind ? Math.atan2(dir.x, dir.z) : Math.atan2(-dir.x, -dir.z);
          let offIn = null;
          if (this.lying) {   // launched off the floor: keep the lying orientation, hips back over the root
            T.dirSign = this.lying > 0 ? 1 : -1; T.yaw = this.rootYaw;
            const h = this.rig.meta[this.lying > 0 ? 'Knockback' : 'Prone'].hips1; offIn = this._toWorld(h.x, h.z);
          }
          T.th = 0;
          T.w = T.dirSign * (this.lying ? 11 : 2.2 + 2.6 * s);
          T.target = T.dirSign * (o.flip ? Math.PI * 2 + 1.5 : 1.5);
          this.overlay('Air', { fade: FADE.air, lower: 1, loop: true, offIn });
          setState('air'); this.lying = 0; this.flail = 1;
        } else {
          this.tumble.w += this.tumble.dirSign * (1.2 + 1.5 * s);
          this.flail = 1;
        }
        this._impulse(o.dir, s * 0.8, o.zone || 'body');
        this.attack = null; this.busy = true;
        break;
      }
      case 'land': {   // touched down from the air: lying, or (small hops) back on the feet
        const T = this.tumble;
        const th = T.th % (Math.PI * 2), a = Math.abs(Math.atan2(Math.sin(th), Math.cos(th)));
        if (a < 0.7 && !o.down) { this._resetPivot(); S.vdip -= 1.2; this.play('stance', { fade: FADE.land }); break; }
        // face up if the chest points up
        const faceUp = Math.cos(th - Math.PI / 2) > 0;
        this._lie(faceUp ? 1 : -1, FADE.land);
        break;
      }
      case 'knockdown': {   // from standing: Knockback clip falls onto the back (or prone fall if hit from behind)
        const dir = o.dir ? _v.copy(o.dir).setY(0).normalize() : null;
        const fromBehind = dir && _v2.set(Math.sin(this.rootYaw), 0, Math.cos(this.rootYaw)).dot(dir) > 0.35;
        if (fromBehind) { this.play('launch', { dir: o.dir, strength: 0.6 }); this.tumble.target = -1.5; break; }
        if (dir) this.rootYaw = Math.atan2(-dir.x, -dir.z);
        this.overlay('Knockback', { fade: FADE.knockdown, lower: 1, hold: true });
        setState('down'); this.lying = 1; this.busy = true; this.attack = null; this.downT = 0;
        break;
      }
      case 'getup': {
        if (this.state !== 'down') break;
        if (this.lying < 0) {   // face-down: roll onto the back first (Prone and RollOver start identical)
          const ro = this.overlay('RollOver', { fade: FADE.rollover, lower: 1, cut: true, end: () => {
            this.overlays = this.overlays.filter(v => v !== ro);
            this.rootYaw += Math.PI; this.lying = 1;   // RollOver ends as GetUp's first pose turned by pi
            this.overlays.forEach(v => { v.w = 0; v.target = 0; });
            this.overlay('GetUp', { fade: 0.01, w0: 1, lower: 1, end: () => this._stoodUp() });
          } });
        } else {
          // Knockback's last pose -> GetUp's first: keep the hips in place while they cross-fade
          const a = this.rig.meta.Knockback.hips1, b0 = this.rig.meta.GetUp.hips0;
          this.overlay('GetUp', { fade: FADE.getup, lower: 1, offIn: this._toWorld(a.x - b0.x, a.z - b0.z), end: () => this._stoodUp() });
        }
        setState('getup'); this.busy = true;
        break;
      }
      case 'struggle': this.overlay('Struggle', { fade: FADE.struggle, lower: 1, loop: true }); setState('struggle'); this.busy = true; this.attack = null; break;
      case 'yank': {
        this.overlay('Air', { fade: FADE.yank, lower: 1, loop: true }); this.flail = 1.4; setState('yank'); this.busy = true; this.attack = null;
        this.tumble.th = 0; this.tumble.w = 0; this.tumble.target = -0.35; this.tumble.dirSign = -1;
        if (o.toward) this.tumble.yaw = Math.atan2(o.toward.x - this.pos.x, o.toward.z - this.pos.z);
        break;
      }
      case 'ko': {
        const vel = o.vel ? _v3.copy(o.vel) : _v3.set(0, 0, 0);
        this.root.updateMatrixWorld(true);
        this.ragdoll.start(vel, o.zone === 'head' ? 3 : 1);
        setState('ko'); this.busy = true; this.attack = null; this.rdW = 0;
        break;
      }
      case 'revive': this.ragdoll.active = false; this._resetPivot(); this.lying = 0; this.struggle = 0; this.play('stance', { fade: 0.01 }); break;
      case 'clip': this.overlay(o.clip, { fade: o.fade ?? FADE.clip, lower: o.lower ?? 1, loop: o.loop, hold: o.hold, speed: o.speed, end: o.loop || o.hold ? null : () => this.play('stance') }); setState('clip:' + o.clip); this.busy = !!o.busy; break;
    }
    return this;
  }
  setWindup(remaining) { if (this.attack) { this.attack.wind = Math.max(0, remaining); this.attack.ext = true; } }
  _impulse(dir, s, zone) {
    const S = this.spring;
    let fx = 0, fz = -1;
    if (dir) { _v.copy(dir).setY(0); if (_v.lengthSq() > 1e-6) { _v.normalize(); const c = Math.cos(-this.rootYaw), sn = Math.sin(-this.rootYaw); fx = _v.x * c + _v.z * sn; fz = -_v.x * sn + _v.z * c; } }
    const head = zone === 'head';
    const k = 5.5 * s;
    // push direction (char space): -z = pushed backwards -> torso pitches back (negative about X)
    S.vtp += fz * k * (head ? 0.55 : 1) + (head ? 0 : 0.45 * k);   // body blows fold the torso forward a bit
    S.vtr += -fx * k * 0.8;
    S.vty += (Math.random() - 0.5) * k * 0.6;
    S.vhp += fz * k * (head ? 1.9 : 0.7); S.vhr += -fx * k * (head ? 1.5 : 0.6);
    S.vdip -= 0.35 * s;
  }
  _resetPivot() { this.tumble.th = 0; this.tumble.w = 0; this.tumble.target = 0; }
  _lie(side, fade) {
    // pivot back to upright while the lying clip blends in; keep the hips where they are
    const clip = side > 0 ? 'Knockback' : 'Prone';
    const M = this.rig.meta[clip];
    const hx = M.hips1.x, hz = M.hips1.z;   // hips of the lying pose relative to the root (model space)
    this.rootYaw = this.tumble.yaw ?? this.rootYaw;
    const off = this._toWorld(-hx, -hz);
    this.overlay(clip, side > 0 ? { fade, lower: 1, hold: true, from: this.clipLen('Knockback'), offIn: off } : { fade, lower: 1, loop: true, offIn: off });
    this.state = 'down'; this.stateT = 0; this.lying = side; this.busy = true; this.downT = 0; this.flail = 0.3;
    this.tumble.settle = true;
  }
  // model-space xz offset -> world (root yaw + scale)
  _toWorld(x, z) { const c = Math.cos(this.rootYaw), s = Math.sin(this.rootYaw); return new THREE.Vector3((x * c + z * s) * this.scale, 0, (-x * s + z * c) * this.scale); }
  _stoodUp() {
    // GetUp ends standing with the hips displaced from the root: as it fades into the stance, slide the visual
    // root there in step with the blend weight, so the hips never move (the owner may consume rootOff later)
    const M = this.rig.meta.GetUp, gu = this.overlays.find(v => v.name === 'GetUp' && v.target > 0);
    this.lying = 0; this.busy = false;
    this.play('stance', { fade: FADE.getup });
    if (gu) gu.offOut = this._toWorld(M.hips1.x, M.hips1.z);
  }
  consumeRootOffset(out) { out.copy(this.rootOff); this.rootOff.set(0, 0, 0); return out; }

  // ---- per frame. In: pos (feet, world), vel, grounded, face (yaw the fighter wants to look at)
  update(dt, inp = {}) {
    this.t += dt; this.stateT += dt;
    if (inp.pos) this.pos.copy(inp.pos);
    if (inp.vel) this.vel.copy(inp.vel);
    if (inp.grounded !== undefined) this.grounded = inp.grounded;
    if (inp.face !== undefined) this.face = inp.face;
    if (inp.floor !== undefined) this.floorY = inp.floor;
    if (inp.scale !== undefined && inp.scale !== this.scale) { this.scale = inp.scale; this.root.scale.setScalar(inp.scale); }
    if (inp.guard !== undefined) this.guardT = inp.guard;
    const S = this.spring;
    // ragdoll: physics owns the skeleton
    if (this.state === 'ko' && this.ragdoll.active) {
      this.struggle = inp.struggle ?? this.struggle;
      if (this.ragdoll.sleep < 1 || this.struggle > 0) this.ragdoll.step(dt, this.collide);
      this.rdW = Math.min(1, this.rdW + dt / 0.08);
      this._pose(dt, true);
      this.root.updateMatrixWorld(true);
      this.ragdoll.apply(this.rdW);
      return;
    }
    // ---- locomotion inputs
    const hv = Math.hypot(this.vel.x, this.vel.z);
    const onFeet = this.state === 'stance' || this.state === 'attack' || this.state === 'hit' || this.state === 'stagger' || this.state.startsWith('clip');
    const sp = onFeet && this.grounded ? hv : 0;
    this.speed += (sp - this.speed) * (1 - Math.exp(-10 * dt));
    const faceYaw = this.face ?? this.yaw;
    let moveYaw = hv > 0.2 ? Math.atan2(this.vel.x, this.vel.z) : faceYaw;
    let d = Math.atan2(Math.sin(moveYaw - faceYaw), Math.cos(moveYaw - faceYaw));
    // backpedal when moving away from the facing direction
    const backT = this.speed > 0.3 && Math.abs(d) > 1.9 ? 1 : 0;
    this.back += (backT - this.back) * (1 - Math.exp(-8 * dt));
    if (Math.abs(d) > 1.9) d = Math.atan2(Math.sin(d + Math.PI), Math.cos(d + Math.PI));
    const legOff = this.speed > 0.3 && onFeet ? clamp(d, -1.15, 1.15) : 0;
    let targetYaw = faceYaw + legOff;
    if (this.state === 'air' || this.state === 'yank') targetYaw = this.tumble.yaw ?? this.rootYaw;
    if (this.state === 'down' || this.state === 'getup') targetYaw = this.rootYaw;
    let dy = Math.atan2(Math.sin(targetYaw - this.rootYaw), Math.cos(targetYaw - this.rootYaw));
    const turnRate = this.state === 'attack' ? 6 : this.state === 'air' || this.state === 'yank' ? 14 : 9;
    this.rootYaw += dy * (1 - Math.exp(-turnRate * dt));
    this.twist = Math.atan2(Math.sin(faceYaw - this.rootYaw), Math.cos(faceYaw - this.rootYaw));
    if (!onFeet) this.twist = 0;
    // cadence locked to ground speed
    let dist = 0; const lw = this._locoW(this.speed); LOCO.forEach((l, i) => { if (l.dist) dist += lw[i] * l.dist; });
    dist = Math.max(dist, 1.3) * (this.Bd.stride || 1.05) * this.scale;
    this.phase = (this.phase + (this.speed > 0.05 ? Math.min(this.speed / dist, 2.6) : 0) * dt) % 1;
    this.guard += (this.guardT - this.guard) * (1 - Math.exp(-5 * dt));
    // ---- overlays
    for (const ov of this.overlays) {
      ov.t += dt * ov.speed;
      if (ov.target > ov.w) ov.w = Math.min(ov.target, ov.w + dt / Math.max(0.01, ov.fade));
      else if (ov.target < ov.w) ov.w = Math.max(ov.target, ov.w - dt / Math.max(0.01, ov.fade));
      const ct = ov.timeFn ? ov.timeFn(ov.t) : ov.t;
      if (ov.offIn && ov.w >= 1) { this.rootOff.add(ov.offIn); ov.offIn = null; }
      if (!ov.loop && !ov.hold && ov.target > 0 && !ov.ended && ct >= (ov.cut ? ov.dur : ov.dur - ov.outFade * 0.6)) {
        ov.ended = true;
        if (ov.end) ov.end();
        if (ov.target > 0) { ov.target = 0; ov.fade = ov.outFade; }
      }
    }
    for (const ov of this.overlays) if (ov.w <= 0.0005 && ov.target <= 0) { if (ov.offOut) this.rootOff.add(ov.offOut); ov.offOut = null; ov.offIn = null; }
    this.overlays = this.overlays.filter(ov => ov.w > 0.0005 || ov.target > 0);
    if (this.attack) { if (this.attack.wind > 0 && !this.attack.ext) this.attack.wind -= dt; this.attack.t += dt; }
    // ---- state-specific dynamics
    const T = this.tumble;
    if (this.state === 'air' || this.state === 'yank') {
      T.w += (T.target - T.th) * 10 * dt; T.w *= Math.exp(-2.2 * dt);
      T.th += T.w * dt;
      this.flail = Math.max(this.state === 'yank' ? 1.2 : 0.55, this.flail - dt * 0.6);
    } else if (T.th !== 0) {
      // settle the pivot back to upright (lying poses are in the clips)
      T.th *= Math.exp(-14 * dt); if (Math.abs(T.th) < 0.002) T.th = 0;
      this.flail = Math.max(0, this.flail - dt * 2);
    } else this.flail = Math.max(0, this.flail - dt * 2);
    if (this.state === 'down') this.downT = (this.downT || 0) + dt;
    // springs
    const k = 95, c = 11, kh = 140, ch = 12;
    S.vtp += (-k * S.tp - c * S.vtp) * dt; S.tp += S.vtp * dt;
    S.vtr += (-k * S.tr - c * S.vtr) * dt; S.tr += S.vtr * dt;
    S.vty += (-k * S.ty - c * S.vty) * dt; S.ty += S.vty * dt;
    S.vhp += (-kh * S.hp - ch * S.vhp) * dt; S.hp += S.vhp * dt;
    S.vhr += (-kh * S.hr - ch * S.vhr) * dt; S.hr += S.vhr * dt;
    S.vdip += (-120 * S.dip - 14 * S.vdip) * dt; S.dip += S.vdip * dt;
    this._pose(dt, false);
  }
  _locoW(v) {
    const w = LOCO.map(() => 0);
    if (v <= 0) { w[0] = 1; return w; }
    for (let i = 0; i < LOCO.length - 1; i++) if (v <= LOCO[i + 1].at) { const f = (v - LOCO[i].at) / (LOCO[i + 1].at - LOCO[i].at); w[i] = 1 - f; w[i + 1] = f; return w; }
    w[LOCO.length - 1] = 1; return w;
  }
  // blend tree -> mixer -> procedural layers -> root transform
  _pose(dt, ragdoll) {
    const R = this.rig;
    // root
    let yo = 0;
    for (const ov of this.overlays) { const M = this.rig.meta[ov.name]; if (M && M.yawOff) yo += M.yawOff * ov.w * ov.w * (3 - 2 * ov.w); }
    const Rq = _q.setFromAxisAngle(Y, this.rootYaw + yo);
    this.root.quaternion.copy(Rq);
    let ox = this.rootOff.x, oz = this.rootOff.z;
    for (const ov of this.overlays) {
      const ws = ov.w * ov.w * (3 - 2 * ov.w);
      if (ov.offIn) { ox += ov.offIn.x * ws; oz += ov.offIn.z * ws; }
      if (ov.offOut) { ox += ov.offOut.x * (1 - ws); oz += ov.offOut.z * (1 - ws); }
    }
    this.root.position.set(this.pos.x + ox, this.pos.y, this.pos.z + oz);
    if (ragdoll) return;
    const T = this.tumble;
    this.pivot.quaternion.setFromAxisAngle(X, -T.th);   // th > 0 = falling backwards
    this.pivot.position.y = PIVOT;
    for (const a of this.acts.values()) a.weight = 0;
    // overlay weights: newest on top
    let restU = 1, restL = 1;
    const list = [];
    for (let i = this.overlays.length - 1; i >= 0; i--) {
      const ov = this.overlays[i];
      const w = ov.w * ov.w * (3 - 2 * ov.w);
      let lower = ov.lower === 'auto' ? 1 - smooth(0.5, 1.6, this.speed) : ov.lower;
      const wu = Math.min(restU, w), wl = Math.min(restL, w * lower);
      restU -= wu; restL -= wl;
      list.push([ov, wu, wl]);
    }
    // locomotion (upper: guard or arm swing; lower: stance / walk / jog / sprint)
    const lw = this._locoW(this.speed), guard = this.guard * (1 - smooth(4, 7, this.speed) * 0.85);
    const L = this.loco;
    const back = this.back > 0.5;
    const cyc = (n) => { const d = R.clips[n].duration; const p = (this.phase + (n === 'Jog' ? 0.95 : n === 'Sprint' ? 0.85 : 0)) % 1; return (back ? 1 - p : p) * d; };
    const set = (a, w, t) => { if (w <= 0) return; a.weight += w; a.time = t; };
    // stance: guard pose with idle legs blended toward the guard stance
    const stanceT = 0.2;
    set(L.Guard[1], restL * lw[0], stanceT);
    set(L.Walk[1], restL * lw[1], cyc('Walk')); set(L.Jog[1], restL * lw[2], cyc('Jog')); set(L.Sprint[1], restL * lw[3], cyc('Sprint'));
    const armSwing = 1 - guard;
    set(L.Guard[0], restU * guard, stanceT);
    if (armSwing > 0) {
      const tot = lw[1] + lw[2] + lw[3];
      if (tot < 0.01) set(L.Idle[0], restU * armSwing, this.t % R.clips.Idle.duration);
      else { set(L.Walk[0], restU * armSwing * lw[1] / tot, cyc('Walk')); set(L.Jog[0], restU * armSwing * lw[2] / tot, cyc('Jog')); set(L.Sprint[0], restU * armSwing * lw[3] / tot, cyc('Sprint')); }
    }
    for (const [ov, wu, wl] of list) {
      let t = ov.timeFn ? ov.timeFn(ov.t) : ov.t;
      t = ov.loop ? ((t % ov.dur) + ov.dur) % ov.dur : clamp(t, 0, ov.dur - 0.002);
      if (wu > 0) { ov.pair[0].weight += wu; ov.pair[0].time = t; }
      if (wl > 0) { ov.pair[1].weight += wl; ov.pair[1].time = t; }
    }
    for (const a of this.acts.values()) a.enabled = a.weight > 1e-4;
    // undo last frame's procedural layers (restore the pure mixer output). Not a reset to rest: PropertyMixer only
    // writes a property when its blended value changed, so held poses rely on the bones keeping the mixer's values
    for (const r of this.restQ) r[0].quaternion.copy(r[2] || r[1]);
    this.b.hips.position.copy(this.hipsSnap || this.hipsRest);
    this.mixer.update(0);
    for (const r of this.restQ) (r[2] || (r[2] = new THREE.Quaternion())).copy(r[0].quaternion);
    (this.hipsSnap || (this.hipsSnap = new THREE.Vector3())).copy(this.b.hips.position);
    // ---- procedural layers (character-space rotations about each joint)
    this.root.updateMatrixWorld(true);
    this._bq = (this._bq || new THREE.Quaternion()).multiplyQuaternions(this.root.quaternion, this.pivot.quaternion);
    const S = this.spring, b = this.b, LX = R.LX;
    const stance = restL * lw[0] * (this.state === 'stance' ? 1 : 0.5);
    const tt = this.t;
    // weight shift + breathing in the stance
    if (stance > 0.01) {
      const sw = Math.sin(tt * 2.1), bob = Math.sin(tt * 4.2);
      b.hips.position.x += 0.012 * sw * stance / this.boneScale;
      b.hips.position.y += -0.006 * (0.5 + 0.5 * bob) * stance / this.boneScale;
      this._rot(b.hips, Z, -0.035 * sw * stance);
      this._rot(b.chest, Z, 0.045 * sw * stance);
      this._rot(b.chest, X, 0.02 * bob * stance);
      // feet stay planted: counter-rotate the thighs against the hip roll
      this._rot(b.thL, Z, 0.035 * sw * stance); this._rot(b.thR, Z, 0.035 * sw * stance);
    }
    // aim twist toward the target (strafing / circling), spread down the spine
    const tw = clamp(this.twist || 0, -1.2, 1.2);
    if (Math.abs(tw) > 0.01) { this._rot(b.s1, Y, tw * 0.25); this._rot(b.s2, Y, tw * 0.3); this._rot(b.chest, Y, tw * 0.3); this._rot(b.neck, Y, tw * 0.15); }
    // telegraph: coil (load the hips, turn the striking shoulder away) during the wind-up
    const A = this.attack;
    if (A && A.wind > 0) {
      const p = smooth(0, 1, 1 - A.wind / A.W), side = A.M.side === 'R' ? -LX : LX;
      this._rot(b.s2, Y, side * 0.12 * p); this._rot(b.chest, Y, side * 0.14 * p);
      b.hips.position.y -= 0.03 * p / this.boneScale;
      this._rot(b.thL, X, -0.08 * p); this._rot(b.thR, X, -0.08 * p); this._rot(b.shL, X, 0.16 * p); this._rot(b.shR, X, 0.16 * p);
    }
    // hit springs (additive)
    if (Math.abs(S.tp) + Math.abs(S.tr) + Math.abs(S.ty) > 1e-4) {
      this._rot(b.s1, X, S.tp * 0.3); this._rot(b.s2, X, S.tp * 0.35); this._rot(b.chest, X, S.tp * 0.35);
      this._rot(b.s1, Z, S.tr * 0.3); this._rot(b.s2, Z, S.tr * 0.35); this._rot(b.chest, Z, S.tr * 0.35);
      this._rot(b.s2, Y, S.ty * 0.5); this._rot(b.chest, Y, S.ty * 0.5);
      this._rot(b.uaL, X, -S.tp * 0.8); this._rot(b.uaR, X, -S.tp * 0.8);
      this._rot(b.uaL, Z, LX * Math.abs(S.tp) * 0.6); this._rot(b.uaR, Z, -LX * Math.abs(S.tp) * 0.6);
    }
    if (Math.abs(S.hp) + Math.abs(S.hr) > 1e-4) { this._rot(b.neck, X, S.hp * 0.4); this._rot(b.head, X, S.hp * 0.6); this._rot(b.neck, Z, S.hr * 0.4); this._rot(b.head, Z, S.hr * 0.6); }
    if (Math.abs(S.dip) > 1e-4) { b.hips.position.y += Math.min(0, S.dip) * 0.12 / this.boneScale; }
    // flailing limbs (airborne / yanked / just landed)
    if (this.flail > 0.01) {
      const f = this.flail, n = (a, s) => Math.sin(tt * a + s) * 0.6 + Math.sin(tt * a * 1.7 + s * 2.3) * 0.4;
      this._rot(b.uaL, X, 0.7 * f * n(9, 0)); this._rot(b.uaR, X, 0.7 * f * n(8.3, 1.3));
      this._rot(b.uaL, Z, 0.4 * f * n(7.1, 2)); this._rot(b.uaR, Z, 0.4 * f * n(7.7, 3));
      this._rot(b.faL, X, -0.5 * f * (0.5 + 0.5 * n(10, 1))); this._rot(b.faR, X, -0.5 * f * (0.5 + 0.5 * n(9.4, 4)));
      this._rot(b.thL, X, 0.45 * f * n(6.3, 5)); this._rot(b.thR, X, 0.45 * f * n(6.9, 6));
      this._rot(b.shL, X, 0.35 * f * (0.5 + 0.5 * n(7.5, 2))); this._rot(b.shR, X, 0.35 * f * (0.5 + 0.5 * n(8.1, 7)));
      this._rot(b.head, X, 0.15 * f * n(5, 3));
    }
    // web struggle noise on top of the Struggle loop
    if (this.state === 'struggle') { const s = Math.sin(tt * 13) * 0.06 + Math.sin(tt * 21) * 0.03; this._rot(b.chest, Z, s); this._rot(b.head, Y, s * 2); }
    // remember joint positions (ragdoll start velocity)
    this.root.updateMatrixWorld(true);
    if (!this.jCur) { this.jCur = RD.pts.map(() => new THREE.Vector3()); this.prevJ = RD.pts.map(() => new THREE.Vector3()); }
    const tmp = this.prevJ; this.prevJ = this.jCur; this.jCur = tmp;
    for (let i = 0; i < RD.pts.length; i++) this.ragdoll.jointPos(i, this.jCur[i]);
    if (dt > 0) this.prevDt = dt;
  }
  // rotate a bone about a character-space axis by angle (rad) around its own joint
  _rot(bn, axis, ang) {
    if (!ang) return;
    bn.parent.getWorldQuaternion(_q2);
    _v.copy(axis).applyQuaternion(this._bq || this.root.quaternion);
    _q.setFromAxisAngle(_v, ang);
    _q3.copy(_q2).invert().multiply(_q).multiply(_q2);
    bn.quaternion.premultiply(_q3);
    bn.updateMatrixWorld(true);
  }
}

export const Fighters = { Fighter, rigFor, FADE };
export default Fighters;
