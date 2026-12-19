// Vehicle catalogue (parody names) and procedural low-poly models. Models face +Z, X = left side.
import * as THREE from 'three';
import { T } from './textures.js';
import { RNG } from './util.js';

// ---------------------------------------------------------------- catalogue
// power kW, vmax km/h, mass kg; body profile: rear->front upper contour (u, v); glass: greenhouse polygon
export const VT = {
  kopeyka: {
    name: 'Копейка', L: 4.07, W: 1.61, r: 0.3, wf: 1.3, wr: -1.12, yb: 0.24, mass: 1000, power: 80, vmax: 150, grip: 1.0, steer: 0.62, drive: 'R', hp: 1000,
    body: [[-2.03, 0.24], [-2.03, 0.78], [-1.97, 0.86], [-1.35, 0.88], [-1.15, 0.9], [0.68, 0.9], [1.95, 0.84], [2.03, 0.76], [2.03, 0.3]],
    glass: [[-1.2, 0.86], [-0.74, 1.36], [0.24, 1.38], [0.72, 0.86]], seat: [0.15, 0.45], colors: ['#b4362d', '#e6dcc8', '#2f5d8a', '#e8a33c', '#4e7b3a', '#8c8c8c', '#f1f1f1', '#5b2a3a', '#1d3557', '#c9b27c'],
    lights: 'round', grille: 'chrome',
  },
  volzhanka: {
    name: 'Волжанка', L: 4.74, W: 1.8, r: 0.33, wf: 1.45, wr: -1.35, yb: 0.26, mass: 1420, power: 110, vmax: 160, grip: 0.98, steer: 0.58, drive: 'R', hp: 1100,
    body: [[-2.37, 0.26], [-2.37, 0.8], [-2.3, 0.88], [-1.55, 0.9], [-1.35, 0.92], [0.8, 0.92], [2.25, 0.86], [2.36, 0.78], [2.37, 0.32]],
    glass: [[-1.42, 0.88], [-0.85, 1.42], [0.35, 1.44], [0.85, 0.88]], seat: [0.15, 0.48], colors: ['#141414', '#efefe8', '#d8c9a3', '#24462f', '#6e8fa6', '#5a5a5a', '#7b1e22'],
    lights: 'round', grille: 'chrome',
  },
  sedan: {
    name: 'Пассатик', L: 4.6, W: 1.8, r: 0.32, wf: 1.4, wr: -1.3, yb: 0.28, mass: 1400, power: 140, vmax: 195, grip: 1.08, steer: 0.6, drive: 'F', hp: 1000,
    body: [[-2.3, 0.28], [-2.3, 0.72], [-2.22, 0.92], [-1.75, 0.98], [-1.3, 1.0], [0.62, 0.98], [1.95, 0.86], [2.27, 0.74], [2.3, 0.45], [2.26, 0.28]],
    glass: [[-1.55, 0.98], [-0.75, 1.42], [0.15, 1.44], [0.9, 0.96]], seat: [0.05, 0.5], colors: ['#c0c4c8', '#151515', '#f4f4f4', '#1f3a5f', '#8b1a1a', '#5f6468', '#2d4a3e', '#a3a9ae'],
    lights: 'rect', grille: 'dark',
  },
  hatch: {
    name: 'Гольфик', L: 4.2, W: 1.76, r: 0.31, wf: 1.3, wr: -1.3, yb: 0.28, mass: 1200, power: 120, vmax: 180, grip: 1.06, steer: 0.62, drive: 'F', hp: 950,
    body: [[-2.1, 0.28], [-2.1, 0.95], [-2.0, 1.0], [0.55, 0.98], [1.85, 0.86], [2.08, 0.72], [2.1, 0.4], [2.05, 0.28]],
    glass: [[-2.0, 0.98], [-1.88, 1.44], [0.0, 1.46], [0.75, 0.96]], seat: [0.0, 0.5], colors: ['#d9381e', '#1b4f72', '#f2f3f4', '#212121', '#f1c40f', '#1e8449', '#7d3c98', '#909497'],
    lights: 'rect', grille: 'dark',
  },
  nivushka: {
    name: 'Нивушка', L: 3.74, W: 1.68, r: 0.36, wf: 1.1, wr: -1.1, yb: 0.4, mass: 1210, power: 85, vmax: 135, grip: 1.02, steer: 0.62, drive: 'A', hp: 1150, offroad: true,
    body: [[-1.87, 0.4], [-1.87, 1.08], [-1.82, 1.12], [0.55, 1.12], [1.75, 1.04], [1.86, 0.97], [1.87, 0.45]],
    glass: [[-1.82, 1.1], [-1.78, 1.62], [0.2, 1.64], [0.62, 1.1]], seat: [0.0, 0.7], colors: ['#f0f0ea', '#3f6e3a', '#d6c7a1', '#7a1f1f', '#4a5a3a', '#2e4c6d'],
    lights: 'round', grille: 'dark',
  },
  buhanka: {
    name: 'Буханка', L: 4.36, W: 1.94, r: 0.38, wf: 1.25, wr: -1.05, yb: 0.44, mass: 1800, power: 95, vmax: 115, grip: 0.95, steer: 0.6, drive: 'A', hp: 1300, offroad: true, van: true,
    body: [[-2.18, 0.44], [-2.18, 1.95], [-2.05, 2.06], [1.6, 2.06], [2.06, 1.3], [2.18, 0.95], [2.18, 0.5]],
    windows: [[-1.9, -0.95, 1.3, 1.78], [-0.75, 0.25, 1.3, 1.78], [0.45, 1.45, 1.3, 1.8]], screen: [[1.69, 1.98], [2.08, 1.36]],
    seat: [1.0, 0.85], colors: ['#59664a', '#f2f2f2', '#2c4f7c', '#b8b27a', '#556b2f'],
    lights: 'round', grille: 'dark',
  },
  mazik: {
    name: 'МАЗик', L: 11.9, W: 2.5, r: 0.5, wf: 3.2, wr: -2.7, yb: 0.36, mass: 11000, power: 240, vmax: 90, grip: 0.85, steer: 0.62, drive: 'R', hp: 2500, bus: true,
    body: [[-5.95, 0.36], [-5.95, 2.95], [-5.85, 3.04], [5.85, 3.04], [5.95, 2.92], [5.95, 0.36]],
    windows: [[-5.6, -4.1, 1.2, 2.6], [-3.95, -2.45, 1.2, 2.6], [-1.3, 0.2, 1.2, 2.6], [0.35, 1.85, 1.2, 2.6], [2.0, 3.5, 1.2, 2.6], [3.65, 5.15, 1.2, 2.6]],
    screen: [[6.02, 2.8], [6.02, 0.95]], seat: [5.0, 1.0], colors: ['#2e8b57', '#e8c11c', '#2c6fb5', '#d64541', '#f0f0f0'],
    lights: 'rect', grille: 'dark',
  },
  traktor: {
    name: 'Беларусик', L: 3.9, W: 1.97, r: 0.78, rf: 0.48, wf: 1.35, wr: -0.9, yb: 0.6, mass: 3200, power: 60, vmax: 42, grip: 1.0, steer: 0.7, drive: 'R', hp: 1600, offroad: true, tractor: true,
    seat: [-0.6, 1.25], colors: ['#c0261d', '#1f5aa6', '#d8d8d0'],
  },
  samosval: {
    name: 'МАЗ-самосвал', L: 7.1, W: 2.5, r: 0.55, wf: 2.55, wr: -1.95, yb: 0.6, mass: 9000, power: 250, vmax: 100, grip: 0.86, steer: 0.58, drive: 'R', hp: 2500, truck: true,
    seat: [2.75, 1.45], colors: ['#2a5ca8', '#e8a020', '#c7372f', '#3c8d40', '#e0e0e0'],
  },
  bolid: {
    name: 'Вишнёвый болид', L: 4.35, W: 1.92, r: 0.34, wf: 1.35, wr: -1.25, yb: 0.2, mass: 1250, power: 320, vmax: 268, grip: 1.25, steer: 0.56, drive: 'R', hp: 950, sport: true,
    body: [[-2.17, 0.22], [-2.17, 0.7], [-2.08, 0.84], [-1.6, 0.86], [-1.3, 0.88], [0.45, 0.86], [1.8, 0.66], [2.15, 0.52], [2.17, 0.3]],
    glass: [[-1.38, 0.86], [-0.55, 1.19], [0.05, 1.21], [0.62, 0.84]], seat: [-0.25, 0.32], colors: ['#9b0a2a'],
    lights: 'rect', grille: 'dark',
  },
  zapor: {
    name: 'Запорожик', L: 3.73, W: 1.57, r: 0.3, wf: 1.03, wr: -1.13, yb: 0.26, mass: 840, power: 55, vmax: 122, grip: 0.95, steer: 0.64, drive: 'R', hp: 850,
    body: [[-1.86, 0.26], [-1.86, 0.78], [-1.8, 0.86], [-1.45, 0.9], [-1.25, 0.92], [0.55, 0.92], [1.7, 0.82], [1.85, 0.72], [1.86, 0.32]],
    glass: [[-1.3, 0.9], [-0.85, 1.36], [0.15, 1.38], [0.6, 0.9]], seat: [0.0, 0.45], colors: ['#e2d6b5', '#d35400', '#2471a3', '#7d6608', '#a93226', '#f4f6f6'],
    lights: 'round', grille: 'chrome', ears: true,
  },
};
// liveries on top of a base body
export const LIVERY = {
  police: { base: 'sedan', name: 'Міліцыя', color: '#f4f6f8', power: 180, vmax: 210, grip: 1.14, hp: 1400 },
  taxi: { base: 'volzhanka', name: 'Таксі', color: '#f2c40c' },
  ambulance: { base: 'buhanka', name: 'Хуткая дапамога', color: '#f4f4f2' },
  pochta: { base: 'buhanka', name: 'Пошта', color: '#1f5fae' },
  amap: { base: 'buhanka', name: 'АМАП', color: '#2d3238', power: 150, vmax: 145, hp: 1800 },
};

