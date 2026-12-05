import * as THREE from 'three';
import { Fx } from './fire.js';
import { POST } from './vfx.js';
import { groundH } from '../world/terrain.js';
import './heavenly.js';
import './realism.js';

// Ability VFX in the style of the best Roblox/anime showcase work: every big move is built from the
// same few layered pieces, all procedural (no textures), all pooled.
//
//   crescent()   a swept slash band: a white-hot outer rim, a saturated body made of fine strands
//                that fray apart toward the tail, a dark translucent inner edge, a halo; it sweeps
//                out fast, can keep orbiting, then erodes away from the inside
//   vortexDisc() the dark glassy swirl a spinning cut leaves: spiral strands, thin orbiting rings
//   starFlash()  the contact flash: a 4-point star (long horizontal spikes) + fine radial rays
//   glints()     twinkling 4-point sparkles hanging in the air
//   bolt()       jagged lightning that re-forks every few frames
//   spikes()     crystalline energy shards erupting out of the ground in a ring
//   impactFrame() a 2-tone (then inverted) frame or two on the heaviest hits (post pass)
//
// Palettes are HDR: anything over ~0.9 blooms.

const R = Math.random;
const UP = new THREE.Vector3(0, 1, 0);

export const CPAL = {
  azure: { hot: [1.87, 2.09, 2.74], body: [0.08, 0.16, 1.5], deep: [0.004, 0.008, 0.05], glow: [0.06, 0.12, 0.9], spark: [1.2, 1.6, 3.2] },
  crimson: { hot: [2.59, 1.58, 1.44], body: [1.3, 0.02, 0.03], deep: [0.035, 0.0, 0.002], glow: [0.9, 0.03, 0.02], spark: [3.0, 1.0, 0.8] },
  violet: { hot: [2.16, 1.87, 2.74], body: [0.7, 0.1, 1.5], deep: [0.02, 0.0, 0.05], glow: [0.45, 0.05, 0.9], spark: [2.4, 1.4, 3.4] },
  fire: { hot: [2.74, 1.94, 1.01], body: [1.6, 0.42, 0.04], deep: [0.05, 0.01, 0.0], glow: [0.9, 0.22, 0.02], spark: [3.4, 2.0, 0.8] },
  ice: { hot: [1.94, 2.38, 2.81], body: [0.12, 0.65, 1.5], deep: [0.003, 0.02, 0.05], glow: [0.08, 0.35, 0.85], spark: [1.8, 2.8, 3.6] },
  toxic: { hot: [2.02, 2.74, 1.58], body: [0.18, 1.5, 0.08], deep: [0.0, 0.03, 0.0], glow: [0.1, 0.8, 0.04], spark: [2.0, 3.6, 1.6] },
  scarlet: { hot: [2.74, 1.94, 1.8], body: [1.4, 0.1, 0.25], deep: [0.04, 0.0, 0.01], glow: [0.8, 0.06, 0.12], spark: [3.4, 1.6, 1.8] },
  gold: { hot: [2.74, 2.3, 1.51], body: [1.5, 0.75, 0.08], deep: [0.04, 0.02, 0.0], glow: [0.85, 0.42, 0.04], spark: [3.4, 2.6, 1.2] },
  // Inkweaver: a black brush stroke with a gold-white edge
  ink: { hot: [2.45, 2.09, 1.44], body: [0.04, 0.035, 0.03], deep: [0.0, 0.0, 0.0], glow: [0.8, 0.55, 0.18], spark: [3.0, 2.4, 1.2], shade: 0.92 },
  // Manipulator: pure monochrome (white pieces), and obsidian black (black pieces)
  mono: { hot: [2.45, 2.45, 2.52], body: [0.8, 0.8, 0.85], deep: [0.0, 0.0, 0.0], glow: [0.5, 0.5, 0.55], spark: [2.8, 2.8, 2.9] },
  onyx: { hot: [0.9, 0.9, 0.95], body: [0.035, 0.035, 0.04], deep: [0.0, 0.0, 0.0], glow: [0.12, 0.12, 0.14], spark: [2.0, 2.0, 2.1], shade: 0.9 },
  // earth and rock heaved up by a blast, still hot where it tore out of the ground
  rock: { hot: [1.5, 0.5, 0.1], body: [0.13, 0.1, 0.08], deep: [0.01, 0.008, 0.006], glow: [0.45, 0.14, 0.03], spark: [3.0, 1.5, 0.45], shade: 0.85 },
};
export const palOf = (p) => (typeof p === 'string' ? CPAL[p] : p) || CPAL.azure;

const NOISE = /* glsl */`
  float hh(float n){ return fract(sin(n) * 43758.5453123); }
  float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }`;
