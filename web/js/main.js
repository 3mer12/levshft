// levshft — app shell: lobby, modes (cinema / worlds / game), menus and settings.
import * as THREE from 'three';
import { StereoRenderer, HEADSETS } from './stereo.js';
import { HeadTracker } from './head.js';
import { Camera, Passthrough, CAM_HFOV } from './camera.js';
import { HandTracker } from './hands.js';
import { Input } from './input.js';
import { Panel, Toast, C, text } from './ui.js';
import { Cinema, arNum } from './cinema.js';
import { Worlds, WORLD_LIST } from './worlds.js';
import { Game } from './game.js';
import { resumeAudio, setListener, sfx } from './audio.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const store = { get(k, d) { try { const v = localStorage.getItem('lev.' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } }, set(k, v) { try { localStorage.setItem('lev.' + k, JSON.stringify(v)); } catch (_) {} } };

// ───────────── lobby ─────────────
const settings = {
  view: store.get('view', 'headset'),
  headset: store.get('headset', 'vrbox'), lens: store.get('lens', 'aspheric'),
  hands: store.get('hands', true), pass: store.get('pass', true),
  ipd: store.get('ipd', 63), quality: store.get('quality2', 1.35), distortion: store.get('distortion', true), fov: store.get('fov', 0),
  roomLight: store.get('roomLight', 0.75), zoom: store.get('zoom', 1.15),
  enh: store.get('enh2', { on: true, auto: true, exposure: 1.0, contrast: 1.08, saturation: 1.1, sharpen: 0.5, denoise: 0.35 }),
};
const save = () => { for (const k of Object.keys(settings)) store.set(k === 'quality' ? 'quality2' : k === 'enh' ? 'enh2' : k, settings[k]); };
const library = [];

function profileId() { return settings.headset === 'vrbox' ? (settings.lens === 'spherical' ? 'vrbox_spherical' : 'vrbox_aspheric') : settings.headset; }

const PHONE = () => settings.view === 'phone' || params.has('mono');

function renderLobby() {
  const ph = settings.view === 'phone';
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === settings.view));
  $('#hsCard').hidden = ph; $('#handsRow').hidden = ph; $('#warnCard').hidden = ph;
  $('#viewNote').textContent = ph
    ? 'حرّك الهاتف لترى حولك، أو اسحب بإصبعك. المس لتختار، واسحب الشاشة لتحريكها، وباعد بين إصبعين لتكبيرها.'
    : 'ضع الهاتف في نظارة VR. تتحكم بيدك أمام الكاميرا، أو بالنظر ثم لمس الشاشة.';
  $('#ctlNote').textContent = ph ? 'مع رؤية الغرفة ترى الشاشات معلّقة في غرفتك عبر الكاميرا.' : 'إن لم تتوفر الكاميرا: انظر إلى الزر ثم المس الشاشة أو اضغط زر النظارة.';
  document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { settings.view = b.dataset.view; save(); renderLobby(); });
