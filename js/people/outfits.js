// spidey-vr copy of the Private Multiplayer Shooter's client/src/outfits.js (same author / project owner).
// Changes: colours go through ctx.col() (per-item palette remap, see buildOutfit), the builders + helpers are
// exported so js/people/items.js can add the NYC items (police uniform, ski mask, hoodie-up, gloves ...),
// and buildOutfit() returns geometries instead of attaching meshes (people.js merges them per variant).
// Clothes for the third-person figure (Atlas; models v2 2026-12): coats, pants and shoes as separate skinned
// meshes on the figure's own skeleton. The items below are authored in the old mannequin's bind space; bodyfit.js
// maps them onto the real body (Universal Base Characters), so the same recipes fit the male and female body.
// Covered body triangles are hidden (no skin poking through, fewer triangles), and when no top / no pants are
// picked the figure wears a plain base layer in the player colour (team colour stays readable).
// Every piece is cut out of the body itself in its bind pose (a T-pose: arms along
// +-X, hips at y 0, feet at -0.94, front +Z) with straight cuts (hems at joint lines, cuffs, panels) and
// pushed out along the body's smoothed normals, so it hugs the body and bends with it; open edges get a
// rim face down to the body, so hems read as cloth thickness. Raised panels (pockets, lapels, ties,
// stripes, quilting) are the same cut-outs pushed out a little further. Loose parts (hood, skirts,
// soles, flippers, wheels) are lofted meshes skinned like the nearest body vertex (or blended hips ->
// thighs for skirts).
//   attachOutfit(model, { coat, pants, shoes }, color) -> { dispose() }
//   paintedMaterial(k, emissive, roughness, flat): the vertex-coloured material (clothes, first-person sleeves)
// Item ids / names / kill prices live in shared/cosmetics.js; the builders are ITEMS below.
import * as THREE from 'three';
import { landmarks, makeWarp, MANNEQUIN } from './bodyfit.js';

// ---------------------------------------------------------------- body data (bind pose, cached) ----
const bodies = new Map();
function bodyData(src, g, boneIx) {
  const key = g.uuid;
  if (bodies.has(key)) return bodies.get(key);
  const pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const n = pos.count, P = new Float32Array(n * 3), Q = new Float32Array(n * 3), v = new THREE.Vector3();
  const W = makeWarp(MANNEQUIN, landmarks(src)), q = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(src.bindMatrix).toArray(P, i * 3);
    W.toOld([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], q); Q.set(q, i * 3);
  }
  const remap = src.skeleton.bones.map(b => boneIx(b.name));
  const S = [];
  for (let i = 0; i < n; i++) {
    const s = [];
    for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > 0) s.push([remap[si.getComponent(i, k)], w]); }
    S.push(s);
  }
  const idx = g.index ? Array.from(g.index.array) : [...Array(n).keys()];
  // smoothed normals over welded positions (the mesh is faceted: split vertices share a position)
  const wk = (i) => `${Math.round(P[i * 3] * 1e4)},${Math.round(P[i * 3 + 1] * 1e4)},${Math.round(P[i * 3 + 2] * 1e4)}`;
  const acc = new Map();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < idx.length; t += 3) {
    a.fromArray(P, idx[t] * 3); b.fromArray(P, idx[t + 1] * 3); c.fromArray(P, idx[t + 2] * 3);
    const fn = b.clone().sub(a).cross(c.clone().sub(a));
    for (let k = 0; k < 3; k++) { const kk = wk(idx[t + k]); if (!acc.has(kk)) acc.set(kk, new THREE.Vector3()); acc.get(kk).add(fn); }
  }
  const N = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) acc.get(wk(i)).clone().normalize().toArray(N, i * 3);
  const { PS, NS } = drape(P, N, idx, n, wk);
  const res = { P, Q, N, PS, NS, S, idx, n, W };
  bodies.set(key, res);
  return res;
}

// The surface the cloth hangs on: the body with its muscle detail smoothed away (Taubin smoothing over the
// welded mesh, no shrinking), so garments drape over the shape instead of shrink-wrapping every muscle.
function drape(P, N, idx, n, wk, iters = 24) {
  const ids = new Map(), of = new Int32Array(n);
  for (let i = 0; i < n; i++) { const k = wk(i); if (!ids.has(k)) ids.set(k, ids.size); of[i] = ids.get(k); }
  const m = ids.size, X = new Float32Array(m * 3), nb = Array.from({ length: m }, () => new Set());
  for (let i = 0; i < n; i++) X.set(P.subarray(i * 3, i * 3 + 3), of[i] * 3);
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = of[idx[t + k]], b = of[idx[t + (k + 1) % 3]];
    if (a !== b) { nb[a].add(b); nb[b].add(a); }
  }
  const NB = nb.map(s => [...s]), T = new Float32Array(m * 3);
  const pass = (f) => {
    for (let i = 0; i < m; i++) {
      const L = NB[i]; if (!L.length) { T.set(X.subarray(i * 3, i * 3 + 3), i * 3); continue; }
      let x = 0, y = 0, z = 0;
      for (const j of L) { x += X[j * 3]; y += X[j * 3 + 1]; z += X[j * 3 + 2]; }
      const c = 1 / L.length;
      T[i * 3] = X[i * 3] + f * (x * c - X[i * 3]); T[i * 3 + 1] = X[i * 3 + 1] + f * (y * c - X[i * 3 + 1]); T[i * 3 + 2] = X[i * 3 + 2] + f * (z * c - X[i * 3 + 2]);
    }
    X.set(T);
  };
  for (let it = 0; it < iters; it++) { pass(0.5); pass(-0.53); }
  // keep only the smoothing's movement along the body normal: sliding along the surface would bend straight hems
  const PS = new Float32Array(n * 3), NS = new Float32Array(n * 3), acc = new Float32Array(m * 3);
  for (let i = 0; i < n; i++) {
    const o = of[i] * 3, k = i * 3;
    const d = (X[o] - P[k]) * N[k] + (X[o + 1] - P[k + 1]) * N[k + 1] + (X[o + 2] - P[k + 2]) * N[k + 2];
    PS[k] = P[k] + N[k] * d; PS[k + 1] = P[k + 1] + N[k + 1] * d; PS[k + 2] = P[k + 2] + N[k + 2] * d;
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < idx.length; t += 3) {
    a.fromArray(PS, idx[t] * 3); b.fromArray(PS, idx[t + 1] * 3); c.fromArray(PS, idx[t + 2] * 3);
    const fn = b.sub(a).cross(c.sub(a));
    for (let k = 0; k < 3; k++) { const o = of[idx[t + k]] * 3; acc[o] += fn.x; acc[o + 1] += fn.y; acc[o + 2] += fn.z; }
  }
  for (let i = 0; i < n; i++) { a.fromArray(acc, of[i] * 3).normalize().toArray(NS, i * 3); }
  return { PS, NS };
}

