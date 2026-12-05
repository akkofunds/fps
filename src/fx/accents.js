import * as THREE from 'three';
import { Fx } from './fire.js';
import { CPAL } from './crescent.js';
import { groundH } from '../world/terrain.js';
// every kit's FX must be on the prototype before it can be wrapped
import './arcane.js';
import './inferno.js';
import './frost.js';
import './limitless.js';
import './chess.js';
import './ink.js';

// Reference-style accents layered over every kit's moves: crescents swept round the blow, star
// flashes at the contact point, lightning crawling off charged energy, crystal shards out of the
// ground, glints hanging in the air, and two-tone impact frames on the few biggest hits. Each kit
// keeps its own look (fire, ice, ink...); these add the sharp, bright structure on top.
//
// The originals are wrapped, never edited: `after` runs an accent once the move has run, `around`
// lets an accent hook the move's callbacks. An accent that throws never breaks the move.

const R = Math.random;
const UP = new THREE.Vector3(0, 1, 0);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const randUnit = () => { const u = R() * 2 - 1, a = R() * 6.283, s = Math.sqrt(1 - u * u); return V(Math.cos(a) * s, u, Math.sin(a) * s); };
const perp = (n) => (Math.abs(n.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0)).cross(n).normalize();
const lift = (p, h) => V(p.x, p.y + h, p.z);

// Manipulator's black pieces: a black shard with a white edge
CPAL.onyx = { hot: [2.45, 2.45, 2.52], body: [0.035, 0.035, 0.04], deep: [0, 0, 0], glow: [0.5, 0.5, 0.55], spark: [2.8, 2.8, 2.9], shade: 0.92 };

const P = Fx.prototype;
const after = (name, fn) => {
  const orig = P[name];
  if (typeof orig !== 'function') { console.warn('accents: no FX', name); return; }
  P[name] = function (...a) { const r = orig.apply(this, a); try { fn.apply(this, a); } catch (e) { console.error(e); } return r; };
};
const around = (name, fn) => {
  const orig = P[name];
  if (typeof orig !== 'function') { console.warn('accents: no FX', name); return; }
  P[name] = function (...a) { return fn.call(this, orig, ...a); };
};
// a game callback with an accent in front of it (the callback always runs)
const hook = (cb, accent) => (...a) => { try { accent(...a); } catch (e) { console.error(e); } return cb ? cb(...a) : undefined; };

Object.assign(P, {
  // fn every `gap` s of game time for `dur` s, starting after `start`
  _every(dur, gap, fn, start = 0) {
    let t = -start, next = 0;
    this.effects.push({ update: (dt) => { t += dt; while (t >= next && next <= dur) { fn(next); next += gap; } return next <= dur; } });
  },
  // a stopwatch for follow() functions
  _clock(life) { const s = { t: 0 }; this.effects.push({ update: (dt) => { s.t += dt; return s.t < life; } }); return s; },
  _camN(c) { return this.cam ? V().subVectors(this.cam.position, c).normalize() : UP.clone(); },

  // crescents flung out of c in random planes
  cresBurst(c, r, pal, n = 3, o = {}) {
    for (let i = 0; i < n; i++) {
      const nr = randUnit(), e1 = perp(nr), e2 = V().crossVectors(nr, e1);
      this.crescent({ c, e1, e2, r: r * (0.8 + R() * 0.45), w: r * (o.w ?? 0.26), ang: 2.4 + R() * 1.4, rot: R() * 6.283, pal, sweep: 0.06 + R() * 0.05,
        life: (o.life || 0.42) * (0.85 + R() * 0.3), spin: (R() < 0.5 ? -1 : 1) * (3 + R() * 6), tail: 0.6, thin: i ? 0.55 : 0, shade: o.shade, follow: o.follow, delay: (o.stagger || 0) * i });
    }
  },
  // a ring of crescent lying in the plane with normal o.n (flat on the ground by default)
  cresRing(c, r, pal, o = {}) {
    const n = o.n || UP, e1 = perp(n), e2 = V().crossVectors(n, e1);
    this.crescent({ c, e1, e2, r, w: o.w ?? r * 0.16, ang: o.ang ?? 5.2, rot: R() * 6.283, pal, sweep: o.sweep ?? 0.1, life: o.life || 0.5, spin: o.spin ?? 4,
      tail: o.tail ?? 0.6, thin: o.thin || 0, shade: o.shade, face: 0, delay: o.delay, follow: o.follow });
  },
  // thin energy rings orbiting a point (c: a point or getC(out))
  cresOrbit(c, r, pal, n, life, o = {}) {
    const fn = typeof c === 'function' ? c : null;
    for (let i = 0; i < n; i++) {
      const nr = randUnit(), e1 = perp(nr), e2 = V().crossVectors(nr, e1);
      this.crescent({ c: fn ? fn(V()) : c, e1, e2, r: r * (0.9 + R() * 0.3), w: r * (o.w ?? 0.1), ang: 2.2 + R() * 1.6, rot: R() * 6.283, pal, sweep: 0.15, life,
        spin: (i % 2 ? -1 : 1) * (6 + R() * 5), tail: 0.15, thin: 0.8, shade: 0.12, lines: 8, flash: 0.3, face: 0, follow: fn, delay: o.delay ? o.delay + i * 0.05 : 0 });
    }
  },
  // a short bolt crackling off a point
  _zap(c, r0, r1, pal, o = {}) {
    this.bolt(V().copy(c).addScaledVector(randUnit(), r0), V().copy(c).addScaledVector(randUnit(), r1), { pal, life: o.life || 0.12, w: o.w || 0.035, jag: 0.25, branches: R() < (o.branch ?? 0.4) ? 1 : 0 });
  },
});