export function typeSpec(type) {
  if (VT[type]) return VT[type];
  const l = LIVERY[type];
  const b = VT[l.base];
  return { ...b, ...l, colors: [l.color], livery: type, baseType: l.base };
}

// traffic mix (weights)
export const TRAFFIC_MIX = [['kopeyka', 16], ['volzhanka', 6], ['sedan', 16], ['hatch', 14], ['nivushka', 8], ['buhanka', 4], ['zapor', 5], ['mazik', 2], ['samosval', 2], ['traktor', 1.5], ['taxi', 3]];
export const PARK_MIX = [['kopeyka', 18], ['volzhanka', 6], ['sedan', 18], ['hatch', 16], ['nivushka', 9], ['buhanka', 3], ['zapor', 6]];
export function pickWeighted(rng, mix) {
  let tot = 0;
  for (const [, w] of mix) tot += w;
  let r = rng.next() * tot;
  for (const [t, w] of mix) { r -= w; if (r <= 0) return t; }
  return mix[0][0];
}

// ---------------------------------------------------------------- geometry helpers
function colorize(g, hex) {
  const c = new THREE.Color(hex).convertSRGBToLinear();
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
function prep(g, hex) {
  let out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  out.deleteAttribute('uv');
  if (hex) colorize(out, hex);
  return out;
}
function mergeList(list) {
  const out = new THREE.BufferGeometry();
  if (!list.length) return out;
  const names = Object.keys(list[0].attributes);
  for (const n of names) {
    const sz = list[0].attributes[n].itemSize;
    let tot = 0;
    for (const g of list) tot += g.attributes[n].count * sz;
    const arr = new Float32Array(tot);
    let o = 0;
    for (const g of list) { arr.set(g.attributes[n].array, o); o += g.attributes[n].array.length; }
    out.setAttribute(n, new THREE.BufferAttribute(arr, sz));
  }
  out.computeBoundingSphere();
  return out;
}
const M4 = () => new THREE.Matrix4();
function box(sx, sy, sz, x, y, z, ry = 0, rx = 0) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}
// extrude a side profile (u along +Z, v up) across the width (X)
function extrudeProfile(pts, width, bevel = 0.05, arches = null, yb = 0) {
  const s = new THREE.Shape();
  if (arches) {
    // bottom from rear to front with wheel arches, then the upper contour from front to rear
    const u0 = pts[0][0], u1 = pts[pts.length - 1][0];
    s.moveTo(u0, yb);
    for (const [uc, vc, ra] of arches) {
      const dy = yb - vc;
      const dx = Math.sqrt(Math.max(0.0001, ra * ra - dy * dy));
      s.lineTo(uc - dx, yb);
      const a0 = Math.atan2(dy, -dx), a1 = Math.atan2(dy, dx);
      s.absarc(uc, vc, ra, a0, a1, true);
    }
    s.lineTo(u1, yb);
    for (let i = pts.length - 1; i >= 0; i--) s.lineTo(pts[i][0], pts[i][1]);
  } else {
    s.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  }
  s.closePath();
  const depth = Math.max(0.01, width - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 2, curveSegments: 10 });
  g.rotateY(-Math.PI / 2);
  g.translate(depth / 2, 0, 0);
  return g;
}

