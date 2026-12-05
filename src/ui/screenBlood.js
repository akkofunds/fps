// Blood on the lens: when you get hurt (or a kill happens right in front of you), blood spatters
// over the screen, runs down it in streams and slowly fades. Splats are painted once into their own
// small canvases (a lumpy pool with a scalloped rim, a crown of tapered spines throwing satellite
// drops, a fine mist fanned the way the blood flew, wet glints, a touch of lens blur); the runs are
// drawn live as they creep down.

const R = Math.random;

function paintSplat(size, power, dirA) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const cx = size / 2, cy = size / 2, Rr = size * (0.075 + 0.025 * power);
  const lim = size * 0.47;
  const fillDot = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill(); };
  const fillEll = (x, y, rx, ry, a) => { g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, 6.283); g.fill(); };
  g.fillStyle = '#000';
  // the pool: many overlapping lumps, pulled a little along the throw
  const sx = Math.cos(dirA) * Rr * 0.25, sy = Math.sin(dirA) * Rr * 0.25;
  const lumps = 9 + ((R() * 6) | 0);
  for (let i = 0; i < lumps; i++) {
    const a = R() * 6.283, d = Math.sqrt(R()) * Rr * 0.55, k = R();
    fillDot(cx + Math.cos(a) * d + sx * k, cy + Math.sin(a) * d + sy * k, Rr * (0.3 + R() * 0.35));
  }
  // a scalloped rim: small bulges round the edge so it never reads as a disc
  const sc = 10 + ((R() * 8) | 0);
  for (let i = 0; i < sc; i++) {
    const a = R() * 6.283, d = Rr * (0.62 + R() * 0.3);
    fillDot(cx + Math.cos(a) * d, cy + Math.sin(a) * d, Rr * (0.08 + R() * 0.12));
  }
  // the crown: straight tapered spines out of the rim, long downstream and stubby upstream;
  // most throw a satellite drop just past the tip
  const spines = 16 + ((R() * 14) | 0);
  for (let i = 0; i < spines; i++) {
    const a = R() < 0.6 ? dirA + (R() - 0.5) * 2.2 : R() * 6.283;
    const down = 0.5 + 0.5 * Math.cos(a - dirA);
    const r0 = Rr * (0.55 + R() * 0.25);
    const len = Rr * (0.15 + R() * 0.45 + down * down * R() * 1.9) * (0.8 + power * 0.25);
    const w = Rr * (0.05 + R() * 0.09);
    const ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
    const bx = cx + ux * r0, by = cy + uy * r0, tx = cx + ux * (r0 + len), ty = cy + uy * (r0 + len);
    if (Math.hypot(tx - cx, ty - cy) > lim) continue;
    g.beginPath();
    g.moveTo(bx + px * w, by + py * w);
    g.quadraticCurveTo(bx + ux * len * 0.55 + px * w * 0.35, by + uy * len * 0.55 + py * w * 0.35, tx, ty);
    g.quadraticCurveTo(bx + ux * len * 0.55 - px * w * 0.35, by + uy * len * 0.55 - py * w * 0.35, bx - px * w, by - py * w);
    g.closePath(); g.fill();
    if (R() < 0.6) {
      const dd = r0 + len + w * (1.2 + R() * 2.5), rr = w * (0.5 + R() * 0.7);
      if (dd + rr < lim) fillEll(cx + ux * dd, cy + uy * dd, rr * (1 + down * 0.8), rr, a);
    }
  }
  // the mist: fine droplets fanned along the throw, sizes on a power law, the farther ones stretched
  const n = 70 + ((power * 110) | 0);
  for (let i = 0; i < n; i++) {
    const a = dirA + (R() - 0.5) * (R() < 0.72 ? 1.7 : 6.2);
    const d = Rr * (0.9 + Math.pow(R(), 0.75) * 3.8);
    const r = Rr * (0.015 + Math.pow(R(), 3) * 0.13) * (1.15 - 0.45 * d / (Rr * 4.7));
    if (d + r * 3 > lim) continue;
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
    const st = 1 + Math.max(0, d / Rr - 1.4) * 0.45 * R();
    fillEll(x, y, Math.max(0.6, r * st), Math.max(0.6, r), a);
  }
  // colour: near black where thick, a backlit crimson where it thins
  g.globalCompositeOperation = 'source-in';
  const grad = g.createRadialGradient(cx, cy, 0, cx, cy, size * 0.5);
  grad.addColorStop(0, 'rgba(34,0,2,0.95)');
  grad.addColorStop(0.16, 'rgba(56,1,3,0.93)');
  grad.addColorStop(0.32, 'rgba(96,4,6,0.88)');
  grad.addColorStop(0.6, 'rgba(128,9,10,0.84)');
  grad.addColorStop(1, 'rgba(150,14,13,0.8)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  // wet glints on the pool
  g.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 3; i++) {
    g.strokeStyle = `rgba(255,200,190,${0.12 + R() * 0.16})`;
    g.lineWidth = Math.max(1, Rr * (0.04 + R() * 0.04));
    g.beginPath();
    g.arc(cx + (R() - 0.6) * Rr * 0.5, cy + (R() - 0.6) * Rr * 0.5, Rr * (0.15 + R() * 0.3), 3.5 + R() * 0.4, 4.4 + R() * 0.5);
    g.stroke();
  }
  // a touch of lens blur: it sits on the glass, out of focus
  const o = document.createElement('canvas');
  o.width = o.height = size;
  const og = o.getContext('2d');
  og.filter = `blur(${Math.max(0.5, size / 420).toFixed(2)}px)`;
  og.drawImage(c, 0, 0);
  return { c: o, Rr };
}

