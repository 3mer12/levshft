// Rear camera: one stream feeds both the room passthrough and hand tracking.
// The passthrough is enhanced on the GPU: auto levels/exposure (low-light boost),
// edge-preserving denoise, sharpening, contrast and colour.
import * as THREE from 'three';

export const CAM_HFOV = 66 * Math.PI / 180; // typical phone main camera horizontal FOV

export class Camera {
  constructor() {
    this.video = document.createElement('video');
    this.video.playsInline = true; this.video.muted = true; this.video.setAttribute('playsinline', '');
    this.ready = false; this.error = null; this.stream = null; this.caps = {}; this.torch = false;
  }

  async start() {
    if (this.ready) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { this.error = 'no-media'; return false; }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
      });
      this.video.srcObject = this.stream;
      await this.video.play();
      this.ready = true;
      await this._tuneTrack();
      return true;
    } catch (e) { this.error = e.name || String(e); return false; }
  }

  get track() { return this.stream ? this.stream.getVideoTracks()[0] : null; }

  // ask the camera itself for continuous focus / exposure / white balance where supported
  async _tuneTrack() {
    const t = this.track; if (!t || !t.getCapabilities) return;
    try {
      const c = this.caps = t.getCapabilities() || {};
      const adv = {};
      if (c.focusMode && c.focusMode.includes('continuous')) adv.focusMode = 'continuous';
      if (c.exposureMode && c.exposureMode.includes('continuous')) adv.exposureMode = 'continuous';
      if (c.whiteBalanceMode && c.whiteBalanceMode.includes('continuous')) adv.whiteBalanceMode = 'continuous';
      if (Object.keys(adv).length) await t.applyConstraints({ advanced: [adv] });
    } catch (_) {}
  }

  get hasTorch() { return !!(this.caps && this.caps.torch); }

  async setTorch(on) {
    const t = this.track; if (!t || !this.hasTorch) return false;
    try { await t.applyConstraints({ advanced: [{ torch: !!on }] }); this.torch = !!on; return true; } catch (_) { return false; }
  }

  stop() {
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null; this.ready = false;
  }

  get aspect() { return this.video.videoWidth && this.video.videoHeight ? this.video.videoWidth / this.video.videoHeight : 16 / 9; }
}

const FS = `
precision highp float;
uniform sampler2D map; uniform vec2 texel; uniform float light;
uniform float enhance; uniform float black; uniform float white; uniform float gamma;
uniform float exposure; uniform float contrast; uniform float saturation; uniform float sharpen; uniform float denoise;
varying vec2 vUv;
vec3 S(vec2 o){ return texture2D(map, vUv + o * texel).rgb; }
float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
void main(){
  vec3 c = S(vec2(0.0));
  vec3 col = c;
  if (enhance > 0.5) {
    vec3 n1 = S(vec2( 1.5, 0.0)), n2 = S(vec2(-1.5, 0.0)), n3 = S(vec2(0.0, 1.5)), n4 = S(vec2(0.0, -1.5));
    // edge-preserving denoise: neighbours that look like the centre pixel are averaged in
    float k = 60.0;
    float w1 = exp(-k * dot(n1 - c, n1 - c)), w2 = exp(-k * dot(n2 - c, n2 - c)), w3 = exp(-k * dot(n3 - c, n3 - c)), w4 = exp(-k * dot(n4 - c, n4 - c));
    vec3 dn = (c + n1 * w1 + n2 * w2 + n3 * w3 + n4 * w4) / (1.0 + w1 + w2 + w3 + w4);
    col = mix(c, dn, denoise);
    // unsharp mask against the plain blur
    vec3 blur = (n1 + n2 + n3 + n4) * 0.25;
    col += (col - blur) * sharpen;
    // auto levels + exposure / low-light lift
    col = clamp((col - black) / max(white - black, 0.05), 0.0, 1.0);
    col = pow(col, vec3(gamma)) * exposure;
    col = (col - 0.5) * contrast + 0.5;
    float l = luma(col);
    col = mix(vec3(l), col, saturation);
    col = clamp(col, 0.0, 1.0);
  }
  col *= light;
  gl_FragColor = vec4(pow(col, vec3(2.2)), 1.0);
  #include <colorspace_fragment>
}`;

