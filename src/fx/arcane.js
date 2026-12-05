import * as THREE from 'three';
import { Fx } from './fire.js';
import { GLOSS } from './glossy.js';
import { groundH } from '../world/terrain.js';
import { mulberry32 } from '../world/noise.js';

// Arcane-fire VFX for Meteora: procedural magic circles (rings, runes, star polygons),
// crimson sparks, Starfall, Blast Sigils, Blink, and the Crimson Nova: magic circles stack up
// over the target while she chants, then a pillar of light slams down into a colossal fireball
// with a shockwave, mushroom cloud and a white flash.

const R = Math.random;
const CRIM = [3.0, 0.5, 0.35, 1], CRIM2 = [2.2, 0.25, 0.15, 0.9], GOLD = [3.2, 1.9, 0.6, 1], DARKR = [0.5, 0.04, 0.03, 0];
const SMOKE0 = [0.2, 0.17, 0.17, 0.5], SMOKE1 = [0.38, 0.34, 0.33, 0];

// ---------------------------------------------------------------- magic circle textures
const texCache = new Map();
export function circleTexture(seed = 1, size = 1024) {
  const key = seed + ':' + size;
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  const r = mulberry32(seed);
  const C = size / 2;
  g.translate(C, C);
  g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineCap = 'round';
  const ring = (rad, w) => { g.lineWidth = w; g.beginPath(); g.arc(0, 0, rad, 0, Math.PI * 2); g.stroke(); };
  const S = size / 1024;
  ring(500 * S, 10 * S); ring(470 * S, 4 * S); ring(395 * S, 7 * S); ring(380 * S, 2 * S);
  // rune band
  const glyphs = 46 + Math.floor(r() * 10);
  for (let i = 0; i < glyphs; i++) {
    const a = (i / glyphs) * Math.PI * 2;
    g.save(); g.rotate(a); g.translate(0, -432 * S);
    g.lineWidth = 4 * S;
    g.beginPath();
    const n = 2 + Math.floor(r() * 3);
    let x = (r() - 0.5) * 16 * S, y = -18 * S;
    g.moveTo(x, y);
    for (let k = 0; k < n; k++) { x = (r() - 0.5) * 22 * S; y += (12 + r() * 10) * S; g.lineTo(x, y); }
    if (r() < 0.5) { g.moveTo(-9 * S, 0); g.lineTo(9 * S, 0); }
    g.stroke();
    if (r() < 0.35) { g.beginPath(); g.arc(0, -4 * S, 5 * S, 0, Math.PI * 2); g.stroke(); }
    g.restore();
  }
  // star polygon
  const pts = [5, 6, 7, 8][Math.floor(r() * 4)];
  const step = pts === 6 ? 2 : pts === 8 ? 3 : 2;
  g.lineWidth = 7 * S;
  for (let pass = 0; pass < (pts === 6 ? 2 : 1); pass++) {
    g.beginPath();
    for (let i = 0; i <= pts; i++) {
      const k = (i * step + pass) % pts;
      const a = (k / pts) * Math.PI * 2 - Math.PI / 2;
      const x = Math.cos(a) * 378 * S, y = Math.sin(a) * 378 * S;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  // small circles at the points
  for (let i = 0; i < pts; i++) {
    const a = (i / pts) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * 378 * S, y = Math.sin(a) * 378 * S;
    g.lineWidth = 5 * S; g.beginPath(); g.arc(x, y, 34 * S, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(x, y, 18 * S, 0, Math.PI * 2); g.stroke();
  }
  ring(240 * S, 6 * S); ring(226 * S, 2 * S); ring(120 * S, 5 * S); ring(60 * S, 8 * S);
  // inner spokes and arcs
  g.lineWidth = 3 * S;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    g.beginPath(); g.moveTo(Math.cos(a) * 126 * S, Math.sin(a) * 126 * S); g.lineTo(Math.cos(a) * (i % 2 ? 220 : 236) * S, Math.sin(a) * (i % 2 ? 220 : 236) * S); g.stroke();
  }
  for (let i = 0; i < 3; i++) { g.lineWidth = 4 * S; g.beginPath(); g.arc(0, 0, (280 + i * 30) * S, r() * 6, r() * 6 + 2 + r() * 2); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  texCache.set(key, t);
  return t;
}

function circleMesh(tex, radius, color) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), new THREE.MeshBasicMaterial({
    map: tex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, opacity: 1, fog: false,
  }));
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 7;
  return m;
}

// terrain-hugging magic circle (for ground decals); geometry rebuilt per placement
function groundCircle(tex, radius, x, z, color, world) {
  const seg = 40, rings = 8, pos = [], uv = [], idx = [];
  for (let r = 0; r <= rings; r++) for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, rr = (r / rings);
    const px = Math.cos(a) * rr * radius, pz = Math.sin(a) * rr * radius;
    const gy = world ? world.groundAt(x + px, z + pz, 1e9) : groundH(x + px, z + pz);
    pos.push(px, gy + 0.07, pz); uv.push(0.5 + Math.cos(a) * rr * 0.5, 0.5 + Math.sin(a) * rr * 0.5);
  }
  for (let r = 0; r < rings; r++) for (let i = 0; i < seg; i++) {
    const a = r * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3 }));
  m.position.set(x, 0, z);
  m.renderOrder = 4;
  return m;
}

// ---------------------------------------------------------------- fireball shader (nova)
// A rolling fireball, not a glowing balloon: domain-warped noise boils up over the surface, with
// white-hot seams, orange fire, dull embers in the folds, and soot that takes over as it cools.
// The noise is looked up per pixel on the sphere's own directions, so the billows grow with the
// ball and stay sharp however close you are.
const FB_NOISE = /* glsl */`
  float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
  float n3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
    return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }`;
function fireballMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.NormalBlending, fog: false,
    uniforms: { uT: { value: 0 }, uHeat: { value: 1 } },
    vertexShader: /* glsl */`
      uniform float uT; varying vec3 vN; varying vec3 vW; varying vec3 vP; varying float vNz;
      ${FB_NOISE}
      void main(){
        vec3 p = position;
        // big cauliflower lobes on the silhouette, rolling upward
        float n = n3(normal * 2.2 - vec3(0.0, uT * 1.1, 0.0)) * 0.6 + n3(normal * 5.5 - uT * 1.8) * 0.4;
        vNz = n;
        p += normal * (n - 0.4) * 0.5;
        vP = normal;
        vN = normalize(normalMatrix * normal);
        vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform float uT; uniform float uHeat; varying vec3 vN; varying vec3 vW; varying vec3 vP; varying float vNz;
      ${FB_NOISE}
      float fbm(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * n3(p); p = p * 2.07 + vec3(4.1, 1.3, 7.7); a *= 0.5; } return s / 0.9375; }
      float fbm2(vec3 p){ return n3(p) * 0.66 + n3(p * 2.1 + 3.3) * 0.34; }
      void main(){
        float facing = abs(normalize(vN).z);
        // billows rolling up and over the top: the lookup drifts down the sphere as time runs
        vec3 q = vP * 2.4 - vec3(0.0, uT * 0.5, 0.0);
        vec2 wq = vec2(fbm2(q + vec3(1.7, 0.0, 4.2)), fbm2(q + vec3(8.3, 2.8, 0.0)));
        float f = fbm(q * 1.6 + vec3(wq.x, wq.y, wq.x - wq.y) * 1.8);
        // temperature: hottest where you look into the core, cooler at the limb and in the folds
        float temp = (f - 0.5) * 1.7 + facing * 0.38 + (vNz - 0.5) * 0.3 + 0.2 + (uHeat - 1.0) * 0.65;
        vec3 soot = vec3(0.06, 0.045, 0.04), ember = vec3(0.5, 0.07, 0.015), fire = vec3(1.45, 0.42, 0.07), hot = vec3(2.3, 1.3, 0.5);
        vec3 col = mix(soot, ember, smoothstep(0.02, 0.28, temp));
        col = mix(col, fire, smoothstep(0.28, 0.55, temp));
        col = mix(col, hot, smoothstep(0.62, 0.9, temp));
        // as it cools, grey-brown smoke rolls over it from the folds
        col = mix(col, vec3(0.11, 0.09, 0.08), smoothstep(0.8, 0.2, uHeat) * smoothstep(0.62, 0.38, f));
        // a ragged, thinning edge instead of a hard sphere outline, and never a wall in your face
        float a = smoothstep(0.05, 0.5, facing + (f - 0.5) * 0.6) * 0.96;
        // cooling, it doesn't fade like glass: it tears open from the folds and breaks up into wisps
        float thr = mix(0.2, 0.8, clamp((0.55 - uHeat) / 0.55, 0.0, 1.0));
        a *= smoothstep(thr - 0.06, thr + 0.06, f);
        a *= smoothstep(1.5, 7.0, distance(vW, cameraPosition));
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// ---------------------------------------------------------------- effects (mixed into Fx)
Object.assign(Fx.prototype, {
  staffGlow(p) {
    this.fire.emit(p.x + (R() - 0.5) * 0.12, p.y + (R() - 0.5) * 0.12, p.z + (R() - 0.5) * 0.12, (R() - 0.5) * 0.3, 0.3 + R() * 0.4, (R() - 0.5) * 0.3, 0.35 + R() * 0.25, 0.1, 0.02, R() < 0.3 ? GOLD : CRIM, DARKR, 1, 0.4);
  },

  arcaneBurst(p, dir, k = 1) {
    for (let i = 0; i < 12 * k; i++) {
      const s = 2 + R() * 5;
      this.fire.emit(p.x, p.y, p.z, dir.x * s + (R() - 0.5) * 2.5, dir.y * s + (R() - 0.5) * 2.5, dir.z * s + (R() - 0.5) * 2.5, 0.16 + R() * 0.2, 0.2 * k, 0.04, R() < 0.4 ? GOLD : CRIM, DARKR, 5, 0);
    }
    this.light(p, 6 * k, 6, 0.12, 0xff3040);
  },

  sparkTrail(p, v) {
    this.fire.emit(p.x, p.y, p.z, 0, 0, 0, 0.06, 0.62, 0.4, GOLD, CRIM, 0, 0);
    for (let i = 0; i < 4; i++) {
      const a = R() * 6.283;
      this.fire.emit(p.x + Math.cos(a) * 0.12, p.y + Math.sin(a) * 0.12, p.z + (R() - 0.5) * 0.12,
        v.x * 0.04 + (R() - 0.5) * 1.2, v.y * 0.04 + (R() - 0.5) * 1.2, v.z * 0.04 + (R() - 0.5) * 1.2, 0.18 + R() * 0.2, 0.28, 0.04, CRIM, DARKR, 2.5, 0.5);
    }
  },

  // Crimson Burst (Meteora's charged third shot): a spinning crimson core with a gold halo and a
  // corkscrew of sparks, then a bigger explosion with a magic-circle flash
  burstTrail(p, v, age) {
    this.fire.emit(p.x, p.y, p.z, 0, 0, 0, 0.07, 1.0, 0.7, [3.4, 1.4, 0.9, 1], CRIM, 0, 0);
    const L = Math.hypot(v.x, v.y, v.z) || 1, fx = v.x / L, fy = v.y / L, fz = v.z / L;
    // a frame around the flight direction for the corkscrew
    let ux = -fz, uy = 0, uz = fx; const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
    const wx = fy * uz - fz * uy, wy = fz * ux - fx * uz, wz = fx * uy - fy * ux;
    for (let k = 0; k < 2; k++) {
      const a = age * 26 + k * Math.PI, c = Math.cos(a) * 0.28, s = Math.sin(a) * 0.28;
      this.fire.emit(p.x + ux * c + wx * s, p.y + uy * c + wy * s, p.z + uz * c + wz * s, v.x * 0.05, v.y * 0.05, v.z * 0.05, 0.3, 0.22, 0.05, GOLD, CRIM2, 3, 0);
    }
    for (let i = 0; i < 3; i++) this.fire.emit(p.x, p.y, p.z, (R() - 0.5) * 1.6, (R() - 0.5) * 1.6, (R() - 0.5) * 1.6, 0.3 + R() * 0.2, 0.4, 0.06, CRIM, DARKR, 2, 0.4);
  },
  crimsonBurst(p, radius = 2.8) {
    this.liquidSlash(p.clone(), new THREE.Vector3(R() - 0.5, 0, R() - 0.5), radius * 0.5, GLOSS.scarlet, 0.2);
    this.starBurst(p, 3, 0.5, GLOSS.scarlet, radius * 0.45);
    this.sparkBurst(p, radius);
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * 6.283, sp = 7 + R() * 3;
      this.fire.emit(p.x, p.y + 0.1, p.z, Math.cos(a) * sp, 0.6 + R(), Math.sin(a) * sp, 0.35, 0.36, 0.05, GOLD, CRIM, 5, 0);
    }
    this.ring(p, radius * 1.6, 0.4, new THREE.Color(3.2, 1.6, 0.5));
    this.tipSeal(new THREE.Vector3(p.x, p.y + 0.05, p.z), new THREE.Vector3(0, 1, 0), radius * 0.9, 0.5, 1);
    this.light(p, 18, radius * 5, 0.3, 0xff3040);
  },

  sparkBurst(p, radius = 2.2) {
    this.vortex(p, { size: Math.max(0.8, radius * 0.4), pal: GLOSS.scarlet, dur: 0.5, ribbons: 7, debris: false });
    for (let i = 0; i < 26; i++) {
      const u = R() * 2 - 1, a = R() * 6.283, s = Math.sqrt(1 - u * u), sp = 3 + R() * 5;
      this.fire.emit(p.x, p.y, p.z, Math.cos(a) * s * sp, u * sp + 1, Math.sin(a) * s * sp, 0.25 + R() * 0.25, 0.45, 0.06, i < 8 ? GOLD : CRIM, DARKR, 3, 1);
    }
    this.fire.emit(p.x, p.y, p.z, 0, 0, 0, 0.1, radius * 1.2, radius * 1.8, [3.5, 1.2, 1.0, 1], CRIM, 0, 0);
    this.ring(p, radius * 1.2, 0.3, new THREE.Color(3, 0.5, 0.4));
    this.light(p, 12, radius * 4, 0.25, 0xff3040);
    for (let i = 0; i < 5; i++) this.smoke.emit(p.x, p.y, p.z, (R() - 0.5), 0.8, (R() - 0.5), 0.9, 0.4, 1.2, SMOKE0, SMOKE1, 1, 0.3);
  },

  // E — a small star falls on the target
  starfall(target, radius, delay, onImpact) {
    const tex = circleTexture(7, 512);
    const tele = groundCircle(tex, radius, target.x, target.z, new THREE.Color(1.8, 0.3, 0.12), this.world);
    this.scene.add(tele);
    const star = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.6, 0.9) }));
    this.scene.add(star);
    const from = new THREE.Vector3(target.x + 9, target.y + 30, target.z - 6);
    let t = 0;
    this.effects.push({ update: (dt) => {
      t += dt;
      tele.rotation.y += dt * 1.5;
      tele.material.opacity = Math.min(1, t / 0.2) * (0.6 + 0.4 * Math.sin(t * 20));
      const u = Math.min(1, t / delay);
      star.position.lerpVectors(from, target, u * u);
      for (let i = 0; i < 6; i++) this.fire.emit(star.position.x + (R() - 0.5) * 0.4, star.position.y + (R() - 0.5) * 0.4, star.position.z + (R() - 0.5) * 0.4, (R() - 0.5), 2 + R() * 2, (R() - 0.5), 0.3 + R() * 0.2, 0.8, 0.15, R() < 0.3 ? GOLD : CRIM, DARKR, 1, 0);
      if (t >= delay) {
        this.scene.remove(tele); this.scene.remove(star); tele.geometry.dispose(); tele.material.dispose(); star.geometry.dispose(); star.material.dispose();
        this.explosion(target, radius, 1.1);
        this.ring(target, radius * 1.3, 0.4, new THREE.Color(3, 0.5, 0.4));
        if (onImpact) onImpact();
        return false;
      }
      return true;
    } });
  },

  // C — persistent rune on the ground. returns a handle with detonate()/remove()
  sigil(p, radius, armTime) {
    const tex = circleTexture(11, 512);
    const m = groundCircle(tex, radius, p.x, p.z, new THREE.Color(1.5, 0.18, 0.1), this.world);
    this.scene.add(m);
    let t = 0, alive = true;
    const h = {
      pos: p.clone(), armed: false,
      remove: () => { if (!alive) return; alive = false; this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); },
    };
    this.effects.push({ update: (dt) => {
      if (!alive) return false;
      t += dt;
      m.rotation.y += dt * (h.armed ? 0.8 : 3);
      const k = Math.min(1, t / armTime);
      h.armed = t >= armTime;
      m.material.opacity = h.armed ? 0.55 + 0.25 * Math.sin(t * 4) : k * 0.9;
      if (h.armed && R() < 0.08) this.fire.emit(p.x + (R() - 0.5) * radius, p.y + 0.1, p.z + (R() - 0.5) * radius, 0, 0.8, 0, 0.6, 0.12, 0.02, CRIM, DARKR, 0.5, 0.5);
      return true;
    } });
    return h;
  },

  blinkFx(a, b) {
    for (const p of [a, b]) {
      for (let i = 0; i < 30; i++) { const u = R() * 2 - 1, an = R() * 6.283, s = Math.sqrt(1 - u * u); this.fire.emit(p.x, p.y + 0.9 + u * 0.8, p.z, Math.cos(an) * s * 3, u * 2, Math.sin(an) * s * 3, 0.3 + R() * 0.2, 0.3, 0.04, R() < 0.5 ? GOLD : CRIM, DARKR, 3, 0); }
    }
    // streak between the two points
    const n = 24;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      this.fire.emit(a.x + (b.x - a.x) * t, a.y + 0.9 + (b.y - a.y) * t, a.z + (b.z - a.z) * t, 0, 0.4, 0, 0.25 + t * 0.15, 0.35, 0.05, CRIM, DARKR, 1, 0);
    }
    this.light(b, 10, 8, 0.2, 0xff3040);
  },

  // X — Crimson Nova. onImpact fires when the fireball lands; onFlash(intensity) for the screen flash
  nova(target, caster, opts) {
    const { radius, channel, onImpact, onFlash, onLayer } = opts;
    const stagger = opts.stagger || [0.12, 0.44, 0.76, 1.08, 1.4];
    // everything lives in one group so the cutscene can hide it during the casting-stage shots
    const scene = new THREE.Group(); this.scene.add(scene);
    const layers = [];
    const n = stagger.length;
    for (let i = 0; i < n; i++) {
      const s = radius * (0.98 - (i / (n - 1)) * 0.66);
      const m = circleMesh(circleTexture(21 + i * 7, 1024), s, new THREE.Color(1.7, 0.32 - i * 0.025, 0.05));
      m.position.set(target.x, target.y + 8 + i * (40 / (n - 1)), target.z);
      m.scale.setScalar(1);
      m.material.opacity = 0;
      scene.add(m);
      // soft glow twin (slightly larger, dimmer) so the lines read crisp and luminous
      const g2 = circleMesh(m.material.map, s * 1.035, new THREE.Color(1.2, 0.12, 0.04));
      g2.position.copy(m.position); g2.material.opacity = 0; scene.add(g2);
      layers.push({ m, g: g2, at: stagger[i], dir: i % 2 ? -1 : 1, i, fired: false });
    }
    // ground warning (huge, so everyone knows to run)
    const warn = groundCircle(circleTexture(5, 1024), radius, target.x, target.z, new THREE.Color(1.8, 0.16, 0.06), this.world);
    warn.material.opacity = 0;
    scene.add(warn);
    // caster's circle under her feet
    const own = groundCircle(circleTexture(3, 512), 2.6, caster.x, caster.z, new THREE.Color(1.9, 0.4, 0.1), this.world);
    scene.add(own);
    // the beam: once the seals are complete, a pillar of light drives DOWN from the highest seal
    // into the target (geometry hangs from its top so scaling y extends it downward)
    const topY = target.y + 8 + 40;
    const beamT = opts.beam || 0.6;
    const colGeo = new THREE.CylinderGeometry(1, 1, 1, 32, 1, true); colGeo.translate(0, -0.5, 0);
    const colMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.2, 1.4), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const column = new THREE.Mesh(colGeo, colMat);
    column.position.set(target.x, topY, target.z); column.scale.set(1.6, 0.01, 1.6);
    const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.35, 0.2), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const beamGlow = new THREE.Mesh(colGeo, glowMat);
    beamGlow.position.copy(column.position); beamGlow.scale.set(4.5, 0.01, 4.5);
    scene.add(column); scene.add(beamGlow);
    const glow = this.light(new THREE.Vector3(target.x, target.y + 6, target.z), 0, radius * 3, channel + 2.5, 0xff5020);
    let t = 0, boomed = false, ball = null, ballMat = null, cleanupAt = 0;
    const cleanup = () => {
      for (const L of layers) { scene.remove(L.m); scene.remove(L.g); L.m.geometry.dispose(); L.m.material.dispose(); L.g.geometry.dispose(); L.g.material.dispose(); }
      for (const o of [warn, own, column]) { scene.remove(o); o.geometry.dispose(); o.material.dispose(); }
      scene.remove(beamGlow); glowMat.dispose();
      if (ball) { scene.remove(ball); ball.geometry.dispose(); ballMat.dispose(); }
      this.scene.remove(scene);
    };
    this.effects.push({ update: (dt, cam) => {
      t += dt;
      const ch = Math.min(1, t / channel);
      // ---- channel: circles stack up and spin
      for (const L of layers) {
        if (!L.fired && t >= L.at) {
          L.fired = true;
          if (onLayer) onLayer(L.i);
          // each seal slams into place with a ring of sparks
          for (let q = 0; q < 50; q++) { const a = R() * 6.283, rr = L.m.geometry.parameters.width * 0.5; this.fire.emit(L.m.position.x + Math.cos(a) * rr, L.m.position.y, L.m.position.z + Math.sin(a) * rr, Math.cos(a) * 3, (R() - 0.5) * 2, Math.sin(a) * 3, 0.6 + R() * 0.5, 0.9, 0.1, R() < 0.4 ? GOLD : CRIM, DARKR, 1, 0); }
          this.light(L.m.position, 40, 60, 0.5, 0xff3020);
        }
        // static seals: they ignite in place (bright flash settling to a steady glow), turn slowly
        // and evenly, never scale or pulse; at the impact they burn out where they are
        const k = THREE.MathUtils.clamp((t - L.at) / 0.22, 0, 1);
        const flash = t >= L.at ? Math.max(0, 1 - (t - L.at) / 0.3) : 0;
        const out = boomed ? Math.max(0, 1 - Math.max(0, t - channel - 0.12) / 0.55) : 1;
        L.m.rotation.z += dt * L.dir * 0.22;
        L.g.rotation.z = L.m.rotation.z;
        L.m.material.opacity = k * out * (0.9 + flash * 0.6);
        L.g.material.opacity = k * out * (0.35 + flash * 0.8);
      }
      warn.material.opacity = boomed ? Math.max(0, 1 - (t - channel) / 0.5) : ch * (0.55 + 0.45 * Math.sin(t * (6 + ch * 18)));
      warn.rotation.y -= dt * 0.4;
      own.material.opacity = boomed ? Math.max(0, 1 - (t - channel) / 0.4) : Math.min(1, t * 3);
      own.rotation.y += dt * 2;
      glow.userData.life = Math.max(glow.userData.life, 0.3);
      glow.intensity = (boomed ? 0 : 6 + ch * 60);
      if (!boomed) {
        // energy rising from the ground into the circles, embers spiralling around the column
        for (let i = 0; i < 6 + ch * 18; i++) {
          const a = R() * 6.283, rr = Math.sqrt(R()) * radius;
          const x = target.x + Math.cos(a) * rr, z = target.z + Math.sin(a) * rr;
          this.fire.emit(x, groundH(x, z) + 0.1, z, 0, 3 + R() * 8 * ch, 0, 0.5 + R() * 0.6, 0.25 + ch * 0.25, 0.05, R() < 0.3 ? GOLD : CRIM, DARKR, 0.3, 2);
        }
        for (let i = 0; i < 4; i++) {
          const a = t * 4 + i * 1.57, rr = 2.5;
          this.fire.emit(caster.x + Math.cos(a) * rr, caster.y + 0.2 + R() * 2.5, caster.z + Math.sin(a) * rr, 0, 1.5, 0, 0.5, 0.25, 0.04, GOLD, DARKR, 0.5, 0.5);
        }
        if (t > channel - beamT) {
          // the beam descends, its tip blazing, sparks spiralling down around it
          const k = Math.min(1, (t - (channel - beamT)) / beamT), e = k * k;
          const len = Math.max(0.01, (topY - target.y) * e);
          column.scale.set(1.6 + Math.sin(t * 60) * 0.15, len, 1.6 + Math.sin(t * 60) * 0.15); colMat.opacity = 1;
          beamGlow.scale.set(4.5, len, 4.5); glowMat.opacity = 0.35;
          const tipY = topY - len;
          for (let i = 0; i < 18; i++) {
            const a = R() * 6.283, rr = 1.5 + R() * 2.5;
            this.fire.emit(target.x + Math.cos(a) * rr, tipY + R() * 3, target.z + Math.sin(a) * rr, Math.cos(a) * 6, 6 + R() * 6, Math.sin(a) * 6, 0.4 + R() * 0.3, 1.2, 0.2, R() < 0.5 ? GOLD : [3.6, 2.8, 2.0, 1], DARKR, 2, 0);
          }
          this.fire.emit(target.x, tipY, target.z, 0, 0, 0, 0.08, 9, 7, [3.6, 2.6, 1.6, 1], GOLD, 0, 0);
          if (R() < 0.6) this.light(new THREE.Vector3(target.x, tipY, target.z), 120, 60, 0.1, 0xffd0a0);
          this.shake(0.12 * k);
        }
        this.shake(ch * 0.05);
      }
      // ---- impact
      if (!boomed && t >= channel) {
        boomed = true;
        colMat.opacity = 1; column.scale.set(radius * 0.35, topY - target.y, radius * 0.35); glowMat.opacity = 0.5; beamGlow.scale.set(radius * 0.6, topY - target.y, radius * 0.6);
        ballMat = fireballMaterial();
        ball = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 5), ballMat);
        ball.position.set(target.x, target.y, target.z);
        ball.renderOrder = 8;
        scene.add(ball);
        this.explosion(target, radius * 0.6, 4);
        for (let i = 0; i < 260; i++) {
          const u = R(), a = R() * 6.283, sp = 10 + R() * 30;
          this.fire.emit(target.x, target.y + 0.5, target.z, Math.cos(a) * sp * (1 - u * 0.5), u * sp * 0.8 + 4, Math.sin(a) * sp * (1 - u * 0.5), 0.6 + R() * 1.1, 1.4 + R() * 1.8, 0.3, R() < 0.3 ? [4, 2.6, 1.2, 1] : GOLD, DARKR, 1.6, 2);
        }
        for (let i = 0; i < 120; i++) {
          const a = R() * 6.283, sp = 6 + R() * 22;
          this.fire.emit(target.x, target.y + 1, target.z, Math.cos(a) * sp, 8 + R() * 22, Math.sin(a) * sp, 1.5 + R() * 1.5, 0.12, 0.05, GOLD, DARKR, 0.4, -16);
        }
        // dust ring + mushroom smoke
        for (let i = 0; i < 90; i++) {
          const a = (i / 90) * 6.283, sp = 18 + R() * 10;
          this.smoke.emit(target.x + Math.cos(a) * 2, target.y + 0.6, target.z + Math.sin(a) * 2, Math.cos(a) * sp, 0.5 + R(), Math.sin(a) * sp, 1.6 + R(), 2.5, 7, [0.45, 0.38, 0.32, 0.45], [0.6, 0.55, 0.5, 0], 2.2, 0.4);
        }
        this.ring(target, radius * 2.6, 0.9, new THREE.Color(4, 1.6, 0.6));
        this.ring(target, radius * 1.4, 0.6, new THREE.Color(4, 0.8, 0.4));
        this.light(new THREE.Vector3(target.x, target.y + 8, target.z), 420, radius * 9, 0.75, 0xffb060);
        this.scorch(target.x, target.z, radius * 0.85, 22);
        this.fireField(target, radius * 0.6, 5);
        this.shake(1.6);
        this.vortex(new THREE.Vector3(target.x, target.y + 3, target.z), { size: Math.max(3, radius * 0.45), pal: GLOSS.scarlet, dur: 1.8, ribbons: 18 });
        this.liquidSlash(new THREE.Vector3(target.x, target.y + 1.5, target.z), new THREE.Vector3(0, 0, 1), radius * 0.4, GLOSS.scarlet, 0.04);
        if (onFlash) onFlash();
        if (onImpact) onImpact();
        cleanupAt = t + 4.2;
      }
      if (boomed) {
        const bt = t - channel;
        // the fireball swells, rises and cools into a mushroom. Like a real one it's far smaller than
        // the lethal radius (the blast wave, dust and burning crater carry that), and it's held back
        // from whoever is watching, so it reads as a fireball out there, never a flat wall in your face
        let s = radius * (0.42 * (1 - Math.exp(-bt * 3.4)) + bt * 0.05);
        const vc = cam || this.cam;
        if (vc) s = Math.min(s, Math.max(radius * 0.18, (Math.hypot(vc.position.x - target.x, vc.position.z - target.z) - 4) * 0.65));
        ball.scale.set(s, s * (0.8 + bt * 0.14), s);
        ball.position.y = target.y + s * 0.25 + bt * 4.5;
        ballMat.uniforms.uT.value = t;
        ballMat.uniforms.uHeat.value = Math.max(0, 1.15 - bt * 0.4);
        colMat.opacity = Math.max(0, 1 - bt / 0.35);
        column.scale.x = column.scale.z = radius * 0.35 * Math.max(0.05, 1 - bt * 2);
        glowMat.opacity = Math.max(0, 0.5 - bt); beamGlow.scale.x = beamGlow.scale.z = radius * 0.6 * Math.max(0.05, 1 - bt * 1.5);
        if (bt < 3.2) {
          // a column of fire rising into a burning mushroom cap
          const capY = ball.position.y + s * 0.55;
          for (let i = 0; i < 14 * Math.max(0.2, 1 - bt / 3.2); i++) {
            const a = R() * 6.283, rr = s * (0.15 + R() * 0.25);
            this.fire.emit(target.x + Math.cos(a) * rr, target.y + R() * capY, target.z + Math.sin(a) * rr, Math.cos(a) * 1.5, 8 + R() * 6, Math.sin(a) * 1.5, 0.7 + R() * 0.6, 2.5 + R() * 2.5, 1.5, R() < 0.3 ? [2.4, 0.9, 0.2, 0.9] : [1.8, 0.45, 0.08, 0.85], DARKR, 0.8, 2);
            const b = R() * 6.283, cr = s * (0.5 + R() * 0.5);
            this.fire.emit(target.x + Math.cos(b) * cr, capY + (R() - 0.3) * s * 0.4, target.z + Math.sin(b) * cr, Math.cos(b) * 5, 2 + R() * 3, Math.sin(b) * 5, 0.8 + R() * 0.6, 3 + R() * 3, 2, [1.9, 0.5, 0.1, 0.85], DARKR, 1, 1);
          }
        }
        if (bt < 2.6) {
          for (let i = 0; i < 10; i++) {
            const a = R() * 6.283, rr = s * (0.4 + R() * 0.6);
            this.smoke.emit(target.x + Math.cos(a) * rr, ball.position.y + s * (0.2 + R() * 0.6), target.z + Math.sin(a) * rr, Math.cos(a) * 2, 4 + R() * 4, Math.sin(a) * 2, 2.5 + R() * 2, 3, 9, [0.25, 0.18, 0.16, 0.55], [0.45, 0.4, 0.38, 0], 0.6, 1.2);
          }
          for (let i = 0; i < 4; i++) this.smoke.emit(target.x + (R() - 0.5) * 3, target.y + bt * 4, target.z + (R() - 0.5) * 3, 0, 6 + R() * 3, 0, 2.2, 2.5, 5, [0.3, 0.22, 0.2, 0.5], [0.45, 0.4, 0.38, 0], 0.5, 0.5);
        }
        if (t >= cleanupAt) { cleanup(); return false; }
      }
      return true;
    } });
    return scene;
  },

  // E — Starfall barrage: telegraphs on every point, then stars streak down one after another
  starfallBarrage(pts, opts) {
    const { first, gap, radius, onImpact } = opts;
    const tex = circleTexture(7, 512);
    const items = pts.map((p, i) => {
      const tele = groundCircle(tex, radius, p.x, p.z, new THREE.Color(1.8, 0.3, 0.12), this.world);
      tele.material.opacity = 0;
      this.scene.add(tele);
      const star = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.8, 1.0), fog: false }));
      star.visible = false;
      this.scene.add(star);
      const a = R() * 6.283;
      return { p, tele, star, at: first + i * gap, from: new THREE.Vector3(p.x + Math.cos(a) * 10, p.y + 34, p.z + Math.sin(a) * 10), done: false };
    });
    const fall = 0.42;
    let t = 0;
    this.effects.push({ update: (dt) => {
      t += dt;
      let alive = false;
      for (const it of items) {
        if (it.done) continue;
        alive = true;
        it.tele.rotation.y += dt * 2;
        it.tele.material.opacity = Math.min(1, t / 0.25) * (0.55 + 0.45 * Math.sin(t * 22));
        const u = (t - (it.at - fall)) / fall;
        if (u > 0) {
          it.star.visible = true;
          it.star.position.lerpVectors(it.from, it.p, Math.min(1, u * u));
          const sp = it.star.position;
          for (let i = 0; i < 7; i++) this.fire.emit(sp.x + (R() - 0.5) * 0.35, sp.y + (R() - 0.5) * 0.35, sp.z + (R() - 0.5) * 0.35, (R() - 0.5), 2 + R() * 2, (R() - 0.5), 0.35 + R() * 0.25, 0.75, 0.12, R() < 0.35 ? GOLD : CRIM, DARKR, 1, 0);
          this.fire.emit(sp.x, sp.y, sp.z, 0, 0, 0, 0.05, 1.4, 1, [4, 2.2, 1.2, 1], CRIM, 0, 0);
        }
        if (t >= it.at) {
          it.done = true;
          for (const o of [it.tele, it.star]) { this.scene.remove(o); o.geometry.dispose(); o.material.dispose(); }
          this.explosion(it.p, radius, 0.85);
          this.sparkBurst(new THREE.Vector3(it.p.x, it.p.y + 0.4, it.p.z), radius);
          this.ring(it.p, radius * 1.3, 0.35, new THREE.Color(3, 0.5, 0.4));
          if (onImpact) onImpact(it.p, items.indexOf(it));
        }
      }
      return alive;
    } });
  },

  // C — sigil triggered: the rune flares and drags everything into its center before blowing
  sigilVortex(p, radius, dur) {
    let t = 0;
    const m = groundCircle(circleTexture(11, 512), radius * 1.6, p.x, p.z, new THREE.Color(3, 0.4, 0.2), this.world);
    this.scene.add(m);
    this.light(new THREE.Vector3(p.x, p.y + 1, p.z), 20, radius * 4, dur, 0xff3040);
    this.effects.push({ update: (dt) => {
      t += dt;
      const k = t / dur;
      m.rotation.y -= dt * (4 + k * 14);
      m.scale.setScalar(1 - k * 0.5);
      m.material.opacity = 0.6 + 0.4 * Math.sin(t * 40);
      for (let i = 0; i < 14; i++) {
        const a = R() * 6.283, rr = radius * (1.4 + R() * 0.8);
        const x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr;
        // swirl inward
        const tx = -Math.cos(a) * rr * 3.2 - Math.sin(a) * rr * 2.2, tz = -Math.sin(a) * rr * 3.2 + Math.cos(a) * rr * 2.2;
        this.fire.emit(x, p.y + 0.2 + R() * 1.4, z, tx, 0.5, tz, 0.3, 0.32, 0.06, R() < 0.3 ? GOLD : CRIM, DARKR, 0, 0);
      }
      if (t >= dur) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); return false; }
      return true;
    } });
  },

  // C — Scarlet Ray: three magic circles spin up in front of the staff while she channels
  // Megumin-style casting: a magic circle snaps open at the staff tip, facing where the spell goes,
  // spins, and burns out as the spell leaves it
  tipSeal(o, dir, size = 0.9, life = 0.45, layers = 1) {
    const Z = new THREE.Vector3(0, 0, 1), d = dir.clone().normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(Z, d);
    const rings = [];
    for (let i = 0; i < layers; i++) {
      const m = circleMesh(circleTexture(41 + i * 7, 512), size * (1 - i * 0.28), new THREE.Color(3.2, 0.7 - i * 0.1, 0.32));
      m.position.copy(o).addScaledVector(d, 0.25 + i * 0.32); m.quaternion.copy(q); m.material.opacity = 0;
      this.scene.add(m); rings.push(m);
    }
    let t = 0;
    this.effects.push({ update: (dt) => {
      t += dt;
      rings.forEach((m, i) => {
        const open = Math.min(1, Math.max(0, (t - i * 0.04) / 0.08));
        m.scale.setScalar(Math.max(0.001, 0.5 + 0.5 * (1 - (1 - open) ** 3)));
        m.rotateZ(dt * (i % 2 ? -5 : 6));
        m.material.opacity = open * Math.max(0, 1 - Math.max(0, t - life * 0.5) / (life * 0.5));
      });
      if (t >= life) { for (const m of rings) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); } return false; }
      return true;
    } });
  },

  rayCharge(getTip, getDir, dur) {
    const circles = [0, 1, 2].map((i) => {
      const m = circleMesh(circleTexture(41 + i * 5, 512), 0.9 + i * 0.55, new THREE.Color(3.2, 0.6 - i * 0.08, 0.3));
      m.rotation.set(0, 0, 0); m.material.opacity = 0; this.scene.add(m);
      return m;
    });
    let t = 0;
    const tip = new THREE.Vector3(), dir = new THREE.Vector3(), q = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);
    this.effects.push({ update: (dt) => {
      t += dt;
      getTip(tip); dir.copy(getDir());
      const k = Math.min(1, t / dur);
      q.setFromUnitVectors(Z, dir);
      circles.forEach((m, i) => {
        m.position.copy(tip).addScaledVector(dir, 0.45 + i * 0.6);
        m.quaternion.copy(q); m.rotateZ(t * (i % 2 ? -3 : 4) * (1 + k * 2));
        const s = Math.min(1, Math.max(0, (t - i * 0.18) / 0.3)) * (1 + 0.05 * Math.sin(t * 20));
        m.scale.setScalar(Math.max(0.001, s * (0.6 + 0.6 * k)));
        m.material.opacity = Math.min(1, s) * (0.7 + 0.3 * Math.sin(t * 15 + i));
      });
      for (let i = 0; i < 4 + k * 10; i++) {
        const a = R() * 6.283, rr = 1.2 + R() * 1.4;
        const p = new THREE.Vector3(Math.cos(a) * rr, Math.sin(a) * rr, 0).applyQuaternion(q).add(tip).addScaledVector(dir, 0.6);
        const v = tip.clone().addScaledVector(dir, 0.6).sub(p).multiplyScalar(3.5);
        this.fire.emit(p.x, p.y, p.z, v.x, v.y, v.z, 0.28, 0.16 + k * 0.1, 0.04, R() < 0.4 ? GOLD : CRIM, DARKR, 0, 0);
      }
      this.fire.emit(tip.x, tip.y, tip.z, 0, 0, 0, 0.06, 0.5 + k * 1.2, 0.4, [3.6, 1.6, 1.2, 1], CRIM, 0, 0);
      if (t >= dur) { for (const m of circles) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); } return false; }
      return true;
    } });
  },
  rayBeam(o, t) {
    const dir = new THREE.Vector3().subVectors(t, o), L = dir.length(); dir.normalize();
    const geo = new THREE.CylinderGeometry(1, 1, 1, 18, 1, true); geo.translate(0, 0.5, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const mk = (col, op) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide })); m.position.copy(o); m.quaternion.copy(q); m.frustumCulled = false; this.scene.add(m); return m; };
    const core = mk(new THREE.Color(3.6, 2.4, 2.0), 1), mid = mk(new THREE.Color(3.0, 0.5, 0.35), 0.8), outer = mk(new THREE.Color(1.6, 0.15, 0.1), 0.35);
    this.explosion(t, 3.2, 1.4); this.sparkBurst(t, 3.2);
    this.ring(o, 2.2, 0.3, new THREE.Color(3, 0.6, 0.4));
    this.light(o, 40, 12, 0.4, 0xff4050); this.light(t, 60, 14, 0.5, 0xff6040);
    let tt = 0;
    const life = 0.6;
    this.effects.push({ update: (dt) => {
      tt += dt;
      const k = Math.max(0, 1 - tt / life), grow = Math.min(1, tt / 0.06), pulse = 1 + Math.sin(tt * 60) * 0.08;
      core.scale.set(0.16 * k * pulse + 0.01, L * grow, 0.16 * k * pulse + 0.01);
      mid.scale.set(0.42 * k * pulse + 0.01, L * grow, 0.42 * k * pulse + 0.01);
      outer.scale.set(0.9 * k + 0.01, L * grow, 0.9 * k + 0.01);
      core.material.opacity = k; mid.material.opacity = 0.8 * k; outer.material.opacity = 0.35 * k;
      for (let i = 0; i < 18 * k; i++) {
        const u = R() * L * grow;
        const p = o.clone().addScaledVector(dir, u);
        this.fire.emit(p.x + (R() - 0.5) * 0.5, p.y + (R() - 0.5) * 0.5, p.z + (R() - 0.5) * 0.5, dir.x * 12 + (R() - 0.5) * 2, dir.y * 12 + (R() - 0.5) * 2 + 0.5, dir.z * 12 + (R() - 0.5) * 2, 0.25, 0.5, 0.1, R() < 0.35 ? GOLD : CRIM, DARKR, 2, 0);
      }
      if (tt > life) { for (const m of [core, mid, outer]) { this.scene.remove(m); m.material.dispose(); } geo.dispose(); return false; }
      return true;
    } });
    this.shake(0.35);
  },

  // V — the afterimage left behind: a burning crimson silhouette that flickers, then detonates
  blinkEcho(p, delay, onBoom) {
    let t = 0;
    this.effects.push({ update: (dt) => {
      t += dt;
      const k = t / delay;
      for (let i = 0; i < 10 + k * 14; i++) {
        // rough body volume: legs, torso, head
        const h = R() * 1.75, w = h > 1.45 ? 0.13 : h > 0.85 ? 0.24 : 0.17;
        const a = R() * 6.283;
        this.fire.emit(p.x + Math.cos(a) * w, p.y + h, p.z + Math.sin(a) * w, 0, 0.25 + R() * 0.3, 0, 0.18 + R() * 0.12, 0.22 + k * 0.1, 0.05, R() < 0.3 + k * 0.4 ? GOLD : CRIM, DARKR, 1, 0.3);
      }
      if (R() < 0.3) this.light(new THREE.Vector3(p.x, p.y + 1, p.z), 6 + k * 10, 6, 0.1, 0xff3040);
      if (t >= delay) {
        const c = new THREE.Vector3(p.x, p.y + 0.8, p.z);
        this.explosion(c, 3.2, 1.1);
        this.sparkBurst(c, 3.2);
        if (onBoom) onBoom(c);
        return false;
      }
      return true;
    } });
  },
});

export { Fx };
