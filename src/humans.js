// Low-poly people as single skinned meshes (one draw call each) with procedural animation.
import * as THREE from 'three';
import { RNG } from './util.js';

const MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.0 });

const B = { ROOT: 0, HIPS: 1, SPINE: 2, HEAD: 3, SHL: 4, ELL: 5, SHR: 6, ELR: 7, HPL: 8, KNL: 9, HPR: 10, KNR: 11 };
// bone pivots in the bind pose (model space, feet at y = 0, facing +Z)
const PIV = [
  [0, 0, 0], [0, 0.93, 0], [0, 1.02, 0], [0, 1.5, 0],
  [0.235, 1.44, 0], [0.235, 1.15, 0], [-0.235, 1.44, 0], [-0.235, 1.15, 0],
  [0.1, 0.93, 0], [0.1, 0.5, 0], [-0.1, 0.93, 0], [-0.1, 0.5, 0],
];
const PARENT = [-1, 0, 1, 2, 2, 4, 2, 6, 1, 8, 1, 10];

const SKIN = ['#f1c8a8', '#e8b796', '#f5d3b9', '#d9a47f', '#efc19f'];
const HAIR = ['#3b2a1e', '#5a3d27', '#a07a4a', '#d6b46c', '#1d1612', '#8a8a86', '#c9c6c0', '#6b3b20'];
const SHIRT = ['#c0392b', '#2e86c1', '#27ae60', '#f1c40f', '#8e44ad', '#ecf0f1', '#34495e', '#d35400', '#16a085', '#7f8c8d', '#b03a5b', '#2c3e50', '#e67e22', '#5d6d7e'];
const PANTS = ['#2c3e50', '#34495e', '#1b2631', '#4d5656', '#273746', '#5b4a3a', '#3e5a7a', '#222222'];
const SHOES = ['#1a1a1a', '#3d2b1f', '#5a5a5a', '#eeeeee'];
const SCARF = ['#b8323a', '#2f5f9e', '#d9a520', '#6c3483', '#1e8449'];

function colorize(geo, hex) {
  const c = new THREE.Color(hex).convertSRGBToLinear();
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function part(list, geo, bone, hex, m) {
  if (m) geo.applyMatrix4(m);
  const g = geo.index ? geo.toNonIndexed() : geo;
  colorize(g, hex);
  const n = g.attributes.position.count;
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { si[i * 4] = bone; sw[i * 4] = 1; }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.deleteAttribute('uv');
  list.push(g);
}

const tr = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
const trs = (x, y, z, sx, sy, sz) => new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeScale(sx, sy, sz));

function merge(list) {
  let total = 0;
  for (const g of list) total += g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  const names = ['position', 'normal', 'color', 'skinIndex', 'skinWeight'];
  for (const name of names) {
    const a0 = list[0].attributes[name];
    const arr = new a0.array.constructor(total * a0.itemSize);
    let o = 0;
    for (const g of list) { arr.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, a0.itemSize));
  }
  return out;
}

// kind: 'man' | 'woman' | 'granny' | 'police' | 'player' | 'kid'
export function randomLook(rng, kind) {
  const L = {
    kind, skin: rng.pick(SKIN), hair: rng.pick(HAIR), shirt: rng.pick(SHIRT), pants: rng.pick(PANTS), shoes: rng.pick(SHOES),
    scarf: rng.pick(SCARF), skirt: false, scale: 0.94 + rng.next() * 0.12, cap: false, longHair: false, jacket: rng.chance(0.35),
  };
  if (kind === 'woman') { L.skirt = rng.chance(0.55); L.longHair = true; L.scale *= 0.95; }
  if (kind === 'granny') { L.skirt = true; L.hair = '#c9c6c0'; L.scale *= 0.92; L.shirt = rng.pick(['#5d4e6d', '#6e2c00', '#1f618d', '#7b241c', '#4a235a']); L.pants = '#2e2e2e'; }
  if (kind === 'kid') { L.scale = 0.62 + rng.next() * 0.1; }
  if (kind === 'police') { L.shirt = '#3a4a5e'; L.pants = '#26303d'; L.shoes = '#111111'; L.cap = true; L.jacket = false; L.scale = 1.0 + rng.next() * 0.05; }
  if (kind === 'player') { L.shirt = '#b3122e'; L.pants = '#24324a'; L.hair = '#3b2a1e'; L.skin = '#efc19f'; L.shoes = '#eeeeee'; L.jacket = true; L.scale = 1.0; }
  return L;
}

