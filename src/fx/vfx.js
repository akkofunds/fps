import * as THREE from 'three';
import { Fx } from './fire.js';
import { fxTex } from './fxtex.js';

// VFX v2: the shared building blocks every move's effects are made from.
//
//  sheet()   flipbook sprites: Blender-rendered sequences (public/fx/*.png, tools/vfx/) played on
//            camera-facing quads, many per draw call. Smoke frames are lighting + alpha, cel-shaded
//            here into 3 hard bands and coloured per element; fire frames are emission intensity,
//            mapped through a 3-stop colour ramp. Frames cross-fade, so 64 frames read as smooth.
//  streaks() velocity-stretched sparks: thin bright lines along the direction of travel, with drag
//            and gravity, the classic anime impact spray.
//  shock()   a screen-facing shock ring: a thin hot band that races outward and thins, with a faint
//            refracted rim; plus flat ground rings for slams.
//  flare()   a short lens flash at a hit (cross + soft halo), never a flat disc.
// All of it is pooled and instanced: one draw call per kind no matter how many are live.

const R = Math.random;
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = new THREE.Vector3();
const _right = new THREE.Vector3(), _up = new THREE.Vector3(), _fwd = new THREE.Vector3();

// ---------------------------------------------------------------- textures
const sheetTex = fxTex;
// the flipbooks (tools/vfx/*.py → pack_atlas.py): 8×8 cells, 64 frames
export const SHEETS = {
  // volumetric smoke (smoke_vol.py): white, lit, self-shadowed; tinted per use
  volBurst: { tex: 'smoke_vol_burst', cols: 8, rows: 8, frames: 64, kind: 'smoke' },
  volPuff: { tex: 'smoke_vol_puff', cols: 8, rows: 8, frames: 64, kind: 'smoke' },
  volColumn: { tex: 'smoke_vol_column', cols: 8, rows: 8, frames: 64, kind: 'smoke' },
  // blood (blood_spray.py): the real liquid colour
  // (pivot: where in the frame the liquid comes from, in quad units from the centre: the spray is
  //  rendered leaving the left side of its frame)
  bloodSpray: { tex: 'blood_spray', cols: 8, rows: 4, frames: 32, kind: 'liquid', srgb: true, pivot: -0.4 },
  bloodBurst: { tex: 'blood_burst', cols: 8, rows: 4, frames: 32, kind: 'liquid', srgb: true, pivot: -0.13 },
  // fire (fire_flip.py): emission intensity through a colour ramp
  fireBall: { tex: 'fire_ball', cols: 8, rows: 8, frames: 64, kind: 'fire' },
  fireLoop: { tex: 'fire_loop', cols: 8, rows: 8, frames: 64, kind: 'fire', loop: true },
};
// older names still used by some recipes
SHEETS.smokeBurst = SHEETS.volBurst; SHEETS.smokePuff = SHEETS.volPuff; SHEETS.dust = SHEETS.volPuff;

