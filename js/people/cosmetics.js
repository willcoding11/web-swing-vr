// Hats (procedural low-poly meshes) and the per-machine kill counter that unlocks cosmetics.
// The list of colours/hats/effects and their kill costs lives in shared/cosmetics.js.
import * as THREE from 'three';
// spidey-vr copy of the Private Multiplayer Shooter's client/src/cosmetics.js (hats + face pieces only;
// the shooter's saved-look helpers are removed). people.js bakes these rigid pieces into the merged person mesh.

// ---- local copy of the host's profile (server/profiles.js is the source of truth) ----

// ---- hats ----
// Built around the top of the head: origin = crown of the head, +Y up, facing -Z (the character's front).
// Sizes are for a head of radius ~0.13 m; attachHat scales them to the real head.
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.55, ...extra });
const mesh = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; return o; };

const BUILD = {
  cap(g) {
    const m = mat('#2f62e8'), d = mat('#1f45ad'), b = mat('#f1efe9');
    const dome = mesh(new THREE.SphereGeometry(0.15, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, -0.07, 0);
    dome.scale.set(1, 0.85, 1.05);
    // the peak: a half disc sticking well out of the front, tipped down a little
    const brim = mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.016, 14, 1, false, Math.PI / 2, Math.PI), d, 0, -0.07, -0.1);
    brim.scale.set(1, 1, 1.25); brim.rotation.x = -0.14;
    const band = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.025, 14, 1, true), d, 0, -0.06, 0);
    band.material.side = THREE.DoubleSide; band.userData.band = { r0: 0.15, pad: 0.012 };
    g.add(dome, brim, band, mesh(new THREE.SphereGeometry(0.018, 6, 4), b, 0, 0.06, 0));
  },
  beret(g) {
    const m = mat('#2b2f3a', { roughness: 0.85 });
    const top = mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.05, 14), m, 0.03, -0.02, 0);
    top.rotation.z = -0.22;
    const band = mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.03, 14, 1, true), mat('#1c1f27'), 0, -0.06, 0);
    band.material.side = THREE.DoubleSide; band.userData.band = { r0: 0.145, pad: 0.01 };
    g.add(top, band, mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.03, 5), m, 0.03, 0.015, 0));
  },
  bucket(g) {
    const m = mat('#d8c9a0', { roughness: 0.9 }), d = mat('#b3a47c', { roughness: 0.9 });
    g.add(mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.12, 12), m, 0, -0.005, 0));
    const brim = mesh(new THREE.CylinderGeometry(0.17, 0.235, 0.05, 14, 1, true), d, 0, -0.085, 0);
    brim.material.side = THREE.DoubleSide;
    g.add(brim, mesh(new THREE.CylinderGeometry(0.151, 0.151, 0.025, 12), d, 0, -0.05, 0));
  },
  hardhat(g) {
    const m = mat('#ffc21a', { roughness: 0.4 }), d = mat('#e0a50c', { roughness: 0.4 });
    const dome = mesh(new THREE.SphereGeometry(0.155, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, -0.06, 0);
    dome.scale.y = 0.95;
    const rim = mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.014, 16), m, 0, -0.06, -0.02);
    rim.scale.set(1, 1, 1.12);
    g.add(dome, rim, mesh(new THREE.BoxGeometry(0.03, 0.02, 0.29), d, 0, 0.085, 0));
  },
  helmet(g) {   // army helmet with a scrim band
    const m = mat('#58603f', { roughness: 0.8 }), band = mat('#2d3122', { roughness: 0.9 });
    const dome = mesh(new THREE.SphereGeometry(0.17, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, -0.085, 0);
    dome.scale.set(1, 0.9, 1.08);
    const lip = mesh(new THREE.CylinderGeometry(0.175, 0.19, 0.03, 14, 1, true), m, 0, -0.095, 0);
    lip.material.side = THREE.DoubleSide; lip.scale.z = 1.08;
    const strap = mesh(new THREE.CylinderGeometry(0.172, 0.172, 0.02, 14, 1, true), band, 0, -0.035, 0);
    strap.material.side = THREE.DoubleSide; strap.scale.z = 1.08;
    g.add(dome, lip, strap);
  },
  headphones(g) {
    const m = mat('#1d1f25', { roughness: 0.4 }), cup = mat('#e8463c', { roughness: 0.35 });
    const arc = mesh(new THREE.TorusGeometry(0.16, 0.014, 6, 16, Math.PI), m, 0, -0.1, 0);
    g.add(arc);
    for (const s of [1, -1]) {
      const c = mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 12), cup, s * 0.165, -0.13, 0);
      c.rotation.z = Math.PI / 2;
      g.add(c, mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.045, 10), m, s * 0.17, -0.13, 0).rotateZ(Math.PI / 2));
    }
  },
  chef(g) {
    const w = mat('#f6f5f0', { roughness: 0.9 });
    g.add(mesh(new THREE.CylinderGeometry(0.135, 0.13, 0.12, 14), w, 0, 0.0, 0));
    for (const [x, z] of [[0, 0], [0.07, 0.04], [-0.07, 0.04], [0.05, -0.06], [-0.05, -0.06]]) g.add(mesh(new THREE.IcosahedronGeometry(0.085, 1), w, x, 0.11, z));
  },
  wizard(g) {
    const m = mat('#3a2f8a', { roughness: 0.7 }), star = mat('#ffd23a', { emissive: '#ffb000', emissiveIntensity: 0.4 });
    const brim = mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.016, 16), m, 0, -0.04, 0);
    const cone = mesh(new THREE.ConeGeometry(0.14, 0.42, 12), m, 0.02, 0.16, 0.02);
    cone.rotation.x = 0.18; cone.rotation.z = -0.1;
    g.add(brim, cone);
    for (const [x, y, z] of [[0.08, 0.05, -0.1], [-0.06, 0.15, -0.07], [0.03, 0.26, -0.03]]) g.add(mesh(new THREE.OctahedronGeometry(0.022, 0), star, x, y, z));
  },
  propeller(g) {
    const cols = ['#ff3b3b', '#ffe02e', '#2ee6ff', '#3dff6e'].map(c => mat(c));
    for (let i = 0; i < 4; i++) {
      const q = mesh(new THREE.SphereGeometry(0.15, 6, 6, (i * Math.PI) / 2, Math.PI / 2, 0, Math.PI / 2), cols[i], 0, -0.07, 0);
      q.scale.y = 0.95; g.add(q);
    }
    g.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 5), mat('#333'), 0, 0.1, 0));
    const p = mesh(new THREE.BoxGeometry(0.3, 0.006, 0.04), mat('#ff3b3b'), 0, 0.13, 0);
    p.rotation.y = 0.5; p.userData.spin = true;
    g.add(p);
  },
  halo(g) {
    const h = mesh(new THREE.TorusGeometry(0.12, 0.016, 6, 20), mat('#ffe58a', { emissive: '#ffd23a', emissiveIntensity: 0.9, metalness: 0.3 }), 0, 0.09, 0);
    h.rotation.x = Math.PI / 2 - 0.15;
    g.add(h);
  },
  bunny(g) {
    const w = mat('#f6f2ee', { roughness: 0.8 }), p = mat('#ff9fc8', { roughness: 0.8 });
    const band = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.025, 14, 1, true), mat('#1d1f25'), 0, -0.04, 0);
    band.material.side = THREE.DoubleSide; band.userData.band = { r0: 0.15, pad: 0.008 };
    g.add(band);
    for (const s of [1, -1]) {
      const e = mesh(new THREE.CapsuleGeometry(0.035, 0.2, 3, 8), w, s * 0.055, 0.04, 0.01);
      e.scale.z = 0.45; e.rotation.z = -s * 0.18;
      const i = mesh(new THREE.CapsuleGeometry(0.02, 0.15, 3, 6), p, s * 0.056, 0.03, -0.008);
      i.scale.z = 0.3; i.rotation.z = -s * 0.18;
      if (s < 0) { e.rotation.x = -0.5; i.rotation.x = -0.5; e.position.z += 0.05; i.position.z += 0.04; e.position.y -= 0.02; i.position.y -= 0.02; }
      g.add(e, i);
    }
  },
  beanie(g) {
    const m = mat('#e8463c'), f = mat('#c23129'), w = mat('#f1efe9');
    const dome = mesh(new THREE.SphereGeometry(0.145, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, -0.06, 0);
    dome.scale.y = 1.15;
    const fold = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 14), f, 0, -0.045, 0);
    g.add(dome, fold, mesh(new THREE.IcosahedronGeometry(0.045, 0), w, 0, 0.12, 0));
  },
  headband(g) {
    const m = mat('#ff3b3b'), k = mat('#ff3b3b');
    const band = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.045, 20, 1, true), m, 0, -0.07, 0);
    band.material.side = THREE.DoubleSide;
    band.userData.band = { r0: 0.15, pad: 0.013 };          // fitted to the head by fitBands
    // two loose ends tied at the back
    const t1 = mesh(new THREE.BoxGeometry(0.03, 0.1, 0.012), k, 0.025, -0.11, 0.155); t1.rotation.z = 0.35;
    const t2 = mesh(new THREE.BoxGeometry(0.03, 0.1, 0.012), k, -0.025, -0.11, 0.155); t2.rotation.z = -0.35;
    t1.userData.tie = t2.userData.tie = true;
    g.add(band, t1, t2);
  },
  cowboy(g) {
    const m = mat('#9a6634'), band = mat('#3b2616');
    const brim = mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.018, 16), m, 0, -0.035, 0);
    brim.scale.z = 0.85;
    const crown = mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.15, 10), m, 0, 0.04, 0);
    const dent = mesh(new THREE.BoxGeometry(0.03, 0.03, 0.2), band, 0, 0.115, 0);
    g.add(brim, crown, mesh(new THREE.CylinderGeometry(0.141, 0.142, 0.03, 10), band, 0, -0.015, 0), dent);
  },
  party(g) {
    const stripes = [mat('#ff4fc8'), mat('#ffe02e'), mat('#2ee6ff')];
    for (let i = 0; i < 3; i++) {
      const r0 = 0.11 * (1 - i / 3), r1 = 0.11 * (1 - (i + 1) / 3);
      g.add(mesh(new THREE.CylinderGeometry(r1, r0, 0.09, 10), stripes[i], 0, -0.02 + 0.09 * i + 0.045, 0));
    }
    g.add(mesh(new THREE.IcosahedronGeometry(0.035, 0), mat('#f1efe9'), 0, 0.27, 0));
    g.rotation.z = 0.15;
  },
  tophat(g) {
    const m = mat('#1d1d22', { roughness: 0.35 }), band = mat('#b01e2e');
    g.add(
      mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.015, 16), m, 0, -0.035, 0),
      mesh(new THREE.CylinderGeometry(0.125, 0.12, 0.24, 14), m, 0, 0.09, 0),
      mesh(new THREE.CylinderGeometry(0.123, 0.123, 0.04, 14), band, 0, -0.005, 0),
    );
  },
  viking(g) {
    const m = mat('#9ea4ad', { metalness: 0.6, roughness: 0.35 }), horn = mat('#f2e4c4'), rim = mat('#c9a13b', { metalness: 0.5 });
    const dome = mesh(new THREE.SphereGeometry(0.155, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, -0.07, 0);
    g.add(dome, mesh(new THREE.CylinderGeometry(0.158, 0.158, 0.035, 14), rim, 0, -0.065, 0));
    for (const s of [1, -1]) {
      const h = mesh(new THREE.ConeGeometry(0.045, 0.2, 7), horn, s * 0.17, 0.02, 0);
      h.rotation.z = -s * 1.0;
      const tip = mesh(new THREE.ConeGeometry(0.03, 0.1, 6), horn, s * 0.25, 0.13, 0);
      tip.rotation.z = -s * 0.25;
      g.add(h, tip);
    }
  },
  crown(g) {
    const gold = mat('#ffc83a', { metalness: 0.7, roughness: 0.3, emissive: '#5a3a00', emissiveIntensity: 0.4 });
    const gems = [mat('#ff3b3b', { emissive: '#ff3b3b', emissiveIntensity: 0.4 }), mat('#3b6bff', { emissive: '#3b6bff', emissiveIntensity: 0.4 }), mat('#3dff6e', { emissive: '#3dff6e', emissiveIntensity: 0.4 })];
    const ring = mesh(new THREE.CylinderGeometry(0.135, 0.13, 0.06, 16, 1, true), gold, 0, -0.03, 0);
    ring.material.side = THREE.DoubleSide;
    g.add(ring);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, x = Math.sin(a) * 0.125, z = Math.cos(a) * 0.125;
      g.add(mesh(new THREE.ConeGeometry(0.035, 0.08, 4), gold, x, 0.035, z));
      g.add(mesh(new THREE.IcosahedronGeometry(0.018, 0), gems[i % 3], x * 1.06, -0.03, z * 1.06));
    }
  },
};

