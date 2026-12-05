import * as THREE from 'three';
import { Fx } from './fire.js';
import { groundH, groundNormal } from '../world/terrain.js';
import './vfx.js';

// Blood. Everything here is liquid, not light: alpha-blended, dark, wet.
//
//  droplets  flying drops, each stretched along its own screen-space velocity (motion blur), with a
//            round head, a tapered tail and a wet highlight; real gravity; when one reaches the ground
//            it leaves a splatter decal sized by the drop and stretched in its direction of travel
//  decals    blood on the ground: Blender-rendered splatters (tools/vfx/blood_splat.py), aligned to
//            the terrain, drying darker over ~20 s and fading out after ~30 s; pools grow under bodies
//  spray     the gush out of a hit: a Blender-rendered liquid flipbook (tools/vfx/blood_spray.py),
//            turned to the direction of the blow on screen (mirrored, never upside down)
//  bleed     a wound dripping for a while after a heavy hit
// GORE.on turns the blood off (settings); the hits then fall back to dust.

export const GORE = { on: true };
const R = Math.random;
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _t = new THREE.Vector3(), _b = new THREE.Vector3(), _p = new THREE.Vector3();

// colours (linear): blood, and Inkweaver's ink (black with a gold sheen)
const BLOOD = [0.115, 0.004, 0.005], INK = [0.02, 0.016, 0.014];

// ---------------------------------------------------------------- droplets
const DROP_VS = /* glsl */`
  attribute vec3 iP; attribute vec3 iV; attribute vec4 iC; attribute float iR;
  varying vec2 vUv; varying vec4 vC;
  void main(){
    vec4 a = viewMatrix * vec4(iP, 1.0);
    vec4 b = viewMatrix * vec4(iP - iV * 0.024, 1.0);          // ~24 ms of travel: motion blur
    vec2 d = a.xy - b.xy; float L = length(d);
    vec2 dir = L > 1e-5 ? d / L : vec2(0.0, -1.0);
    vec2 n = vec2(-dir.y, dir.x);
    float along = position.y + 0.5;                            // 0 tail .. 1 head
    vec4 p = mix(b, a, along);
    p.xy += dir * iR * (2.0 * along - 1.0);                    // round caps at both ends
    p.xy += n * position.x * 2.0 * iR;
    vUv = vec2(position.x * 2.0, along); vC = iC;
    gl_Position = projectionMatrix * p;
  }`;
