// js/gameplay/props.js - small set-dressing props for encounters and street crimes (merged simple meshes)
import { G, THREE, rand, softTex } from './core.js';
import { Smoke, Fire } from './fx.js';

const lam = (c, e = 0) => new THREE.MeshLambertMaterial({ color: c, emissive: e });
function box(w, h, d, mat, x = 0, y = 0, z = 0, parent) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y + h / 2, z); if (parent) parent.add(m); m.castShadow = G.Q.shadow > 0; return m; }
function cyl(r, h, mat, x = 0, y = 0, z = 0, parent, seg = 12) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat); m.position.set(x, y + h / 2, z); if (parent) parent.add(m); return m; }

// every prop: { group, update(dt), dispose() }
function base(updaters = []) {
  const group = new THREE.Group(); G.scene.add(group);
  return { group, updaters, update(dt) { for (const u of this.updaters) u(dt); }, dispose() { G.scene.remove(group); for (const s of this.sounds || []) s.stop(); } };
}

export function barrelFire(smokeH = 22) {
  const p = base();
  cyl(0.32, 0.9, lam(0x3b3027), 0, 0, 0, p.group);
  const fire = new Fire({ radius: 0.28, height: 1.3, size: 0.8 }); fire.mesh.position.y = 0.9; p.group.add(fire.mesh);
  const sm = new Smoke({ n: 18, height: smokeH, size0: 0.8, size1: 6, speed: 3, opacity: 0.45 }); sm.mesh.position.y = 1.4; p.group.add(sm.mesh);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex(), color: new THREE.Color(2, 0.8, 0.3), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.position.y = 1.3; glow.scale.set(3, 3, 1); p.group.add(glow);
  p.updaters.push(dt => { fire.update(dt); sm.update(dt); glow.material.opacity = 0.55 + 0.25 * Math.sin(fire.t * 13) * Math.sin(fire.t * 4.1); });
  return p;
}

// a simple sedan; burning = charred + flames + smoke
export function car({ color = 0x7a1414, burning = false, alarm = false } = {}) {
  const p = base(), g = p.group;
  const paint = lam(burning ? 0x1c1a19 : color), glass = lam(burning ? 0x050505 : 0x1d2733), tire = lam(0x111111), chrome = lam(0x777777);
  box(4.5, 0.7, 1.85, paint, 0, 0.35, 0, g); box(2.4, 0.62, 1.7, glass, -0.2, 1.05, 0, g); box(2.2, 0.08, 1.6, paint, -0.2, 1.66, 0, g);
  for (const [x, z] of [[1.45, 0.86], [1.45, -0.86], [-1.45, 0.86], [-1.45, -0.86]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.26, 12).rotateX(Math.PI / 2), tire); w.position.set(x, 0.36, z); g.add(w); }
  box(0.05, 0.2, 1.5, chrome, 2.26, 0.5, 0, g);
  const lights = [];
  for (const z of [0.68, -0.68]) { const l = box(0.06, 0.16, 0.34, new THREE.MeshBasicMaterial({ color: 0x331100 }), -2.27, 0.68, z, g); lights.push(l); const f = box(0.06, 0.16, 0.34, new THREE.MeshBasicMaterial({ color: 0x332a10 }), 2.27, 0.68, z, g); lights.push(f); }
  if (burning) {
    const fire = new Fire({ n: 34, radius: 0.8, height: 2.2, size: 1.3 }); fire.mesh.position.set(1.4, 1.0, 0); g.add(fire.mesh);
    const fire2 = new Fire({ n: 20, radius: 0.6, height: 1.6, size: 1.0 }); fire2.mesh.position.set(-0.4, 1.7, 0); g.add(fire2.mesh);
    const sm = new Smoke({ n: 26, height: 45, size0: 1.6, size1: 12, speed: 4, opacity: 0.55 }); sm.mesh.position.set(0.8, 1.8, 0); g.add(sm.mesh);
    p.updaters.push(dt => { fire.update(dt); fire2.update(dt); sm.update(dt); });
  }
  if (alarm) { let t = 0; p.updaters.push(dt => { t += dt; const on = Math.floor(t * 3.2) % 2 === 0; for (const l of lights) l.material.color.setHex(on ? 0xffb030 : 0x331100); }); }
  return p;
}

