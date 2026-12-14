// js/gameplay/fx.js - world-space effects: the mission beacon (light column + flare smoke + embers), smoke plumes,
// fires, the small crime marker and the off-screen chevron. All cheap: one draw call per effect.
import { G, THREE, S, clamp, smooth, softTex, puffTex } from './core.js';

// ------------------------------------------------------------------ smoke plume (instanced camera-facing puffs)
// One InstancedMesh; puffs rise, drift with the wind, grow and fade. `height` = how far up the column reaches.
export class Smoke {
  constructor({ n = 36, height = 40, rate = 1, size0 = 1.4, size1 = 9, color = 0x2c2c30, glow = 0xff5a20, glowAmt = 0.6, speed = 4, wind = 0.25, opacity = 0.55 } = {}) {
    this.n = n; this.height = height; this.size0 = size0; this.size1 = size1; this.speed = speed; this.wind = wind;
    const geo = new THREE.PlaneGeometry(1, 1);
    const seed = new Float32Array(n * 4); for (let i = 0; i < n; i++) { seed[i * 4] = i / n; seed[i * 4 + 1] = Math.random(); seed[i * 4 + 2] = Math.random() * 6.28; seed[i * 4 + 3] = 0.7 + Math.random() * 0.6; }
    geo.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: puffTex() }, t: { value: 0 }, H: { value: height }, s0: { value: size0 }, s1: { value: size1 }, spd: { value: speed }, wind: { value: wind },
        col: { value: new THREE.Color(color) }, glow: { value: new THREE.Color(glow) }, glowAmt: { value: glowAmt }, op: { value: opacity }, fade: { value: 1 } }]),
      vertexShader: `attribute vec4 seed; uniform float t, H, s0, s1, spd, wind; varying vec2 vUv; varying float vA, vY;
        #include <fog_pars_vertex>
        void main(){
          float life = H / spd;                       // seconds to reach the top
          float f = fract(seed.x + t / life);         // 0..1 along the column
          float y = H * pow(f, 0.85);
          float spread = mix(0.3, 1.0, f) * seed.w;
          vec3 c = vec3(sin(seed.z + t * 0.3) * spread * 1.5 + wind * y, y, cos(seed.z * 1.7 + t * 0.25) * spread * 1.5 + wind * 0.4 * y);
          float sz = mix(s0, s1, pow(f, 0.7)) * seed.w;
          vec4 mv = modelViewMatrix * vec4(c, 1.0);
          float r = seed.z + t * (seed.y - 0.5) * 0.6; float cr = cos(r), sr = sin(r);
          mv.xy += mat2(cr, -sr, sr, cr) * position.xy * sz;
          vUv = uv; vY = f; vA = smoothstep(0.0, 0.06, f) * (1.0 - smoothstep(0.55, 1.0, f));
          gl_Position = projectionMatrix * mv;
          vec4 mvPosition = mv;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 col, glow; uniform float glowAmt, op, fade; varying vec2 vUv; varying float vA, vY;
        #include <fog_pars_fragment>
        void main(){
          float a = texture2D(map, vUv).a * vA * op * fade;
          if (a < 0.004) discard;
          vec3 c = mix(col, glow, glowAmt * (1.0 - smoothstep(0.0, 0.22, vY)));
          gl_FragColor = vec4(c, a);
          #include <fog_fragment>
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.InstancedMesh(geo, this.mat, n);
    for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, new THREE.Matrix4());
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 2;
    this.t = Math.random() * 100;
  }
  update(dt) { this.t += dt; this.mat.uniforms.t.value = this.t; }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); if (this.mesh.parent) this.mesh.parent.remove(this.mesh); }
}

// ------------------------------------------------------------------ fire (additive flickering flame sprites)
export class Fire {
  constructor({ n = 26, radius = 0.45, height = 1.6, size = 0.9 } = {}) {
    const geo = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), seed = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * radius; pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 2] = Math.sin(a) * r; seed[i * 2] = Math.random(); seed[i * 2 + 1] = 0.6 + Math.random() * 0.8; }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('seed', new THREE.BufferAttribute(seed, 2));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { t: { value: 0 }, H: { value: height }, sz: { value: size * (G.renderer.getPixelRatio() || 1) * 300 }, map: { value: softTex() } },
      vertexShader: `attribute vec2 seed; uniform float t, H, sz; varying float vF;
        void main(){ float f = fract(seed.x + t * 1.4 * seed.y); vF = f;
          vec3 p = position * (1.0 - f * 0.7); p.y += f * H * seed.y; p.x += sin(t * 7.0 + seed.x * 30.0) * 0.08 * f;
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = sz * (1.0 - f * 0.6) / -mv.z; }`,
      fragmentShader: `uniform sampler2D map; varying float vF;
        void main(){ float a = texture2D(map, gl_PointCoord).a * (1.0 - vF);
          vec3 c = mix(vec3(2.4, 1.5, 0.5), vec3(1.6, 0.25, 0.04), smoothstep(0.1, 0.7, vF));
          gl_FragColor = vec4(c * a, a); }`,
    });
    this.mesh = new THREE.Points(geo, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 3;
    this.t = Math.random() * 10;
  }
  update(dt) { this.t += dt; this.mat.uniforms.t.value = this.t; }
}

// ------------------------------------------------------------------ the mission beacon
// A tall soft light column (view-dependent core + halo, a pulse band travelling up it), red flare smoke rising above
// the rooftops, embers, and a flare at the base. Width scales with distance so it stays readable far away; it fades
// out when you get close so the fight area itself takes over.
export class Beacon {
  constructor(color = 0xff3b22) {
    this.group = new THREE.Group(); this.color = new THREE.Color(color);
    const H = this.H = 280;
    const geo = new THREE.CylinderGeometry(1, 1, H, 28, 1, true); geo.translate(0, H / 2, 0);
    this.beamMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { t: { value: 0 }, col: { value: this.color }, H: { value: H }, amt: { value: 1 }, near: { value: 0 } },
      vertexShader: `varying vec3 vN, vV; varying float vY; varying float vAng;
        void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vY = position.y; vAng = atan(position.z, position.x);
          vN = normalize(mat3(modelMatrix) * vec3(position.x, 0.0, position.z)); vV = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: `uniform float t, H, amt; uniform vec3 col; varying vec3 vN, vV; varying float vY; varying float vAng;
        void main(){
          vec3 v = normalize(vec3(vV.x, 0.0, vV.z)); float ndv = abs(dot(normalize(vN), v));
          float core = pow(ndv, 9.0), halo = pow(ndv, 1.6);
          float yN = vY / H;
          float vert = smoothstep(0.0, 0.012, yN) * (1.0 - smoothstep(0.35, 1.0, yN));
          float streak = 0.75 + 0.25 * sin(vAng * 3.0 + vY * 0.05 - t * 2.2) * sin(vY * 0.11 - t * 4.0);
          float band = exp(-pow((vY - mod(t * 55.0, H * 0.8)) / 7.0, 2.0)) * 1.4;
          float pulse = 0.88 + 0.12 * sin(t * 6.28);
          vec3 c = col * halo * 0.55 * streak + vec3(1.0, 0.85, 0.7) * core * 1.1 + col * band * halo;
          float a = vert * pulse * amt;
          gl_FragColor = vec4(c * a, 1.0);
        }`,
    });
    this.beam = new THREE.Mesh(geo, this.beamMat); this.beam.frustumCulled = false; this.beam.renderOrder = 4;
    this.group.add(this.beam);
    // embers: rising sparks around the column
    const n = 90, eg = new THREE.BufferGeometry(), ep = new Float32Array(n * 3), es = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { es[i * 3] = Math.random(); es[i * 3 + 1] = Math.random() * 6.28; es[i * 3 + 2] = 0.5 + Math.random(); }
    eg.setAttribute('position', new THREE.BufferAttribute(ep, 3)); eg.setAttribute('seed', new THREE.BufferAttribute(es, 3));
    this.emberMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { t: { value: 0 }, col: { value: this.color }, W: { value: 1 }, amt: { value: 1 }, map: { value: softTex() }, px: { value: (G.renderer.getPixelRatio() || 1) * 380 } },
      vertexShader: `attribute vec3 seed; uniform float t, W, px; varying float vF;
        void main(){ float f = fract(seed.x + t * 0.05 * seed.z); vF = f; float y = f * 180.0;
          float r = W * (0.6 + 2.2 * seed.z) * (0.4 + f), a = seed.y + t * 0.4 * (seed.z - 1.0);
          vec4 mv = modelViewMatrix * vec4(cos(a) * r, y, sin(a) * r, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(px * (0.35 + W * 0.25) / -mv.z, 1.5, 24.0); }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 col; uniform float amt; varying float vF;
        void main(){ float a = texture2D(map, gl_PointCoord).a * (1.0 - vF) * smoothstep(0.0, 0.05, vF) * amt;
          gl_FragColor = vec4(mix(vec3(1.6, 1.2, 0.7), col * 1.6, vF) * a, a); }`,
    });
    this.embers = new THREE.Points(eg, this.emberMat); this.embers.frustumCulled = false; this.embers.renderOrder = 5;
    this.group.add(this.embers);
    // flare smoke: red-lit at the bottom, rising far above the rooftops
    this.smoke = new Smoke({ n: G.LOW ? 26 : 40, height: 150, size0: 3, size1: 30, speed: 9, wind: 0.18, color: 0x3a3436, glow: 0xff3a1a, glowAmt: 0.85, opacity: 0.38 });
    this.group.add(this.smoke.mesh);
    // base flare (bright pulsing sprite) + ground glow
    this.flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex(), color: new THREE.Color(3, 0.9, 0.5), blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }));
    this.flare.position.y = 0.6; this.flare.renderOrder = 6; this.group.add(this.flare);
    const gg = new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2);
    this.glow = new THREE.Mesh(gg, new THREE.MeshBasicMaterial({ map: softTex(), color: this.color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.glow.position.y = 0.06; this.glow.scale.setScalar(9); this.group.add(this.glow);
    this.t = 0; this.amt = 0; this.target = 1; this.visible = true; this.dist = 999;
    this.group.visible = false; G.scene.add(this.group);
  }
  setColor(hex) { this.color.setHex(hex); this.glow.material.color.setHex(hex); }
  place(x, y, z) { this.group.position.set(x, y, z); }
  show(on) { this.target = on ? 1 : 0; }
  update(dt) {
    this.t += dt; this.amt += (this.target - this.amt) * Math.min(1, dt * 1.5);
    const vis = this.amt > 0.01; this.group.visible = vis; if (!vis) return;
    const cam = G.camWorld, p = this.group.position;
    const d = Math.hypot(cam.x - p.x, cam.z - p.z); this.dist = d;
    // width grows with distance (about 0.5 deg wide at any range), fades out up close so the scene takes over
    const w = clamp(d * 0.0085, 0.9, 6);
    const nearFade = smooth(28, 85, d);
    this.beam.scale.set(w, 1, w);
    this.beamMat.uniforms.t.value = this.t; this.beamMat.uniforms.amt.value = this.amt * (0.25 + 0.75 * nearFade) * nearFade;
    this.emberMat.uniforms.t.value = this.t; this.emberMat.uniforms.W.value = w; this.emberMat.uniforms.amt.value = this.amt * nearFade;
    this.smoke.update(dt); this.smoke.mat.uniforms.fade.value = this.amt * (0.35 + 0.65 * smooth(20, 70, d));
    const fl = (0.85 + 0.25 * Math.sin(this.t * 17) * Math.sin(this.t * 5.3)) * this.amt;
    const fs = clamp(d * 0.02, 1.2, 6) * fl; this.flare.scale.set(fs, fs, 1); this.flare.material.opacity = 0.9 * nearFade + 0.25;
    this.glow.material.opacity = 0.5 * fl;
  }
  dispose() { G.scene.remove(this.group); }
}

// ------------------------------------------------------------------ small local crime marker (only when close)
export class CrimeMarker {
  constructor() {
    this.group = new THREE.Group();
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
    g.translate(64, 64); g.rotate(Math.PI / 4); g.fillStyle = 'rgba(255,170,40,0.95)'; g.fillRect(-34, -34, 68, 68);
    g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 6; g.strokeRect(-34, -34, 68, 68); g.rotate(-Math.PI / 4);
    g.fillStyle = '#111'; g.font = '900 64px system-ui, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('!', 0, 4);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    this.icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false })); this.icon.renderOrder = 7;
    this.group.add(this.icon);
    const pg = new THREE.CylinderGeometry(0.18, 0.18, 1, 10, 1, true); pg.translate(0, 0.5, 0);
    this.pillar = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ map: null, color: new THREE.Color(1, 0.55, 0.12), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.group.add(this.pillar);
    this.group.visible = false; G.scene.add(this.group); this.t = 0; this.a = 0;
  }
  // pos = the crime centre (or the runner); visible only within `range`
  update(dt, pos, active, range = 70) {
    this.t += dt;
    if (!pos) { this.a = 0; this.group.visible = false; return; }   // crime over: marker goes with it
    const d = pos ? Math.hypot(G.camWorld.x - pos.x, G.camWorld.z - pos.z) : 999;
    const want = active && pos && d < range && d > 4 ? smooth(range, range - 15, d) : 0;
    this.a += (want - this.a) * Math.min(1, dt * 4);
    this.group.visible = this.a > 0.02; if (!this.group.visible) return;
    this.group.position.set(pos.x, pos.y, pos.z);
    const s = clamp(d * 0.035, 0.6, 2.2) * (1 + 0.08 * Math.sin(this.t * 6));
    this.icon.position.y = 3.2 + s * 0.5 + Math.sin(this.t * 3) * 0.15; this.icon.scale.set(s, s, 1); this.icon.material.opacity = this.a;
    this.pillar.scale.set(clamp(d * 0.01, 0.6, 1.8), 2.6 + s * 0.4, clamp(d * 0.01, 0.6, 1.8)); this.pillar.material.opacity = 0.3 * this.a;
  }
}

// ------------------------------------------------------------------ off-screen chevron (faint, only when the target is behind / beside you)
export class Chevron {
  constructor() {
    const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(-0.6, 0.55); sh.lineTo(-0.38, 0.55); sh.lineTo(0.2, 0); sh.lineTo(-0.38, -0.55); sh.lineTo(-0.6, -0.55); sh.closePath();
    // two stacked chevrons
    const g1 = new THREE.ShapeGeometry(sh), g2 = g1.clone().translate(-0.45, 0, 0);
    const pos = new Float32Array([...g1.attributes.position.array, ...g2.attributes.position.array]);
    const idx = [...g1.index.array, ...Array.from(g2.index.array, i => i + g1.attributes.position.count)];
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx);
    this.mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.3, 0.15), transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false });
    this.mesh = new THREE.Mesh(geo, this.mat); this.mesh.renderOrder = 1001; this.mesh.frustumCulled = false; this.mesh.visible = false;
    G.camera.add(this.mesh); this.a = 0; this.t = 0;
  }
  setColor(hex) { this.mat.color.setHex(hex); }
  update(dt, target, active) {
    this.t += dt;
    let want = 0, ang = 0;
    if (active && target) {
      const cam = G.camera; cam.getWorldQuaternion(S.q);
      const d = S.a.copy(target).sub(G.camWorld); const dist = d.length();
      d.applyQuaternion(S.q.invert());   // camera space: -z forward
      const vr = G.mode === 'vr';
      const half = (vr ? 45 : cam.fov * 0.5) * Math.PI / 180, halfX = Math.atan(Math.tan(half) * (vr ? 1 : cam.aspect));
      const ax = Math.atan2(d.x, -d.z), ay = Math.atan2(d.y, Math.hypot(d.x, d.z));
      const off = d.z > 0 || Math.abs(ax) > halfX * 0.92 || Math.abs(ay) > half * 0.92;
      if (off && dist > 40) { want = 0.55; const l = Math.hypot(d.x, d.y) || 1; ang = Math.atan2(clamp(d.y / l, -0.45, 0.45), d.x / l || 1); }
      // place on an ellipse just inside the view edge
      const z = 0.6, ey = z * Math.tan(half) * 0.8, ex = z * Math.tan(halfX) * 0.86;
      this.mesh.position.set(Math.cos(ang) * ex, Math.sin(ang) * ey, -z);
      this.mesh.rotation.set(0, 0, ang);
      const s = vr ? 0.018 : 0.022; this.mesh.scale.set(s, s, s);
    }
    this.a += (want - this.a) * Math.min(1, dt * 5);
    this.mesh.visible = this.a > 0.02;
    this.mat.opacity = this.a * (0.75 + 0.25 * Math.sin(this.t * 5));
  }
}