// ---------------------------------------------------------------- cuts (keep where f(p) <= 0) ----
const above = (y) => (p) => y - p[1];
const below = (y) => (p) => p[1] - y;
const band = (y0, y1) => [above(y0), below(y1)];
const axIn = (x) => (p) => Math.abs(p[0]) - x;            // |x| <= x
const axOut = (x) => (p) => x - Math.abs(p[0]);           // |x| >= x
const front = (z = 0) => (p) => z - p[2];
const back = (z = 0) => (p) => p[2] - z;
const zIn = (z0, z1) => [(p) => z0 - p[2], (p) => p[2] - z1];
// the neck line: flat across the neck, rising steeply past it so it never touches the arms
const neckCut = (y) => (p) => p[1] - (y + Math.max(0, Math.abs(p[0]) - 0.11) * 6);
// 3D box: [x0, x1] on |x| (both sides) unless mirror === false
const boxCut = ([x0, x1], [y0, y1], [z0, z1], mirror = true) => [
  ...(mirror ? [axOut(x0), axIn(x1)] : [(p) => x0 - p[0], (p) => p[0] - x1]), above(y0), below(y1), ...zIn(z0, z1)];
// convex polygon in the (x, y) front plane, mirrored or not
function poly(pts, mirror = false) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const [a, b] = [pts[i], pts[(i + 1) % pts.length]]; area += a[0] * b[1] - b[0] * a[1]; }
  const s = area > 0 ? 1 : -1;
  return pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length];
    return (p) => { const x = mirror ? Math.abs(p[0]) : p[0]; return -s * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (x - a[0])); };
  });
}

// ---------------------------------------------------------------- mesh builder ----
const fnrm = (a, b, c) => {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const x = u[1] * w[2] - u[2] * w[1], y = u[2] * w[0] - u[0] * w[2], z = u[0] * w[1] - u[1] * w[0], l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
class Out {
  constructor(color) { this.c = new THREE.Color(color); this.pos = []; this.nrm = []; this.col = []; this.si = []; this.sw = []; this.tint = []; }
  vert(p, s, k, n) {
    this.pos.push(p[0], p[1], p[2]); this.nrm.push(n[0], n[1], n[2]); this.col.push(k.r, k.g, k.b); this.tint.push(k.tint || 0);
    const top = s.slice().sort((x, y) => y[1] - x[1]).slice(0, 4);
    const sum = top.reduce((a, x) => a + x[1], 0) || 1;
    for (let i = 0; i < 4; i++) { this.si.push(top[i] ? top[i][0] : 0); this.sw.push(top[i] ? top[i][1] / sum : 0); }
  }
  // smooth shading where the vertices carry the body's normals (shells), flat where they don't (rims, lofts)
  tri(a, b, c, k) {
    const f = a.n && b.n && c.n ? null : fnrm(a.p, b.p, c.p);
    this.vert(a.p, a.s, k, a.n || f); this.vert(b.p, b.s, k, b.n || f); this.vert(c.p, c.s, k, c.n || f);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('tint', new THREE.Float32BufferAttribute(this.tint, 1));   // 1 = colour is a shade of the per-person slot colour
    return g;
  }
}

const mixSkin = (a, b, t) => {
  const m = new Map();
  for (const [i, w] of a) m.set(i, (m.get(i) || 0) + w * (1 - t));
  for (const [i, w] of b) m.set(i, (m.get(i) || 0) + w * t);
  return [...m.entries()];
};
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function clipPoly(poly, f) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], fa = f(a.q), fb = f(b.q);
    if (fa <= 0) out.push(a);
    if ((fa <= 0) !== (fb <= 0)) { const t = fa / (fa - fb); out.push({ p: lerp3(a.p, b.p, t), q: lerp3(a.q, b.q, t), b: a.b && lerp3(a.b, b.b, t), n: lerp3(a.n, b.n, t), s: mixSkin(a.s, b.s, t) }); }
  }
  return out;
}

// A cut-out of the body pushed out by `off` along the normals, with rim faces on its open edges.
// ctx.bodies: [{ D, main }]; opts.main: only the main body mesh (raised panels: no doubled joint shells)
function shell(ctx, cuts, off, color, opts = {}) {
  if (ctx.lod && opts.main && !opts.lodKeep) return;   // spidey-vr: LOD1 drops the small raised panels
  // spidey-vr LOD1: thin garments are painted onto the body's triangles instead of being cut out as shells
  if (ctx.lod && off < 0.03 && ctx.paint) {
    const D = ctx.bodies[0].D, k = ctx.col(color), q = [0, 0, 0];
    for (let t = 0; t < D.idx.length; t += 3) {
      for (let a = 0; a < 3; a++) q[a] = (D.Q[D.idx[t] * 3 + a] + D.Q[D.idx[t + 1] * 3 + a] + D.Q[D.idx[t + 2] * 3 + a]) / 3;
      if (cuts.every(f => f(q) <= 0)) ctx.paint.set(t / 3, k);
    }
    return;
  }
  const out = ctx.out, k = ctx.col(color), rimK = k.clone().multiplyScalar(0.72);
  rimK.tint = k.tint;
  const edges = new Map();
  const ek = (p) => `${Math.round(p[0] * 2e4)},${Math.round(p[1] * 2e4)},${Math.round(p[2] * 2e4)}`;
  const push = (v) => ({ p: [v.p[0] + v.n[0] * off, v.p[1] + v.n[1] * off, v.p[2] + v.n[2] * off], n: v.n, s: v.s });
  // whole-garment pieces (not raised panels) hide the body triangles they fully cover
  const hide = !opts.main && off >= 0.01;
  for (const { D, main } of ctx.bodies) {
    if (opts.main && !main) continue;
    const V = (i) => ({ p: [D.PS[i * 3], D.PS[i * 3 + 1], D.PS[i * 3 + 2]], b: [D.P[i * 3], D.P[i * 3 + 1], D.P[i * 3 + 2]], q: [D.Q[i * 3], D.Q[i * 3 + 1], D.Q[i * 3 + 2]], n: [D.NS[i * 3], D.NS[i * 3 + 1], D.NS[i * 3 + 2]], s: D.S[i] });
    for (let t = 0; t < D.idx.length; t += 3) {
      let pl = [V(D.idx[t]), V(D.idx[t + 1]), V(D.idx[t + 2])];
      let drop = false;
      const need = [];
      for (const f of cuts) {
        const fs = pl.map(v => f(v.q));
        if (fs.every(x => x > 0)) { drop = true; break; }
        if (fs.some(x => x > 0)) need.push(f);
      }
      if (drop) continue;
      if (hide && main && !need.length) ctx.covered.add(t / 3);
      for (const f of need) { pl = clipPoly(pl, f); if (pl.length < 3) break; }
      if (pl.length < 3) continue;
      const pp = pl.map(push);
      for (let i = 1; i < pl.length - 1; i++) out.tri(pp[0], pp[i], pp[i + 1], k);
      for (let i = 0; i < pl.length; i++) {
        const a = pl[i], b = pl[(i + 1) % pl.length], ka = ek(a.p), kb = ek(b.p);
        if (ka === kb) continue;
        const key = ka < kb ? ka + '|' + kb : kb + '|' + ka;
        const e = edges.get(key);
        if (e) e.n++; else edges.set(key, { a, b, n: 1 });
      }
    }
  }
  // rims: a band from the shell edge down into the body
  // the rim goes from the cloth edge down to just under the real (undraped) body, so no skin shows at the hem
  const sink = (v) => { const d = Math.min(0, (v.b[0] - v.p[0]) * v.n[0] + (v.b[1] - v.p[1]) * v.n[1] + (v.b[2] - v.p[2]) * v.n[2]) - 0.006; return { p: [v.p[0] + v.n[0] * d, v.p[1] + v.n[1] * d, v.p[2] + v.n[2] * d], s: v.s }; };
  const bare = (v) => ({ p: v.p, s: v.s });   // rims are flat-shaded
  for (const { a, b, n } of edges.values()) {
    if (n !== 1) continue;
    const A = bare(push(a)), B = bare(push(b)), a2 = sink(a), b2 = sink(b);
    out.tri(A, B, b2, rimK); out.tri(A, b2, a2, rimK);
  }
}

