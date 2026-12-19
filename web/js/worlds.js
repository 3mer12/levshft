// Procedural 360° worlds (rendered at the display's full resolution, so they stay sharp at any size)
// plus the user's own 360 photos/videos.
import * as THREE from 'three';

const FLOOR = -1.4;
const skyVS = 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position.z = gl_Position.w; }';
const NOISE = `
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float h31(vec3 p){ p = fract(p*vec3(.1031,.11369,.13787)); p += dot(p, p.yzx+19.19); return fract((p.x+p.y)*p.z); }
float n3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*n3(p); p*=2.03; a*=0.5; } return s; }
float stars(vec3 d, float dens, float t){ vec3 c = floor(d*dens); float h = h31(c); vec3 f = fract(d*dens)-0.5;
  float s = smoothstep(0.08, 0.0, length(f)) * step(0.985, h); return s * (0.6 + 0.4*sin(t*2.0 + h*40.0)); }
`;

function sky(fs, uniforms = {}) {
  const m = new THREE.ShaderMaterial({ uniforms: { t: { value: 0 }, ...uniforms }, vertexShader: skyVS, fragmentShader: `precision highp float; uniform float t; varying vec3 vDir;\n${NOISE}\n${fs}`, side: THREE.BackSide, depthWrite: false });
  const s = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), m); s.renderOrder = -50; s.frustumCulled = false;
  return s;
}

function glowSprite(color, size) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.PointsMaterial({ map: new THREE.CanvasTexture(cv), color, size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
}

// ── night forest ──
function forest() {
  const g = new THREE.Group();
  const s = sky(`void main(){ vec3 d = normalize(vDir); float y = d.y;
    vec3 col = mix(vec3(0.05,0.08,0.16), vec3(0.005,0.01,0.03), smoothstep(0.0, 0.7, y));
    col += vec3(0.08,0.12,0.2) * exp(-abs(y)*9.0);
    col += vec3(1.0) * stars(d, 260.0, t) * smoothstep(0.05, 0.3, y);
    vec3 md = normalize(vec3(0.5, 0.42, -0.75)); float m = dot(d, md);
    col += vec3(0.95,0.95,0.85) * smoothstep(0.9993, 0.9996, m) + vec3(0.3,0.35,0.5) * pow(max(m,0.0), 180.0);
    gl_FragColor = vec4(col, 1.0);\n#include <colorspace_fragment>\n }`);
  g.add(s);
  g.add(new THREE.HemisphereLight(0x5a6f9e, 0x0b130c, 0.9));
  const moon = new THREE.DirectionalLight(0xbfd0ff, 1.0); moon.position.set(5, 4.2, -7.5); g.add(moon);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(300, 64), new THREE.MeshLambertMaterial({ color: 0x0f1f13 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = FLOOR; g.add(ground);
  // trees: three stacked cones + trunk, instanced
  const N = 420, dummy = new THREE.Object3D();
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.18, 1.6, 6), new THREE.MeshLambertMaterial({ color: 0x2a1c12 }), N);
  const cones = [0, 1, 2].map(i => new THREE.InstancedMesh(new THREE.ConeGeometry(1.4 - i * 0.35, 2.2 - i * 0.3, 7), new THREE.MeshLambertMaterial({ color: new THREE.Color().setHSL(0.36, 0.45, 0.12 + i * 0.03) }), N));
  let k = 0;
  while (k < N) {
    const a = Math.random() * Math.PI * 2, r = 4.5 + Math.pow(Math.random(), 0.7) * 90, sc = 0.8 + Math.random() * 1.4;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    dummy.position.set(x, FLOOR + 0.8 * sc, z); dummy.scale.setScalar(sc); dummy.rotation.y = Math.random() * 6; dummy.updateMatrix(); trunk.setMatrixAt(k, dummy.matrix);
    cones.forEach((c, i) => { dummy.position.set(x, FLOOR + (1.9 + i * 1.0) * sc, z); dummy.updateMatrix(); c.setMatrixAt(k, dummy.matrix); });
    k++;
  }
  g.add(trunk, ...cones);
  // fireflies
  const F = 260, pos = new Float32Array(F * 3), seed = new Float32Array(F);
  for (let i = 0; i < F; i++) { const a = Math.random() * 6.28, r = 2 + Math.random() * 25; pos.set([Math.cos(a) * r, FLOOR + 0.3 + Math.random() * 2.5, Math.sin(a) * r], i * 3); seed[i] = Math.random() * 100; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const fm = glowSprite(0xd8ff7a, 0.22);
  fm.onBeforeCompile = (sh) => {
    sh.uniforms.t = { value: 0 }; fm.userData.sh = sh;
    sh.vertexShader = 'uniform float t; attribute float seed; varying float vB;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += vec3(sin(t*0.4+seed)*0.6, sin(t*0.7+seed*1.3)*0.3, cos(t*0.5+seed)*0.6); vB = 0.5+0.5*sin(t*2.0+seed*3.0);');
    sh.fragmentShader = 'varying float vB;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.a *= vB;');
  };
  const ff = new THREE.Points(geo, fm); ff.frustumCulled = false; g.add(ff);
  return { name: 'غابة ليلية', group: g, fog: new THREE.FogExp2(0x070c18, 0.03), update(t) { s.material.uniforms.t.value = t; if (fm.userData.sh) fm.userData.sh.uniforms.t.value = t; } };
}

