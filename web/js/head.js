// Head tracking from the phone's orientation sensors, with a mouse/touch-drag fallback for previews.
import * as THREE from 'three';

const zee = new THREE.Vector3(0, 0, 1);
const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // camera looks out the back of the device
const euler = new THREE.Euler();
const q0 = new THREE.Quaternion();
const yAxis = new THREE.Vector3(0, 1, 0);

export class HeadTracker {
  constructor(head) {
    this.head = head;
    this.sensor = null;       // last orientation event
    this.hasSensor = false;
    this.yawOffset = 0;       // recentering
    this.manual = { yaw: 0, pitch: 0 };
    this.raw = new THREE.Quaternion();
    this.smoothed = new THREE.Quaternion();
    this._onOri = (e) => { if (e.alpha == null && e.beta == null) return; this.sensor = e; this.hasSensor = true; };
    window.addEventListener('deviceorientation', this._onOri, true);
  }

  async requestPermission() {
    const D = window.DeviceOrientationEvent;
    if (D && typeof D.requestPermission === 'function') { try { await D.requestPermission(); } catch (_) {} }
  }

  screenAngle() {
    const o = screen.orientation;
    if (o && typeof o.angle === 'number') return o.angle;
    return typeof window.orientation === 'number' ? window.orientation : 0;
  }

  // drag fallback (used when no sensor is reporting, e.g. desktop preview)
  dragBy(dx, dy) {
    if (this.hasSensor) { this.yawOffset += dx * 0.005; return; } // phone mode: finger turns, gyro still tracks
    this.manual.yaw -= dx * 0.005;
    this.manual.pitch = THREE.MathUtils.clamp(this.manual.pitch - dy * 0.005, -1.4, 1.4);
  }

  recenter() {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.raw);
    this.yawOffset = -Math.atan2(-fwd.x, -fwd.z);
    if (!this.hasSensor) { this.manual.yaw = 0; this.yawOffset = 0; }
  }

  yaw() { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.head.quaternion); return Math.atan2(-f.x, -f.z); }

  update() {
    if (this.hasSensor && this.sensor) {
      const d = THREE.MathUtils.DEG2RAD, e = this.sensor;
      euler.set((e.beta || 0) * d, (e.alpha || 0) * d, -(e.gamma || 0) * d, 'YXZ');
      this.raw.setFromEuler(euler);
      this.raw.multiply(q1);
      this.raw.multiply(q0.setFromAxisAngle(zee, -this.screenAngle() * d));
    } else {
      euler.set(this.manual.pitch, this.manual.yaw, 0, 'YXZ');
      this.raw.setFromEuler(euler);
    }
    const rec = new THREE.Quaternion().setFromAxisAngle(yAxis, this.yawOffset);
    const target = rec.multiply(this.raw);
    // light smoothing to hide sensor jitter without adding noticeable lag
    const ang = this.smoothed.angleTo(target);
    if (ang > 0.02 || ang === 0) this.smoothed.copy(target); else this.smoothed.slerp(target, 0.35 + ang * 30);
    this.head.quaternion.copy(this.smoothed);
  }
}