function wheelGeo(r, w, hub = '#b9bcc0') {
  const t = new THREE.CylinderGeometry(r, r, w, 18, 1);
  t.rotateZ(Math.PI / 2);
  const tread = prep(t, '#141414');
  const rim = new THREE.CylinderGeometry(r * 0.6, r * 0.6, w + 0.02, 12);
  rim.rotateZ(Math.PI / 2);
  const rimG = prep(rim, hub);
  const cap = new THREE.CylinderGeometry(r * 0.2, r * 0.2, w + 0.04, 8);
  cap.rotateZ(Math.PI / 2);
  const bolt = new THREE.BoxGeometry(w + 0.03, r * 0.12, r * 1.05);
  return mergeList([tread, rimG, prep(cap, '#555a5e'), prep(bolt, '#2b2b2b')]);
}

// ---------------------------------------------------------------- plates & decals
let PLATES = null;
const PLATE_N = 48;
function platesAtlas() {
  if (PLATES) return PLATES;
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 1024;
  const c = cv.getContext('2d');
  const rng = new RNG(2024);
  const L = 'ABEIKMHOPCTX';
  for (let i = 0; i < PLATE_N; i++) {
    const x = (i % 4) * 256, y = Math.floor(i / 4) * 64;
    c.fillStyle = '#111'; c.fillRect(x, y, 256, 64);
    c.fillStyle = '#f7f7f2'; c.fillRect(x + 3, y + 3, 250, 58);
    c.strokeStyle = '#111'; c.lineWidth = 3; c.strokeRect(x + 7, y + 7, 242, 50);
    // flag of Belarus
    c.fillStyle = '#c8313e'; c.fillRect(x + 13, y + 14, 22, 24);
    c.fillStyle = '#4aa657'; c.fillRect(x + 13, y + 30, 22, 8);
    c.fillStyle = '#111'; c.font = 'bold 11px GGFont, sans-serif'; c.textAlign = 'center'; c.fillText('BY', x + 24, y + 51);
    const num = String(1000 + Math.floor(rng.next() * 9000)) + ' ' + L[Math.floor(rng.next() * L.length)] + L[Math.floor(rng.next() * L.length)] + '-2';
    c.font = 'bold 40px GGCond, GGFont, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(num, x + 145, y + 34);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  PLATES = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, metalness: 0.1 });
  return PLATES;
}
function plateQuad(slot, x, y, z, flip) {
  const g = new THREE.PlaneGeometry(0.52, 0.12);
  const u0 = (slot % 4) * 0.25, v1 = 1 - Math.floor(slot / 4) * 0.0625, v0 = v1 - 0.0625;
  const uv = g.attributes.uv;
  uv.setXY(0, u0, v1); uv.setXY(1, u0 + 0.25, v1); uv.setXY(2, u0, v0); uv.setXY(3, u0 + 0.25, v0);
  if (flip) g.rotateY(Math.PI);
  g.translate(x, y, z);
  return g;
}

const DECALS = {};
function decalMat(key, draw, w = 512, h = 128) {
  if (DECALS[key]) return DECALS[key];
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const c = cv.getContext('2d');
  draw(c, w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  DECALS[key] = new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.4, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  return DECALS[key];
}
function sideDecals(group, mat, spec, u, v, w, h) {
  for (const s of [1, -1]) {
    const g = new THREE.PlaneGeometry(w, h);
    g.rotateY(s > 0 ? Math.PI / 2 : -Math.PI / 2);
    g.translate(s * (spec.W / 2 + 0.012), v, u);
    const m = new THREE.Mesh(g, mat);
    m.userData.own = true;
    group.add(m);
  }
}

// ---------------------------------------------------------------- materials
export const DETAIL_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25 });
export const GLASS_MAT = new THREE.MeshStandardMaterial({ color: 0x1c2733, roughness: 0.06, metalness: 0.9, envMapIntensity: 1.2 });
export const BURNT_MAT = new THREE.MeshStandardMaterial({ color: 0x1b1a19, roughness: 0.95, metalness: 0.1 });
const paintCache = new Map();
export function paintMaterial(hex) {
  let m = paintCache.get(hex);
  if (!m) { m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.3, metalness: 0.5, envMapIntensity: 1.0 }); paintCache.set(hex, m); }
  return m;
}

