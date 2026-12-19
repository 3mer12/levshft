// Virtual cinema: any number of screens (up to 4) placed anywhere in the room.
// Each screen has its own volume, brightness and ambient glow, and is moved/resized by hand:
//  • pinch on the picture and drag → move it (push your hand forward/back → farther/closer)
//  • pinch a corner and drag → resize      • pinch with the second hand while dragging → two-hand resize
import * as THREE from 'three';
import { Panel, C, text, rr } from './ui.js';
import { makeChain, demoTone, audio, sfx } from './audio.js';

const MAX_SCREENS = 4;
const AR = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
export const arNum = (n) => String(n).replace(/[0-9]/g, (d) => AR[d]);
const fmtTime = (s) => { if (!isFinite(s)) return '--:--'; s = Math.max(0, s | 0); return `${(s / 60) | 0}:${String(s % 60).padStart(2, '0')}`; };

// ── demo content (so a screen shows something without any file) ──
class DemoSource {
  constructor(variant) {
    this.v = variant; this.kind = 'demo'; this.name = variant ? 'عرض تجريبي: الأمواج' : 'عرض تجريبي: المدار';
    this.canvas = document.createElement('canvas'); this.canvas.width = 1280; this.canvas.height = 720;
    this.ctx = this.canvas.getContext('2d'); this.t0 = performance.now(); this.paused = false; this.pt = 0;
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    this.aspect = 16 / 9; this.duration = 120; this.tone = null; this.chain = null;
  }
  attach(chain) { this.chain = chain; this.tone = demoTone(chain.gain, this.v ? 196 : 262); }
  get currentTime() { return this.pt; }
  set currentTime(v) { this.pt = v; }
  play() { this.paused = false; if (this.tone) this.tone.out.gain.value = 0.12; }
  pause() { this.paused = true; if (this.tone) this.tone.out.gain.value = 0; }
  draw(dt) {
    if (this.paused) return;
    this.pt = (this.pt + dt) % this.duration;
    // redraw at 30 fps: a full-HD canvas upload every frame is wasted work
    this._acc = (this._acc || 0) + dt; if (this._acc < 1 / 30) return; this._acc = 0;
    const c = this.ctx, t = this.pt, W = 1280, H = 720;
    const g = c.createLinearGradient(0, 0, W, H);
    if (this.v) { g.addColorStop(0, '#04263a'); g.addColorStop(1, '#0a5a6b'); } else { g.addColorStop(0, '#160b33'); g.addColorStop(1, '#3a1466'); }
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    if (this.v) {
      for (let k = 0; k < 7; k++) {
        c.beginPath();
        for (let x = 0; x <= W; x += 16) { const y = H * 0.35 + k * 55 + Math.sin(x * 0.006 + t * (0.8 + k * 0.15) + k) * (30 + k * 6); x ? c.lineTo(x, y) : c.moveTo(x, y); }
        c.strokeStyle = `hsla(${180 + k * 8},80%,${55 + k * 4}%,0.55)`; c.lineWidth = 5; c.stroke();
      }
    } else {
      for (let k = 0; k < 9; k++) {
        const a = t * (0.3 + k * 0.07) + k, r = 80 + k * 32;
        c.beginPath(); c.arc(W / 2 + Math.cos(a) * r * 1.6, H / 2 + Math.sin(a) * r, 10 + k * 2, 0, Math.PI * 2);
        c.fillStyle = `hsl(${260 + k * 12},90%,65%)`; c.fill();
      }
      c.beginPath(); c.arc(W / 2, H / 2, 46 + Math.sin(t * 2) * 6, 0, Math.PI * 2); c.fillStyle = '#29e0c2'; c.fill();
    }
    text(c, 'levshft', W - 60, 80, { size: 64, weight: 700, align: 'right', dir: 'ltr' });
    text(c, this.v ? 'عرض تجريبي · الأمواج' : 'عرض تجريبي · المدار', W - 60, 150, { size: 38, color: '#cfd3ff', align: 'right' });
    text(c, fmtTime(t), 60, H - 60, { size: 34, align: 'left', dir: 'ltr', color: '#cfd3ff' });
    this.tex.needsUpdate = true;
  }
  dispose() { if (this.tone) this.tone.stop(); this.tex.dispose(); }
}