// premultiplied: rgb is added light, alpha is how much of what is behind gets covered (dark ink)
const PREMUL = { transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide, blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const ease3 = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

// ================================================================ crescent band
const CRES_VS = /* glsl */`
  uniform vec3 uC, uE1, uE2, uN;
  uniform float uR, uW, uAng, uRot, uHead, uTail, uSpiral, uCurl, uLen, uSq;
  varying vec2 vUv; varying float vW;
  void main(){
    float u = uv.x, v = uv.y;                  // u: tail → head of the visible piece; v: inner edge 0 → rim 1 → halo 1.3
    float s = mix(uTail, uHead, u);
    float a = uRot + s * uAng;
    // crescent: pointed at both ends, fattest just behind the head
    float w = uW * pow(max(sin(3.14159265 * pow(u, 2.2)), 0.0), 0.7) * uLen;
    float r = uR * (1.0 + uSpiral * s);
    float rad = v <= 1.0 ? r - w * (1.0 - v) : r + (v - 1.0) * (w * 0.55 + uR * 0.05);
    vec3 d = cos(a) * uE1 + sin(a) * uE2 * uSq;
    vec3 p = uC + d * rad + uN * (uCurl * uR * sin(3.14159265 * s));
    vUv = vec2(u, v); vW = w / max(uW, 1e-4);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }`;
const CRES_FS = /* glsl */`
  uniform vec3 uHot, uBody, uDeep, uGlow;
  uniform float uFlash, uErode, uAlpha, uSeed, uTime, uShade, uLines, uThin;
  varying vec2 vUv; varying float vW;
  ${NOISE}
  void main(){
    float u = vUv.x, v = vUv.y;
    float ends = smoothstep(0.0, 0.2, u) * (1.0 - smoothstep(0.955, 1.0, u));
    float fade = uAlpha * (1.0 - smoothstep(0.8, 1.2, uErode));
    if (v > 1.0) {                              // soft halo outside the rim (the glow on Low, where there is no bloom)
      float g = 1.0 - (v - 1.0) / 0.3; g *= g;
      gl_FragColor = vec4(uGlow * g * ends * vW * fade * 0.5, 0.0);
      return;
    }
    // the band is a bundle of fine strands, each starting at its own point: the tail frays apart
    float li = floor(v * uLines);
    float st = hh(li * 7.13 + uSeed) * 0.62 * (1.0 - v * 0.65);
    float strand = smoothstep(st, st + 0.12, u);
    float sn = vn(vec2(u * 7.0 - uTime * 1.6, v * 30.0 + uSeed * 3.0));
    float fine = vn(vec2(u * 46.0 - uTime * 4.0, v * 96.0 + uSeed));
    float streak = (0.4 + 0.95 * sn) * mix(0.7, 1.2, fine);
    float rimIn = mix(0.905, 0.93, uThin);
    float rim = smoothstep(rimIn, 0.975, v) * (1.0 - smoothstep(0.99, 1.0, v));
    float inner = smoothstep(0.0, 0.32 + uThin * 0.4, v);
    float headHeat = smoothstep(0.72, 0.97, u) * smoothstep(0.45, 0.95, v);
    // erosion creeps in from the inner edge; the rim goes last
    float er = vn(vec2(u * 13.0 + uSeed, v * 4.5)) * 0.55 + v * 0.62 + 0.02;
    float alive = smoothstep(uErode, uErode + 0.07, er);
    float cov = inner * ends * alive;
    // inner edge: deep, dim → body: saturated with fine streaks → a lighter band → the white-hot rim
    vec3 col = uBody * streak * strand * mix(0.3, 1.25, smoothstep(0.05, 0.85, v));
    col = mix(col, uHot * 0.45 + uBody * 0.7, smoothstep(0.74, 0.9, v) * 0.55 * strand);
    col = mix(col, uHot, clamp(rim * (0.7 + 0.3 * strand) + headHeat * 0.45 * strand, 0.0, 1.0));
    col += uHot * uFlash * 0.4 * smoothstep(0.3, 0.9, v);
    float sh = uShade * (1.0 - v * 0.35) * cov * (0.6 + 0.4 * strand);
    gl_FragColor = vec4(col * cov * fade + uDeep * sh * fade, sh * fade);
  }`;

let CGEO = null;
function cresGeo() {
  if (CGEO) return CGEO;
  const SEG = 80, V = [0, 0.06, 0.13, 0.22, 0.32, 0.43, 0.55, 0.67, 0.78, 0.87, 0.93, 0.97, 1.0, 1.1, 1.2, 1.3];
  const NV = V.length, n = (SEG + 1) * NV;
  const uv = new Float32Array(n * 2), idx = [];
  for (let i = 0; i <= SEG; i++) for (let j = 0; j < NV; j++) { const k = i * NV + j; uv[k * 2] = i / SEG; uv[k * 2 + 1] = V[j]; }
  for (let i = 0; i < SEG; i++) for (let j = 0; j < NV - 1; j++) { const a = i * NV + j, b = a + NV; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  CGEO = new THREE.BufferGeometry();
  CGEO.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  CGEO.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  CGEO.setIndex(idx);
  return CGEO;
}
function cresMat() {
  return new THREE.ShaderMaterial({ ...PREMUL, vertexShader: CRES_VS, fragmentShader: CRES_FS,
    uniforms: {
      uC: { value: new THREE.Vector3() }, uE1: { value: new THREE.Vector3(1, 0, 0) }, uE2: { value: new THREE.Vector3(0, 0, 1) }, uN: { value: new THREE.Vector3(0, 1, 0) },
      uR: { value: 1 }, uW: { value: 0.3 }, uAng: { value: 3 }, uRot: { value: 0 }, uHead: { value: 0 }, uTail: { value: 0 }, uSpiral: { value: 0 }, uCurl: { value: 0 }, uLen: { value: 0 }, uSq: { value: 1 },
      uHot: { value: new THREE.Vector3() }, uBody: { value: new THREE.Vector3() }, uDeep: { value: new THREE.Vector3() }, uGlow: { value: new THREE.Vector3() },
      uFlash: { value: 0 }, uErode: { value: 0 }, uAlpha: { value: 1 }, uSeed: { value: 0 }, uTime: { value: 0 }, uShade: { value: 0.5 }, uLines: { value: 26 }, uThin: { value: 0 },
    } });
}

// ================================================================ vortex disc
const DISC_VS = /* glsl */`
  uniform vec3 uC, uE1, uE2; uniform float uR;
  varying vec2 vP;
  void main(){ vP = position.xy * 2.0; vec3 p = uC + (uE1 * position.x + uE2 * position.y) * 2.0 * uR;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`;
const DISC_FS = /* glsl */`
  uniform vec3 uHot, uBody, uDeep; uniform float uRot, uAlpha, uSeed, uErode, uShade, uHole, uTw, uRings;
  varying vec2 vP;
  ${NOISE}
  void main(){
    float r = length(vP);
    if (r > 1.0) discard;
    float th = atan(vP.y, vP.x);
    // a log spiral turning with time; the noise is in plain xy so there is no seam
    float sw = th + log(max(r, 0.04)) * uTw - uRot;
    float wob = vn(vP * 3.0 + uSeed) * 4.0;
    float arms = pow(0.5 + 0.5 * sin(sw * 7.0 + wob), 3.0);
    float fine = pow(0.5 + 0.5 * sin(sw * 29.0 + vn(vP * 9.0 + uSeed) * 7.0), 10.0);
    float dens = smoothstep(1.0, 0.72, r) * smoothstep(uHole, uHole + 0.3, r);
    // thin bright rings orbiting at a few radii, each only partly drawn
    float rings = 0.0;
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float Ri = 0.6 + fi * 0.16;
      float dd = (r - Ri) * (70.0 + fi * 20.0);
      float band = exp(-dd * dd);
      float win = smoothstep(0.1, 0.9, sin(th * (1.0 + fi) - uRot * (1.3 + fi * 0.5) + fi * 2.1 + uSeed));
      rings += band * win;
    }
    float alive = smoothstep(uErode, uErode + 0.12, vn(vP * 4.5 + uSeed * 2.0) * 0.7 + 0.25 + (1.0 - r) * 0.1);
    float k = dens * alive * uAlpha;
    vec3 emit = uBody * (0.04 + 0.22 * arms + 0.55 * fine * arms) * k + uHot * rings * uRings * 0.55 * alive * uAlpha * smoothstep(1.0, 0.9, r);
    float sh = uShade * k * (0.55 + 0.45 * arms);
    gl_FragColor = vec4(emit + uDeep * sh, sh);
  }`;
function discMat() {
  return new THREE.ShaderMaterial({ ...PREMUL, vertexShader: DISC_VS, fragmentShader: DISC_FS,
    uniforms: {
      uC: { value: new THREE.Vector3() }, uE1: { value: new THREE.Vector3(1, 0, 0) }, uE2: { value: new THREE.Vector3(0, 0, 1) }, uR: { value: 1 },
      uHot: { value: new THREE.Vector3() }, uBody: { value: new THREE.Vector3() }, uDeep: { value: new THREE.Vector3() },
      uRot: { value: 0 }, uAlpha: { value: 1 }, uSeed: { value: 0 }, uErode: { value: 0 }, uShade: { value: 0.45 }, uHole: { value: 0.12 }, uTw: { value: 2.2 }, uRings: { value: 1 },
    } });
}

// ================================================================ star flash
const STAR_VS = /* glsl */`
  uniform vec3 uC; uniform float uS, uRotZ, uPull, uWide;
  varying vec2 vP;
  void main(){
    vP = position.xy * 2.0;
    vec4 mv = viewMatrix * vec4(uC, 1.0);
    mv.xyz += normalize(-mv.xyz) * uPull;      // pulled toward the camera so the body it hits doesn't hide it
    float c = cos(uRotZ), s = sin(uRotZ);
    vec2 q = vec2(position.x * uWide, position.y) * 2.0 * uS;
    mv.xy += vec2(c * q.x - s * q.y, s * q.x + c * q.y);
    gl_Position = projectionMatrix * mv;
  }`;
const STAR_FS = /* glsl */`
  uniform vec3 uHot, uCol; uniform float uAlpha, uSeed, uLong, uRays, uThin;
  varying vec2 vP;
  ${NOISE}
  void main(){
    vec2 p = vP; float ax = abs(p.x), ay = abs(p.y);
    float hx = max(0.0, 1.0 - ax), hy = max(0.0, 1.0 - ay / uLong);
    float sh = exp(-ay * 110.0 * uThin / (0.12 + hx * 0.88)) * hx * hx;
    float sv = exp(-ax * 110.0 * uThin / (0.12 + hy * 0.88)) * hy * hy;
    // second, fainter diagonal cross
    vec2 d = vec2(p.x + p.y, p.x - p.y) * 0.7071;
    float dx = max(0.0, 1.0 - abs(d.x) * 2.4), dy = max(0.0, 1.0 - abs(d.y) * 2.4);
    float sd = (exp(-abs(d.y) * 160.0 * uThin / (0.15 + dx)) * dx * dx + exp(-abs(d.x) * 160.0 * uThin / (0.15 + dy)) * dy * dy) * 0.45;
    float r = length(p * vec2(1.0, 1.25));
    float th = atan(p.y, p.x) / 6.2831853 + 0.5;
    float N = 64.0, id = floor(th * N), f = fract(th * N);
    float on = step(1.0 - uRays, hh(id * 3.7 + uSeed));
    float len = 0.25 + 0.7 * hh(id * 9.1 + uSeed);
    float fall = max(0.0, 1.0 - r / len);
    float ray = on * exp(-abs(f - 0.5) * 7.0 / max(0.04, fall)) * fall * fall;
    float core = exp(-r * r * 260.0) * 1.6 + exp(-r * 18.0) * 0.2;
    vec3 col = uHot * (core + (sh + sv) * 0.95 + sd * 0.8) + uCol * (ray * 0.75 + exp(-r * 9.0) * 0.12);
    gl_FragColor = vec4(col * uAlpha, 0.0);
  }`;
function starMat() {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: true, blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: STAR_VS, fragmentShader: STAR_FS,
    uniforms: { uC: { value: new THREE.Vector3() }, uS: { value: 1 }, uRotZ: { value: 0 }, uPull: { value: 0.5 }, uWide: { value: 1 },
      uHot: { value: new THREE.Vector3() }, uCol: { value: new THREE.Vector3() }, uAlpha: { value: 1 }, uSeed: { value: 0 }, uLong: { value: 0.55 }, uRays: { value: 0.4 }, uThin: { value: 1 } } });
}

