import * as THREE from 'three';
// Shared WebAudio context: per-screen spatial audio chains and synthesized sound effects.
let ctx = null;

export function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    ctx.listener.positionX && (ctx.listener.positionX.value = 0);
  }
  return ctx;
}

export function resumeAudio() { const a = audio(); if (a.state !== 'running') a.resume(); }

export function setListener(head) {
  const a = audio(), l = a.listener;
  const F = new THREE.Vector3(0, 0, -1).applyQuaternion(head.quaternion), U = new THREE.Vector3(0, 1, 0).applyQuaternion(head.quaternion), t = a.currentTime;
  if (l.forwardX) {
    l.forwardX.setTargetAtTime(F.x, t, 0.02); l.forwardY.setTargetAtTime(F.y, t, 0.02); l.forwardZ.setTargetAtTime(F.z, t, 0.02);
    l.upX.setTargetAtTime(U.x, t, 0.02); l.upY.setTargetAtTime(U.y, t, 0.02); l.upZ.setTargetAtTime(U.z, t, 0.02);
  } else if (l.setOrientation) l.setOrientation(F.x, F.y, F.z, U.x, U.y, U.z);
}

// gain → panner → out, one per screen
export function makeChain() {
  const a = audio();
  const gain = a.createGain();
  const pan = a.createPanner();
  pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = 4; pan.rolloffFactor = 0.6;
  gain.connect(pan).connect(a.destination);
  return { gain, pan, setPos(v) { if (pan.positionX) { pan.positionX.value = v.x; pan.positionY.value = v.y; pan.positionZ.value = v.z; } else pan.setPosition(v.x, v.y, v.z); } };
}

// soft generative chord used by demo screens so per-screen volume is audible
export function demoTone(dest, root = 220) {
  const a = audio(), nodes = [];
  const out = a.createGain(); out.gain.value = 0.12; out.connect(dest);
  [1, 1.25, 1.5, 2].forEach((m, i) => {
    const o = a.createOscillator(); o.type = i % 2 ? 'sine' : 'triangle'; o.frequency.value = root * m;
    const g = a.createGain(); g.gain.value = 0.0;
    const lfo = a.createOscillator(); lfo.frequency.value = 0.07 + i * 0.05;
    const lg = a.createGain(); lg.gain.value = 0.18; lfo.connect(lg).connect(g.gain);
    o.connect(g).connect(out); o.start(); lfo.start(); nodes.push(o, lfo);
  });
  return { stop() { nodes.forEach(n => { try { n.stop(); } catch (_) {} }); out.disconnect(); }, out };
}

export function sfx(kind) {
  const a = audio(), t = a.currentTime;
  const g = a.createGain(); g.connect(a.destination);
  if (kind === 'click') {
    const o = a.createOscillator(); o.frequency.setValueAtTime(880, t); o.frequency.exponentialRampToValueAtTime(1320, t + 0.05);
    g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09); o.connect(g); o.start(t); o.stop(t + 0.1);
  } else if (kind === 'zap') {
    const o = a.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(1400, t); o.frequency.exponentialRampToValueAtTime(220, t + 0.18);
    g.gain.setValueAtTime(0.09, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2); o.connect(g); o.start(t); o.stop(t + 0.21);
  } else if (kind === 'boom') {
    const n = a.createBufferSource(), b = a.createBuffer(1, a.sampleRate * 0.4, a.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.5);
    n.buffer = b; const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    g.gain.value = 0.35; n.connect(f).connect(g); n.start(t);
  } else if (kind === 'hurt') {
    const o = a.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(60, t + 0.35);
    g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4); o.connect(g); o.start(t); o.stop(t + 0.41);
  } else if (kind === 'wave') {
    [523, 659, 784].forEach((f, i) => { const o = a.createOscillator(); o.frequency.value = f; const gg = a.createGain(); gg.gain.setValueAtTime(0.0001, t + i * 0.12); gg.gain.exponentialRampToValueAtTime(0.08, t + i * 0.12 + 0.02); gg.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.3); o.connect(gg).connect(a.destination); o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.32); });
  }
}