// Head-locked plane showing the camera image at its true angular size, so virtual
// objects and the room line up. `light` darkens the room (cinema lighting).
export class Passthrough {
  constructor(cam, head) {
    this.cam = cam;
    this.dist = 30; this.zoom = 1; this.light = 1;
    this.enh = { on: true, auto: true, exposure: 1.0, contrast: 1.08, saturation: 1.12, sharpen: 0.6, denoise: 0.5 };
    this._levels = { black: 0, white: 1, gamma: 1 };
    this.tex = new THREE.VideoTexture(cam.video);
    this.tex.colorSpace = THREE.NoColorSpace; // processed in display space
    this.tex.minFilter = THREE.LinearFilter; this.tex.magFilter = THREE.LinearFilter;
    const u = (v) => ({ value: v });
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: u(this.tex), texel: u(new THREE.Vector2(1 / 1280, 1 / 720)), light: u(1), enhance: u(1), black: u(0), white: u(1), gamma: u(1), exposure: u(1), contrast: u(1), saturation: u(1), sharpen: u(0), denoise: u(0) },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: FS, depthTest: false, depthWrite: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.mat);
    this.mesh.renderOrder = -100; this.mesh.frustumCulled = false;
    this.mesh.position.set(0, 0, -this.dist);
    head.add(this.mesh);
    // tiny canvas for scene statistics (auto levels)
    this.stat = document.createElement('canvas'); this.stat.width = 32; this.stat.height = 18;
    this.sctx = this.stat.getContext('2d', { willReadFrequently: true });
    this._lastStat = 0;
  }

  set visible(v) { this.mesh.visible = v && this.cam.ready; }
  get visible() { return this.mesh.visible; }

  _analyse() {
    const v = this.cam.video; if (v.readyState < 2) return;
    this.sctx.drawImage(v, 0, 0, 32, 18);
    const d = this.sctx.getImageData(0, 0, 32, 18).data, hist = new Uint32Array(64);
    let n = 0, sum = 0;
    for (let i = 0; i < d.length; i += 4) { const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255; hist[Math.min(63, (l * 64) | 0)]++; n++; sum += l; }
    const pct = (p) => { let acc = 0; for (let i = 0; i < 64; i++) { acc += hist[i]; if (acc >= p * n) return i / 63; } return 1; };
    let black = Math.min(pct(0.01), 0.25), white = Math.max(pct(0.995), black + 0.4);
    const mean = THREE.MathUtils.clamp((sum / n - black) / (white - black), 0.02, 0.98);
    // choose gamma so the average brightness lands near mid-grey: dark rooms get lifted
    const gamma = THREE.MathUtils.clamp(Math.log(0.46) / Math.log(mean), 0.45, 1.25);
    const L = this._levels, s = 0.45;
    L.black += (black - L.black) * s; L.white += (white - L.white) * s; L.gamma += (gamma - L.gamma) * s;
    this.sceneLuma = sum / n;
  }

  update() {
    if (!this.cam.ready) { this.mesh.visible = false; return; }
    const w = 2 * this.dist * Math.tan(CAM_HFOV / 2) * this.zoom;
    this.mesh.scale.set(w, w / this.cam.aspect, 1);
    const u = this.mat.uniforms, e = this.enh, now = performance.now();
    if (this.mesh.visible && e.on && e.auto && now - this._lastStat > 900) { this._lastStat = now; this._analyse(); }
    const vw = this.cam.video.videoWidth || 1280, vh = this.cam.video.videoHeight || 720;
    u.texel.value.set(1 / vw, 1 / vh);
    u.light.value = this.light; u.enhance.value = e.on ? 1 : 0;
    const L = e.auto ? this._levels : { black: 0, white: 1, gamma: 1 };
    u.black.value = L.black; u.white.value = L.white; u.gamma.value = L.gamma;
    u.exposure.value = e.exposure; u.contrast.value = e.contrast; u.saturation.value = e.saturation;
    u.sharpen.value = e.sharpen; u.denoise.value = e.denoise;
  }
}
