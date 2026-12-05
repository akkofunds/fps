import * as THREE from 'three';
import { B } from './rig.js';

// Blood on the fighters themselves. Every hit leaves a wound where it landed: a dark wet patch with
// a spatter halo, and runs of blood that creep down the body from it over the next seconds. On top
// of the wounds, the whole body gets steadily more blood-soaked the more hurt the fighter is.
//
// Patterns live in the mesh's bind space (the skinned `position` attribute), so a wound sticks to
// the skin and moves with it through every animation. Wounds are placed by turning the hit point
// into the nearest bone's frame and from there into bind space.

const MAXW = 6;
export const BLOOD_GLSL_PARS = /* glsl */`
  uniform vec4 uBW[${MAXW}];
  uniform float uBA[${MAXW}];
  uniform float uBAmt, uBUnit;
  uniform vec3 uBDown;
  varying vec3 vBP;
  float bH(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float bN(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(bH(i), bH(i + vec3(1.0, 0.0, 0.0)), f.x), mix(bH(i + vec3(0.0, 1.0, 0.0)), bH(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
               mix(mix(bH(i + vec3(0.0, 0.0, 1.0)), bH(i + vec3(1.0, 0.0, 1.0)), f.x), mix(bH(i + vec3(0.0, 1.0, 1.0)), bH(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z); }
  float bF(vec3 x){ return bN(x) * 0.55 + bN(x * 2.13 + 7.1) * 0.3 + bN(x * 4.37 + 3.3) * 0.15; }
  // 0 clean skin / cloth .. 1 soaked; .y = how fresh (wet) it is
  vec2 bloodMask(){
    vec3 p = vBP / uBUnit;                       // metres, bind space
    float m = 0.0, fresh = 0.0;
    if (uBAmt > 0.001) {
      // soaked through in blotches, plus fine spatter everywhere
      float f = bF(p * 4.2);
      float th = 1.0 - uBAmt * 0.5;
      m = smoothstep(th, th + 0.07, f) * 0.92;
      float sp = bN(p * 41.0);
      m = max(m, smoothstep(0.88 - uBAmt * 0.12, 0.92 - uBAmt * 0.12, sp) * step(0.4, bF(p * 2.7 + 11.0)) * min(1.0, uBAmt * 2.2));
    }
    for (int k = 0; k < ${MAXW}; k++) {
      vec4 w = uBW[k];
      if (w.w <= 0.0) continue;
      float r = w.w, age = uBA[k];
      vec3 d = p - w.xyz;
      float L = length(d);
      if (L > r * 4.5) continue;
      float down = dot(d, uBDown);
      vec3 lat = d - uBDown * down;
      float n = bF(p * 9.0 + float(k) * 3.7);
      // the wound: a ragged dark patch, wettest in the middle
      float n2 = bN(p * 31.0 + float(k) * 1.3);
      float splat = 1.0 - smoothstep(r * 0.45, r, L + (n - 0.5) * r * 1.5 + (n2 - 0.5) * r * 0.5);
      // a halo of spatter thrown around it
      float spat = smoothstep(0.82, 0.87, bN(p * 52.0 + float(k) * 9.0)) * (1.0 - smoothstep(r * 0.9, r * 2.4, L));
      // runs: thin streams from the wound down the body, creeping further as it ages
      float colN = bN(lat * 46.0 + float(k) * 5.1);
      float run = r * (0.7 + 3.4 * bN(lat * 15.0 + 9.0)) * clamp(age * 0.55 + 0.12, 0.0, 1.0);
      float stream = smoothstep(0.6, 0.68, colN) * (1.0 - smoothstep(r * 0.45, r * 0.85, length(lat)));
      float drip = stream * step(0.0, down) * (1.0 - smoothstep(run * 0.75, run, down));
      // a bead at the end of each run
      drip = max(drip, smoothstep(0.55, 0.6, colN) * (1.0 - smoothstep(r * 0.4, r * 0.8, length(lat))) * (1.0 - smoothstep(0.0, r * 0.12, abs(down - run * 0.88))) * step(0.0, down));
      float wm = max(splat, max(spat, drip));
      m = max(m, wm);
      fresh = max(fresh, wm * (1.0 - smoothstep(8.0, 30.0, age)));
    }
    return vec2(clamp(m, 0.0, 1.0), fresh);
  }`;

// patch a character material's shader (Lambert) with the blood; `mat` owns the uniforms
export function bloodShader(sh, mat) {
  const u = mat._blood || (mat._blood = makeUniforms());
  Object.assign(sh.uniforms, u);
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vBP;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBP = position;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\n' + BLOOD_GLSL_PARS)
    .replace('#include <map_fragment>', `#include <map_fragment>
      vec2 bM2 = bloodMask();
      float bM = bM2.x;
      // fresh blood is a deep glossy crimson; old blood dries to a near-black brown
      vec3 bCol = mix(vec3(0.016, 0.005, 0.003), vec3(0.04, 0.0016, 0.002), bM2.y) * (0.65 + 0.7 * bN(vBP / uBUnit * 23.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, bCol, bM * 0.96);`);
}
// the emissive part (the painted, self-lit look must not glow through the blood) + the wet sheen
export const BLOOD_EMISSIVE = /* glsl */`
      totalEmissiveRadiance = mix(totalEmissiveRadiance, bCol * 0.55, bM * 0.97);
      {
        float wet = pow(max(0.0, dot(normal, normalize(vec3(0.3, 0.55, 0.78)))), 34.0) + pow(max(0.0, dot(normal, normalize(vec3(-0.5, 0.35, 0.79)))), 60.0) * 0.6;
        totalEmissiveRadiance += vec3(0.34, 0.09, 0.08) * wet * bM * (0.3 + 0.7 * bM2.y);
      }`;

