// NYC garments for spidey-vr, built with the shooter's cut-and-shell clothing kit (outfits.js).
// Authoring space = the old mannequin's T-pose bind space (see outfits.js): hips y 0, feet -0.94, top of the head
// 0.94, neck 0.59, head bone 0.67, eyes ~0.82, arms along +-X (shoulder 0.2, elbow 0.48, wrist 0.76, fingertips 1),
// front +Z, the wearer's left = +X.
// Colours: '#hex' literals can be recoloured per person through the palette (people.js maps an item's main
// colours to numeric shades of a slot colour, so one mesh variant shows many colourways).
import * as THREE from 'three';
import {
  ITEMS, shell, loft, block, blob, aLine, hipSkin, soles, nearestSkin, above, below, band, axIn, axOut, front, back, zIn,
  neckCut, boxCut, poly, legs, torsoArms, ribs, SLEEVE, NECK,
} from './outfits.js';

const headSkin = (ctx) => { const h = [[ctx.bone('DEF-head'), 1]]; return () => h; };
// a ring round the head at height y (authoring space), pad metres off the skin, n points, j 0 = front
function headRing(ctx, y, pad, n = 20, sx = 1, sz = 1, dz = 0) {
  const h = ctx.headAt(y), r = [];
  for (let j = 0; j < n; j++) { const a = (j / n) * Math.PI * 2; r.push([h.cx + Math.sin(a) * (h.rx + pad) * sx, y, h.cz + dz + Math.cos(a) * (h.rz + pad) * sz]); }
  return r;
}
const EYE = 0.822;          // eye line
const BROW = 0.858;         // top of the brows (beanies / caps sit here)