// ── desert at sunset ──
function desert() {
  const g = new THREE.Group();
  const s = sky(`void main(){ vec3 d = normalize(vDir); float y = d.y;
    vec3 top = vec3(0.16,0.12,0.38), mid = vec3(0.85,0.42,0.38), hor = vec3(1.0,0.72,0.38);
    vec3 col = mix(hor, mid, smoothstep(0.0, 0.18, y)); col = mix(col, top, smoothstep(0.15, 0.7, y));
    vec3 sd = normalize(vec3(-0.6, 0.06, -0.8)); float m = max(dot(d, sd), 0.0);
    col += vec3(1.0,0.85,0.6) * smoothstep(0.9985, 0.999, m) + vec3(1.0,0.5,0.2) * pow(m, 30.0) * 0.6;
    col += stars(d, 220.0, t) * smoothstep(0.35, 0.7, y) * 0.8;
    float cl = fbm(vec3(d.xz/(d.y+0.15)*2.0, t*0.02)); col = mix(col, vec3(1.0,0.6,0.55), smoothstep(0.55,0.8,cl)*smoothstep(0.02,0.25,y)*0.5);
    if (y < 0.0) col = vec3(0.55,0.32,0.2);
    gl_FragColor = vec4(col, 1.0);\n#include <colorspace_fragment>\n }`);
  g.add(s);
  g.add(new THREE.HemisphereLight(0xffb38a, 0x6b3a2a, 1.1));
  const sun = new THREE.DirectionalLight(0xffa060, 2.2); sun.position.set(-6, 0.9, -8); g.add(sun);
  const geo = new THREE.PlaneGeometry(500, 500, 160, 160); geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
    let y = Math.sin(x * 0.045 + Math.sin(z * 0.02) * 2) * 3.2 + Math.sin(z * 0.06 + x * 0.01) * 1.6 + Math.sin((x + z) * 0.11) * 0.5;
    y *= THREE.MathUtils.smoothstep(r, 3, 30);
    p.setY(i, FLOOR + y);
  }
  geo.computeVertexNormals();
  g.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0xd99a62 })));
  return { name: 'صحراء عند الغروب', group: g, fog: new THREE.Fog(0xe39a6a, 40, 260), update(t) { s.material.uniforms.t.value = t; } };
}

