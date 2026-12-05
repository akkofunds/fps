import * as THREE from 'three';
import { Fx } from './fire.js';
import { GLOSS } from './glossy.js';
import './arcs.js';
import './slashdisc.js';
import './novaStage.js';
import './chess.js';
import './vfx.js';
import './vfx2.js';
import { groundH } from '../world/terrain.js';

// Realism pass: the shared "anime" building blocks every kit was built from (glossy ribbons, 4-point
// sparkle stars, glowing crescent rings, flat shock rings, white flash cores, impact silhouettes)
// are swapped here for physical ones: a faint air smear where a limb or blade cut through the air,
// sparks, dust kicked off the ground, heat-haze ripples, volumetric smoke, real fireballs. The kits
// keep calling the same functions, so every character changes at once.

const R = Math.random;
const UP = new THREE.Vector3(0, 1, 0);
const FLAME = [2.6, 1.0, 0.24, 0.95], HOT = [3.0, 1.45, 0.42, 1], DARK = [0.5, 0.08, 0.02, 0];
const SPARK = [2.8, 2.0, 1.1, 1];

const lookOf = (pal) => (pal === GLOSS.fire ? 'fireSmoke' : pal === GLOSS.ice ? 'frost' : pal === GLOSS.cursed ? 'cursed'
  : pal === GLOSS.purple ? 'void' : pal === GLOSS.crimson || pal === GLOSS.scarlet ? 'crimson'
    : pal === GLOSS.ink || pal === GLOSS.inkDark ? 'inkMist' : pal === GLOSS.white ? 'dust' : 'smoke');
const sparkOf = (pal) => (pal && pal.core ? [Math.min(3, pal.core[0] * 2.4 + 0.5), Math.min(3, pal.core[1] * 2.4 + 0.4), Math.min(3, pal.core[2] * 2.4 + 0.3), 1] : SPARK);
const fiery = (pal) => pal === GLOSS.fire || pal === GLOSS.crimson || pal === GLOSS.scarlet;

const orig = {
  arc: Fx.prototype.arc,
  rockChunks: Fx.prototype.rockChunks,
};