// ATM kiosk against a facade (local +z faces the street). smashed: sparks + red flicker
export function atm({ smashed = true } = {}) {
  const p = base(), g = p.group;
  const body = lam(0x2b3442), trim = lam(0x9aa3ad);
  box(1.0, 1.9, 0.55, body, 0, 0, 0, g); box(1.06, 0.18, 0.62, trim, 0, 1.9, 0, g);
  const scr = box(0.5, 0.36, 0.03, new THREE.MeshBasicMaterial({ color: 0x3a7bd5 }), 0, 1.22, 0.28, g);
  box(0.36, 0.2, 0.08, lam(0x15181c), 0, 0.92, 0.3, g);
  const sign = box(1.0, 0.3, 0.04, new THREE.MeshBasicMaterial({ color: 0x1e6fd9 }), 0, 2.1, 0.0, g);
  // alarm strobe on the wall above
  const strobe = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex(), color: new THREE.Color(4, 0.3, 0.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  strobe.position.set(0.9, 3.4, 0.05); strobe.scale.set(2.2, 2.2, 1); g.add(strobe);
  const lamp = box(0.22, 0.22, 0.14, new THREE.MeshBasicMaterial({ color: 0xff2020 }), 0.9, 3.3, -0.05, g);
  let t = 0, spark = 1;
  p.updaters.push(dt => {
    t += dt; const on = Math.sin(t * 12) > 0.2; strobe.visible = on && smashed; lamp.material.color.setHex(on && smashed ? 0xff3030 : 0x401010);
    if (smashed) {
      scr.material.color.setHex(Math.random() < 0.3 ? 0xff2222 : 0x220000);
      spark -= dt; if (spark <= 0) { spark = rand(0.3, 0.9); const w = new THREE.Vector3(rand(-0.3, 0.3), rand(0.9, 1.5), 0.32).applyMatrix4(g.matrixWorld); G.burst(w, 10, 0xffd080, 4, 0.4, 1); }
    }
  });
  return p;
}

// rooftop deal: crate table, open briefcase with cash, duffel bags, a work lamp
export function deal() {
  const p = base(), g = p.group;
  const crate = lam(0x7a5a34);
  box(1.4, 0.8, 0.9, crate, 0, 0, 0, g); box(0.9, 0.7, 0.9, crate, 1.8, 0, 0.6, g); box(0.9, 0.7, 0.9, crate, 1.8, 0.7, 0.6, g);
  box(0.56, 0.1, 0.4, lam(0x1a1a1a), -0.2, 0.8, 0, g); const lid = box(0.56, 0.4, 0.04, lam(0x1a1a1a), -0.2, 0.9, -0.2, g); lid.rotation.x = -0.25;
  for (let i = 0; i < 6; i++) box(0.15, 0.05, 0.08, lam(0x3d7a3d), -0.36 + (i % 3) * 0.16, 0.9, -0.08 + Math.floor(i / 3) * 0.12, g);
  box(0.3, 0.3, 0.3, lam(0xf0f0f0), 0.4, 0.8, 0.1, g);   // packages
  box(0.3, 0.3, 0.3, lam(0xf0f0f0), 0.45, 1.1, 0.12, g);
  const duffel = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.6, 4, 8).rotateZ(Math.PI / 2), lam(0x1d2c1d)); duffel.position.set(-1.2, 0.25, 0.8); g.add(duffel);
  // work lamp
  cyl(0.03, 2.2, lam(0x222222), -1.3, 0, -0.9, g, 6);
  const bulb = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex(), color: new THREE.Color(3, 2.6, 1.6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  bulb.position.set(-1.3, 2.25, -0.9); bulb.scale.set(2.4, 2.4, 1); g.add(bulb);
  return p;
}

// boss yard: crates, burning oil drums, floodlights with light cones
export function bossYard(hw = 10, hd = 10) {
  const p = base(), g = p.group, crate = lam(0x6b5232), steel = lam(0x4b5560);
  const spots = [[-0.7, -0.7], [0.7, -0.6], [-0.65, 0.7], [0.75, 0.65]];
  for (const [fx, fz] of spots) { const x = fx * hw, z = fz * hd; box(1.5, 1.2, 1.5, crate, x, 0, z, g); if (Math.random() < 0.6) box(1.2, 1.0, 1.2, crate, x + 0.1, 1.2, z, g).rotation.y = 0.4; }
  box(5, 2.4, 2.3, steel, -0.1 * hw, 0, -0.85 * hd, g);   // shipping container end
  for (const [fx, fz] of [[0.45, -0.2], [-0.45, 0.25]]) {
    cyl(0.32, 0.9, lam(0x5a2d1c), fx * hw, 0, fz * hd, g);
    const f = new Fire({ radius: 0.26, height: 1.4, size: 0.8 }); f.mesh.position.set(fx * hw, 0.9, fz * hd); g.add(f.mesh);
    const sm = new Smoke({ n: 14, height: 30, size0: 0.8, size1: 7, speed: 3, opacity: 0.45 }); sm.mesh.position.set(fx * hw, 1.4, fz * hd); g.add(sm.mesh);
    p.updaters.push(dt => { f.update(dt); sm.update(dt); });
  }
  const coneMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.45, 0.32), transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  for (const [fx, fz] of [[-0.9, 0], [0.9, 0]]) {
    const x = fx * hw, z = fz * hd; cyl(0.06, 4.5, steel, x, 0, z, g, 6);
    const head = box(0.6, 0.4, 0.3, new THREE.MeshBasicMaterial({ color: 0xfff4d0 }), x, 4.4, z, g); head.lookAt(0, 0, 0);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(3.2, 6, 20, 1, true), coneMat); cone.position.set(x * 0.72, 2.3, z); cone.rotation.z = fx > 0 ? -0.75 : 0.75; g.add(cone);
  }
  return p;
}

