import * as THREE from 'three';
import { B, NB } from './rig.js';
import RUN from './mocap/run.json';
import JUMP_STAND from './mocap/jump_stand.json';
import JUMP_LEAP from './mocap/jump_leap.json';

// Motion-captured running and jumping.
//
// Motion data: CMU Graphics Lab Motion Capture Database, mocap.cs.cmu.edu (created with funding
// from NSF EIA-0196217). tools/anim/cmu_mocap.py retargets a captured run onto the canonical rig and
// cuts one seamless, left/right-symmetric stride out of it (phase 0 = left foot strike); only those
// derived joint rotations ship with the game.
//
// The capture is a ~3.5 m/s run and the game runs at 6.4 m/s. Simply playing it faster would make
// the planted foot skate, so the cycle is TIME-WARPED instead: the ground contact is squeezed so the
// planted foot travels back at exactly the body speed (contact time drops with speed, as it does
// in real sprinting) and the swing keeps its natural timing. The pelvis height is re-derived from
// the game rig's own legs so the stance foot meets the ground, and the legs are re-solved with IK
// onto the warped foot paths, so it fits every character's proportions.
//
// Jumps (a running leap, CMU 49_05, and a standing high jump, 16_03) are played by the character's
// vertical speed rather than by the clock: see jumpTime.

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const SIDES = ['L', 'R'];

// the captured local rotations, one game-rig pose per frame (bones the capture lacks stay at rest),
// each bone kept on one quaternion hemisphere from frame to frame so they interpolate cleanly
function unpack(d) {
  const N = d.N, nb = d.bones.length;
  const idx = d.bones.map((n) => B[n.replace('_', '')]);
  const q = new Float32Array(N * NB * 4);
  for (let f = 0; f < N; f++) {
    for (let i = 0; i < NB; i++) q[(f * NB + i) * 4 + 3] = 1;
    for (let k = 0; k < nb; k++) {
      const s = (f * nb + k) * 4, o = (f * NB + idx[k]) * 4;
      let x = d.q[s], y = d.q[s + 1], z = d.q[s + 2], w = d.q[s + 3];
      if (f > 0) { const p = o - NB * 4; if (x * q[p] + y * q[p + 1] + z * q[p + 2] + w * q[p + 3] < 0) { x = -x; y = -y; z = -z; w = -w; } }
      q[o] = x; q[o + 1] = y; q[o + 2] = z; q[o + 3] = w;
    }
  }
  return q;
}

function prep(d) {
  const N = d.N, q = unpack(d);
  // per-bone cycle mean (for scaling the swing of a bone around its average pose)
  const mean = new Float32Array(NB * 4);
  for (let i = 0; i < NB; i++) {
    let x = 0, y = 0, z = 0, w = 0;
    for (let f = 0; f < N; f++) { const o = (f * NB + i) * 4; x += q[o]; y += q[o + 1]; z += q[o + 2]; w += q[o + 3]; }
    const l = Math.hypot(x, y, z, w) || 1;
    mean[i * 4] = x / l; mean[i * 4 + 1] = y / l; mean[i * 4 + 2] = z / l; mean[i * 4 + 3] = w / l;
  }
  return {
    N, q, mean, dur: d.dur, speed: d.speed, legLen: d.legLen, stride: d.stride,
    clear: Float32Array.from(d.clear), hipX: Float32Array.from(d.hipX), hipZ: Float32Array.from(d.hipZ),
    on: d.contactL[0], off: d.contactL[1], // left foot contact window (the right one is half a cycle later)
  };
}

export const MOCAP_RUN = prep(RUN);

// ---------------------------------------------------------------- jumps
// A jump capture: its frames plus the flight marks (s): take (the last foot leaves the floor), apex
// (pelvis highest) and land (first foot back down).
function prepJump(d) {
  return { N: d.N, q: unpack(d), fps: d.fps, take: d.marks.take, apex: d.marks.apex, land: d.marks.land };
}
export const MOCAP_JUMP = { stand: prepJump(JUMP_STAND), leap: prepJump(JUMP_LEAP) };
// the leap is a dancer's (CMU 49_05): arms held out wide and a full split. Toned down to an
// athlete's stride leap: arms nearer the body (the animator swings them in opposition), legs a
// little less split
export const LEAP_GAIN = new Float32Array(NB).fill(1);
for (const n of ['shoulderL', 'shoulderR']) LEAP_GAIN[B[n]] = 0.45;
for (const n of ['upperArmL', 'upperArmR']) LEAP_GAIN[B[n]] = 0.5;
for (const n of ['foreArmL', 'foreArmR', 'handL', 'handR']) LEAP_GAIN[B[n]] = 0.8;
for (const n of ['upperLegL', 'upperLegR']) LEAP_GAIN[B[n]] = 0.88;

