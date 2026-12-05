import './ui/styles.css';
import './ui/extra.css';
import './ui/theme.css';
import './ui/party.css';
import { SUN_DIR } from './world/sky.js';
import { installOrnaments } from './ui/ornaments.js';
installOrnaments();
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { POST } from './fx/vfx.js';
import { GORE } from './fx/gore.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { TouchControls } from './ui/touch.js';
import { AdminPanel, isAdminRoute, syncAdminPerks } from './ui/admin.js';
import { initAdmin, onAdminChange, isOwner } from './core/adminAccess.js';
import { AdminDirectory } from './network/adminDirectory.js';
import { Input } from './core/input.js';
import { Audio } from './core/audio.js';
import { loadIdentity, saveIdentity, loadSettings, saveSettings, randomTag } from './core/storage.js';
import { PeerManager } from './network/peerManager.js';
import { SessionController } from './game/session.js';
import { Match } from './game/match.js';
import { GameMap, QUALITY } from './world/map.js';
import { loadMageModel } from './character/characterModel.js';
import { MAGE_LIST } from './game/mages.js';
import { LobbyScene } from './ui/lobbyScene.js';
import { Lobby, promptNameDialog } from './ui/lobby.js';
import { Hud } from './ui/hud.js';
import { Chat } from './ui/chat.js';
import { $, show, toast } from './ui/dom.js';

// App shell: one renderer + bloom composer shared by the lobby showcase and matches, one
// Sunvale map instance (static) reused by both, and the lobby ⇄ match state machine.
const KEY_HIST = 'magebreak.history';

// first run: pick a graphics preset from the GPU string
export function gpuName() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
  } catch { return ''; }
}
// integrated GPUs (incl. the small Radeon iGPU inside Ryzen 7000 desktop CPUs, which browsers
// sometimes pick instead of the graphics card)
const IGPU = /intel|iris|uhd|hd graphics|radeon\(tm\) graphics|radeon graphics|vega \d|680m|780m|610m/i;
const isIPad = () => /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function detectQuality() {
  const r = gpuName();
  if (/swiftshader|llvmpipe|software|mali|adreno|powervr/i.test(r) || /Android|iPhone|CrOS/i.test(navigator.userAgent) || isIPad()) return 'low';
  if (IGPU.test(r)) return 'low';
  if (/apple/i.test(r)) return 'medium'; // Apple silicon Macs
  return 'medium'; // dedicated GPUs: medium + dynamic resolution; High/Ultra are opt-in
}

