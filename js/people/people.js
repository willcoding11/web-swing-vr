// People for spidey-vr: pedestrians, criminals, burglars, NYPD officers.
//
// Bodies: Quaternius Universal Base Characters (CC0) male / female, proportions corrected, with Quaternius
// Universal Animation Library 1 + 2 clips (CC0) retargeted (tools/people/build_people.mjs, from the Private
// Multiplayer Shooter's character pipeline). Clothes: the shooter's cut-and-shell clothing kit (outfits.js) plus
// the NYC items in items.js.
//
// Rendering (cheap enough for 60-100 animated people in VR):
//  - every outfit combination ("variant") is merged into ONE geometry: body (minus the triangles the clothes
//    cover) + clothes + hair + eyes/brows + props, all skinned to the same skeleton, one shared material
//  - every person is one instance of an InstancedMesh per variant and LOD (LOD1 = clothes cut from a
//    simplified body); bones come from a baked animation texture (VAT: every clip sampled at 30 fps into a
//    float texture, 3 texels per bone per frame), sampled in the vertex shader with frame interpolation and a
//    2-clip crossfade. So draw calls = variants in view x 2 LODs, not people.
//  - per-instance colours for 7 slots (skin, hair, top, pants, shoes, hat, accent): one mesh variant shows
//    many colourways (garment colours are shades of the slot colour, details like zips keep their own colour)
//
// API
//   await People.load(baseUrl)
//   const crowd = People.crowd(scene, { maxPerVariant, lodDist, shadow })
//   const p = crowd.add(spec)         spec from People.randomPed(rng) / People.criminal(i) / People.burglar() / People.police(i)
//   p.pos (Vector3), p.yaw (rad, 0 = facing +Z), p.speed (m/s, drives the walk/jog/sprint blend + cadence)
//   p.base = 'loco' | clip name (looping idle: 'Idle', 'Phone', 'Talk', 'FoldArms', 'Kneel', 'Chop', 'Guard' ...)
//   p.play(clip, { speed, hold })      one-shot over the base (Jab, Cross, Hook, HitChest, HitHead, Knockback, Death, GetUp)
//   p.visible, p.remove()
//   crowd.update(dt, camera)           animation + instance upload (LOD by distance, frustum culled)
import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '../../vendor/addons/libs/meshopt_decoder.module.js';
import { buildOutfit } from './outfits.js';
import './items.js';

const FPS = 30;
const DETAIL_MEAN = 0.2158;   // skin detail texture is normalised to this linear grey = the chosen tone
const SLOT = { fixed: 0, skin: 1, hair: 2, top: 3, pants: 4, shoes: 5, hat: 6, accent: 7 };
const LOOPS = new Set(['Idle', 'Walk', 'Jog', 'Sprint', 'Talk', 'Phone', 'FoldArms', 'Carry', 'Chop', 'Kneel', 'PistolIdle', 'Guard']);
// locomotion: speed at which each clip is fully weighted, metres per cycle (shooter calibration), phase offset
const LOCO = [
  { clip: 'Idle', at: 0, dist: 1.3, off: 0 },
  { clip: 'Walk', at: 1.25, dist: 1.3, off: 0 },
  { clip: 'Walk', at: 1.9, dist: 1.3, off: 0 },
  { clip: 'Jog', at: 4.6, dist: 4.7, off: 0.95 },
  { clip: 'Sprint', at: 7.8, dist: 5.5, off: 0.85 },
];
const STRIDE = { m: 1.066, f: 1.045 };

// ---------------------------------------------------------------------------------------------- loading ----
const B = {};          // body key -> { full, lod, clips, vat, rows }
let ready = null;
async function load(base = './assets/people/') {
  if (ready) return ready;
  ready = (async () => {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const get = (f) => new Promise((res, rej) => loader.load(base + f, res, undefined, rej));
    const [m, f, ml, fl] = await Promise.all(['body_m.glb', 'body_f.glb', 'body_m_lod1.glb', 'body_f_lod1.glb'].map(get));
    B.m = prep(m, ml, 'm'); B.f = prep(f, fl, 'f');
  })();
  return ready;
}
function parts(gltf) {
  const scene = gltf.scene, o = { scene, hair: {} };
  scene.updateMatrixWorld(true);
  scene.traverse(n => {
    if (n.isSkinnedMesh) {
      const mn = n.material.name;
      if (mn === 'M_Body') o.body = n; else if (mn === 'M_Eyes') o.eyes = n; else if (mn === 'M_Brows') o.brows = n;
    } else if (n.isMesh && n.name.startsWith('hair_')) o.hair[n.name.slice(5)] = n;
  });
  o.skel = o.body.skeleton;
  return o;
}
function prep(gltf, lodGltf, key) {
  const full = parts(gltf), lod = parts(lodGltf);
  const bones = full.skel.bones.map(b => b.name);
  const clips = {};
  for (const c of gltf.animations) clips[c.name] = c;
  // ---- bake the animation texture ----
  const list = Object.keys(clips);
  const info = {};
  let rows = 0;
  for (const n of list) {
    const d = clips[n].duration, loop = LOOPS.has(n);
    const cnt = loop ? Math.max(2, Math.round(d * FPS)) : Math.ceil(d * FPS) + 1;
    info[n] = { start: rows, n: cnt, dur: d, loop };
    rows += cnt;
  }
  const W = bones.length * 3, data = new Float32Array(W * rows * 4);
  const mixer = new THREE.AnimationMixer(full.scene);
  for (const n of list) {
    mixer.stopAllAction();
    const a = mixer.clipAction(clips[n]);
    a.reset().play(); a.timeScale = 0; a.weight = 1;
    const I = info[n];
    for (let i = 0; i < I.n; i++) {
      a.time = I.loop ? (i / I.n) * I.dur : Math.min(i / FPS, I.dur);
      mixer.update(0);
      full.scene.updateMatrixWorld(true);
      full.skel.update();
      const M = full.skel.boneMatrices, row = (I.start + i) * W * 4;
      for (let b = 0; b < bones.length; b++) {
        const e = b * 16, o = row + b * 12;
        for (let r = 0; r < 3; r++) { data[o + r * 4] = M[e + r]; data[o + r * 4 + 1] = M[e + 4 + r]; data[o + r * 4 + 2] = M[e + 8 + r]; data[o + r * 4 + 3] = M[e + 12 + r]; }
      }
    }
  }
  mixer.stopAllAction();
  // bone transforms as the bake saw them (pose() below moves the un-animated 'root' bone to the bind-space
  // rest; fighters (fighter.js) must animate with the bake-time transforms to match the VAT)
  full.bakeLocal = full.skel.bones.map(b => [b.name, b.position.clone(), b.quaternion.clone(), b.scale.clone()]);
  full.skel.pose(); full.scene.updateMatrixWorld(true);
  lod.skel.pose(); lod.scene.updateMatrixWorld(true);
  const vat = new THREE.DataTexture(data, W, rows, THREE.RGBAFormat, THREE.FloatType);
  vat.minFilter = vat.magFilter = THREE.NearestFilter; vat.generateMipmaps = false; vat.needsUpdate = true;
  const skinTex = full.body.material.map, eyeTex = full.eyes && full.eyes.material.map;
  const mat = makeMaterial(vat, skinTex, eyeTex, false), depth = makeMaterial(vat, null, null, true);
  return { key, full, lod, bones, clips, info, vat, mat, depth, stride: STRIDE[key] };
}