// ================================================================ Sorcerer
after('flickHit', function (p) {
  this.starFlash(p.clone(), 0.9, 'azure', { life: 0.2, rays: 0.4 });
  this.glints(p, { n: 3, r: 0.5, size: 0.1, pal: 'azure', life: 0.4 });
});
// Blue: a dark azure swirl behind the point, rings orbiting it, lightning crackling off it; a star when it collapses
after('blueOrb', function (c, from, life, pullR) {
  const C = c.clone();
  this.vortexDisc({ c: C, n: this._camN(C), r: Math.min(3.2, pullR * 0.34), pal: 'azure', life: life + 0.15, spin: 7, tw: 2.6 });
  this.cresOrbit(C, 1.7, 'azure', 3, life + 0.1);
  this.glints(C, { n: 16, r: pullR * 0.45, size: 0.14, pal: 'azure', life: 0.9, stagger: life * 0.8, drift: 0.2 });
  this._every(life, 0.11, () => this._zap(C, 0.4, 1.6 + R() * 1.6, 'azure'));
  this.effects.push(this._after(life, () => {
    this.starFlash(C, 2.6, 'azure', { life: 0.36, rays: 0.7, wide: 1.5 });
    this.boltBurst(C, 6, pullR * 0.35, 'azure', { life: 0.22 });
    this.cresBurst(C, 2.2, 'azure', 2, { life: 0.4 });
    this.impactFrame('azure', { dur: 0.06 });
  }));
});
after('redCharge', function (getTip, dur) {
  const T = V();
  this._every(dur, 0.09, () => { getTip(T); this._zap(T, 0.05, 0.5 + R() * 0.5, 'crimson', { w: 0.022, branch: 0 }); });
});
// Red: a crimson star, crescents flung out, lightning, a flash of impact frame
after('redBlast', function (p, radius) {
  const C = p.clone();
  this.starFlash(C, Math.max(2.2, radius * 0.8), 'crimson', { life: 0.34, rays: 0.7, wide: 1.4 });
  this.cresBurst(C, radius * 0.7, 'crimson', 3, { life: 0.45 });
  this.boltBurst(C, 5, radius * 1.1, 'crimson', { life: 0.2 });
  this.glints(C, { n: 12, r: radius * 0.9, size: 0.14, pal: 'crimson', life: 0.7 });
  this.impactFrame('crimson', { dur: 0.07 });
});
// Hollow Purple charge: crackling as Blue and Red close in, the collision star + impact frame, then the
// swelling mass wrapped in a violet swirl, orbiting rings and constant lightning
after('purpleCharge', function (getL, getR, getMid, dur, start = 0, bigR = 1.3) {
  const tHit = dur - 0.6, M = V();
  this._every(0.55, 0.09, () => { getMid(M); this._zap(M, 0.2, 1.0 + R(), 'violet', { w: 0.03 }); }, tHit - 0.6);
  this.effects.push(this._after(tHit, () => {
    getMid(M);
    const C = M.clone();
    this.impactFrame('violet', { dur: 0.09 });
    this.starFlash(C, 3.4, 'violet', { life: 0.42, rays: 0.8, wide: 1.6, follow: getMid });
    this.vortexDisc({ c: C, n: this._camN(C), r: bigR * 2.3, pal: 'violet', life: dur - tHit + 0.25, spin: 9, tw: 2.8, follow: getMid });
    this.cresBurst(C, bigR * 1.5, 'violet', 3, { life: 0.5, follow: getMid });
    this.cresOrbit(getMid, bigR * 1.25, 'violet', 3, dur - tHit + 0.1);
    this.glints(C, { n: 18, r: bigR * 2.4, size: 0.15, pal: 'violet', life: 0.9 });
  }));
  this._every(dur - tHit, 0.08, () => { getMid(M); this._zap(M, bigR * 0.5, bigR * (1.1 + R() * 0.9), 'violet', { life: 0.14, w: 0.04, branch: 0.5 }); }, tHit);
});
// Hollow Purple: the release (impact frame, star, swirl), rings spinning round it and lightning
// crawling off it the whole way, glints shed in its wake
after('hollowPurple', function (o, dir, len, speed, radius) {
  const O = o.clone(), D = dir.clone().normalize(), life = len / speed;
  const clk = this._clock(life + 0.6);
  const follow = (out) => out.copy(O).addScaledVector(D, Math.min(len, clk.t * speed));
  this.impactFrame('violet', { dur: 0.12 });
  this.starFlash(O, radius * 1.5, 'violet', { life: 0.45, rays: 0.9, wide: 1.7 });
  this.vortexDisc({ c: O, n: D, r: radius * 1.7, pal: 'violet', life: 0.8, spin: 11, tw: 3 });
  const s1 = perp(D), s2 = V().crossVectors(D, s1), P0 = V();
  let k = 0;
  this._every(life, 0.3, () => {
    follow(P0);
    const a = R() * 6.283;
    if (k++ % 2 === 0) {
      // a ring round the line of travel
      this.crescent({ c: P0.clone(), e1: s1, e2: s2, r: radius * (1.25 + R() * 0.35), w: radius * (R() < 0.5 ? 0.1 : 0.2), ang: 2.2 + R() * 1.4, rot: a, pal: 'violet', sweep: 0.12, life: 0.85,
        spin: (R() < 0.5 ? -1 : 1) * (8 + R() * 4), tail: 0.3, thin: R() < 0.5 ? 0.7 : 0, shade: 0.35, face: 0, follow });
    } else {
      // a wheel rolling over it, in a plane along the path
      const w2 = s1.clone().multiplyScalar(Math.cos(a)).addScaledVector(s2, Math.sin(a));
      this.crescent({ c: P0.clone(), e1: D, e2: w2, r: radius * 1.15, w: radius * 0.14, ang: 2.6, rot: R() * 6.283, pal: 'violet', sweep: 0.12, life: 0.7,
        spin: (R() < 0.5 ? -1 : 1) * 7, tail: 0.3, thin: 0.5, shade: 0.25, face: 0, follow });
    }
  });
  this._every(life, 0.06, () => { follow(P0); this._zap(P0, radius * 0.7, radius * (1.4 + R() * 0.9), 'violet', { life: 0.13, w: 0.05, branch: 0.5 }); });
  this._every(life, 0.12, () => { follow(P0); this.glints(P0, { n: 4, r: radius * 1.3, size: 0.16, pal: 'violet', life: 0.8, drift: 0.3 }); });
  this.effects.push(this._after(life, () => { follow(P0); this.starFlash(P0.clone(), radius * 1.2, 'violet', { life: 0.4, rays: 0.6 }); this.cresBurst(P0.clone(), radius * 1.1, 'violet', 2); }));
});

