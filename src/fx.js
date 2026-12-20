// Effects: GPU billboard particles (smoke, fire, sparks, splashes, dust), skid marks, explosion debris & flash.
import * as THREE from 'three';
import { G } from './game.js';
import { T } from './textures.js';

const PVS = /* glsl */`
attribute vec3 iPos; attribute vec4 iCol; attribute vec2 iSR;
varying vec2 vUv; varying vec4 vCol;
#include <fog_pars_vertex>
void main(){
  vUv = uv; vCol = iCol;
  vec4 mvPosition = viewMatrix * vec4(iPos, 1.0);
  float c = cos(iSR.y), s = sin(iSR.y);
  vec2 p = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * iSR.x;
  mvPosition.xy += p;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const PFS = /* glsl */`
uniform sampler2D map;
varying vec2 vUv; varying vec4 vCol;
#include <fog_pars_fragment>
void main(){
  vec4 t = texture2D(map, vUv);
  gl_FragColor = vec4(vCol.rgb, t.a * vCol.a);
  if (gl_FragColor.a < 0.004) discard;
  #include <fog_fragment>
}`;

class Particles {
  constructor(max, additive) {
    this.max = max;
    this.n = 0;
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.attributes.position = base.attributes.position;
    g.attributes.uv = base.attributes.uv;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.sr = new Float32Array(max * 2);
    this.aPos = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aSR = new THREE.InstancedBufferAttribute(this.sr, 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iCol', this.aCol); g.setAttribute('iSR', this.aSR);
    g.instanceCount = 0;
    this.geo = g;
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: T.puff } }]),
      vertexShader: PVS, fragmentShader: PFS, transparent: true, depthWrite: false, fog: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    mat.uniforms.map.value = T.puff;
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 6 : 5;
    // simulation state
    this.p = [];
  }
  spawn(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag = 1, grav = 0, rot = 0) {
    if (this.p.length >= this.max) this.p.shift();
    this.p.push({ x, y, z, vx, vy, vz, t: 0, life, s0, s1, r, g, b, a, drag, grav, rot: Math.random() * 6.28, vr: rot });
  }
  update(dt) {
    const P = this.p;
    let j = 0;
    for (let i = 0; i < P.length; i++) {
      const q = P[i];
      q.t += dt;
      if (q.t >= q.life) continue;
      const k = Math.exp(-q.drag * dt);
      q.vx *= k; q.vz *= k; q.vy = q.vy * k - q.grav * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      if (q.grav > 0 && q.y < 0.02) { q.y = 0.02; q.vy *= -0.3; q.vx *= 0.6; q.vz *= 0.6; }
      q.rot += q.vr * dt;
      P[j++] = q;
    }
    P.length = j;
    const n = Math.min(j, this.max);
    for (let i = 0; i < n; i++) {
      const q = P[i];
      const f = q.t / q.life;
      this.pos[i * 3] = q.x; this.pos[i * 3 + 1] = q.y; this.pos[i * 3 + 2] = q.z;
      const fade = f < 0.1 ? f / 0.1 : 1 - (f - 0.1) / 0.9;
      this.col[i * 4] = q.r; this.col[i * 4 + 1] = q.g; this.col[i * 4 + 2] = q.b; this.col[i * 4 + 3] = q.a * fade;
      this.sr[i * 2] = q.s0 + (q.s1 - q.s0) * f; this.sr[i * 2 + 1] = q.rot;
    }
    this.geo.instanceCount = n;
    this.aPos.needsUpdate = true; this.aCol.needsUpdate = true; this.aSR.needsUpdate = true;
  }
  clear() { this.p.length = 0; this.geo.instanceCount = 0; }
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.smokeP = new Particles(900, false);
    this.fireP = new Particles(700, true);
    scene.add(this.smokeP.mesh, this.fireP.mesh);
    // skid marks
    this.skidMax = 2400;
    const sg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.skidMat = new THREE.MeshBasicMaterial({ color: 0x101010, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.skidMesh = new THREE.InstancedMesh(sg, this.skidMat, this.skidMax);
    this.skidMesh.count = 0;
    this.skidMesh.frustumCulled = false;
    this.skidMesh.renderOrder = 1;
    scene.add(this.skidMesh);
    this.skidI = 0; this.skidN = 0;
    this.skidLast = new Map();
    // debris
    this.debMax = 120;
    this.debMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.9 }), this.debMax);
    this.debMesh.count = 0;
    this.debMesh.castShadow = true;
    this.debMesh.frustumCulled = false;
    scene.add(this.debMesh);
    this.deb = [];
    // shared flash light (never added/removed, to avoid shader recompiles)
    this.flash = new THREE.PointLight(0xffa040, 0, 60, 1.5);
    this.flash.position.set(0, -100, 0);
    scene.add(this.flash);
    this.flashT = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3();
  }

  smoke(x, y, z, dark) {
    const c = dark ? 0.08 + Math.random() * 0.06 : 0.55 + Math.random() * 0.15;
    this.smokeP.spawn(x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.6, 1.2 + Math.random() * 0.8, (Math.random() - 0.5) * 0.6,
      2.2 + Math.random() * 1.5, 0.6, 3.2 + Math.random() * 1.5, c, c, c * 1.02, dark ? 0.55 : 0.35, 0.4, -0.15, (Math.random() - 0.5) * 0.8);
  }
  exhaust(x, y, z, amt) {
    if (Math.random() > amt) return;
    this.smokeP.spawn(x, y, z, (Math.random() - 0.5) * 0.3, 0.3, (Math.random() - 0.5) * 0.3, 0.9, 0.15, 0.8, 0.6, 0.6, 0.6, 0.18, 1.5, -0.2);
  }
  fire(x, y, z, k = 1) {
    for (let i = 0; i < 2; i++) {
      this.fireP.spawn(x + (Math.random() - 0.5) * 0.9 * k, y + Math.random() * 0.3, z + (Math.random() - 0.5) * 0.9 * k, (Math.random() - 0.5) * 0.4, 1.6 + Math.random() * 1.6, (Math.random() - 0.5) * 0.4,
        0.45 + Math.random() * 0.35, 0.9 * k, 0.25, 1.0, 0.45 + Math.random() * 0.25, 0.08, 0.9, 1.2, -0.5, (Math.random() - 0.5) * 2);
    }
    if (Math.random() < 0.35) this.smoke(x, y + 0.8, z, true);
  }
  sparks(x, y, z, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, s = 2 + Math.random() * 6;
      this.fireP.spawn(x, y, z, Math.cos(a) * s, 1 + Math.random() * 4, Math.sin(a) * s, 0.3 + Math.random() * 0.4, 0.12, 0.04, 1.0, 0.8, 0.35, 1.0, 0.5, 9.8);
    }
  }
  splash(x, y, z, k = 1) {
    for (let i = 0; i < 26 * k; i++) {
      const a = Math.random() * 6.283, s = 1 + Math.random() * 3.5;
      this.smokeP.spawn(x + Math.cos(a) * 0.8, y + 0.1, z + Math.sin(a) * 0.8, Math.cos(a) * s, 2.5 + Math.random() * 3.5 * k, Math.sin(a) * s, 0.9 + Math.random() * 0.5, 0.35, 0.9, 0.85, 0.92, 1.0, 0.6, 0.6, 9.8);
    }
  }
  dust(x, z, k = 1) {
    this.smokeP.spawn(x, 0.2, z, (Math.random() - 0.5) * 1.5, 0.4 + Math.random() * 0.5, (Math.random() - 0.5) * 1.5, 1.2 + Math.random(), 0.4, 2.0 * k, 0.55, 0.5, 0.42, 0.25, 1.2, -0.1);
  }
  hitStars(x, y, z) {
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * 6.283;
      this.fireP.spawn(x, y, z, Math.cos(a) * 2.5, 1.5 + Math.random() * 2, Math.sin(a) * 2.5, 0.35, 0.22, 0.05, 1.0, 0.95, 0.6, 1, 2, 3);
    }
  }
  explosion(x, y, z) {
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * 6.283, e = Math.random() * 1.4, s = 3 + Math.random() * 9;
      this.fireP.spawn(x, y, z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s + 2, Math.sin(a) * Math.cos(e) * s, 0.5 + Math.random() * 0.7, 2.4, 0.8, 1.0, 0.55 + Math.random() * 0.3, 0.12, 1, 3.2, -1, (Math.random() - 0.5) * 3);
    }
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * 6.283, s = 1 + Math.random() * 4;
      this.smokeP.spawn(x, y + 1, z, Math.cos(a) * s, 2 + Math.random() * 4, Math.sin(a) * s, 3 + Math.random() * 3, 2.0, 8 + Math.random() * 4, 0.1, 0.09, 0.09, 0.75, 0.8, -0.4, (Math.random() - 0.5));
    }
    this.sparks(x, y, z, 40);
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * 6.283, s = 4 + Math.random() * 8;
      this.deb.push({ x, y, z, vx: Math.cos(a) * s, vy: 5 + Math.random() * 9, vz: Math.sin(a) * s, rx: 0, ry: 0, wx: (Math.random() - 0.5) * 12, wy: (Math.random() - 0.5) * 12, s: 0.15 + Math.random() * 0.4, t: 0 });
    }
    if (this.deb.length > this.debMax) this.deb.splice(0, this.deb.length - this.debMax);
    this.flash.position.set(x, y + 2, z);
    this.flash.intensity = 900;
    this.flashT = 0.6;
    if (G.cam) G.cam.shakeAt(x, z, 1.2);
  }

  // continuous skid marks per vehicle wheel
  skid(veh, side, x, z, k) {
    const key = veh.id * 2 + (side > 0 ? 1 : 0);
    const last = this.skidLast.get(key);
    if (last) {
      const dx = x - last.x, dz = z - last.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.35) return;
      if (d < 3) {
        const m = this._m, q = this._q;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(dx, dz));
        this._s.set(0.24, 1, d + 0.05);
        this._p.set((x + last.x) / 2, 0.035 + (veh.y > 0.05 ? veh.y : 0), (z + last.z) / 2);
        m.compose(this._p, q, this._s);
        this.skidMesh.setMatrixAt(this.skidI, m);
        this.skidI = (this.skidI + 1) % this.skidMax;
        this.skidN = Math.min(this.skidMax, this.skidN + 1);
        this.skidMesh.count = this.skidN;
        this.skidMesh.instanceMatrix.needsUpdate = true;
      }
    }
    this.skidLast.set(key, { x, z });
    if (Math.random() < 0.25 * k && veh.speed > 6) this.smokeP.spawn(x, 0.25, z, (Math.random() - 0.5), 0.5, (Math.random() - 0.5), 1.3, 0.5, 2.4, 0.82, 0.82, 0.84, 0.22 * k, 1.4, -0.1);
  }
  skidBreak(veh) { this.skidLast.delete(veh.id * 2); this.skidLast.delete(veh.id * 2 + 1); }

  update(dt) {
    this.smokeP.update(dt);
    this.fireP.update(dt);
    if (this.flashT > 0) { this.flashT -= dt; this.flash.intensity = Math.max(0, this.flashT / 0.6) * 900; if (this.flashT <= 0) { this.flash.intensity = 0; this.flash.position.y = -100; } }
    // debris
    const D = this.deb;
    let j = 0;
    for (const d of D) {
      d.t += dt;
      if (d.t > 30) continue;
      if (d.y > d.s * 0.5 || d.vy > 0) {
        d.vy -= 9.8 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.rx += d.wx * dt; d.ry += d.wy * dt;
        if (d.y < d.s * 0.5) { d.y = d.s * 0.5; d.vy = -d.vy * 0.3; d.vx *= 0.5; d.vz *= 0.5; d.wx *= 0.5; d.wy *= 0.5; if (Math.abs(d.vy) < 1) d.vy = 0; }
      }
      this._e.set(d.rx, d.ry, 0);
      this._q.setFromEuler(this._e);
      this._s.set(d.s, d.s * 0.5, d.s * 1.3);
      this._p.set(d.x, d.y, d.z);
      this._m.compose(this._p, this._q, this._s);
      this.debMesh.setMatrixAt(j, this._m);
      D[j++] = d;
    }
    D.length = j;
    this.debMesh.count = j;
    this.debMesh.instanceMatrix.needsUpdate = true;
  }
}