// ---------------------------------------------------------------------------------------------- material ----
const VAT_VERT = /* glsl */`
uniform highp sampler2D vatTex;
attribute vec4 aJ; attribute vec4 aW;
attribute vec4 aA; attribute vec4 aB;
mat4 vatBone(float row, float bone) {
  int x = int(bone + 0.5) * 3, y = int(row + 0.5);
  vec4 r0 = texelFetch(vatTex, ivec2(x, y), 0), r1 = texelFetch(vatTex, ivec2(x + 1, y), 0), r2 = texelFetch(vatTex, ivec2(x + 2, y), 0);
  return mat4(vec4(r0.x, r1.x, r2.x, 0.0), vec4(r0.y, r1.y, r2.y, 0.0), vec4(r0.z, r1.z, r2.z, 0.0), vec4(r0.w, r1.w, r2.w, 1.0));
}
mat4 vatPose(vec4 a, float b) { return a.z > 0.001 ? vatBone(a.x, b) * (1.0 - a.z) + vatBone(a.y, b) * a.z : vatBone(a.x, b); }
mat4 vatSkin() {
  mat4 m = mat4(0.0);
  for (int i = 0; i < 4; i++) {
    float w = aW[i];
    if (w <= 0.0) continue;
    mat4 bm = vatPose(aA, aJ[i]);
    if (aA.w > 0.001) bm = bm * (1.0 - aA.w) + vatPose(aB, aJ[i]) * aA.w;
    m += bm * w;
  }
  return m;
}
`;
function makeMaterial(vat, skinTex, eyeTex, depth) {
  const m = depth ? new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
    : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0, map: skinTex, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.vatTex = { value: vat };
    let v = VAT_VERT + sh.vertexShader;
    v = v.replace('void main() {', 'void main() {\n  mat4 vatM = vatSkin();');
    v = v.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed = (vatM * vec4(transformed, 1.0)).xyz;');
    if (!depth) {
      sh.uniforms.eyeMap = { value: eyeTex };
      v = v.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  objectNormal = normalize((vatM * vec4(objectNormal, 0.0)).xyz);');
      v = `attribute float aSlot; attribute float aMode; attribute vec4 aC0; attribute vec4 aC1; varying float vMode;
vec3 unpackC(float c) { float r = floor(c / 65536.0); float g = floor((c - r * 65536.0) / 256.0); float b = c - r * 65536.0 - g * 256.0; return pow(vec3(r, g, b) / 255.0, vec3(2.2)); }
` + v;
      v = v.replace('#include <color_vertex>', `#include <color_vertex>
  int sl = int(aSlot + 0.5);
  vec3 sc = vec3(1.0);
  if (sl == 1) sc = unpackC(aC0.x); else if (sl == 2) sc = unpackC(aC0.y); else if (sl == 3) sc = unpackC(aC0.z); else if (sl == 4) sc = unpackC(aC0.w);
  else if (sl == 5) sc = unpackC(aC1.x); else if (sl == 6) sc = unpackC(aC1.y); else if (sl == 7) sc = unpackC(aC1.z);
  vColor.rgb *= sc;
  vMode = aMode;`);
      sh.fragmentShader = 'uniform sampler2D eyeMap; varying float vMode;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
#ifdef USE_MAP
  if (vMode > 1.5) diffuseColor.rgb *= texture2D(eyeMap, vMapUv).rgb;
  else if (vMode > 0.5) diffuseColor.rgb *= texture2D(map, vMapUv).rgb * ${(1 / DETAIL_MEAN).toFixed(4)};
#endif`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  if (vMode > 0.5 && vMode < 1.5) roughnessFactor = 0.6; else if (vMode > 1.5) roughnessFactor = 0.3;');
    }
    sh.vertexShader = v;
  };
  m.customProgramCacheKey = () => 'spidey-people-vat' + (depth ? '-d' : '');
  return m;
}