Object.assign(ITEMS, {
  // ======== tops ========
  hoodie_plain(ctx) {   // hoodie, hood down, kangaroo pocket (no drawstring accent)
    const K = '#9ea3ab', D = '#7f858e';
    shell(ctx, torsoArms(0.02), 0.022, K);
    ribs(ctx, 0.02, D, 0.026);
    shell(ctx, poly([[-0.105, 0.06], [0.105, 0.06], [0.08, 0.19], [-0.08, 0.19]]).concat(front(0.0)), 0.034, K, { main: true });
    loft(ctx, [[0.55, 0.15, 0.1, 0.17], [0.6, 0.15, 0.105, 0.2], [0.645, 0.125, 0.09, 0.19], [0.68, 0.1, 0.075, 0.15]].map(([y, rx, f, b]) => ringE(y, rx, f, b, -0.04)), D);
    blob(ctx, [0, 0.5, -0.19], [0.12, 0.11, 0.045], K, 0.15);
    for (const x of [-0.035, 0.035]) shell(ctx, [...boxCut([x - 0.006, x + 0.006], [0.42, 0.6], [0.02, 0.3], false)], 0.03, '#d8d8d8', { main: true });
  },
  hoodie_up(ctx) {   // hoodie with the hood up round the face (criminals): the hood is a loose shell of the head
    const K = '#9ea3ab', D = '#7f858e';
    shell(ctx, torsoArms(0.02), 0.022, K);
    ribs(ctx, 0.02, D, 0.026);
    shell(ctx, poly([[-0.105, 0.06], [0.105, 0.06], [0.08, 0.19], [-0.08, 0.19]]).concat(front(0.0)), 0.034, K, { main: true });
    const h = ctx.headAt(EYE), cz = h.cz + 0.015, X = 0.078, TOP = 0.9, CH = 0.715;
    const off = 0.032;
    shell(ctx, [above(TOP), axIn(0.16)], off, K);
    shell(ctx, [above(0.6), below(TOP), axIn(0.16), back(cz)], off, K);
    shell(ctx, [above(CH), below(TOP), axIn(0.16), axOut(X), front(cz)], off, K);
    shell(ctx, [above(0.6), below(CH), axIn(0.16), front(cz)], off, K);
    for (const x of [-0.04, 0.04]) shell(ctx, [...boxCut([x - 0.006, x + 0.006], [0.45, 0.66], [0.02, 0.3], false)], 0.03, '#d8d8d8', { main: true });
  },
  sweater(ctx) {   // crew-neck knit sweater
    const K = '#7a6a58', D = '#665848';
    shell(ctx, torsoArms(0.0, SLEEVE, 0.61), 0.02, K);
    ribs(ctx, 0.0, D, 0.024, { hemH: 0.06 });
    shell(ctx, [...band(0.58, 0.615), axIn(0.12)], 0.024, D);
  },
  blouse(ctx) {   // light 3/4-sleeve blouse with a V neck
    const K = '#e6e0d6';
    shell(ctx, torsoArms(0.03, 0.5, 0.595), 0.014, K);
    shell(ctx, [axOut(0.47), axIn(0.5), above(0.3)], 0.017, '#d3ccc0');
  },
  shirt(ctx) {   // button-up shirt, rolled sleeves, collar, placket
    const K = '#a9bcd6', D = '#93a7c3';
    shell(ctx, torsoArms(0.0, 0.56, 0.62), 0.015, K);
    shell(ctx, [axOut(0.52), axIn(0.56), above(0.3)], 0.02, D);
    shell(ctx, [...band(0.585, 0.64), axIn(0.12)], 0.022, K);
    shell(ctx, [...boxCut([-0.008, 0.008], [0.0, 0.6], [0.0, 0.3], false)], 0.019, D, { main: true });
    shell(ctx, [...boxCut([0.05, 0.12], [0.36, 0.44], [0.0, 0.3], false)], 0.018, D, { main: true });
  },
  leather(ctx) {   // short black leather jacket, zip, collar
    const K = '#1d1b1a', D = '#121110';
    shell(ctx, torsoArms(0.04), 0.024, K);
    shell(ctx, [...band(0.04, 0.085), axIn(0.3)], 0.028, D);
    shell(ctx, [axOut(SLEEVE - 0.04), axIn(SLEEVE), above(0.3)], 0.028, D);
    shell(ctx, [...band(0.58, 0.67), axIn(0.125)], 0.034, D);
    shell(ctx, [...boxCut([0.0, 0.009], [0.05, 0.6], [0.0, 0.3], false)], 0.029, '#9a9ca0', { main: true });
    for (const s of [1, -1]) shell(ctx, poly([[0.0, 0.4], [0.07, 0.6], [0.135, 0.57], [0.04, 0.37]].map(([x, y]) => [x * s, y])).concat(front(0.0)), 0.031, D, { main: true });
  },
  striped(ctx) {   // burglar: black-and-white striped long-sleeve shirt
    const K = '#17171b', W = '#e9e7e1';
    shell(ctx, torsoArms(0.0, SLEEVE, 0.61), 0.017, K);
    for (let y = 0.03; y < 0.56; y += 0.07) shell(ctx, [...band(y, y + 0.035), axIn(0.205), neckCut(0.61)], 0.0195, W, { main: true, lodKeep: true });
    for (let x = 0.235; x < SLEEVE - 0.02; x += 0.07) shell(ctx, [axOut(x), axIn(x + 0.035), above(0.3)], 0.0195, W, { main: true, lodKeep: true });
    shell(ctx, [...band(0.585, 0.61), axIn(0.12)], 0.02, K);
  },
  police_shirt(ctx) {   // NYPD patrol: dark navy long-sleeve shirt, shoulder patches, shield, name plate, epaulettes
    const K = '#1b2337', D = '#121829', G = '#c9a33a', P = '#2f4f8c';
    shell(ctx, torsoArms(0.02), 0.018, K);
    shell(ctx, [...band(0.585, 0.655), axIn(0.12)], 0.026, D);
    shell(ctx, [axOut(SLEEVE - 0.03), axIn(SLEEVE), above(0.3)], 0.022, D);
    shell(ctx, [...boxCut([0.225, 0.305], [0.535, 0.63], [-0.2, 0.15])], 0.025, P, { main: true, lodKeep: true });          // shoulder patches
    shell(ctx, [...boxCut([0.25, 0.28], [0.565, 0.605], [-0.2, 0.15])], 0.028, G, { main: true });
    shell(ctx, [above(0.5), axOut(0.11), axIn(0.215), ...zIn(-0.045, 0.03)], 0.024, D, { main: true });     // epaulettes
    shell(ctx, poly([[0.068, 0.395], [0.118, 0.395], [0.124, 0.442], [0.093, 0.468], [0.062, 0.442]]).concat(front(0.0)), 0.029, G, { main: true, lodKeep: true });   // shield
    shell(ctx, [...boxCut([-0.125, -0.065], [0.4, 0.418], [0.0, 0.3], false)], 0.027, G, { main: true });  // name plate
    shell(ctx, [...boxCut([0.045, 0.13], [0.33, 0.365], [0.0, 0.3])], 0.025, D, { main: true });              // pocket flaps
    shell(ctx, [...boxCut([-0.008, 0.008], [0.02, 0.585], [0.0, 0.3], false)], 0.022, D, { main: true });   // placket
    for (const y of [0.12, 0.24, 0.36, 0.48]) shell(ctx, [...boxCut([-0.006, 0.006], [y, y + 0.012], [0.0, 0.3], false)], 0.025, '#2a2f3a', { main: true });
  },
  // ======== bottoms ========
  chinos(ctx) {
    const K = '#b6a27e';
    shell(ctx, legs(0.08, -0.8), 0.014, K);
    shell(ctx, [...band(0.03, 0.075)], 0.019, '#3b2a1c');
    shell(ctx, [...boxCut([-0.022, 0.022], [0.035, 0.07], [0.0, 0.3], false)], 0.023, '#a0a0a0', { main: true });
  },
  slacks(ctx) {   // suit trousers with a crease line
    const K = '#2b2e36';
    shell(ctx, legs(0.08, -0.81), 0.013, K);
    shell(ctx, [...band(0.03, 0.075)], 0.017, '#141414');
    shell(ctx, [below(-0.1), above(-0.8), ...zIn(0.0, 0.3), (p) => Math.abs(Math.abs(p[0]) - 0.092) - 0.004], 0.0155, '#24262d', { main: true });
  },
  skirt(ctx) {   // A-line skirt to just above the knee, opaque tights
    const K = '#2c2f38';
    const sk = hipSkin(ctx);
    loft(ctx, aLine(0.07, [0.18, 0.11, 0.15], -0.3, [0.255, 0.235, 0.235], 22, 3, -0.02), K, { skin: sk });
    shell(ctx, [...band(0.05, 0.09)], 0.02, K);
    shell(ctx, legs(0.0, -0.84), 0.004, '#202026');
  },
  skirt_bare(ctx) {   // pencil-ish skirt, bare legs
    const K = '#6d2a33';
    loft(ctx, aLine(0.07, [0.18, 0.11, 0.15], -0.28, [0.215, 0.2, 0.205], 22, 3, -0.02), K, { skin: hipSkin(ctx) });
    shell(ctx, [...band(0.05, 0.09)], 0.02, K);
  },
  police_pants(ctx) {   // navy trousers + duty belt: holster, radio, cuff case, keepers
    const K = '#161b29', B = '#0d0d0f', S = '#8d9097';
    shell(ctx, legs(0.08, -0.8), 0.014, K);
    shell(ctx, [...band(0.015, 0.075)], 0.03, B);
    shell(ctx, [...boxCut([-0.025, 0.025], [0.025, 0.065], [0.0, 0.3], false)], 0.034, S, { main: true });
    const sk = hipSkin(ctx);
    block(ctx, [-0.215, -0.165], [-0.15, 0.05], [-0.04, 0.05], B, { skin: sk });            // holster (right hip)
    block(ctx, [-0.205, -0.175], [0.05, 0.11], [-0.02, 0.04], '#1c1c1f', { skin: sk });      // pistol grip
    block(ctx, [0.15, 0.2], [-0.02, 0.1], [-0.12, -0.07], B, { skin: sk });                  // radio (left hip)
    block(ctx, [0.165, 0.185], [0.1, 0.15], [-0.11, -0.09], B, { skin: sk });                // antenna stub
    block(ctx, [-0.05, 0.05], [0.0, 0.065], [-0.2, -0.15], B, { skin: sk });                 // cuff case
    block(ctx, [0.13, 0.17], [-0.04, 0.06], [0.03, 0.07], B, { skin: sk });                  // magazine pouch
  },
  // ======== shoes ========
  dress_shoes(ctx) {
    shell(ctx, [below(-0.835)], 0.014, '#141416');
    soles(ctx, '#0b0b0c', { h: 0.018, drop: 0.008, grow: 0.006, toe: 0.012, heel: 0.008, seg: 6 });
  },
  flats(ctx) {
    shell(ctx, [below(-0.86)], 0.012, '#3a2a24');
    soles(ctx, '#1d1714', { h: 0.012, drop: 0.006, grow: 0.004, toe: 0.008, heel: 0.006, seg: 6 });
  },
  // ======== head ========
  beanie(ctx) {
    const K = '#2a2c31', D = '#222428';
    shell(ctx, [above(BROW - 0.012)], 0.016, K);
    shell(ctx, [above(BROW - 0.012), below(BROW + 0.04)], 0.024, D);
  },
  skimask(ctx) {   // black balaclava with an eye slit
    const K = '#151517';
    const h = ctx.headAt(EYE), cz = h.cz, Y0 = EYE - 0.026, Y1 = EYE + 0.026, X = 0.082, off = 0.01;
    shell(ctx, [above(Y1), axIn(0.15)], off, K);
    shell(ctx, [above(0.585), below(Y0), axIn(0.125)], off, K);
    shell(ctx, [above(Y0), below(Y1), axIn(0.15), axOut(X)], off, K);
    shell(ctx, [above(Y0), below(Y1), axIn(X), back(cz)], off, K);
  },
  cap(ctx) {   // baseball cap: crown shell + curved peak
    const K = '#1f3a6b';
    shell(ctx, [above(BROW - 0.005), axIn(0.15)], 0.02, K);
    peak(ctx, BROW - 0.005, 0.085, 0.075, K);
  },
  police_cap(ctx) {   // NYPD eight-point style patrol cap: black band, navy crown flaring out, gloss peak, gold shield
    const K = '#1a2134', B = '#0b0b0d', G = '#c9a33a';
    const y0 = BROW - 0.008, y1 = y0 + 0.042, sk = headSkin(ctx);
    loft(ctx, [headRing(ctx, y0, 0.016), headRing(ctx, y1, 0.02)], B, { skin: sk });
    const top = 0.955, hTop = ctx.headAt(Math.min(0.9, y1)), wide = 1.13;
    const r2 = headRing(ctx, y1, 0.02).map(([x, y, z]) => [x, y1 + 0.001, z]);
    const r3 = r2.map(([x, , z]) => [hTop.cx + (x - hTop.cx) * wide, top - 0.012, hTop.cz + 0.01 + (z - hTop.cz) * wide]);
    const r4 = r3.map(([x, , z]) => [hTop.cx + (x - hTop.cx) * 0.98, top, hTop.cz + 0.01 + (z - hTop.cz) * 0.98]);
    loft(ctx, [r2, r3, r4], K, { capEnd: true, skin: sk });
    peak(ctx, y0 + 0.004, 0.08, 0.06, B, 0.35);
    const hf = ctx.headAt(y1);
    blob(ctx, [hf.cx, y1 + 0.03, hf.front + 0.035], [0.016, 0.02, 0.006], G);
  },
  // ======== hands / extras ========
  gloves(ctx) {
    shell(ctx, [axOut(0.7)], 0.007, '#141414');
    shell(ctx, [axOut(0.7), axIn(0.735)], 0.01, '#0c0c0c');
  },
  sack(ctx) {   // loot bag slung on the back, neck over the right shoulder
    const K = '#8a7a5c', D = '#6e6048';
    blob(ctx, [0.0, 0.38, -0.27], [0.16, 0.2, 0.11], K, 0.2);
    blob(ctx, [-0.06, 0.56, -0.2], [0.05, 0.06, 0.05], D);
  },
  backpack(ctx) {
    const K = '#2a2d33', D = '#1e2025';
    block(ctx, [-0.13, 0.13], [0.16, 0.5], [-0.27, -0.15], K, { seg: 2 });
    block(ctx, [-0.1, 0.1], [0.2, 0.33], [-0.3, -0.26], D);
    shell(ctx, [above(0.2), neckCut(0.66), axOut(0.06), axIn(0.1)], 0.027, D, { main: true });
  },
  shoulder_bag(ctx) {   // bag on the left hip, strap across the chest from the right shoulder
    const K = '#6b4a35';
    block(ctx, [0.17, 0.215], [-0.15, 0.04], [-0.07, 0.09], K, { skin: hipSkin(ctx) });
    shell(ctx, poly([[-0.15, 0.6], [-0.11, 0.62], [0.2, 0.04], [0.16, 0.02]]), 0.026, '#4a3324', { main: true });
  },
});

