import * as THREE from 'three';
import { Fx } from './fire.js';
import { LOOK } from './vfx.js';
import { GORE } from './gore.js';
import { groundH } from '../world/terrain.js';

// Realistic combat VFX: what a hit, a slam, an explosion or an elemental fist looks like in a gritty,
// grounded wizard fight. Nothing glows that wouldn't: blood is liquid, dust is dust, fire is fire
// (Blender volumetric flipbooks), ice is lit glassy shards, lightning is a jagged white-hot bolt.
// Built on vfx.js (flipbooks, stretched sparks, still segments) and gore.js (blood).

const R = Math.random;
const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _e = new THREE.Euler();

const EMBER = [3.2, 1.25, 0.3, 1], EMBER_HOT = [3.6, 2.4, 1.0, 1];
const ARC = [1.8, 2.3, 3.6, 1], ARC_CORE = [3.4, 3.5, 3.8, 1];

// ---------------------------------------------------------------- ice shards (lit, glassy)
let SHARD = null;
function shardGeo() {
  if (SHARD) return SHARD;
  // a long irregular crystal: a skewed hexagonal bipyramid
  const g = new THREE.CylinderGeometry(0.0, 1.0, 1.0, 6, 1);
  const top = new THREE.CylinderGeometry(1.0, 0.0, 0.45, 6, 1); top.translate(0, -0.72, 0);
  const geo = new THREE.BufferGeometry();
  const merge = (a, b) => {
    const pa = a.toNonIndexed().attributes.position.array, pb = b.toNonIndexed().attributes.position.array;
    const arr = new Float32Array(pa.length + pb.length); arr.set(pa); arr.set(pb, pa.length); return arr;
  };
  geo.setAttribute('position', new THREE.BufferAttribute(merge(g, top), 3));
  geo.scale(0.32, 1, 0.26);
  geo.computeVertexNormals();
  return (SHARD = geo);
}
class Shards {
  constructor(scene, max) {
    this.max = max;
    this.mesh = new THREE.InstancedMesh(shardGeo(), new THREE.MeshStandardMaterial({
      color: 0x9cc9e6, roughness: 0.03, metalness: 0.35, transparent: true, opacity: 0.78,
      emissive: new THREE.Color(0.03, 0.08, 0.13), flatShading: true,
    }), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.castShadow = false;
    scene.add(this.mesh);
    this.s = [];
  }
  add(p, v, size, spin) {
    if (this.s.length >= this.max) this.s.shift();
    this.s.push({ p: p.clone(), v: v.clone(), size, rot: new THREE.Euler(R() * 6.3, R() * 6.3, R() * 6.3), spin: spin.clone(), t: 0, life: 1.1 + R() * 0.6, rest: false });
  }
  update(dt) {
    let n = 0;
    for (let i = 0; i < this.s.length; i++) {
      const e = this.s[i]; e.t += dt;
      if (e.t >= e.life) { this.s.splice(i, 1); i--; continue; }
      if (!e.rest) {
        e.v.y -= 12 * dt; e.p.addScaledVector(e.v, dt);
        e.rot.x += e.spin.x * dt; e.rot.y += e.spin.y * dt; e.rot.z += e.spin.z * dt;
        const gy = groundH(e.p.x, e.p.z);
        if (e.p.y < gy + e.size * 0.2) { e.p.y = gy + e.size * 0.2; if (Math.abs(e.v.y) > 2) { e.v.y *= -0.25; e.v.x *= 0.5; e.v.z *= 0.5; } else e.rest = true; }
      }
      const k = e.t / e.life, sc = e.size * (k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1);
      _m.compose(e.p, _q.setFromEuler(e.rot), _s.set(sc, sc, sc));
      this.mesh.setMatrixAt(n++, _m);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

Object.assign(Fx.prototype, {
  _real() {
    if (this.real) return this.real;
    const big = this.fire.max >= 3500;
    const X = this.real = { low: !big, shards: new Shards(this.scene, big ? 90 : 36) };
    this._v2();
    this.effects.push({ update: (dt) => { X.shards.update(dt); return true; } });
    return X;
  },

  // ---------------------------------------------------------------- elements
  // ice breaking off a hit: glassy shards thrown along the blow, frost vapour rolling off
  iceShatter(p, dir, n = 10, size = 0.12) {
    const X = this._real();
    const k = X.low ? 0.6 : 1;
    for (let i = 0; i < Math.round(n * k); i++) {
      _a.set(dir.x + (R() - 0.5) * 1.4, (dir.y || 0) + R() * 1.1, dir.z + (R() - 0.5) * 1.4).normalize().multiplyScalar(3 + R() * 6);
      X.shards.add(_b.copy(p).add(_c.set((R() - 0.5) * 0.2, (R() - 0.5) * 0.2, (R() - 0.5) * 0.2)), _a, size * (0.4 + R() * 0.9), _c.set((R() - 0.5) * 18, (R() - 0.5) * 18, (R() - 0.5) * 18));
    }
    this.streaks(p, { n: 10, dir, cone: 0.7, speed: [4, 10], life: [0.15, 0.35], color: [1.6, 2.2, 2.8, 0.9], w: 0.025, len: 0.03, drag: 4, grav: 8 });
    this.sheet('volPuff', { p: p.clone(), v: _a.set(dir.x, 0.3, dir.z).multiplyScalar(1.4), life: 0.9, size0: 0.3, size1: 0.85, look: 'frost', alpha: 0.32, drag: 2.2, grav: -0.15 });
  },
  // fire bursting off a hit: a small volumetric fireball, embers, a puff of dark smoke
  fireBurst(p, dir, size = 0.8) {
    this.sheet('fireBall', { p: p.clone().addScaledVector(dir, 0.15), v: _a.set(dir.x, 0.4, dir.z).multiplyScalar(1.8), life: 0.55, size0: size * 0.5, size1: size * 0.95, look: LOOK.fire, alpha: 0.85, drag: 3, grav: 1.2 });
    this.streaks(p, { n: 14, dir, cone: 0.75, up: 0.3, speed: [3, 9], life: [0.3, 0.8], color: EMBER, w: 0.028, len: 0.035, drag: 2, grav: 2.5 });
    this.sheet('volPuff', { p: p.clone().addScaledVector(UP, 0.2), v: _a.set(dir.x * 0.6, 1.4, dir.z * 0.6), life: 1.3, size0: size * 0.5, size1: size * 1.6, look: 'fireSmoke', alpha: 0.8, drag: 1.5, grav: 0.4, delay: 0.08 });
    this.light(p, 5 * size, 5, 0.16, 0xff7a2a);
  },
  // a jagged bolt from a to b: a white-hot core over a bluish glow, built from still segments
  bolt(a, b, o = {}) {
    const V = this._v2();
    const segs = o.segs || 9, jag = o.jag ?? 0.18, life = o.life || 0.09, w = o.w || 0.035;
    const pts = [a.clone()];
    const d = _a.subVectors(b, a), L = d.length();
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      pts.push(new THREE.Vector3().copy(a).addScaledVector(d, t).add(_c.set((R() - 0.5), (R() - 0.5), (R() - 0.5)).multiplyScalar(L * jag * Math.sin(Math.PI * t) * 2)));
    }
    pts.push(b.clone());
    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 1], p1 = pts[i];
      V.streaks.add(p1.x, p1.y, p1.z, p1.x - p0.x, p1.y - p0.y, p1.z - p0.z, life, o.color || ARC, w * 3.2, 1, 0, 0, 1);
      V.streaks.add(p1.x, p1.y, p1.z, p1.x - p0.x, p1.y - p0.y, p1.z - p0.z, life, o.core || ARC_CORE, w, 1, 0, 0, 1);
      if (o.branch !== false && R() < 0.22 && i < pts.length - 1) this.bolt(p1, p1.clone().add(_c.set((R() - 0.5), (R() - 0.5), (R() - 0.5)).multiplyScalar(L * 0.35)), { ...o, segs: 4, branch: false, w: w * 0.6 });
    }
  },
  // electric discharge crackling round a point for a moment
  crackle(p, r = 0.8, dur = 0.25, o = {}) {
    let t = 0, next = 0;
    this.effects.push({ update: (dt) => {
      t += dt; next -= dt;
      if (next <= 0) {
        next = 0.035;
        const n = 2 + ((R() * 2) | 0);
        for (let k = 0; k < n; k++) this.bolt(p, _b.copy(p).add(_c.set(R() - 0.5, R() - 0.5, R() - 0.5).normalize().multiplyScalar(r * (0.5 + R() * 0.6))).clone(), { life: 0.06, segs: 6, ...o });
      }
      return t < dur;
    } });
    this.light(p, 12, r * 6, dur, o.light || 0x8fb4ff);
  },

  // ---------------------------------------------------------------- the hit
  // a blow landing: blood out of it (the main event), dust knocked off the body, and the striker's
  // element on top. kind: 'fist' | 'fire' | 'ice' | 'cursed' | 'ink' | 'spear' | 'chess'
  hitReal(p, dir, kind = 'fist', heavy = false) {
    const d = _a.set(dir.x, dir.y || 0, dir.z); if (d.lengthSq() < 1e-6) d.set(0, 0, 1); d.normalize();
    const D = d.clone();
    const power = heavy ? 1.5 : 0.75;
    this.bloodHit(p, D, kind === 'spear' ? power * 1.25 : power);
    // dust knocked off clothes / the air the blow displaced
    this.sheet('volPuff', { p: p.clone().addScaledVector(D, 0.12), v: D.clone().multiplyScalar(heavy ? 2.4 : 1.4), life: heavy ? 0.9 : 0.7, size0: heavy ? 0.45 : 0.3, size1: heavy ? 1.4 : 0.85, look: 'dust', alpha: GORE.on ? 0.3 : 0.55, drag: 2.6, grav: -0.2 });
    switch (kind) {
      case 'fire': this.fireBurst(p, D, heavy ? 1.2 : 0.75); break;
      case 'ice': this.iceShatter(p, D, heavy ? 10 : 5, heavy ? 0.1 : 0.07); break;
      case 'cursed': this.crackle(p, heavy ? 1.1 : 0.7, heavy ? 0.3 : 0.18); this.sheet('volPuff', { p: p.clone(), v: D.clone().multiplyScalar(1.2), life: 0.9, size0: 0.35, size1: 1.1, look: 'cursed', alpha: 0.6, drag: 2.5 }); break;
      case 'ink': this.bloodHit(p.clone().addScaledVector(D, 0.1), D, power * 0.8, { ink: true }); break;
      default: break;
    }
    if (heavy && this.ripple) this.ripple(p, 2.2, 0.9);
    else if (this.ripple) this.ripple(p, 1.1, 0.45);
    if (heavy) {
      // a heavy blow throws grit off the ground under it
      const gy = groundH(p.x, p.z);
      if (p.y - gy < 2.0) {
        for (let k = 0; k < 4; k++) {
          const a = R() * 6.283;
          this.sheet('volPuff', { p: new THREE.Vector3(p.x + Math.cos(a) * 0.3, gy + 0.2, p.z + Math.sin(a) * 0.3), v: new THREE.Vector3(Math.cos(a) * 2.2 + D.x * 2, 0.5, Math.sin(a) * 2.2 + D.z * 2), life: 1.0, size0: 0.5, size1: 1.5, look: 'dust', alpha: 0.5, drag: 2.4, grav: 0.1, delay: k * 0.02 });
        }
      }
    }
  },

  // the fist / foot during a swing: fire licks off a burning fist, frost vapour off a frozen one
  fistTrail(getP, dur, kind) {
    if (kind !== 'fire' && kind !== 'ice') return;
    const p = new THREE.Vector3(), prev = new THREE.Vector3();
    let t = 0, first = true;
    this.effects.push({ update: (dt) => {
      t += dt;
      getP(p);
      if (first) { prev.copy(p); first = false; }
      _b.subVectors(p, prev);
      if (kind === 'fire') {
        if (R() < 0.6) this.sheet('fireBall', { p: p.clone(), v: _c.copy(_b).multiplyScalar(-4).add(UP), life: 0.3, size0: 0.24, size1: 0.1, look: LOOK.fire, alpha: 0.7, f0: 10, f1: 44, drag: 3, grav: 1.5 });
        if (R() < 0.5) this.streaks(p, { n: 1, cone: 1, up: 0.6, speed: [0.5, 2], life: [0.3, 0.6], color: EMBER_HOT, w: 0.02, len: 0.03, drag: 1, grav: -1 });
      } else if (R() < 0.45) {
        this.sheet('volPuff', { p: p.clone(), v: _c.copy(_b).multiplyScalar(-3), life: 0.6, size0: 0.12, size1: 0.38, look: 'frost', alpha: 0.35, drag: 2, grav: -0.3 });
      }
      prev.copy(p);
      return t < dur;
    } });
  },

  // ---------------------------------------------------------------- ground
  // a heavy body / blow hitting the ground: dust thrown out in a ring, grit, a little debris
  slamReal(c, r = 2.5, o = {}) {
    const gy = groundH(c.x, c.z);
    const n = this.real && this.real.low ? 5 : 9;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.283 + R() * 0.5;
      this.sheet('volPuff', { p: new THREE.Vector3(c.x + Math.cos(a) * r * 0.25, gy + 0.25, c.z + Math.sin(a) * r * 0.25), v: new THREE.Vector3(Math.cos(a) * r * 2.2, 0.6 + R(), Math.sin(a) * r * 2.2), life: 1.4, size0: r * 0.35, size1: r * 1.0, look: o.look || 'dust', alpha: 0.65, drag: 2.2, grav: 0.15, delay: R() * 0.05 });
    }
    this.sheet('volBurst', { p: new THREE.Vector3(c.x, gy + r * 0.35, c.z), v: new THREE.Vector3(0, 1.2, 0), life: 1.6, size0: r * 0.8, size1: r * 1.9, look: o.look || 'dust', alpha: 0.75, drag: 1.4, grav: 0.3 });
    this.streaks(new THREE.Vector3(c.x, gy + 0.2, c.z), { n: 18, dir: UP, cone: 0.8, up: 0.9, speed: [4, 11], life: [0.4, 0.8], color: [0.55, 0.45, 0.34, 1], w: 0.05, len: 0.02, drag: 1, grav: 20 });
  },

  // ---------------------------------------------------------------- explosions
  // a real explosion: volumetric fireball and lobes, a flash, flying embers, smoke rolling up after
  // it, dust thrown out along the ground and a scorch mark
  boomReal(p, r = 2.5, o = {}) {
    const look = LOOK[o.fire || 'fire'];
    this.sheet('fireBall', { p: p.clone(), life: 1.0, size0: r * 1.6, size1: r * 2.3, look, rot: R() * 6.28, spin: 0, drag: 0, grav: 0.8 });
    const lobes = this.real && this.real.low ? 2 : 5;
    for (let k = 0; k < lobes; k++) {
      const a = R() * 6.283, u = R() * 0.8 - 0.1;
      _b.set(Math.cos(a) * Math.sqrt(1 - u * u), u, Math.sin(a) * Math.sqrt(1 - u * u));
      this.sheet('fireBall', { p: p.clone().addScaledVector(_b, r * 0.5), v: _b.clone().multiplyScalar(r * 2.4), life: 0.75 + R() * 0.25, size0: r * 0.9, size1: r * 1.5, look, delay: R() * 0.05, drag: 3, grav: 1.4 });
    }
    this.sheet('volColumn', { p: p.clone().addScaledVector(UP, r * 0.9), v: new THREE.Vector3(0, r * 0.4, 0), life: 2.6, size0: r * 1.8, size1: r * 3.0, look: o.smoke || 'fireSmoke', alpha: 0.9, delay: 0.25, drag: 0.6, grav: 0.2 });
    this.sheet('volBurst', { p: p.clone().addScaledVector(UP, r * 0.3), v: new THREE.Vector3(0, r * 0.5, 0), life: 2.0, size0: r * 1.4, size1: r * 2.8, look: o.smoke || 'fireSmoke', alpha: 0.85, delay: 0.12, drag: 1.0, grav: 0.3 });
    this.streaks(p, { n: o.sparks ?? 34, cone: 1, up: 0.45, speed: [r * 3, r * 9], life: [0.4, 1.0], color: EMBER, w: 0.05, len: 0.035, drag: 1.5, grav: 9 });
    const gy = groundH(p.x, p.z);
    if (p.y - gy < r * 1.3) { this.slamReal(new THREE.Vector3(p.x, gy, p.z), r * 0.9, { look: 'dirt' }); this.scorch(p.x, p.z, r * 1.2, 14); }
    this.light(p, 40 * r, r * 7, 0.35, o.light || 0xff8a3a);
  },
});