function makeUniforms() {
  return {
    uBW: { value: Array.from({ length: MAXW }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uBA: { value: new Float32Array(MAXW) },
    uBAmt: { value: 0 },
    uBUnit: { value: 1 },
    uBDown: { value: new THREE.Vector3(0, -1, 0) },
  };
}

// bones a wound can sit on, as segments (bone → next joint)
const SEGS = [
  ['hips', 'spine'], ['spine', 'chest'], ['chest', 'upperChest'], ['upperChest', 'neck'], ['neck', 'head'], ['head', null],
  ['upperArmL', 'foreArmL'], ['foreArmL', 'handL'], ['upperArmR', 'foreArmR'], ['foreArmR', 'handR'],
  ['upperLegL', 'lowerLegL'], ['lowerLegL', 'footL'], ['upperLegR', 'lowerLegR'], ['lowerLegR', 'footR'],
];
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Vector3();
const _m = new THREE.Matrix4(), _mi = new THREE.Matrix4(), _bi = new THREE.Matrix4();

export class BodyBlood {
  constructor(inst) {
    this.inst = inst;
    this.meshes = inst.meshes.filter((m) => m.isSkinnedMesh && !m.userData.outline);
    this.wounds = [];   // { bone, local: Vector3 (bone space), r, t }
    this.amt = 0;
    this.headEnd = inst.rig.ends.head || null;
    // per mesh: bind-space "down" and units per metre
    this.info = this.meshes.map((m) => {
      const ib = new THREE.Matrix4().copy(m.bindMatrix).invert();
      const down = new THREE.Vector3(0, -1, 0).transformDirection(ib);
      const unit = new THREE.Vector3().setFromMatrixScale(ib).x || 1;
      return { ib, down, unit };
    });
    for (let i = 0; i < this.meshes.length; i++) {
      const u = this._u(i);
      u.uBDown.value.copy(this.info[i].down);
      u.uBUnit.value = this.info[i].unit;
    }
  }
  _u(i) { const mat = this.meshes[i].material; return mat._blood || (mat._blood = makeUniforms()); }

  // a hit at world point p (radius r metres)
  wound(p, r = 0.16) {
    const rig = this.inst.rig;
    let best = null, bd = 1e9;
    for (const [a, b] of SEGS) {
      const ba = rig.bones[B[a]];
      ba.getWorldPosition(_a);
      if (b) rig.bones[B[b]].getWorldPosition(_b); else if (this.headEnd) this.headEnd.getWorldPosition(_b); else _b.copy(_a).add(_c.set(0, 0.2, 0));
      _c.subVectors(_b, _a);
      const L2 = _c.lengthSq();
      const t = L2 > 1e-8 ? Math.max(0, Math.min(1, _p.subVectors(p, _a).dot(_c) / L2)) : 0;
      _q.copy(_a).addScaledVector(_c, t);
      const d = _q.distanceTo(p);
      if (d < bd) { bd = d; best = { bone: ba, on: _q.clone() }; }
    }
    if (!best) return;
    // pull the point onto the body's surface (about a limb's radius from the bone, facing the blow)
    const off = _p.subVectors(p, best.on);
    const ol = off.length();
    const surf = best.on.clone().addScaledVector(ol > 1e-4 ? off.divideScalar(ol) : off.set(0, 0, 1), Math.min(ol, 0.11));
    best.bone.updateWorldMatrix(true, false);
    const local = surf.applyMatrix4(_mi.copy(best.bone.matrixWorld).invert());
    if (this.wounds.length >= MAXW) this.wounds.shift();
    this.wounds.push({ bone: best.bone, local, r: r * (0.85 + Math.random() * 0.3), t: 0 });
    this._place();
  }
  setAmount(a) {
    a = Math.max(0, Math.min(1, a));
    if (Math.abs(a - this.amt) < 0.002) return;
    this.amt = a;
    for (let i = 0; i < this.meshes.length; i++) this._u(i).uBAmt.value = a;
  }
  clear() { this.wounds.length = 0; this._place(); this.setAmount(0); }
  update(dt) {
    if (!this.wounds.length) return;
    for (const w of this.wounds) w.t += dt;
    for (let i = 0; i < this.meshes.length; i++) {
      const A = this._u(i).uBA.value;
      for (let k = 0; k < this.wounds.length; k++) A[k] = this.wounds[k].t;
    }
  }
  // bone-space wound → each mesh's bind space (in metres)
  _place() {
    for (let i = 0; i < this.meshes.length; i++) {
      const m = this.meshes[i], sk = m.skeleton, info = this.info[i], u = this._u(i);
      for (let k = 0; k < MAXW; k++) {
        const w = this.wounds[k], v = u.uBW.value[k];
        if (!w) { v.set(0, 0, 0, 0); continue; }
        const j = sk.bones.indexOf(w.bone);
        if (j < 0) { v.set(0, 0, 0, 0); continue; }
        // bind world = boneInverse⁻¹ · bone-local; mesh space = bindMatrix⁻¹ · bind world
        _p.copy(w.local).applyMatrix4(_bi.copy(sk.boneInverses[j]).invert()).applyMatrix4(info.ib);
        v.set(_p.x / info.unit, _p.y / info.unit, _p.z / info.unit, w.r);
        u.uBA.value[k] = w.t;
      }
    }
  }
}