// left ↔ right bone pairs, for playing a capture mirrored (a jump off the other foot)
const MIRROR = Array.from({ length: NB }, (_, i) => i);
for (const [n, i] of Object.entries(B)) {
  if (!/L$/.test(n)) continue;
  const j = B[n.slice(0, -1) + 'R'];
  if (j !== undefined) { MIRROR[i] = j; MIRROR[j] = i; }
}

// Flight progress u → capture time. The game's jump is far bigger than a human one (8.4 m/s, 0.7 s
// in the air) so the clip is driven by the vertical speed, not the clock: u = 0 at take-off, 0.5 at
// the apex (vy = 0) and 1 when the fall is back at take-off speed, i.e. at take-off height. The
// rising half plays the capture from just before the feet leave the floor (so the push-off still
// reads) to its apex, the falling half from the apex to touchdown, and a longer fall holds the legs
// reaching for the ground.
export function jumpTime(c, u) {
  const t0 = c.take - 0.06;
  return u < 0.5 ? t0 + (c.apex - t0) * (u / 0.5) : c.apex + (c.land - c.apex) * Math.min(1, (u - 0.5) / 0.5);
}

// the capture's pose at time t (s) into `pose` (rotations only; hip offset untouched). gain (per
// bone, optional) scales each joint's rotation away from the rest pose: < 1 tones a movement down.
export function sampleJump(c, t, pose, mirror = false, gain = null) {
  const x = Math.min(Math.max(t * c.fps, 0), c.N - 1.0001), k = Math.floor(x), u = x - k, q = c.q, P = pose.q;
  for (let i = 0; i < NB; i++) {
    const a = (k * NB + i) * 4, b = a + NB * 4;
    let qx = q[a] + (q[b] - q[a]) * u, qy = q[a + 1] + (q[b + 1] - q[a + 1]) * u, qz = q[a + 2] + (q[b + 2] - q[a + 2]) * u, qw = q[a + 3] + (q[b + 3] - q[a + 3]) * u;
    let l = 1 / (Math.hypot(qx, qy, qz, qw) || 1);
    const g = gain ? gain[i] : 1;
    if (g !== 1) {
      if (qw < 0) l = -l;
      const half = Math.acos(Math.min(1, qw * l)), sn = Math.sin(half);
      if (sn > 1e-5) { const h = half * g, k2 = Math.sin(h) / sn; qx *= k2; qy *= k2; qz *= k2; qw = Math.cos(h) / l; }
    }
    // mirror across the body's mid-plane (x → -x): the bone's twin gets (x, -y, -z, w)
    const o = (mirror ? MIRROR[i] : i) * 4, sg = mirror ? -1 : 1;
    P[o] = qx * l; P[o + 1] = qy * l * sg; P[o + 2] = qz * l * sg; P[o + 3] = qw * l;
  }
  return pose;
}

// ---------------------------------------------------------------- sampling
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qm = new THREE.Quaternion();
function sampleBone(c, x, i, out) {
  const N = c.N, k = Math.floor(x), u = x - k;
  const a = (((k % N) + N) % N * NB + i) * 4, b = (((k + 1) % N + N) % N * NB + i) * 4, q = c.q;
  let bx = q[b], by = q[b + 1], bz = q[b + 2], bw = q[b + 3];
  if (q[a] * bx + q[a + 1] * by + q[a + 2] * bz + q[a + 3] * bw < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; }
  out.set(q[a] + (bx - q[a]) * u, q[a + 1] + (by - q[a + 1]) * u, q[a + 2] + (bz - q[a + 2]) * u, q[a + 3] + (bw - q[a + 3]) * u).normalize();
  return out;
}
// scale a bone's deviation from its cycle mean (gain 1 = as captured)
function amplify(c, i, q, gain) {
  if (gain === 1) return q;
  const m = _qm.set(c.mean[i * 4], c.mean[i * 4 + 1], c.mean[i * 4 + 2], c.mean[i * 4 + 3]);
  const d = _qb.copy(m).invert().multiply(q);
  if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
  const half = Math.acos(Math.min(1, d.w)), s = Math.sin(half);
  if (s < 1e-5) return q;
  const h2 = half * gain, k = Math.sin(h2) / s;
  d.set(d.x * k, d.y * k, d.z * k, Math.cos(h2));
  return q.copy(m).multiply(d);
}