document.querySelectorAll('.hs').forEach(b => b.classList.toggle('on', b.dataset.id === settings.headset));
  $('#lensBox').hidden = settings.headset !== 'vrbox';
  document.querySelectorAll('[data-lens]').forEach(b => b.classList.toggle('on', b.dataset.lens === settings.lens));
  $('#optHands').checked = settings.hands; $('#optPass').checked = settings.pass;
  const ul = $('#libList'); ul.innerHTML = '';
  library.forEach((it, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<span></span><em>${it.is360 ? '٣٦٠' : it.kind === 'video' ? 'فيديو' : 'صورة'}</em><button aria-label="حذف">×</button>`;
    li.querySelector('span').textContent = it.name;
    li.querySelector('button').onclick = () => { URL.revokeObjectURL(it.url); library.splice(i, 1); renderLobby(); };
    ul.appendChild(li);
  });
}

function addFiles(files, is360 = false) {
  const out = [];
  for (const f of files) {
    const kind = f.type.startsWith('video') ? 'video' : f.type.startsWith('image') ? 'image' : null;
    if (!kind) continue;
    const it = { name: f.name.replace(/\.[^.]+$/, ''), url: URL.createObjectURL(f), kind, is360 };
    library.push(it); out.push(it);
  }
  renderLobby(); return out;
}

document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { settings.view = b.dataset.view; save(); renderLobby(); });
document.querySelectorAll('.hs').forEach(b => b.onclick = () => { if (b.disabled) return; settings.headset = b.dataset.id; save(); renderLobby(); });
document.querySelectorAll('[data-lens]').forEach(b => b.onclick = () => { settings.lens = b.dataset.lens; save(); renderLobby(); });
$('#optHands').onchange = (e) => { settings.hands = e.target.checked; save(); };
$('#optPass').onchange = (e) => { settings.pass = e.target.checked; save(); };
$('#addMedia').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
$('#add360').onchange = (e) => { addFiles(e.target.files, true); e.target.value = ''; };
renderLobby();

// file picker usable from inside the headset as well
function pickFile(cb, is360 = false) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'video/*,image/*';
  inp.onchange = () => { const items = addFiles(inp.files, is360); cb(items[0] || null); };
  inp.click();
}

// ───────────── XR world ─────────────
let app = null;

class App {
  constructor() {
    const canvas = document.createElement('canvas');
    $('#xr').appendChild(canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.setClearColor(0x000000, 1);
    this.scene = new THREE.Scene();
    this.head = new THREE.Object3D(); this.scene.add(this.head);
    this.stereo = new StereoRenderer(this.renderer);
    this.stereo.mono = PHONE();
    this.tracker = new HeadTracker(this.head);
    this.cam = new Camera();
    this.pt = new Passthrough(this.cam, this.head);
    this.hands = new HandTracker(this.cam, this.pt);
    this.input = new Input({ scene: this.scene, head: this.head, canvas, handTracker: this.hands, headTracker: this.tracker });
    this.input.mono = this.stereo.mono; this.input.camera = this.stereo.left;
    this.fovScale = 1;
    this.input.onZoom = (v) => { if (v == null) return this.fovScale; this.fovScale = Math.min(1.6, Math.max(0.45, v)); };
    this.toast = new Toast(this.head);
    this.cinema = new Cinema({ scene: this.scene, library, pickFile, toast: this.toast });
    this.worlds = new Worlds(this.scene, this.renderer);
    this.game = new Game({ scene: this.scene, head: this.head, toast: this.toast });
    this.game.onExit = () => this.openHome();
    this.mode = null; this.menus = new THREE.Group(); this.scene.add(this.menus);
    this.clock = new THREE.Clock(); this.t = 0;
    this.applySettings();
    this.buildDock();
    window.addEventListener('resize', () => { this.renderer.setSize(window.innerWidth, window.innerHeight, false); this.stereo.resize(); });
    this.fpsLow = 0; this.frames = 0; this.fpsT = performance.now(); this.fps = 60;
    this.startedAt = performance.now(); this.nextBreak = 30 * 60 * 1000;
  }

  applySettings() {
    this.phone = PHONE();
    this.stereo.mono = this.phone; this.input.mono = this.phone;
    const p = { ...HEADSETS[profileId()] };
    if (settings.fov) p.fov = settings.fov;
    this.stereo.ipd = settings.ipd / 1000; this.stereo.quality = settings.quality; this.stereo.distortion = settings.distortion;
    this.stereo.setProfile(p);
    this.pt.light = settings.roomLight; this.pt.zoom = this.phone ? 1 : settings.zoom; Object.assign(this.pt.enh, settings.enh);
  }

  async start() {
    $('#xr').hidden = false; $('#lobby').hidden = true;
    resumeAudio();
    await this.tracker.requestPermission();
    try { await document.documentElement.requestFullscreen?.(); } catch (_) {}
    try { await screen.orientation?.lock?.('landscape'); } catch (_) {}
    try { window.LevshftNative?.lockOrientation(true); } catch (_) {}
    try { this.wake = await navigator.wakeLock?.request('screen'); } catch (_) {}
    this.renderer.setSize(window.innerWidth, window.innerHeight, false); this.stereo.resize();
    const useHands = settings.hands && !this.phone;
    const needCam = settings.pass || useHands;
    const camP = needCam ? this.cam.start() : Promise.resolve(false);
    await document.fonts.ready;
    this.renderer.setAnimationLoop(() => this.frame());
    // countdown while the phone goes into the headset
    const cd = $('#countdown');
    if (!this.phone) {
      cd.classList.remove('gone');
      for (const n of ['٣', '٢', '١']) { $('#cdNum').textContent = n; await new Promise(r => setTimeout(r, params.has('fast') ? 30 : 1000)); }
    }
    cd.classList.add('gone');
    const camOk = await camP;
    if (needCam && !camOk) this.toast.show('تعذّر تشغيل الكاميرا · التحكم بالنظر واللمس', 4000);
    if (this.phone) this.toast.show(this.tracker.hasSensor ? 'حرّك الهاتف لترى حولك · المس لتختار' : 'اسحب لتدوير المنظر · المس لتختار', 3500);
    if (camOk && useHands) this.hands.start().then(ok => { if (ok) this.toast.show('التحكم باليد جاهز · اقرص للاختيار', 3000); else this.toast.show('تعذّر تشغيل التحكم باليد', 3000); });
    setTimeout(() => { if (!this.tracker.hasSensor && !this.phone) this.toast.show('لا يوجد مستشعر حركة · اسحب لتدوير المنظر', 3500); }, 1500);
    this.tracker.recenter();
    this.setMode('cinema');
    if (!this.cinema.screens.length) this.cinema.add(library.find(i => !i.is360) || null, this.tracker.yaw());
    this.dockYaw = this.tracker.yaw();
    this.battery();
  }

  async battery() {
    try { const b = await navigator.getBattery(); const chk = () => { if (b.level < 0.15 && !b.charging) this.toast.show('البطارية منخفضة', 3000); }; b.addEventListener('levelchange', chk); chk(); } catch (_) {}
  }

  exit() {
    this.renderer.setAnimationLoop(null);
    this.hands.stop(); this.cam.stop();
    this.cinema.screens.forEach(s => s.src && s.src.pause());
    try { this.wake?.release(); } catch (_) {}
    try { document.exitFullscreen?.(); } catch (_) {}
    try { window.LevshftNative?.lockOrientation(false); } catch (_) {}
    $('#xr').hidden = true; $('#lobby').hidden = false;
  }

  // ── modes ──
  setMode(mode, arg) {
    this.closeMenus();
    this.mode = mode;
    const mr = settings.pass && this.cam.ready;
    if (mode !== 'game') this.game.stop();
    if (mode === 'cinema') {
      if (mr) this.worlds.hide(); else this.worlds.show('lounge');
      this.cinema.setVisible(true);
    } else if (mode === 'worlds') {
      if (arg && arg.item) this.worlds.show('media', arg.item); else this.worlds.show(arg || 'forest');
      this.cinema.setVisible(true);
      this.toast.show(this.worlds.current.name, 2000);
    } else if (mode === 'game') {
      this.cinema.setVisible(false);
      if (mr) this.worlds.hide(); else this.worlds.show('lounge');
      this.game.start(this.tracker.yaw());
    }
    this.pt.visible = (mode === 'cinema' || mode === 'game') && mr;
  }

  // ── panels ──
  placeInFront(mesh, dist = 2.2, pitch = 0) {
    const yaw = this.tracker.yaw();
    if (this.phone) { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.head.quaternion); pitch += THREE.MathUtils.clamp(Math.asin(f.y), -0.9, 0.9); }
    mesh.position.set(Math.sin(-yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, -Math.cos(yaw) * Math.cos(pitch) * dist);
    mesh.lookAt(0, 0, 0);
  }

  closeMenus() { for (const m of [...this.menus.children]) { m.removeFromParent(); } this.openPanel = null; }

  show(panel, dist = 2.2, pitch = 0) { this.closeMenus(); this.placeInFront(panel.mesh, dist, pitch); this.menus.add(panel.mesh); this.openPanel = panel; sfx('click'); }

  buildDock() {
    const d = this.dock = new Panel({ w: 1300, h: 170, width: 1.0, radius: 50 });
    d.button('home', 1140, 20, 140, 130, 'القائمة', () => this.openHome(), { icon: '◉', iconSize: 44, size: 22 });
    d.button('add', 990, 20, 140, 130, 'شاشة', () => { if (this.mode === 'game') this.setMode('cinema'); const s = this.cinema.add(null, this.tracker.yaw()); if (s) this.toast.show(`أُضيفت شاشة ${arNum(s.idx)}`); }, { icon: '＋', iconSize: 44, size: 22 });
    d.button('center', 840, 20, 140, 130, 'توسيط', () => { this.tracker.recenter(); this.toast.show('تم التوسيط'); }, { icon: '⟲', iconSize: 44, size: 22 });
    d.button('set', 690, 20, 140, 130, 'الإعدادات', () => this.openSettings(), { icon: '⚙', iconSize: 44, size: 22 });
    d.slider('room', 30, 25, 640, 120, 'إضاءة الغرفة', settings.roomLight, (v) => { settings.roomLight = v; this.pt.light = v; save(); }, { color: '#ffd166' });
    this.scene.add(d.mesh);
    this.dockYaw = 0;
  }

  updateDock() {
    if (this.phone) {
      if (this.dock.mesh.parent !== this.head) this.head.add(this.dock.mesh);
      const d = 1.3, halfH = d * Math.tan(THREE.MathUtils.degToRad(this.stereo.monoFov) / 2), halfW = halfH * window.innerWidth / window.innerHeight;
      const sc = Math.min(1, halfW * 1.0);
      this.dock.mesh.scale.setScalar(sc); this.dock.mesh.quaternion.identity();
      this.dock.mesh.position.set(0, -halfH + 0.085 * sc + 0.02, -d);
      this.dock.update(); return;
    }
    if (this.dock.mesh.parent !== this.scene) { this.scene.add(this.dock.mesh); this.dock.mesh.scale.setScalar(1); }
    // the dock waits below your line of sight and lazily follows when you turn
    const yaw = this.tracker.yaw();
    let dy = yaw - this.dockYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    if (Math.abs(dy) > 0.6) this.dockYaw += dy * 0.06;
    const pitch = -0.62, dist = 1.35;
    this.dock.mesh.position.set(Math.sin(-this.dockYaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, -Math.cos(this.dockYaw) * Math.cos(pitch) * dist);
    this.dock.mesh.lookAt(0, 0, 0);
    this.dock.update();
  }

  openHome() {
    const p = new Panel({ w: 1400, h: 820, width: 2.0, onDraw: (ctx) => {
      text(ctx, 'levshft', 1360, 70, { size: 62, weight: 700, align: 'right', dir: 'ltr' });
      text(ctx, 'اترك واقعك وانتقل إلى آخر', 1360, 135, { size: 30, color: C.muted, align: 'right' });
      const hs = this.hands.status === 'ready' ? `اليد: جاهزة (${arNum(this.hands.fps)} إطار/ث)` : this.hands.status === 'loading' ? 'اليد: جارِ التحميل' : 'اليد: متوقفة';
      text(ctx, `${HEADSETS[profileId()].name} · ${hs} · ${arNum(this.fps)} إطار/ث`, 40, 100, { size: 24, color: C.muted, align: 'left' });
    } });
    const tile = (id, x, label, icon, sub, fn) => p.button(id, x, 190, 310, 420, label, fn, { icon, iconSize: 110, size: 34, draw: (ctx, w, hov, act) => {
      ctx.save(); ctx.beginPath(); ctx.roundRect(w.x, w.y, w.w, w.h, 32); ctx.fillStyle = act ? C.acc : hov ? C.hover : C.card; ctx.fill();
      if (hov) { ctx.strokeStyle = C.acc2; ctx.lineWidth = 4; ctx.stroke(); }
      text(ctx, icon, w.x + w.w / 2, w.y + 150, { size: 110, dir: 'ltr' });
      text(ctx, label, w.x + w.w / 2, w.y + 295, { size: 38, weight: 700 });
      text(ctx, sub, w.x + w.w / 2, w.y + 350, { size: 24, color: C.muted }); ctx.restore();
    } });
    tile('cinema', 1060, 'السينما', '🎬', 'شاشات بأي حجم في غرفتك', () => this.setMode('cinema'));
    tile('worlds', 720, 'العوالم', '🌌', 'عوالم تحيط بك', () => this.openWorlds());
    tile('game', 380, 'Light Fortress', '✦', 'دافع عن قلعة الضوء', () => this.setMode('game'));
    tile('settings', 40, 'الإعدادات', '⚙', 'النظارة والكاميرا والصورة', () => this.openSettings());
    p.button('close', 1040, 680, 330, 100, 'إغلاق', () => this.closeMenus());
    p.button('exit', 40, 680, 330, 100, 'خروج من النظارة', () => this.exit(), { color: C.danger });
    this.show(p);
  }

  openWorlds() {
    const custom = library.filter(i => i.is360);
    const p = new Panel({ w: 1400, h: 760, width: 2.0, onDraw: (ctx) => text(ctx, 'اختر عالمًا', 1360, 70, { size: 48, weight: 700, align: 'right' }) });
    const icons = { forest: '🌲', desert: '🏜', space: '🪐', ocean: '🌊' };
    WORLD_LIST.forEach((w, i) => p.button(w.id, 1060 - i * 340, 140, 310, 300, w.name, () => this.setMode('worlds', w.id), { icon: icons[w.id], iconSize: 96, size: 30, on: this.worlds.currentId === w.id }));
    custom.slice(0, 3).forEach((it, i) => p.button('c' + i, 1060 - i * 340, 470, 310, 110, '◎ ' + it.name, () => this.setMode('worlds', { item: it }), { size: 26 }));
    p.button('pick', 1060 - Math.min(custom.length, 3) * 340, 470, 310, 110, '📂 ٣٦٠ من هاتفي', () => { this.closeMenus(); pickFile((it) => { if (it) this.setMode('worlds', { item: it }); }, true); }, { size: 26 });
    p.button('room', 720, 630, 650, 100, 'العودة إلى غرفتي', () => this.setMode('cinema'));
    p.button('back', 40, 630, 650, 100, 'رجوع', () => this.openHome());
    this.show(p);
  }

  openSettings() {
    const p = new Panel({ w: 1500, h: 1180, width: 2.1, onDraw: (ctx) => {
      text(ctx, 'الإعدادات', 1460, 60, { size: 48, weight: 700, align: 'right' });
      text(ctx, 'النظارة والعرض', 1460, 130, { size: 30, weight: 700, color: C.acc2, align: 'right' });
      text(ctx, 'تحسين صورة الكاميرا', 1460, 590, { size: 30, weight: 700, color: C.acc2, align: 'right' });
    } });
    const S = () => { save(); this.applySettings(); };
    const hsBtns = [['shinecon_open', null, 'Shinecon مفتوحة'], ['shinecon_audio', null, 'Shinecon بسماعات'], ['vrbox', 'aspheric', 'VR Box لاكروية'], ['vrbox', 'spherical', 'VR Box كروية']];
    const refreshHs = () => hsBtns.forEach((h, i) => p.set('hs' + i, { on: settings.headset === h[0] && (!h[1] || settings.lens === h[1]) }));
    hsBtns.forEach((h, i) => p.button('hs' + i, 1110 - i * 360, 160, 350, 80, h[2], () => { settings.headset = h[0]; if (h[1]) settings.lens = h[1]; settings.fov = 0; S(); refreshHs(); p.set('fov', { value: HEADSETS[profileId()].fov }); }, { size: 26 }));
    refreshHs();
    p.slider('ipd', 760, 260, 700, 110, 'المسافة بين العينين', settings.ipd, (v) => { settings.ipd = Math.round(v); S(); }, { min: 55, max: 75, fmt: (v) => arNum(Math.round(v)) + ' مم' });
    p.slider('fov', 40, 260, 700, 110, 'زاوية الرؤية', settings.fov || HEADSETS[profileId()].fov, (v) => { settings.fov = Math.round(v); S(); }, { min: 70, max: 115, fmt: (v) => arNum(Math.round(v)) + '°' });
    p.slider('zoom', 760, 380, 700, 110, 'حجم صورة الغرفة', settings.zoom, (v) => { settings.zoom = v; S(); }, { min: 0.7, max: 1.6, fmt: (v) => arNum(Math.round(v * 100)) + '٪' });
    p.button('dist', 1110, 505, 350, 70, 'تصحيح العدسة', () => { settings.distortion = !settings.distortion; p.set('dist', { on: settings.distortion }); S(); }, { size: 26, on: settings.distortion });
    const q = [[0.85, 'جودة خفيفة'], [1.1, 'جودة متوسطة'], [1.35, 'جودة عالية']];
    q.forEach(([v, l], i) => p.button('q' + i, 750 - i * 360, 505, 350, 70, l, () => { settings.quality = v; S(); q.forEach((_, j) => p.set('q' + j, { on: j === i })); }, { size: 26, on: settings.quality === v }));
    p.slider('roomS', 40, 380, 700, 110, 'إضاءة الغرفة', settings.roomLight, (v) => { settings.roomLight = v; this.pt.light = v; this.dock.set('room', { value: v }); save(); }, { color: '#ffd166' });
    // camera enhancement
    const e = settings.enh;
    p.button('enh', 1110, 620, 350, 80, 'تحسين الصورة', () => { e.on = !e.on; p.set('enh', { on: e.on }); S(); }, { size: 26, on: e.on });
    p.button('auto', 750, 620, 350, 80, 'إضاءة تلقائية', () => { e.auto = !e.auto; p.set('auto', { on: e.auto }); S(); }, { size: 26, on: e.auto });
    p.button('torch', 390, 620, 350, 80, this.cam.hasTorch ? 'فلاش الكاميرا' : 'الفلاش غير متاح', async () => { await this.cam.setTorch(!this.cam.torch); p.set('torch', { on: this.cam.torch }); }, { size: 26, disabled: !this.cam.hasTorch });
    p.button('reset', 40, 620, 340, 80, 'القيم الافتراضية', () => {
      Object.assign(e, { on: true, auto: true, exposure: 1.0, contrast: 1.08, saturation: 1.1, sharpen: 0.5, denoise: 0.35 }); S();
      for (const [k, v] of [['sharp', e.sharpen], ['noise', e.denoise], ['con', e.contrast], ['sat', e.saturation], ['exp', e.exposure]]) p.set(k, { value: v });
      p.set('enh', { on: true }); p.set('auto', { on: true });
    }, { size: 26 });
    const pct = (v) => arNum(Math.round(v * 100)) + '٪';
    p.slider('sharp', 760, 720, 700, 110, 'الحدة', e.sharpen, (v) => { e.sharpen = v; S(); }, { min: 0, max: 1.5, fmt: pct });
    p.slider('noise', 40, 720, 700, 110, 'تقليل التشويش', e.denoise, (v) => { e.denoise = v; S(); }, { min: 0, max: 1, fmt: pct });
    p.slider('con', 760, 840, 700, 110, 'التباين', e.contrast, (v) => { e.contrast = v; S(); }, { min: 0.8, max: 1.5, fmt: pct });
    p.slider('sat', 40, 840, 700, 110, 'الألوان', e.saturation, (v) => { e.saturation = v; S(); }, { min: 0.5, max: 1.7, fmt: pct });
    p.slider('exp', 760, 960, 700, 110, 'السطوع', e.exposure, (v) => { e.exposure = v; S(); }, { min: 0.6, max: 1.8, fmt: pct, color: '#ffd166' });
    p.button('back', 40, 980, 700, 90, 'رجوع', () => this.openHome());
    this.show(p, 2.3);
  }

  back() { if (this.openPanel) { this.closeMenus(); return true; } if (this.cinema.picker) { this.cinema.closePicker(); return true; } this.exit(); return true; }

  frame() {
    const rawDt = this.clock.getDelta(), dt = Math.min(0.05, rawDt); this.t += dt;
    if (!this.phone) this.stereo.adapt(rawDt * 1000);
    this.tracker.update();
    if (this.phone) {
      const asp = window.innerWidth / window.innerHeight, tw = Math.tan(CAM_HFOV / 2), th = tw / this.cam.aspect;
      const tY = (this.pt.visible ? Math.min(th, tw / asp) : Math.tan(THREE.MathUtils.degToRad(30))) * this.fovScale;
      this.stereo.monoFov = THREE.MathUtils.radToDeg(2 * Math.atan(tY));
    }
    this.pt.update();
    this.input.update();
    this.cinema.update(dt);
    this.worlds.update(this.t);
    this.game.update(dt, this.t);
    this.updateDock();
    if (this.openPanel) this.openPanel.update();
    this.toast.update();
    setListener(this.head);
    this.stereo.render(this.scene, this.head);
    // performance & comfort
    this.frames++;
    const now = performance.now();
    if (now - this.fpsT > 1000) {
      this.fps = this.frames; this.frames = 0; this.fpsT = now;
      // sustained very low frame rate even at reduced resolution → likely heat; warn once
      if (this.fps < 30 && this.stereo.dyn <= 0.6) { if (++this.fpsLow === 8) this.toast.show('الهاتف يعمل بجهد عالٍ · جرّب «جودة خفيفة» من الإعدادات', 4000); } else this.fpsLow = 0;
    }
    if (now - this.startedAt > this.nextBreak) { this.nextBreak += 30 * 60 * 1000; this.toast.show('مرّت ٣٠ دقيقة · خذ استراحة قصيرة', 6000); }
  }
}

$('#enterBtn').onclick = async () => {
  $('#enterBtn').disabled = true;
  try {
    if (!app) app = new App(); else app.applySettings();
    await app.start();
  } catch (e) { console.error(e); $('#status').textContent = 'حدث خطأ: ' + e.message; $('#xr').hidden = true; $('#lobby').hidden = false; }
  $('#enterBtn').disabled = false;
};

// Android back button (called from the native shell)
window.levshftBack = () => { if (app && !$('#xr').hidden) { app.back(); return 'handled'; } return 'exit'; };
window.__lev = () => app; // debugging hook
if (params.has('auto')) $('#enterBtn').click();
