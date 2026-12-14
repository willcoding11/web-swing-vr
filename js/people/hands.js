// The player's gloved hands (first person).
// Mesh: the forearm + hand of the Quaternius Universal Base Character male body (CC0) at full resolution
// (assets/people/hand_src.glb, written by tools/people/build_people.mjs), welded, subdivided once and smoothed
// (rounded fingertips, no facets), the forearm cut capped. It keeps its finger bones (a small skeleton of its
// own) and is posed procedurally every frame, blending three poses by weight:
//   open  (relaxed, slightly curled)       - idle
//   fist  (tight, thumb wrapped over)      - punching / grip
//   web   (middle + ring curled, index + pinky straight, thumb out: the web-shooter pose) - shooting webs
// Suit shader: red glove + red top of the forearm, a blue panel on the underside of the forearm with a smooth
// curved boundary, fine raised dark web lines (procedural: rings round a centre in the palm + lines along the
// arm and fingers, antialiased with fwidth), glossier on the lines; a metal web-shooter on the inside of the wrist.
//
//   await loadHands(baseUrl)              (GLTFLoader + meshopt)
//   const h = makeSuitHand(side)          side +1 = right hand, -1 = left
//   h.userData.setPose(dt, { fist, web }) weights 0..1, smoothed inside
// Local frame of the returned group (same as the old procedural fist): knuckles toward -Z, forearm toward +Z,
// back of the hand +Y, origin about the middle of the hand.
import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '../../vendor/addons/libs/meshopt_decoder.module.js';

let SRC = null;
export async function loadHands(base = './assets/people/') {
  if (SRC) return SRC;
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const g = await new Promise((res, rej) => loader.load(base + 'hand_src.glb', res, undefined, rej));
  let body = null;
  g.scene.traverse(o => { if (o.isSkinnedMesh) body = o; });
  g.scene.updateMatrixWorld(true);
  body.skeleton.pose(); g.scene.updateMatrixWorld(true);
  SRC = { scene: g.scene, body };
  return SRC;
}

// pose angles (radians) per joint: [joint1, joint2, joint3] about the bone's local X (positive curls);
// thumb joint 1 is an Euler [x, y, z] (y / z mirrored for the left hand)
export const POSES = {
  open: { index: [0.12, 0.18, 0.12], middle: [0.18, 0.25, 0.15], ring: [0.24, 0.3, 0.18], pinky: [0.3, 0.36, 0.2], thumb: [[0.05, 0, 0.45], 0.25, 0.15] },
  fist: { index: [1.45, 1.6, 1.05], middle: [1.5, 1.65, 1.05], ring: [1.5, 1.65, 1.05], pinky: [1.45, 1.6, 1.0], thumb: [[0.45, 0.25, 0.75], 0.7, 0.55] },
  web: { index: [0.0, 0.05, 0.03], middle: [1.45, 1.6, 1.05], ring: [1.45, 1.6, 1.05], pinky: [0.0, 0.05, 0.03], thumb: [[0, 0, 0.6], 0.2, 0.1] },
};
const FINGERS = ['index', 'middle', 'ring', 'pinky', 'thumb'];