// ================================================================ Shoto
after('iceHit', function (p) {
  this.starFlash(p.clone(), 0.8, 'ice', { life: 0.2, rays: 0.4 });
  this.glints(p, { n: 4, r: 0.5, size: 0.1, pal: 'ice', life: 0.5 });
});
// Flashfreeze: crystal shards, a frost star and a ring where it erupts, ice glints hanging in the air
after('iceSurge', function (o, c, radius, hold) {
  const C = c.clone(), d = 0.22;
  this.spikes(C, { n: 16, r0: 0.3, r1: radius * 0.95, len: [0.8, 2.0], w: [0.14, 0.3], pal: 'ice', life: Math.min(1.5, hold + 0.2), wave: 0.1, delay: d });
  this.starFlash(lift(C, 1.1), 2.2, 'ice', { life: 0.32, rays: 0.6, delay: d });
  this.cresRing(lift(C, 0.25), radius * 0.9, 'ice', { life: 0.5, spin: 5, delay: d });
  this.glints(lift(C, 1.0), { n: 16, r: radius, size: 0.13, pal: 'ice', life: 1.1, stagger: 0.6, drift: 0.15, up: 0.15 });
});
// Heatwave: fire crescents fanning out across the cone, a star at his foot, burning shards in the cone
after('heatWave', function (o, ux, uz, len, half) {
  // (tilted a little toward the camera so they don't read edge-on from behind him; only a little,
  // since the tilt pivots on his position and lifts the far side of a 10 m arc into the sky)
  const base = Math.atan2(uz, ux), c = V(o.x, o.y + 0.5, o.z);
  for (let i = 0; i < 3; i++) {
    const r = len * (0.32 + i * 0.27);
    this.crescent({ c, e1: V(1, 0, 0), e2: V(0, 0, 1), r, w: r * 0.2, ang: half * 2.1, rot: base - half * 1.05, pal: 'fire', sweep: 0.09, life: 0.45, tail: 0.55, thin: i === 2 ? 0.6 : 0, face: 0.18, delay: i * 0.07 });
  }
  this.starFlash(V(o.x + ux * 1.4, o.y + 1.0, o.z + uz * 1.4), 2.2, 'fire', { life: 0.3, rays: 0.6 });
  this.spikes(V(o.x, o.y, o.z), { n: 12, r0: 2, r1: len * 0.9, dir: V(ux, 0, uz), cone: half * 2, len: [0.6, 1.5], pal: 'fire', life: 0.6, wave: 0.18, delay: 0.06 });
});
after('shatter', function (c) {
  const C = c.clone();
  this.starFlash(C, 2.4, 'ice', { life: 0.34, rays: 0.7 });
  this.cresBurst(C, 1.4, 'ice', 2, { life: 0.38 });
  this.spikes(C, { n: 8, r0: 0.3, r1: 1.4, len: [0.6, 1.4], pal: 'ice', life: 0.6 });
  this.glints(C, { n: 10, r: 1.2, size: 0.13, pal: 'ice', life: 0.8 });
});
after('lanceCharge', function (p) {
  const C = p.clone();
  this.glints(C, { n: 10, r: 1.0, size: 0.12, pal: 'fire', life: 0.5, stagger: 0.4, drift: 0.2 });
  this._every(0.45, 0.08, () => this._zap(C, 0.1, 0.7 + R() * 0.5, 'fire', { w: 0.025, branch: 0 }));
});
// Hellfire Lance: stars at both ends, lightning along it, rings round it at the muzzle, crescents off the hit
after('lanceBeam', function (o, t) {
  const O = o.clone(), T = t.clone(), D = V().subVectors(T, O), L = D.length(); D.normalize();
  this.starFlash(O, 1.4, 'fire', { life: 0.24, rays: 0.5 });
  this.starFlash(T, 2.4, 'fire', { life: 0.36, rays: 0.8, wide: 1.5 });
  this.bolt(O, T, { pal: 'fire', life: 0.24, w: 0.05, jag: Math.min(0.08, 1.2 / Math.max(1, L)), branches: 2 });
  this.bolt(O, T, { pal: 'fire', life: 0.2, w: 0.035, jag: Math.min(0.1, 1.6 / Math.max(1, L)), branches: 1, delay: 0.07 });
  const s1 = perp(D), s2 = V().crossVectors(D, s1);
  for (let i = 0; i < 2; i++) this.crescent({ c: O.clone().addScaledVector(D, 1 + i * 1.6), e1: s1, e2: s2, r: 0.7 + i * 0.35, w: 0.22, ang: 5.4, rot: R() * 6.283, pal: 'fire', sweep: 0.06, life: 0.32, spin: 12 * (i ? -1 : 1), tail: 0.6, face: 0, delay: i * 0.04 });
  this.cresBurst(T, 1.3, 'fire', 2, { life: 0.36 });
  this.glints(T, { n: 10, r: 1.4, size: 0.13, pal: 'fire', life: 0.6 });
});
// Cryo-Jet uppercut: a rising fire crescent with an ice echo, a tall star, ice shards under the blow
after('uppercutBurst', function (c) {
  const C = c.clone();
  this.starFlash(C, 2.1, 'fire', { life: 0.3, long: 0.95, rays: 0.6 });
  const v = this.cam ? V().subVectors(C, this.cam.position).setY(0).normalize() : V(0, 0, 1), side = V(-v.z, 0, v.x);
  this.crescent({ c: lift(C, -0.2), e1: V(0, -1, 0), e2: side, r: 1.6, w: 0.5, ang: 3.0, rot: 0, pal: 'fire', sweep: 0.08, life: 0.4, tail: 0.55, face: 0.2 });
  this.crescent({ c: lift(C, -0.2), e1: V(0, -1, 0), e2: side, r: 1.85, w: 0.12, ang: 2.8, rot: 0.1, pal: 'ice', sweep: 0.1, life: 0.36, tail: 0.6, thin: 1, shade: 0.15, face: 0.2, delay: 0.02 });
  this.spikes(C, { n: 10, r0: 0.3, r1: 1.6, len: [0.7, 1.7], pal: 'ice', life: 0.75, wave: 0.08 });
  this.glints(C, { n: 6, r: 1.2, size: 0.12, pal: 'ice', life: 0.7 });
  this.glints(C, { n: 6, r: 1.2, size: 0.12, pal: 'fire', life: 0.6 });
});
// Absolute Zero-Burn: crystal shards racing out with the freeze, an icy impact frame as it locks,
// fire crawling over the ice, then the detonation: fire impact frame, a huge star, rings, shards, bolts
after('zeroBurn', function (o, radius, freezeAt, boomAt) {
  const O = o.clone(), mid = lift(O, 1.5);
  this.spikes(O, { n: 34, r0: 1.4, r1: radius * 0.35, len: [1.2, 2.8], w: [0.22, 0.42], pal: 'ice', life: boomAt - 0.2, wave: freezeAt * 0.35, elev: [0.6, 1.25] });
  this.spikes(O, { n: 46, r0: radius * 0.35, r1: radius, len: [0.9, 2.2], w: [0.18, 0.36], pal: 'ice', life: boomAt - freezeAt * 0.6, wave: freezeAt * 0.65, elev: [0.55, 1.2], delay: freezeAt * 0.35 });
  this.effects.push(this._after(freezeAt, () => {
    this.impactFrame('ice', { dur: 0.07 });
    this.starFlash(mid, 4.2, 'ice', { life: 0.45, rays: 0.8, wide: 1.6 });
    this.cresRing(lift(O, 0.3), radius * 0.5, 'ice', { life: 0.7, spin: 2.5, w: radius * 0.05 });
    this.glints(lift(O, 1.2), { n: 40, r: radius * 0.85, size: 0.16, pal: 'ice', life: 1.4, stagger: 0.8, flat: 0.15, drift: 0.2, up: 0.4 });
  }));
  this._every(boomAt - freezeAt - 0.15, 0.1, () => {
    const a = R() * 6.283, rr = Math.sqrt(R()) * radius * 0.8, x = O.x + Math.cos(a) * rr, z = O.z + Math.sin(a) * rr;
    const b = a + (R() - 0.5) * 0.6, r2 = Math.max(1, rr + (R() - 0.5) * 7), x2 = O.x + Math.cos(b) * r2, z2 = O.z + Math.sin(b) * r2;
    this.bolt(V(x, groundH(x, z) + 0.5, z), V(x2, groundH(x2, z2) + 0.5, z2), { pal: 'fire', life: 0.14, w: 0.06, jag: 0.15, branches: 1 });
  }, freezeAt + 0.15);
  this.effects.push(this._after(boomAt, () => {
    this.impactFrame('fire', { dur: 0.13 });
    this.starFlash(lift(O, 3), 8, 'fire', { life: 0.6, rays: 1, wide: 1.9 });
    this.vortexDisc({ c: lift(O, 0.4), n: UP, r: radius * 0.45, pal: 'fire', life: 1.0, spin: 6, tw: 2.4 });
    for (let i = 0; i < 4; i++) this.cresRing(lift(O, 0.5 + i * 0.3), radius * (0.25 + i * 0.22), 'fire', { life: 0.6, spin: (i % 2 ? -1 : 1) * 3, w: radius * 0.06, delay: i * 0.05, thin: i > 1 ? 0.5 : 0 });
    this.spikes(O, { n: 40, r0: 2, r1: radius * 0.95, len: [1.6, 3.6], w: [0.25, 0.5], pal: 'fire', life: 0.8, wave: 0.3 });
    this.boltBurst(lift(O, 2), 8, radius * 0.45, 'fire', { life: 0.3, stagger: 0.25 });
    this.cresBurst(lift(O, 2.5), 5, 'fire', 3, { life: 0.55 });
  }));
});

