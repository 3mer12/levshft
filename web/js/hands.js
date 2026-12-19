// Hand tracking (MediaPipe Hands, fully offline) → up to two pinch pointers in head space.
import * as THREE from 'three';
import { CAM_HFOV } from './camera.js';

const PINCH_ON = 0.30, PINCH_OFF = 0.45, LOST_MS = 250;

class HandState {
  constructor(id) {
    this.id = id; this.present = false; this.pinch = false; this.lastSeen = 0;
    this.dir = new THREE.Vector3(0, 0, -1); this.size = 0.2; this.wrist = new THREE.Vector2();
    this.ratio = 1; this.landmarks = null;
  }
}

export class HandTracker {
  constructor(camera, passthrough) {
    this.cam = camera; this.pt = passthrough;
    this.hands = [new HandState(0), new HandState(1)];
    this.status = 'off'; this.running = false; this.fps = 0;
    this._frames = 0; this._t0 = performance.now();
  }

  async start() {
    if (this.running) return true;
    if (!window.Hands) { this.status = 'error'; return false; }
    this.status = 'loading';
    try {
      this.mp = new window.Hands({ locateFile: (f) => `lib/mediapipe/${f}` });
      this.mp.setOptions({ maxNumHands: 2, modelComplexity: 0, minDetectionConfidence: 0.6, minTrackingConfidence: 0.5, selfieMode: false });
      this.mp.onResults((r) => this._onResults(r));
      await this.mp.initialize();
    } catch (e) { console.warn('hands init failed', e); this.status = 'error'; return false; }
    this.status = 'ready'; this.running = true;
    this._loop();
    return true;
  }

  stop() { this.running = false; for (const h of this.hands) { h.present = false; h.pinch = false; } }

  async _loop() {
    while (this.running) {
      const t = performance.now();
      if (this.cam.ready && this.cam.video.readyState >= 2) {
        // small frame: hand landmarks don't need 1080p, and it keeps the main thread free
        const v = this.cam.video, W = 480, H = Math.round(W / this.cam.aspect);
        if (!this.small) { this.small = document.createElement('canvas'); this.sctx = this.small.getContext('2d'); }
        if (this.small.width !== W || this.small.height !== H) { this.small.width = W; this.small.height = H; }
        this.sctx.drawImage(v, 0, 0, W, H);
        try { await this.mp.send({ image: this.small }); } catch (e) { console.warn(e); }
      }
      const dt = performance.now() - t;
      // fast while a hand is visible, slow scan otherwise
      const anyHand = this.hands.some(h => h.present);
      const period = anyHand ? 45 : 130;
      await new Promise(r => setTimeout(r, Math.max(8, period - dt)));
    }
  }

  _onResults(res) {
    const now = performance.now();
    this._frames++;
    if (now - this._t0 > 1000) { this.fps = this._frames; this._frames = 0; this._t0 = now; }
    const lms = res.multiHandLandmarks || [];
    const asp = this.cam.aspect;
    const used = new Set();
    for (const lm of lms) {
      const w = lm[0];
      // match to the nearest existing slot
      let best = null, bd = 1e9;
      for (const h of this.hands) {
        if (used.has(h)) continue;
        const d = h.present ? Math.hypot(h.wrist.x - w.x, h.wrist.y - w.y) : 0.5;
        if (d < bd) { bd = d; best = h; }
      }
      if (!best) continue;
      used.add(best);
      this._update(best, lm, asp, now);
    }
    for (const h of this.hands) if (!used.has(h) && now - h.lastSeen > LOST_MS) { h.present = false; h.pinch = false; }
  }

  _update(h, lm, asp, now) {
    const P = (i) => new THREE.Vector2(lm[i].x * asp, lm[i].y);
    const size = P(0).distanceTo(P(9)) || 0.1;
    const ratio = P(4).distanceTo(P(8)) / size;
    const wasPresent = h.present;
    h.present = true; h.lastSeen = now; h.landmarks = lm;
    h.wrist.set(lm[0].x, lm[0].y);
    h.ratio = ratio;
    if (!h.pinch && ratio < PINCH_ON) h.pinch = true;
    else if (h.pinch && ratio > PINCH_OFF) h.pinch = false;
    // pointer = midpoint between thumb and index tips, projected through the camera
    const px = (lm[4].x + lm[8].x) / 2, py = (lm[4].y + lm[8].y) / 2;
    const zoom = this.pt ? this.pt.zoom : 1;
    const tanH = Math.tan(CAM_HFOV / 2) * zoom, tanV = tanH / asp;
    const d = new THREE.Vector3((px - 0.5) * 2 * tanH, -(py - 0.5) * 2 * tanV, -1).normalize();
    if (!wasPresent) { h.dir.copy(d); h.size = size; }
    else { h.dir.lerp(d, 0.55).normalize(); h.size += (size - h.size) * 0.4; }
  }
}