// ---------------------------------------------------------------------------------------------- variants ----
// spec: { body: 'm'|'f', hair: id|null|[ids], items: [ids], pal: { item: { hex: shade } }, slots: { item: slot } }
const variants = new Map();
function variantKey(s) { return JSON.stringify([s.body, s.hair, s.items, s.pal || {}, s.slots || {}, s.noBrows || 0]); }
function buildGeometry(spec, P, Bd, lod = false) {
  const body = P.body;
  // bone order of a mesh's own skeleton -> VAT order (the eyes / brows have their own joint lists)
  const remapOf = (sk) => sk.bones.map(b => Math.max(0, Bd.bones.indexOf(b.name)));
  const remap = remapOf(body.skeleton);
  const head = Bd.bones.indexOf('DEF-head');
  const { geos, covered, paint } = buildOutfit(body, spec.items, '#ffffff', spec.pal || {}, spec.slots || {}, true, lod);
  const chunks = [];
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  // skinned source mesh (body / eyes / brows) -> chunk in bind space
  const skinned = (mesh, slot, mode, skipTris, paintTris) => {
    const g = mesh.geometry, idx = g.index, pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
    const si = g.attributes.skinIndex, sw = g.attributes.skinWeight, nm = new THREE.Matrix3().getNormalMatrix(mesh.bindMatrix);
    const tris = idx.count / 3, out = { p: [], n: [], c: [], uv: [], j: [], w: [], s: [], m: [] }, rm = remapOf(mesh.skeleton);
    // rest-pose world position = this mesh's own skinning at rest (its joint inverses may differ from the body's)
    const sk = mesh.skeleton, BM = sk.bones.map((b, j) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, sk.boneInverses[j]));
    const acc = new THREE.Matrix4(), tmp = new THREE.Matrix4(), n3 = new THREE.Matrix3();
    for (let t = 0; t < tris; t++) {
      if (skipTris && skipTris.has(t)) continue;
      for (let k = 0; k < 3; k++) {
        const i = idx.getX(t * 3 + k);
        acc.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
        for (let q = 0; q < 4; q++) { const w = sw.getComponent(i, q); if (w > 0) { tmp.copy(BM[si.getComponent(i, q)]); for (let e = 0; e < 16; e++) acc.elements[e] += tmp.elements[e] * w; } }
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix).applyMatrix4(acc); out.p.push(v.x, v.y, v.z);
        n.fromBufferAttribute(nor, i).applyMatrix3(nm).applyMatrix3(n3.setFromMatrix4(acc)).normalize(); out.n.push(n.x, n.y, n.z);
        const pk = paintTris && paintTris.get(t);
        if (pk) out.c.push(pk.r, pk.g, pk.b); else out.c.push(1, 1, 1);
        if (uv) out.uv.push(uv.getX(i), uv.getY(i)); else out.uv.push(0, 0);
        for (let q = 0; q < 4; q++) { out.j.push(rm[si.getComponent(i, q)]); out.w.push(sw.getComponent(i, q)); }
        if (pk) { out.s.push(pk.tint || 0); out.m.push(0); } else { out.s.push(slot); out.m.push(mode); }
      }
    }
    chunks.push(out);
  };
  skinned(body, SLOT.skin, 1, covered, paint);
  if (P.eyes && !lod) skinned(P.eyes, SLOT.fixed, 2);
  if (P.brows && !spec.noBrows && !lod) skinned(P.brows, SLOT.hair, 0);
  // rigid hair under the head bone (rest pose world = bind space)
  for (const h of [].concat(spec.hair || [])) {
    const mesh = P.hair[h]; if (!mesh) continue;
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    const pos = g.attributes.position, nor = g.attributes.normal, nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
    const out = { p: [], n: [], c: [], uv: [], j: [], w: [], s: [], m: [] };
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); out.p.push(v.x, v.y, v.z);
      n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize(); out.n.push(n.x, n.y, n.z);
      out.c.push(1, 1, 1); out.uv.push(0, 0); out.j.push(head, 0, 0, 0); out.w.push(1, 0, 0, 0); out.s.push(SLOT.hair); out.m.push(0);
    }
    chunks.push(out);
  }
  // garments (already in bind space, bone indices of this body's skeleton)
  for (const { geo } of geos) {
    const pos = geo.attributes.position, nor = geo.attributes.normal, col = geo.attributes.color, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, tn = geo.attributes.tint;
    const out = { p: Array.from(pos.array), n: Array.from(nor.array), c: [], uv: new Array(pos.count * 2).fill(0), j: [], w: Array.from(sw.array), s: [], m: new Array(pos.count).fill(0) };
    for (let i = 0; i < pos.count; i++) {
      out.c.push(col.getX(i), col.getY(i), col.getZ(i));
      for (let q = 0; q < 4; q++) out.j.push(remap[si.getComponent(i, q)]);
      out.s.push(tn ? tn.getX(i) : 0);
    }
    chunks.push(out);
  }
  if (globalThis.__peopleDebug) console.warn('variant', lod ? 'lod1' : 'lod0', spec.items.join('+'), 'body', chunks[0].p.length / 9, 'chunks', chunks.slice(1).map(c => c.p.length / 9).join(','), 'items', geos.map(g => g.id + ':' + g.geo.attributes.position.count / 3).join(' '));
  // concatenate
  const cat = (k) => chunks.flatMap(c => c[k]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(cat('p'), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(cat('n'), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cat('c'), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(cat('uv'), 2));
  g.setAttribute('aJ', new THREE.Float32BufferAttribute(cat('j'), 4));
  g.setAttribute('aW', new THREE.Float32BufferAttribute(cat('w'), 4));
  g.setAttribute('aSlot', new THREE.Float32BufferAttribute(cat('s'), 1));
  g.setAttribute('aMode', new THREE.Float32BufferAttribute(cat('m'), 1));
  return g;
}
function getVariant(spec) {
  const k = variantKey(spec);
  let V = variants.get(k);
  if (!V) {
    const Bd = B[spec.body];
    V = { key: k, body: spec.body, geo: [buildGeometry(spec, Bd.full, Bd), buildGeometry(spec, Bd.lod, Bd, true)] };
    V.tris = V.geo.map(g => g.attributes.position.count / 3);
    variants.set(k, V);
  }
  return V;
}

// ---------------------------------------------------------------------------------------------- crowd ----
const packC = (hex) => { const c = new THREE.Color(hex); return Math.round(c.r * 255) * 65536 + Math.round(c.g * 255) * 256 + Math.round(c.b * 255); };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function blend1D(points, v) {
  const w = points.map(() => 0);
  if (v <= points[0].at) { w[0] = 1; return w; }
  for (let i = 0; i < points.length - 1; i++) if (v <= points[i + 1].at) { const f = (v - points[i].at) / (points[i + 1].at - points[i].at); w[i] = 1 - f; w[i + 1] = f; return w; }
  w[points.length - 1] = 1; return w;
}

function crowd(scene, opts = {}) {
  const cap = opts.maxPerVariant || 64, lodDist = opts.lodDist || 18, shadow = !!opts.shadow;
  const meshes = new Map();      // variant key -> [lod0 InstancedMesh, lod1 InstancedMesh]
  const people = new Set();
  const frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), sph = new THREE.Sphere(new THREE.Vector3(), 1.2);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), tp = new THREE.Vector3();
  const stats = { drawn: 0, lod0: 0, lod1: 0, calls: 0, tris: 0 };

  function meshesFor(V) {
    let M = meshes.get(V.key);
    if (M) return M;
    const Bd = B[V.body];
    M = V.geo.map((g0, li) => {
      const g = g0.clone();
      for (const [nm, size] of [['aA', 4], ['aB', 4], ['aC0', 4], ['aC1', 4]]) {
        const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(nm, a);
      }
      const im = new THREE.InstancedMesh(g, Bd.mat, cap);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.customDepthMaterial = Bd.depth;
      im.frustumCulled = false; im.count = 0; im.castShadow = shadow && (li === 0 || !!opts.shadowLod1); im.receiveShadow = false;
      im.name = 'people';
      scene.add(im);
      return im;
    });
    meshes.set(V.key, M);
    return M;
  }

  class Person {
    constructor(spec) {
      this.spec = spec; this.V = getVariant(spec); this.Bd = B[spec.body];
      this.pos = new THREE.Vector3(); this.yaw = 0; this.speed = 0; this.spd = 0;
      this.scale = spec.scale || 1; this.build = spec.build || 1;
      this.colors = [packC(spec.colors.skin), packC(spec.colors.hair), packC(spec.colors.top), packC(spec.colors.pants),
        packC(spec.colors.shoes), packC(spec.colors.hat), packC(spec.colors.accent)];
      this.base = 'loco'; this.baseT = Math.random() * 10; this.phase = Math.random();
      this.prevBase = null; this.prevW = 0; this.prevT = 0;
      this.shot = null;           // { clip, t, speed, hold, fadeIn, fadeOut }
      this.visible = true; this.lean = 0;
      this.out = { a: [0, 0, 0, 0], b: [0, 0, 0] };
      meshesFor(this.V);
      people.add(this);
    }
    play(clip, o = {}) {
      if (!this.Bd.info[clip]) return;
      this.shot = { clip, t: o.from || 0, speed: o.speed || 1, hold: !!o.hold, fadeIn: o.fadeIn ?? 0.08, fadeOut: o.fadeOut ?? 0.2, w: this.shot ? this.shot.w || 0 : 0 };
    }
    clipLen(clip) { const I = this.Bd.info[clip]; return I ? I.dur : 0; }
    setBase(name) { if (name !== this.base) { this.prevBase = this.base; this.prevT = this.baseT; this.prevW = 1; this.base = name; this.baseT = 0; } }
    remove() { people.delete(this); }
    // the weighted clip list for this frame -> the two strongest -> instance attributes
    animate(dt) {
      const Bd = this.Bd, info = Bd.info;
      this.spd += (this.speed - this.spd) * (1 - Math.exp(-8 * dt));
      const L = [];
      const baseList = (name, t, w) => {
        if (w <= 0) return;
        if (name === 'loco') {
          const ws = blend1D(LOCO, this.spd);
          LOCO.forEach((l, i) => { if (ws[i] > 0) L.push([l.clip, l.clip === 'Idle' ? t : ((this.phase + l.off) % 1) * info[l.clip].dur, ws[i] * w]); });
        } else L.push([name, t, w]);
      };
      // cadence from ground speed (no foot sliding): cycles/s = speed / (metres per cycle)
      const ws = blend1D(LOCO, this.spd);
      let dist = 0; LOCO.forEach((l, i) => { dist += ws[i] * l.dist; });
      dist *= Bd.stride * this.scale;
      this.phase = (this.phase + (this.spd > 0.05 ? Math.min(this.spd / dist, 2.6) : 0) * dt) % 1;
      this.baseT += dt;
      if (this.prevW > 0) { this.prevT += dt; this.prevW = Math.max(0, this.prevW - dt / 0.3); }
      let shotW = 0;
      const s = this.shot;
      if (s) {
        s.t += dt * s.speed;
        const d = info[s.clip].dur;
        if (s.hold) shotW = Math.min(1, s.t / s.fadeIn);
        else shotW = clamp(Math.min(s.t / s.fadeIn, (d - s.t) / s.fadeOut + 0.0001), 0, 1);
        if (!s.hold && s.t >= d) { this.shot = null; shotW = 0; }
        else L.push([s.clip, Math.min(s.t, d), shotW]);
      }
      baseList(this.base, this.baseT, (1 - shotW) * (1 - this.prevW));
      if (this.prevBase) baseList(this.prevBase, this.prevT, (1 - shotW) * this.prevW);
      // merge same clip entries (walk listed twice), pick the two strongest
      const m = new Map();
      for (const [c, t, w] of L) { const e = m.get(c); if (e) e[1] += w; else m.set(c, [t, w]); }
      const top = [...m.entries()].sort((a, b) => b[1][1] - a[1][1]).slice(0, 2);
      const rowOf = (c, t) => {
        const I = info[c];
        if (I.loop) { const f = (((t / I.dur) % 1) + 1) % 1 * I.n, i0 = Math.floor(f) % I.n; return [I.start + i0, I.start + (i0 + 1) % I.n, f - Math.floor(f)]; }
        const f = Math.min(t * FPS, I.n - 1), i0 = Math.floor(f); return [I.start + i0, I.start + Math.min(i0 + 1, I.n - 1), f - i0];
      };
      const [c0, [t0, w0]] = top[0];
      const r0 = rowOf(c0, t0);
      let wb = 0, r1 = r0;
      if (top[1]) { const [c1, [t1, w1]] = top[1]; wb = w1 / (w0 + w1); r1 = rowOf(c1, t1); }
      this.out.a[0] = r0[0]; this.out.a[1] = r0[1]; this.out.a[2] = r0[2]; this.out.a[3] = wb;
      this.out.b[0] = r1[0]; this.out.b[1] = r1[1]; this.out.b[2] = r1[2];
    }
  }

  function update(dt, camera) {
    for (const M of meshes.values()) { M[0].count = 0; M[1].count = 0; }
    stats.drawn = stats.lod0 = stats.lod1 = 0; stats.tris = 0;
    const cp = camera ? camera.getWorldPosition(tp) : null;
    if (camera) { pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pm); }
    for (const p of people) {
      if (!p.visible) continue;
      sph.center.set(p.pos.x, p.pos.y + 0.9 * p.scale, p.pos.z);
      if (camera && !frustum.intersectsSphere(sph)) { p.animate(dt); continue; }
      p.animate(dt);
      const far = cp ? cp.distanceTo(sph.center) > lodDist : false;
      const im = meshes.get(p.V.key)[far ? 1 : 0];
      const i = im.count;
      if (i >= cap) continue;
      im.count++;
      q.setFromAxisAngle(up, p.yaw); sc.set(p.scale * p.build, p.scale, p.scale * p.build);
      mtx.compose(p.pos, q, sc); im.setMatrixAt(i, mtx);
      const g = im.geometry.attributes;
      g.aA.array.set(p.out.a, i * 4);
      g.aB.array[i * 4] = p.out.b[0]; g.aB.array[i * 4 + 1] = p.out.b[1]; g.aB.array[i * 4 + 2] = p.out.b[2];
      const C = p.colors;
      g.aC0.array[i * 4] = C[0]; g.aC0.array[i * 4 + 1] = C[1]; g.aC0.array[i * 4 + 2] = C[2]; g.aC0.array[i * 4 + 3] = C[3];
      g.aC1.array[i * 4] = C[4]; g.aC1.array[i * 4 + 1] = C[5]; g.aC1.array[i * 4 + 2] = C[6];
      stats.drawn++; if (far) stats.lod1++; else stats.lod0++;
      stats.tris += p.V.tris[far ? 1 : 0];
    }
    stats.calls = 0;
    for (const M of meshes.values()) for (const im of M) {
      im.visible = im.count > 0;
      if (!im.count) continue;
      stats.calls++;
      im.instanceMatrix.needsUpdate = true;
      for (const nm of ['aA', 'aB', 'aC0', 'aC1']) im.geometry.attributes[nm].needsUpdate = true;
    }
  }
  return { add: (spec) => new Person(spec), update, people, stats, meshes };
}