// ── deep space ──
function space() {
  const g = new THREE.Group();
  const s = sky(`void main(){ vec3 d = normalize(vDir);
    float n = fbm(d*2.2 + vec3(0.0, 0.0, t*0.005)); float n2 = fbm(d*4.0 + 7.0);
    vec3 col = vec3(0.0);
    col += vec3(0.45,0.12,0.6) * smoothstep(0.45, 0.85, n) * 0.9;
    col += vec3(0.05,0.45,0.6) * smoothstep(0.55, 0.9, n2) * 0.7;
    col += stars(d, 320.0, t) + stars(d.zxy, 140.0, t*0.7) * 1.2;
    gl_FragColor = vec4(col, 1.0);\n#include <colorspace_fragment>\n }`);
  g.add(s);
  g.add(new THREE.AmbientLight(0x223355, 0.6));
  const star = new THREE.DirectionalLight(0xfff1dd, 2.4); star.position.set(-10, 3, 4); g.add(star);
  const pm = new THREE.ShaderMaterial({
    uniforms: { t: { value: 0 }, L: { value: star.position.clone().normalize() } },
    vertexShader: 'varying vec3 vN; varying vec3 vP; void main(){ vN = normalize(mat3(modelMatrix)*normal); vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `precision highp float; uniform float t; uniform vec3 L; varying vec3 vN; varying vec3 vP;\n${NOISE}\n void main(){ vec3 p = normalize(vP);
      float b = sin(p.y*18.0 + fbm(p*3.0+t*0.01)*5.0); vec3 c = mix(vec3(0.85,0.6,0.4), vec3(0.6,0.35,0.25), b*0.5+0.5);
      c = mix(c, vec3(0.95,0.9,0.8), smoothstep(0.6,0.9,fbm(p*6.0)));
      float l = max(dot(vN, L), 0.0); float rim = pow(1.0 - abs(dot(vN, normalize(cameraPosition - vP))), 3.0);
      gl_FragColor = vec4(c*(0.06+l) + vec3(0.3,0.5,1.0)*rim*0.3, 1.0);\n#include <colorspace_fragment>\n }`,
  });
  const planet = new THREE.Mesh(new THREE.SphereGeometry(14, 64, 32), pm); planet.position.set(18, 4, -45); g.add(planet);
  const ringGeo = new THREE.RingGeometry(18, 28, 96);
  const rm = new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'varying vec2 vP; void main(){ float r = length(vP); float a = 0.5+0.5*sin(r*3.0)*sin(r*0.9); gl_FragColor = vec4(vec3(0.85,0.75,0.6)*a, 0.55*a*smoothstep(18.0,19.5,r)*smoothstep(28.0,26.0,r));\n#include <colorspace_fragment>\n }' });
  const ring = new THREE.Mesh(ringGeo, rm); ring.position.copy(planet.position); ring.rotation.set(-1.2, 0.2, 0.3); g.add(ring);
  const A = 140, ast = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0x8a8178, flatShading: true }), A), dm = new THREE.Object3D();
  const ad = [];
  for (let i = 0; i < A; i++) { const a = Math.random() * 6.28, r = 8 + Math.random() * 60; ad.push({ a, r, y: (Math.random() - 0.5) * 20, s: 0.1 + Math.random() * 0.8, w: (Math.random() - 0.5) * 0.02 }); }
  g.add(ast);
  return { name: 'الفضاء', group: g, fog: null, update(t) {
    s.material.uniforms.t.value = t; pm.uniforms.t.value = t; planet.rotation.y = t * 0.02;
    ad.forEach((o, i) => { const a = o.a + t * o.w; dm.position.set(Math.cos(a) * o.r, o.y, Math.sin(a) * o.r); dm.rotation.set(t * o.w * 20, t * o.w * 15, 0); dm.scale.setScalar(o.s); dm.updateMatrix(); ast.setMatrixAt(i, dm.matrix); });
    ast.instanceMatrix.needsUpdate = true;
  } };
}