// mocap phase for a game phase: the contact windows [0, beta] and [0.5, 0.5 + beta] of the game
// cycle map onto the captured ones, the flights in between onto the captured flights
export function warpPhase(c, g, beta) {
  const a0 = c.on, a1 = c.off, b0 = a0 + 0.5, b1 = a1 + 0.5;
  if (g < beta) return a0 + (a1 - a0) * (g / beta);
  if (g < 0.5) return a1 + (b0 - a1) * ((g - beta) / (0.5 - beta));
  if (g < 0.5 + beta) return b0 + (b1 - b0) * ((g - 0.5) / beta);
  return b1 + (a0 + 1 - b1) * ((g - 0.5 - beta) / (0.5 - beta));
}

// ---------------------------------------------------------------- per-rig foot paths
// FK of every captured frame on this rig: where the ankles go (root space, pelvis sway/surge
// included, the lowest foot grounded), how the feet are turned, and how high the pelvis sits.
const BAKED = new WeakMap();
const _R = Array.from({ length: NB }, () => new THREE.Quaternion());
const _X = Array.from({ length: NB }, () => new THREE.Vector3());
const _e = new THREE.Euler();
function bakeRig(c, rig) {
  let per = BAKED.get(rig);
  if (!per) BAKED.set(rig, (per = new Map()));
  let b = per.get(c);
  if (b) return b;
  const N = c.N, Lg = rig.legLen, n = rig.bones.length;
  b = { ank: { L: new Float32Array(N * 3), R: new Float32Array(N * 3) }, foot: { L: new Float32Array(N * 3), R: new Float32Array(N * 3) }, hy: new Float32Array(N), hx: new Float32Array(N), hz: new Float32Array(N) };
  const q = new THREE.Quaternion();
  for (let f = 0; f < N; f++) {
    const hx = c.hipX[f] * Lg, hz = c.hipZ[f] * Lg;
    for (let i = 0; i < n; i++) {
      const pi = rig.parent[i], o = (f * NB + i) * 4;
      q.set(c.q[o], c.q[o + 1], c.q[o + 2], c.q[o + 3]);
      if (pi < 0) { _R[i].copy(q); _X[i].copy(rig.canon[i]); _X[i].x += hx; _X[i].z += hz; }
      else { _R[i].copy(_R[pi]).multiply(q); _X[i].copy(rig.canon[i]).sub(rig.canon[pi]).applyQuaternion(_R[pi]).add(_X[pi]); }
    }
    let low = Infinity;
    for (const s of SIDES) low = Math.min(low, _X[B['foot' + s]].y - rig.canon[B['foot' + s]].y, _X[B['toes' + s]].y - rig.canon[B['toes' + s]].y);
    const hy = c.clear[f] * Lg - low;
    b.hy[f] = hy; b.hx[f] = hx; b.hz[f] = hz;
    for (const s of SIDES) {
      const a = _X[B['foot' + s]], A = b.ank[s], F = b.foot[s];
      A[f * 3] = a.x; A[f * 3 + 1] = a.y + hy; A[f * 3 + 2] = a.z;
      _e.setFromQuaternion(_R[B['foot' + s]], 'YXZ');
      F[f * 3] = _e.x * R2D; F[f * 3 + 1] = _e.y * R2D; F[f * 3 + 2] = _e.z * R2D;
    }
  }
  // unwrap the foot angles so they interpolate without jumps
  for (const s of SIDES) {
    const F = b.foot[s];
    for (let f = 1; f < N; f++) for (let j = 0; j < 3; j++) { let d = F[f * 3 + j] - F[(f - 1) * 3 + j]; while (d > 180) { F[f * 3 + j] -= 360; d -= 360; } while (d < -180) { F[f * 3 + j] += 360; d += 360; } }
  }
  // the ankle at touch-down / lift-off (left foot; the right is its mirror half a cycle later), the
  // cycle's average ankle position and the average pelvis height
  const at = (A, m, j) => { const x = (((m % 1) + 1) % 1) * N; const k = Math.floor(x), u = x - k; return A[(k % N) * 3 + j] + (A[((k + 1) % N) * 3 + j] - A[(k % N) * 3 + j]) * u; };
  b.at = at;
  b.zOn = at(b.ank.L, c.on, 2); b.zOff = at(b.ank.L, c.off, 2);
  b.xOn = at(b.ank.L, c.on, 0);
  let zm = 0, hm = 0;
  for (let f = 0; f < N; f++) { zm += b.ank.L[f * 3 + 2]; hm += b.hy[f]; }
  b.zMean = zm / N; b.hyMean = hm / N;
  // the left ankle relative to the GROUND (root-relative + the root's own travel), at this rig's scale:
  // while the foot is down this is how the ankle really moves (forward over the heel, still while
  // the foot is flat, up and forward as the heel peels off the ground)
  b.strideLg = c.stride * Lg;
  b.wz = (m) => at(b.ank.L, m, 2) + b.strideLg * m;
  b.wzOn = b.wz(c.on);
  b.dwzOff = b.wz(c.off) - b.wzOn;
  b.contact = b.strideLg * (c.off - c.on); // how far the body travels while a foot is down (m)
  // how close the planted ankle comes to the body's centre line (the capture runs on a narrow line)
  b.xMinSt = Infinity;
  for (let k = 0; k <= 10; k++) b.xMinSt = Math.min(b.xMinSt, at(b.ank.L, c.on + (c.off - c.on) * k / 10, 0));
  per.set(c, b);
  return b;
}