// ------------------------------------------------------------------------------------------- mesh build ----
const built = {};
function build(side) {
  const { body } = SRC, sk = body.skeleton, S = side > 0 ? 'R' : 'L';
  const names = sk.bones.map(b => b.name);
  const bi = (n) => names.indexOf(n);
  const W = (n) => sk.bones[bi(n)].getWorldPosition(new THREE.Vector3());
  const handB = `DEF-hand${S}`, foreB = `DEF-forearm${S}`;
  // the bones this hand keeps: forearm, hand, finger chains (in hierarchy order)
  const keepB = [];
  const visit = (b) => { if (b.name === foreB || b.name === handB || /^DEF-(f_|thumb)/.test(b.name)) { keepB.push(b); for (const c of b.children) if (c.isBone) visit(c); } };
  visit(sk.bones[bi(foreB)]);
  const keepIx = new Map(keepB.map((b, i) => [bi(b.name), i]));
  const wrist = W(handB), elbow = W(foreB), mid = W(`DEF-f_middle01${S}`), k1 = W(`DEF-f_index01${S}`), k4 = W(`DEF-f_pinky01${S}`);
  const axis = wrist.clone().sub(elbow).normalize();                  // along the forearm toward the hand
  const g = body.geometry, pos = g.attributes.position, idx = g.index, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const n = pos.count, keepV = new Int32Array(n).fill(-1);
  const V = [], SKIN = [];
  const v = new THREE.Vector3();
  const CUT = 0.17;                                                    // forearm kept back to this far behind the wrist
  for (let i = 0; i < n; i++) {
    let w = 0;
    for (let q = 0; q < 4; q++) if (keepIx.has(si.getComponent(i, q))) w += sw.getComponent(i, q);
    if (w < 0.5) continue;
    body.getVertexPosition(i, v); v.applyMatrix4(body.matrixWorld);
    if (v.clone().sub(wrist).dot(axis) < -CUT) continue;
    const s = [];
    for (let q = 0; q < 4; q++) {
      const j = si.getComponent(i, q), ww = sw.getComponent(i, q);
      if (ww > 0) s.push([keepIx.has(j) ? keepIx.get(j) : 0, ww]);      // weights on dropped bones -> forearm
    }
    keepV[i] = V.length; V.push(v.clone()); SKIN.push(s);
  }
  // weld split vertices (same position) so the surface is closed for subdivision / smoothing
  const key = (p) => `${Math.round(p.x * 1e5)},${Math.round(p.y * 1e5)},${Math.round(p.z * 1e5)}`;
  const weld = new Map(), P = [], SK = [], remap = new Int32Array(V.length);
  V.forEach((p, i) => { const k = key(p); if (!weld.has(k)) { weld.set(k, P.length); P.push(p); SK.push(SKIN[i]); } remap[i] = weld.get(k); });
  let F = [];
  for (let t = 0; t < idx.count; t += 3) {
    const a = keepV[idx.getX(t)], b = keepV[idx.getX(t + 1)], c = keepV[idx.getX(t + 2)];
    if (a < 0 || b < 0 || c < 0) continue;
    const A = remap[a], B = remap[b], C = remap[c];
    if (A !== B && B !== C && A !== C) F.push([A, B, C]);
  }
  // one midpoint subdivision
  const mixS = (a, b, t = 0.5) => { const m = new Map(); for (const [j, w] of a) m.set(j, (m.get(j) || 0) + w * (1 - t)); for (const [j, w] of b) m.set(j, (m.get(j) || 0) + w * t); return [...m.entries()]; };
  const emid = new Map();
  const mp = (a, b) => { const k = a < b ? a + '_' + b : b + '_' + a; if (!emid.has(k)) { emid.set(k, P.length); P.push(P[a].clone().add(P[b]).multiplyScalar(0.5)); SK.push(mixS(SK[a], SK[b])); } return emid.get(k); };
  const F2 = [];
  for (const [a, b, c] of F) { const ab = mp(a, b), bc = mp(b, c), ca = mp(c, a); F2.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]); }
  F = F2;
  // boundary (the forearm cut): edges used once
  const ek = (a, b) => (a < b ? a + '_' + b : b + '_' + a);
  const ec = new Map();
  for (const f of F) for (let k = 0; k < 3; k++) { const kk = ek(f[k], f[(k + 1) % 3]); ec.set(kk, (ec.get(kk) || 0) + 1); }
  const onB = new Uint8Array(P.length), bEdges = [];
  for (const f of F) for (let k = 0; k < 3; k++) { const a = f[k], b = f[(k + 1) % 3]; if (ec.get(ek(a, b)) === 1) { onB[a] = onB[b] = 1; bEdges.push([a, b]); } }
  // Taubin smoothing (no shrinking), boundary fixed
  const nb = P.map(() => new Set());
  for (const [a, b, c] of F) { nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
  const NB = nb.map(s => [...s]), T = P.map(p => p.clone()), cc = new THREE.Vector3();
  const pass = (f) => {
    for (let i = 0; i < P.length; i++) {
      if (onB[i] || !NB[i].length) { T[i].copy(P[i]); continue; }
      cc.set(0, 0, 0); for (const j of NB[i]) cc.add(P[j]); cc.multiplyScalar(1 / NB[i].length);
      T[i].copy(P[i]).addScaledVector(cc.sub(P[i]), f);
    }
    for (let i = 0; i < P.length; i++) P[i].copy(T[i]);
  };
  for (let it = 0; it < 8; it++) { pass(0.5); pass(-0.53); }
  // cap the forearm cut: fan from each boundary edge to the loop centre (forearm-skinned)
  if (bEdges.length) {
    const c = new THREE.Vector3(), bs = new Set();
    for (const [a, b] of bEdges) { bs.add(a); bs.add(b); }
    for (const i of bs) c.add(P[i]); c.multiplyScalar(1 / bs.size);
    const ci = P.length; P.push(c); SK.push([[0, 1]]);
    for (const [a, b] of bEdges) F.push([b, a, ci]);
  }
  // the hand frame (world rest space -> local: X right, Y back of the hand, Z toward the forearm)
  const fwd = mid.clone().sub(wrist).normalize(), across = k1.clone().sub(k4).normalize();
  const up = new THREE.Vector3().crossVectors(across, fwd).multiplyScalar(side > 0 ? -1 : 1).normalize();
  const right = new THREE.Vector3().crossVectors(fwd, up).normalize();
  const centre = wrist.clone().lerp(mid, 0.8).addScaledVector(up, -0.015);
  const R = new THREE.Matrix4().makeBasis(right, up, fwd.clone().negate()).setPosition(centre), Ri = R.clone().invert();
  const geo = new THREE.BufferGeometry();
  const pa = new Float32Array(P.length * 3), ja = new Uint16Array(P.length * 4), wa = new Float32Array(P.length * 4);
  P.forEach((p, i) => {
    p.toArray(pa, i * 3);
    const top = SK[i].slice().sort((x, y) => y[1] - x[1]).slice(0, 4), sum = top.reduce((s, x) => s + x[1], 0) || 1;
    for (let q = 0; q < 4; q++) { ja[i * 4 + q] = top[q] ? top[q][0] : 0; wa[i * 4 + q] = top[q] ? top[q][1] / sum : 0; }
  });
  geo.setAttribute('position', new THREE.BufferAttribute(pa, 3));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(ja, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(wa, 4));
  geo.setIndex(F.flat());
  geo.computeVertexNormals();
  const wl = wrist.clone().applyMatrix4(Ri);
  const rest = keepB.map(b => ({ name: b.name, parent: keepB.indexOf(b.parent), pos: b.position.clone(), quat: b.quaternion.clone(), scale: b.scale.clone(), world: b.matrixWorld.clone() }));
  return { geo, Ri, rest, wristZ: wl.z, tris: F.length };
}