const DROP_FS = /* glsl */`
  varying vec2 vUv; varying vec4 vC;
  void main(){
    float along = vUv.y;
    float w = mix(0.45, 1.0, smoothstep(0.0, 0.75, along));     // tapered tail, full head
    float q = abs(vUv.x) / w;
    float cap = smoothstep(1.0, 0.82, along) * smoothstep(0.0, 0.22, along);
    float a = smoothstep(1.0, 0.7, q) * cap * vC.a;
    if (a < 0.02) discard;
    vec3 col = vC.rgb * mix(1.0, 0.45, smoothstep(0.35, 1.0, q));            // darker at the rim (thickness)
    col += vec3(0.85, 0.72, 0.7) * exp(-pow((vUv.x + 0.38 * w) * 6.0, 2.0)) * smoothstep(0.45, 0.85, along) * 0.55;   // wet highlight
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

let QUAD = null;
const quad = () => QUAD || (QUAD = new THREE.PlaneGeometry(1, 1));

class Drops {
  constructor(scene, max, onLand) {
    this.max = max; this.n = 0; this.onLand = onLand;
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad().index; g.attributes.position = quad().attributes.position;
    const mk = (k) => new THREE.InstancedBufferAttribute(new Float32Array(max * k), k).setUsage(THREE.DynamicDrawUsage);
    this.aP = mk(3); this.aV = mk(3); this.aC = mk(4); this.aR = mk(1);
    g.setAttribute('iP', this.aP); g.setAttribute('iV', this.aV); g.setAttribute('iC', this.aC); g.setAttribute('iR', this.aR);
    g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: DROP_VS, fragmentShader: DROP_FS, transparent: true, depthWrite: false }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
    scene.add(this.mesh);
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3); this.r = new Float32Array(max);
    this.t = new Float32Array(max); this.c = new Float32Array(max * 3); this.ink = new Uint8Array(max);
  }
  add(x, y, z, vx, vy, vz, r, ink) {
    let i = this.n; if (i >= this.max) i = (R() * this.max) | 0; else this.n++;
    const i3 = i * 3;
    this.p[i3] = x; this.p[i3 + 1] = y; this.p[i3 + 2] = z; this.v[i3] = vx; this.v[i3 + 1] = vy; this.v[i3 + 2] = vz;
    this.r[i] = r; this.t[i] = 0; this.ink[i] = ink ? 1 : 0;
    const c = ink ? INK : BLOOD, k = 0.8 + R() * 0.4;
    this.c[i3] = c[0] * k; this.c[i3 + 1] = c[1] * k; this.c[i3 + 2] = c[2] * k;
  }
  _kill(i) {
    const j = --this.n; if (i === j) return;
    for (let k = 0; k < 3; k++) { this.p[i * 3 + k] = this.p[j * 3 + k]; this.v[i * 3 + k] = this.v[j * 3 + k]; this.c[i * 3 + k] = this.c[j * 3 + k]; }
    this.r[i] = this.r[j]; this.t[i] = this.t[j]; this.ink[i] = this.ink[j];
  }
  update(dt) {
    const P = this.aP.array, V = this.aV.array, C = this.aC.array, RR = this.aR.array;
    for (let i = 0; i < this.n; i++) {
      const i3 = i * 3;
      this.t[i] += dt;
      this.v[i3 + 1] -= 9.8 * dt;
      const dr = 1 - 0.35 * dt;
      this.v[i3] *= dr; this.v[i3 + 2] *= dr;
      this.p[i3] += this.v[i3] * dt; this.p[i3 + 1] += this.v[i3 + 1] * dt; this.p[i3 + 2] += this.v[i3 + 2] * dt;
      const gy = groundH(this.p[i3], this.p[i3 + 2]);
      if (this.p[i3 + 1] <= gy + 0.02 || this.t[i] > 3) {
        if (this.t[i] <= 3) this.onLand(this.p[i3], gy, this.p[i3 + 2], this.v[i3], this.v[i3 + 2], this.r[i], this.ink[i]);
        this._kill(i); i--;
      }
    }
    for (let i = 0; i < this.n; i++) {
      const i3 = i * 3, i4 = i * 4;
      P[i3] = this.p[i3]; P[i3 + 1] = this.p[i3 + 1]; P[i3 + 2] = this.p[i3 + 2];
      V[i3] = this.v[i3]; V[i3 + 1] = this.v[i3 + 1]; V[i3 + 2] = this.v[i3 + 2];
      C[i4] = this.c[i3]; C[i4 + 1] = this.c[i3 + 1]; C[i4 + 2] = this.c[i3 + 2]; C[i4 + 3] = Math.min(1, this.t[i] * 30);
      RR[i] = this.r[i];
    }
    this.mesh.geometry.instanceCount = this.n;
    this.aP.needsUpdate = this.aV.needsUpdate = this.aC.needsUpdate = this.aR.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- decals
const DECAL_VS = /* glsl */`
  attribute vec3 iC; attribute vec3 iT; attribute vec3 iB; attribute vec4 iD;   // centre, tangent, bitangent (half sizes), (variant, alpha, dryness, ink)
  uniform float uCols, uRows;
  varying vec2 vUv; varying vec4 vD;
  void main(){
    float c = mod(iD.x, uCols), r = floor(iD.x / uCols);
    vUv = vec2((c + uv.x) / uCols, 1.0 - (r + 1.0 - uv.y) / uRows);
    vD = iD;
    vec3 n = normalize(cross(iT, iB));
    vec3 p = iC + iT * position.x * 2.0 + iB * position.y * 2.0 + n * 0.03;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }`;
const DECAL_FS = /* glsl */`
  uniform sampler2D uTex;
  varying vec2 vUv; varying vec4 vD;
  void main(){
    vec4 t = texture2D(uTex, vUv);
    float a = t.a * vD.y;
    if (a < 0.02) discard;
    vec3 col = t.rgb * vec3(0.82, 0.7, 0.7) * mix(1.0, 0.42, vD.z);   // dark, and drying darker
    if (vD.w > 0.5) { float l = dot(t.rgb, vec3(0.3, 0.6, 0.1)); col = vec3(0.012, 0.01, 0.009) + vec3(1.0, 0.75, 0.3) * smoothstep(0.12, 0.5, l) * 0.6; }
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

class Decals {
  constructor(scene, max) {
    this.max = max; this.n = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad().index; g.attributes.position = quad().attributes.position; g.attributes.uv = quad().attributes.uv;
    const mk = (k) => new THREE.InstancedBufferAttribute(new Float32Array(max * k), k).setUsage(THREE.DynamicDrawUsage);
    this.aC = mk(3); this.aT = mk(3); this.aB = mk(3); this.aD = mk(4);
    g.setAttribute('iC', this.aC); g.setAttribute('iT', this.aT); g.setAttribute('iB', this.aB); g.setAttribute('iD', this.aD);
    g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const tex = new THREE.TextureLoader().load((import.meta.env.BASE_URL || '/') + 'fx/blood_splat.png');
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: DECAL_VS, fragmentShader: DECAL_FS, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      uniforms: { uTex: { value: tex }, uCols: { value: 4 }, uRows: { value: 2 } },
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.d = []; // { x, y, z, nx.., tx.., size0, size1, grow, t, life, variant, ink }
  }
  // dir: horizontal direction the splat was thrown (variants are rendered thrown toward +x)
  add(x, y, z, size, variant, dirx, dirz, o = {}) {
    if (this.d.length >= this.max) this.d.shift();
    groundNormal(x, z, _n);
    // tangent: the throw direction projected on the ground plane
    _t.set(dirx, 0, dirz); if (_t.lengthSq() < 1e-6) _t.set(R() - 0.5, 0, R() - 0.5);
    _t.addScaledVector(_n, -_t.dot(_n)).normalize();
    _b.crossVectors(_n, _t).normalize();
    this.d.push({ x, y: groundH(x, z), z, n: _n.clone(), tt: _t.clone(), bt: _b.clone(), s0: o.grow ? size * 0.15 : size, s1: size, grow: o.grow || 0,
      t: -(o.delay || 0), life: o.life || 32, v: variant, ink: o.ink ? 1 : 0, elong: o.elong || 1 });
  }
  update(dt) {
    const C = this.aC.array, T = this.aT.array, B = this.aB.array, D = this.aD.array;
    let w = 0;
    for (let i = 0; i < this.d.length; i++) {
      const e = this.d[i];
      e.t += dt;
      if (e.t >= e.life) { this.d.splice(i, 1); i--; continue; }
      if (e.t < 0) continue;
      const k = e.grow ? 1 - Math.pow(1 - Math.min(1, e.t / e.grow), 2.2) : 1;
      const s = (e.s0 + (e.s1 - e.s0) * k) * 0.5;
      const w3 = w * 3, w4 = w * 4;
      C[w3] = e.x; C[w3 + 1] = e.y; C[w3 + 2] = e.z;
      T[w3] = e.tt.x * s * e.elong; T[w3 + 1] = e.tt.y * s * e.elong; T[w3 + 2] = e.tt.z * s * e.elong;
      B[w3] = e.bt.x * s; B[w3 + 1] = e.bt.y * s; B[w3 + 2] = e.bt.z * s;
      D[w4] = e.v; D[w4 + 1] = Math.min(1, e.t * 20 + 0.3) * Math.min(1, (e.life - e.t) / 4); D[w4 + 2] = Math.min(1, e.t / 20); D[w4 + 3] = e.ink;
      w++;
    }
    this.mesh.geometry.instanceCount = w;
    this.aC.needsUpdate = this.aT.needsUpdate = this.aB.needsUpdate = this.aD.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- chunks
// small wet bits of flesh thrown out of the worst hits: tumbling, bouncing, sliding to a stop and
// staining the ground where they land; they lie there a while and then sink away
const CHUNK_COLS = [[0.2, 0.012, 0.012], [0.12, 0.006, 0.008], [0.3, 0.05, 0.045], [0.07, 0.004, 0.005], [0.42, 0.13, 0.1]];
class Chunks {
  constructor(scene, max, onLand) {
    this.max = max; this.onLand = onLand; this.list = [];
    const geos = [];
    for (let v = 0; v < 3; v++) {
      const g = new THREE.IcosahedronGeometry(1, v === 2 ? 1 : 0);
      const pa = g.attributes.position;
      // lumpy, torn shapes
      const seen = new Map();
      for (let i = 0; i < pa.count; i++) {
        const key = Math.round(pa.getX(i) * 1e3) + ',' + Math.round(pa.getY(i) * 1e3) + ',' + Math.round(pa.getZ(i) * 1e3);
        let k = seen.get(key); if (k === undefined) { k = 0.62 + R() * 0.6; seen.set(key, k); }
        pa.setXYZ(i, pa.getX(i) * k * (v === 1 ? 1.5 : 1), pa.getY(i) * k * (v === 1 ? 0.6 : 0.85), pa.getZ(i) * k);
      }
      g.computeVertexNormals();
      geos.push(g);
    }
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.0, flatShading: false });
    this.meshes = geos.map((g) => {
      const m = new THREE.InstancedMesh(g, mat, Math.ceil(max / 3));
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.ceil(max / 3) * 3), 3);
      m.count = 0; m.frustumCulled = false; m.castShadow = false;
      scene.add(m);
      return m;
    });
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.s = new THREE.Vector3();
  }
  add(p, v, size) {
    if (this.list.length >= this.max) this.list.shift();
    const c = CHUNK_COLS[(R() * CHUNK_COLS.length) | 0];
    this.list.push({ p: p.clone(), v: v.clone(), size, rot: new THREE.Vector3(R() * 6, R() * 6, R() * 6), spin: new THREE.Vector3((R() - 0.5) * 22, (R() - 0.5) * 22, (R() - 0.5) * 22),
      t: 0, life: 14 + R() * 10, geo: (R() * 3) | 0, col: c, rest: false, landed: false });
  }
  update(dt) {
    const counts = [0, 0, 0];
    for (let i = 0; i < this.list.length; i++) {
      const c = this.list[i];
      c.t += dt;
      if (c.t > c.life) { this.list.splice(i, 1); i--; continue; }
      if (!c.rest) {
        c.v.y -= 9.8 * dt;
        c.p.addScaledVector(c.v, dt);
        c.rot.addScaledVector(c.spin, dt);
        const gy = groundH(c.p.x, c.p.z) + c.size * 0.45;
        if (c.p.y < gy) {
          c.p.y = gy;
          if (!c.landed) { c.landed = true; this.onLand(c.p, c.v, c.size); }
          if (Math.abs(c.v.y) < 1.2) { c.v.set(c.v.x * 0.5, 0, c.v.z * 0.5); if (Math.hypot(c.v.x, c.v.z) < 0.15) c.rest = true; }
          else { c.v.y *= -0.28; c.v.x *= 0.55; c.v.z *= 0.55; c.spin.multiplyScalar(0.5); }
        }
      }
      const mesh = this.meshes[c.geo], k = counts[c.geo]++;
      if (k >= mesh.instanceMatrix.count) continue;
      const sink = Math.max(0, (c.t - (c.life - 3)) / 3);
      this.s.setScalar(c.size * (1 - sink * 0.9));
      this.q.setFromEuler(this.e.set(c.rot.x, c.rot.y, c.rot.z));
      this.m4.compose(this.s.y > 0 ? c.p : c.p, this.q, this.s);
      if (sink > 0) this.m4.elements[13] -= sink * c.size;
      mesh.setMatrixAt(k, this.m4);
      mesh.instanceColor.setXYZ(k, c.col[0], c.col[1], c.col[2]);
    }
    this.meshes.forEach((m, i) => { m.count = counts[i]; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; });
  }
}