// colour looks for the sheets
//  smoke: lit / mid / shadow band colours (+ a rim tint along the lit edge)
//  fire:  ramp low / mid / high (intensity 0..1 → colour), HDR so the hot core blooms
export const LOOK = {
  dust: { kind: 'smoke', lit: [0.56, 0.5, 0.41], dark: [0.24, 0.21, 0.17], alpha: 0.6 },
  dirt: { kind: 'smoke', lit: [0.6, 0.5, 0.38], dark: [0.2, 0.16, 0.12], alpha: 0.9 },
  smoke: { kind: 'smoke', lit: [0.62, 0.6, 0.58], dark: [0.13, 0.125, 0.12], alpha: 0.9 },
  darkSmoke: { kind: 'smoke', lit: [0.3, 0.28, 0.27], dark: [0.04, 0.038, 0.036], alpha: 0.95 },
  fireSmoke: { kind: 'smoke', lit: [0.42, 0.36, 0.32], dark: [0.06, 0.05, 0.045], alpha: 0.95 },
  steam: { kind: 'smoke', lit: [1.0, 1.0, 1.0], dark: [0.55, 0.58, 0.62], alpha: 0.6 },
  frost: { kind: 'smoke', lit: [0.74, 0.8, 0.86], dark: [0.38, 0.46, 0.56], alpha: 0.42 },
  bloodMist: { kind: 'smoke', lit: [0.32, 0.02, 0.02], dark: [0.09, 0.0, 0.005], alpha: 0.45 },
  inkMist: { kind: 'smoke', lit: [0.1, 0.085, 0.07], dark: [0.01, 0.008, 0.007], alpha: 0.6 },
  ink: { kind: 'smoke', lit: [0.16, 0.13, 0.1], dark: [0.012, 0.01, 0.008], alpha: 0.9 },
  cursed: { kind: 'smoke', lit: [0.35, 0.45, 0.75], dark: [0.02, 0.03, 0.09], alpha: 0.85 },
  void: { kind: 'smoke', lit: [0.42, 0.3, 0.6], dark: [0.04, 0.02, 0.08], alpha: 0.85 },
  crimson: { kind: 'smoke', lit: [0.55, 0.12, 0.1], dark: [0.08, 0.01, 0.015], alpha: 0.9 },
  white: { kind: 'smoke', lit: [0.85, 0.85, 0.86], dark: [0.35, 0.36, 0.4], alpha: 0.6 },
  blood: { kind: 'liquid' },
  inkLiquid: { kind: 'liquid', ink: true },
  fire: { kind: 'fire', lo: [0.42, 0.04, 0.0], md: [1.05, 0.34, 0.04], hi: [1.55, 1.08, 0.5] },
  blueFire: { kind: 'fire', lo: [0.02, 0.15, 0.9], md: [0.3, 1.2, 3.0], hi: [2.4, 3.0, 3.6] },
  ice: { kind: 'fire', lo: [0.05, 0.35, 0.9], md: [0.6, 1.8, 3.0], hi: [2.8, 3.4, 3.8] },
  gold: { kind: 'fire', lo: [0.6, 0.25, 0.0], md: [2.4, 1.5, 0.35], hi: [3.6, 3.2, 2.0] },
  crimsonFire: { kind: 'fire', lo: [0.5, 0.0, 0.05], md: [2.6, 0.25, 0.3], hi: [3.6, 2.2, 2.0] },
  cursedFire: { kind: 'fire', lo: [0.05, 0.1, 0.8], md: [0.6, 1.3, 3.4], hi: [2.6, 3.0, 3.8] },
  purpleFire: { kind: 'fire', lo: [0.25, 0.0, 0.6], md: [1.6, 0.5, 3.2], hi: [3.2, 2.6, 3.8] },
};

