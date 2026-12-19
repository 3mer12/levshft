// Side-by-side stereo renderer with per-lens barrel pre-distortion for phone headsets.
import * as THREE from 'three';

export const HEADSETS = {
  shinecon_open:  { name: 'VR Shinecon',          fov: 92, k1: 0.22, k2: 0.10, lensSep: 63 },
  shinecon_audio: { name: 'VR Shinecon بسماعات',  fov: 96, k1: 0.26, k2: 0.14, lensSep: 63 },
  vrbox_aspheric: { name: 'VR Box (لاكروية)',      fov: 90, k1: 0.24, k2: 0.16, lensSep: 62 },
  vrbox_spherical:{ name: 'VR Box (كروية)',        fov: 86, k1: 0.34, k2: 0.24, lensSep: 62 },
};

const MM_PER_CSS_PX = 25.4 / 160; // Android: 1 css px ≈ 1 dp ≈ 1/160 inch

const distortVS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const distortFS = `
precision highp float;
uniform sampler2D tEye; uniform vec2 lensCenter; uniform float aspect; uniform float k1; uniform float k2; uniform float fit; uniform float enabled;
varying vec2 vUv;
void main(){
  vec2 ndc = vUv * 2.0 - 1.0;
  vec2 p = vec2((ndc.x - lensCenter.x) * aspect, ndc.y);
  float r2 = dot(p, p);
  float f = enabled > 0.5 ? (1.0 + k1 * r2 + k2 * r2 * r2) / fit : 1.0;
  vec2 q = p * f;
  vec2 t = vec2(q.x / aspect, q.y) * 0.5 + 0.5;
  if (t.x < 0.0 || t.x > 1.0 || t.y < 0.0 || t.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec4 c = texture2D(tEye, t);
  float edge = smoothstep(1.0, 0.92, max(abs(t.x * 2.0 - 1.0), abs(t.y * 2.0 - 1.0)));
  gl_FragColor = vec4(c.rgb * edge, 1.0);
  #include <colorspace_fragment>
}`;

export class StereoRenderer {
  constructor(renderer) {
    this.r = renderer;
    this.left = new THREE.PerspectiveCamera(90, 1, 0.05, 2000);
    this.right = new THREE.PerspectiveCamera(90, 1, 0.05, 2000);
    this.ipd = 0.063;          // metres, eye separation for rendering
    this.quality = 1.3;        // max render-target scale (user setting)
    this.dyn = 1.0;            // dynamic factor 0.55..1, lowered automatically when frames are slow
    this.distortion = true;
    this.profile = HEADSETS.vrbox_aspheric;
    this.mono = false;         // single full view (phone mode / preview)
    this.monoFov = 75;         // vertical FOV in mono
    const mk = () => new THREE.WebGLRenderTarget(4, 4, { samples: 4, colorSpace: THREE.SRGBColorSpace, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.rtL = mk(); this.rtR = mk();
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tEye: { value: null }, lensCenter: { value: new THREE.Vector2() }, aspect: { value: 1 }, k1: { value: 0 }, k2: { value: 0 }, fit: { value: 1 }, enabled: { value: 1 } },
      vertexShader: distortVS, fragmentShader: distortFS, depthTest: false, depthWrite: false,
    });
    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat));
    this.resize();
  }

  setProfile(p) { this.profile = p; this.resize(); }

  // called once per frame with the frame time; nudges resolution to hold a smooth frame rate
  adapt(ms) {
    this._acc = (this._acc || 0) + ms; this._n = (this._n || 0) + 1;
    const now = performance.now();
    if (!this._t) this._t = now;
    if (now - this._t < 1500) return;
    const avg = this._acc / this._n; this._acc = 0; this._n = 0; this._t = now;
    let d = this.dyn;
    if (avg > 19.5) d = Math.max(0.55, d - (avg > 28 ? 0.15 : 0.08));   // under ~50 fps → lower
    else if (avg < 15.5) d = Math.min(1, d + 0.05);                      // comfortably 60 → raise
    if (d !== this.dyn) { this.dyn = d; this.resize(); }
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight, pr = this.r.getPixelRatio();
    // eye buffers are sized in physical pixels; the lens magnifies the centre, so >1 keeps it sharp
    const k = this.quality * this.dyn, cap = 2048 / Math.max(w / 2 * pr, h * pr);
    const sc = Math.min(k, Math.max(cap, 0.5));
    const ew = Math.max(4, Math.round((w / 2) * pr * sc)), eh = Math.max(4, Math.round(h * pr * sc));
    if (ew !== this.rtL.width || eh !== this.rtL.height) { this.rtL.setSize(ew, eh); this.rtR.setSize(ew, eh); }
    const aspect = (w / 2) / h;
    for (const c of [this.left, this.right]) { c.fov = this.profile.fov; c.aspect = aspect; c.updateProjectionMatrix(); }
    // lens centre offset inside each half, in half-viewport NDC
    const W = w * MM_PER_CSS_PX, L = this.profile.lensSep;
    const off = THREE.MathUtils.clamp((W / 4 - L / 2) / (W / 4), -0.6, 0.6);
    this.lensOffset = off; // left lens shifts +off (toward centre), right lens -off
    this.aspect = aspect;
  }

  render(scene, head) {
    const r = this.r, w = window.innerWidth, h = window.innerHeight;
    head.updateMatrixWorld();
    if (this.mono) {
      const c = this.left; c.aspect = w / h; c.fov = this.monoFov; c.updateProjectionMatrix();
      head.matrixWorld.decompose(c.position, c.quaternion, c.scale);
      r.setRenderTarget(null); r.setViewport(0, 0, w, h); r.setScissorTest(false); r.render(scene, c);
      return;
    }
    const eyes = [[this.left, this.rtL, -1], [this.right, this.rtR, 1]];
    for (const [cam, rt, s] of eyes) {
      cam.position.set(s * this.ipd / 2, 0, 0).applyMatrix4(head.matrixWorld);
      cam.quaternion.setFromRotationMatrix(head.matrixWorld);
      cam.fov = this.profile.fov; cam.aspect = this.aspect; cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      r.setRenderTarget(rt); r.clear(); r.render(scene, cam);
    }
    r.setRenderTarget(null);
    r.setScissorTest(true);
    const u = this.mat.uniforms, p = this.profile;
    u.aspect.value = this.aspect; u.k1.value = p.k1; u.k2.value = p.k2;
    u.fit.value = 1 + p.k1 + p.k2; u.enabled.value = this.distortion ? 1 : 0;
    for (const [i, rt, lc] of [[0, this.rtL, this.lensOffset], [1, this.rtR, -this.lensOffset]]) {
      const x = i * w / 2;
      r.setViewport(x, 0, w / 2, h); r.setScissor(x, 0, w / 2, h);
      u.tEye.value = rt.texture; u.lensCenter.value.set(this.distortion ? lc : 0, 0);
      r.render(this.quadScene, this.quadCam);
    }
    r.setScissorTest(false);
  }
}