// ================================================================ Pyro
after('emberHit', function (p) { this.starFlash(p.clone(), 0.7, 'fire', { life: 0.18, rays: 0.3 }); });
// Devil's Foot: the kick's arc as a fire crescent swept up through the target, a star on contact
after('kickImpact', function (c, dx, dz) {
  const C = c.clone(), F = V(dx, 0, dz).normalize(), e1 = V(0, -1, 0).addScaledVector(F, -0.5);
  this.starFlash(C, 2.0, 'fire', { life: 0.3, rays: 0.6 });
  this.crescent({ c: C, e1, e2: F, r: 1.5, w: 0.5, ang: 2.9, rot: 0, pal: 'fire', sweep: 0.07, life: 0.38, tail: 0.55, face: 0.3 });
  this.crescent({ c: C, e1, e2: F, r: 1.75, w: 0.12, ang: 2.6, rot: 0.12, pal: 'fire', sweep: 0.09, life: 0.34, tail: 0.6, thin: 1, shade: 0.15, face: 0.3, delay: 0.015 });
  this.glints(C, { n: 10, r: 1.3, size: 0.13, pal: 'fire', life: 0.6 });
});
after('igniteBoom', function (c, r) {
  const p = lift(c, 0.8);
  this.starFlash(p, Math.max(1.6, r * 0.7), 'fire', { life: 0.3, rays: 0.6 });
  this.cresBurst(p, r * 0.6, 'fire', 2, { life: 0.38 });
  this.glints(p, { n: 8, r: r * 0.6, size: 0.12, pal: 'fire', life: 0.6 });
});
// Infernal Step: rings of fire crescent racing round his feet, a fire swirl, burning shards, a star
after('infernalStep', function (c, radius) {
  this.cresRing(lift(c, 0.25), radius * 0.55, 'fire', { life: 0.5, spin: 6, w: radius * 0.12 });
  this.cresRing(lift(c, 0.35), radius * 0.95, 'fire', { life: 0.55, spin: -4, w: radius * 0.06, thin: 0.6, delay: 0.06 });
  this.vortexDisc({ c: lift(c, 0.15), n: UP, r: radius * 0.55, pal: 'fire', life: 0.6, spin: 8 });
  this.spikes(c, { n: 20, r0: 0.8, r1: radius * 0.85, len: [0.8, 2.0], pal: 'fire', life: 0.7, wave: 0.2 });
  this.starFlash(lift(c, 1.0), 2.6, 'fire', { life: 0.32, rays: 0.7 });
  this.glints(lift(c, 1), { n: 12, r: radius * 0.7, size: 0.13, pal: 'fire', life: 0.7, flat: 0.3 });
});
// Adolla Burst: lightning round the gathering core; on release an impact frame, a star, a swirl at the
// hands, rings rippling down the beam and lightning running its length
around('adolla', function (orig, o, dir, L, opts) {
  const O = o.clone(), D = dir.clone().normalize();
  const res = orig.call(this, o, dir, L, { ...opts, onFire: hook(opts.onFire, () => {
    this.impactFrame('fire', { dur: 0.12 });
    this.starFlash(O, 3.4, 'fire', { life: 0.45, rays: 0.9, wide: 1.7 });
    this.vortexDisc({ c: O.clone().addScaledVector(D, 0.5), n: D, r: 2.8, pal: 'fire', life: opts.beam + 0.25, spin: 12, tw: 2.8 });
    const s1 = perp(D), s2 = V().crossVectors(D, s1);
    for (let i = 0; i < 5; i++) this.crescent({ c: O.clone().addScaledVector(D, 2 + i * Math.min(8, L / 6)), e1: s1, e2: s2, r: 1.9 + i * 0.12, w: 0.45, ang: 5.3, rot: R() * 6.283, pal: 'fire', sweep: 0.08, life: 0.55, spin: (i % 2 ? -1 : 1) * 10, tail: 0.6, thin: i % 2 ? 0.5 : 0, face: 0, delay: i * 0.05 });
    const E = O.clone().addScaledVector(D, L);
    this._every(opts.beam, 0.08, () => this.bolt(O, E, { pal: 'fire', life: 0.12, w: 0.07, jag: Math.min(0.05, 1.6 / Math.max(1, L)), branches: 2 }));
    this.starFlash(E, 3, 'fire', { life: 0.4, rays: 0.7 });
  }) });
  this._every(opts.charge, 0.09, () => this._zap(O, 0.3, 1.2 + R(), 'fire', { life: 0.11, w: 0.03, branch: 0 }));
  this.glints(O, { n: 16, r: 1.8, size: 0.13, pal: 'fire', life: 0.6, stagger: opts.charge * 0.8, drift: 0.2 });
  return res;
});