// armored heist van (local +x = forward); returns prop + door handles
export function armoredVan() {
  const p = base(), g = p.group;
  const armor = lam(0x3d4650), dark = lam(0x1b1e22), glass = lam(0x101820), tire = lam(0x0d0d0d);
  box(4.4, 2.3, 2.3, armor, -0.6, 0.45, 0, g); box(1.6, 1.6, 2.2, armor, 2.3, 0.45, 0, g); box(0.1, 0.7, 2.0, glass, 3.1, 1.3, 0, g);
  box(1.2, 0.6, 0.06, glass, 2.3, 1.35, 1.12, g); box(1.2, 0.6, 0.06, glass, 2.3, 1.35, -1.12, g);
  box(4.6, 0.2, 2.36, dark, -0.5, 0.45, 0, g); box(0.2, 0.35, 2.2, lam(0x777777), 3.12, 0.55, 0, g);
  for (const [x, z] of [[2.2, 1.0], [2.2, -1.0], [-1.6, 1.0], [-1.6, -1.0]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.34, 14).rotateX(Math.PI / 2), tire); w.position.set(x, 0.48, z); g.add(w); }
  // rear doors (pivot at the hinges)
  const doors = [];
  for (const s of [1, -1]) { const piv = new THREE.Group(); piv.position.set(-2.82, 0.45, s * 1.12); const d = box(0.06, 2.1, 1.1, armor, 0, 0.1, -s * 0.55, piv); g.add(piv); doors.push({ piv, s }); }
  // amber light bar + gold logo stripe
  const bar = box(0.3, 0.12, 1.4, new THREE.MeshBasicMaterial({ color: 0xffa020 }), 2.1, 2.05, 0, g);
  box(3.6, 0.3, 0.02, lam(0xb08a2a), -0.6, 1.6, 1.16, g); box(3.6, 0.3, 0.02, lam(0xb08a2a), -0.6, 1.6, -1.16, g);
  const smoke = new Smoke({ n: 14, height: 9, size0: 0.6, size1: 4, speed: 2.5, color: 0x555555, glowAmt: 0, opacity: 0.4 }); smoke.mesh.position.set(2.6, 2.0, 0); smoke.mesh.visible = false; g.add(smoke.mesh);
  let t = 0; p.doors = doors; p.smoke = smoke; p.doorOpen = 0;
  p.updaters.push(dt => { t += dt; bar.material.color.setHex(Math.floor(t * 4) % 2 ? 0xffa020 : 0x553300); if (smoke.mesh.visible) smoke.update(dt); for (const d of doors) d.piv.rotation.y = d.s * p.doorOpen * 1.9; });
  // web-goo patches added when hit
  p.addGoo = (tex) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })); const side = Math.random() < 0.5 ? 1 : -1; m.position.set(rand(-2.2, 1.4), rand(0.9, 2.2), side * 1.17); m.rotation.y = side > 0 ? 0 : Math.PI; g.add(m); };
  return p;
}

// a burglar's loot sack (hangs on the thug's back) and simple hand props
export function sack() { const m = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), lam(0x8a7350)); m.scale.set(1, 1.2, 0.8); m.position.set(0, 0.35, -0.32); return m; }
export function knife() {
  const g = new THREE.Group();
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.26, 0.012), new THREE.MeshLambertMaterial({ color: 0xd8dde3, emissive: 0x3a3f46 })); blade.position.y = -0.2; g.add(blade);
  const h = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.1, 0.03), lam(0x1a1a1a)); h.position.y = -0.03; g.add(h);
  g.position.set(0, -0.58, 0.05); return g;
}
// barrel along the arm (-y), so it points at the target when the arm is raised
export function pistol() {
  const g = new THREE.Group(), m = lam(0x161616);
  const s = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.24, 0.05), m); s.position.set(0, -0.1, 0); g.add(s);
  const gr = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 0.11), m); gr.position.set(0, 0.0, 0.06); g.add(gr);
  g.position.set(0, -0.6, 0.02); return g;
}