// ---------------------------------------------------------------- per-type geometry
const CACHE = {};
function buildType(type) {
  if (CACHE[type]) return CACHE[type];
  const S = typeSpec(type);
  const base = S.baseType || type;
  const paint = [], detail = [], glass = [], lf = [], lr = [];
  const W = S.W, L = S.L, r = S.r;
  const hw = W / 2;
  if (S.tractor) buildTractor(S, paint, detail, glass, lf, lr);
  else if (S.truck) buildTruck(S, paint, detail, glass, lf, lr);
  else {
    const archR = r + 0.07;
    const arches = [[S.wr, r, archR], [S.wf, r, archR]];
    const bev = S.bus ? 0.06 : 0.07;
    paint.push(prep(extrudeProfile(S.body, W, bev, arches, S.yb)));
    const front = S.body[S.body.length - 1][0] + bev * 0.8;   // real outer surfaces (bevel grows the outline)
    const rear = S.body[0][0] - bev * 0.8;
    // underbody
    detail.push(prep(box(W - 0.2, 0.16, L - 0.5, 0, S.yb + 0.03, 0), '#1b1b1b'));
    if (S.glass) {
      glass.push(prep(extrudeProfile(S.glass, W - 0.16, 0.04)));
      // roof plate
      const g = S.glass;
      const ru0 = g[1][0], ru1 = g[2][0], rv = Math.max(g[1][1], g[2][1]);
      paint.push(prep(box(W - 0.14, 0.05, ru1 - ru0 + 0.12, 0, rv + 0.012, (ru0 + ru1) / 2)));
      // B pillars
      const bu = (g[1][0] + g[2][0]) / 2 + (base === 'hatch' ? 0.25 : 0.1);
      for (const s of [1, -1]) paint.push(prep(box(0.03, rv - g[0][1] + 0.02, 0.09, s * (hw - 0.085), (rv + g[0][1]) / 2, bu)));
    }
    if (S.windows) {
      for (const [u0, u1, v0, v1] of S.windows) {
        for (const s of [1, -1]) glass.push(prep(box(0.02, v1 - v0, u1 - u0, s * (hw + 0.005), (v0 + v1) / 2, (u0 + u1) / 2)));
      }
      const [[su0, sv0], [su1, sv1]] = S.screen;
      const len = Math.hypot(su1 - su0, sv1 - sv0);
      const ang = Math.atan2(su1 - su0, sv0 - sv1);
      const sc = new THREE.BoxGeometry(W - 0.2, len, 0.03);
      sc.rotateX(-ang);
      sc.translate(0, (sv0 + sv1) / 2, (su0 + su1) / 2);
      glass.push(prep(sc));
      if (S.bus) {
        glass.push(prep(box(W - 0.3, 1.2, 0.03, 0, 2.05, rear - 0.005)));
        // doors on the right side (local -X)
        for (const du of [4.2, 0.0, -4.3]) detail.push(prep(box(0.03, 2.2, 1.2, -hw - 0.01, 1.48, du), '#2b3238'));
        detail.push(prep(box(W - 0.2, 0.25, 0.6, 0, 3.15, -3.5), '#d8d8d8'));
      }
    }
    // bumpers
    const bc = S.grille === 'chrome' ? '#c9ccd0' : '#252525';
    detail.push(prep(box(W + 0.04, 0.14, 0.16, 0, S.yb + 0.14, L / 2 + 0.03), bc));
    detail.push(prep(box(W + 0.04, 0.14, 0.16, 0, S.yb + 0.14, -L / 2 - 0.03), bc));
    // grille
    const gy = S.bus ? 0.7 : S.yb + 0.32;
    detail.push(prep(box(W * 0.46, S.bus ? 0.35 : 0.16, 0.04, 0, gy, front + 0.02), S.grille === 'chrome' ? '#9ea3a8' : '#151515'));
    // lights
    const ly = S.bus ? 0.75 : S.yb + 0.34, lx = hw - (S.bus ? 0.35 : 0.24);
    for (const s of [1, -1]) {
      if (S.lights === 'round') {
        const c = new THREE.CylinderGeometry(0.085, 0.085, 0.05, 14);
        c.rotateX(Math.PI / 2); c.translate(s * lx, ly, front + 0.02);
        lf.push(prep(c));
      } else lf.push(prep(box(0.3, 0.1, 0.05, s * (lx - 0.05), ly, front + 0.01)));
      lr.push(prep(box(S.bus ? 0.25 : 0.26, S.bus ? 0.35 : 0.11, 0.05, s * (lx - 0.04), S.bus ? 1.0 : ly + 0.06, rear - 0.01)));
    }
    // mirrors
    if (S.glass || S.van) {
      const mu = S.glass ? S.glass[3][0] - 0.1 : S.screen[0][0] - 0.1, mv = S.glass ? S.glass[3][1] + 0.06 : 1.35;
      for (const s of [1, -1]) paint.push(prep(box(0.12, 0.08, 0.06, s * (hw + 0.07), mv, mu)));
    }
    if (S.sport) {
      paint.push(prep(box(W - 0.1, 0.04, 0.32, 0, 1.0, -L / 2 + 0.2)));
      for (const s of [1, -1]) detail.push(prep(box(0.04, 0.14, 0.08, s * 0.7, 0.92, -L / 2 + 0.22), '#222'));
      detail.push(prep(box(0.5, 0.06, 0.1, 0, S.yb + 0.08, -L / 2 - 0.04), '#3a3a3a'));
    }
    if (S.ears) for (const s of [1, -1]) paint.push(prep(box(0.12, 0.2, 0.42, s * (hw + 0.05), 0.83, -1.15)));
    if (S.van || S.offroad) detail.push(prep(box(0.12, 0.42, 0.42, 0, S.yb + 0.45, -L / 2 - 0.12), '#1b1b1b'));
  }
  // exhaust
  if (!S.tractor && !S.truck) {
    const ex = new THREE.CylinderGeometry(0.035, 0.035, 0.22, 6);
    ex.rotateX(Math.PI / 2);
    ex.translate(-hw * 0.5, S.yb + 0.04, -L / 2 - 0.05);
    detail.push(prep(ex, '#6b6b6b'));
  }
  const res = {
    spec: S,
    paint: mergeList(paint), detail: mergeList(detail), glass: mergeList(glass), lightF: mergeList(lf), lightR: mergeList(lr),
    wheel: wheelGeo(r, S.tractor ? 0.4 : S.truck || S.bus ? 0.32 : 0.22, S.sport ? '#2a2a2a' : S.bus || S.truck ? '#cfcfcf' : '#b9bcc0'),
    wheelF: S.rf ? wheelGeo(S.rf, 0.26, '#c0261d') : null,
    wheels: wheelLayout(S),
  };
  for (const g of [...paint, ...detail, ...glass, ...lf, ...lr]) g.dispose();
  CACHE[type] = res;
  return res;
}