export function makeHat(id) {
  if (!BUILD[id]) return null;
  const g = new THREE.Group();
  g.name = 'hat';
  BUILD[id](g);
  return g;
}

// The head of a character in its rest pose, in its parent's space: skinned vertices above the head bone.
function headShape(model, headBone) {
  const ref = model.parent || model;
  ref.updateWorldMatrix(true, false);         // the root may have been placed since its last render
  ref.updateMatrixWorld(true);                // (SkinnedMesh refreshes its bindMatrixInverse here)
  const head = ref.worldToLocal(headBone.getWorldPosition(new THREE.Vector3()));
  const v = new THREE.Vector3(), pts = [];
  model.traverse(o => {
    if (!o.isSkinnedMesh) return;
    o.skeleton.update();                      // bone matrices are only filled on the first render
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      o.getVertexPosition(i, v);
      ref.worldToLocal(o.localToWorld(v));
      if (v.y > head.y && Math.abs(v.x - head.x) < 0.3) pts.push(v.clone());
    }
  });
  if (!pts.length) return null;
  const top = Math.max(...pts.map(p => p.y));
  return { ref, head, pts, top, hh: top - head.y };
}
// the head's outline (centre + half sizes) in a horizontal slice at height y
function slice(shape, y) {
  let band = [];
  for (let w = 0.04; band.length < 8 && w < 0.5; w *= 2) band = shape.pts.filter(p => Math.abs(p.y - y) < shape.hh * w);
  if (!band.length) band = shape.pts;
  const x0 = Math.min(...band.map(p => p.x)), x1 = Math.max(...band.map(p => p.x)), z0 = Math.min(...band.map(p => p.z)), z1 = Math.max(...band.map(p => p.z));
  return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, rx: (x1 - x0) / 2, rz: (z1 - z0) / 2, front: z0 };
}
// Bands round the head (straps, the headband, goggle lenses) are made as circles; this squashes
// each one to the head's real outline at its height (a Superhot head is narrow and deep).
// obj: the hat/face group (scale k, axes = the parent's), origin = its position in parent space.
function fitBands(obj, shape, k, origin) {
  let back = null;
  for (const c of obj.children) {
    const b = c.userData.band;
    if (!b) continue;
    const s = slice(shape, origin.y + c.position.y * k);
    c.position.x = (s.cx - origin.x) / k;
    c.position.z = (s.cz - origin.z) / k;
    c.scale.x = (s.rx + b.pad) / (k * b.r0);
    c.scale.z = (s.rz + b.pad) / (k * b.r0);
    back = c.position.z + (s.rz + b.pad) / k;
  }
  if (back !== null) for (const c of obj.children) if (c.userData.tie) c.position.z = back + 0.004;
}