// ---------------------------------------------------------------------------------------------- looks ----
const SKIN = ['#f3cfb0', '#e8b896', '#d9a27c', '#c68a62', '#a8704b', '#8a5a3b', '#6e4530', '#4f3124'];
const HAIRC = ['#141110', '#1f1712', '#2e2016', '#3f2b1c', '#5a3d26', '#7a5636', '#a88458', '#c9a66b', '#6b2f1c', '#8f8b86', '#bdb9b3'];
// muted everyday NYC winter colours (sRGB), with a few brights mixed in
const TOPS_DARK = ['#1c2335', '#1a1a1d', '#2b2d31', '#3d4046', '#4a2a22', '#2a3d5c', '#2f4a3a'];
const TOPS = ['#5c5f64', '#8b8e93', '#b0b2b5', '#e4e2dc', '#d6cbb5', '#b39b78', '#8a6a48', '#5a4030', '#6a2430', '#4f5a3a',
  '#40506a', '#5a7698', '#7d93ad', '#9a7b5c', '#c2b49a', '#6d6f5a', '#7a4a3a', '#a3a7ad'];
const BRIGHT = ['#b3302b', '#c58a1c', '#2b7470', '#c97b8e', '#6a4a8c', '#d0602a', '#2f6db0', '#7aa83c', '#d9c24a', '#3a8fb7'];
const PANTS = ['#2e3a52', '#3c4b66', '#5b6f90', '#6f83a6', '#252c3c', '#1b1b1e', '#2c2e33', '#46484d', '#77797e', '#9a9ca0', '#a8956f', '#c2b28e', '#8a7a5a', '#4f5238', '#5e4636', '#232a3d'];
const SHOES = ['#e6e4df', '#d9d6cf', '#18181a', '#252528', '#55575b', '#4e3422', '#7a5434', '#a07850', '#2b3446'];
const HATS = ['#2b2d31', '#5c5f64', '#6a2430', '#2c3550', '#b39b78', '#2f4a3a', '#c58a1c', '#b3302b', '#d6cbb5', '#2b7470', '#9a9da3'];
const ACCENT = ['#4e3422', '#7a5434', '#6a2430', '#2c3550', '#8a6a48', '#a0302c', '#2b7470', '#c58a1c', '#2b2d31', '#5a7698', '#b39b78'];