function wheelLayout(S) {
  const tw = S.W / 2 - (S.tractor ? 0.18 : 0.16);
  const out = [];
  const rf = S.rf || S.r;
  out.push({ x: tw - (S.tractor ? 0.25 : 0), z: S.wf, r: rf, front: true }, { x: -tw + (S.tractor ? 0.25 : 0), z: S.wf, r: rf, front: true });
  out.push({ x: tw, z: S.wr, r: S.r, front: false }, { x: -tw, z: S.wr, r: S.r, front: false });
  if (S.truck) out.push({ x: tw, z: S.wr - 1.3, r: S.r, front: false }, { x: -tw, z: S.wr - 1.3, r: S.r, front: false });
  return out;
}

function buildTractor(S, paint, detail, glass, lf, lr) {
  // hood
  paint.push(prep(box(0.78, 0.62, 1.95, 0, 1.15, 0.85)));
  detail.push(prep(box(0.7, 0.5, 0.06, 0, 1.12, 1.85), '#2a2a2a'));
  detail.push(prep(box(1.0, 0.3, 2.4, 0, 0.72, 0.55), '#2b2b2b'));
  // cabin frame + glass
  glass.push(prep(box(1.24, 1.32, 1.18, 0, 2.02, -0.62)));
  paint.push(prep(box(1.36, 0.1, 1.32, 0, 2.72, -0.62)));
  for (const sx of [1, -1]) for (const sz of [1, -1]) detail.push(prep(box(0.06, 1.35, 0.06, sx * 0.62, 2.02, -0.62 + sz * 0.58), '#e9e9e2'));
  detail.push(prep(box(1.3, 0.12, 1.25, 0, 1.36, -0.62), '#e9e9e2'));
  // rear fenders
  for (const s of [1, -1]) {
    const f = new THREE.CylinderGeometry(S.r + 0.1, S.r + 0.1, 0.48, 14, 1, true, -Math.PI / 2, Math.PI);
    f.rotateZ(Math.PI / 2);
    f.translate(s * 0.75, S.r, S.wr);
    paint.push(prep(f));
  }
  // exhaust stack
  const ex = new THREE.CylinderGeometry(0.05, 0.05, 1.0, 6);
  ex.translate(0.25, 2.0, 1.4);
  detail.push(prep(ex, '#2b2b2b'));
  for (const s of [1, -1]) {
    lf.push(prep(box(0.16, 0.1, 0.05, s * 0.28, 1.35, 1.88)));
    lr.push(prep(box(0.1, 0.1, 0.05, s * 0.6, 1.4, -1.22)));
  }
  detail.push(prep(box(1.1, 0.2, 0.25, 0, 0.75, -1.4), '#3a3a3a'));
}