export class ScreenBlood {
  constructor(parent) {
    this.cv = document.createElement('canvas');
    this.cv.id = 'screenBlood';
    Object.assign(this.cv.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', opacity: '1' });
    parent.insertBefore(this.cv, parent.firstChild);
    this.g = this.cv.getContext('2d');
    this.splats = [];
    this.on = true;
    this._resize();
    addEventListener('resize', () => this._resize());
  }
  _resize() {
    const k = Math.min(1, 1400 / Math.max(innerWidth, innerHeight));
    this.cv.width = Math.round(innerWidth * k); this.cv.height = Math.round(innerHeight * k);
    this.k = k;
  }
  // amount: damage taken; side: screen-space angle the blood should come from (rad), or null
  hit(amount, side = null) {
    if (!this.on) return;
    const W = this.cv.width, H = this.cv.height;
    const n = Math.min(3, 1 + Math.floor(amount / 18));
    for (let i = 0; i < n; i++) {
      const power = Math.min(1.6, 0.4 + amount / 40) * (0.7 + R() * 0.5);
      // mostly near the edges and corners (the middle stays readable), biased toward the attacker
      let ex, ey;
      if (side !== null && R() < 0.7) {
        const a = side + (R() - 0.5) * 1.1;
        ex = W / 2 + Math.cos(a) * W * (0.3 + R() * 0.18); ey = H / 2 - Math.sin(a) * H * (0.28 + R() * 0.2);
      } else {
        const e = (R() * 4) | 0, u = R();
        ex = e === 0 ? W * (0.03 + R() * 0.15) : e === 1 ? W * (0.82 + R() * 0.15) : W * u;
        ey = e === 2 ? H * (0.03 + R() * 0.18) : e === 3 ? H * (0.78 + R() * 0.18) : H * u;
      }
      this._add(ex, ey, power, Math.atan2(ey - H / 2, ex - W / 2));
    }
  }
  // a spatter on the glass from blood thrown at the camera (a heavy blow or a kill right in front of
  // you). sx, sy: where the wound is on screen (0..1, y down), if known: the blood lands beside it,
  // pushed out toward the edge so the target stays readable, and sprays on outward
  splash(power = 0.6, sx = null, sy = null) {
    if (!this.on) return;
    const W = this.cv.width, H = this.cv.height;
    let x, y, dirA;
    if (sx !== null && sy !== null && sx > -0.2 && sx < 1.2 && sy > -0.2 && sy < 1.2) {
      let dx = sx - 0.5, dy = sy - 0.5;
      const l = Math.hypot(dx, dy);
      if (l < 0.06) { const a = R() * 6.283; dx = Math.cos(a); dy = Math.sin(a) * 0.6; } else { dx /= l; dy /= l; }
      x = W * Math.min(0.9, Math.max(0.1, sx + dx * (0.15 + R() * 0.1)));
      y = H * Math.min(0.75, Math.max(0.1, sy + dy * (0.12 + R() * 0.08)));
      dirA = Math.atan2(dy, dx) + (R() - 0.5) * 0.6;
    } else {
      x = W * (0.12 + R() * 0.76); y = H * (0.1 + R() * 0.45); dirA = R() * 6.283;
    }
    this._add(x, y, power * (0.6 + R() * 0.5), dirA);
  }
  _add(x, y, power, dirA) {
    if (this.splats.length > 14) this.splats.shift();
    const size = Math.round(Math.min(this.cv.height * 0.6, (220 + power * 260) * this.k));
    const s = paintSplat(size, power, dirA);
    const runs = [];
    const nr = (power > 0.6 ? 2 : 1) + ((R() * 2) | 0);
    for (let i = 0; i < nr; i++) runs.push({ x: (R() - 0.5) * s.Rr * 1.1, y0: s.Rr * (0.15 + R() * 0.35), len: 0, max: s.Rr * (2 + R() * 6) * (0.8 + power * 0.5), w: Math.max(1.5, s.Rr * (0.09 + R() * 0.08)), v: s.Rr * (1.2 + R() * 2) });
    this.splats.push({ x, y, s, t: 0, life: 5 + power * 3, runs, rot: (R() - 0.5) * 0.4 });
  }
  clear() { this.splats.length = 0; this.g.clearRect(0, 0, this.cv.width, this.cv.height); }
  update(dt) {
    if (!this.splats.length) { if (this._drawn) { this.g.clearRect(0, 0, this.cv.width, this.cv.height); this._drawn = false; } return; }
    const g = this.g;
    g.clearRect(0, 0, this.cv.width, this.cv.height);
    for (let i = 0; i < this.splats.length; i++) {
      const sp = this.splats[i];
      sp.t += dt;
      if (sp.t > sp.life) { this.splats.splice(i, 1); i--; continue; }
      const a = Math.min(1, sp.t * 30) * Math.min(1, (sp.life - sp.t) / 2.2);
      g.globalAlpha = a;
      const S = sp.s.c.width;
      g.drawImage(sp.s.c, sp.x - S / 2, sp.y - S / 2);
      // the runs creep down the glass, slowing as they thin out
      for (const r of sp.runs) {
        r.len = Math.min(r.max, r.len + r.v * dt * Math.max(0.15, 1 - r.len / r.max));
        const x = sp.x + r.x, y0 = sp.y + r.y0, y1 = y0 + r.len;
        const grd = g.createLinearGradient(0, y0, 0, y1);
        grd.addColorStop(0, 'rgba(55,1,3,0.95)'); grd.addColorStop(1, 'rgba(95,5,7,0.85)');
        g.strokeStyle = grd; g.lineCap = 'round';
        g.lineWidth = r.w * (1 - 0.35 * r.len / r.max);
        g.beginPath(); g.moveTo(x, y0); g.lineTo(x + Math.sin(r.len * 0.03) * 2, y1); g.stroke();
        // the bead at the end of the run
        g.fillStyle = 'rgba(60,1,3,0.95)';
        g.beginPath(); g.arc(x + Math.sin(r.len * 0.03) * 2, y1, r.w * 0.85, 0, 6.283); g.fill();
      }
    }
    g.globalAlpha = 1;
    this._drawn = true;
  }
}