// ---------------------------------------------------------------- the run, for one frame
const ARMS = new Set([B.upperArmL, B.upperArmR, B.foreArmL, B.foreArmR, B.shoulderL, B.shoulderR]);
const LEGS = new Set([B.upperLegL, B.lowerLegL, B.footL, B.upperLegR, B.lowerLegR, B.footR]);
const _q = new THREE.Quaternion(), _E0 = {}, _E1 = {};
// value j of a per-frame table (stride 3, or 1) at fractional frame x, wrapping round the cycle
function tab(A, x, N, j = 0, w = 3) {
  const k = Math.floor(x), u = x - k, a = (((k % N) + N) % N) * w + j, b = ((((k + 1) % N) + N) % N) * w + j;
  return A[a] + (A[b] - A[a]) * u;
}

// fraction of the stride each foot spends on the ground at this speed and stride time: the foot is
// down for as long as it takes the body to pass over the captured contact length (× stretch)
export function runBeta(c, rig, speed, T, stretch = 1) {
  const b = bakeRig(c, rig);
  return Math.min(0.45, Math.max(0.12, (b.contact * stretch) / Math.max(1e-3, speed * T)));
}

// o: { speed (m/s), T (s per stride), stretch (fore-aft foot travel gain), armGainL/R (arm swing
// gain round the captured average), flight (hang height gain), bounce (pelvis rise-and-fall gain),
// minWidth (closest a planted ankle may come to the centre line, m) }. Writes the captured upper body, pelvis rotation and pelvis offset into `pose`
// (legs untouched) and, per foot, the IK target in root space: feet[s] = { x, y, z, pitch, yaw, roll }
// (the ankle; foot angles in degrees, YXZ, before the feet's extra turn o.footYaw). Frames: o.hipYaw
// (rad, the pelvis' turn toward the travel direction), o.mx/o.mz (the travel direction), o.footYaw.
export function sampleRun(c, rig, phase, beta, o, pose, feet) {
  const b = bakeRig(c, rig), N = c.N;
  const x = ((((warpPhase(c, phase, beta)) % 1) + 1) % 1) * N;
  const gL = o.armGainL || 1, gR = o.armGainR || gL;
  for (let i = 0; i < NB; i++) {
    if (LEGS.has(i)) continue;
    sampleBone(c, x, i, _q);
    if (ARMS.has(i)) {
      // the upper arm takes the full gain, the shoulder and the elbow half of it
      const g = i === B.upperArmL || i === B.foreArmL || i === B.shoulderL ? gL : gR;
      amplify(c, i, _q, i === B.upperArmL || i === B.upperArmR ? g : 1 + (g - 1) * 0.5);
    }
    const k = i * 4;
    pose.q[k] = _q.x; pose.q[k + 1] = _q.y; pose.q[k + 2] = _q.z; pose.q[k + 3] = _q.w;
  }
  // more (or less) hang time: the whole body rides higher by the extra flight height (nothing
  // changes while a foot is down, where the captured clearance is 0)
  const fl = tab(c.clear, x, N, 0, 1) * rig.legLen * ((o.flight || 1) - 1);
  // a smoother ride: the pelvis' rise and fall scaled round its average (o.bounce); the planted
  // leg's IK takes up the difference, a swinging foot rides along with the body
  const hy = tab(b.hy, x, N, 0, 1), dy = (b.hyMean - hy) * (1 - (o.bounce ?? 1));
  pose.hip[0] = tab(b.hx, x, N, 0, 1);
  pose.hip[1] = hy + fl + dy;
  pose.hip[2] = tab(b.hz, x, N, 0, 1);
  const st = o.stretch || 1, v = o.speed, T = o.T, zm = b.zMean, A0 = b.ank.L;
  const zOn = zm + (b.zOn - zm) * st;                   // where a foot comes down (stretched at speed)
  // keep the planted feet at least o.minWidth off the centre line (no crossing over); the swing
  // eases back toward the captured path in mid-air
  const push = Math.max(0, (o.minWidth || 0) - b.xMinSt);
  // root-space frames: the pelvis' turn (sideways offsets), the travel direction (fore-aft), and the
  // feet's own extra turn (the ankle rolls over the foot along the way the foot points)
  const cy = Math.cos(o.hipYaw || 0), sy = Math.sin(o.hipYaw || 0), mx = o.mx ?? 0, mz = o.mz ?? 1;
  const cp = Math.cos(o.footYaw || 0), sp = Math.sin(o.footYaw || 0);
  const put = (out, lat, along, rx, rz) => {
    out.x = lat * cy + along * mx + rx * cp + rz * sp;
    out.z = -lat * sy + along * mz - rx * sp + rz * cp;
    return out;
  };
  const xOff = b.at(A0, c.off, 0), dzOff = b.dwzOff;
  for (const s of SIDES) {
    const A = b.ank[s], F = b.foot[s], f = feet[s], sg = s === 'L' ? 1 : -1;
    const g = (phase + (s === 'R' ? 0.5 : 0)) % 1; // this foot's own phase (0 = its strike)
    // each leg keeps its own clock: its contact maps onto the captured contact and its whole swing
    // evenly onto the captured swing (so a long game flight doesn't leave the foot skimming the
    // ground before it lands); the right leg's capture runs half a cycle after the left's
    let ride = 0, mS;
    if (g < beta) {
      // down: the foot stays where it landed; the ankle rolls over it as captured (the left foot's
      // capture, mirrored for the right) while the body passes over it at the game's speed
      mS = c.on + (c.off - c.on) * (g / beta);
      put(f, sg * (b.xOn + push), zOn - v * T * g, sg * (b.at(A0, mS, 0) - b.xOn), b.wz(mS) - b.wzOn);
    } else {
      // swing as captured (fore-aft travel stretched round its average); where the real lift-off
      // differs from the captured one, the difference fades out early in the swing
      const u = (g - beta) / (1 - beta), fade = Math.max(0, 1 - u / 0.4) ** 2, mid = Math.sin(Math.PI * u) ** 2;
      mS = c.off + (1 + c.on - c.off) * u;
      put(f, sg * (b.at(A0, mS, 0) + push * (1 - 0.7 * mid)), zm + (b.at(A0, mS, 2) - zm) * st, 0, 0);
      if (fade > 0) {
        const e0 = put(_E0, sg * (b.xOn + push), zOn - v * T * beta, sg * (xOff - b.xOn), dzOff);
        const e1 = put(_E1, sg * (xOff + push), zm + (b.zOff - zm) * st, 0, 0);
        f.x += (e0.x - e1.x) * fade; f.z += (e0.z - e1.z) * fade;
      }
      ride = dy * mid;
    }
    const mO = mS + (s === 'R' ? 0.5 : 0);
    f.y = b.at(A, mO, 1) + fl + ride;
    f.pitch = b.at(F, mO, 0); f.yaw = b.at(F, mO, 1); f.roll = b.at(F, mO, 2);
    // the toes follow the same clock
    sampleBone(c, (((mO % 1) + 1) % 1) * N, B['toes' + s], _q);
    const k = B['toes' + s] * 4;
    pose.q[k] = _q.x; pose.q[k + 1] = _q.y; pose.q[k + 2] = _q.z; pose.q[k + 3] = _q.w;
  }
  return x / N;
}

// dev: the per-rig bake (foot paths, contact length) for probes
export const _bakeFor = (rig, c = MOCAP_RUN) => bakeRig(c, rig);