// Puts a hat on a character model in its rest pose: finds the top of the head from the head bone
// and the mesh bounds, then parents the hat to the head bone (keeping its world placement) so it
// follows every animation. Head size: the mesh width around the head bone height.
export function attachHat(model, headBone, id) {
  const hat = makeHat(id);
  if (!hat || !headBone) return null;
  model.updateMatrixWorld(true);
  const head = headBone.getWorldPosition(new THREE.Vector3());
  const box = new THREE.Box3().setFromObject(model, true);
  const top = box.max.y, size = Math.max(0.08, top - head.y);  // crown height above the head bone
  const k = size / 0.27;                                           // hats are made for ~0.27 m bone-to-crown (world units)
  hat.scale.setScalar(k);
  hat.position.set(head.x, top - 0.01 * k, head.z);
  // face the character's front (model is turned 180 deg; front = parent -Z)
  const q = model.parent ? model.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
  hat.quaternion.copy(q);
  if (model.parent) model.parent.updateMatrixWorld(true);
  const shape = headShape(model, headBone);
  if (shape) fitBands(hat, shape, k, shape.ref.worldToLocal(hat.position.clone()));
  headBone.attach(hat);
  return hat;
}

export function disposeHat(hat) {
  if (!hat) return;
  hat.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  if (hat.parent) hat.parent.remove(hat);
}