// an ellipse ring (outfits.js ring() is not exported under that name for lofts with a z centre)
function ringE(y, rx, rzF, rzB, cz = 0, n = 16) {
  const r = [];
  for (let j = 0; j < n; j++) { const a = (j / n) * Math.PI * 2, c = Math.cos(a); r.push([Math.sin(a) * rx, y, cz + c * (c > 0 ? rzF : rzB)]); }
  return r;
}
// a cap peak: a thin curved slab out of the front of the head at height y, half width w, length l, tipped down by tilt
function peak(ctx, y, w, l, color, tilt = 0.18) {
  const h = ctx.headAt(y), sk = headSkin(ctx), z0 = h.front - 0.012;
  block(ctx, [-w, w], [y - 0.006, y + 0.006], [z0, z0 + l], color, {
    seg: 4, skin: sk, warp: (x, yy, z, u) => {
      const k = Math.cos(u * 1.2) * 0.35 + 0.65;                     // rounded front edge
      const bend = (Math.abs(x) / w) ** 2 * 0.012;                    // curves down at the sides
      return [h.cx + x * k, yy - (z - z0) * tilt - bend, z];
    },
  });
}

export const HEAD_ITEMS = ['beanie', 'skimask', 'cap', 'police_cap', 'hoodie_up'];