// ---------------------------------------------------------------- flipbook batch
const SHEET_VS = /* glsl */`
  attribute vec4 iPos;      // xyz, size
  attribute vec4 iAnim;     // frame (float), rotation, alpha, 0
  attribute vec3 iLit; attribute vec3 iMid; attribute vec3 iDark;
  uniform float uCols, uRows, uFrames, uPivot;
  varying vec2 vUv0; varying vec2 vUv1; varying float vMix; varying float vAlpha;
  varying vec3 vLit; varying vec3 vMid; varying vec3 vDark; varying float vViewZ; varying vec2 vQ;
  vec2 cellUv(float f, vec2 uv) {
    float c = mod(f, uCols), r = floor(f / uCols);
    return vec2((c + uv.x) / uCols, 1.0 - (r + 1.0 - uv.y) / uRows);
  }
  void main(){
    float f = clamp(iAnim.x, 0.0, uFrames - 1.001);
    float f0 = floor(f);
    vUv0 = cellUv(f0, uv); vUv1 = cellUv(min(f0 + 1.0, uFrames - 1.0), uv); vMix = f - f0;
    vAlpha = iAnim.z; vLit = iLit; vMid = iMid; vDark = iDark; vQ = uv - 0.5;
    vec4 mv = viewMatrix * vec4(iPos.xyz, 1.0);
    float c = cos(iAnim.y), s = sin(iAnim.y);
    vec2 p = (position.xy - vec2(uPivot, 0.0)) * iPos.w;   // the frame's pivot sits on the instance position
    if (iAnim.w > 0.5) p.x = -p.x;                     // mirrored (a spray thrown toward screen-left)
    mv.xy += vec2(p.x * c - p.y * s, p.x * s + p.y * c);
    vViewZ = -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;
// volumetric smoke: the rendered lighting (straight alpha) between the shadowed and lit tints
const SMOKE_FS = /* glsl */`
  uniform sampler2D uTex; uniform float uSoft; uniform vec3 uRim;
  varying vec2 vUv0; varying vec2 vUv1; varying float vMix; varying float vAlpha;
  varying vec3 vLit; varying vec3 vMid; varying vec3 vDark; varying float vViewZ; varying vec2 vQ;
  void main(){
    vec4 t = mix(texture2D(uTex, vUv0), texture2D(uTex, vUv1), vMix);
    if (t.a < 0.004) discard;
    float l = clamp(t.r, 0.0, 1.0);
    vec3 col = mix(vDark, vLit, smoothstep(0.0, 1.0, l));
    float al = t.a * vAlpha * smoothstep(0.5, 0.4, max(abs(vQ.x), abs(vQ.y)));
    gl_FragColor = vec4(col, al);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
// liquid (blood, ink): the rendered colour itself; ink turns it black with a gold sheen
const LIQUID_FS = /* glsl */`
  uniform sampler2D uTex;
  varying vec2 vUv0; varying vec2 vUv1; varying float vMix; varying float vAlpha;
  varying vec3 vLit; varying vec3 vMid; varying vec3 vDark; varying float vViewZ; varying vec2 vQ;
  void main(){
    vec4 t = mix(texture2D(uTex, vUv0), texture2D(uTex, vUv1), vMix);
    float al = t.a * vAlpha * smoothstep(0.5, 0.44, max(abs(vQ.x), abs(vQ.y)));
    if (al < 0.02) discard;
    vec3 col = t.rgb * vec3(1.7, 1.0, 1.0);   // a deeper, redder red under the warm daylight
    if (vMid.x > 0.5) { float l = dot(t.rgb, vec3(0.3, 0.6, 0.1)); col = vec3(0.012, 0.01, 0.009) + vec3(1.0, 0.78, 0.35) * smoothstep(0.08, 0.4, l) * 0.8; }
    gl_FragColor = vec4(col, al);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
// fire: intensity through a 3-stop ramp, additive (premultiplied by intensity)
const FIRE_FS = /* glsl */`
  uniform sampler2D uTex;
  varying vec2 vUv0; varying vec2 vUv1; varying float vMix; varying float vAlpha;
  varying vec3 vLit; varying vec3 vMid; varying vec3 vDark; varying float vViewZ; varying vec2 vQ;
  void main(){
    float i = mix(texture2D(uTex, vUv0).r, texture2D(uTex, vUv1).r, vMix);
    i *= smoothstep(0.5, 0.4, max(abs(vQ.x), abs(vQ.y)));
    if (i < 0.01) discard;
    // lo (dark red edge) → md (orange body) → hi (white-yellow core)
    vec3 col = mix(vDark, vMid, smoothstep(0.05, 0.5, i));
    col = mix(col, vLit, smoothstep(0.7, 1.0, i) * 0.85);
    float al = pow(i, 0.85) * vAlpha;
    gl_FragColor = vec4(col * al, al * 0.85);   // premultiplied: adds light, and body over what is behind (overlaps converge, no white-out)
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

let QUADG = null;
const quadGeo = () => QUADG || (QUADG = new THREE.PlaneGeometry(1, 1));

class SheetBatch {
  constructor(scene, sheet, max) {
    this.sheet = sheet; this.max = max; this.n = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.index = quadGeo().index; g.attributes.position = quadGeo().attributes.position; g.attributes.uv = quadGeo().attributes.uv;
    const mk = (n) => new THREE.InstancedBufferAttribute(new Float32Array(max * n), n).setUsage(THREE.DynamicDrawUsage);
    this.aPos = mk(4); this.aAnim = mk(4); this.aLit = mk(3); this.aMid = mk(3); this.aDark = mk(3);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iAnim', this.aAnim); g.setAttribute('iLit', this.aLit); g.setAttribute('iMid', this.aMid); g.setAttribute('iDark', this.aDark);
    g.instanceCount = 0;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const fire = sheet.kind === 'fire';
    this.mat = new THREE.ShaderMaterial({
      vertexShader: SHEET_VS, fragmentShader: fire ? FIRE_FS : sheet.kind === 'liquid' ? LIQUID_FS : SMOKE_FS,
      uniforms: { uTex: { value: sheetTex(sheet.tex, !!sheet.srgb) }, uCols: { value: sheet.cols }, uRows: { value: sheet.rows }, uFrames: { value: sheet.frames }, uPivot: { value: sheet.pivot || 0 }, uSoft: { value: 1 }, uRim: { value: new THREE.Color(0, 0, 0) } },
      transparent: true, depthWrite: false,
      blending: fire ? THREE.CustomBlending : THREE.NormalBlending,
      ...(fire ? { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation } : {}),
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = fire ? 7 : sheet.kind === 'liquid' ? 6 : 5;
    scene.add(this.mesh);
    // per-particle state
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.t = new Float32Array(max); this.life = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max);
    this.rot = new Float32Array(max); this.spin = new Float32Array(max);
    this.drag = new Float32Array(max); this.grav = new Float32Array(max);
    this.a = new Float32Array(max); this.f0 = new Float32Array(max); this.f1 = new Float32Array(max); this.flip = new Float32Array(max);
    this.cl = new Float32Array(max * 9);
  }
  add(o) {
    let i = this.n;
    if (i >= this.max) { // full: replace the oldest
      let best = 0, bt = -1;
      for (let k = 0; k < this.max; k++) { const r = this.t[k] / this.life[k]; if (r > bt) { bt = r; best = k; } }
      i = best;
    } else this.n++;
    const i3 = i * 3;
    this.p[i3] = o.p.x; this.p[i3 + 1] = o.p.y; this.p[i3 + 2] = o.p.z;
    this.v[i3] = o.v ? o.v.x : 0; this.v[i3 + 1] = o.v ? o.v.y : 0; this.v[i3 + 2] = o.v ? o.v.z : 0;
    this.t[i] = -(o.delay || 0); this.life[i] = o.life || 1;
    this.s0[i] = o.size0 ?? o.size ?? 1; this.s1[i] = o.size1 ?? (o.size ?? 1) * 1.15;
    this.rot[i] = o.rot ?? R() * 6.283; this.spin[i] = o.spin ?? (R() - 0.5) * 0.6;
    this.drag[i] = o.drag ?? 1.5; this.grav[i] = o.grav ?? 0;
    this.a[i] = o.alpha ?? 1; this.f0[i] = o.f0 ?? 0; this.f1[i] = o.f1 ?? this.sheet.frames - 1; this.flip[i] = o.flip ? 1 : 0;
    const L = o.look, i9 = i * 9;
    const c = L.kind === 'fire' ? [L.hi, L.md, L.lo] : L.kind === 'liquid' ? [[1, 1, 1], [L.ink ? 1 : 0, 0, 0], [0, 0, 0]] : [L.lit, L.mid || L.lit, L.dark];
    for (let k = 0; k < 3; k++) { this.cl[i9 + k] = c[0][k]; this.cl[i9 + 3 + k] = c[1][k]; this.cl[i9 + 6 + k] = c[2][k]; }
    if (L.rim) this.mat.uniforms.uRim.value.setRGB(...L.rim);
    if (L.alpha !== undefined) this.a[i] *= L.alpha;
  }
  update(dt) {
    const P = this.aPos.array, A = this.aAnim.array, CL = this.aLit.array, CM = this.aMid.array, CD = this.aDark.array;
    let w = 0;
    for (let i = 0; i < this.n; i++) {
      this.t[i] += dt;
      if (this.t[i] >= this.life[i]) { this._kill(i); i--; continue; }
    }
    for (let i = 0; i < this.n; i++) {
      const i3 = i * 3, i9 = i * 9;
      if (this.t[i] < 0) continue; // delayed: not drawn yet
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.v[i3] *= dr; this.v[i3 + 1] = this.v[i3 + 1] * dr + this.grav[i] * dt; this.v[i3 + 2] *= dr;
      this.p[i3] += this.v[i3] * dt; this.p[i3 + 1] += this.v[i3 + 1] * dt; this.p[i3 + 2] += this.v[i3 + 2] * dt;
      this.rot[i] += this.spin[i] * dt;
      const k = this.t[i] / this.life[i];
      const w4 = w * 4, w3 = w * 3;
      P[w4] = this.p[i3]; P[w4 + 1] = this.p[i3 + 1]; P[w4 + 2] = this.p[i3 + 2];
      P[w4 + 3] = this.s0[i] + (this.s1[i] - this.s0[i]) * (1 - Math.pow(1 - k, 2));
      A[w4] = this.f0[i] + (this.f1[i] - this.f0[i]) * (this.sheet.loop ? (this.t[i] * 30 / 64) % 1 : k);
      A[w4 + 1] = this.rot[i]; A[w4 + 2] = this.a[i] * Math.min(1, k * 12) * (this.sheet.kind === 'fire' ? 1 - Math.max(0, k - 0.8) / 0.2 : 1); A[w4 + 3] = this.flip[i];
      for (let q = 0; q < 3; q++) { CL[w3 + q] = this.cl[i9 + q]; CM[w3 + q] = this.cl[i9 + 3 + q]; CD[w3 + q] = this.cl[i9 + 6 + q]; }
      w++;
    }
    this.mesh.geometry.instanceCount = w;
    this.aPos.needsUpdate = this.aAnim.needsUpdate = this.aLit.needsUpdate = this.aMid.needsUpdate = this.aDark.needsUpdate = true;
  }
  _kill(i) {
    const j = --this.n;
    if (i === j) return;
    const c3 = (arr) => { arr[i * 3] = arr[j * 3]; arr[i * 3 + 1] = arr[j * 3 + 1]; arr[i * 3 + 2] = arr[j * 3 + 2]; };
    c3(this.p); c3(this.v);
    for (const arr of [this.t, this.life, this.s0, this.s1, this.rot, this.spin, this.drag, this.grav, this.a, this.f0, this.f1, this.flip]) arr[i] = arr[j];
    for (let k = 0; k < 9; k++) this.cl[i * 9 + k] = this.cl[j * 9 + k];
  }
  dispose() { this.mesh.parent && this.mesh.parent.remove(this.mesh); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

// ---------------------------------------------------------------- velocity-stretched sparks
// Each spark is a thin quad from its position back along its velocity (length grows with speed),
// bright core, soft sides, additive. One draw call.
const STREAK_VS = /* glsl */`
  attribute vec3 iP; attribute vec3 iV; attribute vec4 iC; attribute vec2 iW;   // width, length scale
  varying vec4 vC; varying vec2 vUv;
  void main(){
    vec3 tail = iP - iV * iW.y;
    vec4 a = viewMatrix * vec4(iP, 1.0), b = viewMatrix * vec4(tail, 1.0);
    vec2 d = a.xy - b.xy; float L = length(d);
    vec2 dir = L > 1e-5 ? d / L : vec2(0.0, 1.0);
    vec2 n = vec2(-dir.y, dir.x);
    // position.x: -0.5..0.5 across, position.y: -0.5 (tail) .. 0.5 (head)
    float along = position.y + 0.5;
    vec4 p = mix(b, a, along);
    // head gets a round cap of the width
    p.xy += n * position.x * iW.x * (0.35 + 0.65 * along) + dir * iW.x * 0.5 * along;
    vC = iC; vUv = vec2(position.x * 2.0, along);
    gl_Position = projectionMatrix * p;
  }`;
const STREAK_FS = /* glsl */`
  varying vec4 vC; varying vec2 vUv;
  void main(){
    float across = 1.0 - abs(vUv.x);
    float a = smoothstep(0.0, 0.7, across) * smoothstep(0.0, 0.35, vUv.y) * vC.a;
    vec3 col = vC.rgb * (0.65 + 0.7 * pow(across, 3.0));
    gl_FragColor = vec4(col * a, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
class StreakBatch {
  constructor(scene, max) {
    this.max = max; this.n = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.index = quadGeo().index; g.attributes.position = quadGeo().attributes.position;
    const mk = (n) => new THREE.InstancedBufferAttribute(new Float32Array(max * n), n).setUsage(THREE.DynamicDrawUsage);
    this.aP = mk(3); this.aV = mk(3); this.aC = mk(4); this.aW = mk(2);
    g.setAttribute('iP', this.aP); g.setAttribute('iV', this.aV); g.setAttribute('iC', this.aC); g.setAttribute('iW', this.aW);
    g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.mat = new THREE.ShaderMaterial({ vertexShader: STREAK_VS, fragmentShader: STREAK_FS, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 8;
    scene.add(this.mesh);
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3); this.t = new Float32Array(max); this.life = new Float32Array(max);
    this.c = new Float32Array(max * 4); this.w = new Float32Array(max); this.len = new Float32Array(max); this.drag = new Float32Array(max); this.grav = new Float32Array(max);
    this.still = new Uint8Array(max);
  }
  add(px, py, pz, vx, vy, vz, life, c, w, len, drag, grav, still = 0) {
    let i = this.n; if (i >= this.max) i = (R() * this.max) | 0; else this.n++;
    const i3 = i * 3, i4 = i * 4;
    this.p[i3] = px; this.p[i3 + 1] = py; this.p[i3 + 2] = pz; this.v[i3] = vx; this.v[i3 + 1] = vy; this.v[i3 + 2] = vz;
    this.t[i] = 0; this.life[i] = life; this.c[i4] = c[0]; this.c[i4 + 1] = c[1]; this.c[i4 + 2] = c[2]; this.c[i4 + 3] = c[3] ?? 1;
    this.w[i] = w; this.len[i] = len; this.drag[i] = drag; this.grav[i] = grav; this.still[i] = still;
  }
  update(dt) {
    const P = this.aP.array, V = this.aV.array, C = this.aC.array, W = this.aW.array;
    for (let i = 0; i < this.n; i++) {
      this.t[i] += dt;
      if (this.t[i] >= this.life[i]) {
        const j = --this.n; if (i !== j) {
          for (let k = 0; k < 3; k++) { this.p[i * 3 + k] = this.p[j * 3 + k]; this.v[i * 3 + k] = this.v[j * 3 + k]; }
          for (let k = 0; k < 4; k++) this.c[i * 4 + k] = this.c[j * 4 + k];
          this.t[i] = this.t[j]; this.life[i] = this.life[j]; this.w[i] = this.w[j]; this.len[i] = this.len[j]; this.drag[i] = this.drag[j]; this.grav[i] = this.grav[j]; this.still[i] = this.still[j];
        }
        i--; continue;
      }
      const i3 = i * 3, i4 = i * 4, k = this.t[i] / this.life[i];
      if (!this.still[i]) {
        const dr = Math.max(0, 1 - this.drag[i] * dt);
        this.v[i3] *= dr; this.v[i3 + 1] = this.v[i3 + 1] * dr - this.grav[i] * dt; this.v[i3 + 2] *= dr;
        this.p[i3] += this.v[i3] * dt; this.p[i3 + 1] += this.v[i3 + 1] * dt; this.p[i3 + 2] += this.v[i3 + 2] * dt;
      }
      P[i3] = this.p[i3]; P[i3 + 1] = this.p[i3 + 1]; P[i3 + 2] = this.p[i3 + 2];
      V[i3] = this.v[i3]; V[i3 + 1] = this.v[i3 + 1]; V[i3 + 2] = this.v[i3 + 2];
      const fade = this.still[i] ? (k < 0.5 ? 1 : (1 - k) * 2) * (0.75 + 0.25 * Math.random()) : (1 - k) * (1 - k);
      C[i4] = this.c[i4]; C[i4 + 1] = this.c[i4 + 1]; C[i4 + 2] = this.c[i4 + 2]; C[i4 + 3] = this.c[i4 + 3] * fade;
      W[i * 2] = this.w[i] * (this.still[i] ? 1 : 1 - 0.6 * k); W[i * 2 + 1] = this.len[i];
    }
    this.mesh.geometry.instanceCount = this.n;
    this.aP.needsUpdate = this.aV.needsUpdate = this.aC.needsUpdate = this.aW.needsUpdate = true;
  }
  dispose() { this.mesh.parent && this.mesh.parent.remove(this.mesh); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

// ---------------------------------------------------------------- shock rings + flares (screen-facing)
const RING_FS = /* glsl */`
  uniform vec3 uCol; uniform float uK, uW, uAlpha;
  varying vec2 vUv;
  void main(){
    vec2 p = vUv - 0.5; float r = length(p) * 2.0;
    float edge = 1.0 - uK * 0.25;                         // ring radius in quad space
    float w = uW * (1.0 - uK * 0.85) + 0.004;
    float band = smoothstep(w, 0.0, abs(r - edge));
    float inner = smoothstep(edge, edge - w * 5.0, r) * smoothstep(edge - w * 9.0, edge - w * 5.0, r) * 0.25;
    float a = (band + inner) * uAlpha * (1.0 - uK);
    if (a < 0.005) discard;
    gl_FragColor = vec4(uCol * a, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
const FLARE_FS = /* glsl */`
  uniform vec3 uCol; uniform float uK, uAlpha, uRays;
  varying vec2 vUv;
  void main(){
    vec2 p = (vUv - 0.5) * 2.0; float r = length(p);
    float core = exp(-r * r * 22.0);
    float halo = exp(-r * r * 4.5) * 0.35;
    float ang = atan(p.y, p.x);
    float rays = pow(abs(cos(ang * uRays * 0.5)), 60.0) * exp(-r * 2.6) * 1.2;   // thin spikes
    float cross = (exp(-abs(p.y) * 70.0) * exp(-abs(p.x) * 1.8) + exp(-abs(p.x) * 70.0) * exp(-abs(p.y) * 1.8) * 0.6);
    float a = (core + halo + rays + cross) * uAlpha * (1.0 - uK) * (1.0 - uK);
    if (a < 0.005) discard;
    gl_FragColor = vec4(mix(uCol, vec3(1.0), core) * a, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
const BB_VS2 = /* glsl */`
  uniform float uSize, uRot; varying vec2 vUv;
  void main(){
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float c = cos(uRot), s = sin(uRot);
    vec2 p = position.xy * uSize;
    mv.xy += vec2(p.x * c - p.y * s, p.x * s + p.y * c);
    gl_Position = projectionMatrix * mv;
  }`;
const FLAT_VS = /* glsl */`
  uniform float uSize; varying vec2 vUv;
  void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x * uSize, 0.0, -position.y * uSize, 1.0); }`;

function addMat(fs, vs) {
  return new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false, depthTest: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
    uniforms: { uCol: { value: new THREE.Color() }, uK: { value: 0 }, uW: { value: 0.08 }, uAlpha: { value: 1 }, uSize: { value: 1 }, uRot: { value: 0 }, uRays: { value: 8 } } });
}

// screen-space post effects the effects can ask for (main.js fills these in when post-processing is on)
export const POST = { ripple: null };

Object.assign(Fx.prototype, {
  // a shockwave through the air at p: the frame refracts in a ring racing outward (Medium and up)
  ripple(p, worldRadius = 2, strength = 1) { if (POST.ripple && this.cam) POST.ripple(p, worldRadius, strength, this.cam); },
  // lazily set up the v2 systems (sized by the particle budget of the quality preset)
  _v2() {
    if (this.v2) return this.v2;
    const big = this.fire.max >= 3500;
    const V = this.v2 = { sheets: {}, low: !big };
    for (const k in SHEETS) V.sheets[k] = new SheetBatch(this.scene, SHEETS[k], big ? 160 : 60);
    V.streaks = new StreakBatch(this.scene, big ? 700 : 260);
    V.rings = []; V.flares = [];
    this.effects.push({ update: (dt) => { for (const k in V.sheets) V.sheets[k].update(dt); V.streaks.update(dt); return true; } });
    return V;
  },
  // a flipbook sprite. o: { p, v, life, size0, size1, look (LOOK key or object), rot, spin, drag, grav, alpha, delay, f0, f1 }
  sheet(name, o) {
    const V = this._v2();
    const b = V.sheets[name]; if (!b) return;
    const look = typeof o.look === 'string' ? LOOK[o.look] : o.look;
    b.add({ ...o, look: look || LOOK.smoke });
  },
  // a burst of velocity-stretched sparks out of p. o: { n, dir (unit, optional), cone (0..1, 1 = sphere),
  //   speed [min,max], life [min,max], color [r,g,b,a], w, len (seconds of travel the streak shows), drag, grav, up }
  streaks(p, o = {}) {
    const V = this._v2();
    const n = Math.round((o.n || 10) * (V.low ? 0.6 : 1));
    const c = o.color || [3.2, 2.6, 1.6, 1];
    const sp = o.speed || [8, 18], lf = o.life || [0.12, 0.28];
    const d = o.dir, cone = o.cone ?? 1;
    for (let k = 0; k < n; k++) {
      // random direction, pulled toward dir by (1 - cone)
      let x = R() * 2 - 1, y = R() * 2 - 1, z = R() * 2 - 1;
      const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
      if (d) { x = x * cone + d.x * (1 - cone) * 1.6; y = y * cone + d.y * (1 - cone) * 1.6; z = z * cone + d.z * (1 - cone) * 1.6; const l2 = Math.hypot(x, y, z) || 1; x /= l2; y /= l2; z /= l2; }
      if (o.up) y = Math.abs(y) * o.up + y * (1 - o.up);
      const s = sp[0] + R() * (sp[1] - sp[0]);
      V.streaks.add(p.x, p.y, p.z, x * s, y * s, z * s, lf[0] + R() * (lf[1] - lf[0]), c, (o.w || 0.05) * (0.6 + R() * 0.8), o.len ?? 0.045, o.drag ?? 4, o.grav ?? 6);
    }
  },
  // a shock ring facing the camera (air burst) or lying on the ground (flat: true)
  shock(p, radius, o = {}) {
    const V = this._v2();
    const list = o.flat ? (V.flatRings || (V.flatRings = [])) : V.rings;
    let m = list.find((x) => !x.visible);
    if (!m) {
      if (list.length >= 10) m = list[0];
      else {
        m = new THREE.Mesh(quadGeo(), addMat(RING_FS, o.flat ? FLAT_VS : BB_VS2));
        m.frustumCulled = false; m.renderOrder = 8; this.scene.add(m); list.push(m);
        if (!V.ringTick) {
          V.ringTick = true;
          this.effects.push({ update: (dt) => {
            for (const arr of [V.rings, V.flatRings || []]) for (const x of arr) {
              if (!x.visible) continue;
              const D = x.userData; D.t += dt;
              const k = D.t / D.life;
              if (k >= 1) { x.visible = false; continue; }
              const e = 1 - Math.pow(1 - k, 3);
              x.material.uniforms.uK.value = k;
              x.material.uniforms.uSize.value = D.r * (0.15 + 0.85 * e);
            }
            return true;
          } });
        }
      }
    }
    m.position.copy(p); if (o.flat) m.position.y += 0.06;
    m.visible = true;
    const U = m.material.uniforms;
    U.uCol.value.setRGB(...(o.color || [2.2, 2.2, 2.4])); U.uW.value = o.w ?? 0.07; U.uAlpha.value = o.alpha ?? 1; U.uK.value = 0; U.uSize.value = radius * 0.15;
    m.userData = { t: 0, life: o.life || 0.32, r: radius };
    return m;
  },
  // a lens flash at a point: hot core, soft halo, a thin cross and fine spikes
  flare(p, size, o = {}) {
    const V = this._v2();
    let m = V.flares.find((x) => !x.visible);
    if (!m) {
      if (V.flares.length >= 10) m = V.flares[0];
      else {
        m = new THREE.Mesh(quadGeo(), addMat(FLARE_FS, BB_VS2));
        m.frustumCulled = false; m.renderOrder = 9; m.material.depthTest = false; this.scene.add(m); V.flares.push(m);
        if (!V.flareTick) {
          V.flareTick = true;
          this.effects.push({ update: (dt) => {
            for (const x of V.flares) {
              if (!x.visible) continue;
              const D = x.userData; D.t += dt;
              const k = D.t / D.life;
              if (k >= 1) { x.visible = false; continue; }
              x.material.uniforms.uK.value = k;
              x.material.uniforms.uSize.value = D.size * (0.7 + 0.5 * Math.pow(k, 0.35));
            }
            return true;
          } });
        }
      }
    }
    m.position.copy(p); m.visible = true;
    const U = m.material.uniforms;
    U.uCol.value.setRGB(...(o.color || [2.4, 2.2, 2.0])); U.uAlpha.value = o.alpha ?? 1; U.uK.value = 0; U.uRot.value = o.rot ?? R() * 3.14; U.uRays.value = o.rays || 8;
    U.uSize.value = size * 0.7;
    m.userData = { t: 0, life: o.life || 0.14, size };
    return m;
  },
});

export { R as rand };