// ---- face accessories (Atlas) ----
// Built in face space: origin = the front of the face at eye height, +Y up, -Z out of the face.
// Made for a head ~0.26 m wide and ~0.26 m deep (straps wrap round a centre at z +0.13);
// attachFace measures the real head and scales them.
const strap = (g, m, y, h = 0.02) => {
  const band = mesh(new THREE.CylinderGeometry(0.138, 0.138, h, 16, 1, true), m, 0, y, 0.13);
  band.material.side = THREE.DoubleSide;
  band.userData.band = { r0: 0.138, pad: 0.004 };
  g.add(band);
};
const FACE_BUILD = {
  sunglasses(g) {
    const frame = mat('#141418', { roughness: 0.3 }), lens = mat('#20232c', { roughness: 0.08, metalness: 0.6, emissive: '#2a3550', emissiveIntensity: 0.25 });
    for (const s of [1, -1]) {
      g.add(mesh(new THREE.BoxGeometry(0.078, 0.048, 0.012), lens, s * 0.046, 0, -0.016));
      g.add(mesh(new THREE.BoxGeometry(0.088, 0.01, 0.016), frame, s * 0.046, 0.026, -0.016));
      const arm = mesh(new THREE.BoxGeometry(0.008, 0.01, 0.15), frame, s * 0.093, 0.022, 0.06);
      arm.rotation.y = s * 0.12;
      g.add(arm);
    }
    g.add(mesh(new THREE.BoxGeometry(0.02, 0.008, 0.012), frame, 0, 0.012, -0.018));
  },
  mustache(g) {
    const m = mat('#3b2616', { roughness: 0.8 });
    for (const s of [1, -1]) {
      const a = mesh(new THREE.CapsuleGeometry(0.014, 0.045, 3, 6), m, s * 0.028, -0.072, -0.012);
      a.rotation.z = s * 1.25;
      const tip = mesh(new THREE.CapsuleGeometry(0.009, 0.022, 3, 6), m, s * 0.062, -0.062, -0.006);
      tip.rotation.z = s * 0.35;
      g.add(a, tip);
    }
  },
  googly(g) {
    const white = mat('#fbfbf6', { roughness: 0.3 }), black = mat('#111114', { roughness: 0.2 });
    for (const s of [1, -1]) {
      const eye = mesh(new THREE.SphereGeometry(0.032, 12, 8), white, s * 0.045, 0.004, -0.012);
      eye.scale.z = 0.55;
      // pupils sit low and a little off-centre, like they just rolled there
      g.add(eye, mesh(new THREE.SphereGeometry(0.016, 10, 6), black, s * 0.045 + 0.008 * s, -0.012, -0.03));
    }
  },
  bandana(g) {
    const m = mat('#b8322b', { roughness: 0.75 }), dot = mat('#f1efe9');
    strap(g, m, -0.085, 0.045);
    // the triangle hanging over the nose and mouth
    const flap = new THREE.BufferGeometry();
    flap.setAttribute('position', new THREE.Float32BufferAttribute([-0.12, -0.06, 0.0, 0.12, -0.06, 0.0, 0, -0.2, -0.035,
      0.12, -0.06, 0.0, -0.12, -0.06, 0.0, 0, -0.2, -0.035], 3));
    flap.computeVertexNormals();
    const f = mesh(flap, m, 0, 0, -0.02);
    f.material.side = THREE.DoubleSide;
    g.add(f);
    for (const [x, y] of [[-0.05, -0.085], [0.05, -0.085], [0, -0.12], [-0.025, -0.155], [0.025, -0.155], [0, -0.075]]) g.add(mesh(new THREE.SphereGeometry(0.007, 5, 3), dot, x, y, -0.03 - (y + 0.02) * -0.2));
  },
  clown(g) {
    g.add(mesh(new THREE.SphereGeometry(0.03, 12, 8), mat('#ff2a2a', { roughness: 0.25, emissive: '#ff2a2a', emissiveIntensity: 0.2 }), 0, -0.035, -0.035));
  },
  eyepatch(g) {
    const m = mat('#141418', { roughness: 0.6 });
    const patch = mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.012, 10), m, 0.046, 0.002, -0.015);
    patch.rotation.x = Math.PI / 2; patch.scale.z = 0.85;
    g.add(patch);
    const band = mesh(new THREE.CylinderGeometry(0.138, 0.138, 0.012, 16, 1, true), m, 0, 0.004, 0.13);
    band.rotation.z = -0.15; band.material.side = THREE.DoubleSide;
    band.userData.band = { r0: 0.138, pad: 0.003 };
    g.add(band);
  },
  monocle(g) {
    const gold = mat('#e2b13c', { metalness: 0.7, roughness: 0.3 });
    const ring = mesh(new THREE.TorusGeometry(0.032, 0.005, 6, 16), gold, -0.046, 0.003, -0.02);
    const glass = mesh(new THREE.CircleGeometry(0.03, 14), mat('#cfe6ff', { transparent: true, opacity: 0.35, roughness: 0.05 }), -0.046, 0.003, -0.021);
    glass.rotation.y = Math.PI;
    const chain = mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.14, 4), gold, -0.07, -0.06, -0.012);
    chain.rotation.z = -0.35;
    g.add(ring, glass, chain);
  },
  goggles(g) {
    const frame = mat('#2b2d33', { roughness: 0.5 }), lens = mat('#ff8a2a', { roughness: 0.06, metalness: 0.5, emissive: '#ff6a00', emissiveIntensity: 0.25 });
    const l = mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.062, 18, 1, true, Math.PI - 0.72, 1.44), lens, 0, 0.004, 0.115);
    l.material.side = THREE.DoubleSide;
    const f = mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.074, 18, 1, true, Math.PI - 0.78, 1.56), frame, 0, 0.004, 0.118);
    f.material.side = THREE.DoubleSide;
    l.userData.band = { r0: 0.14, pad: 0.012 };
    f.userData.band = { r0: 0.145, pad: 0.017 };
    g.add(l, f);
    strap(g, frame, 0.004, 0.034);
  },
  beard(g) {   // a full blocky beard round the jaw
    const m = mat('#5a3a22', { roughness: 0.9 });
    const chin = mesh(new THREE.IcosahedronGeometry(0.1, 1), m, 0, -0.1, 0.075);
    chin.scale.set(1.05, 0.85, 1.05);
    g.add(chin);
    for (const s of [1, -1]) { const st = mesh(new THREE.CapsuleGeometry(0.013, 0.04, 3, 6), m, s * 0.026, -0.074, 0.0); st.rotation.z = s * 1.3; g.add(st); }
  },
  nerd(g) {   // thick round glasses
    const frame = mat('#1b1b20', { roughness: 0.4 }), lens = mat('#dfefff', { transparent: true, opacity: 0.3, roughness: 0.05 });
    for (const s of [1, -1]) {
      const r = mesh(new THREE.TorusGeometry(0.034, 0.008, 6, 16), frame, s * 0.047, 0, -0.018);
      const l = mesh(new THREE.CircleGeometry(0.032, 14), lens, s * 0.047, 0, -0.019); l.rotation.y = Math.PI;
      const arm = mesh(new THREE.BoxGeometry(0.008, 0.01, 0.15), frame, s * 0.088, 0.012, 0.06); arm.rotation.y = s * 0.12;
      g.add(r, l, arm);
    }
    g.add(mesh(new THREE.BoxGeometry(0.03, 0.008, 0.01), frame, 0, 0.008, -0.02));
  },
  aviators(g) {   // gold frame, mirrored teardrop lenses
    const gold = mat('#d9b04a', { metalness: 0.7, roughness: 0.3 }), lens = mat('#4a7fb0', { metalness: 0.7, roughness: 0.08, emissive: '#2a5a90', emissiveIntensity: 0.25 });
    for (const s of [1, -1]) {
      const l = mesh(new THREE.CircleGeometry(0.038, 12), lens, s * 0.047, -0.008, -0.018);
      l.scale.set(1.05, 0.85, 1); l.rotation.y = Math.PI; l.material.side = THREE.DoubleSide;
      const arm = mesh(new THREE.BoxGeometry(0.006, 0.006, 0.15), gold, s * 0.09, 0.015, 0.06); arm.rotation.y = s * 0.12;
      g.add(l, arm, mesh(new THREE.BoxGeometry(0.075, 0.006, 0.006), gold, s * 0.047, 0.02, -0.02));
    }
    g.add(mesh(new THREE.BoxGeometry(0.03, 0.005, 0.006), gold, 0, 0.012, -0.02));
  },
  gasmask(g) {
    const m = mat('#3a3f36', { roughness: 0.8 }), d = mat('#23261f', { roughness: 0.7 }), glass = mat('#9fd0d8', { roughness: 0.05, metalness: 0.4, emissive: '#3a7a88', emissiveIntensity: 0.2 });
    const face = mesh(new THREE.IcosahedronGeometry(0.11, 1), m, 0, -0.06, 0.03); face.scale.set(1.05, 1.1, 0.6);
    g.add(face);
    for (const s of [1, -1]) { const e = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 12), glass, s * 0.046, 0, -0.025); e.rotation.x = Math.PI / 2; g.add(e); }
    const can = mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.06, 10), d, 0, -0.115, -0.05); can.rotation.x = Math.PI / 2 - 0.5;
    g.add(can);
    strap(g, d, -0.02, 0.025);
  },
  visor(g) {   // VR headset
    const m = mat('#eceef1', { roughness: 0.35 }), f = mat('#14161b', { roughness: 0.3, metalness: 0.4, emissive: '#2ee6ff', emissiveIntensity: 0.25 });
    g.add(mesh(new THREE.BoxGeometry(0.2, 0.085, 0.07), m, 0, 0.005, -0.02));
    g.add(mesh(new THREE.BoxGeometry(0.18, 0.06, 0.01), f, 0, 0.005, -0.057));
    strap(g, mat('#2b2d33'), 0.01, 0.03);
  },
  hockey(g) {   // goalie mask
    const m = mat('#efede6', { roughness: 0.5 }), d = mat('#b8322b');
    const shell = mesh(new THREE.SphereGeometry(0.15, 12, 8, Math.PI * 1.5 - 1.1, 2.2, 0.25, 2.2), m, 0, -0.03, 0.125);
    shell.material.side = THREE.DoubleSide; shell.scale.set(0.95, 1.05, 1);
    g.add(shell);
    for (const s of [1, -1]) g.add(mesh(new THREE.BoxGeometry(0.04, 0.016, 0.01), d, s * 0.047, 0.0, -0.032));
    for (const y of [-0.06, -0.08, -0.1]) g.add(mesh(new THREE.BoxGeometry(0.035, 0.006, 0.01), mat('#1b1b20'), 0, y, -0.035));
  },
  stars(g) {   // star-shaped party shades
    const pink = mat('#ff4fc8', { roughness: 0.3, emissive: '#ff4fc8', emissiveIntensity: 0.2 });
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.026 : 0.059; i ? shape.lineTo(Math.cos(a) * r, Math.sin(a) * r) : shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.01, bevelEnabled: false });
    for (const s of [1, -1]) {
      g.add(mesh(geo, pink, s * 0.056, 0.005, -0.026));
      const arm = mesh(new THREE.BoxGeometry(0.008, 0.008, 0.15), pink, s * 0.09, 0.015, 0.06); arm.rotation.y = s * 0.12; g.add(arm);
    }
  },
};