// colour grade (HDR, before tone mapping): gentle saturation/contrast lift + vignette
const GRADE = {
  uniforms: { tDiffuse: { value: null }, uSat: { value: 1.12 }, uContrast: { value: 1.07 }, uVig: { value: 0.32 }, uPulse: { value: 0 },
    uImp: { value: 0 }, uImpInv: { value: 0 }, uImpA: { value: new THREE.Vector3() }, uImpB: { value: new THREE.Vector3(2, 2, 2) },
    uRip: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }, uAspect: { value: 1.78 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uSat, uContrast, uVig, uPulse, uAspect, uImp, uImpInv; uniform vec3 uImpA, uImpB; uniform vec4 uRip[4]; varying vec2 vUv;
    void main(){
      // shockwave ripples: the frame refracts in thin rings racing out of each impact
      vec2 uv = vUv; float glint = 0.0;
      for (int i = 0; i < 4; i++) {
        vec4 r = uRip[i];
        if (r.w <= 0.0) continue;
        vec2 d = (vUv - r.xy) * vec2(uAspect, 1.0);
        float L = length(d);
        float band = exp(-pow((L - r.z) / (0.02 + r.z * 0.22), 2.0));
        uv -= (d / max(L, 1e-4)) * band * r.w * 0.02 / vec2(uAspect, 1.0);
        glint += band * r.w;
      }
      vec4 c = texture2D(tDiffuse, uv);
      c.rgb *= 1.0 + glint * 0.06;
      // impact pulse (heavy blows): a short radial blur out of the centre with a slight colour split
      if (uPulse > 0.002) {
        vec2 d = vUv - 0.5;
        vec3 acc = c.rgb;
        for (int i = 1; i <= 5; i++) acc += texture2D(tDiffuse, uv - d * uPulse * 0.035 * float(i)).rgb;
        c.rgb = acc / 6.0;
        c.r = mix(c.r, texture2D(tDiffuse, uv + d * uPulse * 0.012).r, 0.7);
        c.b = mix(c.b, texture2D(tDiffuse, uv - d * uPulse * 0.012).b, 0.7);
      }
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, uSat);
      c.rgb = (c.rgb - 0.18) * uContrast + 0.18;
      // impact frame: the whole picture snaps to two tones (dark silhouettes on light), then inverts
      if (uImp > 0.0) {
        // luminance of a slightly blurred frame, so grass and leaves fall into clean shapes, not noise
        vec3 lw = vec3(0.2126, 0.7152, 0.0722);
        float L = dot(max(c.rgb, 0.0), lw) * 0.2;
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.785398;
          L += dot(max(texture2D(tDiffuse, uv + vec2(cos(a), sin(a) * uAspect) * 0.009).rgb, 0.0), lw) * 0.1;
        }
        float tt = smoothstep(0.33, 0.47, L / (L + 0.45));
        tt = mix(tt, 1.0 - tt, uImpInv);
        c.rgb = mix(c.rgb, mix(uImpA, uImpB, tt), uImp);
      }
      vec2 v = vUv - 0.5;
      c.rgb *= 1.0 - uVig * smoothstep(0.35, 0.85, length(v * vec2(1.1, 1.0)));
      gl_FragColor = vec4(max(c.rgb, 0.0), c.a);
    }`,
};

// Crepuscular rays: march from each pixel toward the sun's screen position, gathering only the
// bright sky; trees, cliffs and spires in front of the sun cut the beams into shafts.
const RAYS = {
  uniforms: { tDiffuse: { value: null }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uK: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec2 uSun; uniform float uK; varying vec2 vUv;
    void main(){
      vec4 base = texture2D(tDiffuse, vUv);
      if (uK <= 0.001) { gl_FragColor = base; return; }
      vec2 d = (uSun - vUv) * (0.92 / 24.0);
      vec2 uv = vUv; float dec = 1.0; vec3 acc = vec3(0.0);
      for (int i = 0; i < 24; i++) {
        uv += d;
        vec3 s = texture2D(tDiffuse, clamp(uv, 0.0, 1.0)).rgb;
        float l = max(dot(s, vec3(0.2126, 0.7152, 0.0722)) - 0.9, 0.0);
        acc += s * l * dec; dec *= 0.93;
      }
      float near = smoothstep(0.95, 0.0, length((vUv - uSun) * vec2(1.6, 1.0)));
      gl_FragColor = vec4(base.rgb + acc * uK * near * vec3(1.0, 0.82, 0.62) * 0.035, base.a);
    }`,
};