// ================================================================ glints (instanced 4-point sparkles)
const GLINT_VS = /* glsl */`
  attribute vec3 iP; attribute float iS; attribute vec4 iC; attribute float iA;
  varying vec2 vP; varying vec4 vC;
  void main(){
    vP = position.xy * 2.0; vC = iC;
    vec4 mv = viewMatrix * vec4(iP, 1.0);
    float c = cos(iA), s = sin(iA);
    mv.xy += vec2(c * position.x - s * position.y, s * position.x + c * position.y) * 2.0 * iS;
    gl_Position = projectionMatrix * mv;
  }`;
const GLINT_FS = /* glsl */`
  varying vec2 vP; varying vec4 vC;
  void main(){
    float ax = abs(vP.x), ay = abs(vP.y);
    float hx = max(0.0, 1.0 - ax), hy = max(0.0, 1.0 - ay);
    float star = exp(-ay * 22.0 / (0.1 + hx)) * hx * hx + exp(-ax * 22.0 / (0.1 + hy)) * hy * hy;
    float core = exp(-dot(vP, vP) * 34.0);
    gl_FragColor = vec4(vC.rgb * (star * 0.9 + core * 1.6) * vC.a, 0.0);
  }`;

// ================================================================ lightning
const BOLT_FS = /* glsl */`
  uniform vec3 uHot, uCol; uniform float uAlpha;
  varying float vS, vT;
  void main(){
    float d = abs(vS);
    float core = smoothstep(0.26, 0.0, d);
    float glow = pow(1.0 - d, 2.6);
    float ends = smoothstep(0.0, 0.05, vT) * (1.0 - smoothstep(0.9, 1.0, vT));
    gl_FragColor = vec4((uHot * core * 1.5 + uCol * glow * 0.8) * uAlpha * ends, 0.0);
  }`;
