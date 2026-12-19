// Canvas-textured 3D panels with buttons and sliders (RTL Arabic), plus head-locked toasts.
import * as THREE from 'three';

export const FONT = 'Cairo, system-ui, sans-serif';
export const C = { bg: 'rgba(14,15,26,0.88)', card: '#1a1c2c', line: '#2c2f48', fg: '#eef0ff', muted: '#9aa0c4', acc: '#7c5cff', acc2: '#29e0c2', danger: '#ff5d73', hover: '#2a2d48' };

export function rr(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export function text(ctx, s, x, y, { size = 28, weight = 400, color = C.fg, align = 'center', base = 'middle', dir = 'rtl' } = {}) {
  ctx.font = `${weight} ${size}px ${FONT}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = base; ctx.direction = dir;
  ctx.fillText(s, x, y);
}

export class Panel {
  constructor({ w = 1024, h = 512, width = 1.6, radius = 28, bg = C.bg, onDraw = null } = {}) {
    this.cw = w; this.ch = h; this.radius = radius; this.bg = bg; this.onDraw = onDraw;
    this.canvas = document.createElement('canvas'); this.canvas.width = w; this.canvas.height = h;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4; this.tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.mat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, toneMapped: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width * h / w), this.mat);
    this.mesh.userData.interactive = this;
    this.widgets = []; this.hover = null; this.active = null; this.dirty = true;
  }

  get width() { return this.mesh.geometry.parameters.width; }

  button(id, x, y, w, h, label, onClick, opts = {}) {
    const wd = { id, type: 'button', x, y, w, h, label, onClick, ...opts }; this.widgets.push(wd); this.dirty = true; return wd;
  }
  slider(id, x, y, w, h, label, value, onChange, opts = {}) {
    const wd = { id, type: 'slider', x, y, w, h, label, value, onChange, min: 0, max: 1, fmt: (v) => Math.round(v * 100) + '٪', ...opts };
    this.widgets.push(wd); this.dirty = true; return wd;
  }
  get(id) { return this.widgets.find(w => w.id === id); }
  set(id, props) { const w = this.get(id); if (w) { Object.assign(w, props); this.dirty = true; } }

  _hit(uv) {
    const x = uv.x * this.cw, y = (1 - uv.y) * this.ch;
    for (let i = this.widgets.length - 1; i >= 0; i--) {
      const w = this.widgets[i];
      if (w.hidden || w.disabled) continue;
      if (x >= w.x && x <= w.x + w.w && y >= w.y && y <= w.y + w.h) return w;
    }
    return null;
  }

  _slide(w, uv) {
    const x = uv.x * this.cw;
    // RTL slider: right end = minimum
    let t = (x - w.x - 16) / (w.w - 32); t = THREE.MathUtils.clamp(t, 0, 1);
    if (w.rtl !== false) t = 1 - t;
    const v = w.min + t * (w.max - w.min);
    if (v !== w.value) { w.value = v; this.dirty = true; w.onChange && w.onChange(v); }
  }

  // called by the input system
  onPointer(type, hit) {
    const uv = hit && hit.uv;
    if (type === 'hover') { const w = uv ? this._hit(uv) : null; if (w !== this.hover) { this.hover = w; this.dirty = true; } return !!w; }
    if (type === 'leave') { if (this.hover) { this.hover = null; this.dirty = true; } return false; }
    if (type === 'down') { const w = this._hit(uv); this.active = w; if (w && w.type === 'slider') this._slide(w, uv); this.dirty = true; return !!w; }
    if (type === 'move') { if (this.active && this.active.type === 'slider' && uv) this._slide(this.active, uv); return !!this.active; }
    if (type === 'up') {
      const a = this.active; this.active = null; this.dirty = true;
      if (a && a.type === 'button' && uv && this._hit(uv) === a && a.onClick) a.onClick(a);
      return !!a;
    }
    return false;
  }

  hasWidgetAt(uv) { return !!this._hit(uv); }

  update() {
    if (!this.dirty) return;
    this.dirty = false;
    const ctx = this.ctx; ctx.clearRect(0, 0, this.cw, this.ch);
    if (this.bg) { rr(ctx, 2, 2, this.cw - 4, this.ch - 4, this.radius); ctx.fillStyle = this.bg; ctx.fill(); ctx.strokeStyle = C.line; ctx.lineWidth = 3; ctx.stroke(); }
    if (this.onDraw) this.onDraw(ctx, this);
    for (const w of this.widgets) if (!w.hidden) this._drawWidget(ctx, w);
    this.tex.needsUpdate = true;
  }

  _drawWidget(ctx, w) {
    const hov = this.hover === w, act = this.active === w;
    if (w.type === 'button') {
      if (w.draw) { w.draw(ctx, w, hov, act); return; }
      rr(ctx, w.x, w.y, w.w, w.h, w.r || 18);
      ctx.fillStyle = w.disabled ? '#15161f' : act ? C.acc : w.on ? '#2b2263' : hov ? C.hover : (w.fill || C.card);
      ctx.fill();
      if (hov || w.on) { ctx.strokeStyle = w.on ? C.acc : C.acc2; ctx.lineWidth = 3; ctx.stroke(); }
      if (w.icon) {
        text(ctx, w.icon, w.x + w.w / 2, w.y + w.h / 2 - (w.label ? w.h * 0.14 : 0), { size: w.iconSize || Math.min(w.h * 0.5, 54), color: w.color || C.fg, dir: 'ltr' });
        if (w.label) text(ctx, w.label, w.x + w.w / 2, w.y + w.h * 0.76, { size: w.size || 24, color: w.disabled ? '#555' : C.muted });
      } else text(ctx, w.label, w.x + w.w / 2, w.y + w.h / 2 + 2, { size: w.size || 28, weight: w.weight || 700, color: w.disabled ? '#555' : (w.color || C.fg) });
    } else if (w.type === 'slider') {
      const t = (w.value - w.min) / (w.max - w.min), cy = w.y + w.h * 0.64, x0 = w.x + 16, x1 = w.x + w.w - 16;
      if (w.label) { text(ctx, w.label, w.x + w.w - 4, w.y + w.h * 0.22, { size: 24, color: C.muted, align: 'right' }); text(ctx, w.fmt(w.value), w.x + 4, w.y + w.h * 0.22, { size: 24, color: C.fg, align: 'left', dir: 'ltr' }); }
      rr(ctx, x0, cy - 7, x1 - x0, 14, 7); ctx.fillStyle = '#2a2c40'; ctx.fill();
      const kx = w.rtl === false ? x0 + t * (x1 - x0) : x1 - t * (x1 - x0);
      rr(ctx, Math.min(kx, x1), cy - 7, Math.abs(x1 - kx), 14, 7);
      if (w.rtl === false) rr(ctx, x0, cy - 7, kx - x0, 14, 7);
      ctx.fillStyle = w.color || C.acc2; ctx.fill();
      ctx.beginPath(); ctx.arc(kx, cy, hov || act ? 17 : 13, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    }
  }
}

export class Toast {
  constructor(head) {
    this.p = new Panel({ w: 900, h: 120, width: 1.1, radius: 60, onDraw: (ctx) => text(ctx, this.msg, 450, 62, { size: 40, weight: 700 }) });
    this.p.mesh.position.set(0, -0.28, -1.6); this.p.mesh.renderOrder = 50;
    this.p.mat.depthTest = false; this.p.mesh.visible = false; this.p.mesh.userData.interactive = null;
    head.add(this.p.mesh); this.msg = ''; this.until = 0;
  }
  show(msg, ms = 2500) { this.msg = msg; this.until = performance.now() + ms; this.p.dirty = true; this.p.mesh.visible = true; }
  update() { if (this.p.mesh.visible && performance.now() > this.until) this.p.mesh.visible = false; this.p.update(); }
}