// ── ocean ──
function ocean() {
  const g = new THREE.Group();
  const s = sky(`void main(){ vec3 d = normalize(vDir); float y = d.y;
    vec3 col = mix(vec3(0.75,0.88,0.98), vec3(0.18,0.45,0.85), smoothstep(0.0, 0.6, y));
    vec3 sd = normalize(vec3(0.3, 0.35, -0.9)); float m = max(dot(d, sd), 0.0);
    col += vec3(1.0,0.95,0.8) * (smoothstep(0.9988, 0.9992, m) + pow(m, 60.0) * 0.4);
    float cl = fbm(vec3(d.xz/(d.y+0.12)*1.5 + vec2(t*0.01, 0.0), 1.0)); col = mix(col, vec3(1.0), smoothstep(0.5,0.75,cl)*smoothstep(0.02,0.2,y)*0.85);
    if (y < 0.0) col = vec3(0.1,0.3,0.45);
    gl_FragColor = vec4(col, 1.0);\n#include <colorspace_fragment>\n }`);
  g.add(s);
  const wm = new THREE.ShaderMaterial({ uniforms: { t: { value: 0 } },
    vertexShader: `uniform float t; varying vec3 vW; varying vec3 vN;
      void main(){ vec3 p = position; float w1 = sin(p.x*0.18 + t*1.1)*0.35, w2 = sin(p.z*0.23 + p.x*0.07 + t*1.4)*0.25, w3 = sin((p.x-p.z)*0.5 + t*2.1)*0.08;
        p.y += w1 + w2 + w3;
        float dx = cos(p.x*0.18+t*1.1)*0.063 + cos(p.z*0.23+p.x*0.07+t*1.4)*0.0175 + cos((p.x-p.z)*0.5+t*2.1)*0.04;
        float dz = cos(p.z*0.23+p.x*0.07+t*1.4)*0.0575 - cos((p.x-p.z)*0.5+t*2.1)*0.04;
        vN = normalize(vec3(-dx, 1.0, -dz)); vec4 wp = modelMatrix*vec4(p,1.0); vW = wp.xyz; gl_Position = projectionMatrix*viewMatrix*wp; }`,
    fragmentShader: `varying vec3 vW; varying vec3 vN; void main(){ vec3 v = normalize(cameraPosition - vW);
      float fr = pow(1.0 - max(dot(v, vN), 0.0), 4.0); vec3 deep = vec3(0.02,0.18,0.3), skyc = vec3(0.6,0.8,0.95);
      vec3 sd = normalize(vec3(0.3, 0.35, -0.9)); float sp = pow(max(dot(reflect(-v, vN), sd), 0.0), 120.0);
      vec3 c = mix(deep, skyc, clamp(fr*1.4,0.0,1.0)) + vec3(1.0,0.95,0.8)*sp*1.5;
      float fog = smoothstep(60.0, 380.0, length(vW.xz)); c = mix(c, vec3(0.7,0.85,0.95), fog);
      gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n }` });
  const geo = new THREE.PlaneGeometry(800, 800, 220, 220); geo.rotateX(-Math.PI / 2);
  const sea = new THREE.Mesh(geo, wm); sea.position.y = FLOOR - 1.2; sea.frustumCulled = false; g.add(sea);
  // small wooden deck to stand on
  g.add(new THREE.HemisphereLight(0xcfe8ff, 0x3a5060, 1.2));
  const sun = new THREE.DirectionalLight(0xfff3d6, 1.6); sun.position.set(3, 4, -9); g.add(sun);
  const deck = new THREE.Group();
  for (let i = -3; i <= 3; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 4), new THREE.MeshLambertMaterial({ color: i % 2 ? 0x8a5a36 : 0x7a4e2e })); b.position.set(i * 0.44, FLOOR - 0.04, 0); deck.add(b); }
  for (const [x, z] of [[-1.4, -1.8], [1.4, -1.8], [-1.4, 1.8], [1.4, 1.8]]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.5, 8), new THREE.MeshLambertMaterial({ color: 0x4d3220 })); p.position.set(x, FLOOR - 1.2, z); deck.add(p); }
  g.add(deck);
  return { name: 'المحيط', group: g, fog: null, update(t) { s.material.uniforms.t.value = t; wm.uniforms.t.value = t; } };
}