// ------------------------------------------------------------------------------------------- material ----
function suitMaterial(red, blue, wristZ, Ri) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { cRed: { value: new THREE.Color(red) }, cBlue: { value: new THREE.Color(blue) }, wristZ: { value: wristZ }, uRi: { value: Ri } });
    sh.vertexShader = 'uniform mat4 uRi; varying vec3 vLp;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vLp = (uRi * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = 'uniform vec3 cRed; uniform vec3 cBlue; uniform float wristZ; varying vec3 vLp;\nfloat sLine = 0.0;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 p = vLp;
    float z = p.z - wristZ;                                   // > 0 up the forearm
    float ang = atan(p.x, p.y);                               // round the forearm axis, 0 = back of the hand / top
    // blue panel on the underside of the forearm: smooth wavy boundary, starting a little behind the wrist
    float edge = 1.75 + 0.22 * sin(z * 22.0 + 0.6) - 0.35 * smoothstep(0.02, 0.15, z);
    float blueM = smoothstep(edge - 0.06, edge + 0.06, abs(ang)) * smoothstep(0.015, 0.045, z + 0.012 * cos(ang * 2.0));
    vec3 col = mix(cRed, cBlue, blueM);
    // web: rings round a centre in the palm + lines along the arm / fingers (constant angle round the arm axis)
    vec3 C = vec3(0.0, -0.005, 0.012);
    float r = length(p - C);
    float rho = max(length(p.xy - C.xy), 0.004);
    float phi = atan(p.x - C.x, p.y - C.y);
    float ringS = 0.017, raysN = 16.0;
    float fr = fract(r / ringS), fa = fract(phi / 6.2831853 * raysN);
    float dr = min(fr, 1.0 - fr) * ringS, da = min(fa, 1.0 - fa) * 6.2831853 / raysN * rho;
    float wR = fwidth(r) * 0.9 + 0.00045, wA = fwidth(phi) * rho * 0.9 + 0.00045;
    float line = max(1.0 - smoothstep(0.0, wR, dr), 1.0 - smoothstep(0.0, wA, da));
    line *= 1.0 - blueM;                                       // lines on the red only
    sLine = line;
    diffuseColor.rgb = mix(col, col * 0.1, line * 0.92);
  }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(0.52, 0.28, sLine);');
  };
  m.customProgramCacheKey = () => 'suit-hand-2';
  return m;
}