function buildTruck(S, paint, detail, glass, lf, lr) {
  const hw = S.W / 2;
  // cab
  paint.push(prep(box(S.W, 1.5, 1.55, 0, 1.75, 2.75)));
  paint.push(prep(box(S.W - 0.1, 0.25, 1.45, 0, 2.62, 2.7)));
  glass.push(prep(box(S.W - 0.3, 0.7, 0.04, 0, 2.05, 3.53)));
  for (const s of [1, -1]) glass.push(prep(box(0.03, 0.6, 0.8, s * (hw + 0.005), 2.05, 3.0)));
  detail.push(prep(box(S.W - 0.3, 0.45, 0.05, 0, 1.25, 3.54), '#1a1a1a'));
  detail.push(prep(box(S.W + 0.04, 0.22, 0.2, 0, 0.82, 3.6), '#2a2a2a'));
  // frame and dump body
  detail.push(prep(box(1.0, 0.3, 6.4, 0, 0.85, -0.3), '#222222'));
  detail.push(prep(box(S.W, 0.12, 4.9, 0, 1.25, -1.05), '#5a5a5a'));
  const bodyCol = '#8c8f91';
  for (const s of [1, -1]) detail.push(prep(box(0.08, 1.1, 4.9, s * (hw - 0.04), 1.86, -1.05), bodyCol));
  detail.push(prep(box(S.W, 1.1, 0.08, 0, 1.86, -3.48), bodyCol));
  detail.push(prep(box(S.W, 1.3, 0.1, 0, 1.96, 1.38), bodyCol));
  detail.push(prep(box(S.W - 0.2, 0.06, 4.7, 0, 1.38, -1.05), '#6b5a45'));
  // fuel tank, fenders
  detail.push(prep(box(0.4, 0.45, 0.9, hw - 0.3, 0.95, 0.9), '#9a9a9a'));
  for (const s of [1, -1]) {
    lf.push(prep(box(0.32, 0.14, 0.05, s * (hw - 0.3), 1.25, 3.56)));
    lr.push(prep(box(0.22, 0.12, 0.05, s * (hw - 0.25), 0.95, -3.55)));
  }
}