export function makeHuman(look) {
  const L = look;
  const parts = [];
  const jacketCol = L.jacket ? new THREE.Color(L.shirt).multiplyScalar(0.55).getStyle() : L.shirt;
  // legs
  for (const s of [1, -1]) {
    const hp = s > 0 ? B.HPL : B.HPR, kn = s > 0 ? B.KNL : B.KNR;
    part(parts, new THREE.CapsuleGeometry(0.075, 0.3, 2, 7), hp, L.pants, tr(0.1 * s, 0.72, 0));
    part(parts, new THREE.CapsuleGeometry(0.062, 0.3, 2, 7), kn, L.pants, tr(0.1 * s, 0.3, 0));
    part(parts, new THREE.BoxGeometry(0.11, 0.08, 0.25), kn, L.shoes, tr(0.1 * s, 0.04, 0.045));
  }
  // pelvis
  part(parts, new THREE.BoxGeometry(0.33, 0.17, 0.2), B.HIPS, L.pants, tr(0, 0.94, 0));
  if (L.skirt) part(parts, new THREE.CylinderGeometry(0.17, 0.27, 0.45, 9, 1, true), B.HIPS, L.kind === 'granny' ? '#4a3b33' : L.shirt, tr(0, 0.78, 0));
  // torso
  part(parts, new THREE.CapsuleGeometry(0.17, 0.26, 3, 9), B.SPINE, L.shirt, trs(0, 1.25, 0, 1.08, 1.0, 0.68));
  if (L.jacket) part(parts, new THREE.BoxGeometry(0.39, 0.4, 0.04), B.SPINE, jacketCol, tr(0, 1.24, -0.11));
  if (L.kind === 'police') {
    part(parts, new THREE.BoxGeometry(0.36, 0.05, 0.25), B.SPINE, '#111111', tr(0, 1.03, 0));
    part(parts, new THREE.BoxGeometry(0.08, 0.06, 0.02), B.SPINE, '#d4af37', tr(0.09, 1.36, 0.12));
  }
  // head
  part(parts, new THREE.BoxGeometry(0.08, 0.08, 0.08), B.HEAD, L.skin, tr(0, 1.52, 0));
  part(parts, new THREE.IcosahedronGeometry(0.115, 1), B.HEAD, L.skin, trs(0, 1.66, 0.005, 0.95, 1.08, 1.0));
  part(parts, new THREE.BoxGeometry(0.035, 0.02, 0.01), B.HEAD, '#222222', tr(0.04, 1.685, 0.108));
  part(parts, new THREE.BoxGeometry(0.035, 0.02, 0.01), B.HEAD, '#222222', tr(-0.04, 1.685, 0.108));
  if (L.kind === 'granny') {
    part(parts, new THREE.SphereGeometry(0.13, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.62), B.HEAD, L.scarf, trs(0, 1.67, -0.01, 1.05, 1.08, 1.06));
    part(parts, new THREE.ConeGeometry(0.06, 0.12, 5), B.HEAD, L.scarf, trs(0, 1.53, -0.09, 1, 1, 0.6));
  } else if (L.cap) {
    part(parts, new THREE.CylinderGeometry(0.135, 0.12, 0.07, 12), B.HEAD, '#2b3a4f', tr(0, 1.79, 0));
    part(parts, new THREE.BoxGeometry(0.2, 0.015, 0.1), B.HEAD, '#111111', tr(0, 1.755, 0.12));
    part(parts, new THREE.CylinderGeometry(0.137, 0.137, 0.02, 12), B.HEAD, '#b22222', tr(0, 1.765, 0));
  } else {
    part(parts, new THREE.SphereGeometry(0.122, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), B.HEAD, L.hair, trs(0, 1.68, -0.008, 1.0, 0.95, 1.04));
    if (L.longHair) part(parts, new THREE.BoxGeometry(0.22, 0.22, 0.06), B.HEAD, L.hair, tr(0, 1.6, -0.1));
  }
  // arms
  for (const s of [1, -1]) {
    const sh = s > 0 ? B.SHL : B.SHR, el = s > 0 ? B.ELL : B.ELR;
    part(parts, new THREE.CapsuleGeometry(0.055, 0.22, 2, 6), sh, L.jacket ? jacketCol : L.shirt, tr(0.235 * s, 1.3, 0));
    part(parts, new THREE.CapsuleGeometry(0.047, 0.2, 2, 6), el, L.jacket ? jacketCol : L.skin, tr(0.235 * s, 1.02, 0));
    part(parts, new THREE.BoxGeometry(0.07, 0.09, 0.05), el, L.skin, tr(0.235 * s, 0.86, 0.0));
  }
  const geo = merge(parts);
  for (const g of parts) g.dispose();
  geo.computeBoundingSphere();
  // skeleton
  const bones = PIV.map(() => new THREE.Bone());
  for (let i = 0; i < bones.length; i++) {
    const p = PIV[i], par = PARENT[i];
    if (par < 0) bones[i].position.set(p[0], p[1], p[2]);
    else bones[i].position.set(p[0] - PIV[par][0], p[1] - PIV[par][1], p[2] - PIV[par][2]);
    if (par >= 0) bones[par].add(bones[i]);
  }
  const mesh = new THREE.SkinnedMesh(geo, MAT);
  mesh.add(bones[0]);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.frustumCulled = false;
  const root = new THREE.Group();
  root.add(mesh);
  root.scale.setScalar(L.scale);
  // blob shadow
  const blob = new THREE.Mesh(BLOB_GEO, BLOB_MAT);
  blob.position.y = 0.03;
  blob.renderOrder = 1;
  root.add(blob);
  return { root, mesh, bones, look: L, phase: Math.random() * 6, fall: 0, punch: 0, blob };
}