// skin of the nearest main-body vertex, p in authoring space (side: only from that half of the body, for shoes)
function nearestSkin(ctx, p, side = 0) {
  const D = ctx.bodies[0].D;
  let best = 0, bd = Infinity;
  for (let i = 0; i < D.n; i++) {
    if (side && D.Q[i * 3] * side <= 0) continue;
    const dx = D.Q[i * 3] - p[0], dy = D.Q[i * 3 + 1] - p[1], dz = D.Q[i * 3 + 2] - p[2], d = dx * dx + dy * dy + dz * dz;
    if (d < bd) { bd = d; best = i; }
  }
  return D.S[best];
}
// rings of points (closed loops, same count) joined into a tube; caps optional. colorAt(i ring, j seg) -> colour
function loft(ctx, rings, color, { capStart = false, capEnd = false, skin = null, colorAt = null, skip = null } = {}) {
  const k = ctx.col(color);
  // rings are authored in the mannequin's space: placed onto the body through the warp
  const V = rings.map(r => r.map(p => ({ p: ctx.W.toNew(p), s: skin ? skin(p) : nearestSkin(ctx, p) })));
  const ck = (i, j) => (colorAt ? ctx.col(colorAt(i, j)) : k);
  for (let i = 0; i < V.length - 1; i++) for (let j = 0; j < V[i].length; j++) {
    if (skip && skip(j, V[i].length)) continue;
    const j2 = (j + 1) % V[i].length, kk = ck(i, j);
    ctx.out.tri(V[i][j], V[i + 1][j], V[i + 1][j2], kk); ctx.out.tri(V[i][j], V[i + 1][j2], V[i][j2], kk);
  }
  const cap = (R, ring, flip) => {
    const c = ring.reduce((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length, a[2] + p[2] / ring.length], [0, 0, 0]);
    const C = { p: ctx.W.toNew(c), s: skin ? skin(c) : nearestSkin(ctx, c) };
    for (let j = 0; j < R.length; j++) { const a = R[j], b = R[(j + 1) % R.length]; flip ? ctx.out.tri(C, b, a, k) : ctx.out.tri(C, a, b, k); }
  };
  if (capStart) cap(V[0], rings[0], true);
  if (capEnd) cap(V[V.length - 1], rings[rings.length - 1], false);
}
// a box as a 2-ring loft along z (seg rings), points mapped by warp(x, y, z) -> [x, y, z]
function block(ctx, [x0, x1], [y0, y1], [z0, z1], color, { seg = 1, warp = null, skin = null } = {}) {
  const rings = [];
  for (let i = 0; i <= seg; i++) {
    const z = z0 + (z1 - z0) * (i / seg);
    const r = [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
    rings.push(warp ? r.map(([x, y, zz]) => warp(x, y, zz, i / seg)) : r);
  }
  loft(ctx, rings, color, { capStart: true, capEnd: true, skin });
}
// a faceted blob: icosahedron (detail 1) scaled by r about c
function blob(ctx, c, r, color, rot = 0, side = 0) {
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position, k = ctx.col(color);
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const at = (i) => { const x = p.getX(i) * r[0], y = p.getY(i) * r[1], z = p.getZ(i) * r[2]; const q = [c[0] + x, c[1] + y * cs - z * sn, c[2] + y * sn + z * cs]; return { p: ctx.W.toNew(q), s: nearestSkin(ctx, q, side) }; };
  for (let i = 0; i < p.count; i += 3) ctx.out.tri(at(i), at(i + 1), at(i + 2), k);
  g.dispose();
}
// ellipse ring at height y round centre (cx, cz); rzF / rzB = front / back depth
function ring(y, rx, rzF, rzB, cz = 0, n = 16, cx = 0) {
  const r = [];
  for (let j = 0; j < n; j++) { const a = (j / n) * Math.PI * 2, cz2 = Math.cos(a); r.push([cx + Math.sin(a) * rx, y, cz + cz2 * (cz2 > 0 ? rzF : rzB)]); }
  return r;
}
// Skirts are rigid A-line cones on the hips bone (Rook R25 K7: no blend of hips/thigh weights survives a
// ~60 deg thigh swing). The hem is wide and deep enough that a running stride stays inside it.
function hipSkin(ctx) { const h = [[ctx.bone('DEF-hips'), 1]]; return () => h; }
// rings from the waist (y0, [rx, rzF, rzB]) flaring to the hem (y1, [rx, rzF, rzB]); steps rings, n segments
function aLine(y0, top, y1, hem, n = 18, steps = 4, cz = -0.015) {
  const rings = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps, e = u * u * 0.35 + u * 0.65;          // a slight bell: flares more toward the hem
    rings.push(ring(y0 + (y1 - y0) * u, top[0] + (hem[0] - top[0]) * e, top[1] + (hem[1] - top[1]) * e, top[2] + (hem[2] - top[2]) * e, cz, n));
  }
  return rings;
}
// the soles: a slab under each foot, from the bind-pose outline of the foot
function soles(ctx, color, { h = 0.03, drop = 0.012, grow = 0.012, toe = 0.02, heel = 0.015, seg = 4 } = {}) {
  for (const s of [1, -1]) {
    const F = ctx.foot(s);
    const xa = F.x0 - grow, xb = F.x1 + grow;
    block(ctx, [xa, xb], [F.y - drop, F.y + h - drop], [F.z0 - heel, F.z1 + toe], color, {
      seg, skin: (p) => nearestSkin(ctx, p, s), warp: (x, y, z, u) => {                                 // round the toe: taper the front
        const k = u > 0.7 ? 1 - (u - 0.7) * 0.9 : 1, cx = (xa + xb) / 2;
        return [cx + (x - cx) * k, y, z];
      },
    });
  }
}