// ------------------------------------------------------------------ web pin decal + wrap bands for KO'd criminals
let _gooMat = null;
export function gooDecal(tex) {
  if (!_gooMat) _gooMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: true });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), _gooMat); m.renderOrder = 1; return m;
}
const _wrapGeo = [];
export function wrapBands() {
  if (!_wrapGeo.length) for (const r of [0.36, 0.33, 0.24]) _wrapGeo.push(new THREE.TorusGeometry(r, 0.035, 5, 14).rotateX(Math.PI / 2));
  const mat = new THREE.MeshLambertMaterial({ color: 0xf2f2f2, emissive: 0x303030 });
  const g = new THREE.Group();
  [[0, -0.45], [1, 0.05], [2, 0.55]].forEach(([i, y]) => { const m = new THREE.Mesh(_wrapGeo[i], mat); m.position.y = y; m.rotation.z = (Math.random() - 0.5) * 0.4; g.add(m); });
  return g;
}

// ------------------------------------------------------------------ speed lines for launches (world-space streaks
// around you, parallel to the launch direction, sweeping past for ~0.45 s: shows where you are being flung)
export class SpeedLines {
  constructor(n = 36) {
    this.n = n; const pos = new Float32Array(n * 6), col = new Float32Array(n * 6);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.mesh = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 990; G.scene.add(this.mesh);
    this.t = 9; this.dir = new THREE.Vector3(); this.seeds = Array.from({ length: n }, () => [Math.random() * 6.28, 1.2 + Math.random() * 2.2, Math.random()]);
  }
  fire(dir, strength) { this.dir.copy(dir).normalize(); this.t = 0; this.k = clamp(strength / 17, 0.4, 1.3); this.mesh.visible = true; }
  update(dt) {
    if (this.t > 0.5) { this.mesh.visible = false; return; }
    this.t += dt;
    const d = this.dir, u = S.a.set(0, 1, 0); if (Math.abs(d.y) > 0.9) u.set(1, 0, 0);
    const b1 = S.b.crossVectors(d, u).normalize(), b2 = S.c.crossVectors(d, b1);
    const c = G.camWorld, pos = this.mesh.geometry.attributes.position.array, col = this.mesh.geometry.attributes.color.array;
    const fade = (1 - this.t / 0.5) * this.k;
    for (let i = 0; i < this.n; i++) {
      const [a, r, ph] = this.seeds[i];
      const along = 6 - ((this.t * 40 + ph * 12) % 12), len = 2.5 + ph * 2;
      const ox = Math.cos(a) * r, oy = Math.sin(a) * r;
      for (let k = 0; k < 2; k++) {
        const s = along - k * len, j = (i * 2 + k) * 3;
        pos[j] = c.x + b1.x * ox + b2.x * oy + d.x * s; pos[j + 1] = c.y + b1.y * ox + b2.y * oy + d.y * s; pos[j + 2] = c.z + b1.z * ox + b2.z * oy + d.z * s;
        const v = k ? 0 : 0.9 * fade; col[j] = v; col[j + 1] = v; col[j + 2] = v * 1.05;
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true; this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}