Object.assign(Fx.prototype, {
  _low() { return this.fire.max < 3500; },

  // a dust kick on the ground under p (if it is near the ground)
  _groundDust(p, r = 1, alpha = 0.5, look = 'dust') {
    const gy = groundH(p.x, p.z);
    if (p.y - gy > 1.6 + r) return false;
    const n = this._low() ? 3 : 6;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.283 + R() * 0.6;
      this.sheet('volPuff', { p: new THREE.Vector3(p.x + Math.cos(a) * r * 0.3, gy + 0.22, p.z + Math.sin(a) * r * 0.3), v: new THREE.Vector3(Math.cos(a) * r * 2.4, 0.4 + R() * 0.6, Math.sin(a) * r * 2.4), life: 1.1, size0: r * 0.3, size1: r * 0.95, look, alpha, drag: 2.4, grav: 0.12, delay: R() * 0.04 });
    }
    return true;
  },

  // crescents / slash arcs: no glowing band — a faint smear of displaced air where the blade went
  arc(o) {
    if (o._glow) return null;
    const a = (o.alpha ?? 1);
    return orig.arc.call(this, { ...o, glow: false, additive: false, sparks: 0, ink: 0, w: (o.w || 0.25) * 0.5, core: [0.92, 0.92, 0.94], edge: [0.62, 0.62, 0.66], alpha: a * 0.22 });
  },
  // layered glowing slash discs → just the faint motion smear of the cut
  slashDisc(c, from, to, size, pal, o = {}) {
    if (o.delay) { const d = o.delay; o = { ...o, delay: 0 }; setTimeout(() => this.slashDisc(c, from, to, size, pal, o), d * 1000); return; }
    const e1 = from.clone().normalize(), e2 = to.clone().addScaledVector(e1, -e1.dot(to)).normalize(), n = new THREE.Vector3().crossVectors(e1, e2);
    const life = (o.life || 0.3) * (0.95 + R() * 0.1), spin = (o.spin ?? 3.2) * (0.9 + R() * 0.2);
    this._disc({ c: c.clone(), e1, e2, n, t: 0, tex: 'trail', color: [0.86, 0.86, 0.9], size: size * 0.95, alpha: 0.26, z: 0, rot: (R() - 0.5) * 0.16 - 0.3, life, spin, grow: 0.22 });
  },

  // the spiky contact flash → a spit of sparks
  impactStar(p, size = 1) {
    this.streaks(p, { n: Math.round(5 + size * 6), cone: 1, speed: [2, 7 * size], life: [0.08, 0.22], color: SPARK, w: 0.02, len: 0.025, drag: 4, grav: 6 });
  },
  starBurst(p, n, size, pal) {
    this.streaks(p, { n: Math.round(4 + n * 3), cone: 1, speed: [2, 6 + size * 6], life: [0.1, 0.3], color: sparkOf(pal), w: 0.024, len: 0.03, drag: 3, grav: 5 });
  },
  darkStar() {},
  ribbonCombo() {},
  hitSilhouette() {},

  // air-pressure arcs off a punch → a heat-haze ripple and a little dust if it is low
  airBurst(p, dir, heavy) {
    if (this.ripple) this.ripple(p, heavy ? 1.6 : 0.9, heavy ? 0.6 : 0.35);
    this._groundDust(p, heavy ? 0.9 : 0.5, 0.4);
  },
  // shock crescents on the ground → dust thrown out in a ring
  groundShock(c, r = 2) {
    if (this.ripple) this.ripple(c, r * 1.2, 0.55);
    if (!this._groundDust(c, Math.max(0.6, r * 0.55), 0.55)) this.sheet('volPuff', { p: c.clone(), life: 0.8, size0: r * 0.3, size1: r * 0.8, look: 'dust', alpha: 0.35, drag: 2 });
  },
  shockRing(p, dir, r = 0.35) {
    if (this.ripple) this.ripple(p, Math.max(0.8, r * 3), 0.45);
    this._groundDust(p, Math.max(0.5, r * 1.6), 0.45);
  },
  // the clean ring slash → displaced air
  liquidSlash(c, dir, size = 1) {
    if (this.ripple) this.ripple(c, size * 1.4, 0.55);
    this._groundDust(c, size * 0.7, 0.45);
  },
  // flat additive shock ring → ripple, and dust when it's on the ground
  ring(pos, radius) {
    if (this.ripple) this.ripple(pos, Math.min(6, radius * 0.9), 0.45);
    this._groundDust(pos, Math.min(3, radius * 0.45), 0.45);
  },
  // a rolling blast wave: dust raised along the ground as the front races outward
  shockwave(c, radius, dur = 1.4) {
    if (this.ripple) { this.ripple(c, Math.min(8, radius * 0.4), 1.0); setTimeout(() => this.ripple(c, Math.min(10, radius * 0.8), 0.7), 140); }
    let t = 0, acc = 0;
    const T = dur * 0.6, rate = this._low() ? 28 : 60;
    this.effects.push({ update: (dt) => {
      t += dt; acc += dt * rate;
      const k = Math.min(1, t / T), r = radius * (1 - (1 - k) * (1 - k));
      while (acc >= 1) {
        acc -= 1;
        const a = R() * 6.283, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
        this.sheet('volPuff', { p: new THREE.Vector3(x, groundH(x, z) + 0.35, z), v: new THREE.Vector3(Math.cos(a) * 6, 0.8 + R() * 1.5, Math.sin(a) * 6), life: 1.3, size0: 0.8 + radius * 0.03, size1: 2.2 + radius * 0.09, look: 'dust', alpha: 0.6 * (1 - k * 0.5), drag: 2, grav: 0.15 });
      }
      return t < T;
    } });
  },
  // a glowing ground crack → a scorched split in the ground, dust and rock thrown up
  groundCrack(c, r, pal, life = 2.4) {
    const gy = groundH(c.x, c.z);
    this.scorch(c.x, c.z, r * 0.8, Math.max(6, life * 3));
    this._groundDust(new THREE.Vector3(c.x, gy, c.z), r * 0.7, 0.6, 'dirt');
    if (orig.rockChunks) orig.rockChunks.call(this, new THREE.Vector3(c.x, gy + 0.2, c.z), this._low() ? 5 : 9, Math.max(0.6, r * 0.3));
  },

  // the swirling ribbon vortex → a real swirl: smoke (or frost / flame) dragged round and in
  vortex(p, o = {}) {
    const size = o.size || 1, pal = o.pal || GLOSS.cursed, dur = o.dur || 1.6;
    const look = lookOf(pal), hot = fiery(pal), sp = sparkOf(pal);
    const c = p.clone();
    if (this.ripple) this.ripple(c, size * 2.2, 0.6);
    let t = 0, acc = 0;
    const rate = (this._low() ? 12 : 24) * Math.min(1.6, 0.6 + size * 0.5);
    this.effects.push({ update: (dt) => {
      t += dt; acc += dt * rate;
      const k = t / dur;
      while (acc >= 1) {
        acc -= 1;
        const a = R() * 6.283, rr = size * (0.5 + R() * 1.1) * (1 - k * 0.4);
        const pos = new THREE.Vector3(c.x + Math.cos(a) * rr, c.y + (R() - 0.4) * size * 1.1, c.z + Math.sin(a) * rr);
        const s = size * (4.5 + R() * 3);
        const v = new THREE.Vector3(-Math.sin(a) * s - Math.cos(a) * s * 0.4, (R() - 0.2) * size * 1.4, Math.cos(a) * s - Math.sin(a) * s * 0.4);
        this.sheet('volPuff', { p: pos, v, life: 0.5 + R() * 0.35, size0: size * 0.3, size1: size * 0.85, look, alpha: 0.5, drag: 2.6, grav: 0 });
        if (hot && R() < 0.6) this.fire.emit(pos.x, pos.y, pos.z, v.x * 0.6, v.y * 0.6 + 1, v.z * 0.6, 0.3 + R() * 0.25, size * 0.55, size * 0.2, FLAME, DARK, 2.5, 1.5);
      }
      if (R() < 0.35) this.streaks(c, { n: 2, cone: 1, speed: [size * 3, size * 8], life: [0.12, 0.3], color: sp, w: 0.024, len: 0.03, drag: 3, grav: 0 });
      return t < dur;
    } });
    if (hot) this.light(c, 12 * size, 7 * size, dur * 0.6);
  },

  // explosions: a volumetric fireball with lobes and a smoke column (boomReal) plus licking flames
  explosion(p, radius, power = 1) {
    this.boomReal(p, Math.max(0.8, radius * 0.42 * Math.sqrt(power)), { sparks: Math.round(18 + 12 * power) });
    const n = Math.round(26 * power * (this._low() ? 0.5 : 1));
    for (let i = 0; i < n; i++) {
      const u = R() * 2 - 1, a = R() * 6.283, s = Math.sqrt(1 - u * u);
      const v = (3 + R() * 7) * radius / 4;
      this.fire.emit(p.x, p.y + 0.2, p.z, Math.cos(a) * s * v, Math.abs(u) * v * 0.8 + 1.5, Math.sin(a) * s * v, 0.4 + R() * 0.45, (0.6 + R() * 0.8) * power, 0.15, i < n * 0.25 ? HOT : FLAME, DARK, 3.2, 2.5);
    }
    this.shake(0.25 * power);
  },
});

export { Fx };