// ---------------------------------------------------------------- the items ----
// coat hem / pants top etc. (bind pose): crotch -0.073, pelvis -0.05..0.05, neck 0.62, wrist ~0.68
const SLEEVE = 0.64, NECK = 0.625;
const torsoArms = (hem, sleeve = SLEEVE, neck = NECK) => [above(hem), axIn(sleeve), neckCut(neck)];
const ribs = (ctx, hem, color, off, { sleeve = SLEEVE, hemH = 0.05, cuffW = 0.04 } = {}) => {
  shell(ctx, [...band(hem, hem + hemH), axIn(0.3)], off, color);                 // hem band
  shell(ctx, [axOut(sleeve - cuffW), axIn(sleeve), above(0.3)], off, color);    // cuffs
};
const legs = (top, bottom) => [below(top), above(bottom)];
// open-front coat skirts with a back vent: no cloth either side of the front centre (j 0 faces +z) and
// on the back centre (the legs step through there instead of through the cloth)
const SLIT = (j, n) => j <= 1 || j >= n - 2 || j === n / 2 - 1 || j === n / 2;

const ITEMS = {
  // ======== base layer (no top / no pants / no shoes picked) ========
  base_top(ctx) {   // fitted long-sleeve top in the player colour, ribbed crew neck + cuffs
    const K = ctx.color.multiplyScalar(0.9), R = ctx.color.multiplyScalar(0.7);
    shell(ctx, torsoArms(0.0, SLEEVE, 0.61), 0.011, K);
    shell(ctx, [...band(0.585, 0.61), axIn(0.12)], 0.014, R);
    shell(ctx, [axOut(SLEEVE - 0.025), axIn(SLEEVE), above(0.3)], 0.014, R);
  },
  base_pants(ctx) {   // plain trousers: dark, tinted toward the player colour, with a belt
    const K = ctx.color.multiplyScalar(0.28).lerp(new THREE.Color('#30333a'), 0.55);
    shell(ctx, legs(0.08, -0.8), 0.012, K);
    shell(ctx, [...band(0.03, 0.075)], 0.017, '#24211e');
    shell(ctx, [...boxCut([-0.022, 0.022], [0.034, 0.071], [0.0, 0.3], false)], 0.021, '#9a9da3', { main: true });
  },
  base_shoes(ctx) {   // plain dark trainers, light sole
    shell(ctx, [below(-0.83)], 0.016, '#2c2e33');
    soles(ctx, '#e4e1da', { h: 0.02, drop: 0.008, grow: 0.005, toe: 0.01, heel: 0.006, seg: 6 });
  },
  // ======== coats ========
  hoodie(ctx) {
    const K = '#9ea3ab', D = '#7f858e', A = ctx.color.multiplyScalar(0.85);
    shell(ctx, torsoArms(0.02), 0.022, K);
    ribs(ctx, 0.02, A, 0.026);
    shell(ctx, poly([[-0.105, 0.06], [0.105, 0.06], [0.08, 0.19], [-0.08, 0.19]]).concat(front(0.0)), 0.034, K, { main: true });   // kangaroo pocket
    // the hood down: a cowl round the neck, deepest at the back, plus the hood hanging on the upper back
    loft(ctx, [ring(0.55, 0.15, 0.1, 0.17, -0.04), ring(0.6, 0.15, 0.105, 0.2, -0.04), ring(0.645, 0.125, 0.09, 0.19, -0.04), ring(0.68, 0.1, 0.075, 0.15, -0.04)], D);
    blob(ctx, [0, 0.5, -0.19], [0.12, 0.11, 0.045], K, 0.15);
    for (const x of [-0.035, 0.035]) shell(ctx, [...boxCut([x - 0.006, x + 0.006], [0.42, 0.6], [0.02, 0.3], false)], 0.03, A, { main: true });   // drawstrings
  },
  jacket(ctx) {   // bomber: stand collar, zip, ribbed hem + cuffs
    const K = '#56653d', R = '#2f322c', A = ctx.color.multiplyScalar(0.85);
    shell(ctx, torsoArms(0.02), 0.024, K);
    ribs(ctx, 0.02, A, 0.028);
    shell(ctx, [...band(0.6, 0.675), axIn(0.115)], 0.034, R);                       // stand collar
    shell(ctx, [...boxCut([-0.007, 0.007], [0.02, 0.62], [0.0, 0.3], false)], 0.029, '#c9ccd1', { main: true });   // zip
    shell(ctx, [...boxCut([0.24, 0.32], [0.55, 0.62], [-0.2, 0.1])], 0.03, A, { main: true });   // sleeve patch
  },
  puffer(ctx) {   // quilted: rolls across the body and round the sleeves, thick collar
    const K = '#3b3e45', D = '#2a2c31';
    shell(ctx, torsoArms(0.0), 0.04, D);
    // the chest roll in the player colour (team read from any side)
    for (let y = 0.0, i = 0; y < 0.6; y += 0.13, i++) shell(ctx, [...band(y + 0.012, y + 0.105), axIn(0.24), neckCut(NECK)], 0.058, i === 2 ? ctx.color.multiplyScalar(0.85) : K);
    for (const [a, b] of [[0.26, 0.36], [0.4, 0.5], [0.53, 0.62]]) shell(ctx, [axOut(a), axIn(b), above(0.3)], 0.058, K);
    shell(ctx, [...band(0.58, 0.69), axIn(0.12)], 0.06, D);
  },
  trench(ctx) {   // to the knees: skirt, belt, big collar
    const K = '#b8935e', D = '#8f6f43';
    shell(ctx, torsoArms(-0.06), 0.024, K);
    shell(ctx, [axOut(0.6), axIn(SLEEVE), above(0.3)], 0.03, D);                   // cuff straps
    shell(ctx, [...band(0.0, 0.05), axIn(0.3)], 0.031, ctx.color.multiplyScalar(0.7));   // belt
    shell(ctx, [...boxCut([-0.025, 0.025], [0.003, 0.047], [0.0, 0.3], false)], 0.036, '#c9a13b', { main: true });   // buckle
    const sk = hipSkin(ctx), sr = aLine(-0.02, [0.185, 0.115, 0.15], -0.36, [0.275, 0.27, 0.27]);
    loft(ctx, sr, K, { skin: sk, skip: SLIT });
    const hem = sr[sr.length - 1];
    loft(ctx, [hem, hem.map(([x, y, z]) => [x * 0.985, y - 0.012, z * 0.985])], D, { skin: sk, skip: SLIT });
    shell(ctx, [...band(0.58, 0.69), axIn(0.13)], 0.04, D);                          // collar
    for (const s of [1, -1]) shell(ctx, poly([[0.0, 0.3], [0.075, 0.62], [0.14, 0.58], [0.04, 0.27]].map(([x, y]) => [x * s, y])).concat(front(0.0)), 0.034, D, { main: true });   // lapels
  },
  suit(ctx) {   // jacket with lapels, white shirt V and a tie in the player colour
    const K = '#2b2e36', L = '#1f2127';
    shell(ctx, torsoArms(0.035), 0.026, K);
    shell(ctx, [axOut(0.62), axIn(0.655), above(0.3)], 0.028, '#efede6');           // shirt cuffs
    shell(ctx, poly([[-0.085, 0.63], [0.085, 0.63], [0.0, 0.27]]).concat(front(0.0)), 0.03, '#efede6', { main: true });
    shell(ctx, poly([[-0.02, 0.58], [0.02, 0.58], [0.032, 0.36], [0.0, 0.31], [-0.032, 0.36]]).concat(front(0.0)), 0.036, ctx.color, { main: true });
    shell(ctx, [...boxCut([-0.024, 0.024], [0.555, 0.605], [0.0, 0.3], false)], 0.038, ctx.color.clone().multiplyScalar(0.8), { main: true });
    for (const s of [1, -1]) shell(ctx, poly([[0.0, 0.27], [0.085, 0.63], [0.135, 0.6], [0.03, 0.24]].map(([x, y]) => [x * s, y])).concat(front(0.0)), 0.034, L, { main: true });
    for (const y of [0.1, 0.18]) shell(ctx, [...boxCut([-0.012, 0.012], [y, y + 0.022], [0.0, 0.3], false)], 0.031, '#0f1013', { main: true });   // buttons
    shell(ctx, poly([[0.085, 0.4], [0.145, 0.4], [0.14, 0.43], [0.115, 0.455], [0.09, 0.435]]).concat(front(0.0)), 0.034, ctx.color, { main: true });   // pocket square
  },
  tee(ctx) {   // white T-shirt, short sleeves, a stripe in the player colour
    const K = '#efede6';
    shell(ctx, torsoArms(0.02, 0.37, 0.6), 0.016, K);
    shell(ctx, poly([[0, 0.25], [0.085, 0.34], [0, 0.43], [-0.085, 0.34]]).concat(front(0.0)), 0.02, '#2b2d33', { main: true });
    shell(ctx, poly([[0, 0.272], [0.063, 0.34], [0, 0.408], [-0.063, 0.34]]).concat(front(0.0)), 0.024, ctx.color, { main: true });
    shell(ctx, [axOut(0.34), axIn(0.37), above(0.3)], 0.019, '#d8d5cc');
  },
  vest(ctx) {   // tactical plate carrier: armholes, shoulder straps, chest pouches
    const K = '#6e6b4d', D = '#57553c', S = '#3e3d2c';
    shell(ctx, [above(0.02), below(0.5), axIn(0.165)], 0.034, K);
    shell(ctx, [above(0.45), neckCut(0.66), axOut(0.06), axIn(0.125)], 0.034, D);      // straps over the shoulders
    for (const [a, b] of [[-0.14, -0.055], [-0.042, 0.042], [0.055, 0.14]]) {
      shell(ctx, [...boxCut([a, b], [0.04, 0.16], [0.0, 0.3], false)], 0.055, D, { main: true });
      shell(ctx, [...boxCut([a, b], [0.13, 0.16], [0.0, 0.3], false)], 0.059, ctx.color.multiplyScalar(0.8), { main: true });
    }
    shell(ctx, [...boxCut([0.03, 0.13], [0.3, 0.38], [0.0, 0.3])], 0.042, S, { main: true });   // name tapes
  },
  letterman(ctx) {   // navy body, cream sleeves, striped ribbing, a big letter patch
    const K = '#2c2d33', S = '#ece4cf', A = ctx.color.multiplyScalar(0.85);
    shell(ctx, [above(0.02), axIn(0.215), neckCut(NECK)], 0.024, K);
    shell(ctx, [axOut(0.215), axIn(SLEEVE), above(0.3)], 0.024, S);
    for (const [y0, k] of [[0.02, K], [0.045, A], [0.057, K]]) shell(ctx, [...band(y0, y0 + (k === A ? 0.012 : 0.025)), axIn(0.3)], 0.029, k);
    shell(ctx, [axOut(SLEEVE - 0.04), axIn(SLEEVE), above(0.3)], 0.029, K);
    shell(ctx, [axOut(SLEEVE - 0.028), axIn(SLEEVE - 0.016), above(0.3)], 0.031, A);
    shell(ctx, [...band(0.6, 0.67), axIn(0.115)], 0.032, K);
    shell(ctx, poly([[0.035, 0.29], [0.125, 0.29], [0.125, 0.45], [0.035, 0.45]]).concat(front(0.0)), 0.029, S, { main: true });
    shell(ctx, poly([[0.05, 0.305], [0.11, 0.305], [0.11, 0.435], [0.05, 0.435]]).concat(front(0.0)), 0.033, A, { main: true });
  },
  tracktop(ctx) {   // zip-up track jacket with white stripes down the sleeves
    const K = '#222328', W = '#f1efe9';
    shell(ctx, torsoArms(0.02), 0.022, K);
    ribs(ctx, 0.02, ctx.color.multiplyScalar(0.85), 0.026);
    shell(ctx, [...band(0.6, 0.675), axIn(0.115)], 0.032, K);
    shell(ctx, [...boxCut([-0.006, 0.006], [0.02, 0.62], [0.0, 0.3], false)], 0.027, '#c9ccd1', { main: true });
    for (const [z0, z1] of [[-0.12, -0.105], [-0.095, -0.08]]) shell(ctx, [axOut(0.2), axIn(SLEEVE - 0.04), above(0.55), ...zIn(z0, z1)], 0.03, W, { main: true });
    shell(ctx, [...boxCut([0.03, 0.06], [0.02, 0.62], [0.0, 0.3])], 0.026, ctx.color, { main: true });   // piping
  },
  labcoat(ctx) {   // long white coat, pockets, lapels
    const K = '#eef0f1', D = '#c9cdd1';
    shell(ctx, torsoArms(-0.06), 0.022, K);
    loft(ctx, aLine(-0.02, [0.18, 0.11, 0.15], -0.4, [0.28, 0.28, 0.28]), K, { skin: hipSkin(ctx), skip: SLIT });
    shell(ctx, [axOut(SLEEVE - 0.035), axIn(SLEEVE), above(0.3)], 0.026, ctx.color.multiplyScalar(0.85));
    for (const s of [1, -1]) shell(ctx, poly([[0.0, 0.32], [0.07, 0.62], [0.13, 0.58], [0.035, 0.29]].map(([x, y]) => [x * s, y])).concat(front(0.0)), 0.028, D, { main: true });
    shell(ctx, [...boxCut([0.055, 0.12], [0.3, 0.38], [0.0, 0.3], false)], 0.028, ctx.color.multiplyScalar(0.85), { main: true });   // chest pocket
    shell(ctx, [...boxCut([0.06, 0.07], [0.33, 0.41], [0.0, 0.3], false)], 0.032, '#2f62e8', { main: true });   // pen
  },
  // ======== pants ========
  jeans(ctx) {
    const K = '#3f4653', L = '#69717f';
    shell(ctx, legs(0.08, -0.8), 0.014, K);
    shell(ctx, legs(-0.74, -0.8), 0.02, L);                                           // turn-ups
    shell(ctx, [...band(0.03, 0.075)], 0.02, '#4b3322');                             // belt
    shell(ctx, [...boxCut([-0.025, 0.025], [0.032, 0.073], [0.0, 0.3], false)], 0.025, '#c9a13b', { main: true });
    shell(ctx, [...boxCut([0.03, 0.12], [-0.07, 0.02], [-0.3, -0.06])], 0.019, '#353b46', { main: true });   // back pockets
  },
  cargo(ctx) {
    const K = '#7a7a52', D = '#62623f';
    shell(ctx, legs(0.08, -0.8), 0.016, K);
    shell(ctx, [...band(0.03, 0.075)], 0.021, D);
    for (const s of [1, -1]) {
      shell(ctx, [...boxCut([0.1, 0.3], [-0.32, -0.15], [-0.075, 0.035]), (p) => -s * p[0]], 0.03, K, { main: true });
      shell(ctx, [...boxCut([0.1, 0.3], [-0.175, -0.145], [-0.08, 0.04]), (p) => -s * p[0]], 0.034, D, { main: true });
    }
    shell(ctx, legs(-0.75, -0.8), 0.018, D);
  },
  shorts(ctx) {   // board shorts with a side stripe
    const K = '#2a8f86', W = '#f1efe9';
    shell(ctx, legs(0.08, -0.3), 0.018, K);
    shell(ctx, legs(-0.3, -0.27), 0.022, '#22756e');
    shell(ctx, [below(0.08), above(-0.3), axOut(0.1), ...zIn(-0.04, -0.01)], 0.022, W, { main: true });
    shell(ctx, [...band(0.035, 0.075)], 0.022, '#22756e');
    for (const x of [-0.02, 0.02]) shell(ctx, [...boxCut([x - 0.005, x + 0.005], [-0.02, 0.06], [0.0, 0.3], false)], 0.026, W, { main: true });
  },
  track(ctx) {   // black track pants, two white stripes down the outside of each leg
    const K = '#24262c', W = '#f1efe9';
    shell(ctx, legs(0.08, -0.8), 0.014, K);
    for (const [z0, z1] of [[-0.052, -0.038], [-0.028, -0.014]]) shell(ctx, [below(0.08), above(-0.8), axOut(0.095), ...zIn(z0, z1)], 0.019, W, { main: true });
    shell(ctx, legs(-0.8, -0.76), 0.012, '#18191d');                               // gathered cuffs
  },
  joggers(ctx) {   // grey sweatpants: ribbed waist, tight cuffs, drawstring
    const K = '#8f949b', D = '#767b83';
    shell(ctx, legs(0.08, -0.74), 0.02, K);
    shell(ctx, legs(-0.74, -0.8), 0.012, D);
    shell(ctx, [...band(0.03, 0.08)], 0.024, D);
    for (const x of [-0.02, 0.02]) shell(ctx, [...boxCut([x - 0.005, x + 0.005], [-0.03, 0.05], [0.0, 0.3], false)], 0.027, '#f1efe9', { main: true });
  },
  camo(ctx) {   // olive pants with blocky camo patches
    const K = '#66734a', P = ['#3e4a2e', '#8c8758', '#4f5a38'];
    shell(ctx, legs(0.08, -0.8), 0.016, K);
    let r = 7;
    const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < 26; i++) {
      const x = 0.03 + rnd() * 0.15, y = -0.78 + rnd() * 0.8, z = -0.13 + rnd() * 0.2, w = 0.05 + rnd() * 0.05, h = 0.05 + rnd() * 0.09;
      shell(ctx, [...boxCut([x, x + w], [y, y + h], [z, z + 0.09]), (p) => (i % 2 ? -p[0] : p[0])], 0.021 + (i % 3) * 0.001, P[i % 3], { main: true });
    }
    shell(ctx, [...band(0.03, 0.075)], 0.021, '#3e4a2e');
  },
  overalls(ctx) {   // denim dungarees: bib + straps (under any coat)
    const K = '#5a5f68', D = '#474b53';
    shell(ctx, legs(0.08, -0.8), 0.013, K);
    shell(ctx, [...boxCut([-0.11, 0.11], [0.0, 0.36], [0.0, 0.3], false)], 0.013, K, { main: true });
    shell(ctx, [above(0.3), neckCut(0.66), axOut(0.065), axIn(0.11)], 0.014, ctx.color.multiplyScalar(0.85), { main: true });
    for (const s of [1, -1]) shell(ctx, [...boxCut([0.065, 0.11], [0.3, 0.34], [0.0, 0.3]), (p) => -s * p[0]], 0.018, '#c9a13b', { main: true });
    shell(ctx, [...boxCut([-0.06, 0.06], [0.18, 0.3], [0.0, 0.3], false)], 0.018, D, { main: true });   // bib pocket
  },
  // under a long coat the kilt's cone would fight the coat's: keep only the socks
  kilt_under(ctx) {
    shell(ctx, legs(-0.5, -0.82), 0.012, '#ece4cf');
    shell(ctx, legs(-0.5, -0.54), 0.016, '#a3322c');
  },
  kilt(ctx) {   // tartan kilt to the knee, sporran, knee socks
    const R = '#a3322c', G = '#2f4a38', Y = '#d9b84a';
    const sk = hipSkin(ctx);
    const rings = aLine(0.07, [0.18, 0.11, 0.15], -0.3, [0.27, 0.25, 0.25], 24, 3, -0.02);
    loft(ctx, rings, R, { skin: sk, colorAt: (i, j) => (j % 4 === 0 ? G : i === 2 ? G : j % 8 === 2 && i === 0 ? Y : R) });
    shell(ctx, [...band(0.06, 0.1)], 0.02, '#3b2616');
    block(ctx, [-0.05, 0.05], [-0.08, 0.02], [0.13, 0.16], '#6b4a2f', { skin: sk });   // sporran
    shell(ctx, legs(-0.5, -0.82), 0.012, '#ece4cf');
    shell(ctx, legs(-0.5, -0.54), 0.016, R);
  },
  // ======== shoes ========
  sneakers(ctx) {
    const K = '#efeeea';
    shell(ctx, [below(-0.83)], 0.018, K);
    soles(ctx, '#d4d2cb', { h: 0.032 });
    shell(ctx, [below(-0.86), above(-0.93), axOut(0.135), ...zIn(-0.06, 0.11)], 0.023, ctx.color, { main: true });   // side swoosh
    shell(ctx, [below(-0.84), above(-0.93), axOut(0.075), axIn(0.115), ...zIn(0.0, 0.1)], 0.022, '#c9c6bd', { main: true });   // laces
  },
  boots(ctx) {
    const K = '#6b4a2f', D = '#4a3220';
    shell(ctx, [below(-0.62)], 0.024, K);
    shell(ctx, [...band(-0.67, -0.62)], 0.03, D);                                       // cuff
    soles(ctx, '#241c16', { h: 0.038, drop: 0.016, grow: 0.016 });
    for (let y = -0.86; y < -0.68; y += 0.04) shell(ctx, [...band(y, y + 0.01), axOut(0.075), axIn(0.112), front(0.0)], 0.029, '#2a1d12', { main: true });   // laces
  },
  hightops(ctx) {
    const K = '#25262b', W = '#f1efe9';
    shell(ctx, [below(-0.76)], 0.02, K);
    soles(ctx, W, { h: 0.034 });
    shell(ctx, [below(-0.9), front(0.11)], 0.025, W, { main: true });                     // toe cap
    shell(ctx, [...band(-0.86, -0.78), axOut(0.13), ...zIn(-0.09, -0.02)], 0.025, W, { main: true });   // ankle patch
    shell(ctx, [...band(-0.795, -0.76)], 0.022, ctx.color);                              // collar in the player colour
  },
  sandals(ctx) {
    soles(ctx, '#b08a5a', { h: 0.026, drop: 0.012 });
    for (const [z0, z1] of [[0.02, 0.055], [0.11, 0.14]]) shell(ctx, [above(-0.94), below(-0.86), ...zIn(z0, z1)], 0.012, '#5b3f25');
  },
  clown(ctx) {   // huge red shoes with a round toe
    shell(ctx, [below(-0.84)], 0.04, '#e0302c');
    soles(ctx, '#ffd23a', { h: 0.03, toe: 0.17, grow: 0.03 });
    for (const s of [1, -1]) { const F = ctx.foot(s); blob(ctx, [(F.x0 + F.x1) / 2, F.y + 0.06, F.z1 + 0.1], [0.095, 0.07, 0.11], '#e0302c', 0, s); }
  },
  flippers(ctx) {
    shell(ctx, [below(-0.86)], 0.016, '#1f2a33');
    for (const s of [1, -1]) {
      const F = ctx.foot(s), cx = (F.x0 + F.x1) / 2;
      block(ctx, [F.x0 - 0.012, F.x1 + 0.012], [F.y - 0.012, F.y + 0.008], [F.z0 + 0.02, F.z1 + 0.16], '#ffc21a', {
        seg: 6, skin: (p) => nearestSkin(ctx, p, s), warp: (x, y, z, u) => {
          // widens past the toes, thins to a blade, the tip curls up a little
          const w = 1 + Math.max(0, u - 0.35) * 1.1, th = 1 - Math.max(0, u - 0.4) * 1.2, my = F.y - 0.002;
          return [cx + (x - cx) * w, my + (y - my) * th + (u > 0.7 ? (u - 0.7) * 0.06 : 0), z];
        },
      });
    }
  },
  rollers(ctx) {   // retro roller skates: tall white boot, wheels in the player colour
    shell(ctx, [below(-0.72)], 0.022, '#f1efe9');
    soles(ctx, '#3a3b40', { h: 0.022, drop: 0.012, toe: 0.01 });
    shell(ctx, [below(-0.9), front(0.13)], 0.03, '#d43d3d', { main: true });               // toe stop
    for (const s of [1, -1]) {
      const F = ctx.foot(s), cx = (F.x0 + F.x1) / 2;
      for (const z of [F.z0 + 0.02, F.z1 - 0.04]) for (const dx of [-0.045, 0.045]) block(ctx, [cx + dx - 0.018, cx + dx + 0.018], [F.y - 0.05, F.y - 0.012], [z - 0.024, z + 0.024], '#ff9f1a', { skin: (p) => nearestSkin(ctx, p, s) });
    }
  },
  combat(ctx) {   // tall black laced boots
    const K = '#1f2024', D = '#111215';
    shell(ctx, [below(-0.55)], 0.026, K);
    shell(ctx, [...band(-0.6, -0.55)], 0.031, D);
    soles(ctx, D, { h: 0.042, drop: 0.018, grow: 0.018 });
    for (let y = -0.84; y < -0.58; y += 0.045) shell(ctx, [...band(y, y + 0.012), axOut(0.075), axIn(0.112), front(0.0)], 0.031, '#5d6068', { main: true });
  },
};