const BOLT_VS = /* glsl */`
  attribute float aS; attribute float aT; varying float vS, vT;
  void main(){ vS = aS; vT = aT; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const NP = 33;   // 2^5 + 1: clean midpoint subdivision

// ================================================================ spikes (instanced crystal shards)
const SPIKE_VS = /* glsl */`
  attribute vec3 iBody; attribute vec3 iHot;
  varying vec3 vB, vH, vW; varying float vY;
  void main(){
    vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vW = wp.xyz; vY = position.y; vB = iBody; vH = iHot;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const SPIKE_FS = /* glsl */`
  varying vec3 vB, vH, vW; varying float vY;
  void main(){
    vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));          // flat facets
    vec3 V = normalize(cameraPosition - vW);
    float f = abs(dot(n, V));
    float edge = pow(1.0 - f, 2.0);
    float facet = step(0.0, dot(n, normalize(vec3(0.4, 0.8, 0.3))));
    vec3 col = vB * (0.12 + 0.7 * f * (0.45 + 0.55 * facet)) + vH * (edge * 0.6 * f + smoothstep(0.35, 0.0, vY) * 0.6 + smoothstep(0.85, 1.0, vY) * 0.25);
    gl_FragColor = vec4(col, 1.0);
  }`;

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = new THREE.Vector3();

Object.assign(Fx.prototype, {
  _cLow() { return this.fire.max < 3500; },

  // ---------------------------------------------------------------- crescent
  // o: { c, e1, e2 (the sweep starts along e1 and turns toward e2), r, w (band width, m), ang (sweep, rad),
  //      rot (start angle offset), pal, sweep (s to sweep out), life, spin (rad/s orbit after), spiral,
  //      curl, tail (how far the tail chases the head, 0..1), shade, lines, delay, follow (fn → centre) }
  crescent(o) {
    if (o.delay) { const d = o.delay; o = { ...o, c: o.c.clone(), e1: o.e1.clone(), e2: o.e2.clone(), delay: 0 }; this.effects.push(this._after(d, () => this.crescent(o))); return; }
    this.cresPool = this.cresPool || [];
    let m = this.cresPool.find((x) => !x.visible);
    if (!m) {
      if (this.cresPool.length >= 36) m = this.cresPool.reduce((p, x) => (p.userData.t / p.userData.life > x.userData.t / x.userData.life ? p : x));
      else {
        m = new THREE.Mesh(cresGeo(), cresMat());
        m.frustumCulled = false; m.renderOrder = 6;
        this.scene.add(m); this.cresPool.push(m);
        if (!this._cresTick) { this._cresTick = true; this.effects.push({ update: (dt) => { for (const x of this.cresPool) if (x.visible) this._cresStep(x, dt); return true; } }); }
      }
    }
    const P = palOf(o.pal), U = m.material.uniforms;
    const e1 = _a.copy(o.e1).normalize(), e2 = _b.copy(o.e2).addScaledVector(e1, -e1.dot(o.e2)).normalize();
    const face = o.face ?? 0.3;
    if (face > 0 && this.cam) {
      // tilt the plane part of the way toward the camera so a cut seen edge-on still reads
      const n = _c.crossVectors(e1, e2), v = _d.subVectors(this.cam.position, o.c).normalize();
      if (n.dot(v) < 0) v.negate();
      n.lerp(v, face).normalize();
      e1.addScaledVector(n, -n.dot(e1)).normalize();
      e2.crossVectors(n, e1);
    }
    U.uE1.value.copy(e1); U.uE2.value.copy(e2); U.uN.value.crossVectors(e1, e2);
    U.uC.value.copy(o.c);
    U.uR.value = o.r || 1.5; U.uW.value = o.w ?? (o.r || 1.5) * 0.3; U.uAng.value = o.ang ?? 3.6;
    U.uSpiral.value = o.spiral || 0; U.uCurl.value = o.curl || 0; U.uSq.value = o.sq ?? 1;
    U.uHot.value.set(...P.hot); U.uBody.value.set(...P.body); U.uDeep.value.set(...P.deep); U.uGlow.value.set(...P.glow);
    U.uShade.value = o.shade ?? P.shade ?? 0.78; U.uLines.value = o.lines || 26; U.uThin.value = o.thin || 0;
    U.uSeed.value = R() * 50; U.uAlpha.value = o.alpha ?? 1;
    m.userData = { t: 0, life: o.life || 0.45, sweep: o.sweep || 0.1, rot: o.rot || 0, spin: o.spin || 0, tail: o.tail ?? 0.55, follow: o.follow || null, flash: o.flash ?? 1 };
    m.visible = true;
    this._cresStep(m, 0);
    return m;
  },
  _cresStep(m, dt) {
    const D = m.userData, U = m.material.uniforms;
    D.t += dt;
    const k = D.t / D.life;
    if (k >= 1) { m.visible = false; return; }
    if (D.follow) D.follow(U.uC.value);
    const head = ease3(D.t / D.sweep);
    const tail = Math.min(head - 0.02, D.tail * Math.pow(Math.max(0, (k - 0.15) / 0.85), 1.6));
    U.uHead.value = head; U.uTail.value = Math.max(0, tail);
    U.uLen.value = Math.min(1, (head - tail) * 2.6);
    U.uRot.value = D.rot + D.spin * D.t;
    U.uFlash.value = D.flash * Math.max(0, 1 - D.t / 0.05);
    U.uErode.value = k < 0.45 ? -0.1 : ((k - 0.45) / 0.55) * 1.25 - 0.1;
    U.uTime.value = D.t;
  },
  // run fn after d seconds of game time (setTimeout would ignore pause/slow-mo)
  _after(d, fn) { let t = 0; return { update: (dt) => { t += dt; if (t >= d) { fn(); return false; } return true; } }; },

  // ---------------------------------------------------------------- vortex disc
  // o: { c, n (plane normal), r, pal, life, spin (rad/s), tw (spiral twist), hole, shade, follow, delay, grow }
  vortexDisc(o) {
    if (o.delay) { const d = o.delay; o = { ...o, c: o.c.clone(), delay: 0 }; this.effects.push(this._after(d, () => this.vortexDisc(o))); return; }
    this.discPool3 = this.discPool3 || [];
    let m = this.discPool3.find((x) => !x.visible);
    if (!m) {
      if (this.discPool3.length >= 8) m = this.discPool3[0];
      else {
        m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), discMat());
        m.frustumCulled = false; m.renderOrder = 5;
        this.scene.add(m); this.discPool3.push(m);
        if (!this._discTick3) {
          this._discTick3 = true;
          this.effects.push({ update: (dt) => {
            for (const x of this.discPool3) {
              if (!x.visible) continue;
              const D = x.userData, U = x.material.uniforms;
              D.t += dt;
              const k = D.t / D.life;
              if (k >= 1) { x.visible = false; continue; }
              if (D.follow) D.follow(U.uC.value);
              U.uR.value = D.r * (D.grow ? 0.55 + 0.45 * ease3(D.t / 0.16) : 1);
              U.uRot.value = D.spin * D.t;
              U.uAlpha.value = Math.min(1, D.t / 0.06);
              U.uErode.value = k < 0.5 ? -0.15 : ((k - 0.5) / 0.5) * 1.2 - 0.15;
            }
            return true;
          } });
        }
      }
    }
    const P = palOf(o.pal), U = m.material.uniforms;
    const n = _a.copy(o.n || UP).normalize();
    const e1 = _b.copy(Math.abs(n.y) > 0.9 ? _c.set(1, 0, 0) : UP).cross(n).normalize();
    U.uE1.value.copy(e1); U.uE2.value.crossVectors(n, e1);
    U.uC.value.copy(o.c);
    U.uHot.value.set(...P.hot); U.uBody.value.set(...P.body); U.uDeep.value.set(...P.deep);
    U.uShade.value = o.shade ?? (P.shade ? P.shade * 0.7 : 0.62); U.uHole.value = o.hole ?? 0.14; U.uTw.value = o.tw ?? 2.2; U.uRings.value = o.rings ?? 1;
    U.uSeed.value = R() * 40;
    m.userData = { t: 0, life: o.life || 1, r: o.r || 2, spin: o.spin ?? 5, follow: o.follow || null, grow: o.grow !== false };
    U.uR.value = m.userData.r;
    m.visible = true;
    return m;
  },

  // ---------------------------------------------------------------- star flash
  // o: { life, rot, long (vertical spike ratio), rays (fraction of ray slots lit), wide (horizontal stretch), pull, delay }
  starFlash(p, size = 1, pal = 'azure', o = {}) {
    if (o.delay) { const d = o.delay; o = { ...o, delay: 0 }; const q = p.clone(); this.effects.push(this._after(d, () => this.starFlash(q, size, pal, o))); return; }
    this.starPool = this.starPool || [];
    let m = this.starPool.find((x) => !x.visible);
    if (!m) {
      if (this.starPool.length >= 16) m = this.starPool[0];
      else {
        m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), starMat());
        m.frustumCulled = false; m.renderOrder = 9;
        this.scene.add(m); this.starPool.push(m);
        if (!this._starTick) {
          this._starTick = true;
          this.effects.push({ update: (dt) => {
            for (const x of this.starPool) {
              if (!x.visible) continue;
              const D = x.userData, U = x.material.uniforms;
              D.t += dt;
              const k = D.t / D.life;
              if (k >= 1) { x.visible = false; continue; }
              if (D.follow) D.follow(U.uC.value);
              const pop = k < 0.1 ? 0.3 + 0.95 * ease3(k / 0.1) : 1.25 - 0.3 * (k - 0.1) / 0.9;
              U.uS.value = D.size * pop;
              U.uWide.value = D.wide * (1 + 0.5 * k);
              U.uThin.value = 1 + k * 2.2;
              U.uAlpha.value = k < 0.1 ? 1 : Math.pow(1 - (k - 0.1) / 0.9, 1.7);
            }
            return true;
          } });
        }
      }
    }
    const P = palOf(pal), U = m.material.uniforms;
    U.uC.value.copy(p); U.uHot.value.set(...P.hot); U.uCol.value.set(...P.spark);
    U.uRotZ.value = o.rot ?? (R() - 0.5) * 0.3; U.uLong.value = o.long ?? 0.55; U.uRays.value = o.rays ?? 0.45;
    U.uPull.value = o.pull ?? Math.min(1.2, size * 0.5); U.uSeed.value = R() * 30;
    m.userData = { t: 0, life: o.life || 0.32, size, wide: o.wide ?? 1.25, follow: o.follow || null };
    m.visible = true;
    U.uS.value = size * 0.3; U.uAlpha.value = 1;
    return m;
  },

  // ---------------------------------------------------------------- glints
  // a few twinkling sparkles around p. o: { n, r (spread), size, life, pal, drift, up }
  glints(p, o = {}) {
    const G = this._glintSys();
    const P = palOf(o.pal), n = Math.round((o.n || 8) * (this._cLow() ? 0.5 : 1)), r = o.r ?? 1;
    for (let i = 0; i < n; i++) {
      if (G.list.length >= G.max) G.list.shift();
      const a = R() * 6.283, u = R() * 2 - 1, rr = r * Math.cbrt(R()), s = Math.sqrt(1 - u * u);
      const pos = new THREE.Vector3(p.x + Math.cos(a) * s * rr, p.y + u * rr * (o.flat ?? 0.7), p.z + Math.sin(a) * s * rr);
      const dr = o.drift ?? 0.6;
      G.list.push({ p: pos, v: new THREE.Vector3((R() - 0.5) * dr, (o.up ?? 0.3) + (R() - 0.5) * dr, (R() - 0.5) * dr), t: -(o.stagger ? R() * o.stagger : 0),
        life: (o.life || 0.6) * (0.6 + R() * 0.8), s: (o.size || 0.1) * (0.5 + R() * 1.0), c: R() < 0.4 ? P.hot : P.spark, tw: 14 + R() * 20, a: (R() - 0.5) * 0.4 });
    }
  },
  _glintSys() {
    if (this._glints) return this._glints;
    const max = 400;
    const q = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = q.index; g.setAttribute('position', q.getAttribute('position'));
    const iP = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const iS = new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    const iC = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const iA = new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iP', iP); g.setAttribute('iS', iS); g.setAttribute('iC', iC); g.setAttribute('iA', iA);
    g.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: true, blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, vertexShader: GLINT_VS, fragmentShader: GLINT_FS });
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false; mesh.renderOrder = 10;
    this.scene.add(mesh);
    const G = this._glints = { max, list: [], g, iP, iS, iC, iA };
    this.effects.push({ update: (dt) => {
      let n = 0;
      for (let i = 0; i < G.list.length; i++) {
        const s = G.list[i];
        s.t += dt;
        if (s.t >= s.life) { G.list.splice(i, 1); i--; continue; }
        if (s.t < 0) continue;
        s.p.addScaledVector(s.v, dt); s.v.multiplyScalar(Math.max(0, 1 - dt * 2.5));
        const k = s.t / s.life;
        const env = Math.sin(Math.PI * Math.min(1, k * 1.15)) * (0.65 + 0.35 * Math.sin(s.t * s.tw));
        iP.array[n * 3] = s.p.x; iP.array[n * 3 + 1] = s.p.y; iP.array[n * 3 + 2] = s.p.z;
        iS.array[n] = s.s * (0.5 + 0.5 * env);
        iC.array[n * 4] = s.c[0]; iC.array[n * 4 + 1] = s.c[1]; iC.array[n * 4 + 2] = s.c[2]; iC.array[n * 4 + 3] = Math.max(0, env);
        iA.array[n] = s.a;
        n++;
      }
      g.instanceCount = n;
      if (n) { iP.needsUpdate = true; iS.needsUpdate = true; iC.needsUpdate = true; iA.needsUpdate = true; }
      return true;
    } });
    return G;
  },

  // ---------------------------------------------------------------- lightning
  // a jagged bolt from a to b that re-forks every few frames. o: { pal, life, w, jag, branches, delay, getA, getB }
  bolt(a, b, o = {}) {
    if (o.delay) { const d = o.delay; o = { ...o, delay: 0 }; const A = a.clone(), Bq = b.clone(); this.effects.push(this._after(d, () => this.bolt(A, Bq, o))); return; }
    this.boltPool = this.boltPool || [];
    let m = this.boltPool.find((x) => !x.visible);
    if (!m) {
      if (this.boltPool.length >= (this._cLow() ? 12 : 28)) return;
      const g = new THREE.BufferGeometry();
      const pos = new Float32Array(NP * 2 * 3), aS = new Float32Array(NP * 2), aT = new Float32Array(NP * 2), idx = [];
      for (let i = 0; i < NP; i++) { aS[i * 2] = -1; aS[i * 2 + 1] = 1; aT[i * 2] = aT[i * 2 + 1] = i / (NP - 1); }
      for (let i = 0; i < NP - 1; i++) { const p = i * 2; idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2); }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('aS', new THREE.BufferAttribute(aS, 1)); g.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
      g.setIndex(idx);
      m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide, blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        vertexShader: BOLT_VS, fragmentShader: BOLT_FS, uniforms: { uHot: { value: new THREE.Vector3() }, uCol: { value: new THREE.Vector3() }, uAlpha: { value: 1 } } }));
      m.frustumCulled = false; m.renderOrder = 9;
      m.userData.pts = Array.from({ length: NP }, () => new THREE.Vector3());
      this.scene.add(m); this.boltPool.push(m);
      if (!this._boltTick) {
        this._boltTick = true;
        this.effects.push({ update: (dt, cam) => { for (const x of this.boltPool) if (x.visible) this._boltStep(x, dt, cam || this.cam); return true; } });
      }
    }
    const P = palOf(o.pal), U = m.material.uniforms;
    U.uHot.value.set(...P.hot); U.uCol.value.set(...P.glow);
    const D = m.userData;
    D.a = a.clone(); D.b = b.clone(); D.getA = o.getA || null; D.getB = o.getB || null;
    D.t = 0; D.life = o.life || 0.22; D.w = o.w || 0.05; D.jag = o.jag ?? 0.2; D.re = 0; D.reT = o.crackle || 0.035;
    m.visible = true;
    this._boltShape(m);
    if (o.branches) {
      for (let i = 0; i < o.branches; i++) {
        const u = 0.25 + R() * 0.5, from = a.clone().lerp(b, u), L = a.distanceTo(b) * (0.25 + R() * 0.3);
        const dir = b.clone().sub(a).normalize().add(new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(1.6)).normalize();
        this.bolt(from, from.clone().addScaledVector(dir, L), { pal: o.pal, life: D.life * 0.8, w: D.w * 0.55, jag: D.jag, crackle: D.reT });
      }
    }
    return m;
  },
  _boltShape(m) {
    const D = m.userData, pts = D.pts;
    if (D.getA) D.getA(D.a);
    if (D.getB) D.getB(D.b);
    // midpoint displacement on a fixed 40-point line: recursive halving of the offsets
    const L = D.a.distanceTo(D.b);
    _d.subVectors(D.b, D.a).normalize();
    const side1 = _c.set(_d.y, -_d.x, 0); if (side1.lengthSq() < 0.01) side1.set(0, _d.z, -_d.y); side1.normalize();
    const side2 = _s.crossVectors(_d, side1);
    const off = D.off || (D.off = new Float32Array(NP * 2));
    off.fill(0);
    let step = NP - 1, amp = L * D.jag;
    while (step > 1) {
      const half = step >> 1;
      for (let i = 0; i + step < NP; i += step) {
        const j = i + half;
        off[j * 2] = (off[i * 2] + off[(i + step) * 2]) * 0.5 + (R() - 0.5) * amp;
        off[j * 2 + 1] = (off[i * 2 + 1] + off[(i + step) * 2 + 1]) * 0.5 + (R() - 0.5) * amp;
      }
      step = half; amp *= 0.55;
    }
    for (let i = 0; i < NP; i++) {
      const u = i / (NP - 1), env = Math.sin(Math.PI * u);
      pts[i].copy(D.a).lerp(D.b, u).addScaledVector(side1, off[i * 2] * env).addScaledVector(side2, off[i * 2 + 1] * env);
    }
  },
  _boltStep(m, dt, cam) {
    const D = m.userData;
    D.t += dt; D.re += dt;
    if (D.t >= D.life) { m.visible = false; return; }
    if (D.re >= D.reT) { D.re = 0; this._boltShape(m); }
    const k = D.t / D.life;
    m.material.uniforms.uAlpha.value = (k < 0.15 ? 1 : 1 - (k - 0.15) / 0.85) * (0.6 + R() * 0.5);
    if (!cam) return;
    const pos = m.geometry.attributes.position, pts = D.pts, cp = cam.position;
    for (let i = 0; i < NP; i++) {
      const p = pts[i], pn = pts[Math.min(NP - 1, i + 1)], pp = pts[Math.max(0, i - 1)];
      _d.subVectors(pn, pp).normalize();
      _c.subVectors(cp, p);
      _s.crossVectors(_d, _c).normalize().multiplyScalar(D.w * 3.2 * (1 - 0.5 * i / NP));
      pos.setXYZ(i * 2, p.x - _s.x, p.y - _s.y, p.z - _s.z);
      pos.setXYZ(i * 2 + 1, p.x + _s.x, p.y + _s.y, p.z + _s.z);
    }
    pos.needsUpdate = true;
  },
  // bolts crackling out of c in all directions
  boltBurst(c, n = 5, r = 2, pal = 'azure', o = {}) {
    for (let i = 0; i < n; i++) {
      const d = new THREE.Vector3(R() - 0.5, (R() - 0.3) * (o.flat ? 0.4 : 1), R() - 0.5).normalize();
      this.bolt(c, c.clone().addScaledVector(d, r * (0.5 + R() * 0.6)), { pal, life: (o.life || 0.2) * (0.7 + R() * 0.6), w: o.w || 0.045, jag: 0.24, branches: R() < 0.5 ? 1 : 0, delay: (o.stagger || 0) * R() });
    }
  },

  // ---------------------------------------------------------------- spikes
  // crystalline shards bursting out of the ground around c. o: { n, r0, r1, len [min,max], w [min,max],
  //   pal, life, elev [min,max] (rad), dir (aim the ring into a cone), cone, delay, wave (s for the ring to spread) }
  spikes(c, o = {}) {
    if (o.delay) { const d = o.delay; o = { ...o, delay: 0 }; const q = c.clone(); this.effects.push(this._after(d, () => this.spikes(q, o))); return; }
    const S = this._spikeSys();
    const P = palOf(o.pal), n = Math.round((o.n || 14) * (this._cLow() ? 0.6 : 1));
    const r0 = o.r0 ?? 0.4, r1 = o.r1 ?? 2.2, len = o.len || [0.7, 1.9], wd = o.w || [0.13, 0.3], el = o.elev || [0.4, 1.15];
    for (let i = 0; i < n; i++) {
      let a = R() * 6.283;
      if (o.dir) a = Math.atan2(o.dir.z, o.dir.x) + (R() - 0.5) * (o.cone ?? 1.2);
      const rr = r0 + (r1 - r0) * Math.sqrt(R());
      const x = c.x + Math.cos(a) * rr, z = c.z + Math.sin(a) * rr;
      const y = o.air ? c.y + (R() - 0.5) * 0.4 : groundH(x, z) - 0.05;
      const e = el[0] + R() * (el[1] - el[0]);
      const dir = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
      if (S.list.length >= S.max) S.list.shift();
      S.list.push({ p: new THREE.Vector3(x, y, z), q: new THREE.Quaternion().setFromUnitVectors(UP, dir).multiply(_q.setFromAxisAngle(UP, R() * 6.283)),
        L: len[0] + R() * (len[1] - len[0]), W: wd[0] + R() * (wd[1] - wd[0]), t: -(o.wave ?? 0.08) * (rr - r0) / Math.max(0.01, r1 - r0) - R() * 0.03,
        life: (o.life || 0.7) * (0.8 + R() * 0.4), body: P.body, hot: P.hot });
    }
  },
  _spikeSys() {
    if (this._spikes) return this._spikes;
    const max = 220;
    const geo = new THREE.ConeGeometry(1, 1, 4, 1).translate(0, 0.5, 0);
    const iBody = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const iHot = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iBody', iBody); geo.setAttribute('iHot', iHot);
    const mesh = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({ vertexShader: SPIKE_VS, fragmentShader: SPIKE_FS }), max);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0; mesh.frustumCulled = false;
    this.scene.add(mesh);
    const S = this._spikes = { max, list: [], mesh, iBody, iHot };
    this.effects.push({ update: (dt) => {
      let n = 0;
      for (let i = 0; i < S.list.length; i++) {
        const s = S.list[i];
        s.t += dt;
        if (s.t >= s.life) { S.list.splice(i, 1); i--; continue; }
        if (s.t < 0) continue;
        const k = s.t / s.life;
        // shoot out, hold, then pull back into the ground thinning out
        const grow = ease3(s.t / 0.07), out = k > 0.72 ? 1 - ease3((k - 0.72) / 0.28) : 1;
        const L = s.L * grow * (0.35 + 0.65 * out), W = s.W * (0.4 + 0.6 * out);
        _m.compose(s.p, s.q, _s.set(W, Math.max(0.001, L), W));
        mesh.setMatrixAt(n, _m);
        iBody.setXYZ(n, s.body[0], s.body[1], s.body[2]);
        iHot.setXYZ(n, s.hot[0] * (0.5 + 0.5 * out), s.hot[1] * (0.5 + 0.5 * out), s.hot[2] * (0.5 + 0.5 * out));
        n++;
      }
      mesh.count = n;
      if (n) { mesh.instanceMatrix.needsUpdate = true; iBody.needsUpdate = true; iHot.needsUpdate = true; }
      return true;
    } });
    return S;
  },

  // ---------------------------------------------------------------- impact frame (post)
  // pal: palette (the light side is tinted by its hot colour); o: { dur, inv (also flip), dark }
  impactFrame(pal = 'mono', o = {}) {
    if (!POST.impact) return;
    const P = palOf(pal);
    const m = Math.max(...P.body), light = P.body.map((x) => 2.4 * (0.5 + 0.5 * x / m));
    POST.impact({ dur: o.dur || 0.09, a: o.dark || [0.004, 0.004, 0.006], b: light, inv: o.inv !== false });
  },

  // ================================================================ composites
  // one full reference-style slash: the main crescent, a thin bright echo outside it, a faint one
  // inside, tangential flecks off the head and a few glints. c: centre of the swing circle; e1/e2: its
  // plane (sweep from e1 toward e2); r: radius
  slashFx(c, e1, e2, r, pal = 'azure', o = {}) {
    if (o.delay) { const d = o.delay; o = { ...o, delay: 0 }; const q = c.clone(), a = e1.clone(), b = e2.clone(); this.effects.push(this._after(d, () => this.slashFx(q, a, b, r, pal, o))); return; }
    const P = palOf(pal), life = o.life || 0.42, sweep = o.sweep || 0.09, ang = o.ang ?? 3.7, rot = o.rot ?? -0.4, spin = o.spin || 0;
    const w = o.w ?? r * 0.32;
    this.crescent({ c, e1, e2, r, w, ang, rot, pal, sweep, life, spin, tail: 0.5, curl: o.curl || 0, follow: o.follow });
    this.crescent({ c, e1, e2, r: r * 1.1, w: w * 0.28, ang: ang * 0.9, rot: rot + 0.12, pal, sweep: sweep * 1.15, life: life * 0.9, spin, tail: 0.65, thin: 1, shade: 0.15, lines: 10, flash: 0.5, curl: o.curl || 0, follow: o.follow });
    if (!this._cLow()) this.crescent({ c, e1, e2, r: r * 0.82, w: w * 0.5, ang: ang * 0.8, rot: rot + 0.3, pal, sweep: sweep * 1.4, life: life * 0.8, spin, tail: 0.6, shade: 0.35, alpha: 0.6, flash: 0.3, curl: o.curl || 0, follow: o.follow });
    // flecks thrown off tangentially at the head, and a few glints
    if (o.flecks !== false) {
      const n = _a.copy(e1).normalize(), m2 = _b.copy(e2).addScaledVector(n, -n.dot(e2)).normalize();
      const aEnd = rot + ang;
      const head = c.clone().addScaledVector(n, Math.cos(aEnd) * r).addScaledVector(m2, Math.sin(aEnd) * r);
      const tan = n.clone().multiplyScalar(-Math.sin(aEnd)).addScaledVector(m2, Math.cos(aEnd)).normalize();
      this.effects.push(this._after(sweep * 0.8, () => {
        this.streaks(head, { n: o.flecks || 10, dir: tan, cone: 0.35, speed: [6, 16], life: [0.18, 0.42], color: [...P.spark, 1], w: 0.035, len: 0.05, drag: 3, grav: 0.5 });
        this.glints(head, { n: 5, r: r * 0.5, size: 0.12, pal, life: 0.5 });
      }));
    }
    if (o.star) this.starFlash(o.starAt || c, o.star, pal, { delay: sweep * 0.7 });
  },

  // the spinning cut that leaves a vortex: wind-up glints and crossing scratches, a fat crescent that
  // sweeps all the way round with a dark glassy swirl inside it, cuts flashing across the middle, a big
  // star flash, then one last thin crescent racing round the rim.
  // getC(out) → centre (follows the caster); o: { r, pal, dur, n (cuts), tilt, cw (direction), final }
  vortexSlash(getC, o = {}) {
    const pal = o.pal || 'azure', P = palOf(pal), r = o.r || 2.4, dur = o.dur || 1.1, n = o.n || 4, cw = o.cw ? -1 : 1;
    const low = this._cLow();
    const c0 = new THREE.Vector3(); getC(c0);
    const tiltA = R() * 6.283, tilt = o.tilt ?? 0.18;
    const nrm = new THREE.Vector3(Math.cos(tiltA) * Math.sin(tilt), Math.cos(tilt), Math.sin(tiltA) * Math.sin(tilt)).normalize();
    const e1 = new THREE.Vector3(1, 0, 0).addScaledVector(nrm, -nrm.x).normalize(), e2 = new THREE.Vector3().crossVectors(nrm, e1).multiplyScalar(cw);
    const follow = (out) => getC(out);
    // wind-up: glints and thin crossing scratches round the body
    this.glints(c0, { n: low ? 6 : 12, r: 0.9, size: 0.14, pal, life: 0.35, drift: 1.5 });
    for (let i = 0; i < (low ? 2 : 4); i++) {
      const a = R() * 6.283, b = a + 2.2 + R() * 1.6, h = (R() - 0.5) * 1.2;
      const pa = c0.clone().add(_a.set(Math.cos(a) * 0.9, h, Math.sin(a) * 0.9)), pb = c0.clone().add(_a.set(Math.cos(b) * 1.1, -h * 0.5, Math.sin(b) * 1.1));
      if (this.slashLine) this.slashLine(pa, pb, 0.05, 0.16, P.hot.map((x) => x * 0.7));
    }
    const t0 = o.windup ?? 0.1;
    // the burst: one fat crescent all the way round + the swirl
    this.effects.push(this._after(t0, () => {
      this.crescent({ c: c0, e1, e2, r, w: r * 0.42, ang: 5.6, rot: R() * 6.283, pal, sweep: 0.13, life: dur * 0.75, spin: 5.5 * cw, tail: 0.35, follow, face: 0 });
      this.crescent({ c: c0, e1, e2, r: r * 1.12, w: r * 0.09, ang: 4.2, rot: R() * 6.283, pal, sweep: 0.16, life: dur * 0.6, spin: 6.5 * cw, tail: 0.6, thin: 1, shade: 0.1, lines: 8, follow, face: 0 });
      this.vortexDisc({ c: c0, n: nrm, r: r * 1.06, pal, life: dur, spin: 4.2 * cw, tw: 2.4 * cw, follow });
      this.starFlash(c0, r * 0.55, pal, { life: 0.2, rays: 0.3 });
      this.light(c0, 14, r * 4, 0.3, new THREE.Color(...P.glow).getHex());
      this.glints(c0, { n: low ? 8 : 18, r: r * 1.1, size: 0.12, pal, life: 0.8, flat: 0.25, stagger: dur * 0.6 });
    }));
    // cuts flashing across the middle, each with a short crescent orbiting at its own tilt
    for (let i = 0; i < n; i++) {
      const t = t0 + 0.1 + (i + 0.5) * (dur * 0.55) / n;
      this.effects.push(this._after(t, () => {
        const c = new THREE.Vector3(); getC(c);
        const a = R() * 6.283, h = (R() - 0.5) * 0.8;
        const pa = c.clone().add(_a.set(Math.cos(a) * 1.3, h, Math.sin(a) * 1.3)), pb = c.clone().add(_a.set(-Math.cos(a) * 1.3, -h, -Math.sin(a) * 1.3));
        if (this.slashLine) this.slashLine(pa, pb, 0.07, 0.14, P.hot);
        const tA = R() * 6.283, tl = 0.25 + R() * 0.35;
        const n2 = new THREE.Vector3(Math.cos(tA) * Math.sin(tl), Math.cos(tl), Math.sin(tA) * Math.sin(tl));
        const f1 = new THREE.Vector3(1, 0, 0).addScaledVector(n2, -n2.x).normalize(), f2 = new THREE.Vector3().crossVectors(n2, f1).multiplyScalar(cw);
        this.crescent({ c, e1: f1, e2: f2, r: r * (0.75 + R() * 0.35), w: r * 0.22, ang: 3.4, rot: R() * 6.283, pal, sweep: 0.08, life: 0.34, spin: 7 * cw, tail: 0.6, follow });
        this.streaks(c, { n: low ? 4 : 8, cone: 1, speed: [5, 12], life: [0.15, 0.35], color: [...P.spark, 1], w: 0.03, len: 0.05, drag: 3, grav: 0 });
      }));
    }
    // finale: the big star, then the last thin crescent along the rim
    if (o.final !== false) {
      this.effects.push(this._after(t0 + dur * 0.68, () => {
        const c = new THREE.Vector3(); getC(c);
        this.starFlash(c, r * 0.62, pal, { life: 0.34, rays: 0.5, wide: 1.6 });
        this.glints(c, { n: low ? 6 : 14, r: r * 0.8, size: 0.16, pal, life: 0.6 });
        this.crescent({ c, e1, e2, r: r * 1.05, w: r * 0.14, ang: 3.2, rot: R() * 6.283, pal, sweep: 0.12, life: 0.4, spin: 3 * cw, tail: 0.7, thin: 0.6, shade: 0.2, follow, face: 0 });
      }));
    }
  },
});