class App {
  constructor() {
    this.canvas = $('game');
    this.settings = loadSettings();
    GORE.on = this.settings.gore !== false;
    if (!QUALITY[this.settings.quality]) this.settings.quality = detectQuality();
    const Q = QUALITY[this.settings.quality];
    // low (Chromebooks): no MSAA on the default framebuffer — it's a big fill-rate cost on iGPUs
    // always anti-aliased: jagged edges read as "pixelated"; MSAA is nearly free on mobile GPUs
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    this.dynScale = 1; this._perf = { t: 0, n: 0, good: 0, cool: 0 };
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = Q.shadows;
    this.renderer.shadowMap.type = this.settings.quality === 'medium' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    // the sun's shadow map is re-rendered every other frame (half the shadow cost, invisible at 60 FPS)
    this.renderer.shadowMap.autoUpdate = false;
    this._frame = 0;
    this.gpu = gpuName();
    this.width = 1; this.height = 1; this.aspect = 1;
    this.input = new Input(this.canvas);
    this.chat = new Chat(this.input);
    this.hud = new Hud(this);
    this.match = null;
    this.paused = false;
    this.lobbyScene = new LobbyScene(this);
    this.touch = new TouchControls(this);
    this.admin = new AdminPanel(this);
    document.body.classList.toggle('touch', this.input.mode === 'touch');
    this.input.on('mode', (m) => { document.body.classList.toggle('touch', m === 'touch'); this.touch.setActive(!!this.match && m === 'touch' && !this.paused); });
    window.addEventListener('resize', () => this.resize());
    this.resize();
    const unlock = () => { Audio.init(); Audio.setVolume(this.settings.volume); Audio.resume(); };
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
    this._bindMatchUi();
    // the GPU dropped the WebGL context (driver reset, memory pressure after long sessions): the
    // screen would stay blank, so reload cleanly instead
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); toast('Graphics reset by the browser — reloading…', 3000); setTimeout(() => location.reload(), 1500); });
    this.lastT = performance.now() / 1000;
    this._loop = (t) => this.loop(t);
    this.boot();
  }

  progress(p, text) { $('loadFill').style.width = `${Math.round(p * 100)}%`; if (text) $('loadText').textContent = text; }

  async boot() {
    this.progress(0.1, 'Growing the meadow…');
    await new Promise((r) => setTimeout(r, 30));
    this.map = new GameMap(this.settings.quality);
    this._setupComposer();
    // re-apply what the auto-tuner learned last time on this device
    // plus the player's chosen optimization level (trims effects, never resolution)
    const tiers = (this.settings.autoTier || 0) + ({ off: 0, balanced: 2, max: 5 }[this.settings.perfMode] || 0);
    for (let i = 0; i < tiers; i++) this._degrade(true);
    if (IGPU.test(this.gpu) && !/Mac/.test(navigator.platform) && !isIPad()) setTimeout(() => toast('Your browser is using integrated graphics. For much smoother play, set your browser to use your graphics card (Windows: Settings → Display → Graphics → your browser → High performance).', 9000), 4000);
    this.progress(0.55, 'Summoning Pyro…');
    // each model on its own: one that fails (and keeps failing after a retry) only affects that
    // character, who then shows with a stand-in model; name it so the cause can be tracked down
    const res = await Promise.allSettled(MAGE_LIST.map((m) => loadMageModel(m.model)));
    res.forEach((r, i) => { if (r.status === 'rejected') { console.error('model', MAGE_LIST[i].model, r.reason); toast(`Couldn't load ${MAGE_LIST[i].name} (${(r.reason && (r.reason.message || r.reason.type)) || 'network error'}). Using a stand-in model.`, 7000); } });
    await this.lobbyScene.init(this.map);
    this.progress(0.85, 'Lighting the braziers…');
    // warm up shaders so the first frames don't hitch
    this.renderer.compile(this.map.scene, this.lobbyScene.camera);
    this.progress(1, '');
    show('loading', false);
    requestAnimationFrame(this._loop);
    let id = loadIdentity();
    if (!id) id = await promptNameDialog();
    this.pm = new PeerManager(id);
    this.pm.on('idTaken', () => {
      const nid = { name: this.pm.identity.name, tag: randomTag() };
      saveIdentity(nid); this.pm.identity = nid;
      toast(`Tag already in use — you are now ${nid.name}#${nid.tag}`);
      this.pm.start();
      this.lobby.renderSocial(); this.lobby.renderParty();
    });
    this.session = new SessionController(this);
    this.session.on('start', (opts) => this.startMatch(opts));
    this.session.on('queue', (q) => { if (this.match && this.match.cfg.queue) this.hud.queueState(this.match.mode.quickplay ? null : q); });
    this.lobby = new Lobby(this);
    this.chat.setContext('lobby', (text) => this.pm.chat(text));
    this.lobby.show(true);
    this.pm.start();
    this.chat.system(`Welcome, ${id.name}#${id.tag}. Share your tag so friends can invite you.`);
    // admin lives inside the normal client: /admin opens the access check
    if (isAdminRoute()) this.admin.open();
    syncAdminPerks();
    if (isOwner()) this.lobby.showAdminBadge(() => this.admin.open());
    // admin list: verify the cached signed list, then keep it in sync with other players
    onAdminChange(() => {
      syncAdminPerks();
      this.lobby.refreshAccess();
      this.lobby.renderMotd();
      if (isOwner()) this.lobby.showAdminBadge(() => this.admin.open()); else this.lobby.hideAdminBadge();
    });
    initAdmin().then(() => { this.adminDir = new AdminDirectory(this.pm); this.adminDir.start(); });
    this._fps = { t: 0, n: 0 };
  }

  _setupComposer() {
    const Q = QUALITY[this.settings.quality];
    this.composer = null;
    if (!Q.bloom) return;
    const r = this.renderer;
    // MSAA in the HDR target keeps grass blades and silhouettes clean
    const target = new THREE.WebGLRenderTarget(this.width, this.height, { type: THREE.HalfFloatType, samples: Q.msaa || 0 });
    this.composer = new EffectComposer(r, target);
    this.renderPass = new RenderPass(this.map.scene, this.lobbyScene.camera);
    this.composer.addPass(this.renderPass);
    this.gtao = null;
    if (Q.ao) {
      this.gtao = new GTAOPass(this.map.scene, this.lobbyScene.camera, this.width, this.height);
      this.gtao.output = GTAOPass.OUTPUT.Default;
      this.gtao.blendIntensity = 0.85;
      this.gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.5, scale: 1.2, samples: 12 });
      this.composer.addPass(this.gtao);
    }
    // bloom is a wide blur: at quarter resolution it looks the same and costs ~1/4 of the fill
    this.bloomDiv = this.settings.quality === 'ultra' ? 2 : 4;
    if (this.settings.quality !== 'medium') { this.rays = new ShaderPass(RAYS); this.composer.addPass(this.rays); }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(this.width / this.bloomDiv, this.height / this.bloomDiv), 0.55, 0.5, 0.9);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GRADE);
    this.composer.addPass(this.grade);
    POST.ripple = (p, r, k, cam) => this.ripple(p, r, k, cam);
    POST.impact = (o) => this.impactFrame(o);
    this.composer.addPass(new OutputPass());
    this.composer.setPixelRatio(r.getPixelRatio());
    this.composer.setSize(this.width, this.height);
  }

  // a shockwave ring through the frame at a world point (Medium and up; up to 4 at once)
  ripple(p, worldRadius, strength, cam) {
    if (!this.grade) return;
    const a = (this._rp || (this._rp = new THREE.Vector3())).copy(p).project(cam);
    if (a.z > 1 || Math.abs(a.x) > 1.3 || Math.abs(a.y) > 1.3) return;
    const right = (this._rr || (this._rr = new THREE.Vector3())).set(1, 0, 0).applyQuaternion(cam.quaternion);
    const b = (this._rb || (this._rb = new THREE.Vector3())).copy(p).addScaledVector(right, worldRadius).project(cam);
    const R = Math.min(0.6, Math.abs(b.x - a.x) * 0.5 * (this.width / Math.max(1, this.height)));
    this._rips = this._rips || [];
    if (this._rips.length >= 4) this._rips.shift();
    this._rips.push({ x: a.x * 0.5 + 0.5, y: a.y * 0.5 + 0.5, R, k: strength, t: 0, life: 0.32 });
  }

  // a heavy blow: the frame blurs out of the centre for an instant (Medium and up)
  impactPulse(k = 1) { this.pulse = Math.min(1.2, Math.max(this.pulse || 0, k)); }

  // an anime impact frame: ~2 frames of hard two-tone, then the same inverted (Medium and up; can be
  // turned off in settings). Never more than one burst per half second, so it can't strobe.
  impactFrame(o = {}) {
    if (!this.grade || this.settings.flashes === false) return;
    const now = performance.now();
    if (this._impUntil && now < this._impUntil + 500) return;
    const dur = Math.min(0.12, o.dur || 0.09);
    this._imp = { t: 0, dur, a: o.a || [0, 0, 0], b: o.b || [2, 2, 2], inv: o.inv !== false };
    this._impUntil = now + dur * 1000;
  }

  renderScene(scene, camera) {
    if (this.renderer.shadowMap.enabled && (this._frame++ & 1) === 0) this.renderer.shadowMap.needsUpdate = true;
    if (this.composer && !this.noPost) {
      this.renderPass.scene = scene; this.renderPass.camera = camera;
      if (this.rays) {
        // sun on screen? (rays fade out as it leaves the frame or goes behind you)
        const sp = this._sunP || (this._sunP = new THREE.Vector3());
        sp.copy(SUN_DIR).multiplyScalar(1000).add(camera.position).project(camera);
        const fwd = camera.getWorldDirection(this._sunD || (this._sunD = new THREE.Vector3())).dot(SUN_DIR);
        const on = scene === this.map.scene && !(this.match && this.match.chessWorld && this.match.chessWorld.on) && !(this.match && this.match.voidFx && this.match.voidFx.inside);
        this.rays.uniforms.uSun.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
        this.rays.uniforms.uK.value = on && fwd > 0 ? Math.min(1, fwd * 2) * (1 - Math.min(1, Math.max(0, Math.max(Math.abs(sp.x), Math.abs(sp.y)) - 1) / 0.6)) : 0;
      }
      if (this.gtao) { this.gtao.scene = scene; this.gtao.camera = camera; }
      if (this._imp && this.grade) {
        // stepped per rendered frame (never more than 1/30 s a frame) so it always shows
        const I = this._imp, U = this.grade.uniforms, now = performance.now();
        I.t += I.last ? Math.min((now - I.last) / 1000, 1 / 30) : 0; I.last = now;
        if (I.t >= I.dur) { this._imp = null; U.uImp.value = 0; }
        else {
          U.uImp.value = 1; U.uImpInv.value = I.inv && I.t >= I.dur * 0.5 ? 1 : 0;
          U.uImpA.value.set(I.a[0], I.a[1], I.a[2]); U.uImpB.value.set(I.b[0], I.b[1], I.b[2]);
        }
      }
      this.composer.render();
    }
    else this.renderer.render(scene, camera);
  }

  async promptName(force) {
    if (this.match) return;
    this.session.cancel();
    const id = await promptNameDialog(force ? this.pm.identity.name : '');
    this.pm.leaveParty(true);
    this.pm.identity = id;
    this.pm.start();
    this.lobby.renderSocial(); this.lobby.renderParty();
    toast(`You are now ${id.name}#${id.tag}`);
  }

  saveSettings() { saveSettings(this.settings); }
  applySettings() {
    Audio.setVolume(this.settings.volume);
    GORE.on = this.settings.gore !== false;
    if (this.match) { this.match.cam.baseFov = this.settings.fov; this.match.cam.side = this.settings.shoulder; }
  }

  history() { try { const h = JSON.parse(localStorage.getItem(KEY_HIST) || '[]'); return Array.isArray(h) ? h : []; } catch { return []; } }
  recordMatch(x) { const h = this.history(); h.unshift(x); try { localStorage.setItem(KEY_HIST, JSON.stringify(h.slice(0, 30))); } catch { /* ignore */ } }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.width = w; this.height = h; this.aspect = w / h;
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(w, h, true);
    if (this.composer) { this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h); this.bloom.resolution.set(w / this.bloomDiv, h / this.bloomDiv); }
    this.touch && this.touch.setActive(!!this.match && this.input.mode === 'touch' && !this.paused);
    // keep the 3D mage centred in the visible lobby area (social sidebar may be hidden)
    const soc = document.getElementById('social');
    const panel = soc && getComputedStyle(soc).display !== 'none' && !soc.classList.contains('open') ? soc.offsetWidth : 0;
    this.lobbyScene.resize(w, h, panel);
    if (this.match) this.match.resize(w, h);
  }

  _bindMatchUi() {
    const input = this.input;
    input.on('lock', (locked) => {
      if (!this.match || input.mode === 'touch') return;
      if (locked) { if (this.paused) this.pause(false); return; }
      if (!this.chat.isOpen && !this.match.ended) this.pause(true);
    });
    input.on('shiftlock', () => { if (this.match && !this.paused) this.match.toggleShiftLock(); });
    input.on('escape', () => { if (this.match && !input.locked) this.pause(!this.paused); });
    $('btnResume').onclick = () => { this.pause(false); if (input.mode !== 'touch') input.requestLock(); };
    $('btnLeave').onclick = () => this.leaveMatch();
    $('btnPauseSettings').onclick = () => this.lobby.openSettings();
    $('pause').addEventListener('click', (e) => { if (e.target.id === 'pause') { this.pause(false); if (input.mode !== 'touch') input.requestLock(); } });
  }

  // render resolution: auto follows the device (Retina/4K screens render natively); Ultra
  // supersamples up to 2× — a 1080p screen renders at 4K and downsamples, so nothing looks pixelated
  pixelRatio() {
    const dpr = window.devicePixelRatio || 1;
    const Q = QUALITY[this.settings.quality] || QUALITY.medium;
    const scale = Number(this.settings.renderScale) || 0;
    // never render below one pixel per screen point: that is what looks pixelated
    const floor = Math.min(dpr, 1);
    // base: native resolution up to the preset's cap (manual "Render resolution" overrides it)
    let base = scale > 0 ? scale * dpr : Math.min(dpr, Q.dpr);
    if (this.settings.quality === 'ultra' && !scale) base = Math.max(base, 2);
    base = Math.max(floor, base);
    // dynamic resolution only trims the extra sharpness above that floor (Retina/4K/supersampling)
    return Math.min(3, Math.max(floor, base * this.dynScale));
  }

  // Dynamic resolution scaling. Measures real frame rate over ~0.7 s windows; below 55 FPS the
  // render resolution steps down (to the preset's floor), sustained 59+ FPS steps it back up.
  _dynRes(dt) {
    if (this.settings.dynamicRes === false) return;
    const p = this._perf;
    p.t += dt; p.n++;
    if (p.t < 0.7) return;
    const fps = p.n / p.t; p.t = 0; p.n = 0;
    if (document.hidden) return;
    const Q = QUALITY[this.settings.quality] || QUALITY.medium;
    p.cool = Math.max(0, p.cool - 1);
    let next = this.dynScale;
    // lowest scale that still keeps >= 1 pixel per screen point
    const dpr = window.devicePixelRatio || 1, scale = Number(this.settings.renderScale) || 0;
    const base = Math.max(Math.min(dpr, 1), scale > 0 ? scale * dpr : Math.min(dpr, Q.dpr));
    // never below one pixel per screen point (that is what looks pixelated): a struggling 1× screen
    // keeps native resolution and the auto-tuner turns features off instead
    const minScale = Math.min(1, Math.min(dpr, 1) / base);
    if (fps < 55 && this.dynScale > minScale + 0.005) { next = Math.max(minScale, this.dynScale * (fps < 40 ? 0.8 : 0.9)); p.good = 0; p.cool = 6; }
    else if (fps >= 59) { p.good++; if (p.good >= 4 && p.cool === 0 && this.dynScale < 1) { next = Math.min(1, this.dynScale * 1.06); p.good = 0; } }
    else p.good = 0;
    if (Math.abs(next - this.dynScale) > 0.005) { this.dynScale = next; this.resize(); }
    // still slow at the resolution floor → the auto-tuner switches off the next most expensive
    // feature (remembered for next time on this device)
    if (fps < 50 && this.dynScale <= minScale + 0.01 && !document.hidden) {
      p.slow = (p.slow || 0) + 1;
      if (p.slow >= 3 && this.settings.autoTune !== false) {
        p.slow = 0;
        if (this._degrade()) {
          this.settings.autoTier = (this.settings.autoTier || 0) + 1; this.saveSettings();
          this.dynScale = Math.min(1, this.dynScale * 1.25); this.resize();
          if (!this._tuneHint) { this._tuneHint = true; toast('Auto-tuning graphics for a smoother frame rate…', 3500); }
        }
      }
    } else p.slow = 0;
    this.lastFps = fps;
  }

  // One step down the "what costs the most for the least visual loss" ladder. Returns false when
  // nothing is left to turn off.
  _degrade(silent) {
    const steps = [
      () => { if (this.map.lodScale <= 0.75) return false; this.map.lodScale = 0.72; return true; },
      () => { if (!this.gtao || !this.gtao.enabled) return false; this.gtao.enabled = false; return true; },
      () => { if (this.map.lodScale <= 0.55) return false; this.map.lodScale = 0.52; return true; },
      () => {
        if (!this.renderer.shadowMap.enabled) return false;
        this.renderer.shadowMap.enabled = false; this.map.sun.castShadow = false;
        this.map.scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
        return true;
      },
      () => {
        if (!this.composer || this.noPost) return false;
        this.noPost = true;
        if (this.match) this.match.fx.fire.mat.uniforms.uGain.value = 0.55;
        return true;
      },
      () => { if (this.map.lodScale <= 0.4) return false; this.map.lodScale = 0.38; return true; },
    ];
    for (const f of steps) if (f()) { if (!silent) console.info('auto-tune step'); return true; }
    return false;
  }

  pause(on) {
    this.paused = on;
    show('pause', on);
    this.input.enabled = !!this.match && !on;
    const touch = this.input.mode === 'touch';
    $('pauseHint').textContent = touch ? 'Tap Resume to keep playing.' : 'Click Resume to lock the mouse. Esc releases it.';
    this.touch.setActive(!!this.match && !on && touch);
    if (on) this.input.exitLock();
  }

  async startMatch(opts) {
    if (this.match) { this.match.dispose(); this.match = null; }
    this.lobby.closeModals();
    show('loading', true); this.progress(0.6, 'Entering Sunvale…');
    let m;
    try {
      m = await Match.create(this, opts);
    } catch (err) {
      console.error(err);
      show('loading', false);
      this.session.endMatch();
      toast('Failed to start the match.');
      return;
    }
    show('loading', false);
    this.lobby.show(false);
    this.lobbyScene.setActive(false);
    this.chat.clear();
    this.chat.setContext('match', (text) => m.sendChat(text));
    this.match = m;
    m.resize(this.width, this.height);
    this.session.matchReady(m);
    if (m.cfg.queue && !m.mode.quickplay) {
      this.hud.queueState({ searching: true, start: this.session.queueStart, found: (this.session.humans || []).length || m.players.length, size: m.mode.size });
      $('btnLeave').textContent = 'LEAVE QUEUE';
    } else $('btnLeave').textContent = 'LEAVE MATCH';
    this.input.enabled = true;
    Audio.init(); Audio.resume();
    document.body.classList.add('in-match');
    this.touch.build(m.kit);
    if (this.input.mode === 'touch') {
      this.pause(false);
      try { if (document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); } catch { /* ignore */ }
    } else {
      this.pause(true);
      $('pauseHint').textContent = 'Match ready — click RESUME (or anywhere) to lock the mouse.';
      this.input.requestLock();
    }
    $('btnResume').textContent = 'PLAY';
  }

  leaveMatch(reason, opts = {}) {
    if (!this.match) return;
    this.hud.queueState(null);
    const m = this.match;
    this.match = null;
    m.dispose();
    this.session.endMatch();
    this.input.enabled = false; this.input.exitLock();
    this.paused = false; show('pause', false);
    document.body.classList.remove('in-match');
    this.touch.setActive(false);
    this.hud.exitMatch();
    this.chat.clear();
    this.chat.setContext('lobby', (text) => this.pm.chat(text));
    this.lobbyScene.setActive(true);
    this.lobby.show(true);
    this.lobby.setTab('play');
    $('btnResume').textContent = 'RESUME';
    if (reason) toast(reason, 3500);
    if (opts.requeue) setTimeout(() => { if (!this.match && this.session && !this.session.busy) this.session.startQueue(this.session.mode); }, 600);
  }

  loop(tMs) {
    requestAnimationFrame(this._loop);
    const t = tMs / 1000;
    const dt = Math.min(0.05, Math.max(0.001, t - this.lastT));
    this.lastT = t;
    this._dynRes(dt);
    if (this.grade) {
      this.pulse = Math.max(0, (this.pulse || 0) - dt * 5.5); this.grade.uniforms.uPulse.value = this.pulse * this.pulse;
      const U = this.grade.uniforms; U.uAspect.value = this.width / Math.max(1, this.height);
      const rs = this._rips || [];
      for (let i = 0; i < 4; i++) {
        const r = rs[i], u = U.uRip.value[i];
        if (!r) { u.w = 0; continue; }
        r.t += dt;
        const k = r.t / r.life;
        if (k >= 1) { rs.splice(i, 1); i--; continue; }
        u.set(r.x, r.y, r.R * (1 - Math.pow(1 - k, 2.4)), r.k * (1 - k) * Math.min(1, k * 8));
      }
    }
    if (this.match) {
      this.match.update(dt * (this.match.cfg.mode === 'practice' ? (this.timeScale || 1) : 1)); // owner slow-mo: practice only
      if (this.match) { this.touch.update(this.match); this.match.render(); }
    } else {
      this.lobbyScene.update(dt);
      this.renderScene(this.map.scene, this.lobbyScene.camera);
      if (this.lobby) this.lobby.frame();
    }
    if (this.admin.fpsOn) {
      const f = this._fps || (this._fps = { t: 0, n: 0 });
      f.t += dt; f.n++;
      if (f.t >= 0.5) {
        const i = this.renderer.info.render;
        $('fpsMeter').textContent = `${Math.round(f.n / f.t)} FPS\n${i.calls} calls · ${(i.triangles / 1000).toFixed(0)}k tris\n${this.renderer.domElement.width}×${this.renderer.domElement.height}`;
        f.t = 0; f.n = 0;
      }
    }
  }
}

window.__app = new App();