// ---------------------------------------------------------------- attach ----
let mat = null;
// `${body geometry}|${id}` (or `...|${colour}` if it uses the player colour) -> { geo, covered }, shared, never disposed
const built = new Map();
const bodyIdx = new Map();   // `${body geometry}|${ids}` -> body geometry with the covered triangles left out
// tops that leave the chest or arms bare get the base layer underneath
const NEEDS_BASE_TOP = new Set(['none', 'vest']);

export function attachOutfit(model, outfit, color) {
  const c = new THREE.Color(color);
  const sources = [];
  model.traverse(o => { if (o.isSkinnedMesh) sources.push(o); });
  // clothes are cut from the body mesh only (not the eyes / brows)
  const main = sources.find(s => s.name === 'Body' || (s.material && s.material.name === 'M_Body')) || sources.find(s => s.material && s.material.name !== 'M_Joints') || sources[0];
  const orig = main.geometry;
  const meshes = [];
  const LONG = ['trench', 'labcoat'];
  const o = outfit || {};
  const pants = o.pants && o.pants !== 'none' ? o.pants : 'base_pants';
  const ids = [pants === 'kilt' && LONG.includes(o.coat) ? 'kilt_under' : pants, NEEDS_BASE_TOP.has(o.coat || 'none') ? 'base_top' : null,
    o.coat, o.shoes && o.shoes !== 'none' ? o.shoes : 'base_shoes'].filter(id => ITEMS[id]);
  const skel = main.skeleton;
  const boneIx = (name) => Math.max(0, skel.bones.findIndex(b => b.name === name));
  if (!mat) { mat = paintedMaterial(1, 0.05, 0.82, false); mat.side = THREE.DoubleSide; mat.name = 'clothes'; }
  const covered = new Set();
  for (const id of ids) {
    const bk = orig.uuid + '|' + id, key = `${bk}|${c.getHexString()}`;
    let item = built.get(bk) || built.get(key);
    if (!item) {
      const D = bodyData(main, orig, boneIx);
      const ctx = {
        out: new Out(c), bodies: [{ D, main: true }], bone: boneIx, tinted: false, W: D.W, covered: new Set(),
        get color() { this.tinted = true; return c.clone(); },
        // bind-pose outline of a foot (side +1 = left / +x), in authoring space
        foot: (s) => {
          let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y = Infinity;
          for (let i = 0; i < D.n; i++) {
            const x = D.Q[i * 3] * s, yy = D.Q[i * 3 + 1], z = D.Q[i * 3 + 2];
            if (yy > -0.86 || x <= 0) continue;
            x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); y = Math.min(y, yy);
          }
          return s > 0 ? { x0, x1, z0, z1, y } : { x0: -x1, x1: -x0, z0, z1, y };
        },
      };
      ITEMS[id](ctx);
      item = { geo: ctx.out.geometry(), covered: ctx.covered };
      built.set(ctx.tinted ? key : bk, item);
    }
    for (const t of item.covered) covered.add(t);
    const m = new THREE.SkinnedMesh(item.geo, mat);
    m.name = 'outfit_' + id;
    m.castShadow = true; m.frustumCulled = false;
    main.parent.add(m);
    m.bind(skel, new THREE.Matrix4());
    meshes.push(m);
  }
  // the body without the triangles the clothes cover
  const ik = orig.uuid + '|' + ids.join('/');
  let g = bodyIdx.get(ik);
  if (!g) {
    const idx = orig.index, keep = [];
    for (let t = 0; t < idx.count / 3; t++) if (!covered.has(t)) keep.push(idx.getX(t * 3), idx.getX(t * 3 + 1), idx.getX(t * 3 + 2));
    g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(orig.attributes)) g.setAttribute(k, a);
    g.setIndex(keep);
    bodyIdx.set(ik, g);
  }
  main.geometry = g;
  return {
    meshes,
    dispose() {
      meshes.forEach(m => m.parent && m.parent.remove(m));
      main.geometry = orig;
    },
  };
}

