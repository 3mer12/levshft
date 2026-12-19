// «Light Fortress»: mixed-reality defence game. Shadow creatures creep in from around your room;
// aim with your hand (or gaze) and pinch (or tap) to fire light at them before they reach the crystal.
import * as THREE from 'three';
import { Panel, C, text } from './ui.js';
import { sfx } from './audio.js';
import { arNum } from './cinema.js';

export class Game {
  constructor({ scene, head, toast }) {
    this.scene = scene; this.head = head; this.toast = toast;
    this.root = new THREE.Group(); this.root.visible = false; scene.add(this.root);
    this.root.add(new THREE.HemisphereLight(0xb8c8ff, 0x202030, 1.2));
    // crystal fortress
    this.crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), new THREE.MeshStandardMaterial({ color: 0x9ff6ff, emissive: 0x29e0c2, emissiveIntensity: 1.2, roughness: 0.2, metalness: 0.1, flatShading: true }));
    this.crystalLight = new THREE.PointLight(0x29e0c2, 3, 8);
    this.fort = new THREE.Group(); this.fort.add(this.crystal, this.crystalLight);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.015, 8, 64), new THREE.MeshBasicMaterial({ color: 0x7c5cff, toneMapped: false }));
    ring.rotation.x = Math.PI / 2; ring.position.y = -0.35; this.fort.add(ring); this.ring = ring;
    this.root.add(this.fort);
    // shared enemy assets
    this.enemyGeo = new THREE.IcosahedronGeometry(0.32, 1);
    this.enemyMat = new THREE.MeshStandardMaterial({ color: 0x0b0710, roughness: 0.9, emissive: 0x2a0018, emissiveIntensity: 0.6, flatShading: true });
    this.eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2950, toneMapped: false });
    this.boltMat = new THREE.MeshBasicMaterial({ color: 0xfff6c8, toneMapped: false });
    this.enemies = []; this.bolts = []; this.sparks = [];
    this.hud = new Panel({ w: 800, h: 110, width: 0.62, radius: 55, bg: 'rgba(10,10,20,0.6)', onDraw: (ctx) => {
      text(ctx, `النقاط ${arNum(this.score)}`, 770, 56, { size: 38, weight: 700, align: 'right', color: C.acc2 });
      text(ctx, `الموجة ${arNum(this.wave)}`, 400, 56, { size: 34, weight: 700 });
      text(ctx, '♥'.repeat(Math.max(0, this.hp)), 30, 58, { size: 40, align: 'left', dir: 'ltr', color: C.danger });
    } });
    this.hud.mesh.userData.interactive = null; this.hud.mesh.position.set(0, 0.42, -1.8); this.hud.mat.depthTest = false; this.hud.mesh.renderOrder = 40;
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(4, 3), new THREE.MeshBasicMaterial({ color: 0xff0030, transparent: true, opacity: 0, depthTest: false }));
    this.flash.position.z = -1; this.flash.renderOrder = 60;
    this.over = null; this.state = 'idle';
    // the whole play area is a target so a tap/pinch anywhere fires
    this.catcher = new THREE.Mesh(new THREE.SphereGeometry(30, 16, 12), new THREE.MeshBasicMaterial({ side: THREE.BackSide, visible: false }));
    this.catcher.userData.interactive = this; this.root.add(this.catcher); this.mesh = this.catcher;
  }

  start(headYaw = 0) {
    this.clear();
    this.score = 0; this.wave = 0; this.hp = 5; this.state = 'play'; this.spawnLeft = 0; this.spawnT = 0; this.forward = headYaw;
    this.fort.position.set(Math.sin(-headYaw) * 2.2, -0.55, -Math.cos(headYaw) * 2.2);
    this.root.visible = true; this.head.add(this.hud.mesh); this.head.add(this.flash);
    this.nextWave();
  }

  stop() { this.state = 'idle'; this.root.visible = false; this.hud.mesh.removeFromParent(); this.flash.removeFromParent(); this.clear(); }

  clear() {
    for (const e of this.enemies) e.mesh.removeFromParent(); for (const b of this.bolts) b.mesh.removeFromParent(); for (const s of this.sparks) s.removeFromParent();
    this.enemies = []; this.bolts = []; this.sparks = [];
    if (this.over) { this.over.mesh.removeFromParent(); this.over = null; }
  }

  nextWave() {
    this.wave++; this.spawnLeft = 3 + this.wave * 2; this.spawnT = 1.2;
    this.toast.show(`الموجة ${arNum(this.wave)}`, 1500); sfx('wave'); this.hud.dirty = true;
  }

  spawn() {
    const a = this.forward + (Math.random() - 0.5) * Math.PI * 1.5, r = 11 + Math.random() * 4;
    const m = new THREE.Mesh(this.enemyGeo, this.enemyMat);
    for (const sx of [-0.11, 0.11]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), this.eyeMat); e.position.set(sx, 0.06, 0.28); m.add(e); }
    m.position.set(Math.sin(-a) * r, -0.2 + Math.random() * 1.4, -Math.cos(a) * r);
    this.root.add(m);
    this.enemies.push({ mesh: m, speed: 0.7 + this.wave * 0.18 + Math.random() * 0.3, phase: Math.random() * 6, hp: this.wave > 3 && Math.random() < 0.3 ? 2 : 1 });
  }

  fire(origin, dir) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), this.boltMat);
    // halo instead of a real light: adding lights at runtime forces shader recompiles (stutter)
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe28a, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    m.add(glow);
    m.position.copy(origin).addScaledVector(dir, 0.3);
    this.root.add(m); this.bolts.push({ mesh: m, dir: dir.clone(), life: 1.6 }); sfx('zap');
  }

  burst(pos, color = 0xff4d6d) {
    for (let i = 0; i < 14; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 4), new THREE.MeshBasicMaterial({ color, transparent: true, toneMapped: false }));
      s.position.copy(pos); s.userData.v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).multiplyScalar(4); s.userData.life = 0.7;
      this.root.add(s); this.sparks.push(s);
    }
  }

  onPointer(type, hit, p) {
    if (this.state !== 'play') return false;
    if (type === 'down') { this.fire(p.origin, p.dir); return true; }
    return type === 'hover' || type === 'up' || type === 'move';
  }

  gameOver() {
    this.state = 'over'; sfx('hurt');
    const p = this.over = new Panel({ w: 900, h: 460, width: 1.4, onDraw: (ctx) => {
      text(ctx, 'سقطت قلعة الضوء', 450, 90, { size: 56, weight: 700, color: C.danger });
      text(ctx, `نقاطك: ${arNum(this.score)} · وصلت إلى الموجة ${arNum(this.wave)}`, 450, 180, { size: 36 });
    } });
    p.button('again', 470, 290, 390, 110, 'العب مرة أخرى', () => this.start(this.forward), { fill: C.acc });
    p.button('exit', 40, 290, 390, 110, 'القائمة', () => this.onExit && this.onExit());
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.head.quaternion); f.y = 0; f.normalize();
    p.mesh.position.copy(f.multiplyScalar(2.2)); p.mesh.lookAt(0, 0, 0); this.root.add(p.mesh);
  }

  update(dt, t) {
    if (!this.root.visible) return;
    this.crystal.rotation.y += dt * 0.8; this.crystal.position.y = Math.sin(t * 1.5) * 0.05;
    this.ring.scale.setScalar(1 + Math.sin(t * 3) * 0.05);
    this.hud.update(); if (this.over) this.over.update();
    this.flash.material.opacity = Math.max(0, this.flash.material.opacity - dt * 1.5);
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i]; s.userData.life -= dt; s.position.addScaledVector(s.userData.v, dt); s.material.opacity = Math.max(0, s.userData.life / 0.7);
      if (s.userData.life <= 0) { s.removeFromParent(); this.sparks.splice(i, 1); }
    }
    if (this.state !== 'play') return;
    if (this.spawnLeft > 0) { this.spawnT -= dt; if (this.spawnT <= 0) { this.spawn(); this.spawnLeft--; this.spawnT = Math.max(0.5, 1.6 - this.wave * 0.1); } }
    else if (!this.enemies.length) this.nextWave();
    const target = this.fort.position;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i], m = e.mesh;
      const to = target.clone().sub(m.position), d = to.length();
      m.position.addScaledVector(to.normalize(), e.speed * dt);
      m.position.y += Math.sin(t * 3 + e.phase) * 0.004;
      m.lookAt(target); m.rotation.z = Math.sin(t * 4 + e.phase) * 0.2;
      m.scale.setScalar(1 + Math.sin(t * 6 + e.phase) * 0.06);
      if (d < 0.45) { m.removeFromParent(); this.enemies.splice(i, 1); this.hp--; this.flash.material.opacity = 0.35; sfx('hurt'); this.hud.dirty = true; this.burst(m.position, 0x7c5cff); if (this.hp <= 0) return this.gameOver(); }
    }
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i]; b.life -= dt; b.mesh.position.addScaledVector(b.dir, 22 * dt);
      let hitE = -1;
      for (let j = 0; j < this.enemies.length; j++) if (this.enemies[j].mesh.position.distanceTo(b.mesh.position) < 0.55) { hitE = j; break; }
      if (hitE >= 0) {
        const e = this.enemies[hitE]; e.hp--;
        if (e.hp <= 0) { this.burst(e.mesh.position); e.mesh.removeFromParent(); this.enemies.splice(hitE, 1); this.score += 10 * this.wave; sfx('boom'); this.hud.dirty = true; }
        else this.burst(e.mesh.position, 0xffd166);
        b.life = 0;
      }
      if (b.life <= 0) { b.mesh.removeFromParent(); this.bolts.splice(i, 1); }
    }
  }
}