Object.assign(Fx.prototype, {
  _gore() {
    if (this.gore) return this.gore;
    const big = this.fire.max >= 3500;
    const G = this.gore = { low: !big, clock: 0, recent: [] };
    G.decals = new Decals(this.scene, big ? 170 : 60);
    // a drop reaching the ground leaves a splat: bigger drops, bigger splats, stretched the way it flew
    G.drops = new Drops(this.scene, big ? 700 : 260, (x, y, z, vx, vz, r, ink) => {
      if (R() > (big ? 0.55 : 0.3) && r < 0.022) return;   // the smallest drops mostly just vanish
      const hs = Math.hypot(vx, vz);
      const variant = hs > 1.2 ? [1, 2, 3, 5][(R() * 4) | 0] : [0, 4][(R() * 2) | 0];
      G.decals.add(x, y, z, Math.min(0.9, 0.12 + r * 11) * (0.8 + R() * 0.4), variant, vx, vz, { ink, elong: 1 + Math.min(0.6, hs * 0.08) });
    });
    // flesh chunks: a wet smear where each one lands
    G.chunks = new Chunks(this.scene, big ? 60 : 24, (p, v, size) => {
      G.decals.add(p.x, p.y, p.z, 0.25 + size * 5, [1, 2, 3, 5][(R() * 4) | 0], v.x, v.z, { elong: 1.2 + Math.min(0.8, Math.hypot(v.x, v.z) * 0.12) });
    });
    this.effects.push({ update: (dt, cam) => { if (cam) this.cam = cam; G.clock += dt; G.drops.update(dt); G.decals.update(dt); G.chunks.update(dt); return true; } });
    return G;
  },

  // the angle (and mirror) that turns a sprite drawn travelling toward screen-right into `dir` on screen
  _screenTurn(p, dir) {
    const cam = this.cam;
    if (!cam) return { rot: 0, flip: R() < 0.5 ? 1 : 0, along: 1 };
    _p.copy(p).project(cam); _v.copy(p).addScaledVector(dir, 0.5).project(cam);
    const dx = (_v.x - _p.x) * cam.aspect, dy = _v.y - _p.y, L = Math.hypot(dx, dy);
    const clamp = (a) => Math.max(-0.75, Math.min(0.75, a));
    if (L < 0.01) return { rot: (R() - 0.5) * 0.6, flip: R() < 0.5 ? 1 : 0, along: 0 };
    return dx >= 0 ? { rot: clamp(Math.atan2(dy, dx)), flip: 0, along: Math.min(1, L * 6) } : { rot: -clamp(Math.atan2(dy, -dx)), flip: 1, along: Math.min(1, L * 6) };
  },

  // blood out of a hit at p, thrown along dir. power: 0.5 a jab .. 1.5 a heavy blow .. 3 a kill
  // was there a blood hit within r of p in the last `age` seconds? (spell gore skips a melee hit's victim)
  goreRecent(p, r = 1.5, age = 0.3) {
    const G = this._gore(), t = G.clock;
    for (const h of G.recent) if (t - h.t < age && h.p.distanceToSquared(p) < r * r) return true;
    return false;
  },

  bloodHit(p, dir, power = 1, o = {}) {
    if (!GORE.on) return;
    const G = this._gore(), ink = !!o.ink;
    G.recent.push({ p: p.clone(), t: G.clock }); if (G.recent.length > 12) G.recent.shift();
    const d = _v.set(dir.x, dir.y || 0, dir.z); if (d.lengthSq() < 1e-6) d.set(0, 0, 1); d.normalize();
    const D = d.clone();
    // the gush: the liquid flipbook, turned to the blow on screen
    const tr = this._screenTurn(p, D);
    const sz = 0.5 + power * 0.32;
    this.sheet(tr.along > 0.35 ? 'bloodSpray' : 'bloodBurst', { p: p.clone().addScaledVector(D, 0.05), life: 0.34 + power * 0.06, size0: sz, size1: sz * 1.12, rot: tr.rot, flip: tr.flip, spin: 0, drag: 0, look: ink ? 'inkLiquid' : 'blood' });
    if (power >= 1.2) {
      const t2 = this._screenTurn(p, D.clone().add(_n.set((R() - 0.5) * 1.2, 0.6, (R() - 0.5) * 1.2)).normalize());
      this.sheet('bloodBurst', { p: p.clone(), life: 0.4, size0: sz * 0.8, size1: sz * 0.95, rot: t2.rot, flip: t2.flip, spin: 0, drag: 0, look: ink ? 'inkLiquid' : 'blood', delay: 0.02 });
    }
    // flying drops: most thrown along the blow, a few back and up
    const n = Math.round((18 + power * 30) * (G.low ? 0.5 : 1));
    for (let k = 0; k < n; k++) {
      const back = R() < 0.18;
      let x = (R() - 0.5) * 1.1, y = R() * 0.9 - 0.1, z = (R() - 0.5) * 1.1;
      x += D.x * (back ? -0.6 : 1.4); y += D.y * 1.4 + 0.35; z += D.z * (back ? -0.6 : 1.4);
      const l = Math.hypot(x, y, z) || 1, sp = (1.6 + R() * 3.6) * (0.75 + power * 0.25);
      const r = (0.008 + R() * R() * 0.034) * (0.8 + power * 0.2);
      G.drops.add(p.x + (R() - 0.5) * 0.08, p.y + (R() - 0.5) * 0.08, p.z + (R() - 0.5) * 0.08, x / l * sp, y / l * sp, z / l * sp, r, ink);
    }
    // a faint mist of it hanging in the air for a moment
    this.sheet('volPuff', { p: p.clone().addScaledVector(D, 0.2), v: D.clone().multiplyScalar(1.2 + power), life: 0.45 + power * 0.12, size0: 0.25 + power * 0.15, size1: 0.5 + power * 0.3, look: ink ? 'inkMist' : 'bloodMist', alpha: 0.7, drag: 3, grav: -0.3 });
  },

  // bits of flesh torn out of a brutal hit
  goreChunks(p, dir, n = 4, power = 1) {
    if (!GORE.on) return;
    const G = this._gore();
    n = Math.round(n * (G.low ? 0.5 : 1));
    for (let k = 0; k < n; k++) {
      const sp = (2.5 + R() * 4.5) * (0.7 + power * 0.3);
      _v.set(dir.x + (R() - 0.5) * 1.3, 0.35 + R() * 0.9 + (dir.y || 0), dir.z + (R() - 0.5) * 1.3).normalize().multiplyScalar(sp);
      G.chunks.add(_p.set(p.x + (R() - 0.5) * 0.1, p.y + (R() - 0.5) * 0.1, p.z + (R() - 0.5) * 0.1), _v, 0.022 + R() * R() * 0.05);
    }
  },

  // arterial bleeding: the wound pumps out jets of blood with the heartbeat for a few seconds
  spurt(getPos, dir, dur = 1.6, power = 1, ink = false) {
    if (!GORE.on) return;
    const G = this._gore();
    const D = new THREE.Vector3(dir.x, 0, dir.z); if (D.lengthSq() < 1e-6) D.set(0, 0, 1); D.normalize();
    let t = 0, beat = 0;
    this.effects.push({ update: (dt) => {
      t += dt; beat -= dt;
      if (beat <= 0) {
        beat = 0.34 + R() * 0.08;
        const q = getPos(_t); if (!q) return false;
        const k = (1 - t / dur) * power;
        const n = Math.round((G.low ? 6 : 14) * k + 2);
        for (let i = 0; i < n; i++) {
          const sp = (2.2 + R() * 2.6) * (0.6 + k * 0.5);
          G.drops.add(q.x, q.y, q.z, (D.x + (R() - 0.5) * 0.35) * sp, (0.45 + R() * 0.5) * sp * 0.7, (D.z + (R() - 0.5) * 0.35) * sp, 0.012 + R() * 0.02, ink);
        }
        if (k > 0.35) {
          const tr = this._screenTurn(q, D);
          this.sheet('bloodSpray', { p: q.clone().addScaledVector(D, 0.06), life: 0.26, size0: 0.22 + k * 0.18, size1: 0.3 + k * 0.22, rot: tr.rot, flip: tr.flip, spin: 0, drag: 0, look: ink ? 'inkLiquid' : 'blood' });
        }
      }
      return t < dur;
    } });
  },

  // a drop or two falling off a badly hurt fighter (they leave a trail on the ground)
  bloodDrip(p, vel) {
    if (!GORE.on) return;
    const G = this._gore();
    const n = 1 + ((R() * 2) | 0);
    for (let k = 0; k < n; k++) G.drops.add(p.x + (R() - 0.5) * 0.18, p.y - 0.1 - R() * 0.2, p.z + (R() - 0.5) * 0.18, (vel ? vel.x * 0.25 : 0) + (R() - 0.5) * 0.3, -0.5 - R(), (vel ? vel.z * 0.25 : 0) + (R() - 0.5) * 0.3, 0.022 + R() * 0.012, false);
  },

  // a wound that keeps dripping for a while: getPos(out) → the wound's world position
  bleed(getPos, dur = 1.6, rate = 1, ink = false) {
    if (!GORE.on) return;
    const G = this._gore();
    let t = 0, acc = 0;
    this.effects.push({ update: (dt) => {
      t += dt; acc += dt * rate * (G.low ? 7 : 14) * (1 - t / dur);
      while (acc >= 1) {
        acc -= 1;
        const q = getPos(_p); if (!q) return false;
        G.drops.add(q.x + (R() - 0.5) * 0.1, q.y + (R() - 0.5) * 0.1, q.z + (R() - 0.5) * 0.1, (R() - 0.5) * 0.5, -0.3 - R() * 0.6, (R() - 0.5) * 0.5, 0.008 + R() * 0.014, ink);
      }
      return t < dur;
    } });
  },

  // a pool spreading out under a body
  bloodPool(p, r = 1.3, delay = 0.3, ink = false) {
    if (!GORE.on) return;
    const G = this._gore();
    G.decals.add(p.x + (R() - 0.5) * 0.2, p.y, p.z + (R() - 0.5) * 0.2, r * 2, 6 + ((R() * 2) | 0), R() - 0.5, R() - 0.5, { grow: 2.6, delay, life: 40, ink });
  },

  // a kill: a big burst both ways, drops everywhere, and a pool under the body
  goreDeath(p, dir, ink = false) {
    if (!GORE.on) return;
    const c = p.clone(); c.y += 1.1;
    this.bloodHit(c, dir, 2.8, { ink });
    this.bloodHit(c.clone().addScaledVector(UPV, 0.3), _n.set(-dir.x * 0.5, 0.8, -dir.z * 0.5), 1.6, { ink });
    this.bloodHit(c.clone().addScaledVector(UPV, -0.35), _n.set(dir.z, 0.2, -dir.x), 1.2, { ink });
    if (!ink) this.goreChunks(c, dir, 12, 1.6);
    // the body keeps pumping blood out where it falls, and it spreads into a wide pool
    const at = c.clone();
    this.spurt((out) => out.copy(at).addScaledVector(UPV, -0.6), dir, 2.4, 1.3, ink);
    this.bloodPool(p, 2.1, 0.5, ink);
    this.bloodPool(p.clone().addScaledVector(dir, 0.9), 1.4, 1.1, ink);
    this.bloodPool(p.clone().addScaledVector(dir, -0.5), 1.1, 1.8, ink);
  },
});
const UPV = new THREE.Vector3(0, 1, 0);