// Vertex-coloured material: base colour and emissive glow both follow the vertex colours
// (k scales the base colour). flat = faceted shading (the old look), else smooth.
export function paintedMaterial(k, emissive, roughness, flat = true) {
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(k, k, k), vertexColors: true, flatShading: flat, roughness, metalness: 0, emissive: '#ffffff', emissiveIntensity: emissive });
  m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * vColor.rgb;'); };
  m.customProgramCacheKey = () => 'painted-figure' + (flat ? '' : '-smooth');
  return m;
}

// ---------------------------------------------------------------- spidey-vr additions ----
export { ITEMS, shell, loft, block, blob, ring, aLine, hipSkin, soles, nearestSkin, above, below, band, axIn, axOut, front, back, zIn,
  neckCut, boxCut, poly, legs, torsoArms, ribs, SLEEVE, NECK, SLIT };

// Builds the garments ids on the body mesh `main` (a SkinnedMesh in its bind pose).
// pal: { [itemId]: { '#defaulthex': '#newhex' } } recolours an item; color: the accent colour (ctx.color).
// slots: { [itemId]: slot } = the slot the palette's numeric shades tint (people.js: 3 top, 4 pants, 5 shoes, 6 hat);
// with accentSlot the accent colour (ctx.color) becomes slot 7 (white x the person's accent colour).
// Returns { geos: [{ id, geo }], covered: Set(body triangle index) }. Geometries are in main's bind space
// (bind matrix applied), skin indices are main.skeleton bone indices. Cached per body/id/colour/palette.
const built2 = new Map();
export function buildOutfit(main, ids, color, pal = {}, slots = {}, accentSlot = true, lod = false) {
  const c = new THREE.Color(color), orig = main.geometry, skel = main.skeleton;
  const boneIx = (name) => Math.max(0, skel.bones.findIndex(b => b.name === name));
  const geos = [], covered = new Set(), paint = new Map();
  for (const id of ids) {
    if (!ITEMS[id]) { console.warn('outfit: no item', id); continue; }
    const P = pal[id] || {};
    const key = orig.uuid + '|' + id + '|' + c.getHexString() + '|' + JSON.stringify(P) + '|' + (slots[id] || 0) + accentSlot + lod;
    let item = built2.get(key);
    if (!item) {
      const D = bodyData(main, orig, boneIx);
      const ctx = {
        out: new Out(c), bodies: [{ D, main: true }], bone: boneIx, tinted: false, W: D.W, covered: new Set(), D, lod, paint: lod ? new Map() : null,
        get color() { this.tinted = true; const o = c.clone(); if (accentSlot) o.tint = 7; return o; },
        slot: slots[id] || 0,
        // P[hex] = '#rrggbb' recolours; P[hex] = number f marks it a shade (f) of the person's slot colour
        col(k) { const h = '#' + new THREE.Color(k).getHexString(), r = P[h]; if (typeof r === 'number') { const o = new THREE.Color(r, r, r); o.tint = this.slot; return o; } const o = new THREE.Color(r || k); if (k && k.tint) o.tint = k.tint; return o; },
        foot: (s) => {
          let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y = Infinity;
          for (let i = 0; i < D.n; i++) {
            const x = D.Q[i * 3] * s, yy = D.Q[i * 3 + 1], z = D.Q[i * 3 + 2];
            if (yy > -0.86 || x <= 0) continue;
            x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); y = Math.min(y, yy);
          }
          return s > 0 ? { x0, x1, z0, z1, y } : { x0: -x1, x1: -x0, z0, z1, y };
        },
        // head outline in authoring space at height y: centre (cx, cz), half sizes rx / rz
        headAt: (y, w = 0.012) => {
          let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
          for (let i = 0; i < D.n; i++) {
            const yy = D.Q[i * 3 + 1]; if (Math.abs(yy - y) > w || yy < 0.62 || Math.abs(D.Q[i * 3]) > 0.2) continue;
            const x = D.Q[i * 3], z = D.Q[i * 3 + 2];
            x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
          }
          return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, rx: (x1 - x0) / 2, rz: (z1 - z0) / 2, front: z1, back: z0 };
        },
      };
      ITEMS[id](ctx);
      item = { geo: ctx.out.geometry(), covered: ctx.covered, paint: ctx.paint };
      built2.set(key, item);
    }
    for (const t of item.covered) covered.add(t);
    if (item.paint) for (const [t, k] of item.paint) { paint.set(t, k); covered.delete(t); }
    if (item.geo.attributes.position.count) geos.push({ id, geo: item.geo });
  }
  for (const t of covered) paint.delete(t);
  return { geos, covered, paint };
}
