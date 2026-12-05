import * as THREE from 'three';
import { fxTex } from './fxtex.js';

// CPU-simulated, GPU-drawn particle pool (one Points draw call per blend mode).
// Each particle: position, velocity, life, size start/end, color start/end (HDR, >1 blooms),
// drag, gravity (+ = up for hot air), spin-free soft sprites with a flame-shaped falloff.

const VERT = /* glsl */`
  attribute vec4 acolor; attribute float asize; attribute float aseed;
  varying vec4 vColor; varying float vSeed; varying float vPx;
  uniform float uScale; uniform float uMax;
  void main(){
    vColor = acolor; vSeed = aseed;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = min(uMax, asize * uScale / max(0.1, -mv.z));
    vPx = gl_PointSize;
  }`;
// 8×8 flipbook cell → uv (frame 0 top-left, like pack_atlas.py writes them)
const CELL = /* glsl */`
  vec2 cellUv(float f, vec2 uv) { float c = mod(f, 8.0), r = floor(f / 8.0); return vec2((c + uv.x) / 8.0, 1.0 - (r + 1.0 - uv.y) / 8.0); }
  float inBox(vec2 uv) { vec2 e = step(vec2(0.0), uv) * step(uv, vec2(1.0)); return e.x * e.y; }`;
// Fire: big sprites are frames of the volumetric fireball rendered in Blender (tools/vfx/fire_flip.py),
// played over the particle's life, flipped / tilted per particle so no two look alike, and coloured
// by the particle's (HDR) colour through a dark-red → body → white-hot ramp. Tiny sprites (sparks,
// embers) keep a cheap procedural teardrop.
const FRAG_ADD = /* glsl */`
  varying vec4 vColor; varying float vSeed; varying float vPx;
  uniform float uGain, uTime, uBody; uniform sampler2D uTex, uTex2;
  float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  ${CELL}
  void main(){
    float age = fract(vSeed), sd = floor(vSeed);
    vec2 p = gl_PointCoord - 0.5; p.y = -p.y;
    float a; vec3 col;
    if (vPx > 9.0 && vColor.b > vColor.r * 1.05) {
      // cold / unnatural hues (ice, cursed energy): a glowing vapour wisp, not a flame
      float ang2 = sd * 2.39996 + age * (fract(sd * 0.73) - 0.5) * 2.0;
      float c2 = cos(ang2), s2 = sin(ang2);
      vec2 uv = vec2(p.x * c2 - p.y * s2, p.x * s2 + p.y * c2) * 1.1 + 0.5;
      float f = 8.0 + age * 34.0 + fract(sd * 0.517) * 8.0;
      float f0 = floor(f);
      vec4 t = mix(texture2D(uTex2, cellUv(f0, uv)), texture2D(uTex2, cellUv(f0 + 1.0, uv)), f - f0);
      float w = t.a * inBox(uv) * smoothstep(0.5, 0.42, length(p));
      a = w * vColor.a * uGain * 0.85;
      float mx = max(max(vColor.r, vColor.g), max(vColor.b, 0.001));
      col = (vColor.rgb / mx) * (0.3 + 0.85 * clamp(t.r, 0.0, 1.0)) * min(1.4, 0.45 + mx * 0.25);
    } else if (vPx > 9.0) {
      float ang = (fract(sd * 0.6180339) - 0.5) * 0.8;
      float cs = cos(ang), sn = sin(ang);
      vec2 q = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs) * 1.08;
      q.x *= 1.3;                                 // flames are taller than they are wide
      if (fract(sd * 0.371) > 0.5) q.x = -q.x;
      vec2 uv = q + 0.5;
      float f = 9.0 + age * 40.0 + fract(sd * 0.1234) * 6.0;
      float f0 = floor(f);
      float i0 = texture2D(uTex, cellUv(f0, uv)).r, i1 = texture2D(uTex, cellUv(f0 + 1.0, uv)).r;
      float it = clamp(mix(i0, i1, f - f0) * inBox(uv) * 1.1, 0.0, 1.0);
      a = pow(it, 0.85) * vColor.a * uGain;
      // a real flame ramp in the particle's hue: deep, saturated edges → the body colour → a small,
      // hotter core. Normalising the (HDR) colour keeps overlapping flames from washing out to white.
      float mx = max(max(vColor.r, vColor.g), max(vColor.b, 0.001));
      vec3 hue = vColor.rgb / mx;
      vec3 deep = hue * hue * hue * 0.3;
      col = mix(deep, hue * 0.92, smoothstep(0.05, 0.6, it));
      col = mix(col, mix(hue, vec3(1.0, 0.8, 0.45), 0.4) * 1.2, smoothstep(0.76, 1.0, it) * 0.8);
      col *= min(1.2, 0.45 + mx * 0.22);
    } else {
      vec2 q = vec2(p.x * (1.0 + max(p.y, 0.0) * (1.2 + age * 1.6)), p.y * 0.92 + 0.04);
      float n = vn(p * (3.0 + age * 3.0) + vec2(sd * 3.7, sd * 1.9 - uTime * 2.6));
      float r = length(q) + (n - 0.5) * (0.18 + age * 0.34);
      float shape = smoothstep(0.5, 0.06, r) * smoothstep(0.5, 0.36, length(p));
      a = shape * shape * vColor.a * uGain;
      col = vColor.rgb * mix(vec3(1.0, 0.62, 0.45), vec3(1.0), shape);
    }
    if (a < 0.003) discard;
    // premultiplied: light added, and a little body over what is behind — overlapping flames
    // converge on their colour instead of summing to a white glare
    gl_FragColor = vec4(col * a, a * uBody);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
// Smoke: frames of the volumetric smoke puff rendered in Blender (tools/vfx/smoke_vol.py), lit and
// self-shadowed, turned to a random angle per particle and slowly rolling, tinted by the particle.
const FRAG_SMOKE = /* glsl */`
  varying vec4 vColor; varying float vSeed; varying float vPx;
  uniform sampler2D uTex;
  ${CELL}
  void main(){
    float age = fract(vSeed), sd = floor(vSeed);
    vec2 p = gl_PointCoord - 0.5; p.y = -p.y;
    float ang = sd * 2.39996 + age * (fract(sd * 0.73) - 0.5) * 1.6;
    float cs = cos(ang), sn = sin(ang);
    vec2 uv = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs) * 1.1 + 0.5;
    float f = 8.0 + age * 34.0 + fract(sd * 0.517) * 8.0;
    float f0 = floor(f);
    vec4 t = mix(texture2D(uTex, cellUv(f0, uv)), texture2D(uTex, cellUv(f0 + 1.0, uv)), f - f0);
    float a = t.a * inBox(uv) * vColor.a * smoothstep(0.5, 0.42, length(p));
    if (a < 0.003) discard;
    vec3 col = vColor.rgb * mix(0.55, 1.3, clamp(t.r, 0.0, 1.0));
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class ParticlePool {
  constructor(max, additive) {
    this.max = max; this.n = 0;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.age = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max);
    this.c0 = new Float32Array(max * 4); this.c1 = new Float32Array(max * 4);
    this.drag = new Float32Array(max); this.grav = new Float32Array(max);
    this.seed = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.aSeed = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('acolor', this.aCol); g.setAttribute('asize', this.aSize); g.setAttribute('aseed', this.aSeed);
    g.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 }, uGain: { value: 1 }, uMax: { value: 400 }, uTime: { value: 0 }, uTex: { value: fxTex(additive ? 'fire_ball' : 'smoke_vol_puff') }, uBody: { value: 0.85 }, uTex2: { value: fxTex('smoke_vol_puff') } },
      vertexShader: VERT, fragmentShader: additive ? FRAG_ADD : FRAG_SMOKE,
      transparent: true, depthWrite: false,
      blending: additive ? THREE.CustomBlending : THREE.NormalBlending,
      ...(additive ? { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation } : {}),
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 5;
  }

  // color arrays: [r, g, b, a]
  emit(x, y, z, vx, vy, vz, life, s0, s1, c0, c1, drag = 0, grav = 0) {
    let i = this.n;
    if (i >= this.max) i = Math.floor(Math.random() * this.max); else this.n++;
    const i3 = i * 3, i4 = i * 4;
    this.p[i3] = x; this.p[i3 + 1] = y; this.p[i3 + 2] = z;
    this.v[i3] = vx; this.v[i3 + 1] = vy; this.v[i3 + 2] = vz;
    this.life[i] = life; this.age[i] = 0; this.s0[i] = s0; this.s1[i] = s1;
    this.c0[i4] = c0[0]; this.c0[i4 + 1] = c0[1]; this.c0[i4 + 2] = c0[2]; this.c0[i4 + 3] = c0[3];
    this.c1[i4] = c1[0]; this.c1[i4 + 1] = c1[1]; this.c1[i4 + 2] = c1[2]; this.c1[i4 + 3] = c1[3];
    this.drag[i] = drag; this.grav[i] = grav; this.seed[i] = Math.random() * 100;
  }

  _kill(i) {
    const j = --this.n;
    if (i === j) return;
    const i3 = i * 3, j3 = j * 3, i4 = i * 4, j4 = j * 4;
    for (let k = 0; k < 3; k++) { this.p[i3 + k] = this.p[j3 + k]; this.v[i3 + k] = this.v[j3 + k]; }
    for (let k = 0; k < 4; k++) { this.c0[i4 + k] = this.c0[j4 + k]; this.c1[i4 + k] = this.c1[j4 + k]; }
    this.life[i] = this.life[j]; this.age[i] = this.age[j]; this.s0[i] = this.s0[j]; this.s1[i] = this.s1[j];
    this.drag[i] = this.drag[j]; this.grav[i] = this.grav[j]; this.seed[i] = this.seed[j];
  }

  update(dt, viewportH) {
    this.mat.uniforms.uScale.value = viewportH * 0.9;
    this.mat.uniforms.uTime.value += dt;
    const P = this.aPos.array, C = this.aCol.array, S = this.aSize.array, SD = this.aSeed.array;
    for (let i = 0; i < this.n; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) { this._kill(i); i--; continue; }
      const i3 = i * 3;
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.v[i3] *= dr; this.v[i3 + 1] = this.v[i3 + 1] * dr + this.grav[i] * dt; this.v[i3 + 2] *= dr;
      this.p[i3] += this.v[i3] * dt; this.p[i3 + 1] += this.v[i3 + 1] * dt; this.p[i3 + 2] += this.v[i3 + 2] * dt;
    }
    for (let i = 0; i < this.n; i++) {
      const t = this.age[i] / this.life[i];
      const i3 = i * 3, i4 = i * 4;
      P[i3] = this.p[i3]; P[i3 + 1] = this.p[i3 + 1]; P[i3 + 2] = this.p[i3 + 2];
      // ease the alpha in quickly, out smoothly
      const fade = Math.min(1, t * 8) * (1 - t * t);
      C[i4] = this.c0[i4] + (this.c1[i4] - this.c0[i4]) * t;
      C[i4 + 1] = this.c0[i4 + 1] + (this.c1[i4 + 1] - this.c0[i4 + 1]) * t;
      C[i4 + 2] = this.c0[i4 + 2] + (this.c1[i4 + 2] - this.c0[i4 + 2]) * t;
      C[i4 + 3] = (this.c0[i4 + 3] + (this.c1[i4 + 3] - this.c0[i4 + 3]) * t) * fade;
      S[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      SD[i] = Math.floor(this.seed[i]) + Math.min(0.999, t);
    }
    const g = this.points.geometry;
    g.setDrawRange(0, this.n);
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = this.aSeed.needsUpdate = true;
    this.aPos.clearUpdateRanges(); this.aPos.addUpdateRange(0, this.n * 3);
    this.aCol.clearUpdateRanges(); this.aCol.addUpdateRange(0, this.n * 4);
    this.aSize.clearUpdateRanges(); this.aSize.addUpdateRange(0, this.n);
    this.aSeed.clearUpdateRanges(); this.aSeed.addUpdateRange(0, this.n);
  }
}
