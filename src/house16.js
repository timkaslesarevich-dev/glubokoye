// Дом на ул. Максима Горького, 16А (Глубокое) — modelled by hand from the OpenStreetMap footprint and
// satellite imagery: L-shaped one-storey building (street wing with a brown metal roof, yard wing with grey slate),
// a veranda, a yard with sheds, woodpile, well, garden beds, apple trees, picket fence and gate.
// The player can walk in: rooms with furniture, a bed to sleep/save, a wardrobe, a TV and a safe in the workshop.
import * as THREE from 'three';
import { G } from './game.js';
import { RNG } from './util.js';
import { Vehicle } from './vehicle.js';

const H = 3.4;          // wall height (eaves)
const CEIL = 3.0;       // ceiling inside
const T = 0.4;          // outer wall thickness
const PT = 0.18;        // partition thickness

// ------------------------------------------------------------------ canvas textures
function cv(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
const rnd = new RNG(1616);
function noise(c, w, h, n, a, light) {
  for (let i = 0; i < n; i++) { c.fillStyle = light ? `rgba(255,255,255,${a * rnd.next()})` : `rgba(0,0,0,${a * rnd.next()})`; c.fillRect(rnd.next() * w, rnd.next() * h, 1 + rnd.next() * 2, 1 + rnd.next() * 2); }
}
const TEX = {};
function makeTextures() {
  if (TEX.plaster) return TEX;
  TEX.plaster = cv(256, 256, (c, w, h) => { c.fillStyle = '#e4d6b4'; c.fillRect(0, 0, w, h); noise(c, w, h, 2500, 0.08, false); noise(c, w, h, 1500, 0.15, true);
    c.fillStyle = 'rgba(120,90,50,0.08)'; for (let i = 0; i < 6; i++) c.fillRect(rnd.next() * w, 0, 18 + rnd.next() * 30, h); });
  TEX.brick = cv(256, 128, (c, w, h) => { c.fillStyle = '#d8cfc0'; c.fillRect(0, 0, w, h);
    for (let r = 0; r < 8; r++) for (let k = -1; k < 5; k++) { const x = k * 64 + (r % 2) * 32; c.fillStyle = `rgb(${130 + rnd.next() * 30},${58 + rnd.next() * 18},${40 + rnd.next() * 12})`; c.fillRect(x + 2, r * 16 + 2, 60, 12); } noise(c, w, h, 800, 0.15, false); });
  TEX.metal = cv(256, 256, (c, w, h) => { c.fillStyle = '#7b3f2c'; c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) { c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(x, 0, 3, h); c.fillStyle = 'rgba(255,200,170,0.12)'; c.fillRect(x + 3, 0, 2, h); }
    for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(${150 + rnd.next() * 60},${70 + rnd.next() * 30},30,0.25)`; c.beginPath(); c.arc(rnd.next() * w, rnd.next() * h, 4 + rnd.next() * 18, 0, 6.3); c.fill(); } noise(c, w, h, 1500, 0.1, false); });
  TEX.slate = cv(256, 256, (c, w, h) => { const g = c.createLinearGradient(0, 0, 32, 0); g.addColorStop(0, '#8d918f'); g.addColorStop(0.5, '#b0b3b0'); g.addColorStop(1, '#808482');
    c.fillStyle = g; for (let x = 0; x < w; x += 32) { c.save(); c.translate(x, 0); c.fillRect(0, 0, 32, h); c.restore(); }
    for (let y = 0; y < h; y += 64) { c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(0, y, w, 3); }
    for (let i = 0; i < 30; i++) { c.fillStyle = `rgba(70,90,60,${0.15 * rnd.next()})`; c.beginPath(); c.arc(rnd.next() * w, rnd.next() * h, 6 + rnd.next() * 20, 0, 6.3); c.fill(); } noise(c, w, h, 1200, 0.1, false); });
  TEX.window = cv(128, 160, (c, w, h) => { c.fillStyle = '#f2f0ea'; c.fillRect(0, 0, w, h);
    const gl = c.createLinearGradient(0, 0, w, h); gl.addColorStop(0, '#2d4256'); gl.addColorStop(0.45, '#5e7a92'); gl.addColorStop(0.55, '#2a3d50'); gl.addColorStop(1, '#1b2836');
    c.fillStyle = gl; c.fillRect(14, 14, w - 28, h - 28);
    c.fillStyle = '#f2f0ea'; c.fillRect(w / 2 - 4, 14, 8, h - 28); c.fillRect(14, 52, w - 28, 7);
    c.strokeStyle = '#c9c2b2'; c.lineWidth = 3; c.strokeRect(5, 5, w - 10, h - 10);
    c.fillStyle = '#d8d2c2'; c.fillRect(0, h - 10, w, 10); });
  TEX.windowIn = cv(128, 160, (c, w, h) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
    const gl = c.createLinearGradient(0, 0, 0, h); gl.addColorStop(0, '#cfe3f5'); gl.addColorStop(1, '#a9c79a'); c.fillStyle = gl; c.fillRect(14, 14, w - 28, h - 28);
    c.fillStyle = '#ffffff'; c.fillRect(w / 2 - 4, 14, 8, h - 28); c.fillRect(14, 52, w - 28, 7);
    c.fillStyle = 'rgba(255,255,255,0.55)'; for (let x = 0; x < w; x += 6) c.fillRect(x, 0, 3, h * 0.85);
    c.fillStyle = '#b8434a'; c.fillRect(0, 0, 16, h); c.fillRect(w - 16, 0, 16, h); });
  TEX.door = cv(128, 256, (c, w, h) => { c.fillStyle = '#6b4a2e'; c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) { c.fillStyle = `rgba(0,0,0,${0.1 + 0.1 * rnd.next()})`; c.fillRect(x, 0, 2, h); }
    c.strokeStyle = '#4a321e'; c.lineWidth = 6; c.strokeRect(14, 20, w - 28, h * 0.38); c.strokeRect(14, h * 0.5, w - 28, h * 0.42);
    c.fillStyle = '#c9a227'; c.fillRect(w - 26, h * 0.5, 8, 18); });
  TEX.wallpaper = cv(256, 256, (c, w, h) => { c.fillStyle = '#e9dcc0'; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(160,110,70,0.35)'; for (let y = 0; y < h; y += 32) for (let x = (y / 32) % 2 * 16; x < w; x += 32) { c.beginPath(); c.ellipse(x, y, 5, 9, 0.5, 0, 6.3); c.fill(); c.beginPath(); c.ellipse(x + 6, y + 4, 4, 7, -0.6, 0, 6.3); c.fill(); }
    c.fillStyle = 'rgba(120,80,50,0.2)'; for (let x = 0; x < w; x += 64) c.fillRect(x, 0, 2, h); });
  TEX.floor = cv(256, 256, (c, w, h) => { for (let y = 0; y < h; y += 32) { c.fillStyle = `rgb(${150 + rnd.next() * 25},${98 + rnd.next() * 15},${58 + rnd.next() * 12})`; c.fillRect(0, y, w, 32);
    c.fillStyle = 'rgba(60,35,15,0.5)'; c.fillRect(0, y, w, 2); const cut = rnd.next() * w; c.fillRect(cut, y, 2, 32);
    for (let k = 0; k < 6; k++) { c.fillStyle = 'rgba(80,50,25,0.15)'; c.fillRect(0, y + 4 + k * 5, w, 1); } } });
  TEX.carpet = cv(256, 256, (c, w, h) => { c.fillStyle = '#7a1a1f'; c.fillRect(0, 0, w, h); c.strokeStyle = '#d9b26a'; c.lineWidth = 6; c.strokeRect(10, 10, w - 20, h - 20);
    c.strokeStyle = '#1f3b6b'; c.lineWidth = 10; c.strokeRect(26, 26, w - 52, h - 52);
    c.fillStyle = '#d9b26a'; c.translate(w / 2, h / 2); for (let i = 0; i < 8; i++) { c.rotate(Math.PI / 4); c.beginPath(); c.moveTo(0, 0); c.lineTo(18, 60); c.lineTo(0, 90); c.lineTo(-18, 60); c.closePath(); c.fill(); }
    c.fillStyle = '#1f3b6b'; c.beginPath(); c.arc(0, 0, 26, 0, 6.3); c.fill(); c.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i < 40; i++) { c.fillStyle = ['#d9b26a', '#1f3b6b', '#e8e0cf'][i % 3]; c.fillRect(30 + (i % 10) * 20, i < 20 ? 34 : 212, 8, 8); } });
  TEX.boards = cv(256, 256, (c, w, h) => { for (let x = 0; x < w; x += 22) { c.fillStyle = `rgb(${88 + rnd.next() * 20},${66 + rnd.next() * 14},${46 + rnd.next() * 10})`; c.fillRect(x, 0, 22, h); c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(x, 0, 2, h); } noise(c, w, h, 1200, 0.2, false); });
  TEX.logs = cv(256, 128, (c, w, h) => { c.fillStyle = '#4a3422'; c.fillRect(0, 0, w, h); for (let y = 10; y < h; y += 19) for (let x = 10 + (y % 2) * 9; x < w; x += 19) { c.fillStyle = `rgb(${190 + rnd.next() * 30},${150 + rnd.next() * 30},${100 + rnd.next() * 20})`; c.beginPath(); c.arc(x, y, 8, 0, 6.3); c.fill(); c.strokeStyle = 'rgba(120,80,40,0.6)'; c.beginPath(); c.arc(x, y, 4, 0, 6.3); c.stroke(); } });
  TEX.tiles = cv(128, 128, (c, w, h) => { c.fillStyle = '#c8c3b6'; c.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 32) for (let x = 0; x < w; x += 32) { c.fillStyle = `rgb(${236 + rnd.next() * 10},${234 + rnd.next() * 10},${226 + rnd.next() * 10})`; c.fillRect(x + 2, y + 2, 28, 28); c.strokeStyle = 'rgba(40,80,140,0.5)'; c.lineWidth = 2; c.strokeRect(x + 9, y + 9, 14, 14); } });
  TEX.soil = cv(128, 128, (c, w, h) => { c.fillStyle = '#3e2c1e'; c.fillRect(0, 0, w, h); noise(c, w, h, 2000, 0.3, false); noise(c, w, h, 600, 0.12, true); });
  TEX.gravel = cv(256, 256, (c, w, h) => { c.fillStyle = '#8a7f70'; c.fillRect(0, 0, w, h); for (let i = 0; i < 3000; i++) { const g = 90 + rnd.next() * 90; c.fillStyle = `rgb(${g},${g - 6},${g - 14})`; c.fillRect(rnd.next() * w, rnd.next() * h, 2 + rnd.next() * 3, 2 + rnd.next() * 3); } });
  TEX.plate = cv(512, 128, (c, w, h) => { c.fillStyle = '#1f4f9a'; c.fillRect(0, 0, w, h); c.strokeStyle = '#fff'; c.lineWidth = 6; c.strokeRect(8, 8, w - 16, h - 16);
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = 'bold 34px GGCond, sans-serif'; c.fillText('вул. МАКСІМА ГОРКАГА', w / 2, 52); c.font = 'bold 44px GGCond, sans-serif'; c.fillText('16А', w / 2, 102); });
  TEX.tv = cv(256, 192, (c, w, h) => { c.fillStyle = '#0d1a2a'; c.fillRect(0, 0, w, h); c.fillStyle = '#c8102e'; c.fillRect(0, h - 44, w, 44);
    c.fillStyle = '#fff'; c.font = 'bold 22px GGCond, sans-serif'; c.fillText('ГЛЫБОЦКІЯ НАВІНЫ', 12, h - 16);
    c.fillStyle = '#ffd23a'; c.font = 'bold 26px GGCond, sans-serif'; c.fillText('Ураджай вішні —', 14, 52); c.fillText('рэкордны!', 14, 86);
    c.fillStyle = '#9bd'; c.fillRect(170, 30, 70, 90); c.fillStyle = '#b1001c'; c.beginPath(); c.arc(190, 90, 14, 0, 6.3); c.arc(218, 92, 14, 0, 6.3); c.fill(); });
  TEX.tvOff = cv(16, 16, (c) => { c.fillStyle = '#0a0c0e'; c.fillRect(0, 0, 16, 16); });
  TEX.pegboard = cv(256, 128, (c, w, h) => { c.fillStyle = '#b89a6a'; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(0,0,0,0.35)'; for (let y = 8; y < h; y += 16) for (let x = 8; x < w; x += 16) c.fillRect(x, y, 3, 3);
    c.fillStyle = '#555'; c.fillRect(30, 30, 8, 60); c.fillRect(20, 26, 28, 10); c.fillStyle = '#b3202a'; c.fillRect(80, 40, 50, 10); c.fillStyle = '#333'; c.fillRect(150, 25, 6, 70); c.fillRect(140, 25, 26, 6); c.fillStyle = '#c9a227'; c.fillRect(200, 40, 30, 40); });
  TEX.shelf = cv(128, 256, (c, w, h) => { c.fillStyle = '#5a3d24'; c.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 64) { c.fillStyle = '#3a2614'; c.fillRect(0, y + 58, w, 6);
    for (let x = 6; x < w - 20; x += 24) { c.fillStyle = ['#c94a2a', '#3d7a2a', '#d9a520', '#7a1a40'][(x + y) % 4]; c.fillRect(x, y + 22, 18, 36); c.fillStyle = '#d9d0b0'; c.fillRect(x, y + 16, 18, 8); } } });
  return TEX;
}

// ------------------------------------------------------------------ geometry accumulators
class Acc {
  constructor() { this.p = []; this.n = []; this.u = []; this.i = []; }
  quad(a, b, c, d, n, uv) {
    const o = this.p.length / 3;
    for (const v of [a, b, c, d]) { this.p.push(v[0], v[1], v[2]); this.n.push(n[0], n[1], n[2]); }
    this.u.push(...uv);
    this.i.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  tri(a, b, c, n, uv) {
    const o = this.p.length / 3;
    for (const v of [a, b, c]) { this.p.push(v[0], v[1], v[2]); this.n.push(n[0], n[1], n[2]); }
    this.u.push(...uv);
    this.i.push(o, o + 1, o + 2);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

export class House16 {
  constructor() {
    makeTextures();
    this.group = new THREE.Group();
    this.roofGroup = new THREE.Group();
    this.group.add(this.roofGroup);
    G.scene.add(this.group);
    this.acc = {};
    this.mats = {};
    this.segs = [];
    this.inside = false;
    this.rooms = [
      { n: 'Зала', x0: 1148.1, x1: 1156.0, z0: -102.9, z1: -95.6 },
      { n: 'Кухня', x0: 1156.0, x1: 1164.0, z0: -102.9, z1: -95.6 },
      { n: 'Спальня', x0: 1164.0, x1: 1172.8, z0: -102.9, z1: -95.6 },
      { n: 'Сталовая', x0: 1172.8, x1: 1182.8, z0: -102.9, z1: -94.0 },
      { n: 'Майстэрня', x0: 1173.2, x1: 1182.8, z0: -94.0, z1: -79.5 },
      { n: 'Веранда', x0: 1166.9, x1: 1173.2, z0: -85.5, z1: -79.5 },
    ];
    this.interact = [];
    this.build();
    this.light = new THREE.PointLight(0xffdcae, 0, 14, 1.6);
    this.light.position.set(1160, -50, -99);
    G.scene.add(this.light);
    G.world.addSegments(this.segs);
    this.clearArea();
    this.hintT = 0;
    this.tvOn = false;
    this.safeDay = -1;
    this.dogT = 0;
    G.data.landmarks.push({ id: 'gorky16', title: 'Дом на Горького, 16А', x: 1165, z: -92, r: 30, spawn: [1160.05, -92.0, Math.PI], car: [1149.0, -89.6, Math.PI / 2],
      text: 'Одноэтажный Г-образный дом на углу улиц Горького и Пушкина: корпус вдоль улицы под коричневой жестью и дворовый флигель под шифером, двор с сараями, колодцем и огородом.' });
    const car = new Vehicle('nivushka', 1149.0, -89.6, Math.PI / 2, { color: '#3f6e3a', persistent: true });
    car.inHandbrake = 1; car.playerOwned = true;
  }

  mat(key) {
    if (this.mats[key]) return this.mats[key];
    const T2 = TEX;
    const mk = (o) => new THREE.MeshStandardMaterial(o);
    const m = {
      plaster: () => mk({ map: T2.plaster, roughness: 0.95 }),
      brick: () => mk({ map: T2.brick, roughness: 0.9 }),
      metal: () => mk({ map: T2.metal, roughness: 0.55, metalness: 0.45, side: THREE.DoubleSide }),
      slate: () => mk({ map: T2.slate, roughness: 0.85, side: THREE.DoubleSide }),
      white: () => mk({ color: 0xf0ece2, roughness: 0.8 }),
      window: () => mk({ map: T2.window, roughness: 0.25, metalness: 0.2, emissive: 0xffc27a, emissiveIntensity: 0, emissiveMap: T2.windowIn }),
      windowIn: () => mk({ map: T2.windowIn, roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.25, emissiveMap: T2.windowIn }),
      door: () => mk({ map: T2.door, roughness: 0.7 }),
      wallpaper: () => mk({ map: T2.wallpaper, roughness: 0.95 }),
      floor: () => mk({ map: T2.floor, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      ceiling: () => mk({ color: 0xf4f1ea, roughness: 1 }),
      carpet: () => mk({ map: T2.carpet, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
      wood: () => mk({ color: 0x6e4a2c, roughness: 0.6 }),
      darkwood: () => mk({ color: 0x3f2a1a, roughness: 0.5 }),
      fabric: () => mk({ color: 0x7c2f2c, roughness: 1 }),
      blanket: () => mk({ color: 0x35608f, roughness: 1 }),
      linen: () => mk({ color: 0xf2efe6, roughness: 1 }),
      steel: () => mk({ color: 0x9aa0a6, roughness: 0.35, metalness: 0.7 }),
      black: () => mk({ color: 0x15171a, roughness: 0.4 }),
      green: () => mk({ color: 0x3f7a3a, roughness: 0.8 }),
      fence: () => mk({ color: 0x4f8a4a, roughness: 0.85 }),
      boards: () => mk({ map: T2.boards, roughness: 0.95 }),
      logs: () => mk({ map: T2.logs, roughness: 1 }),
      tiles: () => mk({ map: T2.tiles, roughness: 0.4 }),
      soil: () => mk({ map: T2.soil, roughness: 1 }),
      gravel: () => mk({ map: T2.gravel, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      plate: () => mk({ map: T2.plate, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
      tv: () => mk({ map: T2.tvOff, emissive: 0xffffff, emissiveMap: T2.tvOff, emissiveIntensity: 0.9 }),
      pegboard: () => mk({ map: T2.pegboard, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
      shelf: () => mk({ map: T2.shelf, roughness: 0.8 }),
      red: () => mk({ color: 0xa3262a, roughness: 0.6 }),
      leaves: () => mk({ color: 0x4d7a2c, roughness: 0.9 }),
      bark: () => mk({ color: 0x4a3626, roughness: 1 }),
      lamp: () => mk({ color: 0xfff3d6, emissive: 0xffd89a, emissiveIntensity: 0 }),
      sheet1: () => mk({ color: 0xe8e4f0, roughness: 1, side: THREE.DoubleSide }),
      sheet2: () => mk({ color: 0xd65c5c, roughness: 1, side: THREE.DoubleSide }),
      sheet3: () => mk({ color: 0x5c8ad6, roughness: 1, side: THREE.DoubleSide }),
      dog: () => mk({ color: 0x8a5a2b, roughness: 1 }),
    }[key]();
    this.mats[key] = m;
    return m;
  }
  A(key, roof = false) {
    const k = (roof ? 'R:' : '') + key;
    if (!this.acc[k]) this.acc[k] = { a: new Acc(), key, roof };
    return this.acc[k].a;
  }

  // axis-aligned box; mats = material key or {px,nx,py,ny,pz,nz}; ts = texture tile size in metres
  box(x0, x1, y0, y1, z0, z1, mats, ts = 2, opts = {}) {
    const m = typeof mats === 'string' ? { px: mats, nx: mats, py: mats, ny: mats, pz: mats, nz: mats } : mats;
    const f = (k, a, b, c, d, n, uv) => { if (m[k]) this.A(m[k], opts.roof).quad(a, b, c, d, n, uv); };
    const s = 1 / ts;
    f('pz', [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [x0 * s, y0 * s, x1 * s, y0 * s, x1 * s, y1 * s, x0 * s, y1 * s]);
    f('nz', [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [-x1 * s, y0 * s, -x0 * s, y0 * s, -x0 * s, y1 * s, -x1 * s, y1 * s]);
    f('px', [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [-z1 * s, y0 * s, -z0 * s, y0 * s, -z0 * s, y1 * s, -z1 * s, y1 * s]);
    f('nx', [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [z0 * s, y0 * s, z1 * s, y0 * s, z1 * s, y1 * s, z0 * s, y1 * s]);
    f('py', [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [x0 * s, -z1 * s, x1 * s, -z1 * s, x1 * s, -z0 * s, x0 * s, -z0 * s]);
    f('ny', [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], [x0 * s, z0 * s, x1 * s, z0 * s, x1 * s, z1 * s, x0 * s, z1 * s]);
    if (opts.solid) this.segs.push(x0, z0, x1, z0, x1, z0, x1, z1, x1, z1, x0, z1, x0, z1, x0, z0);
  }
  // quad facing direction (nx,nz) centred at (cx,cz) on a wall, width w, from y0 to y1
  wallQuad(key, cx, cz, nx, nz, w, y0, y1, off = 0.02) {
    const rx = -nz, rz = nx;   // right when looking at the face from outside... (for +z face right is +x)
    const x = cx + nx * off, z = cz + nz * off;
    const a = [x - (rx * w) / 2 * -1, y0, z - (rz * w) / 2 * -1];
    void a;
    const L = [x + (-rx) * w / 2, z + (-rz) * w / 2], R = [x + rx * w / 2, z + rz * w / 2];
    // viewer facing the quad: right-hand side is (−nz, nx) rotated... use explicit orientation per normal
    let p0, p1;
    if (nz > 0.5) { p0 = [cx - w / 2, cz + off]; p1 = [cx + w / 2, cz + off]; }
    else if (nz < -0.5) { p0 = [cx + w / 2, cz - off]; p1 = [cx - w / 2, cz - off]; }
    else if (nx > 0.5) { p0 = [cx + off, cz + w / 2]; p1 = [cx + off, cz - w / 2]; }
    else { p0 = [cx - off, cz - w / 2]; p1 = [cx - off, cz + w / 2]; }
    void L; void R;
    this.A(key).quad([p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]], [nx, 0, nz], [0, 0, 1, 0, 1, 1, 0, 1]);
  }

  // wall along x (z between z0..z1) or along z, split around door openings; outer = side facing outside (null for partitions)
  wallX(x0, x1, z0, z1, outer, doors = [], y1 = H) {
    let cur = x0;
    const pieces = [];
    for (const [d0, d1] of doors.slice().sort((a, b) => a[0] - b[0])) { pieces.push([cur, d0]); cur = d1; }
    pieces.push([cur, x1]);
    const inK = 'wallpaper';
    for (const [a, b] of pieces) {
      if (b - a < 0.02) continue;
      const m = { px: 'plaster', nx: 'plaster', py: 'plaster', pz: outer === 'pz' ? 'plaster' : inK, nz: outer === 'nz' ? 'plaster' : inK };
      this.box(a, b, 0, Math.min(y1, outer ? y1 : CEIL), z0, z1, m, 2, { solid: true });
      if (outer) this.box(a, b, 0, 0.55, outer === 'pz' ? z1 : z0 - 0.08, outer === 'pz' ? z1 + 0.08 : z0, 'brick', 1);
    }
    for (const [d0, d1] of doors) {   // lintel + door leaf hint (open door shown as frame)
      this.box(d0, d1, 2.15, outer ? H : CEIL, z0, z1, { pz: outer === 'pz' ? 'plaster' : 'wallpaper', nz: outer === 'nz' ? 'plaster' : 'wallpaper', ny: 'white' });
    }
    if (outer) this.box(x0 - 0.05, x1 + 0.05, H - 0.25, H, outer === 'pz' ? z1 : z0 - 0.12, outer === 'pz' ? z1 + 0.12 : z0, 'white', 1);
  }
  wallZ(z0, z1, x0, x1, outer, doors = [], y1 = H) {
    let cur = z0;
    const pieces = [];
    for (const [d0, d1] of doors.slice().sort((a, b) => a[0] - b[0])) { pieces.push([cur, d0]); cur = d1; }
    pieces.push([cur, z1]);
    for (const [a, b] of pieces) {
      if (b - a < 0.02) continue;
      const m = { pz: 'plaster', nz: 'plaster', py: 'plaster', px: outer === 'px' ? 'plaster' : 'wallpaper', nx: outer === 'nx' ? 'plaster' : 'wallpaper' };
      this.box(x0, x1, 0, Math.min(y1, outer ? y1 : CEIL), a, b, m, 2, { solid: true });
      if (outer) this.box(outer === 'px' ? x1 : x0 - 0.08, outer === 'px' ? x1 + 0.08 : x0, 0, 0.55, a, b, 'brick', 1);
    }
    for (const [d0, d1] of doors) this.box(x0, x1, 2.15, outer ? H : CEIL, d0, d1, { px: outer === 'px' ? 'plaster' : 'wallpaper', nx: outer === 'nx' ? 'plaster' : 'wallpaper', ny: 'white' });
    if (outer) this.box(outer === 'px' ? x1 : x0 - 0.12, outer === 'px' ? x1 + 0.12 : x0, H - 0.25, H, z0 - 0.05, z1 + 0.05, 'white', 1);
  }
  // windows: outside (dark glass, glowing at night) + inside (light, with curtains)
  win(cx, cz, nx, nz, w = 1.25, inner = true) {
    this.wallQuad('window', cx, cz, nx, nz, w, 0.95, 2.45, 0.03);
    // white surround (наличник)
    this.wallQuad('white', cx, cz, nx, nz, w + 0.3, 0.85, 0.95, 0.06);
    this.wallQuad('white', cx, cz, nx, nz, w + 0.3, 2.45, 2.62, 0.05);
    if (inner) this.wallQuad('windowIn', cx - nx * (T + 0.06), cz - nz * (T + 0.06), -nx, -nz, w, 0.95, 2.45, 0.0);
  }
  doorLeaf(cx, cz, nx, nz, w = 1.0) { this.wallQuad('door', cx, cz, nx, nz, w, 0, 2.12, -0.15); }

  // gabled roof along x (ridge at z = zr) or along z
  roofX(x0, x1, z0, z1, rise, key, gable0 = true, gable1 = true) {
    const zr = (z0 + z1) / 2, hw = (z1 - z0) / 2, ov = 0.45;
    const yE = H - (ov * rise) / hw, yR = H + rise;
    const R = this.A(key, true);
    const xa = x0 - ov, xb = x1 + ov, za = z0 - ov, zb = z1 + ov;
    const sl = Math.hypot(hw + ov, rise + (ov * rise) / hw);
    const n1 = [0, (hw) / Math.hypot(hw, rise), -rise / Math.hypot(hw, rise)], n2 = [0, n1[1], -n1[2]];
    R.quad([xb, yE, za], [xa, yE, za], [xa, yR, zr], [xb, yR, zr], n1, [xb / 2, 0, xa / 2, 0, xa / 2, sl / 2, xb / 2, sl / 2]);
    R.quad([xa, yE, zb], [xb, yE, zb], [xb, yR, zr], [xa, yR, zr], n2, [xa / 2, 0, xb / 2, 0, xb / 2, sl / 2, xa / 2, sl / 2]);
    // underside of the overhang
    const G2 = this.A('white', true);
    G2.quad([xa, yE - 0.02, za], [xb, yE - 0.02, za], [xb, H - 0.02, z0], [xa, H - 0.02, z0], [0, -1, 0], [0, 0, 1, 0, 1, 1, 0, 1]);
    G2.quad([xb, yE - 0.02, zb], [xa, yE - 0.02, zb], [xa, H - 0.02, z1], [xb, H - 0.02, z1], [0, -1, 0], [0, 0, 1, 0, 1, 1, 0, 1]);
    const P = this.A('plaster', true);
    if (gable0) P.tri([x0, H, z0], [x0, H, z1], [x0, yR, zr], [-1, 0, 0], [z0 / 2, H / 2, z1 / 2, H / 2, zr / 2, yR / 2]);
    if (gable1) P.tri([x1, H, z1], [x1, H, z0], [x1, yR, zr], [1, 0, 0], [-z1 / 2, H / 2, -z0 / 2, H / 2, -zr / 2, yR / 2]);
  }
  roofZ(z0, z1, x0, x1, rise, key, gable0 = true, gable1 = true) {
    const xr = (x0 + x1) / 2, hw = (x1 - x0) / 2, ov = 0.45;
    const yE = H - (ov * rise) / hw, yR = H + rise;
    const R = this.A(key, true);
    const xa = x0 - ov, xb = x1 + ov, za = z0 - ov, zb = z1 + ov;
    const sl = Math.hypot(hw + ov, rise + (ov * rise) / hw);
    const d = Math.hypot(hw, rise);
    R.quad([xa, yE, za], [xa, yE, zb], [xr, yR, zb], [xr, yR, za], [-rise / d, hw / d, 0], [za / 2, 0, zb / 2, 0, zb / 2, sl / 2, za / 2, sl / 2]);
    R.quad([xb, yE, zb], [xb, yE, za], [xr, yR, za], [xr, yR, zb], [rise / d, hw / d, 0], [zb / 2, 0, za / 2, 0, za / 2, sl / 2, zb / 2, sl / 2]);
    const G2 = this.A('white', true);
    G2.quad([xa, yE - 0.02, zb], [xa, yE - 0.02, za], [x0, H - 0.02, za], [x0, H - 0.02, zb], [0, -1, 0], [0, 0, 1, 0, 1, 1, 0, 1]);
    G2.quad([xb, yE - 0.02, za], [xb, yE - 0.02, zb], [x1, H - 0.02, zb], [x1, H - 0.02, za], [0, -1, 0], [0, 0, 1, 0, 1, 1, 0, 1]);
    const P = this.A('plaster', true);
    if (gable0) P.tri([x1, H, z0], [x0, H, z0], [xr, yR, z0], [0, 0, -1], [-x1 / 2, H / 2, -x0 / 2, H / 2, -xr / 2, yR / 2]);
    if (gable1) P.tri([x0, H, z1], [x1, H, z1], [xr, yR, z1], [0, 0, 1], [x0 / 2, H / 2, x1 / 2, H / 2, xr / 2, yR / 2]);
  }

  // ------------------------------------------------------------------ the building
  build() {
    // --- outer walls (footprint from OSM ways 152319206 + 152319019)
    this.wallX(1147.7, 1183.2, -103.3, -103.3 + T, 'nz');                                   // street facade (north)
    this.wallZ(-103.3, -79.1, 1183.2 - T, 1183.2, 'px');                                      // east facade (ul. Pushkina side)
    this.wallX(1166.5, 1183.2, -79.1 - T, -79.1, 'pz');                                       // south end of the yard wing + veranda
    this.wallZ(-85.9, -79.1, 1166.5, 1166.5 + T, 'nx', [[-81.1, -80.1]]);                    // veranda west, door
    this.wallX(1166.5, 1172.8, -85.9, -85.9 + T, 'nz');                                       // veranda north
    this.wallZ(-95.2, -85.9, 1172.8, 1172.8 + T, 'nx');                                       // yard wing west facade
    this.wallX(1147.7, 1173.2, -95.2 - T, -95.2, 'pz', [[1159.5, 1160.6]]);                  // street wing yard facade, main door
    this.wallZ(-103.3, -95.2, 1147.7, 1147.7 + T, 'nx');                                      // west gable
    // --- partitions
    this.wallZ(-102.9, -95.6, 1156.0 - PT / 2, 1156.0 + PT / 2, null, [[-99.6, -98.6]]);
    this.wallZ(-102.9, -95.6, 1164.0 - PT / 2, 1164.0 + PT / 2, null, [[-97.4, -96.4]]);
    this.wallZ(-102.9, -95.6, 1172.8, 1173.2, null, [[-100.2, -99.2]]);
    this.wallX(1173.2, 1182.8, -94.0 - PT / 2, -94.0 + PT / 2, null, [[1177.4, 1178.4]]);
    this.wallZ(-85.5, -79.5, 1172.8, 1173.2, null, [[-83.4, -82.4]]);
    // --- doors (frames/leaves seen from outside)
    this.box(1159.42, 1159.5, 0, 2.1, -96.6, -95.6, 'door', 1);      // door leaves standing open inside
    this.box(1166.9, 1167.9, 0, 2.1, -81.18, -81.1, 'door', 1);
    // porch canopy and steps at the main entrance
    this.box(1158.9, 1161.2, 2.7, 2.8, -95.2, -93.7, { py: 'metal', ny: 'white', pz: 'white', px: 'white', nx: 'white' }, 1, { roof: true });
    for (const x of [1159.0, 1161.0]) this.box(x - 0.06, x + 0.06, 0, 2.7, -93.85, -93.73, 'white', 1);
    this.box(1159.0, 1161.1, 0, 0.16, -95.2, -94.3, 'brick', 1);
    // --- windows (street facade has the regular rhythm seen on the satellite image)
    for (const x of [1150.4, 1153.6, 1158.0, 1161.9, 1166.1, 1169.7, 1175.4, 1180.4]) this.win(x, -103.3, 0, -1);
    for (const z of [-100.6, -97.1, -91.6, -88.1, -84.6, -81.6]) this.win(1183.2, z, 1, 0);
    for (const x of [1176.0, 1180.0]) this.win(x, -79.1, 0, 1);
    for (const x of [1168.4, 1171.2]) this.win(x, -79.1, 0, 1, 1.6);
    for (const z of [-84.5, -82.7]) this.win(1166.5, z, -1, 0, 1.0);
    this.win(1169.6, -85.9, 0, -1, 1.6);
    for (const z of [-92.6, -88.6]) this.win(1172.8, z, -1, 0);
    for (const x of [1150.9, 1154.2, 1163.4, 1167.0, 1170.6]) this.win(x, -95.2, 0, 1);
    for (const z of [-101.0, -97.5]) this.win(1147.7, z, -1, 0);
    // address plate on the corner of the street facade
    this.wallQuad('plate', 1181.6, -103.3, 0, -1, 0.9, 2.55, 2.78, 0.07);
    // --- roofs: street wing (brown metal, ridge along the street), yard wing (grey slate), veranda (lean-to)
    this.roofX(1147.7, 1178.0, -103.3, -95.2, 2.4, 'metal', true, false);
    this.roofZ(-103.3, -79.1, 1172.8, 1183.2, 2.6, 'slate', true, true);
    {
      const R = this.A('slate', true);
      R.quad([1166.05, 2.95, -78.65], [1172.8, 3.35, -78.65], [1172.8, 3.35, -86.35], [1166.05, 2.95, -86.35], [-0.06, 1, 0], [0, 0, 3.4, 0, 3.4, 3.8, 0, 3.8]);
    }
    // chimneys
    this.box(1156.4, 1157.2, 3.0, 6.6, -102.6, -101.8, { px: 'brick', nx: 'brick', pz: 'brick', nz: 'brick', py: 'black' }, 1, { roof: true });
    this.box(1179.0, 1179.8, 3.0, 6.9, -90.5, -89.7, { px: 'brick', nx: 'brick', pz: 'brick', nz: 'brick', py: 'black' }, 1, { roof: true });
    // ceilings (seen only from below) and floors
    const C = this.A('ceiling');
    for (const r of [[1147.9, 1173.0, -103.1, -95.4], [1173.0, 1183.0, -103.1, -79.3], [1166.7, 1173.0, -85.7, -79.3]]) {
      C.quad([r[0], CEIL, r[2]], [r[1], CEIL, r[2]], [r[1], CEIL, r[3]], [r[0], CEIL, r[3]], [0, -1, 0], [0, 0, 1, 0, 1, 1, 0, 1]);
      const F = this.A('floor');
      F.quad([r[0], 0.03, r[3]], [r[1], 0.03, r[3]], [r[1], 0.03, r[2]], [r[0], 0.03, r[2]], [0, 1, 0], [r[0] / 1.6, -r[3] / 1.6, r[1] / 1.6, -r[3] / 1.6, r[1] / 1.6, -r[2] / 1.6, r[0] / 1.6, -r[2] / 1.6]);
    }
    this.furniture();
    this.yard();
    // meshes
    for (const k of Object.keys(this.acc)) {
      const { a, key, roof } = this.acc[k];
      const mesh = new THREE.Mesh(a.geo(), this.mat(key));
      mesh.castShadow = key !== 'ceiling' && key !== 'floor' && key !== 'gravel' && key !== 'carpet';
      mesh.receiveShadow = true;
      (roof ? this.roofGroup : this.group).add(mesh);
      if (key === 'tv') this.tvMesh = mesh;
    }
  }

  furniture() {
    const I = (kind, x, z, r, text, fn) => this.interact.push({ kind, x, z, r, text, fn });
    // Зала: sofa, wall carpet, coffee table, TV, "сценка" cabinet, rug, plant
    this.box(1149.9, 1152.7, 0, 0.45, -102.9, -102.05, 'fabric', 1, { solid: true });
    this.box(1149.9, 1152.7, 0.45, 0.95, -102.9, -102.6, 'fabric', 1);
    this.box(1149.75, 1149.95, 0, 0.65, -102.9, -102.05, 'fabric', 1); this.box(1152.65, 1152.85, 0, 0.65, -102.9, -102.05, 'fabric', 1);
    this.wallQuad('carpet', 1151.3, -102.9, 0, 1, 2.6, 1.05, 2.65, 0.02);
    this.A('carpet').quad([1149.3, 0.05, -97.9], [1153.6, 0.05, -97.9], [1153.6, 0.05, -101.6], [1149.3, 0.05, -101.6], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1]);
    this.box(1150.7, 1152.0, 0, 0.48, -101.1, -100.4, 'wood', 1, { solid: true });
    this.box(1148.1, 1148.6, 0, 0.6, -100.4, -98.8, 'darkwood', 1, { solid: true });
    this.box(1148.25, 1148.55, 0.6, 1.2, -100.1, -99.1, 'black', 1);
    this.A('tv').quad([1148.56, 0.66, -99.2], [1148.56, 0.66, -100.0], [1148.56, 1.14, -100.0], [1148.56, 1.14, -99.2], [1, 0, 0], [0, 0, 1, 0, 1, 1, 0, 1]);
    I('tv', 1149.4, -99.6, 1.3, 'F — включить телевизор', () => this.toggleTv());
    this.box(1150.0, 1154.6, 0, 2.15, -96.15, -95.6, { nz: 'shelf', px: 'darkwood', nx: 'darkwood', py: 'darkwood' }, 1.1, { solid: true });
    this.box(1154.9, 1155.3, 0, 0.35, -102.7, -102.3, 'red', 1);
    this.ball(1155.1, 0.85, -102.5, 0.42, 'leaves');
    // Кухня: Belarusian stove with blue-tiled stove bench, counter, gas stove, fridge, table and stools
    this.box(1156.1, 1158.3, 0, 2.45, -102.9, -100.9, { px: 'tiles', pz: 'tiles', py: 'white', nz: 'tiles', nx: 'tiles' }, 0.6, { solid: true });
    this.box(1156.1, 1157.3, 0, 0.75, -100.9, -99.9, 'tiles', 0.6, { solid: true });
    this.box(1159.0, 1163.7, 0, 0.9, -102.9, -102.3, { pz: 'white', py: 'darkwood', px: 'white', nx: 'white' }, 1, { solid: true });
    this.box(1161.4, 1162.0, 0.9, 0.93, -102.85, -102.35, 'black', 1);
    this.box(1163.2, 1163.85, 0, 1.75, -96.3, -95.6, 'white', 1, { solid: true });
    this.box(1159.4, 1160.7, 0.7, 0.76, -100.6, -99.5, 'wood', 1, { solid: true });
    for (const [x, z] of [[1159.4, -100.05], [1160.7, -100.05]]) this.box(x - 0.2, x + 0.2, 0, 0.45, z - 0.2, z + 0.2, 'wood', 1);
    for (const x of [1159.6, 1160.5]) this.box(x - 0.04, x + 0.04, 0, 0.7, -100.5, -99.6, 'wood', 1);
    // Спальня: bed (sleep & save), wardrobe (change clothes), desk with a computer, icon corner
    this.box(1166.4, 1168.6, 0, 0.5, -102.9, -100.8, { py: 'blanket', pz: 'blanket', px: 'blanket', nx: 'blanket' }, 1, { solid: true });
    this.box(1166.4, 1168.6, 0.5, 1.05, -102.9, -102.75, 'darkwood', 1);
    for (const x of [1166.9, 1168.1]) this.box(x - 0.35, x + 0.35, 0.5, 0.66, -102.7, -102.25, 'linen', 1);
    I('bed', 1167.5, -100.3, 1.4, 'F — поспать до утра и сохраниться', () => this.sleep());
    this.box(1170.4, 1172.6, 0, 2.1, -102.9, -102.25, { pz: 'darkwood', py: 'darkwood', px: 'darkwood', nx: 'darkwood' }, 1, { solid: true });
    I('wardrobe', 1171.5, -101.6, 1.2, 'F — переодеться', () => this.changeClothes());
    this.box(1168.3, 1169.9, 0, 0.75, -96.25, -95.6, 'wood', 1, { solid: true });
    this.box(1168.8, 1169.4, 0.75, 1.15, -96.0, -95.9, 'black', 1);
    this.box(1164.3, 1164.6, 2.0, 2.3, -102.8, -102.5, 'red', 1);
    // Сталовая: dining table, benches, sideboard, coat rack
    this.box(1176.4, 1179.6, 0.72, 0.78, -100.2, -98.8, 'wood', 1, { solid: true });
    for (const [x, z] of [[1176.6, -100.0], [1179.4, -100.0], [1176.6, -99.0], [1179.4, -99.0]]) this.box(x - 0.05, x + 0.05, 0, 0.72, z - 0.05, z + 0.05, 'wood', 1);
    for (const z of [-100.8, -98.2]) this.box(1176.6, 1179.4, 0, 0.45, z - 0.2, z + 0.2, 'darkwood', 1);
    this.box(1182.2, 1182.8, 0, 1.25, -101.6, -98.6, { nx: 'shelf', py: 'darkwood', pz: 'darkwood', nz: 'darkwood' }, 1.2, { solid: true });
    // Майстэрня: workbench, pegboard with tools, shelves with jars, potatoes, barrels, motorcycle, safe
    this.box(1181.9, 1182.8, 0, 0.92, -92.0, -87.4, { nx: 'boards', py: 'wood', pz: 'boards', nz: 'boards' }, 1, { solid: true });
    this.wallQuad('pegboard', 1182.8, -89.7, -1, 0, 4.2, 1.1, 2.2, 0.02);
    this.box(1173.6, 1176.8, 0, 2.0, -93.85, -93.35, { pz: 'shelf', py: 'darkwood', px: 'darkwood', nx: 'darkwood' }, 1, { solid: true });
    for (let i = 0; i < 5; i++) this.box(1174.0 + i * 0.55, 1174.45 + i * 0.55, 0, 0.55, -80.6, -80.1, 'boards', 0.6);
    for (const [x, z] of [[1180.5, -81.3], [1181.3, -81.6]]) this.cyl(x, z, 0.32, 0.9, 'steel');
    this.motorcycle(1177.2, -86.0);
    this.box(1181.8, 1182.7, 0, 1.3, -84.4, -83.4, { nx: 'steel', py: 'steel', pz: 'steel', nz: 'steel' }, 1, { solid: true });
    I('safe', 1181.0, -83.9, 1.3, 'F — открыть сейф', () => this.openSafe());
    // Веранда: chairs, table, flowers, boots
    this.box(1168.6, 1169.6, 0.7, 0.75, -82.4, -81.6, 'wood', 1, { solid: true });
    for (const z of [-83.0, -81.0]) this.box(1168.8, 1169.4, 0, 0.45, z - 0.3, z + 0.3, 'wood', 1);
    for (const x of [1167.4, 1171.4]) { this.box(x - 0.2, x + 0.2, 0, 0.3, -79.9, -79.6, 'red', 1); this.ball(x, 0.45, -79.75, 0.22, 'green'); }
    // ceiling lamps (glow at night)
    for (const r of this.rooms) this.ballMat((r.x0 + r.x1) / 2, CEIL - 0.25, (r.z0 + r.z1) / 2, 0.18, 'lamp');
  }

  ball(x, y, z, r, key) { this.sph(x, y, z, r, key); }
  ballMat(x, y, z, r, key) { this.sph(x, y, z, r, key); }
  sph(x, y, z, r, key) {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.translate(x, y, z);
    const a = this.A(key);
    const p = g.attributes.position, n = g.attributes.normal;
    const ni = g.index ? g.index.array : null;
    const o = a.p.length / 3;
    for (let i = 0; i < p.count; i++) { a.p.push(p.getX(i), p.getY(i), p.getZ(i)); a.n.push(n.getX(i), n.getY(i), n.getZ(i)); a.u.push(0, 0); }
    if (ni) for (const v of ni) a.i.push(o + v); else for (let i = 0; i < p.count; i++) a.i.push(o + i);
    g.dispose();
  }
  cyl(x, z, r, h, key, y0 = 0) {
    const g = new THREE.CylinderGeometry(r, r, h, 12);
    g.translate(x, y0 + h / 2, z);
    const a = this.A(key);
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    const o = a.p.length / 3;
    for (let i = 0; i < p.count; i++) { a.p.push(p.getX(i), p.getY(i), p.getZ(i)); a.n.push(n.getX(i), n.getY(i), n.getZ(i)); a.u.push(uv.getX(i), uv.getY(i)); }
    for (const v of g.index.array) a.i.push(o + v);
    g.dispose();
    this.segs.push(x - r, z - r, x + r, z - r, x + r, z - r, x + r, z + r, x + r, z + r, x - r, z + r, x - r, z + r, x - r, z - r);
  }
  motorcycle(x, z) {
    // old Belarusian motorcycle by the workbench (decoration)
    for (const dz of [-0.65, 0.65]) { const g = new THREE.TorusGeometry(0.3, 0.07, 8, 16); g.rotateY(Math.PI / 2); g.translate(x, 0.37, z + dz); this.addGeo(g, 'black'); }
    this.box(x - 0.12, x + 0.12, 0.45, 0.75, z - 0.5, z + 0.45, 'red', 1);
    this.box(x - 0.16, x + 0.16, 0.75, 0.85, z - 0.45, z, 'black', 1);
    this.box(x - 0.35, x + 0.35, 0.95, 1.0, z + 0.55, z + 0.6, 'steel', 1);
    this.box(x - 0.03, x + 0.03, 0.4, 0.98, z + 0.55, z + 0.62, 'steel', 1);
    this.segs.push(x - 0.3, z - 1, x + 0.3, z - 1, x + 0.3, z - 1, x + 0.3, z + 1, x + 0.3, z + 1, x - 0.3, z + 1, x - 0.3, z + 1, x - 0.3, z - 1);
  }
  addGeo(g, key) {
    const a = this.A(key);
    const ng = g.index ? g : g;
    const p = ng.attributes.position, n = ng.attributes.normal, uv = ng.attributes.uv;
    const o = a.p.length / 3;
    for (let i = 0; i < p.count; i++) { a.p.push(p.getX(i), p.getY(i), p.getZ(i)); a.n.push(n.getX(i), n.getY(i), n.getZ(i)); a.u.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0); }
    if (ng.index) for (const v of ng.index.array) a.i.push(o + v); else for (let i = 0; i < p.count; i++) a.i.push(o + i);
    g.dispose();
  }

  // ------------------------------------------------------------------ yard
  yard() {
    // gravel drive from the gate to the porch and the inner yard
    const Gv = this.A('gravel');
    for (const r of [[1141.0, 1172.6, -95.0, -86.5], [1158.0, 1172.6, -86.5, -80.0]]) Gv.quad([r[0], 0.04, r[3]], [r[1], 0.04, r[3]], [r[1], 0.04, r[2]], [r[0], 0.04, r[2]], [0, 1, 0], [r[0] / 4, -r[3] / 4, r[1] / 4, -r[3] / 4, r[1] / 4, -r[2] / 4, r[0] / 4, -r[2] / 4]);
    // picket fence (штакетнік) round the plot with a drive gate and a wicket on the street
    const runs = [
      [1141.0, -103.4, 1141.0, -45.0, [[-96.6, -92.4]]],
      [1141.0, -45.0, 1190.0, -45.0, []],
      [1190.0, -45.0, 1190.0, -103.4, []],
      [1141.0, -103.4, 1147.6, -103.4, []],
      [1183.3, -103.4, 1190.0, -103.4, [[1185.4, 1186.5]]],
    ];
    const posts = [], pickets = [];
    for (const [ax, az, bx, bz, gaps] of runs) {
      const alongX = Math.abs(bz - az) < 0.01;
      const s0 = alongX ? Math.min(ax, bx) : Math.min(az, bz), s1 = alongX ? Math.max(ax, bx) : Math.max(az, bz);
      const pieces = [];
      let cur = s0;
      for (const [g0, g1] of gaps) { pieces.push([cur, g0]); cur = g1; }
      pieces.push([cur, s1]);
      for (const [p0, p1] of pieces) {
        const P = (s) => (alongX ? [s, az] : [ax, s]);
        for (let s = p0; s <= p1 + 0.001; s += 2.4) posts.push(P(Math.min(s, p1)));
        posts.push(P(p1));
        for (let s = p0 + 0.08; s < p1; s += 0.16) pickets.push(P(s));
        const [x0, z0] = P(p0), [x1, z1] = P(p1);
        for (const y of [0.35, 1.0]) this.box(Math.min(x0, x1) - (alongX ? 0 : 0.03), Math.max(x0, x1) + (alongX ? 0 : 0.03), y, y + 0.08, Math.min(z0, z1) - (alongX ? 0.03 : 0), Math.max(z0, z1) + (alongX ? 0.03 : 0), 'fence', 1);
        this.segs.push(x0, z0, x1, z1);
      }
      // gate leaves standing open
      for (const [g0, g1] of gaps) {
        const P = (s) => (alongX ? [s, az] : [ax, s]);
        const [x0, z0] = P(g0);
        if (alongX) this.box(x0 - 0.05, x0, 0, 1.3, z0, z0 + (g1 - g0) / 2, 'fence', 1); else this.box(x0, x0 + (g1 - g0) / 2, 0, 1.3, z0 - 0.05, z0, 'fence', 1);
      }
    }
    const pg = new THREE.BoxGeometry(0.09, 1.3, 0.025).translate(0, 0.65, 0);
    const pk = new THREE.InstancedMesh(pg, this.mat('fence'), pickets.length);
    const m = new THREE.Matrix4();
    // orient pickets along their run (x-runs face z, z-runs face x)
    pickets.forEach(([x, z], i) => { const onZ = Math.abs(x - 1141.0) < 0.01 || Math.abs(x - 1190.0) < 0.01; m.makeRotationY(onZ ? Math.PI / 2 : 0).setPosition(x, 0, z); pk.setMatrixAt(i, m); });
    pk.castShadow = true; pk.receiveShadow = true; pk.computeBoundingSphere();
    this.group.add(pk);
    for (const [x, z] of posts) this.box(x - 0.06, x + 0.06, 0, 1.45, z - 0.06, z + 0.06, 'darkwood', 1);
    // sheds (хлявы) in the middle of the yard, as on the satellite photo
    this.shed(1145.5, 1155.5, -84.2, -78.4);
    this.shed(1157.6, 1163.4, -76.0, -70.6);
    this.box(1145.6, 1154.2, 0, 1.35, -78.4, -77.7, { pz: 'logs', py: 'boards', px: 'logs', nx: 'logs' }, 1.2, { solid: true });   // woodpile
    // outhouse in the far corner
    this.box(1186.6, 1187.9, 0, 2.15, -48.6, -47.2, { px: 'boards', nx: 'boards', pz: 'boards', nz: 'boards' }, 1, { solid: true });
    this.box(1186.4, 1188.1, 2.15, 2.3, -48.8, -47.0, 'slate', 1);
    // garden beds and the potato patch
    for (let i = 0; i < 6; i++) { const z0 = -62 + i * 2.1; this.box(1146.0, 1168.0, 0, 0.18, z0, z0 + 1.3, { py: 'soil', pz: 'boards', nz: 'boards', px: 'boards', nx: 'boards' }, 1.2); }
    const sprouts = [];
    for (let i = 0; i < 6; i++) for (let x = 1146.6; x < 1167.6; x += 0.7) sprouts.push([x, -61.35 + i * 2.1]);
    const sg = new THREE.ConeGeometry(0.16, 0.35, 5).translate(0, 0.35, 0);
    const si = new THREE.InstancedMesh(sg, this.mat('green'), sprouts.length);
    sprouts.forEach(([x, z], i) => { m.makeTranslation(x, 0, z); si.setMatrixAt(i, m); });
    si.computeBoundingSphere();
    this.group.add(si);
    // well (калодзеж) with a little roof
    this.cyl(1168.0, -68.0, 0.75, 0.85, 'boards');
    for (const dx of [-0.65, 0.65]) this.box(1168 + dx - 0.05, 1168 + dx + 0.05, 0.85, 2.1, -68.05, -67.95, 'darkwood', 1);
    this.box(1167.0, 1169.0, 2.1, 2.18, -68.6, -67.4, 'slate', 1);
    // bench by the porch, washing line, doghouse
    this.box(1152.4, 1154.4, 0.42, 0.48, -94.4, -93.9, 'wood', 1, { solid: true });
    for (const x of [1152.6, 1154.2]) this.box(x - 0.05, x + 0.05, 0, 0.42, -94.3, -94.0, 'wood', 1);
    for (const x of [1160.0, 1168.0]) this.box(x - 0.05, x + 0.05, 0, 2.0, -66.05, -65.95, 'darkwood', 1);
    const sheets = ['sheet1', 'sheet2', 'sheet3', 'sheet1'];
    sheets.forEach((k, i) => this.A(k).quad([1160.6 + i * 1.8, 1.1, -66], [1161.9 + i * 1.8, 1.1, -66], [1161.9 + i * 1.8, 1.95, -66], [1160.6 + i * 1.8, 1.95, -66], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1]));
    this.box(1143.0, 1144.4, 0, 0.9, -91.2, -89.8, 'boards', 1, { solid: true });
    this.box(1142.9, 1144.5, 0.9, 1.05, -91.3, -89.7, 'slate', 1);
    this.dog = new THREE.Group();
    const dogMat = this.mat('dog');
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.7), dogMat); body.position.y = 0.4;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.28), dogMat); head.position.set(0, 0.6, 0.42);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.3), dogMat); tail.position.set(0, 0.55, -0.45); tail.rotation.x = 0.6;
    this.dogTail = tail;
    for (const [dx, dz] of [[-0.1, 0.25], [0.1, 0.25], [-0.1, -0.25], [0.1, -0.25]]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.08), dogMat); l.position.set(dx, 0.14, dz); this.dog.add(l); }
    this.dog.add(body, head, tail);
    this.dog.position.set(1145.2, 0, -89.0);
    this.dog.castShadow = true;
    this.group.add(this.dog);
    // apple trees (яблыні)
    for (const [x, z, s] of [[1175.0, -70.0, 1.0], [1181.0, -62.5, 1.15], [1185.5, -73.0, 0.9], [1176.5, -54.0, 1.05], [1150.0, -69.0, 0.95], [1186.0, -56.0, 1.0]]) {
      this.cyl(x, z, 0.14 * s, 1.6 * s, 'bark');
      this.ball(x, 2.3 * s, z, 1.35 * s, 'leaves');
      this.ball(x + 0.6 * s, 2.0 * s, z - 0.4 * s, 0.9 * s, 'leaves');
      for (let k = 0; k < 6; k++) this.ball(x + Math.cos(k) * 1.1 * s, (1.9 + (k % 3) * 0.3) * s, z + Math.sin(k) * 1.1 * s, 0.07, 'red');
    }
    // porch lamp
    this.ballMat(1160.05, 2.55, -94.0, 0.12, 'lamp');
  }

  shed(x0, x1, z0, z1) {
    this.box(x0, x1, 0, 2.3, z0, z1, { px: 'boards', nx: 'boards', pz: 'boards', nz: 'boards' }, 1.2, { solid: true });
    for (const x of [x0 + 1.2, (x0 + x1) / 2 + 0.4]) this.wallQuad('door', x, z1, 0, 1, 1.0, 0, 1.9, 0.02);
    const R = this.A('slate'), ov = 0.3, rise = 0.9, zr = (z0 + z1) / 2;
    R.quad([x1 + ov, 2.3, z0 - ov], [x0 - ov, 2.3, z0 - ov], [x0 - ov, 2.3 + rise, zr], [x1 + ov, 2.3 + rise, zr], [0, 0.95, -0.3], [0, 0, 3, 0, 3, 1, 0, 1]);
    R.quad([x0 - ov, 2.3, z1 + ov], [x1 + ov, 2.3, z1 + ov], [x1 + ov, 2.3 + rise, zr], [x0 - ov, 2.3 + rise, zr], [0, 0.95, 0.3], [0, 0, 3, 0, 3, 1, 0, 1]);
    const P = this.A('boards');
    P.tri([x0, 2.3, z0], [x0, 2.3, z1], [x0, 2.3 + rise, zr], [-1, 0, 0], [0, 0, 1, 0, 0.5, 0.5]);
    P.tri([x1, 2.3, z1], [x1, 2.3, z0], [x1, 2.3 + rise, zr], [1, 0, 0], [0, 0, 1, 0, 0.5, 0.5]);
  }

  // remove generated trees and parked cars that would stand inside the plot
  clearArea() {
    const inPlot = (x, z) => x > 1140.5 && x < 1190.5 && z > -104 && z < -44.5;
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const c of G.city.treeChunks) {
      const im = c.mesh;
      let ch = false;
      for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); p.setFromMatrixPosition(m); if (inPlot(p.x, p.z)) { im.setMatrixAt(i, zero); ch = true; } }
      if (ch) im.instanceMatrix.needsUpdate = true;
    }
    if (G.parked) G.parked.items.forEach((it, i) => { if (inPlot(it.x, it.z) && !it.active) { G.parked.activate(i).destroy(); } });
  }

  // ------------------------------------------------------------------ interaction
  roomAt(x, z) { for (const r of this.rooms) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return r; return null; }
  nearPlot(x, z) { return x > 1120 && x < 1210 && z > -125 && z < -30; }
  toggleTv() {
    this.tvOn = !this.tvOn;
    const mt = this.mat('tv');
    mt.map = this.tvOn ? TEX.tv : TEX.tvOff; mt.emissiveMap = mt.map; mt.needsUpdate = true;
    if (this.tvOn) G.hud.subtitle('Дыктар: Добры вечар! У Глыбокім — рэкордны ўраджай вішні, а барон Мюнхгаўзен зноў бачылі на ядры над Кагальным.', 6);
  }
  sleep() {
    if (G.police.wanted > 0) { G.hud.toast('С милицией на хвосте не уснёшь!'); return; }
    G.game.fade(1.6, () => {
      G.time = 8.0;
      G.player.health = 100;
      G.game.save();
      G.hud.big('ДОБРАЕ РАНІЦА', 'Игра сохранена • здоровье восстановлено', 3, 'pass');
    });
  }
  changeClothes() {
    G.game.fade(0.8, () => { G.player.rebuildLook(); G.hud.toast('Новый образ!'); });
  }
  openSafe() {
    const day = Math.floor(G.now / 600);
    if (this.safeDay === day) { G.hud.toast('Сейф пуст. Загляните позже.'); return; }
    this.safeDay = day;
    if (G.weapons) { G.weapons.give('bat', 0); G.weapons.give('pistol', 36); G.weapons.select('pistol'); }
    G.hud.big('СЕЙФ', 'Пистолет и бита • патроны 36', 2.5, 'pass');
    if (G.audio) G.audio.coin();
  }
  tryInteract(pl) {
    for (const it of this.interact) if (Math.hypot(pl.x - it.x, pl.z - it.z) < it.r) { it.fn(); return true; }
    return false;
  }

  update(dt) {
    const pl = G.player;
    const near = this.nearPlot(pl.x, pl.z);
    const room = !pl.vehicle && near ? this.roomAt(pl.x, pl.z) : null;
    const wasInside = this.inside;
    this.inside = !!room;
    this.roofGroup.visible = !this.inside;
    if (this.inside !== wasInside && this.inside) G.hud.toast('Дом на Горького, 16А — ваше убежище. Кровать: сон и сохранение, шкаф: одежда, сейф в мастерской.', 6);
    // interior light follows the room
    const night = G.night;
    if (room) { this.light.position.set((room.x0 + room.x1) / 2, CEIL - 0.4, (room.z0 + room.z1) / 2); this.light.intensity = 12 + night * 18; }
    else { this.light.intensity = 0; this.light.position.y = -50; }
    const lampOn = night > 0.4 || this.inside;
    this.mat('lamp').emissiveIntensity = lampOn ? 2.5 : 0;
    this.mat('window').emissiveIntensity = night > 0.4 ? 0.8 : 0;
    // prompts
    if (room && !pl.vehicle) {
      for (const it of this.interact) if (Math.hypot(pl.x - it.x, pl.z - it.z) < it.r) { G.hud.hint(it.text, 0.3); break; }
    }
    // the dog wags and barks at strangers
    if (near) {
      this.dogTail.rotation.y = Math.sin(G.now * 12) * 0.6;
      const d = Math.hypot(pl.x - this.dog.position.x, pl.z - this.dog.position.z);
      this.dog.rotation.y = Math.atan2(pl.x - this.dog.position.x, pl.z - this.dog.position.z);
      this.dogT -= dt;
      if (d < 7 && this.dogT <= 0) { this.dogT = 4 + Math.random() * 4; if (G.audio) G.audio.bark(); if (Math.random() < 0.4) G.hud.subtitle('Барбос: Гаў! Гаў!', 1.5); }
    }
  }
}

export const HOUSE16 = { x: 1165.0, z: -92.0, door: { x: 1160.05, z: -93.2 }, title: 'Дом на Горького, 16А' };
