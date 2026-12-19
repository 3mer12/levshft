// Unified pointers: gaze + tap (or mouse in preview) and up to two pinching hands.
import * as THREE from 'three';

const ray = new THREE.Raycaster();

class Pointer {
  constructor(id, color) {
    this.id = id; this.origin = new THREE.Vector3(); this.dir = new THREE.Vector3(0, 0, -1);
    this.active = false; this.pressed = false; this.wasPressed = false;
    this.hoverTarget = null; this.captured = null; this.hit = null; this.extra = {};
    const g = new THREE.RingGeometry(0.018, 0.028, 32);
    this.cursor = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false }));
    this.dot = new THREE.Mesh(new THREE.CircleGeometry(0.016, 24), new THREE.MeshBasicMaterial({ color, depthTest: false, toneMapped: false }));
    this.cursor.add(this.dot); this.cursor.renderOrder = 999; this.dot.renderOrder = 999;
  }
}

export class Input {
  constructor({ scene, head, canvas, handTracker, headTracker }) {
    this.scene = scene; this.head = head; this.canvas = canvas; this.hands = handTracker; this.headTracker = headTracker;
    this.gaze = new Pointer('gaze', 0xffffff);
    this.hp = [new Pointer('hand0', 0x29e0c2), new Pointer('hand1', 0xff9f43)];
    this.pointers = [this.gaze, ...this.hp];
    for (const p of this.pointers) { scene.add(p.cursor); p.cursor.visible = false; }
    this.mono = false; this.mouse = new THREE.Vector2(); this.camera = null;
    this.touchDown = false; this.dragView = null;
    this.onTapEmpty = null;
    this._bind();
  }