// ================================================================ Meteora
// every spark burst (her shots, the falling stars, the sigils) gets a scarlet star
after('sparkBurst', function (p, radius = 2.2) {
  this.starFlash(p.clone(), Math.max(1.0, radius * 0.5), 'scarlet', { life: 0.26, rays: 0.5 });
  this.glints(p, { n: 6, r: radius * 0.5, size: 0.12, pal: 'gold', life: 0.55 });
});
after('crimsonBurst', function (p, radius = 2.8) {
  this.cresBurst(p.clone(), radius * 0.5, 'scarlet', 2, { life: 0.38 });
  this.boltBurst(p, 3, radius * 0.7, 'scarlet', { life: 0.16 });
});
// Starfall: each star comes down as a bolt, shards and a ring where it lands
around('starfallBarrage', function (orig, pts, opts) {
  return orig.call(this, pts, { ...opts, onImpact: hook(opts.onImpact, (p) => {
    const a = R() * 6.283;
    this.bolt(V(p.x + Math.cos(a) * 3, p.y + 22, p.z + Math.sin(a) * 3), lift(p, 0.3), { pal: 'scarlet', life: 0.2, w: 0.08, jag: 0.06, branches: 2 });
    this.spikes(p, { n: 10, r0: 0.3, r1: opts.radius * 0.85, len: [0.6, 1.5], pal: 'scarlet', life: 0.6, wave: 0.08 });
    this.cresRing(lift(p, 0.25), opts.radius * 0.9, 'scarlet', { life: 0.42, spin: 5, w: opts.radius * 0.18 });
  }) });
});
after('rayCharge', function (getTip, getDir, dur) {
  const T = V();
  this._every(dur, 0.1, () => { getTip(T); this._zap(T, 0.05, 0.6 + R() * 0.6, 'scarlet', { w: 0.025, branch: 0 }); });
});
// Scarlet Ray: impact frame, stars at both ends, lightning along it, rings at the staff, shards at the hit
after('rayBeam', function (o, t) {
  const O = o.clone(), T = t.clone(), D = V().subVectors(T, O), L = D.length(); D.normalize();
  this.impactFrame('scarlet', { dur: 0.08 });
  this.starFlash(O, 1.8, 'scarlet', { life: 0.3, rays: 0.6 });
  this.starFlash(T, 3.0, 'scarlet', { life: 0.42, rays: 0.8, wide: 1.5 });
  this._every(0.5, 0.07, () => this.bolt(O, T, { pal: 'scarlet', life: 0.12, w: 0.05, jag: Math.min(0.06, 1.4 / Math.max(1, L)), branches: 1 }));
  const s1 = perp(D), s2 = V().crossVectors(D, s1);
  for (let i = 0; i < 3; i++) this.crescent({ c: O.clone().addScaledVector(D, 0.8 + i * 1.3), e1: s1, e2: s2, r: 0.8 + i * 0.3, w: 0.25, ang: 5.4, rot: R() * 6.283, pal: 'scarlet', sweep: 0.06, life: 0.4, spin: 11 * (i % 2 ? -1 : 1), tail: 0.6, face: 0, delay: i * 0.04 });
  this.spikes(T, { n: 14, r0: 0.4, r1: 2.8, len: [0.8, 1.9], pal: 'scarlet', life: 0.75, wave: 0.12 });
});
after('sigilVortex', function (p, radius, dur) {
  this.vortexDisc({ c: lift(p, 0.15), n: UP, r: radius * 1.8, pal: 'scarlet', life: dur + 0.25, spin: -9, tw: 3, hole: 0.08 });
  this.cresRing(lift(p, 0.3), radius * 1.5, 'scarlet', { life: dur + 0.1, spin: -8, w: radius * 0.18 });
  this.glints(lift(p, 0.8), { n: 12, r: radius * 1.5, size: 0.13, pal: 'gold', life: 0.6, flat: 0.3, stagger: dur * 0.6 });
});
after('blinkFx', function (a, b) {
  const A = lift(a, 1), Bp = lift(b, 1);
  this.starFlash(Bp, 1.9, 'scarlet', { life: 0.28, rays: 0.6 });
  this.bolt(A, Bp, { pal: 'scarlet', life: 0.22, w: 0.05, jag: 0.12, branches: 2 });
  this.glints(A, { n: 10, r: 0.9, size: 0.12, pal: 'scarlet', life: 0.6 });
});
// Crimson Nova: the landing gets the impact frame, a giant star, a ring of crater rocks, a sweep of
// flame round the crater and bolts
around('nova', function (orig, target, caster, opts) {
  const T = target.clone(), rad = opts.radius;
  return orig.call(this, target, caster, { ...opts, onImpact: hook(opts.onImpact, () => {
    this.impactFrame('scarlet', { dur: 0.14 });
    // the Nova's own detonation already whites the frame out: the star stays a size that reads
    this.starFlash(lift(T, 5), 6, 'scarlet', { life: 0.45, rays: 1, wide: 1.4 });
    // the ground heaves up round the crater: a ring of torn rock slabs leaning outward
    this.spikes(T, { n: 44, r0: rad * 0.3, r1: rad * 0.7, len: [1.2, 3.2], w: [0.45, 0.9], elev: [0.35, 0.95], pal: 'rock', life: 2.4, wave: 0.3 });
    // one sweep of flame low round the crater. (Three pink rings out to the full radius swept a
    // glowing band right across the caster's view: neon, not fire.)
    this.cresRing(lift(T, 0.4), rad * 0.32, 'fire', { life: 0.55, spin: 2, w: rad * 0.05 });
    this.boltBurst(lift(T, 3), 10, rad * 0.5, 'scarlet', { life: 0.32, stagger: 0.35 });
  }) });
});