// ── user's own 360 photo or video (equirectangular) ──
function media360(item) {
  const g = new THREE.Group();
  let tex, el = null;
  if (item.kind === 'video') {
    el = document.createElement('video'); el.src = item.url; el.loop = true; el.playsInline = true; el.setAttribute('playsinline', ''); el.play().catch(() => {});
    tex = new THREE.VideoTexture(el);
  } else { tex = new THREE.TextureLoader().load(item.url); }
  tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.SphereGeometry(400, 96, 48); geo.scale(-1, 1, 1);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, depthWrite: false })); m.renderOrder = -50; m.rotation.y = -Math.PI / 2;
  g.add(m);
  return { name: item.name, group: g, fog: null, update() {}, dispose() { if (el) { el.pause(); el.removeAttribute('src'); el.load(); } tex.dispose(); } };
}

// ── dark lounge: used for the cinema when the room camera is off ──
function lounge() {
  const g = new THREE.Group();
  const s = sky(`void main(){ vec3 d = normalize(vDir); vec3 col = mix(vec3(0.03,0.03,0.06), vec3(0.0), smoothstep(-0.2, 0.6, d.y)); gl_FragColor = vec4(col,1.0);\n#include <colorspace_fragment>\n }`);
  g.add(s);
  const fm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'varying vec2 vP; void main(){ vec2 g = abs(fract(vP*0.5)-0.5); float l = 1.0 - smoothstep(0.0, 0.03, min(g.x,g.y)); float f = exp(-length(vP)*0.12); gl_FragColor = vec4(vec3(0.35,0.3,0.9)*(l*0.6+0.15)*f, f);\n#include <colorspace_fragment>\n }' });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), fm); floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR; g.add(floor);
  return { name: 'الصالة', group: g, fog: null, update() {} };
}

export const WORLD_LIST = [
  { id: 'forest', name: 'غابة ليلية', make: forest },
  { id: 'desert', name: 'صحراء عند الغروب', make: desert },
  { id: 'space', name: 'الفضاء', make: space },
  { id: 'ocean', name: 'المحيط', make: ocean },
];

export class Worlds {
  constructor(scene, renderer) { this.scene = scene; this.renderer = renderer; this.current = null; this.cache = {}; }

  // render the procedural sky once into a cube map: same look, a fraction of the per-frame GPU cost
  _bake(w) {
    if (w.bg !== undefined || !this.renderer) return;
    const sky = w.group.children.find(o => o.isMesh && o.renderOrder === -50 && o.material.uniforms && o.material.uniforms.t);
    if (!sky) { w.bg = null; return; }
    const rt = new THREE.WebGLCubeRenderTarget(1024, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const cc = new THREE.CubeCamera(1, 2000, rt), tmp = new THREE.Scene();
    sky.material.uniforms.t.value = 3.0;
    tmp.add(sky); cc.update(this.renderer, tmp); w.group.add(sky);
    sky.visible = false; w.bg = rt.texture;
  }

  show(id, item) {
    this.hide();
    let w;
    if (id === 'media') w = media360(item);
    else if (id === 'lounge') w = this.cache.lounge || (this.cache.lounge = lounge());
    else { w = this.cache[id] || (this.cache[id] = WORLD_LIST.find(x => x.id === id).make()); }
    this.current = w; this.currentId = id;
    this._bake(w);
    this.scene.add(w.group); this.scene.fog = w.fog || null; this.scene.background = w.bg || null;
    return w;
  }

  hide() {
    if (!this.current) return;
    this.current.group.removeFromParent();
    if (this.current.dispose) this.current.dispose();
    this.current = null; this.currentId = null; this.scene.fog = null; this.scene.background = null;
  }

  update(t) { if (this.current) this.current.update(t); }
}