  _bind() {
    const c = this.canvas;
    this.touches = new Map(); this.primaryId = null; this.pinch = null;
    c.addEventListener('pointerdown', (e) => {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size === 2 && this.mono) { this._pinchStart(); return; }
      if (this.touches.size > 1) return;
      this.primaryId = e.pointerId;
      this._mouse(e);
      if (this.mono) {
        // decide on press whether this is UI interaction or turning the view
        this._updateGaze();
        const t = this._pick(this.gaze);
        if (!t) { this.dragView = { x: e.clientX, y: e.clientY }; return; }
      }
      this.touchDown = true;
    });
    window.addEventListener('pointermove', (e) => {
      if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pinch) { this._pinchMove(); return; }
      if (this.primaryId !== null && e.pointerId !== this.primaryId) return;
      this._mouse(e);
      if (this.dragView) { this.headTracker.dragBy(e.clientX - this.dragView.x, e.clientY - this.dragView.y); this.dragView = { x: e.clientX, y: e.clientY }; }
    });
    const end = (e) => {
      this.touches.delete(e.pointerId);
      if (this.pinch && this.touches.size < 2) { this.pinch = null; this.dragView = null; }
      if (e.pointerId === this.primaryId || this.touches.size === 0) { this.touchDown = false; this.dragView = null; this.primaryId = null; }
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keydown', (e) => { if (e.code === 'Space' || e.code === 'Enter') this.touchDown = true; });
    window.addEventListener('keyup', (e) => { if (e.code === 'Space' || e.code === 'Enter') this.touchDown = false; });
  }

  _fingerDist() { const [a, b] = [...this.touches.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; }

  // two fingers: resize the screen being held / under the fingers, otherwise zoom the view
  _pinchStart() {
    this.dragView = null;
    let target = this.gaze.captured;
    if (!(target && target.layout && target.width !== undefined)) {
      const [a, b] = [...this.touches.values()];
      this.mouse.set(((a.x + b.x) / 2 / window.innerWidth) * 2 - 1, -((a.y + b.y) / 2 / window.innerHeight) * 2 + 1);
      this._updateGaze(); const t = this._pick(this.gaze);
      target = t && t.layout && t.width !== undefined ? t : null;
    }
    this.pinch = { d0: this._fingerDist(), target, w0: target ? target.width : 0, fov0: this.onZoom ? this.onZoom(null) : 0 };
  }

  _pinchMove() {
    const p = this.pinch, r = this._fingerDist() / p.d0;
    if (p.target) { p.target.width = Math.min(30, Math.max(0.4, p.w0 * r)); p.target.layout(); }
    else if (this.onZoom) this.onZoom(p.fov0 / r);
  }

  _mouse(e) { this.mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1); }

  _interactives() {
    const list = [];
    this.scene.traverseVisible((o) => { if (o.userData.interactive) list.push(o); });
    return list;
  }

  _pick(p) {
    ray.set(p.origin, p.dir); ray.far = 60;
    const hits = ray.intersectObjects(this._interactives(), false);
    for (const h of hits) {
      const t = h.object.userData.interactive;
      if (t.hitTest && !t.hitTest(h)) continue;
      p.hit = h; return t;
    }
    p.hit = null; return null;
  }

  _hitOn(p, target) {
    // ray against the captured target's own meshes (for sliders/drags)
    const objs = (target.meshes ? target.meshes() : [target.mesh]).filter(Boolean);
    ray.set(p.origin, p.dir); ray.far = 100;
    const h = ray.intersectObjects(objs, false)[0];
    return h || null;
  }

  _updateGaze() {
    const p = this.gaze;
    this.head.getWorldPosition(p.origin);
    if (this.mono && this.camera) {
      ray.setFromCamera(this.mouse, this.camera); p.origin.copy(ray.ray.origin); p.dir.copy(ray.ray.direction);
    } else p.dir.set(0, 0, -1).applyQuaternion(this.head.quaternion);
  }

  update() {
    this._updateGaze();
    this.gaze.active = true; this.gaze.pressed = this.touchDown;
    const hq = this.head.quaternion;
    for (let i = 0; i < 2; i++) {
      const hs = this.hands && this.hands.running ? this.hands.hands[i] : null, p = this.hp[i];
      p.active = !!(hs && hs.present);
      if (p.active) {
        this.head.getWorldPosition(p.origin); p.dir.copy(hs.dir).applyQuaternion(hq);
        p.pressed = hs.pinch; p.extra.size = hs.size;
      } else p.pressed = false;
    }
    for (const p of this.pointers) this._step(p);
  }

  _step(p) {
    if (!p.active) {
      if (p.captured) { if (p.secondary) p.captured.onSecondPointer('up', p); else p.captured.onPointer('up', null, p); p.captured = null; p.secondary = false; }
      if (p.hoverTarget) { p.hoverTarget.onPointer('leave', null, p); p.hoverTarget = null; }
      p.cursor.visible = false; p.wasPressed = false; return;
    }
    let target = null;
    if (p.captured && p.secondary) {
      p.hit = null; p.captured.onSecondPointer('move', p);
    } else if (p.captured) {
      p.hit = this._hitOn(p, p.captured);
      p.captured.onPointer('move', p.hit, p);
    } else {
      target = this._pick(p);
      if (target !== p.hoverTarget) { if (p.hoverTarget) p.hoverTarget.onPointer('leave', null, p); p.hoverTarget = target; }
      if (target) target.onPointer('hover', p.hit, p);
    }
    // press edges
    if (p.pressed && !p.wasPressed) {
      const other = this.pointers.find(o => o !== p && o.captured && o.captured.onSecondPointer);
      if (other && (!target || target === other.captured)) {
        if (other.captured.onSecondPointer('down', p, other)) p.captured = other.captured, p.secondary = true;
      } else if (target && target.onPointer('down', p.hit, p)) p.captured = target;
      else if (!target && this.onTapEmpty && p === this.gaze) this.onTapEmpty();
    } else if (!p.pressed && p.wasPressed && p.captured) {
      if (p.secondary) { p.captured.onSecondPointer('up', p); p.secondary = false; }
      else p.captured.onPointer('up', p.hit, p);
      p.captured = null;
    }
    p.wasPressed = p.pressed;

    // cursor placement
    const dist = p.hit ? p.hit.distance * 0.985 : 2.5;
    p.cursor.visible = !(this.mono && p === this.gaze);
    p.cursor.position.copy(p.origin).addScaledVector(p.dir, dist);
    p.cursor.quaternion.copy(this.head.quaternion);
    const s = Math.max(0.6, dist / 2.5);
    p.cursor.scale.setScalar(s * (p.pressed ? 0.75 : 1));
    p.dot.visible = p.pressed || p === this.gaze;
  }
}