// numeric palette = shades of the item's slot colour (see outfits.js ctx.col)
const TINT = {
  hoodie_plain: [3, { '#9ea3ab': 1, '#7f858e': 0.82 }], hoodie_up: [3, { '#9ea3ab': 1, '#7f858e': 0.82 }],
  sweater: [3, { '#7a6a58': 1, '#665848': 0.85 }], blouse: [3, { '#e6e0d6': 1, '#d3ccc0': 0.9 }], shirt: [3, { '#a9bcd6': 1, '#93a7c3': 0.88 }],
  tee: [3, { '#efede6': 1, '#d8d5cc': 0.9 }], jacket: [3, { '#56653d': 1, '#2f322c': 0.55 }], puffer: [3, { '#3b3e45': 1, '#2a2c31': 0.72 }],
  trench: [3, { '#b8935e': 1, '#8f6f43': 0.78 }], suit: [3, { '#2b2e36': 1, '#1f2127': 0.75 }], leather: [3, { '#1d1b1a': 1, '#121110': 0.65 }],
  tracktop: [3, { '#222328': 1 }],
  jeans: [4, { '#3f4653': 1, '#69717f': 1.35, '#353b46': 0.86 }], chinos: [4, { '#b6a27e': 1 }], slacks: [4, { '#2b2e36': 1, '#24262d': 0.86 }],
  cargo: [4, { '#7a7a52': 1, '#62623f': 0.8 }], joggers: [4, { '#8f949b': 1, '#767b83': 0.83 }], track: [4, { '#24262c': 1 }],
  skirt: [4, { '#2c2f38': 1 }], skirt_bare: [4, { '#6d2a33': 1 }],
  sneakers: [5, { '#efeeea': 1, '#d4d2cb': 0.9, '#c9c6bd': 0.86 }], boots: [5, { '#6b4a2f': 1, '#4a3220': 0.7 }], hightops: [5, { '#25262b': 1 }],
  flats: [5, { '#3a2a24': 1, '#1d1714': 0.55 }],
  beanie: [6, { '#2a2c31': 1, '#222428': 0.85 }], cap: [6, { '#1f3a6b': 1 }],
  backpack: [7, { '#2a2d33': 1, '#1e2025': 0.75 }], shoulder_bag: [7, { '#6b4a35': 1, '#4a3324': 0.7 }],
};
function withTints(spec) {
  spec.pal = {}; spec.slots = {};
  for (const id of spec.items) if (TINT[id]) { spec.slots[id] = TINT[id][0]; spec.pal[id] = TINT[id][1]; }
  return spec;
}
const pick = (rng, a) => a[Math.floor(rng() * a.length) % a.length];
const wpick = (rng, list) => { const t = list.reduce((s, x) => s + x[1], 0); let r = rng() * t; for (const [v, w] of list) { if ((r -= w) <= 0) return v; } return list[0][0]; };
export function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// a pedestrian: December in New York (coats, jackets, hoodies, suits; no shorts)
function randomPed(rng = Math.random) {
  const body = rng() < 0.5 ? 'm' : 'f';
  const look = wpick(rng, body === 'm'
    ? [['business', 2], ['coat', 3], ['puffer', 3], ['hoodie', 2], ['jacket', 2], ['leather', 1], ['sweater', 1.5], ['shirt', 1], ['track', 0.7]]
    : [['business', 2], ['coat', 3], ['puffer', 3], ['hoodie', 1.5], ['jacket', 1.5], ['leather', 1], ['sweater', 2], ['blouse', 1], ['skirt', 1.5]]);
  const it = [];
  let pants = pick(rng, ['jeans', 'jeans', 'jeans', 'chinos', 'slacks', 'joggers', 'cargo']);
  let shoes = pick(rng, ['sneakers', 'sneakers', 'boots', 'boots', 'hightops', 'dress_shoes']);
  let top;
  switch (look) {
    case 'business': top = rng() < 0.6 ? 'suit' : 'trench'; pants = 'slacks'; shoes = body === 'f' && rng() < 0.5 ? 'flats' : 'dress_shoes'; if (body === 'f' && rng() < 0.4) pants = 'skirt'; break;
    case 'coat': top = 'trench'; break;
    case 'puffer': top = 'puffer'; break;
    case 'hoodie': top = 'hoodie_plain'; if (rng() < 0.4) pants = 'joggers'; break;
    case 'jacket': top = 'jacket'; break;
    case 'leather': top = 'leather'; pants = rng() < 0.7 ? 'jeans' : 'slacks'; shoes = rng() < 0.6 ? 'boots' : shoes; break;
    case 'sweater': top = 'sweater'; break;
    case 'shirt': top = 'shirt'; break;
    case 'blouse': top = 'blouse'; break;
    case 'track': top = 'tracktop'; pants = 'track'; shoes = 'sneakers'; break;
    case 'skirt': top = pick(rng, ['sweater', 'trench', 'puffer', 'leather']); pants = rng() < 0.6 ? 'skirt' : 'skirt_bare'; shoes = pick(rng, ['boots', 'boots', 'flats']); break;
  }
  if (shoes === 'flats' && body === 'm') shoes = 'dress_shoes';
  it.push(pants, top, shoes);
  let hat = null;
  const hr = rng();
  if (look !== 'business' && hr < 0.22) hat = 'beanie'; else if (look !== 'business' && hr < 0.32) hat = 'cap';
  if (hat) it.push(hat);
  const bag = rng();
  if (bag < 0.16) it.push('backpack'); else if (body === 'f' && bag < 0.5) it.push('shoulder_bag'); else if (look === 'business' && bag < 0.35) it.push('shoulder_bag');
  let hair;
  if (body === 'm') hair = hat ? 'buzz' : pick(rng, ['buzz', 'parted', 'parted', 'buzz']);
  else hair = hat ? 'buzzf' : pick(rng, ['long', 'long', 'buns', 'buzzf']);
  if (body === 'm' && rng() < 0.25) hair = [hair, 'beard'];
  const spec = withTints({ kind: 'ped', body, hair, items: it });
  pedColors(spec, rng);
  return spec;
}
// a fresh colourway / height / build for a pedestrian spec (same mesh variant). Garment-specific realistic palettes
// (camel / navy / olive coats, bright puffers, cream / burgundy / forest knits, light denim, khakis, white sneakers);
// only ~15% of people get an all-dark look (criminals stay dark so they read as different).
const PAL = {
  trench: ['#b8935e', '#a67c4e', '#c9a877', '#8a6a48', '#2c3550', '#5a5d4a', '#6b6e72', '#d8ccb4', '#6a2430', '#3f4a3a'],
  puffer: ['#b3302b', '#d9b23a', '#2b7470', '#d0602a', '#2f6db0', '#5b6a3c', '#2c3550', '#9fa4ab', '#7a2c3a', '#c9c3b6', '#3e7a4f', '#e2d9c6'],
  jacket: ['#56653d', '#2c3550', '#b39b78', '#6a2430', '#4f6d8f', '#8a6a48', '#5f5f5a', '#7a5a3a', '#3a4a5c'],
  leather: ['#4e3422', '#6b4128', '#8a5a34', '#2a201a', '#5a3a2a', '#1d1b1a'],
  hoodie_plain: ['#9a9da3', '#2c3550', '#6a2430', '#2f4a3a', '#d8ccb4', '#b3302b', '#5a7698', '#7a7d6a', '#c97b8e', '#d9b23a', '#3a3c40'],
  sweater: ['#e2d9c6', '#c9b89a', '#6a2430', '#2f4a3a', '#2c3550', '#c58a1c', '#8b8e93', '#a35a3a', '#5a7698', '#7a4a6a'],
  shirt: ['#a9bcd6', '#e8e6e1', '#d8b9c0', '#c9d6c0', '#8fa6c8', '#e2d9c6'],
  blouse: ['#e8e6e1', '#d8b9c0', '#a9bcd6', '#c9a0a8', '#e2d27a', '#9ec2b8', '#d9cbb0'],
  suit: ['#2c3550', '#3a3d42', '#5a5d62', '#6e6a62', '#4a3a30', '#1f2433', '#7a7f86'],
  tracktop: ['#2c3550', '#b3302b', '#2f4a3a', '#1d1d20', '#6a2430'],
  tee: ['#e8e6e1', '#9a9da3', '#2c3550'],
};
const PANTS_PAL = {
  jeans: ['#7f95b8', '#6c84aa', '#566e94', '#46597a', '#2f3d57', '#8da1c0', '#3a3d42'],
  chinos: ['#b9a57f', '#a68b62', '#c9b897', '#5f6448', '#2c3550', '#8a7a5a'],
  slacks: ['#2c3550', '#3a3d42', '#5a5d62', '#6e6a62', '#4a3a30', '#8e9094'],
  cargo: ['#5f6448', '#7a7652', '#8e9094', '#a68b62', '#3e4038'],
  joggers: ['#8e9094', '#9a9da3', '#2c3550', '#3a3c40', '#5f6448'],
  track: ['#1d1d20', '#2c3550', '#3a3c40'],
  skirt: ['#2c3550', '#6a2430', '#5a5d62', '#8a6a48', '#2f4a3a', '#3a3d42', '#b39b78'],
  skirt_bare: ['#6a2430', '#2c3550', '#b39b78', '#5a7698', '#3a3d42'],
};
const SHOE_PAL = {
  sneakers: ['#ecebe7', '#e6e4df', '#ecebe7', '#d9d6cf', '#9a9da3', '#2c3550', '#b3302b', '#18181a'],
  boots: ['#6b4a2f', '#8a6a48', '#a07850', '#4e3422', '#2a201a', '#18181a'],
  hightops: ['#ecebe7', '#18181a', '#b3302b', '#2c3550'],
  flats: ['#18181a', '#4e3422', '#8a6a48', '#6a2430'],
};
const DARK_SET = ['#1b1b1e', '#232428', '#2a2b30', '#1e2230'];
function pedColors(spec, rng = Math.random) {
  const top = spec.items.find(i => TINT[i] && TINT[i][0] === 3), pants = spec.items[0], shoes = spec.items.find(i => SHOE_PAL[i]);
  const dark = rng() < 0.15;
  spec.colors = {
    skin: pick(rng, SKIN), hair: rng() < 0.08 ? pick(rng, HAIRC.slice(9)) : pick(rng, HAIRC.slice(0, 9)),
    top: dark ? pick(rng, DARK_SET) : pick(rng, PAL[top] || TOPS), pants: dark ? pick(rng, DARK_SET) : pick(rng, PANTS_PAL[pants] || PANTS),
    shoes: pick(rng, SHOE_PAL[shoes] || SHOES), hat: pick(rng, HATS), accent: pick(rng, ACCENT),
  };
  if (top === 'suit' && pants === 'slacks' && rng() < 0.75) spec.colors.pants = spec.colors.top;
  spec.scale = spec.body === 'm' ? 0.95 + rng() * 0.09 : 0.94 + rng() * 0.08;
  spec.build = 0.95 + rng() * 0.1;
  return spec;
}
function recolor(spec, rng = Math.random) { return pedColors({ ...spec, colors: null }, rng); }
// street criminals: dark hoodies (hood up), beanies or ski masks, dark jackets, gloves
const CRIM = [
  { body: 'm', hair: 'buzz', items: ['joggers', 'hoodie_up', 'sneakers', 'gloves'], colors: { top: '#1d1e22', pants: '#2a2c30', shoes: '#18181a' } },
  { body: 'm', hair: 'buzz', items: ['jeans', 'leather', 'boots', 'beanie', 'gloves'], noBrows: false, colors: { top: '#1a1817', pants: '#232a3a', shoes: '#2a1f17', hat: '#151517' } },
  { body: 'm', hair: null, items: ['cargo', 'puffer', 'boots', 'skimask', 'gloves'], noBrows: true, colors: { top: '#2a2c31', pants: '#2f3127', shoes: '#18181a' } },
  { body: 'm', hair: 'buzz', items: ['jeans', 'hoodie_up', 'hightops', 'gloves'], colors: { top: '#3a2a2a', pants: '#1c1c1f', shoes: '#25262b' } },
  { body: 'f', hair: null, items: ['joggers', 'hoodie_up', 'sneakers', 'gloves'], colors: { top: '#22252d', pants: '#1b1b1e', shoes: '#25252a' } },
  { body: 'm', hair: 'buzz', items: ['jeans', 'jacket', 'boots', 'beanie', 'gloves'], colors: { top: '#1c1d20', pants: '#2b3446', shoes: '#2a1f17', hat: '#5a1f22' } },
];
function criminal(i = 0, rng = Math.random) {
  const c = CRIM[i % CRIM.length];
  const spec = withTints({ kind: 'criminal', body: c.body, hair: c.hair, items: c.items.slice(), noBrows: !!c.noBrows });
  spec.colors = { skin: pick(rng, SKIN), hair: '#141110', top: c.colors.top, pants: c.colors.pants, shoes: c.colors.shoes, hat: c.colors.hat || '#151517', accent: '#1b1b1e' };
  spec.scale = 0.98 + rng() * 0.07; spec.build = 1 + rng() * 0.08;
  return spec;
}
function burglar(rng = Math.random) {
  const spec = withTints({ kind: 'burglar', body: 'm', hair: null, items: ['slacks', 'striped', 'dress_shoes', 'skimask', 'gloves', 'sack'], noBrows: true });
  spec.pal.slacks = { '#2b2e36': 1, '#24262d': 0.86 }; spec.slots.slacks = 4;
  spec.colors = { skin: pick(rng, SKIN), hair: '#141110', top: '#ffffff', pants: '#1b1b1e', shoes: '#18181a', hat: '#151517', accent: '#1b1b1e' };
  spec.scale = 1.0; spec.build = 1.04;
  return spec;
}
function police(i = 0, rng = Math.random) {
  const body = i % 3 === 2 ? 'f' : 'm';
  const spec = withTints({ kind: 'police', body, hair: body === 'm' ? 'buzz' : 'buzzf', items: ['police_pants', 'police_shirt', 'dress_shoes', 'police_cap'] });
  spec.colors = { skin: pick(rng, SKIN), hair: pick(rng, HAIRC.slice(0, 7)), top: '#ffffff', pants: '#ffffff', shoes: '#ffffff', hat: '#ffffff', accent: '#ffffff' };
  spec.scale = body === 'm' ? 1.0 + rng() * 0.05 : 0.97 + rng() * 0.04; spec.build = 1.02;
  return spec;
}

export const People = {
  load, crowd, randomPed, recolor, criminal, burglar, police, mulberry, SKIN,
  get bodies() { return B; }, get variants() { return variants; },
  clips: (body = 'm') => B[body] ? Object.keys(B[body].info) : [],
  getVariant, packC, DETAIL_MEAN, SLOT,
  // image-based lighting for every people material (crowd + fighters); index.html passes its PMREM env map
  envMap: null, envIntensity: 0.6, materials: new Set(),
  setEnvMap(tex, intensity = 0.6) {
    this.envMap = tex; this.envIntensity = intensity;
    for (const k in B) this.materials.add(B[k].mat);
    for (const m of this.materials) { m.envMap = tex; m.envMapIntensity = intensity; m.needsUpdate = true; }
  },
};
export default People;
