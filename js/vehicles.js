// Vehicles: baked car models (assets/cars/<type>/), instanced rendering with LODs, spinning / steering wheels,
// brake / head / beacon lights, traffic AI (lanes, curved turns, red lights, following distance, yielding to people,
// reacting to the player), parked cars along the curbs and police dispatch.
// Owned by the vehicles helper. Hooks: window.game.vehicles (see DESIGN.md "Module map / hooks").
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/addons/loaders/GLTFLoader.js';

const V3 = THREE.Vector3;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

// type table: weight = share of moving traffic; vmax m/s; paint = random colours from PAINT (else fixed livery)
// handling / body profile per type (from size and mass): accel m/s^2, brake = comfortable / max decel, plan = decel used to
// plan stops at lights, head = following headway s, react = green-light reaction delay range s, body spring-damper:
// f Hz / zeta, pitch / roll deg per m/s^2, h0 = pivot height, bump = heave kick scale, wander = lane wander m
export const VTYPES = [
  { id: 'sedan', weight: 0.33, vmax: [9, 13], paint: true, mass: 1550, accel: 2.4, brake: [3.4, 8], plan: 3.2, head: 0.9, react: [0.35, 1.3],
    f: 1.6, zeta: 0.42, pitch: 0.55, roll: 0.65, h0: 0.55, bump: 1.0, wander: 0.12 },
  { id: 'taxi', weight: 0.25, vmax: [10, 14.5], paint: false, mass: 1600, accel: 3.1, brake: [4.4, 8.5], plan: 4.4, head: 0.6, react: [0.15, 0.55],
    f: 1.6, zeta: 0.4, pitch: 0.6, roll: 0.7, h0: 0.55, bump: 1.0, wander: 0.16, jitter: true },
  { id: 'suv', weight: 0.2, vmax: [9, 13], paint: true, mass: 2050, accel: 2.1, brake: [3.2, 7.5], plan: 3.0, head: 1.0, react: [0.4, 1.4],
    f: 1.4, zeta: 0.38, pitch: 0.7, roll: 0.95, h0: 0.7, bump: 1.1, wander: 0.12 },
  { id: 'van', weight: 0.1, vmax: [8, 11], paint: false, mass: 5200, accel: 1.4, brake: [2.8, 6], plan: 2.6, head: 1.3, react: [0.5, 1.6],
    f: 1.15, zeta: 0.22, pitch: 0.8, roll: 1.5, h0: 1.1, bump: 1.4, wander: 0.1 },
  { id: 'bus', weight: 0.06, vmax: [7, 9.5], paint: false, mass: 13000, accel: 0.95, brake: [2.4, 5], plan: 2.2, head: 1.5, react: [0.7, 1.8],
    f: 0.95, zeta: 0.2, pitch: 1.05, roll: 1.25, h0: 1.0, bump: 1.6, wander: 0.08 },
  { id: 'police', weight: 0.0, vmax: [10, 13], paint: false, mass: 2200, accel: 2.9, brake: [3.8, 8.5], plan: 3.6, head: 0.8, react: [0.2, 0.7],
    f: 1.5, zeta: 0.42, pitch: 0.6, roll: 0.8, h0: 0.7, bump: 1.0, wander: 0.08 },
];
const PAINT = [0xf2f2f0, 0xeeeeec, 0x1a1b1d, 0x26282b, 0xb8bcc0, 0x9ea2a6, 0x6d7176, 0x1f3157, 0x8e1a1a, 0xc9bfa6, 0x2c4337, 0x5a1e24];

export class Vehicles {
  // ctx: { scene, Q, quality, low, manager, maxAniso, buildingMats, getEnvMap, city:{N,PITCH,HALF,ROAD,CURB_H},
  //        sigState(ix,iz,axis,t), worldT(), player(), enemies(), peds(), camera, burst(pos,n,hex,speed), sfx(),
  //        onBump(), showcase, label(text,x,y,z) }
  constructor(ctx) {
    this.ctx = ctx;
    const C = ctx.city;
    this.N = C.N; this.PITCH = C.PITCH; this.HALF = C.HALF; this.ROAD = C.ROAD;
    this.LANE = 1.9;            // right-hand lane centre offset from the street centre line (wide vehicles 1.6)
    this.PARK = 3.72;           // parked cars: offset of their centre from the street centre line
    this.cars = [];             // moving traffic (array shape kept compatible with the old index.html traffic)
    this.parked = [];
    this.types = [];
    this.ready = false;
    this.headlights = 0.05;     // daytime: dim DRLs only (lamps are not "stuck on")
    this.lodDist = ctx.low ? 30 : ctx.quality === 'med' ? 42 : 55;
    this.parkR = ctx.low ? 70 : ctx.quality === 'med' ? 95 : 125;
    this.nPolice = ctx.low ? 2 : 3;
    this.time = 0;
    this.dispatches = [];
    this._sirenN = null;
    this.stats = { recycled: 0, stuckRecycled: 0, drawn: 0 };
    this._load();
  }