// ------------------------------------------------------------------------------------------- the hand ----
export function makeSuitHand(side = 1, { red = 0xc8161d, blue = 0x1b2a6b } = {}) {
  const k = side > 0 ? 'R' : 'L';
  if (!built[k]) built[k] = build(side);
  const B = built[k];
  const group = new THREE.Group(); group.name = 'suitHand';
  const rig = new THREE.Group();   // rest world space -> hand frame
  rig.matrixAutoUpdate = false; rig.matrix.copy(B.Ri);
  group.add(rig);
  // the hand's own skeleton (rest transforms copied from the body); the root bone sits at its rest world transform
  const bones = B.rest.map(r => { const b = new THREE.Bone(); b.name = r.name; b.position.copy(r.pos); b.quaternion.copy(r.quat); b.scale.copy(r.scale); return b; });
  B.rest.forEach((r, i) => { if (r.parent >= 0) bones[r.parent].add(bones[i]); });
  B.rest[0].world.decompose(bones[0].position, bones[0].quaternion, bones[0].scale);
  rig.add(bones[0]);
  const inv = B.rest.map(r => r.world.clone().invert());
  const mesh = new THREE.SkinnedMesh(B.geo, suitMaterial(red, blue, B.wristZ, B.Ri));
  mesh.frustumCulled = false;
  rig.add(mesh);
  mesh.bind(new THREE.Skeleton(bones, inv), new THREE.Matrix4());
  // web-shooter: a small metal unit on the inside of the wrist, nozzle toward the palm
  const ws = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0xb9bec5, roughness: 0.3, metalness: 0.85 });
  ws.add(new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.008, 0.034), metal));
  const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0045, 0.012, 8), metal); noz.rotation.x = Math.PI / 2; noz.position.set(0, -0.002, -0.021); ws.add(noz);
  ws.position.set(0, -0.03, B.wristZ + 0.026);
  group.add(ws);
  // finger bones + their rest rotations, for the procedural poses
  const F = {};
  for (const f of FINGERS) F[f] = [1, 2, 3].map(i => bones.find(b => b.name === `DEF-${f === 'thumb' ? 'thumb' : 'f_' + f}0${i}${k}`)).map(b => b && { b, q: b.quaternion.clone() });
  const cur = { fist: 0, web: 0 }, eu = new THREE.Euler(), tq = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0);
  const sgn = side > 0 ? 1 : -1;
  function apply() {
    const ww = cur.web, wf = cur.fist * (1 - ww), wo = 1 - wf - ww;
    for (const f of FINGERS) {
      const O = POSES.open[f], Fi = POSES.fist[f], Wb = POSES.web[f];
      F[f].forEach((e, j) => {
        if (!e) return;
        e.b.quaternion.copy(e.q);
        if (f === 'thumb' && j === 0) {
          const a = [0, 1, 2].map(c => O[0][c] * wo + Fi[0][c] * wf + Wb[0][c] * ww);
          e.b.quaternion.multiply(tq.setFromEuler(eu.set(a[0], a[1] * sgn, a[2] * sgn)));
        } else e.b.quaternion.multiply(tq.setFromAxisAngle(X, O[j] * wo + Fi[j] * wf + Wb[j] * ww));
      });
    }
  }
  apply();
  group.userData.setPose = (dt, { fist = 0, web = 0 } = {}) => {
    const k2 = dt > 0 ? 1 - Math.exp(-dt * 18) : 1;
    cur.fist += (fist - cur.fist) * k2; cur.web += (web - cur.web) * k2;
    apply();
  };
  group.userData.tris = B.tris;
  return group;
}
