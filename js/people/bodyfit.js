// Body fitting for the clothes (models v2): the clothes in outfits.js were authored as cuts and lofts in the
// bind space of the old UAL mannequin (T-pose, hips near y 0, feet at -0.94, front +Z). The new bodies
// (Quaternius Universal Base Characters) have other proportions and another bind space, so every point is
// mapped between the two through matching landmarks (joint positions + body extents), piecewise-linearly:
//   y: sole, ankle, knee, crotch, hip joint, spine 1-3, neck, head, top of head
//   x: legs keep their width (shifted out to the hip joints), torso scales to the shoulder joints, arms map
//      shoulder -> elbow -> wrist -> fingertips (T-pose: the arms lie along +-X)
//   z: shifted so the pelvis lines up
// toOld(p) maps a new-body point into the authoring space (where the cuts are tested), toNew(p) maps an
// authored point (hood rings, skirt cones, soles) onto the new body.
import * as THREE from 'three';

// bone name (three.js strips the dots) -> landmark
const B = {
  ankle: 'DEF-footL', knee: 'DEF-shinL', hipJ: 'DEF-thighL', pelvis: 'DEF-hips', sp1: 'DEF-spine001', sp2: 'DEF-spine002', sp3: 'DEF-spine003',
  neck: 'DEF-neck', head: 'DEF-head', shoulder: 'DEF-upper_armL', elbow: 'DEF-forearmL', wrist: 'DEF-handL',
};

// landmarks of a skinned mesh in its bind space (positions.applyMatrix4(bindMatrix), the space outfits.js works in)
export function landmarks(mesh) {
  const sk = mesh.skeleton, m = new THREE.Matrix4(), v = new THREE.Vector3();
  const at = (name) => {
    const i = sk.bones.findIndex(b => b.name === name);
    if (i < 0) throw new Error('bodyfit: no bone ' + name);
    return v.setFromMatrixPosition(m.copy(sk.boneInverses[i]).invert()).clone();
  };
  const L = {};
  for (const [k, n] of Object.entries(B)) L[k] = at(n);
  const pos = mesh.geometry.attributes.position;
  let minY = Infinity, maxY = -Infinity, maxX = 0, crotch = Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix);
    minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y); maxX = Math.max(maxX, Math.abs(v.x));
    // crotch: lowest body point on the centre line above the knees
    if (Math.abs(v.x) < 0.012 && v.y > L.knee.y && v.y < L.hipJ.y) crotch = Math.min(crotch, v.y);
  }
  const r = (x) => Math.round(x * 1e4) / 1e4;
  return {
    y: [minY, L.ankle.y, L.knee.y, crotch, L.hipJ.y, L.sp1.y, L.sp2.y, L.sp3.y, L.neck.y, L.head.y, maxY].map(r),
    arm: [Math.abs(L.shoulder.x), Math.abs(L.elbow.x), Math.abs(L.wrist.x), maxX].map(r),
    legX: r(Math.abs(L.hipJ.x)), z: r(L.pelvis.z),
  };
}

// The old mannequin's landmarks (measured once from the old hero.glb with landmarks(), tools/char/measure_old.js)
export const MANNEQUIN = { y: [-0.9404, -0.8343, -0.394, -0.0735, 0.0178, 0.1396, 0.2662, 0.4114, 0.5891, 0.6726, 0.9404], arm: [0.1974, 0.4796, 0.76, 1], legX: 0.0915, z: -0.0728 };

// piecewise-linear map through matching knots a -> b (extrapolates the end segments)
function pl(a, b, x) {
  let i = 0;
  while (i < a.length - 2 && x > a[i + 1]) i++;
  const t = (x - a[i]) / (a[i + 1] - a[i] || 1);
  return b[i] + (b[i + 1] - b[i]) * t;
}
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

export function makeWarp(oldL, newL) {
  // x at old-space height yo, from landmarks A to landmarks Bm (A = source, Bm = destination)
  const mapX = (x, yo, A, Bm, Lo) => {
    const ax = Math.abs(x), s = Math.sign(x);
    // legs: scale inside the hip joints, shift outside (keeps the leg width)
    const leg = ax < A.legX ? ax * (Bm.legX / A.legX) : ax - A.legX + Bm.legX;
    // torso + arms: torso scales to the shoulder joint, arms map joint to joint
    const top = pl([0, ...A.arm], [0, ...Bm.arm], ax);
    const w = smooth(Lo.y[3], Lo.y[5], yo);          // hip joint -> spine 1: legs -> torso rule
    return s * (leg * (1 - w) + top * w);
  };
  return {
    toOld(p, out = [0, 0, 0]) {
      const yo = pl(newL.y, oldL.y, p[1]);
      out[0] = mapX(p[0], yo, newL, oldL, oldL); out[1] = yo; out[2] = p[2] - newL.z + oldL.z;
      return out;
    },
    toNew(p, out = [0, 0, 0]) {
      const yo = p[1];
      out[0] = mapX(p[0], yo, oldL, newL, oldL); out[1] = pl(oldL.y, newL.y, yo); out[2] = p[2] - oldL.z + newL.z;
      return out;
    },
    // scale of the vertical map around old-space height y (for sizes of lofted parts)
    scaleY(y) { return (pl(oldL.y, newL.y, y + 0.01) - pl(oldL.y, newL.y, y - 0.01)) / 0.02; },
  };
}