const BLOB_GEO = new THREE.CircleGeometry(0.42, 12).rotateX(-Math.PI / 2);
const BLOB_MAT = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false });

export function disposeHuman(h) {
  h.mesh.geometry.dispose();
  h.mesh.skeleton.dispose();
  h.root.removeFromParent();
}

// mode: 'idle' | 'walk' | 'run' | 'swim' | 'air' | 'down' | 'sit'
export function animateHuman(h, dt, speed, mode, t) {
  const b = h.bones;
  const k = Math.min(1, dt * 12);
  const set = (bone, x, z = 0) => { b[bone].rotation.x += (x - b[bone].rotation.x) * k; b[bone].rotation.z += (z - b[bone].rotation.z) * k; };
  const root = b[B.ROOT];
  // fall / lie
  const fallTarget = mode === 'down' ? 1 : 0;
  h.fall += (fallTarget - h.fall) * Math.min(1, dt * (fallTarget ? 7 : 2.5));
  const sw = mode === 'swim';
  root.rotation.x = -h.fall * 1.45 + (sw ? 1.4 : 0);
  root.position.y = h.fall * 0.14 + (sw ? -0.15 : 0);
  root.position.z = sw ? -0.85 : 0;
  if (mode === 'walk' || mode === 'run') {
    const run = mode === 'run';
    h.phase += dt * speed * (run ? 1.55 : 2.6);
    const p = h.phase;
    const amp = run ? 0.95 : 0.5;
    set(B.HPL, -Math.sin(p) * amp - (run ? 0.15 : 0));
    set(B.HPR, Math.sin(p) * amp - (run ? 0.15 : 0));
    set(B.KNL, Math.max(0, Math.sin(p - 1.4)) * amp * 1.4 + 0.05);
    set(B.KNR, Math.max(0, -Math.sin(p - 1.4)) * amp * 1.4 + 0.05);
    set(B.SHL, Math.sin(p) * amp * 0.8, 0.08);
    set(B.SHR, -Math.sin(p) * amp * 0.8, -0.08);
    set(B.ELL, run ? -1.2 : -0.25);
    set(B.ELR, run ? -1.2 : -0.25);
    set(B.SPINE, run ? 0.22 : 0.04);
    set(B.HEAD, run ? -0.15 : 0);
    root.position.y = Math.abs(Math.cos(p)) * (run ? 0.06 : 0.025) + h.fall * 0.14;
  } else if (mode === 'swim') {
    h.phase += dt * 4;
    const p = h.phase;
    set(B.SHL, -1.6 + Math.sin(p) * 1.4, 0.3);
    set(B.SHR, -1.6 - Math.sin(p) * 1.4, -0.3);
    set(B.ELL, -0.3); set(B.ELR, -0.3);
    set(B.HPL, Math.sin(p * 2) * 0.35); set(B.HPR, -Math.sin(p * 2) * 0.35);
    set(B.KNL, 0.2); set(B.KNR, 0.2);
    set(B.SPINE, 0); set(B.HEAD, -0.9);
  } else if (mode === 'air') {
    set(B.HPL, -0.7); set(B.HPR, 0.3); set(B.KNL, 1.0); set(B.KNR, 0.4);
    set(B.SHL, -0.5, 0.5); set(B.SHR, 0.4, -0.5); set(B.ELL, -0.6); set(B.ELR, -0.6); set(B.SPINE, 0.1);
  } else if (mode === 'down') {
    set(B.HPL, -0.1); set(B.HPR, 0.15); set(B.KNL, 0.3); set(B.KNR, 0.1);
    set(B.SHL, -0.3, 1.2); set(B.SHR, -0.2, -1.1); set(B.ELL, -0.4); set(B.ELR, -0.3); set(B.SPINE, 0); set(B.HEAD, 0.2);
  } else if (mode === 'sit') {
    set(B.HPL, -1.5); set(B.HPR, -1.5); set(B.KNL, 1.5); set(B.KNR, 1.5);
    set(B.SHL, -0.9); set(B.SHR, -0.9); set(B.ELL, -0.6); set(B.ELR, -0.6); set(B.SPINE, 0);
  } else {
    const br = Math.sin((t || 0) * 1.7 + h.phase) * 0.03;
    set(B.HPL, 0); set(B.HPR, 0); set(B.KNL, 0.04); set(B.KNR, 0.04);
    set(B.SHL, br, 0.07); set(B.SHR, br, -0.07); set(B.ELL, -0.12); set(B.ELR, -0.12);
    set(B.SPINE, br * 0.5); set(B.HEAD, 0);
  }
  // punch overlay (right arm)
  if (h.punch > 0) {
    h.punch = Math.max(0, h.punch - dt);
    const f = h.punch > 0.18 ? (0.3 - h.punch) / 0.12 : h.punch / 0.18;
    b[B.SHR].rotation.x = -1.55 * f;
    b[B.SHR].rotation.z = -0.15 * f;
    b[B.ELR].rotation.x = -0.15 * f - (1 - f) * 0.9;
    b[B.SPINE].rotation.y = -0.35 * f;
  } else b[B.SPINE].rotation.y *= 1 - k;
  if (h.wave > 0) {
    h.wave -= dt;
    b[B.SHL].rotation.x = -2.6; b[B.SHL].rotation.z = 0.4 + Math.sin(t * 12) * 0.35; b[B.ELL].rotation.x = -0.3;
  }
}

export { B as BONES };
export const humanRng = new RNG(1234);
