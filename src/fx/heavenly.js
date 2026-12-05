import * as THREE from 'three';
import { Fx } from './fire.js';
import { GLOSS } from './glossy.js';
import './arcs.js';
import { SLASH_PAL, slashTex } from './slashdisc.js';

// Kine Slayer VFX: no cursed energy, so nothing glows with power. Everything here is steel, air and
// impact: blade trails that follow the spear's edge, thin anime slash lines, wind streaks behind a
// body moving too fast, dust and broken ground, and the Inverted Spear's "null" shatter.

const R = Math.random;
const STEEL = [3.0, 3.1, 3.3, 1], STEEL_E = [0.9, 1.0, 1.25, 0];
const EDGE = [3.6, 3.6, 3.8, 1], EDGE_E = [1.4, 1.5, 1.9, 0];
const WIND = [1.4, 1.5, 1.6, 0.55], WIND_E = [0.8, 0.85, 0.95, 0];
const DUST0 = [0.46, 0.42, 0.36, 0.6], DUST1 = [0.55, 0.52, 0.46, 0];
const NULL0 = [0.25, 0.3, 0.5, 0.9], NULL1 = [0.03, 0.03, 0.08, 0];

// a tapered streak texture (bright core, soft edges, pointed ends)
let STREAK = null;
function streakTex() {
  if (STREAK) return STREAK;
  const c = document.createElement('canvas'); c.width = 128; c.height = 16;
  const g = c.getContext('2d');
  const img = g.createImageData(128, 16);
  for (let x = 0; x < 128; x++) for (let y = 0; y < 16; y++) {
    const u = x / 127, v = Math.abs(y / 15 - 0.5) * 2;
    const taper = Math.pow(Math.sin(Math.PI * u), 0.7);       // pointed at both ends
    const w = Math.max(0, 1 - v / Math.max(0.05, taper));       // thinner toward the ends
    const a = Math.pow(w, 1.6) * taper;
    const i = (y * 128 + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
  STREAK = new THREE.CanvasTexture(c);
  return STREAK;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _m = new THREE.Vector3(), _q = new THREE.Quaternion(), _x = new THREE.Vector3(1, 0, 0);

Object.assign(Fx.prototype, {
  // ---------------------------------------------------------------- slash lines (pooled)
  // a thin bright line from a to b that snaps open to full length and then thins out: the classic
  // anime "the cut already happened" streak. Two crossed quads so it reads from any angle.
  slashLine(a, b, width = 0.12, life = 0.3, color = null) {
    this.slashPool = this.slashPool || [];
    let s = this.slashPool.find((x) => !x.visible);
    if (!s) {
      if (this.slashPool.length >= 24) s = this.slashPool.reduce((p, q) => (p.userData.t / p.userData.life > q.userData.t / q.userData.life ? p : q));
      else {
        const geo = new THREE.PlaneGeometry(1, 1);
        // normal blending: additive white over sunlit grass turns yellow-green; this stays clean white
        const mat = new THREE.MeshBasicMaterial({ map: streakTex(), transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
        s = new THREE.Group();
        const q1 = new THREE.Mesh(geo, mat), q2 = new THREE.Mesh(geo, mat);
        q2.rotation.x = Math.PI / 2;
        s.add(q1, q2); s.userData.mat = mat;
        s.frustumCulled = false;
        this.scene.add(s); this.slashPool.push(s);
      }
    }
    _a.copy(a); _b.copy(b);
    const len = _a.distanceTo(_b);
    s.position.copy(_a).lerp(_b, 0.5);
    _m.copy(_b).sub(_a).normalize();
    s.quaternion.setFromUnitVectors(_x, _m);
    s.userData.len = len; s.userData.w = width; s.userData.t = 0; s.userData.life = life;
    s.userData.mat.color.setRGB(...(color || [2.2, 2.2, 2.4]));
    s.scale.set(0.01, width, width);
    s.visible = true;
    if (!this._slashTick) {
      this._slashTick = true;
      this.effects.push({ update: (dt) => {
        for (const x of this.slashPool) {
          if (!x.visible) continue;
          const u = (x.userData.t += dt) / x.userData.life;
          if (u >= 1) { x.visible = false; continue; }
          // opens in the first 12% of its life, then the width collapses
          const open = Math.min(1, u / 0.12);
          const w = x.userData.w * (u < 0.12 ? 1.3 : Math.pow(1 - (u - 0.12) / 0.88, 1.4));
          x.scale.set(x.userData.len * (0.15 + 0.85 * (1 - Math.pow(1 - open, 3))), Math.max(0.002, w), Math.max(0.002, w));
          x.userData.mat.opacity = 1;
        }
        return true;
      } });
    }
    return s;
  },

  // ---------------------------------------------------------------- M1: crimson cuts (fx/crescent.js)
  // the swing: a crescent in the plane the spear sweeps through. o: his feet; F: facing; i: combo hit
  spearSwing(o, F, i) {
    F = new THREE.Vector3(F.x, 0, F.z).normalize();
    const Rt = new THREE.Vector3(-F.z, 0, F.x), U = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Vector3(o.x, o.y + 1.1, o.z).addScaledVector(F, 0.35);
    if (i === 3) {   // the thrust: a straight streak and air rings twisting round the spear
      this.effects.push(this._after(0.08, () => this.slashLine(c.clone().addScaledVector(F, 0.2), c.clone().addScaledVector(F, 3.4), 0.12, 0.22, [2.4, 1.0, 0.9])));
      for (let k = 0; k < 2; k++) this.crescent({ c: c.clone().addScaledVector(F, 1.2 + k * 0.8), e1: U, e2: Rt, r: 0.45 + k * 0.15, w: 0.14, ang: 5.4, rot: R() * 6.283, pal: 'crimson', sweep: 0.08, life: 0.28, spin: 9, face: 0, delay: 0.09 + k * 0.03 });
      return;
    }
    const e1 = i === 0 ? Rt.clone().multiplyScalar(0.75).addScaledVector(U, 0.7) : i === 1 ? Rt.clone().multiplyScalar(-1).addScaledVector(U, 0.12) : Rt.clone().multiplyScalar(-0.7).addScaledVector(U, -0.6);
    this.crescent({ c, e1, e2: F, r: 1.75, w: 0.5, ang: Math.PI + 0.5, rot: -0.25, pal: 'crimson', sweep: 0.075, life: 0.3, tail: 0.6, face: 0.25, delay: 0.05 });
    this.crescent({ c, e1, e2: F, r: 1.95, w: 0.1, ang: Math.PI + 0.2, rot: -0.1, pal: 'crimson', sweep: 0.09, life: 0.26, tail: 0.7, thin: 1, shade: 0.1, lines: 8, face: 0.25, delay: 0.06 });
  },
  // the cut landing: a crescent through the target bowing toward the attacker, a star on a heavy one
  spearCut(p, dir, heavy) {
    const F = new THREE.Vector3(dir.x, 0, dir.z).normalize(), Rt = new THREE.Vector3(-F.z, 0, F.x), U = new THREE.Vector3(0, 1, 0);
    const a = (R() - 0.5) * 2.2;
    const ax = Rt.clone().multiplyScalar(Math.cos(a)).addScaledVector(U, Math.sin(a));
    const r = heavy ? 1.5 : 1.1;
    this.crescent({ c: p.clone().addScaledVector(F, -r * 0.85), e1: ax.clone().negate(), e2: F, r, w: r * 0.3, ang: Math.PI + 0.4, rot: -0.2, pal: 'crimson', sweep: 0.06, life: heavy ? 0.36 : 0.26, tail: 0.6, face: 0.35 });
    this.streaks(p, { n: heavy ? 10 : 5, dir: F, cone: 0.6, speed: [5, 12], life: [0.12, 0.3], color: [3.0, 1.0, 0.8, 1], w: 0.028, len: 0.04, drag: 3, grav: 3 });
    if (heavy) { this.starFlash(p, 1.1, 'crimson', { life: 0.26, rays: 0.5 }); this.glints(p, { n: 6, r: 0.8, pal: 'crimson', life: 0.4 }); }
  },

  // ---------------------------------------------------------------- M1: blade trail along the spear (unused)
  // getSeg(k, out): a point along the spear (0 = butt, 1 = tip); o: his feet
  slashSwing(getSeg, dir, i, o) {
    const fin = i === 3, dur = fin ? 0.26 : 0.2;
    const pa = new THREE.Vector3(), pb = new THREE.Vector3(), la = new THREE.Vector3(), lb = new THREE.Vector3();
    let t = 0, first = true;
    // a fine smear of the edge itself, between last frame's blade and this frame's
    this.effects.push({ update: (dt) => {
      t += dt;
      getSeg(0.45, pa); getSeg(1.05, pb);
      if (first) { la.copy(pa); lb.copy(pb); first = false; }
      for (let k = 0; k < 5; k++) {
        const u = R(), w = R();
        const x = (la.x + (lb.x - la.x) * u) * (1 - w) + (pa.x + (pb.x - pa.x) * u) * w;
        const y = (la.y + (lb.y - la.y) * u) * (1 - w) + (pa.y + (pb.y - pa.y) * u) * w;
        const z = (la.z + (lb.z - la.z) * u) * (1 - w) + (pa.z + (pb.z - pa.z) * u) * w;
        this.fire.emit(x, y, z, 0, 0, 0, 0.08, 0.05, 0.01, EDGE, EDGE_E, 0, 0);
      }
      la.copy(pa); lb.copy(pb);
      return t < dur;
    } });
    if (!o) return;
    // the crescent of the cut, in the plane the blade swings through
    const F = new THREE.Vector3(dir.x, 0, dir.z).normalize(), Rt = new THREE.Vector3(-F.z, 0, F.x), U = new THREE.Vector3(0, 1, 0);
    const at = (x, y, z) => new THREE.Vector3(o.x, o.y, o.z).addScaledVector(Rt, x).addScaledVector(U, y).addScaledVector(F, z);
    const L = SLASH_PAL.crimson;
    const feet = new THREE.Vector3(o.x, o.y, o.z);
    void L;
    if (i === 0) {        // forehand: high right, over the front, down to the left
      this.ribbonCombo(feet, F, 'd', GLOSS.crimson, 1.25, 0.05);
    } else if (i === 1) { // backhand: flat, left to right, wrapping round him
      this.ribbonCombo(feet, F, 'h', GLOSS.crimson, 1.3, 0.05);
    } else if (i === 2) { // rising: low left up past the right shoulder
      this.ribbonCombo(feet, F, 'u', GLOSS.crimson, 1.25, 0.07);
      this.windSwirl(at(0, 0, 0.4), 2.6, { life: 0.6 });
    } else {              // the thrust: a straight streak, air twisting round the spear
      const tip = at(0, 1.25, 1.9);
      setTimeout(() => this.slashLine(at(0, 1.25, 0.3), at(0, 1.25, 3.4), 0.16, 0.24, [1.7, 0.9, 0.8]), 0.1 * 1000);
      for (let k = 0; k < 3; k++) this.slashDisc(tip.clone().addScaledVector(F, -0.5 + k * 0.55), U, Rt, 0.9 + k * 0.25, L, { spin: 14, life: 0.26, delay: 0.1 + k * 0.03 });
      this.windSwirl(at(0, 0, 1.2), 3.0, { life: 0.7 });
    }
  },

  slashImpact(p, dir, heavy) {
    // two crescents cutting across the target (an X of blade light), then displaced air
    const F = new THREE.Vector3(dir.x, 0, dir.z).normalize(), Rt = new THREE.Vector3(-F.z, 0, F.x), U = new THREE.Vector3(0, 1, 0);
    const a0 = R() * Math.PI;
    for (let k = 0; k < (heavy ? 3 : 2); k++) {
      const a = a0 + k * Math.PI / (heavy ? 3 : 2);
      const ax = Rt.clone().multiplyScalar(Math.cos(a)).addScaledVector(U, Math.sin(a));
      const r = heavy ? 1.1 : 0.75;
      // a shallow arc whose middle passes through the target, bowing away from the attacker
      this.arc({ c: p.clone().addScaledVector(F, -r * 0.9), e1: ax.clone().negate().multiplyScalar(1).addScaledVector(F, 0.0), e2: F, r: r * 1.3, angle: Math.PI, w: heavy ? 0.24 : 0.16, dur: heavy ? 0.28 : 0.2, head: 0.25, grow: 0.25, core: [2.8, 2.9, 3.1], edge: [0.4, 0.45, 0.6], ink: 0.6, delay: k * 0.03 });
    }
    this.slashDisc(p.clone(), Rt.clone().multiplyScalar(Math.cos(a0)).addScaledVector(U, Math.sin(a0)), F, heavy ? 2.4 : 1.6, SLASH_PAL.crimson, { spin: 8, life: 0.24, shards: heavy ? 4 : 0 });
    this.airBurst(p, dir, heavy, [[1.65, 0.4, 0.3], [0.85, 0.05, 0.02]]);
    this.impactStar(p, heavy ? 1.0 : 0.55, [1.8, 1.05, 0.95]);
    this.starBurst(p, heavy ? 3 : 2, heavy ? 0.45 : 0.34, GLOSS.crimson, heavy ? 1.1 : 0.8);
    if (heavy) this.liquidSlash(p.clone(), dir, 0.9, GLOSS.crimson, 0.35);
    // sparks off the steel: fast, thin, a little gravity
    for (let k = 0; k < (heavy ? 14 : 6); k++) {
      const u = R() * 2 - 1, a = R() * 6.283, sq = Math.sqrt(1 - u * u), sp = (heavy ? 8 : 5) + R() * 8;
      this.fire.emit(p.x, p.y, p.z, Math.cos(a) * sq * sp + dir.x * sp * 0.6, u * sp * 0.6 + 1.5, Math.sin(a) * sq * sp + dir.z * sp * 0.6, 0.12 + R() * 0.16, 0.05, 0.01, EDGE, STEEL_E, 2.5, -9);
    }
    this.fire.emit(p.x, p.y, p.z, 0, 0, 0, 0.06, heavy ? 0.9 : 0.45, heavy ? 1.6 : 0.8, [2.6, 2.7, 3.0, 1], STEEL_E, 0, 0);
    this.light(p, heavy ? 16 : 7, heavy ? 9 : 5, heavy ? 0.16 : 0.08, 0xdfe8ff);
    if (heavy) for (let k = 0; k < 8; k++) { const a = R() * 6.283; this.smoke.emit(p.x, p.y - 0.8, p.z, Math.cos(a) * 3 + dir.x * 5, 0.5 + R(), Math.sin(a) * 3 + dir.z * 5, 0.6 + R() * 0.3, 0.4, 1.4, DUST0, DUST1, 2.4, 0.1); }
  },

  // ---------------------------------------------------------------- E: Flash Step
  // a long streak of displaced air along the path, kicked-up dust where he left and where he stopped
  flashStep(o, d, len, big) {
    const a = new THREE.Vector3(o.x, o.y + 1.0, o.z), b = a.clone().add(new THREE.Vector3(d.x * len, 0, d.z * len));
    this.slashLine(a, b, big ? 0.5 : 0.32, big ? 0.45 : 0.32, [1.6, 1.7, 1.9]);
    this.slashLine(a.clone().add(new THREE.Vector3(0, 0.45, 0)), b.clone().add(new THREE.Vector3(0, 0.4, 0)), 0.12, 0.28, [1.4, 1.5, 1.7]);
    this.slashLine(a.clone().add(new THREE.Vector3(0, -0.6, 0)), b.clone().add(new THREE.Vector3(0, -0.55, 0)), 0.1, 0.26, [1.2, 1.3, 1.5]);
    for (let k = 0; k < 24; k++) {
      const u = R();
      const x = a.x + (b.x - a.x) * u, z = a.z + (b.z - a.z) * u;
      this.fire.emit(x + (R() - 0.5) * 0.6, o.y + 0.2 + R() * 1.6, z + (R() - 0.5) * 0.6, d.x * 6 + (R() - 0.5), (R() - 0.5), d.z * 6 + (R() - 0.5), 0.2 + R() * 0.15, 0.06, 0.02, WIND, WIND_E, 3, 0);
    }
    // displaced air: tall crescents peeling off the path like a wake
    const D = new THREE.Vector3(d.x, 0, d.z).normalize(), side = new THREE.Vector3(-D.z, 0, D.x), U = new THREE.Vector3(0, 1, 0);
    const n = Math.max(2, Math.min(5, Math.round(len / 3)));
    for (let k = 0; k < n; k++) {
      const u = (k + 0.5) / n, c = new THREE.Vector3(o.x + d.x * len * u, o.y + 1.0, o.z + d.z * len * u);
      const sgn = k % 2 ? 1 : -1;
      this.arc({ c, e1: U.clone().negate(), e2: side.clone().multiplyScalar(sgn).addScaledVector(D, -0.6), r: 1.0 + (big ? 0.4 : 0), angle: 3.0, w: 0.22, spiral: 1.3, dur: 0.34, head: 0.25, grow: 0.5,
        core: [1.45, 1.5, 1.6], edge: [0.42, 0.46, 0.56], ink: 0.55, alpha: 0.85, sparks: 0, delay: u * 0.12 });
    }
    for (const [p, k] of [[o, -1], [{ x: o.x + d.x * len, y: o.y, z: o.z + d.z * len }, 1]]) {
      for (let i = 0; i < 10; i++) {
        const a2 = R() * 6.283;
        this.smoke.emit(p.x, p.y + 0.1, p.z, Math.cos(a2) * 2.4 + d.x * k * 3, 0.4 + R() * 0.6, Math.sin(a2) * 2.4 + d.z * k * 3, 0.5 + R() * 0.3, 0.35, 1.2, DUST0, DUST1, 2.6, 0.1);
      }
    }
  },

  // ---------------------------------------------------------------- C: Skyfall
  skyLeap(o) {
    for (let i = 0; i < 26; i++) {
      const a = R() * 6.283, sp = 3 + R() * 5;
      this.smoke.emit(o.x, o.y + 0.1, o.z, Math.cos(a) * sp, 0.3 + R() * 1.2, Math.sin(a) * sp, 0.6 + R() * 0.4, 0.4, 1.6, DUST0, DUST1, 2.6, 0.2);
    }
    for (let i = 0; i < 14; i++) this.fire.emit(o.x + (R() - 0.5) * 0.5, o.y + R() * 0.4, o.z + (R() - 0.5) * 0.5, (R() - 0.5) * 2, 10 + R() * 8, (R() - 0.5) * 2, 0.22, 0.06, 0.02, WIND, WIND_E, 3, 0);
    this.groundShock(o, 1.6, { dur: 0.36 });
    // two crimson cuts spiralling up round him as he goes
    const c = new THREE.Vector3(o.x, o.y + 0.5, o.z);
    for (let k = 0; k < 2; k++) {
      const a = R() * 6.283, e1 = new THREE.Vector3(Math.cos(a), 0.25, Math.sin(a)), e2 = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
      this.crescent({ c: c.clone().setY(c.y + k * 1.1), e1, e2: k ? e2.negate() : e2, r: 1.2 + k * 0.3, w: 0.42, ang: 4.6, pal: 'crimson', sweep: 0.12, life: 0.4, spiral: 0.35, curl: 0.25, spin: 4, face: 0, delay: k * 0.05 });
    }
    this.glints(c, { n: 8, r: 1.2, pal: 'crimson', up: 2.5, life: 0.5 });
    this.scorch(o.x, o.z, 1.1, 5);
  },
  // the dive: a falling streak from the jump point to the target, and a cut ring marking the spot
  skyDive(from, to) {
    this.slashLine(new THREE.Vector3(from.x, from.y + 1, from.z), new THREE.Vector3(to.x, to.y + 0.8, to.z), 0.3, 0.4, [1.9, 0.9, 0.8]);
    const c = new THREE.Vector3(to.x, to.y + 0.12, to.z);
    this.crescent({ c, e1: new THREE.Vector3(1, 0, 0), e2: new THREE.Vector3(0, 0, 1), r: 2.6, w: 0.22, ang: 5.8, rot: R() * 6.283, pal: 'crimson', sweep: 0.3, life: 0.55, spin: 3, thin: 1, shade: 0.3, face: 0 });
    this.groundShock(to, 2.2, { dur: 0.45, grow: 0.3, ink: 0.6 });
  },
  skySlam(c) {
    for (let i = 0; i < 46; i++) {
      const a = R() * 6.283, sp = 4 + R() * 9;
      this.smoke.emit(c.x, c.y + 0.15, c.z, Math.cos(a) * sp, 0.6 + R() * 2.4, Math.sin(a) * sp, 0.7 + R() * 0.5, 0.5, 2.2, DUST0, DUST1, 2.4, 0.4);
    }
    // broken ground: chunks thrown up
    for (let i = 0; i < 22; i++) {
      const a = R() * 6.283, sp = 3 + R() * 5;
      this.fire.emit(c.x + Math.cos(a) * 0.5, c.y + 0.2, c.z + Math.sin(a) * 0.5, Math.cos(a) * sp, 6 + R() * 6, Math.sin(a) * sp, 0.7 + R() * 0.4, 0.09, 0.07, [0.5, 0.42, 0.32, 1], [0.35, 0.3, 0.24, 1], 0.5, -22);
    }
    // the impact: a two-tone frame, the star, the ground cut into red-hot shards in a ring, a flat
    // crimson swirl and two cut rings racing out round it
    this.impactFrame('crimson');
    const mid = new THREE.Vector3(c.x, c.y + 0.9, c.z), flat = new THREE.Vector3(c.x, c.y + 0.15, c.z);
    this.starFlash(mid, 2.4, 'crimson', { life: 0.42, rays: 0.6, wide: 1.6 });
    this.spikes(c, { n: 22, pal: 'crimson', r0: 0.9, r1: 3.6, len: [0.7, 2.0], w: [0.14, 0.32], life: 0.95, wave: 0.12 });
    this.vortexDisc({ c: flat, n: new THREE.Vector3(0, 1, 0), r: 3.4, pal: 'crimson', life: 0.75, spin: 6, hole: 0.04, shade: 0.55 });
    for (let k = 0; k < 2; k++) {
      this.crescent({ c: flat, e1: new THREE.Vector3(1, 0, 0), e2: new THREE.Vector3(0, 0, k ? -1 : 1), r: 2.6 + k * 0.9, w: 0.9 - k * 0.3, ang: 5.4, rot: R() * 6.283, pal: 'crimson', sweep: 0.1, life: 0.5, spin: 5, face: 0, delay: k * 0.04 });
    }
    this.glints(mid, { n: 16, r: 2.4, pal: 'crimson', life: 0.7, stagger: 0.3 });
    this.streaks(mid, { n: 18, cone: 1, up: 0.5, speed: [8, 18], life: [0.2, 0.45], color: [3.0, 1.0, 0.8, 1], w: 0.035, len: 0.05, drag: 3, grav: 4 });
    this.groundShock(c, 2.4, { dur: 0.5, grow: 1.4 });
    this.windSwirl(c, 7, { life: 1.0 });
    this.light(c, 22, 12, 0.25, 0xff4030);
    this.scorch(c.x, c.z, 2.6, 8);
  },

  // ---------------------------------------------------------------- V: Inverted Spear
  nullCast(getTip) {
    // a cold glint running up the blade
    let t = 0;
    const p = new THREE.Vector3();
    this.effects.push({ update: (dt) => {
      t += dt;
      getTip(Math.min(1.05, t / 0.12), p);
      this.fire.emit(p.x, p.y, p.z, 0, 0, 0, 0.12, 0.16, 0.02, EDGE, EDGE_E, 0, 0);
      return t < 0.14;
    } });
  },
  // technique nullified: everything around the target collapses inward into nothing, then a ring
  // of shattered "glass" flies out
  nullHit(p, dir) {
    this.slashLine(p.clone().addScaledVector(dir, -1.4), p.clone().addScaledVector(dir, 1.8), 0.2, 0.3);
    for (let k = 0; k < 40; k++) {
      const u = R() * 2 - 1, a = R() * 6.283, sq = Math.sqrt(1 - u * u), r = 1.6 + R() * 0.6;
      // implode: particles start on a shell and rush to the centre
      const x = p.x + Math.cos(a) * sq * r, y = p.y + u * r, z = p.z + Math.sin(a) * sq * r;
      this.fire.emit(x, y, z, (p.x - x) * 7, (p.y - y) * 7, (p.z - z) * 7, 0.14, 0.12, 0.02, NULL0, NULL1, 0, 0);
    }
    setTimeout(() => {
      for (let k = 0; k < 34; k++) {
        const u = R() * 2 - 1, a = R() * 6.283, sq = Math.sqrt(1 - u * u), sp = 6 + R() * 8;
        this.fire.emit(p.x, p.y, p.z, Math.cos(a) * sq * sp, u * sp, Math.sin(a) * sq * sp, 0.3 + R() * 0.2, 0.07, 0.03, EDGE, [0.5, 0.6, 1.0, 0], 2, -6);
      }
      this.airBurst(p, dir, true, [[0.75, 0.95, 1.8], [0.1, 0.15, 0.6]]);
      this.impactStar(p, 2.0, [1.1, 1.3, 1.9]);
      this.light(p, 14, 8, 0.15, 0xb8c8ff);
    }, 110);
  },

  // ---------------------------------------------------------------- X: Heavenly Severance
  severCut(from, to, p, dir, fin) {
    const F = new THREE.Vector3(dir.x, 0, dir.z).normalize(), Rt = new THREE.Vector3(-F.z, 0, F.x), U = new THREE.Vector3(0, 1, 0);
    if (!fin) {
      // the path he took (too fast to see) and a crescent through the target in a fresh plane
      this.slashLine(new THREE.Vector3(from.x, from.y + 1.0, from.z), new THREE.Vector3(to.x, to.y + 1.0, to.z), 0.12, 0.26, [1.5, 1.6, 1.8]);
      const a = R() * Math.PI;
      const ax = Rt.clone().multiplyScalar(Math.cos(a)).addScaledVector(U, Math.sin(a));
      this.arc({ c: p.clone().addScaledVector(F, -1.4), e1: ax.clone().negate(), e2: F, r: 1.9, angle: Math.PI, w: 0.26, dur: 0.5, head: 0.16, grow: 0.15, core: [1.7, 1.72, 1.85], edge: [0.3, 0.35, 0.5], ink: 0.7, sparks: 3 });
      this.slashDisc(p.clone(), ax.clone(), F, 3.2, SLASH_PAL.crimson, { spin: 8, life: 0.4, shards: 6 });
      this.impactStar(p, 1.0, [1.8, 1.05, 0.95]);
      for (let k = 0; k < 14; k++) {
        const u = R() * 2 - 1, aa = R() * 6.283, sq = Math.sqrt(1 - u * u), sp = 5 + R() * 7;
        this.fire.emit(p.x, p.y, p.z, Math.cos(aa) * sq * sp, u * sp * 0.6 + 1, Math.sin(aa) * sq * sp, 0.12 + R() * 0.14, 0.05, 0.01, EDGE, STEEL_E, 2.5, -9);
      }
      return;
    }
    // the release: every cut lands at once — a burst of huge crescents through the target in all
    // directions, a white star, the ground torn up under them
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI + R() * 0.3;
      const ax = Rt.clone().multiplyScalar(Math.cos(a)).addScaledVector(U, Math.sin(a));
      const fwd = F.clone().applyAxisAngle(U, (R() - 0.5) * 1.4);
      this.arc({ c: p.clone().addScaledVector(fwd, -2.2), e1: ax.clone().negate(), e2: fwd, r: 2.8 + R() * 0.8, angle: Math.PI, w: 0.4, dur: 0.55, head: 0.14, grow: 0.25, core: [1.75, 1.78, 1.9], edge: [0.32, 0.36, 0.52], ink: 0.7, sparks: 4, delay: k * 0.012 });
    }
    this.slashLine(p.clone().addScaledVector(F, -3), p.clone().addScaledVector(F, 4.5), 0.3, 0.5);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI + R() * 0.4;
      this.slashDisc(p.clone(), Rt.clone().multiplyScalar(Math.cos(a)).addScaledVector(U, Math.sin(a)), F.clone().applyAxisAngle(U, (R() - 0.5) * 1.2), 5.5, SLASH_PAL.crimson, { spin: k % 2 ? 6 : -6, life: 0.5, shards: 12, delay: k * 0.03 });
    }
    this.impactStar(p, 3.4, [1.9, 1.1, 1.0], 0.22);
    this.airBurst(p, F, true, [[1.65, 0.4, 0.3], [0.85, 0.05, 0.02]]);
    this.groundShock(new THREE.Vector3(p.x, p.y - 1.2, p.z), 2.4);
    this.windSwirl(new THREE.Vector3(p.x, p.y - 1.2, p.z), 6.5, { life: 1.1 });
    for (let k = 0; k < 50; k++) {
      const u = R() * 2 - 1, aa = R() * 6.283, sq = Math.sqrt(1 - u * u), sp = 8 + R() * 12;
      this.fire.emit(p.x, p.y, p.z, Math.cos(aa) * sq * sp + F.x * 6, u * sp * 0.6 + 2, Math.sin(aa) * sq * sp + F.z * 6, 0.18 + R() * 0.2, 0.06, 0.01, EDGE, STEEL_E, 2.5, -9);
    }
    this.light(p, 26, 14, 0.25, 0xe8eeff);
  },
  // Flash Step: the instant he passes — a hairline glint across them, nothing else yet
  flashMark(p, dir) {
    const side = new THREE.Vector3(-dir.z, 0, dir.x), up = new THREE.Vector3(0, 1, 0);
    const ax = side.clone().multiplyScalar(0.8).addScaledVector(up, (Math.random() - 0.5) * 1.2).normalize();
    this.slashLine(p.clone().addScaledVector(ax, -0.9), p.clone().addScaledVector(ax, 0.9), 0.03, 0.26, [2.4, 2.4, 2.6]);
  },
  // …and a beat later the cut lands: a big X of crescents, a flash, sparks and ink
  flashReveal(p, dir) {
    const F = new THREE.Vector3(dir.x, 0, dir.z).normalize(), Rt = new THREE.Vector3(-F.z, 0, F.x), U = new THREE.Vector3(0, 1, 0);
    for (const [a, w] of [[0.7, 0.3], [-0.7, 0.24]]) {
      const ax = Rt.clone().multiplyScalar(Math.cos(a)).addScaledVector(U, Math.sin(a));
      this.arc({ c: p.clone().addScaledVector(F, -1.3), e1: ax.clone().negate(), e2: F, r: 1.7, angle: Math.PI, w, dur: 0.3, head: 0.2, grow: 0.2, core: [1.7, 1.72, 1.85], edge: [0.35, 0.4, 0.55], ink: 0.65, sparks: 3 });
    }
    this.slashDisc(p.clone(), Rt.clone().multiplyScalar(0.7).addScaledVector(U, 0.7), F, 3.0, SLASH_PAL.crimson, { spin: 7, life: 0.32, shards: 10 });
    this.slashDisc(p.clone(), Rt.clone().multiplyScalar(0.7).addScaledVector(U, -0.7), F, 2.6, SLASH_PAL.crimson, { spin: -7, life: 0.32, delay: 0.03 });
    this.impactStar(p, 1.8, [1.8, 1.05, 0.95]);
    this.airBurst(p, F, true, [[1.65, 0.4, 0.3], [0.85, 0.05, 0.02]]);
    for (let k = 0; k < 30; k++) {
      const u = R() * 2 - 1, a = R() * 6.283, sq = Math.sqrt(1 - u * u), sp = 6 + R() * 9;
      this.fire.emit(p.x, p.y, p.z, Math.cos(a) * sq * sp + F.x * 5, u * sp * 0.6 + 1, Math.sin(a) * sq * sp + F.z * 5, 0.14 + R() * 0.16, 0.05, 0.01, EDGE, STEEL_E, 2.5, -9);
    }
    this.light(p, 14, 8, 0.12, 0xdfe8ff);
  },
  // Severance: the frozen beat before the release — light gathers into the target, a single
  // hairline across it
  severHold(p, dir) {
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    this.slashLine(p.clone().addScaledVector(side, -2.6), p.clone().addScaledVector(side, 2.6), 0.04, 0.34, [2.6, 2.6, 2.8]);
    for (let k = 0; k < 40; k++) {
      const u = R() * 2 - 1, a = R() * 6.283, sq = Math.sqrt(1 - u * u), r = 2.4 + R();
      const x = p.x + Math.cos(a) * sq * r, y = p.y + u * r, z = p.z + Math.sin(a) * sq * r;
      this.fire.emit(x, y, z, (p.x - x) * 3.4, (p.y - y) * 3.4, (p.z - z) * 3.4, 0.3, 0.07, 0.02, EDGE, STEEL_E, 0, 0);
    }
  },
  // he reappears where he started: the air snaps shut behind him
  severEnd(from, to) {
    this.slashLine(new THREE.Vector3(from.x, from.y + 1, from.z), new THREE.Vector3(to.x, to.y + 1, to.z), 0.2, 0.3, [1.5, 1.55, 1.7]);
    for (const p of [from, to]) for (let k = 0; k < 12; k++) {
      const a = R() * 6.283;
      this.smoke.emit(p.x, p.y + 0.1, p.z, Math.cos(a) * 3, 0.4 + R() * 0.6, Math.sin(a) * 3, 0.5 + R() * 0.3, 0.35, 1.3, DUST0, DUST1, 2.6, 0.1);
    }
  },

  // ---------------------------------------------------------------- E: the thrown spear
  // a steel shaft with a red-hot edge streak, trailing red sparks; flies straight, sticks, rips back
  flyingSpear(o, dir, speed) {
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.2, 6), new THREE.MeshBasicMaterial({ color: 0x2a2f38 }));
    shaft.rotation.x = Math.PI / 2; g.add(shaft);
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.45, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.5, 0.45) }));
    blade.rotation.x = Math.PI / 2; blade.position.z = 0.8; g.add(blade);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 1.9), new THREE.MeshBasicMaterial({ map: slashTex('trail'), color: new THREE.Color(1.6, 0.12, 0.08), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    glow.rotation.x = Math.PI / 2; g.add(glow);
    this.scene.add(g);
    const S = { st: 'fly', p: o.clone(), d: dir.clone().normalize(), t: 0, dist: 0, getT: null, sp: speed };
    const look = new THREE.Vector3();
    const place = () => { g.position.copy(S.p); look.copy(S.p).add(S.d); g.lookAt(look); };
    place();
    let dead = false;
    this.effects.push({ update: (dt) => {
      if (dead) return false;
      S.t += dt;
      if (S.st === 'fly') { const step = S.sp * dt; S.p.addScaledVector(S.d, step); S.dist += step; if (S.dist > 36) S.st = 'stuck'; }
      else if (S.st === 'back') {
        const to = S.getT().sub(S.p), d = to.length();
        if (d > 0.05) { S.d.copy(to).divideScalar(d).negate(); S.p.addScaledVector(to.divideScalar(d), Math.min(d, S.sp * dt)); }
      }
      place();
      if (S.st !== 'stuck') {
        for (let k = 0; k < 3; k++) this.fire.emit(S.p.x - S.d.x * k * 0.25, S.p.y - S.d.y * k * 0.25, S.p.z - S.d.z * k * 0.25, (R() - 0.5) * 0.4, (R() - 0.5) * 0.4, (R() - 0.5) * 0.4, 0.22, 0.12, 0.02, [1.7, 0.25, 0.15, 1], [0.7, 0.03, 0.02, 0], 2, 0);
      } else if (R() < 0.3) this.fire.emit(S.p.x, S.p.y, S.p.z, 0, 0.6, 0, 0.4, 0.08, 0.02, [1.5, 0.2, 0.12, 1], [0.6, 0.02, 0.02, 0], 0, 0);
      return true;
    } });
    return {
      stick: (p) => {
        S.st = 'stuck'; S.p.copy(p);
        this.slashLine(p.clone().addScaledVector(S.d, -0.8), p.clone().addScaledVector(S.d, 0.6), 0.12, 0.25, [1.8, 0.5, 0.4]);
        for (let k = 0; k < 14; k++) { const a = R() * 6.283; this.fire.emit(p.x, p.y, p.z, Math.cos(a) * 4, 1 + R() * 3, Math.sin(a) * 4, 0.25, 0.05, 0.01, [1.8, 0.6, 0.5, 1], [0.6, 0.05, 0.03, 0], 2, -8); }
      },
      recall: (getT, sp) => { S.st = 'back'; S.getT = getT; S.sp = sp; },
      dispose: () => { dead = true; this.scene.remove(g); g.traverse((o2) => { if (o2.geometry) o2.geometry.dispose(); if (o2.material) o2.material.dispose(); }); },
    };
  },

  // ---------------------------------------------------------------- V: Severing Whirlwind
  // the spinning cut: crossing scratches and glints as he plants, then a fat crimson crescent sweeps
  // all the way round him over a dark glassy swirl, a cut flashes across the middle on every tick,
  // a star flash, and one last thin crescent races round the rim (fx/crescent.js vortexSlash)
  whirlwind(getPos, n, gap) {
    const dur = n * gap + 0.35;
    this.vortexSlash((out) => { const p = getPos(); return out.set(p.x, p.y + 0.75, p.z); }, { pal: 'crimson', r: 2.9, dur, n, tilt: 0.14, windup: 0.08 });
    const p = getPos();
    this.windSwirl(p, 7.5, { life: dur + 0.3 });
    this._groundDust && this._groundDust(p.clone(), 1.4, 0.45);
  },

  // ---------------------------------------------------------------- X: Heavenly Severance
  // the wind-up: red light pouring into him from all around, the ground under him going dark red
  severWind(o, dur) {
    let t = 0;
    const c = new THREE.Vector3(o.x, o.y + 1.0, o.z);
    this.effects.push({ update: (dt) => {
      t += dt;
      for (let k = 0; k < 10; k++) {
        const a = R() * 6.283, u = R() * 2 - 1, sq = Math.sqrt(1 - u * u), r = 3 + R() * 3;
        const x = c.x + Math.cos(a) * sq * r, y = c.y + u * r * 0.6, z = c.z + Math.sin(a) * sq * r;
        this.fire.emit(x, y, z, (c.x - x) * 2.6, (c.y - y) * 2.6, (c.z - z) * 2.6, 0.38, 0.08, 0.02, [1.7, 0.18, 0.12, 1], [0.7, 0.02, 0.02, 0], 0, 0);
      }
      if (R() < 0.35) { const a = R() * 6.283; this.slashLine(c.clone().add(new THREE.Vector3(Math.cos(a) * 1.4, (R() - 0.5) * 1.6, Math.sin(a) * 1.4)), c.clone().add(new THREE.Vector3(Math.cos(a + 0.6) * 1.6, (R() - 0.5) * 1.6, Math.sin(a + 0.6) * 1.6)), 0.04, 0.16, [1.8, 0.4, 0.35]); }
      return t < dur;
    } });
    this.scorch(o.x, o.z, 2.2, 6);
    this.light(c, 18, 10, dur, 0xff2a1a);
    this.vortexDisc({ c: new THREE.Vector3(o.x, o.y + 0.12, o.z), n: new THREE.Vector3(0, 1, 0), r: 3.2, pal: 'crimson', life: dur + 0.25, spin: -3, hole: 0.08, shade: 0.6 });
    for (let k = 0; k < 3; k++) {
      const a = R() * 6.283, tl = 0.3 + R() * 0.5;
      const e1 = new THREE.Vector3(Math.cos(a), Math.sin(tl), Math.sin(a)), e2 = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
      this.crescent({ c, e1, e2, r: 1.5 + k * 0.35, w: 0.35, ang: 4.2, pal: 'crimson', sweep: 0.14, life: 0.45, spin: 6, face: 0.15, delay: k * (dur / 3) });
    }
    this.glints(c, { n: 18, r: 2.6, pal: 'crimson', life: 0.6, stagger: dur, drift: 0.2 });
  },
  // the release: a giant crescent (flat or upright) racing down the line, 10 m wide, cutting the
  // ground open behind it
  severWave(o, dir, vert, len, speed, width) {
    this.liquidSlash(new THREE.Vector3(o.x, o.y + 1.1, o.z), dir, 1.7, GLOSS.crimson, vert ? 1.6 : 0.1);
    this.starBurst(new THREE.Vector3(o.x, o.y + 1.3, o.z).addScaledVector(dir, 1.5), 3, 0.6, GLOSS.crimson, 1.4);
    const up = new THREE.Vector3(0, 1, 0), D = dir.clone().setY(0).normalize();
    // both crescents face down the line (so the caster sees them face-on as they tear away): the
    // flat one a wide, low arch across the field, the upright one a tall crescent on end
    const side = new THREE.Vector3(-D.z, 0, D.x);
    const base = new THREE.Vector3(o.x, o.y + (vert ? 1.6 : 0.4), o.z);
    let s = 0;
    const follow = (out) => out.copy(base).addScaledVector(D, s);
    const life = len / speed + 0.3;
    const R0 = width * 0.62;
    const e1 = vert ? up.clone().negate() : side.clone(), e2 = vert ? side.clone() : up.clone();
    this.crescent({ c: base.clone(), e1, e2, r: R0, w: R0 * 0.34, ang: Math.PI * 0.94, rot: 0.1, pal: 'crimson', sweep: 0.09, life, tail: 0.15, face: 0, sq: vert ? 1 : 0.42, follow, flash: 1 });
    this.crescent({ c: base.clone(), e1, e2, r: R0 * 1.1, w: R0 * 0.07, ang: Math.PI * 0.86, rot: 0.2, pal: 'crimson', sweep: 0.11, life: life * 0.95, tail: 0.2, thin: 1, shade: 0.15, lines: 8, face: 0, sq: vert ? 1 : 0.42, follow });
    this.crescent({ c: base.clone(), e1, e2, r: R0 * 0.8, w: R0 * 0.16, ang: Math.PI * 0.8, rot: 0.3, pal: 'crimson', sweep: 0.13, life: life * 0.85, tail: 0.25, alpha: 0.7, face: 0, sq: vert ? 1 : 0.42, follow });
    let t = 0, lastScar = 0, lastSpk = 0;
    this.effects.push({ update: (dt) => {
      t += dt; s = Math.min(len, s + speed * dt);
      // the front: red sparks, torn-up dust, and (flat cut) the ground split open behind it
      const fx = base.x + D.x * s, fz = base.z + D.z * s;
      for (let q = 0; q < 6; q++) { const u = (R() - 0.5) * width * (vert ? 0.2 : 1); this.fire.emit(fx - D.z * u, base.y + (vert ? (R() - 0.3) * 5 : (R() - 0.5) * 0.6), fz + D.x * u, D.x * 6, R() * 2, D.z * 6, 0.25, 0.08, 0.02, [1.8, 0.35, 0.25, 1], [0.6, 0.03, 0.02, 0], 2, 0); }
      if (s - lastScar > 2.5) {
        lastScar = s;
        const gy = o.y;
        for (let q = 0; q < 5; q++) { const u = (R() - 0.5) * width * 0.8; this.smoke.emit(fx - D.z * u, gy + 0.1, fz + D.x * u, D.x * 2 + (R() - 0.5) * 2, 0.6 + R(), D.z * 2 + (R() - 0.5) * 2, 0.7, 0.45, 1.6, [0.45, 0.4, 0.36, 0.55], [0.5, 0.46, 0.42, 0], 2.4, 0.1); }
        if (!vert) this.scorch(fx, fz, 0.9, 8);
      }
      // the ground torn open into red shards along the cut
      if (s - lastSpk > 4 && s < len) {
        lastSpk = s;
        this.spikes(new THREE.Vector3(fx, o.y, fz), { n: vert ? 5 : 8, pal: 'crimson', r0: 0.2, r1: vert ? 1.4 : width * 0.45, len: [0.6, 1.6], w: [0.12, 0.26], life: 0.8, dir: D, cone: 2.4, wave: 0.05 });
      }
      return t < life;
    } });
    // the moment of release
    this.impactFrame('crimson', { dur: 0.1 });
    this.starFlash(base.clone().addScaledVector(D, 1.5), 3.2, 'crimson', { life: 0.45, rays: 0.6, wide: 1.8 });
    this.slashLine(base.clone().addScaledVector(D, 0.5), base.clone().addScaledVector(D, len), vert ? 0.2 : 0.35, 0.5, [1.9, 0.5, 0.4]);
    this.light(base, 30, 18, 0.3, 0xff3020);
  },

  severStart(o) {
    for (let k = 0; k < 18; k++) {
      const a = R() * 6.283, sp = 3 + R() * 4;
      this.smoke.emit(o.x, o.y + 0.1, o.z, Math.cos(a) * sp, 0.4 + R(), Math.sin(a) * sp, 0.5 + R() * 0.3, 0.35, 1.3, DUST0, DUST1, 2.6, 0.1);
    }
  },
});