  // ------------------------------------------------------------------ assets
  _load() {
    const ctx = this.ctx, man = ctx.manager;
    const tl = new THREE.TextureLoader(man), gl = new GLTFLoader(man);
    const tex = (url, srgb, nearest) => {
      const t = tl.load(url); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      if (nearest) { t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
      else t.anisotropy = Math.min(ctx.low ? 2 : 8, ctx.maxAniso);
      return t;
    };
    const std = !ctx.low;
    // shared wheel material (palette texture: every wheel part is a swatch)
    const pal = tex('assets/cars/wheel_palette.png', true, true), palO = tex('assets/cars/wheel_palette_orm.png', false, true);
    this.wheelMat = std ? new THREE.MeshStandardMaterial({ map: pal, roughnessMap: palO, metalnessMap: palO, envMapIntensity: 1.0 })
      : new THREE.MeshLambertMaterial({ map: pal });
    if (std) ctx.buildingMats.push(this.wheelMat);
    this.uTime = { value: 0 };
    // soft contact shadow under every drawn vehicle (one instanced draw for all types)
    {
      const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d');
      const gr = g.createRadialGradient(32, 32, 4, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.85)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      const t = new THREE.CanvasTexture(cv);
      const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      this.blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), m, this.capacity() * 2);
      this.blob.count = 0; this.blob.frustumCulled = false; this.blob.renderOrder = 1; this.blob.instanceMatrix.setUsage(THREE.DynamicDrawUsage); ctx.scene.add(this.blob);
    }
    let pending = VTYPES.length;
    VTYPES.forEach((T, ti) => {
      const base = `assets/cars/${T.id}/`;
      const type = Object.assign({ index: ti, info: null, mats: null, meshes: null, roofU: { value: 99 } }, T);
      this.types[ti] = type;
      const maps = { color: tex(base + 'color.webp', true), orm: tex(base + 'orm.webp', false), normal: tex(base + 'normal.webp', false), lights: tex(base + 'lights.webp', false) };
      maps.lights.anisotropy = 1;
      const mat = std ? new THREE.MeshStandardMaterial({ map: maps.color, aoMap: maps.orm, aoMapIntensity: 0.85, roughnessMap: maps.orm, metalnessMap: maps.orm,
        normalMap: maps.normal, normalScale: new THREE.Vector2(0.6, 0.6), envMapIntensity: 1.0 })
        : new THREE.MeshLambertMaterial({ map: maps.color, aoMap: maps.orm, aoMapIntensity: 0.7 });
      if (std) ctx.buildingMats.push(mat);
      const uTime = this.uTime;
      mat.onBeforeCompile = sh => {
        sh.uniforms.lightsMap = { value: maps.lights }; sh.uniforms.uTime = uTime; sh.uniforms.uRoof = type.roofU;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aLights; varying vec4 vLights; varying float vSide; varying vec2 vPos;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vLights = aLights; vSide = position.z; vPos = position.xy;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D lightsMap; uniform float uTime, uRoof; varying vec4 vLights; varying float vSide; varying vec2 vPos;')
          .replace('#include <color_fragment>', `#if defined( USE_COLOR ) && defined( USE_MAP )
  diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, sampledDiffuseColor.a);
#endif
  diffuseColor.a = 1.0;`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    vec4 Lm = texture2D(lightsMap, vMapUv);
    float ph = uTime * 2.6 + vLights.w;
    float on = step(0.5, fract(ph)) * step(0.25, fract(ph * 4.0));      // double-flash pattern
    vec3 bc = vSide < 0.0 ? vec3(1.0, 0.04, 0.02) * on : vec3(0.08, 0.25, 1.0) * (1.0 - step(0.5, fract(ph))) * step(0.25, fract(ph * 4.0));
    float ind = floor(vLights.x * 0.5 + 0.001), headL = vLights.x - ind * 2.0;
    float sideOn = ind < 0.5 ? 0.0 : (ind < 1.5 ? step(vSide, 0.0) : step(0.0, vSide));      // 1 = left (-z), 2 = right
    float blink = sideOn * step(0.5, fract(uTime * 1.5 + vLights.w));
    float sgn = step(uRoof, vPos.y);
    totalEmissiveRadiance += blink * (vPos.x > 0.0 ? (Lm.a * (1.0 - sgn) + Lm.r * 0.6) * vec3(1.0, 0.45, 0.02) * 3.0 : Lm.g * vec3(1.0, 0.25, 0.02) * 2.6);
    totalEmissiveRadiance += Lm.r * headL * vec3(1.0, 0.95, 0.86) * 2.2
      + Lm.g * (0.22 + vLights.y * 2.4) * vec3(1.0, 0.05, 0.02)
      + Lm.b * vLights.z * bc * 7.0
      + Lm.a * sgn * vec3(1.0, 0.97, 0.9) * 0.28;
  }`);
      };
      type.mat = mat;
      fetch(base + 'info.json').then(r => r.json()).then(info => {
        type.info = info; type.len = info.dims.L; type.w = info.dims.W; type.h = info.dims.H;
        type.roofU.value = info.sign ? info.sign.z0 - 0.03 : 99;
        gl.load(base + 'model.glb', g => {
          const geo = {};
          g.scene.traverse(o => { if (o.isMesh) geo[o.name] = o.geometry; });
          this._makeMeshes(type, geo);
          if (--pending === 0) this._onReady();
        }, undefined, e => { console.warn('vehicle model failed', T.id, e); if (--pending === 0) this._onReady(); });
      }).catch(e => { console.warn('vehicle info failed', T.id, e); if (--pending === 0) this._onReady(); });
    });
  }

  _makeMeshes(type, geo) {
    const ctx = this.ctx, cap = this.capacity();
    const mk = (g, mat, n, shadow) => {
      const m = new THREE.InstancedMesh(g, mat, n); m.count = 0; m.frustumCulled = false;
      m.castShadow = shadow && ctx.Q.shadow > 0; m.receiveShadow = false; ctx.scene.add(m); return m;
    };
    const lightsAttr = n => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); a.setUsage(THREE.DynamicDrawUsage); return a; };
    const body = mk(geo.body, type.mat, cap, true), lod = mk(geo.body_lod1, type.mat, cap, false);
    for (const m of [body, lod]) { m.geometry.setAttribute('aLights', lightsAttr(cap)); m.setColorAt(0, new THREE.Color(1, 1, 1)); m.instanceColor.setUsage(THREE.DynamicDrawUsage); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); }
    const wheels = {};
    for (const wl of type.info.wheels) if (!wheels[wl.mesh]) {
      const n = type.info.wheels.filter(w => w.mesh === wl.mesh).length;
      wheels[wl.mesh] = mk(geo[wl.mesh], this.wheelMat, cap * n, false);
      wheels[wl.mesh].instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    // wheel layout in three axes: design (x, y, z) -> three (x, z, -y)
    type.wl = type.info.wheels.map(w => ({ mesh: w.mesh, p: new V3(w.pos[0], w.pos[2], -w.pos[1]), r: w.r, steer: w.steer, flip: w.side < 0 }));
    type.meshes = { body, lod, wheels };
  }

  capacity() { return this.ctx.Q.cars + (this.ctx.low ? 30 : 60); }

  _onReady() {
    this.types = this.types.filter(t => t.meshes);
    this.byId = {}; for (const t of this.types) this.byId[t.id] = t;
    this._initFleet();
    this._initParked();
    this.ready = true;
  }

  // ------------------------------------------------------------------ fleet / spawning
  _initFleet() {
    const rnd = mulberry32(99), Q = this.ctx.Q;
    const moving = this.types.filter(t => t.weight > 0), tot = moving.reduce((s, t) => s + t.weight, 0);
    for (let i = 0; i < Q.cars; i++) {
      let T;
      if (i < this.nPolice && this.byId.police) T = this.byId.police;
      else { let r = rnd() * tot; T = moving[moving.length - 1]; for (const t of moving) { r -= t.weight; if (r < 0) { T = t; break; } } }
      const c = this._newCar(T, rnd);
      this.cars.push(c);
    }
    for (const c of this.cars) this._spawn(c, false);
  }

  _newCar(T, rnd) {
    return { type: T.index, T, idx: 0, vmax: T.vmax[0] + rnd() * (T.vmax[1] - T.vmax[0]), color: new THREE.Color(T.paint ? PAINT[Math.floor(rnd() * PAINT.length)] : 0xffffff),
      x: 0, z: 0, yaw: 0, v: 0, axis: 0, dir: 1, line: 0, s: 0, alive: false, mode: 'lane', arc: null, plan: null, knock: 0, bump: 0,
      brake: 0, stuckT: 0, spin: 0, steer: 0, steerT: 0, lat: 0, latT: null, phase: rnd() * 6.28, police: T.id === 'police', resp: null, beacon: 0, atRed: false, nextC: 0,
      dist: 0, acc: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0, heave: 0, heaveV: 0, yawPrev: null, ind: 0, goT: null, jitT: 3 + rnd() * 12, bumpS: 0 };
  }

  laneOff(c) { return c.T.w > 2.2 ? 1.62 : this.LANE; }
  latOf(axis, dir, line, off = this.LANE) { return axis === 0 ? line - dir * off : line + dir * off; }

  _spawn(c, near) {
    const P = this.ctx.player(), HALF = this.HALF, PITCH = this.PITCH;
    const px = P ? P.p.x : 0, pz = P ? P.p.z : 0;
    const R0 = near ? 70 : 0, R1 = near ? 150 : HALF;
    const cam = this.ctx.camera, fwd = new V3(); cam.getWorldDirection(fwd);
    for (let t = 0; t < 30; t++) {
      c.axis = Math.random() < 0.5 ? 0 : 1; c.dir = Math.random() < 0.5 ? 1 : -1;
      const ref = c.axis === 0 ? px : pz, refS = c.axis === 0 ? pz : px;
      c.line = clamp(Math.round((ref + rand(-R1, R1) + HALF) / PITCH), 0, this.N) * PITCH - HALF;
      c.s = clamp(refS + rand(-R1, R1), -HALF + 8, HALF - 8);
      // keep clear of intersections so nobody spawns inside a junction box
      const u = ((c.s + HALF) % PITCH + PITCH) % PITCH; if (u < 9 || u > PITCH - 9) continue;
      const lat = this.latOf(c.axis, c.dir, c.line, this.laneOff(c)), x = c.axis === 0 ? lat : c.s, z = c.axis === 0 ? c.s : lat;
      const d = Math.hypot(x - px, z - pz);
      if (d < R0) continue;
      if (near && t < 25 && d < 110 && ((x - px) * fwd.x + (z - pz) * fwd.z) / d > 0.2) continue;   // not in front of the camera
      let clear = true;
      for (const o of this.cars) if (o !== c && o.alive && o.axis === c.axis && o.line === c.line && o.dir === c.dir && Math.abs(o.s - c.s) < 14) { clear = false; break; }
      if (clear) break;
    }
    c.lat = this.latOf(c.axis, c.dir, c.line, this.laneOff(c));
    c.x = c.axis === 0 ? c.lat : c.s; c.z = c.axis === 0 ? c.s : c.lat;
    c.yaw = this._yawOf(c.axis, c.dir);
    c.v = c.vmax * 0.6; c.mode = 'lane'; c.arc = null; c.plan = null; c.knock = 0; c.alive = true; c.stuckT = 0; c.latT = null;
  }

  _yawOf(axis, dir) { const hx = axis === 1 ? dir : 0, hz = axis === 0 ? dir : 0; return Math.atan2(-hz, hx); }

  _initParked() {
    const rnd = mulberry32(777), HALF = this.HALF, PITCH = this.PITCH, ST = 14;
    const pool = [this.byId.sedan, this.byId.sedan, this.byId.suv, this.byId.sedan, this.byId.suv, this.byId.taxi, this.byId.van].filter(Boolean);
    for (let k = 0; k <= this.N; k++) {
      const Ln = -HALF + k * PITCH;
      for (let a = -HALF; a < HALF - 1; a += PITCH) {
        const s0 = a + ST / 2 + 5.5, s1 = a + PITCH - ST / 2 - 5.5;
        for (const axis of [0, 1]) for (const side of [-1, 1]) {
          if (Math.abs(Ln) >= HALF - 1 && side * Math.sign(Ln) > 0) continue;   // outer edge of the grid: inner side only
          for (let s = s0 + 2.6; s < s1 - 2.4; s += 6.3) {
            if (rnd() > 0.42) continue;
            const T = pool[Math.floor(rnd() * pool.length)];
            const dir = axis === 0 ? -side : side;      // parked facing the traffic of that side
            const lat = Ln + side * (T.w > 2.2 ? this.PARK + 0.05 : this.PARK);
            const x = axis === 0 ? lat : s + rand(-0.4, 0.4), z = axis === 0 ? s + rand(-0.4, 0.4) : lat;
            const c = { T, type: T.index, x, z, yaw: this._yawOf(axis, dir) + rand(-0.03, 0.03), axis, dir, v: 0, brake: 0, beacon: 0, bump: 0, knock: 0, parked: true,
              color: new THREE.Color(T.paint ? PAINT[Math.floor(rnd() * PAINT.length)] : 0xffffff), phase: 0, spin: rnd() * 6, steer: 0 };
            this.parked.push(c);
          }
        }
      }
    }
  }

  // ------------------------------------------------------------------ routing
  _options(c, nextC) {
    const HALF = this.HALF, PITCH = this.PITCH;
    const hx = c.axis === 1 ? c.dir : 0, hz = c.axis === 0 ? c.dir : 0;
    const opts = [];
    if (Math.abs(nextC + c.dir * PITCH) <= HALF + 1) opts.push({ kind: 'straight', w: 0.6, hx, hz });
    const lat = this.latOf(c.axis, c.dir, c.line);
    for (const [nx, nz, w, kind] of [[-hz, hx, 0.25, 'right'], [hz, -hx, 0.15, 'left']]) {
      const ndir = c.axis === 0 ? nx : nz;
      if (Math.abs(lat + ndir * PITCH * 0.6) <= HALF + 1) opts.push({ kind, w, dir: ndir, hx: nx, hz: nz });
    }
    return opts;
  }

  _choose(c, nextC) {
    const opts = this._options(c, nextC);
    if (!opts.length) return { kind: 'uturn' };
    if (c.resp) {   // responding police: take the branch that points at the target
      const ix = c.axis === 0 ? c.lat : nextC, iz = c.axis === 0 ? nextC : c.lat;
      const tx = c.resp.x - ix, tz = c.resp.z - iz, d = Math.hypot(tx, tz) || 1;
      let best = opts[0], bs = -9;
      for (const o of opts) { const sc = (o.hx * tx + o.hz * tz) / d + (o.kind === 'straight' ? 0.05 : 0); if (sc > bs) { bs = sc; best = o; } }
      return best;
    }
    let s = 0; for (const o of opts) s += o.w; let r = Math.random() * s;
    for (const o of opts) { r -= o.w; if (r <= 0) return o; }
    return opts[0];
  }

  // arc geometry for a planned turn at intersection line `at`
  _arcFor(c, plan) {
    const nAxis = 1 - c.axis, ndir = plan.dir;
    const off = this.laneOff(c);
    const sc = this.latOf(nAxis, ndir, plan.at, off);            // corner, as a coordinate along the current axis
    const R = plan.kind === 'right' ? 5.2 : 7.6;
    const hx = c.axis === 1 ? c.dir : 0, hz = c.axis === 0 ? c.dir : 0;
    const nx = nAxis === 1 ? ndir : 0, nz = nAxis === 0 ? ndir : 0;
    const cx0 = c.axis === 0 ? c.lat : sc, cz0 = c.axis === 0 ? sc : c.lat;   // corner point (x, z)
    return { sE: sc - c.dir * R, R, hx, hz, nx, nz, ccx: cx0 - hx * R + nx * R, ccz: cz0 - hz * R + nz * R, th: 0, nAxis, ndir, line: plan.at, kind: plan.kind };
  }

  // ------------------------------------------------------------------ police
  dispatchPolice(pos, opts = {}) {
    if (!this.ready || !this.byId.police) return null;
    const px = pos.x, pz = pos.z;
    let best = null, bd = 1e9;
    for (const c of this.cars) if (c.police && !c.resp) { const d = Math.hypot(c.x - px, c.z - pz); if (d < bd) { bd = d; best = c; } }
    if (!best) for (const c of this.cars) if (c.police) { const d = Math.hypot(c.x - px, c.z - pz); if (d < bd) { bd = d; best = c; } }
    if (!best) return null;
    if (bd > (opts.maxDist || 160)) { this._spawnNear(best, px, pz, 70, 110); }
    const id = (this._dispId = (this._dispId || 0) + 1);
    best.resp = { id, x: px, z: pz, t0: this.time, hold: opts.hold ?? 25, arrived: false, onArrive: opts.onArrive || null };
    best.beacon = 1; best.vmaxSave = best.vmaxSave || best.vmax; best.vmax = opts.speed || 15;
    best.plan = null;
    return { id, car: best, get arrived() { return best.resp ? best.resp.arrived : true; }, get position() { return { x: best.x, z: best.z }; } };
  }

  cancelPolice(id) {
    for (const c of this.cars) if (c.resp && (id == null || c.resp.id === id)) this._endResp(c);
  }

  _endResp(c) { c.resp = null; c.beacon = 0; if (c.vmaxSave) c.vmax = c.vmaxSave; c.latT = null; }

  _spawnNear(c, x, z, r0, r1) {
    const HALF = this.HALF, PITCH = this.PITCH;
    for (let t = 0; t < 40; t++) {
      c.axis = Math.random() < 0.5 ? 0 : 1; c.dir = Math.random() < 0.5 ? 1 : -1;
      const ref = c.axis === 0 ? x : z, refS = c.axis === 0 ? z : x;
      c.line = clamp(Math.round((ref + rand(-r1, r1) * 0.5 + HALF) / PITCH), 0, this.N) * PITCH - HALF;
      c.s = clamp(refS + rand(-r1, r1), -HALF + 8, HALF - 8);
      const u = ((c.s + HALF) % PITCH + PITCH) % PITCH; if (u < 9 || u > PITCH - 9) continue;
      const lat = this.latOf(c.axis, c.dir, c.line, this.laneOff(c));
      const cx = c.axis === 0 ? lat : c.s, cz = c.axis === 0 ? c.s : lat, d = Math.hypot(cx - x, cz - z);
      if (d >= r0 && d <= r1) break;
    }
    c.lat = this.latOf(c.axis, c.dir, c.line, this.laneOff(c));
    c.x = c.axis === 0 ? c.lat : c.s; c.z = c.axis === 0 ? c.s : c.lat; c.yaw = this._yawOf(c.axis, c.dir);
    c.mode = 'lane'; c.arc = null; c.plan = null; c.v = 8; c.alive = true; c.stuckT = 0;
  }

  _siren(dt) {
    const sfx = this.ctx.sfx(); if (!sfx || !sfx.ctx) return;
    const P = this.ctx.player(); let near = 1e9;
    for (const c of this.cars) if (c.resp && c.beacon && !c.resp.arrived) near = Math.min(near, Math.hypot(c.x - P.p.x, c.z - P.p.z));
    const ac = sfx.ctx;
    if (!this._sirenN && near < 200) {
      const o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
      o.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 2400; g.gain.value = 0;
      o.connect(f); o2.connect(f); f.connect(g); g.connect(sfx.master); o.start(); o2.start();
      this._sirenN = { o, o2, g };
    }
    if (this._sirenN) {
      const t = this.time, w = 0.5 - 0.5 * Math.cos(t * Math.PI * 2 / 3.2);     // wail: 3.2 s sweep
      const fr = 650 + 750 * w;
      this._sirenN.o.frequency.setTargetAtTime(fr, ac.currentTime, 0.02); this._sirenN.o2.frequency.setTargetAtTime(fr * 1.005, ac.currentTime, 0.02);
      const gain = near < 200 ? 0.07 * clamp(1 - near / 200, 0, 1) ** 1.5 : 0;
      this._sirenN.g.gain.setTargetAtTime(gain, ac.currentTime, 0.1);
      if (near >= 200 && this._sirenOff === undefined) this._sirenOff = 0;
    }
  }

  // ------------------------------------------------------------------ simulation
  update(dt) {
    if (!this.ready) return;
    this.time += dt; this.uTime.value = this.time;
    if (this.ctx.showcase) { this._showcase(); return; }
    if (this._freeze) { this._draw(); return; }   // test hook: hold every car where it is
    const P = this.ctx.player(), HALF = this.HALF, PITCH = this.PITCH, ROAD = this.ROAD;
    const wt = this.ctx.worldT(), enemies = this.ctx.enemies() || [], peds = this.ctx.peds() || [];
    const cam = this.ctx.camera, cfw = new V3(); cam.getWorldDirection(cfw); const cp = new V3(); cam.getWorldPosition(cp);
    const crossIdx = c => Math.round((c + HALF) / PITCH);
    const all = this.cars;
    for (const c of all) {
      const T = c.T, half = T.len / 2;
      if (Math.hypot(c.x - P.p.x, c.z - P.p.z) > 185 && !c.resp) { this._spawn(c, true); this.stats.recycled++; }
      const hx = Math.cos(c.yaw), hz = -Math.sin(c.yaw);
      let vt = c.vmax; c.atRed = false;
      if (c.mode === 'lane') {
        c.lat = this.latOf(c.axis, c.dir, c.line, this.laneOff(c));
        const nextC = -HALF + PITCH * (c.dir > 0 ? Math.floor((c.s + HALF) / PITCH + 1e-3) + 1 : Math.ceil((c.s + HALF) / PITCH - 1e-3) - 1);
        c.nextC = nextC;
        const ixN = c.axis === 0 ? crossIdx(c.line) : crossIdx(nextC), izN = c.axis === 0 ? crossIdx(nextC) : crossIdx(c.line);
        const stopS = nextC - c.dir * (ROAD + 3.6 + half);
        const dStop = (stopS - c.s) * c.dir;
        const inGrid = Math.abs(nextC) <= HALF + 1;
        if (!c.plan || c.plan.at !== nextC) c.plan = inGrid && dStop < 40 ? Object.assign({ at: nextC }, this._choose(c, nextC)) : (c.plan && c.plan.at === nextC ? c.plan : null);
        // signal
        if (dStop > -0.5 && inGrid) {
          const st = this.ctx.sigState(ixN, izN, c.axis, wt);
          c.atRed = st === 2 && dStop < 3;
          const ignore = c.resp && !c.resp.arrived;
          if (!ignore && (st === 2 || (st === 1 && dStop > (T.jitter ? 5 : 8)))) vt = Math.min(vt, Math.sqrt(Math.max(0, dStop - 0.3) * 2 * T.plan));
          if (ignore && dStop < 18) vt = Math.min(vt, 7);   // responding police slow down through the junction
        }
        // turning: slow down, then enter the arc
        if (c.plan && (c.plan.kind === 'right' || c.plan.kind === 'left')) {
          if (!c.plan.arc) c.plan.arc = this._arcFor(c, c.plan);
          const A = c.plan.arc, dE = (A.sE - c.s) * c.dir;
          const vturn = A.kind === 'right' ? 4.6 : 6.0;
          if (dE < 26) vt = Math.min(vt, Math.sqrt(vturn * vturn + 2 * 2.6 * Math.max(0, dE)));
          // left turn: yield to oncoming traffic about to cross
          if (A.kind === 'left' && dE < 6) {
            for (const o of all) if (o !== c && o.mode === 'lane' && o.axis === c.axis && o.line === c.line && o.dir === -c.dir) {
              const da = (o.s - A.sE) * o.dir * -1;   // how far the oncoming car is from our turn point (positive = still approaching)
              if (da > -4 && da < 6 + o.v * 2.6) { vt = Math.min(vt, Math.max(0, dE - 0.5) * 1.2); break; }
            }
          }
          c.ind = dE < 34 ? (A.kind === 'left' ? 1 : 2) : 0;
          const full = (A.kind === 'left' ? 1 : -1) * Math.atan((T.info.dims.wheelbase || T.len * 0.6) / A.R);
          c.steerT = dE < 4 ? full * (1 - Math.max(0, dE) / 4) : 0;
          if (dE <= 0) { c.mode = 'arc'; c.arc = A; c.arc.th = Math.max(0, -dE / A.R); c.plan = null; }
        } else if (c.plan && c.plan.kind === 'uturn' && dStop < 1) {
          const cx = c.x, cz = c.z; if (Math.hypot(cx - P.p.x, cz - P.p.z) > 50) this._spawn(c, true); else { c.dir = -c.dir; c.plan = null; }
        }
      }
      // pull over when a responding police car arrives
      if (c.resp) {
        const d = Math.hypot(c.resp.x - c.x, c.resp.z - c.z);
        if (!c.resp.arrived && d < 16 && c.mode === 'lane') { c.resp.arrived = true; c.resp.tA = this.time; c.latT = this.latOf(c.axis, c.dir, c.line, 3.25); if (c.resp.onArrive) try { c.resp.onArrive(c); } catch (e) { console.warn(e); } }
        if (c.resp && c.resp.arrived) { vt = 0; if (this.time - c.resp.tA > c.resp.hold) this._endResp(c); }
        else if (this.time - c.resp.t0 > 120) this._endResp(c);
      }
      // anything ahead: cars (moving or parked), people, thugs, the player
      let gapMin = 1e9, lv = 0;
      const rx = -hz, rz = hx;     // right vector
      const probe = (ox, oz, olen, ow) => {
        const dx = ox - c.x, dz = oz - c.z, al = dx * hx + dz * hz;
        if (al <= 0 || al > 40) return 1e9;
        const sd = dx * rx + dz * rz;
        if (Math.abs(sd) > (T.w + ow) * 0.5 + 0.15) return 1e9;
        return al - (T.len + olen) * 0.5;
      };
      for (const o of all) {
        if (o === c || !o.alive) continue;
        const g = probe(o.x, o.z, o.T.len, o.T.w);
        if (g < gapMin) { const ohx = Math.cos(o.yaw), ohz = -Math.sin(o.yaw); gapMin = g; lv = Math.max(0, o.v * (ohx * hx + ohz * hz)); }
      }
      if (gapMin < 1e9) {
        const want = 2.2 + c.v * T.head;  // stopping gap + headway (taxis tailgate, buses keep their distance)
        vt = Math.min(vt, Math.max(0, lv + (gapMin - want) * 0.9));
        if (gapMin < 1.2) vt = 0;
      }
      const ahead = (px, pz, reach) => { const dx = px - c.x, dz = pz - c.z, al = dx * hx + dz * hz - half, sd = dx * rx + dz * rz; return al > -0.6 && al < reach && Math.abs(sd) < T.w * 0.5 + 0.7; };
      const reach = 5 + c.v * 0.7;
      let honk = false;
      if (P.p.y < 3 && ahead(P.p.x, P.p.z, reach)) { vt = 0; honk = true; }
      for (const e of enemies) if (e.alive && e.p.y < 2 && ahead(e.p.x, e.p.z, reach)) { vt = 0; break; }
      for (const p of peds) if ((p.cross || Math.abs(c.axis === 0 ? p.x - c.line : p.z - c.line) < this.ROAD) && ahead(p.x, p.z, reach)) { vt = 0; break; }
      if (c.knock > 0) { c.knock -= dt; vt = 0; }
      // human reaction delay when pulling away from a stop (not every car starts in sync)
      if (c.v < 0.2 && vt > 0.8) { if (c.goT === null) c.goT = T.react[0] + Math.random() * (T.react[1] - T.react[0]); }
      else if (c.v > 0.6) c.goT = null;
      if (c.goT !== null && c.goT > 0) { c.goT -= dt; vt = 0; }
      // acceleration / braking from the type's mass profile (heavy = slow to pull away, long to stop)
      const prevV = c.v;
      if (vt > c.v) c.v = Math.min(vt, c.v + T.accel * dt * (c.v < 2 ? 0.75 : 1) * (1 - 0.35 * c.v / Math.max(8, c.vmax)));
      else { const b = clamp((c.v - vt) * 2.0, T.brake[0], T.brake[1]); c.v = Math.max(vt, c.v - b * dt); }
      const decel = (prevV - c.v) / Math.max(dt, 1e-4);
      c.acc += (-decel - c.acc) * Math.min(1, dt * 12);
      c.brake += ((decel > 0.6 || (c.v < 0.3 && vt < 0.3)) ? 1 - c.brake : -c.brake) * Math.min(1, dt * 10);
      if (honk && c.v < 0.3) { c.honkT = (c.honkT || 0) + dt; if (c.honkT > 1.2 && !c.honked) { c.honked = true; const s = this.ctx.sfx(); if (s && s.tone) { s.tone('square', 392, 380, 0.35, 0.05); s.tone('square', 494, 480, 0.35, 0.04); } } }
      else { c.honkT = 0; if (!honk) c.honked = false; }
      // advance
      const ds = c.v * dt;
      if (c.mode === 'lane') {
        c.s += ds * c.dir;
        if (c.latT != null) c.lat += (c.latT - c.lat) * Math.min(1, dt * 1.5);
        // lane-position wander (+ the odd taxi lane-change twitch)
        if (T.jitter) { c.jitT -= dt; if (c.jitT < 0) { c.jitT = 8 + Math.random() * 14; c.jitTarget = (Math.random() < 0.5 ? -1 : 1) * 0.4; c.jitHold = 1.4; } if (c.jitHold > 0) { c.jitHold -= dt; if (c.jitHold <= 0) c.jitTarget = 0; } }
        const wv = T.wander * Math.sin(this.time * 0.21 + c.phase * 3) * Math.min(1, c.v / 4) + (c.jitTarget || 0) * Math.min(1, c.v / 5);
        const prevW = c.wv || 0; c.wv = prevW + (wv - prevW) * Math.min(1, dt * 1.2);
        const latNow = c.lat + (c.axis === 0 ? -c.dir : c.dir) * c.wv;
        c.x = c.axis === 0 ? latNow : c.s; c.z = c.axis === 0 ? c.s : latNow;
        const wyaw = c.v > 0.5 ? Math.atan2((c.wv - prevW) / Math.max(dt, 1e-4), c.v) * 0.5 : 0;
        const ty = this._yawOf(c.axis, c.dir) - wyaw; let dy = ty - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw += dy * Math.min(1, dt * 6);
        if (!(c.plan && c.plan.arc)) { c.steerT = -wyaw * 4; c.ind = c.resp && c.resp.arrived ? 2 : 0; }
        c.steer += (c.steerT - c.steer) * Math.min(1, dt * 4);
        if (Math.abs(c.s) > HALF + 3) { c.dir = -c.dir; c.s = clamp(c.s, -HALF - 3, HALF + 3); c.plan = null; }
      } else {
        const A = c.arc;
        A.th += ds / A.R;
        const th = Math.min(A.th, Math.PI / 2);
        const ux = -A.nx * Math.cos(th) + A.hx * Math.sin(th), uz = -A.nz * Math.cos(th) + A.hz * Math.sin(th);
        c.x = A.ccx + A.R * ux; c.z = A.ccz + A.R * uz;
        const tx = A.nx * Math.sin(th) + A.hx * Math.cos(th), tz = A.nz * Math.sin(th) + A.hz * Math.cos(th);
        c.yaw = Math.atan2(-tz, tx);
        const wbase = T.info.dims.wheelbase || T.len * 0.6, full = (A.kind === 'left' ? 1 : -1) * Math.atan(wbase / A.R);
        c.steerT = full * (th > Math.PI / 2 * 0.72 ? Math.max(0, (Math.PI / 2 - th) / (Math.PI / 2 * 0.28)) : 1);
        c.steer += (c.steerT - c.steer) * Math.min(1, dt * 5);
        c.ind = A.kind === 'left' ? 1 : 2;
        c.s = c.axis === 0 ? c.z : c.x;   // projection for anything that still reads the old lane coordinate
        if (A.th >= Math.PI / 2) {
          c.axis = A.nAxis; c.dir = A.ndir; c.line = A.line; c.mode = 'lane'; c.arc = null;
          c.s = c.axis === 0 ? c.z : c.x; c.lat = this.latOf(c.axis, c.dir, c.line, this.laneOff(c));
          if (c.resp && !c.resp.arrived) c.latT = null;
          c.steerT = 0; c.ind = 0;
        }
      }
      // gridlock breaker: a car stuck for a long time is recycled while nobody looks at it
      c.stuckT = c.v < 0.15 && !c.atRed && !(c.resp && c.resp.arrived) ? c.stuckT + dt : 0;
      if (c.stuckT > 22) {
        const dx = c.x - cp.x, dz = c.z - cp.z, d = Math.hypot(dx, dz);
        if (d > 45 || (dx * cfw.x + dz * cfw.z) / (d || 1) < 0.1) { this._spawn(c, true); this.stats.stuckRecycled++; }
      }
      c.dist += ds;
      this._body(c, T, dt, ds);
      // player interaction: landing on / slamming into a car stops it and bounces the player
      this._collide(c, P, dt);
      c.bump = Math.max(0, (c.bump || 0) - dt * 1.5);
    }
    for (const c of this.parked) { this._collide(c, P, dt); c.bump = Math.max(0, (c.bump || 0) - dt * 1.5); }
    this._siren(dt);
    this._draw();
  }

  // body spring-damper: pitch from longitudinal accel (nose dips on braking, squats on pulling away), roll from lateral
  // accel (v * yaw rate), heave kicks from road bumps / manholes; stopping releases the pitch -> settle wobble / bus lurch
  _body(c, T, dt, ds) {
    if (c.yawPrev === null) c.yawPrev = c.yaw;
    let dyaw = c.yaw - c.yawPrev; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw)); c.yawPrev = c.yaw;
    const yr = dyaw / Math.max(dt, 1e-4), alat = c.v * yr;
    const w = 2 * Math.PI * T.f, k = w * w, cd = 2 * T.zeta * w, D = Math.PI / 180;
    const pt = clamp(c.acc, -9, 4) * T.pitch * D, rt = clamp(alat, -6, 6) * T.roll * D;
    const n = dt > 0.02 ? 2 : 1, h = dt / n;
    for (let i = 0; i < n; i++) {
      c.pitchV += (-k * (c.pitch - pt) - cd * c.pitchV) * h; c.pitch += c.pitchV * h;
      c.rollV += (-k * (c.roll - rt) - cd * c.rollV) * h; c.roll += c.rollV * h;
      c.heaveV += (-k * 1.6 * c.heave - cd * 1.2 * c.heaveV) * h; c.heave += c.heaveV * h;
    }
    // road bumps: pseudo-random joints / manholes every few metres, scaled by speed
    c.bumpS += ds;
    if (c.bumpS > 6.5) { c.bumpS = Math.random() * 2; if (Math.random() < 0.45) { const kick = (0.02 + Math.random() * 0.05) * T.bump * Math.min(1, c.v / 8); c.heaveV -= kick * 6; c.pitchV += (Math.random() - 0.5) * kick * 0.8; c.rollV += (Math.random() - 0.5) * kick * 0.6; } }
  }

  _collide(c, P, dt) {
    const T = c.T, hx = Math.cos(c.yaw), hz = -Math.sin(c.yaw);
    const dx = P.p.x - c.x, dz = P.p.z - c.z, lx = dx * hx + dz * hz, lz = -dx * hz + dz * hx;
    if (Math.abs(lx) < T.len / 2 + 0.3 && Math.abs(lz) < T.w / 2 + 0.3 && P.p.y < T.h + 0.3) {
      if (c.knock <= 0) { c.knock = 3; c.bump = 1; this.ctx.burst(new V3(P.p.x, T.h, P.p.z), 14, 0xffffff, 4); const s = this.ctx.sfx(); if (s && s.hit) s.hit(0.6); }
      if (P.v.y < 0) { P.p.y = T.h + 0.05; P.v.y = Math.max(6, -P.v.y * 0.5); }
    }
  }

  // ------------------------------------------------------------------ rendering
  _draw(list) {
    const cam = this.ctx.camera, cp = new V3(), cf = new V3(); cam.getWorldPosition(cp); cam.getWorldDirection(cf);
    const M = new THREE.Matrix4(), Mw = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new V3(1, 1, 1), p = new V3();
    const Mb2 = new THREE.Matrix4(), Mr = new THREE.Matrix4(), Mt = new THREE.Matrix4(), Mbody = new THREE.Matrix4();
    const qs = new THREE.Quaternion(), qf = new THREE.Quaternion().setFromAxisAngle(new V3(0, 1, 0), Math.PI), qz = new THREE.Quaternion();
    const cnt = this.types.map(t => ({ b: 0, l: 0, w: {} }));
    const lod2 = this.lodDist * this.lodDist, park2 = this.parkR * this.parkR;
    const head = this.headlights;
    let nb = 0; const Mb = new THREE.Matrix4(), pb = new V3(), qb = new THREE.Quaternion(), sb = new V3();
    const emit = (c, near) => {
      const T = c.T, k = cnt[this.types.indexOf(T)], mesh = near ? T.meshes.body : T.meshes.lod, i = near ? k.b++ : k.l++;
      // chassis frame (wheels) and sprung body (pitch / roll / heave about a pivot at h0)
      M.compose(p.set(c.x, 0, c.z), q.setFromAxisAngle(_Y, c.yaw), one);
      e.set((c.roll || 0) + Math.sin(this.time * 25) * 0.04 * c.bump, 0, (c.pitch || 0) + Math.sin(this.time * 19) * 0.05 * c.bump, 'XYZ');
      Mb2.makeTranslation(0, T.h0 + (c.heave || 0), 0).multiply(Mr.makeRotationFromEuler(e)).multiply(Mt.makeTranslation(0, -T.h0, 0));
      Mbody.multiplyMatrices(M, Mb2);
      mesh.setMatrixAt(i, Mbody); mesh.setColorAt(i, c.color);
      if (nb < this.blob.instanceMatrix.count) { Mb.compose(pb.set(c.x, 0.025, c.z), qb.setFromAxisAngle(_Y, c.yaw), sb.set(T.len * 1.12, 1, T.w * 1.35)); this.blob.setMatrixAt(nb++, Mb); }
      mesh.geometry.attributes.aLights.setXYZW(i, c.parked ? 0 : head + 2 * (c.ind || 0), c.parked ? 0 : c.brake, c.beacon || 0, c.phase);
      if (!near) return;
      const st = c.steer || 0, wb = T.info.dims.wheelbase || T.len * 0.6, tr = T.w * 0.85;
      for (const wl of T.wl) {
        const wm = T.meshes.wheels[wl.mesh], j = (k.w[wl.mesh] = (k.w[wl.mesh] || 0) + 1) - 1;
        let sa = 0;
        if (wl.steer && Math.abs(st) > 1e-3) {   // Ackermann: the inner wheel turns tighter than the outer one
          const R = wb / Math.tan(Math.abs(st)), inner = (st > 0) === !wl.flip;
          sa = Math.sign(st) * Math.atan(wb / Math.max(0.5, R + (inner ? -tr / 2 : tr / 2)));
        }
        qs.setFromAxisAngle(_Y, sa);
        if (wl.flip) qs.multiply(qf);
        const spin = -(c.dist || c.spin || 0) / wl.r;
        qz.setFromAxisAngle(_Z, wl.flip ? -spin : spin);
        qs.multiply(qz);
        Mw.compose(wl.p, qs, one);
        Mw.premultiply(M);
        wm.setMatrixAt(j, Mw);
      }
    };
    const vis = (c, R2) => {
      const dx = c.x - cp.x, dz = c.z - cp.z, d2 = dx * dx + dz * dz;
      if (d2 > R2) return -1;
      if (d2 > 400 && dx * cf.x + dz * cf.z < -Math.sqrt(d2) * 0.35 - 6) return -1;   // well behind the camera
      return d2;
    };
    const cap = this.capacity();
    let drawn = 0;
    const doList = (arr, R2) => {
      for (const c of arr) {
        if (c.alive === false) continue;
        const d2 = vis(c, R2); if (d2 < 0) continue;
        const k = cnt[this.types.indexOf(c.T)]; if (k.b + k.l >= cap) continue;
        emit(c, d2 < lod2); drawn++;
      }
    };
    doList(list || this.cars, 1e12);
    if (!list) doList(this.parked, park2);
    this.types.forEach((T, i) => {
      const m = T.meshes, k = cnt[i];
      for (const [mm, n] of [[m.body, k.b], [m.lod, k.l]]) { mm.count = n; mm.instanceMatrix.needsUpdate = true; mm.instanceColor.needsUpdate = true; mm.geometry.attributes.aLights.needsUpdate = true; }
      for (const nm in m.wheels) { m.wheels[nm].count = k.w[nm] || 0; m.wheels[nm].instanceMatrix.needsUpdate = true; }
    });
    this.blob.count = nb; this.blob.instanceMatrix.needsUpdate = true;
    this.stats.drawn = drawn;
  }

  // showcase (?showcase=cars): every type in a row on the street, police with lights on
  _showcase() {
    if (!this._show) {
      this._show = []; let x = 5;
      const cols = [0x8e1a1a, 0xffffff, 0x1f3157, 0xffffff, 0xffffff, 0xffffff];
      for (const T of this.types) {
        x += T.len / 2;
        this._show.push({ T, type: T.index, x, z: -2.0, yaw: 0, v: 0, brake: T.id === 'sedan' ? 1 : 0, beacon: T.id === 'police' ? 1 : 0, bump: 0, phase: 0, spin: 0, steer: T.id === 'suv' ? 0.35 : 0, color: new THREE.Color(cols[T.index] ?? 0xffffff) });
        if (this.ctx.label) this.ctx.label(T.info.title.split(':')[0].replace(/\(.*\)/, '').trim(), x, T.h + 0.8, -2.0);
        x += T.len / 2 + 1.8;
      }
    }
    this._draw(this._show);
  }

  // debug / test helpers
  counts() { const by = {}; for (const c of this.cars) by[c.T.id] = (by[c.T.id] || 0) + 1; return { moving: this.cars.length, parked: this.parked.length, byType: by, ...this.stats }; }
}

const _Y = new V3(0, 1, 0), _Z = new V3(0, 0, 1);
function rand(a, b) { return a + Math.random() * (b - a); }
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