// ---------------------------------------------------------------- live model
export function buildVehicleModel(type, color, plateSlot) {
  const C = buildType(type);
  const S = C.spec;
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  const paintM = paintMaterial(color);
  const meshes = [];
  const add = (geo, mat, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; body.add(m); meshes.push(m); return m; };
  const paintMesh = add(C.paint, paintM);
  add(C.detail, DETAIL_MAT);
  add(C.glass, GLASS_MAT, false);
  const lfMat = new THREE.MeshStandardMaterial({ color: 0xfff6dd, emissive: 0xfff2cc, emissiveIntensity: 0.05, roughness: 0.2 });
  const lrMat = new THREE.MeshStandardMaterial({ color: 0x7a0a0a, emissive: 0xff1010, emissiveIntensity: 0.2, roughness: 0.3 });
  add(C.lightF, lfMat, false);
  add(C.lightR, lrMat, false);
  // plates
  if (!S.tractor) {
    const ps = plateSlot % PLATE_N;
    const py = S.bus ? 0.55 : S.truck ? 0.95 : S.yb + 0.2;
    const pf = plateQuad(ps, 0, py, S.L / 2 + 0.115, false);
    const pr = plateQuad((ps + 7) % PLATE_N, 0, py + (S.bus ? 0.3 : 0.12), -S.L / 2 - 0.115, true);
    const pg = new THREE.BufferGeometry();
    const m1 = mergeUV([pf, pr]);
    pg.copy(m1);
    const pm = new THREE.Mesh(pg, platesAtlas());
    pm.userData.own = true;
    body.add(pm);
  }
  // livery
  const extras = {};
  if (S.livery === 'police') {
    const mat = decalMat('police', (c, w, h) => {
      c.fillStyle = '#1d4f9c'; c.fillRect(0, 70, w, 34);
      c.fillStyle = '#2f8f4e'; c.fillRect(0, 104, w, 8);
      c.fillStyle = '#1d4f9c'; c.font = 'bold 46px GGCond, GGFont, sans-serif'; c.textAlign = 'center'; c.fillText('МІЛІЦЫЯ', w / 2, 52);
      c.fillStyle = '#ffffff'; c.font = 'bold 24px GGCond, GGFont, sans-serif'; c.fillText('102', w / 2, 96);
    });
    sideDecals(body, mat, S, 0.05, S.yb + 0.34, 1.8, 0.56);
    extras.siren = addSiren(body, S, S.glass[2][1] + 0.05, (S.glass[1][0] + S.glass[2][0]) / 2);
  } else if (S.livery === 'taxi') {
    const mat = decalMat('taxi', (c, w, h) => {
      for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { c.fillStyle = (i + j) % 2 ? '#111' : '#f2c40c'; c.fillRect(i * 32, 80 + j * 16, 32, 16); }
      c.fillStyle = '#111'; c.font = 'bold 44px GGCond, GGFont, sans-serif'; c.textAlign = 'center'; c.fillText('ТАКСІ  7788', w / 2, 56);
    });
    sideDecals(body, mat, S, 0.05, S.yb + 0.34, 1.9, 0.6);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.24), decalMat('taxisign', (c, w, h) => {
      c.fillStyle = '#f2c40c'; c.fillRect(0, 0, w, h); c.fillStyle = '#111'; c.font = 'bold 80px GGCond, GGFont, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('ТАКСІ', w / 2, h / 2 + 4);
    }, 512, 160));
    sign.position.set(0, S.glass[2][1] + 0.12, (S.glass[1][0] + S.glass[2][0]) / 2);
    sign.rotation.y = Math.PI / 2;
    sign.userData.own = true;
    body.add(sign);
    extras.taxiSign = sign;
  } else if (S.livery === 'amap') {
    const mat = decalMat('amap', (c, w, h) => {
      c.fillStyle = '#c9a227'; c.fillRect(0, 88, w, 14);
      c.fillStyle = '#ffffff'; c.font = 'bold 54px GGCond, GGFont, sans-serif'; c.textAlign = 'center'; c.fillText('АМАП  •  МІЛІЦЫЯ', w / 2, 62);
    });
    sideDecals(body, mat, S, -0.1, 1.07, 3.6, 0.42);
    extras.siren = addSiren(body, S, 2.08, 1.0);
  } else if (S.livery === 'ambulance') {
    const mat = decalMat('amb', (c, w, h) => {
      c.fillStyle = '#d0202a'; c.fillRect(0, 84, w, 20);
      c.fillStyle = '#d0202a'; c.font = 'bold 40px GGCond, GGFont, sans-serif'; c.textAlign = 'center'; c.fillText('ХУТКАЯ ДАПАМОГА  103', w / 2, 60);
    });
    sideDecals(body, mat, S, -0.1, 1.07, 3.6, 0.42);
    extras.siren = addSiren(body, S, 2.08, 1.0);
  } else if (S.livery === 'pochta') {
    const mat = decalMat('pochta', (c, w, h) => {
      c.fillStyle = '#f5c518'; c.fillRect(0, 88, w, 16);
      c.fillStyle = '#ffffff'; c.font = 'bold 52px GGCond, GGFont, sans-serif'; c.textAlign = 'center'; c.fillText('ПОШТА', w / 2, 62);
    });
    sideDecals(body, mat, S, -0.4, 1.07, 3.4, 0.42);
  }
  if (S.bus) {
    const mat = decalMat('bus', (c, w, h) => {
      c.fillStyle = '#ffffff'; c.font = 'bold 54px GGCond, GGFont, sans-serif'; c.textAlign = 'center'; c.fillText('ГЛЫБОКАЕ  •  ГОРАДСКІ', w / 2, 64);
    }, 1024, 128);
    sideDecals(body, mat, S, 0.3, 0.75, 4.4, 0.5);
    const route = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.32), decalMat('busroute', (c, w, h) => {
      c.fillStyle = '#101010'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffb000'; c.font = 'bold 64px GGCond, GGFont, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('1  ВОКЗАЛ — ЦЕНТР', w / 2, h / 2 + 4);
    }, 1024, 128));
    route.position.set(0, 2.82, S.L / 2 + 0.02);
    route.userData.own = true;
    body.add(route);
  }
  if (S.sport) {
    const mat = decalMat('bolid', (c, w, h) => {
      c.fillStyle = '#ffffff';
      c.beginPath(); c.arc(70, 64, 34, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#9b0a2a'; c.beginPath(); c.arc(70, 64, 28, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#ffffff'; c.font = 'bold 40px GGCond, GGFont, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('7', 70, 66);
      c.font = 'italic bold 44px GGCond, GGFont, sans-serif'; c.fillText('ВИШНЯ', 300, 66);
    });
    sideDecals(body, mat, S, 0.0, 0.5, 2.0, 0.5);
  }
  // wheels
  const wheels = [];
  for (const w of C.wheels) {
    const pivot = new THREE.Group();
    pivot.position.set(w.x, w.r, w.z);
    const geo = w.front && C.wheelF ? C.wheelF : C.wheel;
    const m = new THREE.Mesh(geo, DETAIL_MAT);
    m.castShadow = true;
    if (w.x < 0) m.rotation.y = Math.PI;
    const spin = new THREE.Group();
    spin.add(m);
    pivot.add(spin);
    g.add(pivot);
    wheels.push({ pivot, spin, front: w.front, x: w.x, z: w.z, r: w.r, base: w.r });
  }
  // driver dummy
  const drv = makeDriverDummy();
  drv.position.set(S.W * 0.22, S.seat[1], S.seat[0]);
  drv.visible = false;
  body.add(drv);
  // glow sprites for headlights
  const glows = [];
  if (!S.tractor) {
    for (const s of [1, -1]) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.glow, color: 0xfff1c0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      const front = S.truck ? 3.6 : S.L / 2 + 0.1;
      sp.position.set(s * (S.W / 2 - 0.3), S.bus ? 0.75 : S.truck ? 1.25 : S.yb + 0.34, front);
      sp.scale.set(1.6, 1.6, 1);
      body.add(sp);
      glows.push(sp);
    }
  }
  return { group: g, body, wheels, paintMesh, paintMat: paintM, lfMat, lrMat, driver: drv, glows, extras, meshes };
}