class MediaSource {
  constructor(item) {
    this.item = item; this.kind = item.kind; this.name = item.name; this.aspect = 16 / 9;
    if (item.kind === 'video') {
      const v = this.el = document.createElement('video');
      v.src = item.url; v.loop = true; v.playsInline = true; v.crossOrigin = 'anonymous'; v.setAttribute('playsinline', '');
      v.addEventListener('loadedmetadata', () => { if (v.videoWidth) this.aspect = v.videoWidth / v.videoHeight; });
      this.tex = new THREE.VideoTexture(v); this.tex.generateMipmaps = false; this.tex.minFilter = THREE.LinearFilter;
    } else {
      const img = this.el = new Image();
      this.tex = new THREE.Texture(img);
      img.onload = () => { this.aspect = img.naturalWidth / img.naturalHeight; this.tex.needsUpdate = true; };
      img.src = item.url;
    }
    this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
  }
  attach(chain) {
    if (this.kind !== 'video') return;
    try { this.node = audio().createMediaElementSource(this.el); this.node.connect(chain.gain); } catch (e) { console.warn('media audio', e); }
  }
  get paused() { return this.kind === 'video' ? this.el.paused : true; }
  get currentTime() { return this.kind === 'video' ? this.el.currentTime : 0; }
  set currentTime(v) { if (this.kind === 'video') this.el.currentTime = v; }
  get duration() { return this.kind === 'video' ? this.el.duration : 0; }
  play() { if (this.kind === 'video') this.el.play().catch(() => {}); }
  pause() { if (this.kind === 'video') this.el.pause(); }
  draw() {}
  dispose() { if (this.kind === 'video') { this.el.pause(); this.el.removeAttribute('src'); this.el.load(); } if (this.node) this.node.disconnect(); this.tex.dispose(); }
}