export function makeFace(id) {
  if (!FACE_BUILD[id]) return null;
  const g = new THREE.Group();
  g.name = 'face';
  FACE_BUILD[id](g);
  return g;
}

// Puts a face accessory on a character model in its rest pose and parents it to the head bone.
// Measures the head from the skinned vertices above the head bone: its front (eye band), width
// and height, so the pieces sit on the real face whatever the model.
// small pieces read from further away a bit bigger
const FACE_BOOST = { mustache: 1.3, monocle: 1.3, clown: 1.3 };
export function attachFace(model, headBone, id) {
  const face = makeFace(id);
  if (!face || !headBone) return null;
  const shape = headShape(model, headBone);
  if (!shape) return null;
  const { ref, head, hh } = shape;
  const eyeY = head.y + hh * 0.56;
  const s = slice(shape, eyeY);
  const k = Math.max(2 * s.rx, 2 * s.rz) / 0.27, kb = k * (FACE_BOOST[id] || 1);
  const origin = new THREE.Vector3(head.x, eyeY, s.front);
  face.scale.setScalar(kb);
  fitBands(face, shape, kb, origin);
  face.position.copy(ref.localToWorld(origin.clone()));
  face.quaternion.copy(ref.getWorldQuaternion(new THREE.Quaternion()));
  headBone.attach(face);
  return face;
}