function mergeUV(list) {
  const out = new THREE.BufferGeometry();
  const names = ['position', 'normal', 'uv'];
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const n of names) {
    const sz = parts[0].attributes[n].itemSize;
    let tot = 0;
    for (const p of parts) tot += p.attributes[n].array.length;
    const arr = new Float32Array(tot);
    let o = 0;
    for (const p of parts) { arr.set(p.attributes[n].array, o); o += p.attributes[n].array.length; }
    out.setAttribute(n, new THREE.BufferAttribute(arr, sz));
  }
  return out;
}

const SIREN_BASE = new THREE.BoxGeometry(1.1, 0.07, 0.24);
const SIREN_LAMP = new THREE.BoxGeometry(0.46, 0.12, 0.22);
function addSiren(body, S, y, u) {
  const base = new THREE.Mesh(SIREN_BASE, DETAIL_MAT);
  base.position.set(0, y, u);
  body.add(base);
  const blue = new THREE.MeshStandardMaterial({ color: 0x0a2a8a, emissive: 0x2a5cff, emissiveIntensity: 0.2, roughness: 0.2 });
  const red = new THREE.MeshStandardMaterial({ color: 0x8a0a0a, emissive: 0xff2020, emissiveIntensity: 0.2, roughness: 0.2 });
  const b = new THREE.Mesh(SIREN_LAMP, blue);
  b.position.set(0.28, y + 0.08, u);
  const r = new THREE.Mesh(SIREN_LAMP, S.livery === 'ambulance' ? blue : red);
  r.position.set(-0.28, y + 0.08, u);
  body.add(b, r);
  const mk = (col, x) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.glow, color: col, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.position.set(x, y + 0.1, u);
    sp.scale.set(2.4, 2.4, 1);
    body.add(sp);
    return sp;
  };
  return { blue, red, gb: mk(0x3060ff, 0.3), gr: mk(S.livery === 'ambulance' ? 0x3060ff : 0xff2020, -0.3), on: false };
}

let DRIVER_GEO = null;
function makeDriverDummy() {
  if (!DRIVER_GEO) {
    const parts = [
      prep(new THREE.CapsuleGeometry(0.16, 0.25, 2, 8).scale(1.1, 1, 0.7).translate(0, 0.35, -0.05), '#3a3f47'),
      prep(new THREE.IcosahedronGeometry(0.11, 1).translate(0, 0.72, 0), '#e8b796'),
      prep(new THREE.SphereGeometry(0.115, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.74, -0.01), '#3b2a1e'),
      prep(new THREE.CapsuleGeometry(0.05, 0.3, 2, 6).rotateX(-1.2).translate(0.2, 0.42, 0.18), '#3a3f47'),
      prep(new THREE.CapsuleGeometry(0.05, 0.3, 2, 6).rotateX(-1.2).translate(-0.2, 0.42, 0.18), '#3a3f47'),
    ];
    DRIVER_GEO = mergeList(parts);
  }
  const m = new THREE.Mesh(DRIVER_GEO, DETAIL_MAT);
  return m;
}

// ---------------------------------------------------------------- parked (instanced) geometry
const PCACHE = {};
export function parkedGeometry(type) {
  if (PCACHE[type]) return PCACHE[type];
  const C = buildType(type);
  const rest = [];
  const cl = (g, hex) => { const x = g.clone(); colorize(x, hex); return x; };
  rest.push(C.detail.clone());
  rest.push(cl(C.glass, '#1c2733'));
  rest.push(cl(C.lightF, '#e8e2cc'));
  rest.push(cl(C.lightR, '#6a0c0c'));
  for (const w of C.wheels) {
    const g = (w.front && C.wheelF ? C.wheelF : C.wheel).clone();
    if (w.x < 0) g.rotateY(Math.PI);
    g.translate(w.x, w.r, w.z);
    rest.push(g);
  }
  const res = { paint: C.paint, rest: mergeList(rest), spec: C.spec };
  for (const g of rest) g.dispose();
  PCACHE[type] = res;
  return res;
}

export function vehicleName(type) { return typeSpec(type).name; }