const screenFS = `
uniform sampler2D map; uniform float brightness; uniform float hover; varying vec2 vUv;
void main(){
  vec4 c = texture2D(map, vUv);
  vec3 col = c.rgb * brightness;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

let glowTex = null;
function getGlowTex() {
  if (glowTex) return glowTex;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.45, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); glowTex = new THREE.CanvasTexture(cv); return glowTex;
}

export class Screen {
  constructor(mgr, source, { yaw = 0, pitch = 0.05, dist = 4, width = 3 } = {}) {
    this.mgr = mgr; this.idx = mgr.nextIndex();
    this.yaw = yaw; this.pitch = pitch; this.dist = dist; this.width = width;
    this.volume = 0.8; this.muted = false; this.brightness = 1.0; this.ambient = true;
    this.group = new THREE.Group();
    this.chain = makeChain();
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, brightness: { value: 1 }, hover: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: screenFS, side: THREE.DoubleSide,
    });
    this.display = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.mat);
    this.display.userData.interactive = this; this.display.userData.role = 'surface';
    this.frame = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x15172a, toneMapped: false }));
    this.frame.position.z = -0.01; this.frame.userData.interactive = this; this.frame.userData.role = 'surface';
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: getGlowTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, opacity: 0.0 }));
    this.glow.position.z = -0.05; this.glow.renderOrder = -5;
    this.group.add(this.glow, this.frame, this.display);
    // resize handles on the four corners
    this.corners = [];
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const h = new THREE.Mesh(new THREE.CircleGeometry(1, 24), new THREE.MeshBasicMaterial({ color: 0x29e0c2, transparent: true, opacity: 0.55, toneMapped: false }));
      h.userData.interactive = this; h.userData.role = 'corner'; h.userData.s = [sx, sy]; h.position.z = 0.02;
      this.corners.push(h); this.group.add(h);
    }
    this.controls = this._makeControls();
    this.group.add(this.controls.mesh);
    this.showControls = true; this.hovered = 0; this.drag = null; this._amb = new THREE.Color(0, 0, 0);
    this.ambCanvas = document.createElement('canvas'); this.ambCanvas.width = this.ambCanvas.height = 4;
    this.ambCtx = this.ambCanvas.getContext('2d', { willReadFrequently: true }); this._ambT = 0;
    this.setSource(source);
    this.layout();
  }

  meshes() { return [this.display, this.frame, ...this.corners]; }

  setSource(src) {
    if (this.src) this.src.dispose();
    this.src = src; src.attach(this.chain);
    this.mat.uniforms.map.value = src.tex;
    this.applyAudio();
    src.play();
    this.controls.dirty = true;
  }

  applyAudio() { this.chain.gain.gain.setTargetAtTime(this.muted ? 0 : this.volume, audio().currentTime, 0.03); }

  get aspect() { return this.src ? this.src.aspect : 16 / 9; }

  layout() {
    const p = new THREE.Vector3(Math.sin(-this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)).multiplyScalar(this.dist);
    this.group.position.copy(p);
    this.group.lookAt(0, 0, 0);
    const w = this.width, h = w / this.aspect;
    this.display.scale.set(w, h, 1);
    const b = Math.max(0.03, w * 0.012);
    this.frame.scale.set(w + b * 2, h + b * 2, 1);
    this.glow.scale.set(w * 1.9, h * 2.2, 1);
    const cr = Math.max(0.06, this.dist * 0.018);
    for (const c of this.corners) { c.scale.setScalar(cr); c.position.set(c.userData.s[0] * (w / 2 + b), c.userData.s[1] * (h / 2 + b), 0.02); }
    // controls keep a constant angular size, just under the picture
    const cw = this.dist * 0.34;
    this.controls.mesh.scale.setScalar(cw / this.controls.width);
    this.controls.mesh.position.set(0, -h / 2 - b - (cw * 320 / 1400) / 2 - 0.04 * this.dist / 4, 0.03);
    this.chain.setPos(this.group.position);
  }

  _makeControls() {
    const s = this;
    const p = new Panel({ w: 1400, h: 320, width: 1.4, onDraw: (ctx) => {
      text(ctx, `شاشة ${arNum(s.idx)}`, 1370, 40, { size: 26, weight: 700, color: C.acc2, align: 'right' });
      text(ctx, s.src ? s.src.name : '', 1220, 40, { size: 24, color: C.muted, align: 'right' });
      const d = s.src && s.src.duration, ct = s.src ? s.src.currentTime : 0;
      text(ctx, `${fmtTime(ct)} / ${fmtTime(d)}`, 30, 40, { size: 24, color: C.muted, align: 'left', dir: 'ltr' });
    } });
    // row 1 (right → left): play, back 10, fwd 10, seek
    p.button('play', 1270, 70, 110, 90, '', () => { s.togglePlay(); }, { icon: '❚❚', iconSize: 40 });
    p.button('back', 1150, 70, 105, 90, '', () => { if (s.src) s.src.currentTime = Math.max(0, s.src.currentTime - 10); }, { icon: '«10', iconSize: 30 });
    p.button('fwd', 1030, 70, 105, 90, '', () => { if (s.src) s.src.currentTime = s.src.currentTime + 10; }, { icon: '10»', iconSize: 30 });
    p.slider('seek', 20, 70, 990, 90, '', 0, (v) => { if (s.src && isFinite(s.src.duration) && s.src.duration > 0) s.src.currentTime = v * s.src.duration; }, { rtl: false, color: C.acc });
    // row 2: volume, mute, brightness, ambient, source, closer/farther, close
    p.slider('vol', 1010, 180, 370, 120, 'الصوت', s.volume, (v) => { s.volume = v; s.muted = false; p.set('mute', { icon: '🔊' }); s.applyAudio(); });
    p.button('mute', 920, 195, 80, 90, '', () => { s.muted = !s.muted; p.set('mute', { icon: s.muted ? '🔇' : '🔊', on: s.muted }); s.applyAudio(); }, { icon: '🔊', iconSize: 38 });
    p.slider('bri', 540, 180, 360, 120, 'الإضاءة', s.brightness, (v) => { s.brightness = v; }, { min: 0.2, max: 1.6, color: '#ffd166', fmt: (v) => Math.round(v * 100) + '٪' });
    p.button('amb', 430, 195, 100, 90, 'محيطية', () => { s.ambient = !s.ambient; p.set('amb', { on: s.ambient }); }, { icon: '✺', iconSize: 30, size: 19, on: true });
    p.button('src', 320, 195, 100, 90, 'المصدر', () => s.mgr.openPicker(s), { icon: '▤', iconSize: 30, size: 19 });
    p.button('near', 215, 195, 95, 90, 'أقرب', () => { s.dist = Math.max(1.2, s.dist * 0.8); s.layout(); }, { icon: '＋', iconSize: 30, size: 19 });
    p.button('far', 110, 195, 95, 90, 'أبعد', () => { s.dist = Math.min(25, s.dist * 1.25); s.layout(); }, { icon: '－', iconSize: 30, size: 19 });
    p.button('close', 20, 195, 80, 90, 'إغلاق', () => s.mgr.remove(s), { icon: '✕', iconSize: 30, size: 19, color: C.danger });
    return p;
  }

  togglePlay() { if (!this.src) return; if (this.src.paused) this.src.play(); else this.src.pause(); this.controls.dirty = true; }

  // ── pointer handling (called by input.js) ──
  hitTest(h) { return h.object !== this.frame || true; }

  _dirAngles(dir) { return { yaw: Math.atan2(-dir.x, -dir.z), pitch: Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)) }; }

  onPointer(type, hit, p) {
    if (type === 'hover') { this.hovered = performance.now(); return true; }
    if (type === 'leave') return false;
    if (type === 'down') {
      const role = hit.object.userData.role;
      const a = this._dirAngles(p.dir);
      this.drag = { role, p, t: performance.now(), a0: a, yaw0: this.yaw, pitch0: this.pitch, dist0: this.dist, size0: p.extra.size || 0, w0: this.width, moved: 0 };
      sfx('click');
      return true;
    }
    if (type === 'move' && this.drag && this.drag.p === p) {
      const d = this.drag;
      if (d.role === 'surface') {
        const a = this._dirAngles(p.dir);
        let dy = a.yaw - d.a0.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.yaw = d.yaw0 + dy; this.pitch = THREE.MathUtils.clamp(d.pitch0 + (a.pitch - d.a0.pitch), -1.2, 1.3);
        d.moved = Math.max(d.moved, Math.abs(dy) + Math.abs(a.pitch - d.a0.pitch));
        // hands: pushing the hand away makes it look smaller → send the screen farther
        if (p.id !== 'gaze' && d.size0 && p.extra.size && !this.two) {
          const r = d.size0 / p.extra.size;
          if (Math.abs(r - 1) > 0.06) this.dist = THREE.MathUtils.clamp(d.dist0 * Math.pow(r, 1.6), 1.2, 25);
        }
        this.layout();
      } else if (d.role === 'corner') {
        // intersect the pointer ray with the screen plane and size to the reached corner
        const n = new THREE.Vector3(0, 0, 1).applyQuaternion(this.group.quaternion);
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, this.group.position);
        const pt = new THREE.Ray(p.origin, p.dir).intersectPlane(plane, new THREE.Vector3());
        if (pt) {
          const local = this.group.worldToLocal(pt.clone());
          const half = Math.max(Math.abs(local.x), Math.abs(local.y) * this.aspect);
          this.width = THREE.MathUtils.clamp(half * 2, 0.4, 30); this.layout();
        }
      }
      return true;
    }
    if (type === 'up') {
      const d = this.drag; this.drag = null;
      if (d && d.role === 'surface' && d.moved < 0.03 && performance.now() - d.t < 450) { this.showControls = !this.showControls; }
      return true;
    }
    return false;
  }

  // second hand pinches while the first one holds the screen → two-hand resize
  onSecondPointer(type, p2, p1) {
    if (type === 'down') {
      if (!this.drag || this.drag.p.id === 'gaze') return false;
      this.two = { p2, ang0: this.drag.p.dir.angleTo(p2.dir) || 0.05, w0: this.width };
      return true;
    }
    if (type === 'move' && this.two && this.drag) {
      const ang = this.drag.p.dir.angleTo(p2.dir);
      this.width = THREE.MathUtils.clamp(this.two.w0 * ang / this.two.ang0, 0.4, 30); this.layout();
      return true;
    }
    if (type === 'up') { this.two = null; return true; }
    return false;
  }

  update(dt) {
    const s = this.src; if (!s) return;
    s.draw(dt);
    this.mat.uniforms.brightness.value = this.brightness;
    const near = performance.now() - this.hovered < 3000 || this.drag;
    for (const c of this.corners) { c.visible = !!near; c.material.opacity = this.drag && this.drag.role === 'corner' ? 0.95 : 0.6; }
    this.frame.material.color.setHex(near ? 0x272a4a : 0x15172a);
    this.controls.mesh.visible = this.showControls;
    if (this.showControls) {
      const pl = this.controls; pl.set('play', { icon: s.paused ? '▶' : '❚❚' });
      if (isFinite(s.duration) && s.duration > 0 && !(pl.active && pl.active.id === 'seek')) { const v = s.currentTime / s.duration; if (Math.abs(v - pl.get('seek').value) > 0.002) pl.set('seek', { value: v }); }
      const sec = (s.currentTime | 0); if (sec !== this._lastSec) { this._lastSec = sec; pl.dirty = true; }
      pl.update();
    }
    // ambient light: average colour of the picture spills around the screen
    const now = performance.now();
    if (this.ambient && now - this._ambT > 450) {
      this._ambT = now;
      try {
        const el = s.kind === 'demo' ? s.canvas : s.el;
        if (el && (s.kind !== 'video' || el.readyState >= 2)) {
          this.ambCtx.drawImage(el, 0, 0, 4, 4);
          const d = this.ambCtx.getImageData(0, 0, 4, 4).data; let r = 0, g = 0, b = 0;
          for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
          const n = d.length / 4 * 255; this._ambTarget = new THREE.Color(r / n, g / n, b / n);
        }
      } catch (_) {}
    }
    if (this._ambTarget) this._amb.lerp(this._ambTarget, 0.15);
    this.glow.visible = this.ambient;
    this.glow.material.color.copy(this._amb).multiplyScalar(0.9 * this.brightness);
    this.glow.material.opacity = 0.55;
  }

  dispose() {
    if (this.src) this.src.dispose();
    this.chain.gain.disconnect();
    this.group.removeFromParent();
  }
}

export class Cinema {
  constructor({ scene, library, pickFile, toast }) {
    this.root = new THREE.Group(); scene.add(this.root);
    this.library = library; this.pickFile = pickFile; this.toast = toast;
    this.screens = []; this._idx = 0;
    this.picker = null; this.pickerFor = null;
  }

  nextIndex() { const used = new Set(this.screens.map(s => s.idx)); for (let i = 1; ; i++) if (!used.has(i)) return i; }

  makeSource(item) {
    if (!item || item.kind === 'demo') return new DemoSource(item ? item.variant : (this.screens.length % 2));
    return new MediaSource(item);
  }

  add(item, headYaw = 0) {
    if (this.screens.length >= MAX_SCREENS) { this.toast && this.toast.show(`الحد الأقصى ${arNum(MAX_SCREENS)} شاشات`); return null; }
    const n = this.screens.length;
    const offs = [0, 0.75, -0.75, 0][n] ?? 0;
    const pitch = n === 3 ? 0.55 : 0.05;
    const s = new Screen(this, this.makeSource(item), { yaw: headYaw + offs, pitch, dist: 4, width: n ? 2.4 : 3.2 });
    this.screens.push(s); this.root.add(s.group);
    return s;
  }

  remove(s) {
    this.screens = this.screens.filter(x => x !== s); s.dispose();
    if (this.pickerFor === s) this.closePicker();
  }

  openPicker(screen) {
    this.closePicker();
    this.pickerFor = screen;
    const items = [{ kind: 'demo', variant: 0, name: 'عرض تجريبي: المدار' }, { kind: 'demo', variant: 1, name: 'عرض تجريبي: الأمواج' }, ...this.library.filter(i => !i.is360)];
    const rows = Math.min(items.length, 7), H = 150 + rows * 92 + 120;
    const p = new Panel({ w: 900, h: H, width: 1.5, onDraw: (ctx) => text(ctx, `اختر ما يُعرض على شاشة ${arNum(screen.idx)}`, 870, 60, { size: 36, weight: 700, align: 'right' }) });
    items.slice(0, rows).forEach((it, i) => {
      p.button('i' + i, 30, 110 + i * 92, 840, 80, (it.kind === 'image' ? '🖼  ' : it.kind === 'video' ? '🎬  ' : '✦  ') + it.name, () => { screen.setSource(this.makeSource(it)); screen.layout(); this.closePicker(); }, { size: 28, weight: 400 });
    });
    p.button('file', 470, H - 110, 400, 84, '📂  ملف من الهاتف', () => { this.closePicker(); this.pickFile((item) => { if (item) { screen.setSource(this.makeSource(item)); screen.layout(); } }); }, { size: 28 });
    p.button('cancel', 30, H - 110, 420, 84, 'رجوع', () => this.closePicker(), { size: 28 });
    // float it just in front of the screen
    const dir = screen.group.position.clone().normalize();
    p.mesh.position.copy(dir.multiplyScalar(Math.min(2.2, screen.dist - 0.5)));
    p.mesh.lookAt(0, 0, 0);
    this.root.add(p.mesh); this.picker = p;
  }

  closePicker() { if (this.picker) { this.picker.mesh.removeFromParent(); this.picker.tex.dispose(); } this.picker = null; this.pickerFor = null; }

  setVisible(v) { this.root.visible = v; if (!v) this.screens.forEach(s => s.src && s.src.pause()); }

  update(dt) { for (const s of this.screens) s.update(dt); if (this.picker) this.picker.update(); }
}