// ================================================================ Manipulator
// every piece that lands: a white star, shards (white for white pieces, black for black), a ring
after('chessImpact', function (p, size = 1, white = true) {
  const g = groundH(p.x, p.z), pal = white ? 'mono' : 'onyx';
  this.starFlash(V(p.x, g + 1.3 * size, p.z), 2.0 * size, 'mono', { life: 0.3, rays: 0.5 });
  this.spikes(V(p.x, g, p.z), { n: Math.round(12 * size), r0: 0.6 * size, r1: 2.4 * size, len: [0.6 * size, 1.6 * size], pal, life: 0.7, wave: 0.12 });
  this.cresRing(V(p.x, g + 0.2, p.z), 2.3 * size, pal, { life: 0.42, spin: 4, w: 0.45 * size });
});
// Rook's File: black shards thrown up on both sides of the file behind the charging rook
after('rookFile', function (c, dir, len, dur) {
  const n = 6, side = V(-dir.z, 0, dir.x);
  for (let k = 1; k <= n; k++) {
    const p = c.clone().addScaledVector(dir, len * k / n);
    for (const s of [1, -1]) this.spikes(p, { n: 3, r0: 1.0, r1: 1.9, dir: side.clone().multiplyScalar(s), cone: 0.7, len: [0.5, 1.3], pal: 'onyx', life: 0.8, wave: 0.02, delay: 0.26 + dur * k / n });
  }
});
// Queen's Gambit: the moment her lines fire: impact frame, a star over her, a ring, shards down every line
after('queenGambit', function (c, yaw, len, delay) {
  const C = c.clone();
  this.effects.push(this._after(delay, () => {
    this.impactFrame('mono', { dur: 0.1 });
    this.starFlash(lift(C, 2.4), 4, 'mono', { life: 0.45, rays: 0.9, wide: 1.6 });
    this.cresRing(lift(C, 0.25), 3.2, 'mono', { life: 0.5, spin: 6, w: 0.6 });
    for (let i = 0; i < 8; i++) {
      const a = yaw + (i / 8) * Math.PI * 2, d = V(Math.sin(a), 0, Math.cos(a));
      for (let k = 1; k <= 3; k++) this.spikes(C.clone().addScaledVector(d, len * k / 3.4), { n: 3, r0: 0, r1: 0.7, len: [0.6, 1.4], pal: i % 2 ? 'onyx' : 'mono', life: 0.6, delay: k * 0.05 });
    }
  }));
});