// ---------------------------------------------------------------- overrides
// the layered slash discs every kit used become reference-style crescents (Kine Slayer's cuts)
const PAL_OF_SLASH = (pal) => {
  if (!pal || !pal.core) return 'crimson';
  const [r, g, b] = pal.core;
  if (r > 1.3 && g < 0.5) return 'crimson';
  if (r > 1.3 && g > 0.9 && b < 0.8) return 'fire';
  if (b > r && b > g && r < 1.2) return 'ice';
  if (g > r && g > b) return 'toxic';
  return 'azure';
};
Object.assign(Fx.prototype, {
  slashDisc(c, from, to, size, pal, o = {}) {
    if (o.delay) { const d = o.delay; o = { ...o, delay: 0 }; const q = c.clone(), a = from.clone(), b = to.clone(); this.effects.push(this._after(d, () => this.slashDisc(q, a, b, size, pal, o))); return; }
    const r = size * 0.5, life = Math.max(0.3, (o.life || 0.3) * 1.35);
    this.slashFx(c, from, to, r, PAL_OF_SLASH(pal), { life, sweep: Math.min(0.12, life * 0.3), spin: (o.spin || 0) * 0.12, w: r * 0.3, flecks: o.shards ? Math.min(16, 4 + o.shards) : 6 });
  },
});