// ================================================================ Inkweaver
// the palm strike gets a gold star; the wing slashes get full ink crescents (black body, gold edge)
after('inkBeat', function (o, F, i) {
  const Rt = V(-F.z, 0, F.x);
  const at = (x, y, z) => V(o.x, o.y, o.z).addScaledVector(Rt, x).addScaledVector(UP, y).addScaledVector(F, z);
  if (i === 0) { this.starFlash(at(0, 1.35, 1.2), 1.2, 'gold', { life: 0.22, rays: 0.4 }); return; }
  const down = i === 2;
  const e1 = down ? UP.clone().addScaledVector(F, -0.3) : Rt.clone().multiplyScalar(-1).addScaledVector(UP, 0.4);
  const e2 = down ? F.clone().addScaledVector(UP, -0.6) : Rt.clone().addScaledVector(F, 0.6);
  this.slashFx(at(0, down ? 1.6 : 1.4, 0.6), e1, e2, down ? 2.25 : 2.05, 'ink', { life: 0.44, sweep: 0.08, ang: down ? 2.7 : 3.0, rot: -0.05, w: 0.55, flecks: 8 });
  if (down) {
    this.spikes(at(0, 0, 1.4), { n: 10, r0: 0.2, r1: 1.8, dir: F, cone: 1.6, pal: 'ink', life: 0.65, wave: 0.06 });
    this.starFlash(at(0, 0.6, 2.2), 1.8, 'gold', { life: 0.28, delay: 0.06 });
  }
});
// Qingming Eruption: impact frame, a gold star, gold-edged black shards bursting up all down the line
after('inkErupt', function (o, F, len, width) {
  this.impactFrame('ink', { dur: 0.1 });
  this.starFlash(V(o.x, o.y + 1.3, o.z).addScaledVector(F, 1.6), 2.8, 'gold', { life: 0.36, rays: 0.8 });
  const n = 7;
  for (let k = 0; k < n; k++) {
    const d = 1.5 + (k / (n - 1)) * (len - 1.5), p = V(o.x, o.y, o.z).addScaledVector(F, d);
    this.spikes(p, { n: 5, r0: 0.2, r1: width * 0.45 + d * 0.06, len: [0.9, 2.1], w: [0.16, 0.32], pal: 'ink', life: 0.75, delay: k * 0.035 + 0.02 });
  }
  this.glints(V(o.x, o.y + 1.2, o.z).addScaledVector(F, len * 0.45), { n: 16, r: len * 0.35, size: 0.14, pal: 'gold', life: 0.9, flat: 0.4 });
});
after('inkOrb', function (c, o, delay, life, burstR) {
  const C = c.clone();
  this.effects.push(this._after(delay, () => {
    this.vortexDisc({ c: C, n: this._camN(C), r: Math.max(1.4, burstR * 0.4), pal: 'ink', life: life + 0.1, spin: 6, tw: 2.6 });
    this.cresOrbit(C, 1.3, 'gold', 2, life);
  }));
  this._every(life, 0.13, () => this._zap(C, 0.3, 1.2 + R(), 'gold', { w: 0.03 }), delay);
  this.effects.push(this._after(delay + life, () => {
    this.starFlash(C, Math.max(2, burstR * 0.5), 'gold', { life: 0.36, rays: 0.7 });
    this.cresBurst(C, Math.max(1.4, burstR * 0.45), 'ink', 3, { life: 0.42 });
    this.boltBurst(C, 5, burstR * 0.7, 'gold', { life: 0.2 });
  }));
});
// each talisman that lands (called from talismanStrike); a rain of them stays readable
Object.assign(P, {
  taliLand(p, gy, size = 1) {
    const now = performance.now();
    if (this._taliT && now - this._taliT < 60) return;
    this._taliT = now;
    const g = V(p.x, gy, p.z);
    this.starFlash(lift(g, 1.0 * size), 1.6 * size, 'gold', { life: 0.26, rays: 0.5 });
    this.spikes(g, { n: 4, r0: 0.3, r1: 1.4 * size, len: [0.6 * size, 1.4 * size], pal: 'ink', life: 0.55 });
    if (R() < 0.5) this.bolt(lift(g, 14 + R() * 6), lift(g, 0.3), { pal: 'gold', life: 0.16, w: 0.05, jag: 0.06 });
  },
});
// the finale: impact frame, a giant gold star, a field of ink shards, rings and gold lightning
after('inkNova', function (c, r) {
  this.impactFrame('gold', { dur: 0.14 });
  this.starFlash(c.clone(), Math.min(9, r * 0.5), 'gold', { life: 0.6, rays: 1, wide: 1.9 });
  this.spikes(c, { n: 50, r0: 2, r1: r * 0.9, len: [1.4, 3.2], w: [0.25, 0.5], pal: 'ink', life: 1.4, wave: 0.4 });
  for (let i = 0; i < 3; i++) this.cresRing(V(c.x, groundH(c.x, c.z) + 0.4 + i * 0.3, c.z), r * (0.3 + i * 0.25), 'ink', { life: 0.8, spin: (i % 2 ? -1 : 1) * 2.5, w: r * 0.06, delay: i * 0.07 });
  this.boltBurst(c, 8, r * 0.45, 'gold', { life: 0.3, stagger: 0.3 });
});
