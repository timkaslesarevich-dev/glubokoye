// Procedural textures drawn on canvases: facade atlas (+ mask), ground, asphalt, signs, decals.
import * as THREE from 'three';
import { RNG } from './util.js';

export const T = {};          // finished THREE textures
export const TILE = {
  HOUSE_A: 0, HOUSE_B: 1, HOUSE_C: 2, PANEL: 3, PANEL_BALC: 4, PANEL_BLANK: 5, BRICK_RED: 6, BRICK_WHITE: 7,
  OLD_WIN: 8, OLD_PIL: 9, SHOP: 10, IND_WIN: 11, IND_BLANK: 12, PUBLIC: 13, CHURCH_WIN: 14, CHURCH_WALL: 15,
  GARAGE: 16, ENTRANCE: 17, PLASTER: 18, BRICK_BLANK: 19, HOUSE_LOG: 20, SHOP_B: 21, PUBLIC_DOOR: 22, OLD_DOOR: 23,
};
const TS = 256;   // tile size in px
const PAD = 8;    // inner padding (content is drawn in [PAD, TS-PAD])

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Paint helper drawing simultaneously into colour and mask canvases.
class Painter {
  constructor(cc, mc, ox, oy) { this.c = cc; this.m = mc; this.ox = ox; this.oy = oy; }
  // coordinates in tile units 0..1 (y = 0 at the top of the tile = top of the floor)
  X(u) { return this.ox + PAD + u * (TS - 2 * PAD); }
  Y(v) { return this.oy + PAD + v * (TS - 2 * PAD); }
  W(u) { return u * (TS - 2 * PAD); }
  rect(u, v, w, h, color, mask) {
    this.c.fillStyle = color;
    this.c.fillRect(this.X(u), this.Y(v), this.W(w), this.W(h));
    if (mask !== undefined) { this.m.fillStyle = maskCol(mask); this.m.fillRect(this.X(u), this.Y(v), this.W(w), this.W(h)); }
  }
  path(fn, color, mask) {
    this.c.beginPath(); fn(this.c, this); this.c.fillStyle = color; this.c.fill();
    if (mask !== undefined) { this.m.beginPath(); fn(this.m, this); this.m.fillStyle = maskCol(mask); this.m.fill(); }
  }
  line(u0, v0, u1, v1, color, w, mask) {
    for (const [ctx, col] of [[this.c, color], [this.m, mask !== undefined ? maskCol(mask) : null]]) {
      if (!col) continue;
      ctx.strokeStyle = col; ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(this.X(u0), this.Y(v0)); ctx.lineTo(this.X(u1), this.Y(v1)); ctx.stroke();
    }
  }
  // fill whole tile (including padding) so mip levels do not bleed
  fillAll(color, mask) {
    this.c.fillStyle = color; this.c.fillRect(this.ox, this.oy, TS, TS);
    this.m.fillStyle = maskCol(mask); this.m.fillRect(this.ox, this.oy, TS, TS);
  }
}
function maskCol(v) { const g = Math.round(v * 255); return `rgb(${g},${g},${g})`; }

function noiseFill(p, rng, base, amp, n, size, mask) {
  // speckles over the whole tile (wall texture)
  for (let i = 0; i < n; i++) {
    const g = base + (rng.next() - 0.5) * amp;
    const c = Math.max(0, Math.min(255, Math.round(g)));
    p.c.fillStyle = `rgb(${c},${c},${c})`;
    const x = p.ox + rng.next() * TS, y = p.oy + rng.next() * TS;
    p.c.fillRect(x, y, size, size);
  }
  if (mask !== undefined) { /* mask stays as filled */ }
}

function glass(p, u, v, w, h, rng, curtains = true) {
  // dark glass with a sky reflection gradient
  const g = p.c.createLinearGradient(p.X(u), p.Y(v), p.X(u + w), p.Y(v + h));
  g.addColorStop(0, '#5f7a90'); g.addColorStop(0.45, '#2c3d4c'); g.addColorStop(1, '#1b2530');
  p.c.fillStyle = g; p.c.fillRect(p.X(u), p.Y(v), p.W(w), p.W(h));
  p.m.fillStyle = maskCol(1); p.m.fillRect(p.X(u), p.Y(v), p.W(w), p.W(h));
  if (curtains && rng.next() < 0.75) {
    const cc = rng.pick(['#e9e2cf', '#d8c9a8', '#cfd8e0', '#e6d0c8', '#f1efe8']);
    p.c.globalAlpha = 0.55;
    p.c.fillStyle = cc;
    const cw = w * (0.18 + rng.next() * 0.15);
    p.c.fillRect(p.X(u), p.Y(v), p.W(cw), p.W(h));
    p.c.fillRect(p.X(u + w - cw), p.Y(v), p.W(cw), p.W(h));
    if (rng.next() < 0.5) p.c.fillRect(p.X(u), p.Y(v), p.W(w), p.W(h * 0.18));
    p.c.globalAlpha = 1;
  }
}

function frameWin(p, u, v, w, h, frameCol, rng, opts = {}) {
  const t = opts.t || 0.035;
  p.rect(u - t, v - t, w + 2 * t, h + 2 * t, frameCol, 0.5);
  glass(p, u, v, w, h, rng, opts.curtains !== false);
  // mullions
  const cols = opts.cols || 2, rows = opts.rows || 1;
  for (let i = 1; i < cols; i++) p.rect(u + (w * i) / cols - t * 0.4, v, t * 0.8, h, frameCol, 0.5);
  for (let j = 1; j < rows; j++) p.rect(u, v + (h * j) / rows - t * 0.4, w, t * 0.8, frameCol, 0.5);
  if (opts.transom) p.rect(u, v + h * 0.3 - t * 0.4, w, t * 0.8, frameCol, 0.5);
  // sill
  p.rect(u - t * 2, v + h + t, w + t * 4, t * 1.4, opts.sill || '#9a978f', 0.5);
}

function bricks(p, rng, base, mortar, rowsPerTile, mask, tinted) {
  const rows = rowsPerTile;
  const bh = TS / rows;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * 0.5;
    for (let k = -1; k < 5; k++) {
      const x = p.ox + (k + off) * (TS / 4);
      const y = p.oy + r * bh;
      const shade = tinted ? 200 + (rng.next() - 0.5) * 40 : 0;
      p.c.fillStyle = tinted ? `rgb(${shade},${shade},${shade})` : jitter(base, rng, 18);
      p.c.fillRect(x + 1, y + 1, TS / 4 - 2, bh - 2);
    }
  }
  p.c.fillStyle = mortar;
  for (let r = 0; r <= rows; r++) p.c.fillRect(p.ox, p.oy + r * bh - 1, TS, 2);
  p.m.fillStyle = maskCol(mask); p.m.fillRect(p.ox, p.oy, TS, TS);
}

function jitter(hex, rng, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => Math.max(0, Math.min(255, Math.round(c + (rng.next() - 0.5) * amt)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function plaster(p, rng, mask = 0) {
  p.fillAll('#d0d0d0', mask);
  noiseFill(p, rng, 205, 26, 2600, 2);
  noiseFill(p, rng, 190, 40, 260, 4);
}

function drawTile(idx, cc, mc, rng) {
  const ox = (idx % 8) * TS, oy = Math.floor(idx / 8) * TS;
  const p = new Painter(cc, mc, ox, oy);
  switch (idx) {
    case TILE.HOUSE_A: { // plaster / planked wall, white frame, carved lintel
      p.fillAll('#cfcfcf', 0);
      for (let i = 0; i < 16; i++) p.rect(-0.05, i / 15.5, 1.1, 0.008, 'rgba(90,90,90,0.35)');
      noiseFill(p, rng, 200, 22, 1400, 2);
      frameWin(p, 0.31, 0.3, 0.38, 0.42, '#f3f1ea', rng, { cols: 2, transom: true });
      p.path((c, q) => { c.moveTo(q.X(0.26), q.Y(0.27)); c.lineTo(q.X(0.5), q.Y(0.17)); c.lineTo(q.X(0.74), q.Y(0.27)); c.closePath(); }, '#f3f1ea', 0.5);
      break;
    }
    case TILE.HOUSE_B: { // red brick house
      bricks(p, rng, '#9a4634', '#b9aea0', 24, 0.5, false);
      frameWin(p, 0.3, 0.3, 0.4, 0.42, '#f5f5f2', rng, { cols: 2, transom: true, sill: '#d8d8d4' });
      p.rect(0.27, 0.24, 0.46, 0.05, '#7d3628', 0.5);
      break;
    }
    case TILE.HOUSE_C: { // vinyl siding, modern window
      p.fillAll('#d4d4d4', 0);
      for (let i = 0; i < 26; i++) p.rect(-0.05, i / 25, 1.1, 0.012, 'rgba(120,120,120,0.45)');
      frameWin(p, 0.3, 0.32, 0.4, 0.4, '#fafafa', rng, { cols: 2 });
      break;
    }
    case TILE.HOUSE_LOG: { // Belarusian log house with blue carved window frame
      p.fillAll('#6e4f33', 0.5);
      for (let i = 0; i < 12; i++) {
        const y = i / 11.5;
        p.rect(-0.05, y, 1.1, 0.075, jitter('#7a5638', rng, 25), 0.5);
        p.rect(-0.05, y + 0.07, 1.1, 0.012, '#3b2a1b', 0.5);
      }
      frameWin(p, 0.32, 0.3, 0.36, 0.4, '#3d6fa8', rng, { cols: 2, transom: true, sill: '#3d6fa8', t: 0.045 });
      p.path((c, q) => { c.moveTo(q.X(0.25), q.Y(0.26)); c.quadraticCurveTo(q.X(0.5), q.Y(0.1), q.X(0.75), q.Y(0.26)); c.closePath(); }, '#e8edf2', 0.5);
      p.rect(0.26, 0.75, 0.48, 0.05, '#e8edf2', 0.5);
      break;
    }
    case TILE.PANEL: case TILE.PANEL_BALC: case TILE.PANEL_BLANK: {
      p.fillAll('#c9c9c9', 0);
      noiseFill(p, rng, 200, 18, 1800, 2);
      p.rect(-0.05, 0.985, 1.1, 0.03, 'rgba(70,70,70,0.6)');
      p.rect(0.985, -0.05, 0.03, 1.1, 'rgba(70,70,70,0.5)');
      if (idx === TILE.PANEL) frameWin(p, 0.22, 0.28, 0.56, 0.48, '#e9e9e4', rng, { cols: 3, sill: '#8c8c88' });
      if (idx === TILE.PANEL_BALC) {
        frameWin(p, 0.12, 0.22, 0.34, 0.5, '#e9e9e4', rng, { cols: 1, sill: '#8c8c88' });
        frameWin(p, 0.5, 0.12, 0.2, 0.75, '#e9e9e4', rng, { cols: 1, curtains: true });
        // balcony slab and railing
        p.rect(0.04, 0.72, 0.92, 0.22, '#a9a9a4', 0.5);
        for (let i = 0; i < 12; i++) p.rect(0.06 + i * 0.075, 0.72, 0.012, 0.2, '#6b6b68', 0.5);
        p.rect(0.04, 0.7, 0.92, 0.03, '#5b5b58', 0.5);
        p.rect(0.04, 0.92, 0.92, 0.06, '#7d7d79', 0.5);
      }
      break;
    }
    case TILE.BRICK_RED: case TILE.BRICK_BLANK: {
      bricks(p, rng, '#a24f39', '#c2b4a2', 26, 0.5, false);
      if (idx === TILE.BRICK_RED) {
        frameWin(p, 0.28, 0.3, 0.44, 0.46, '#efeeea', rng, { cols: 2, transom: true, sill: '#8a8580' });
        p.path((c, q) => { c.moveTo(q.X(0.24), q.Y(0.3)); c.quadraticCurveTo(q.X(0.5), q.Y(0.16), q.X(0.76), q.Y(0.3)); c.lineTo(q.X(0.76), q.Y(0.27)); c.quadraticCurveTo(q.X(0.5), q.Y(0.12), q.X(0.24), q.Y(0.27)); c.closePath(); }, '#7c3524', 0.5);
      }
      break;
    }
    case TILE.BRICK_WHITE: {
      bricks(p, rng, '#ffffff', '#9c9c9c', 26, 0, true);
      frameWin(p, 0.28, 0.3, 0.44, 0.46, '#f4f4f0', rng, { cols: 2, transom: true });
      break;
    }
    case TILE.OLD_WIN: case TILE.OLD_PIL: case TILE.OLD_DOOR: {
      plaster(p, rng);
      p.rect(-0.05, 0.0, 1.1, 0.05, 'rgba(255,255,255,0.55)');
      p.rect(-0.05, 0.05, 1.1, 0.02, 'rgba(0,0,0,0.18)');
      if (idx === TILE.OLD_WIN) {
        // framed window with sandrik (pediment) and keystone
        p.rect(0.28, 0.26, 0.44, 0.56, 'rgba(255,255,255,0.65)');
        frameWin(p, 0.32, 0.3, 0.36, 0.48, '#ece8de', rng, { cols: 2, rows: 2, transom: false, sill: '#b8b2a6' });
        p.path((c, q) => { c.moveTo(q.X(0.24), q.Y(0.25)); c.lineTo(q.X(0.5), q.Y(0.13)); c.lineTo(q.X(0.76), q.Y(0.25)); c.closePath(); }, 'rgba(255,255,255,0.8)');
        p.rect(0.47, 0.26, 0.06, 0.05, '#f6f2ea');
      } else if (idx === TILE.OLD_PIL) {
        p.rect(0.4, 0.05, 0.2, 0.95, 'rgba(255,255,255,0.45)');
        p.rect(0.38, 0.05, 0.24, 0.05, 'rgba(255,255,255,0.7)');
        p.rect(0.6, 0.1, 0.02, 0.9, 'rgba(0,0,0,0.12)');
      } else {
        p.rect(0.3, 0.2, 0.4, 0.8, '#5a3a24', 0.5);
        for (let i = 0; i < 3; i++) p.rect(0.33, 0.25 + i * 0.25, 0.34, 0.2, '#6d4a30', 0.5);
        glass(p, 0.33, 0.22, 0.34, 0.1, rng, false);
        p.path((c, q) => { c.moveTo(q.X(0.26), q.Y(0.2)); c.quadraticCurveTo(q.X(0.5), q.Y(0.04), q.X(0.74), q.Y(0.2)); c.closePath(); }, 'rgba(255,255,255,0.7)');
      }
      p.rect(-0.05, 0.93, 1.1, 0.07, 'rgba(0,0,0,0.08)');
      break;
    }
    case TILE.SHOP: case TILE.SHOP_B: {
      plaster(p, rng);
      // sign band
      p.rect(-0.05, 0.02, 1.1, 0.13, idx === TILE.SHOP ? '#24323f' : '#3b2b22', 0.5);
      p.rect(0.04, 0.2, 0.92, 0.72, '#3a3a3a', 0.5);
      glass(p, 0.06, 0.22, 0.6, 0.68, rng, false);
      // goods silhouettes on shelves
      for (let i = 0; i < 18; i++) p.rect(0.08 + rng.next() * 0.55, 0.45 + Math.floor(rng.next() * 3) * 0.14, 0.03, 0.08, rng.pick(['#c2402f', '#e0b33a', '#3d7a4a', '#d9d9d9', '#3a5f9a']));
      // door
      p.rect(0.7, 0.22, 0.24, 0.7, '#555', 0.5);
      glass(p, 0.72, 0.25, 0.2, 0.62, rng, false);
      p.rect(0.89, 0.55, 0.02, 0.08, '#ddd', 0.5);
      break;
    }
    case TILE.IND_WIN: case TILE.IND_BLANK: {
      p.fillAll('#bdbdbd', 0);
      for (let i = 0; i < 20; i++) { p.rect(i / 20, -0.05, 0.022, 1.1, 'rgba(255,255,255,0.35)'); p.rect(i / 20 + 0.025, -0.05, 0.01, 1.1, 'rgba(0,0,0,0.2)'); }
      if (idx === TILE.IND_WIN) frameWin(p, 0.06, 0.12, 0.88, 0.22, '#8b8f93', rng, { cols: 6, curtains: false, sill: '#777' });
      break;
    }
    case TILE.PUBLIC: case TILE.PUBLIC_DOOR: {
      plaster(p, rng);
      if (idx === TILE.PUBLIC) frameWin(p, 0.14, 0.2, 0.72, 0.62, '#f2f2ee', rng, { cols: 3, rows: 2, curtains: true, sill: '#a8a59e' });
      else {
        p.rect(0.08, 0.06, 0.84, 0.1, '#d6d2c8', 0.5);
        p.rect(0.22, 0.25, 0.56, 0.75, '#4a5560', 0.5);
        glass(p, 0.25, 0.28, 0.24, 0.7, rng, false);
        glass(p, 0.51, 0.28, 0.24, 0.7, rng, false);
      }
      break;
    }
    case TILE.CHURCH_WIN: case TILE.CHURCH_WALL: {
      p.fillAll('#e6e2d8', 0);
      noiseFill(p, rng, 222, 14, 1600, 2);
      // pilasters at both edges with capitals and shadows
      for (const s of [0, 1]) {
        const u = s === 0 ? -0.04 : 0.86;
        p.rect(u, 0, 0.18, 1, 'rgba(255,255,255,0.55)');
        p.rect(u + (s === 0 ? 0.18 : -0.02), 0, 0.02, 1, 'rgba(0,0,0,0.12)');
        p.rect(u - 0.02, 0.0, 0.22, 0.04, 'rgba(255,255,255,0.8)');
        p.rect(u - 0.02, 0.04, 0.22, 0.015, 'rgba(0,0,0,0.15)');
      }
      if (idx === TILE.CHURCH_WIN) {
        // tall arched window with profiled frame and keystone
        p.path((c, q) => { c.moveTo(q.X(0.3), q.Y(0.86)); c.lineTo(q.X(0.3), q.Y(0.34)); c.arc(q.X(0.5), q.Y(0.34), q.W(0.2), Math.PI, 0); c.lineTo(q.X(0.7), q.Y(0.86)); c.closePath(); }, '#f7f4ec', 0.5);
        p.path((c, q) => { c.moveTo(q.X(0.34), q.Y(0.84)); c.lineTo(q.X(0.34), q.Y(0.35)); c.arc(q.X(0.5), q.Y(0.35), q.W(0.16), Math.PI, 0); c.lineTo(q.X(0.66), q.Y(0.84)); c.closePath(); }, '#2b3644', 1);
        p.c.strokeStyle = 'rgba(200,190,160,0.9)'; p.c.lineWidth = 2;
        for (let i = 1; i < 6; i++) { p.c.beginPath(); p.c.moveTo(p.X(0.34), p.Y(0.35 + i * 0.09)); p.c.lineTo(p.X(0.66), p.Y(0.35 + i * 0.09)); p.c.stroke(); }
        p.c.beginPath(); p.c.moveTo(p.X(0.5), p.Y(0.2)); p.c.lineTo(p.X(0.5), p.Y(0.84)); p.c.stroke();
        p.rect(0.46, 0.12, 0.08, 0.06, '#fbf8f0', 0.5);
        p.rect(0.26, 0.86, 0.48, 0.03, '#cfc9bb', 0.5);
      } else {
        p.path((c, q) => { c.moveTo(q.X(0.33), q.Y(0.8)); c.lineTo(q.X(0.33), q.Y(0.42)); c.arc(q.X(0.5), q.Y(0.42), q.W(0.17), Math.PI, 0); c.lineTo(q.X(0.67), q.Y(0.8)); c.closePath(); }, 'rgba(0,0,0,0.13)');
        p.rect(0.3, 0.8, 0.4, 0.03, 'rgba(255,255,255,0.7)');
      }
      p.rect(-0.05, 0.96, 1.1, 0.04, 'rgba(0,0,0,0.12)');
      break;
    }
    case TILE.GARAGE: {
      bricks(p, rng, '#ffffff', '#8f8f8f', 22, 0, true);
      p.rect(0.08, 0.18, 0.84, 0.82, '#6f7378', 0.5);
      for (let i = 0; i < 10; i++) p.rect(0.08, 0.2 + i * 0.08, 0.84, 0.012, '#4f5357', 0.5);
      p.rect(0.08, 0.18, 0.84, 0.02, '#3f4245', 0.5);
      break;
    }
    case TILE.ENTRANCE: {
      p.fillAll('#c9c9c9', 0);
      noiseFill(p, rng, 200, 18, 1500, 2);
      p.rect(0.12, 0.05, 0.76, 0.08, '#8f8f8b', 0.5);
      p.rect(0.28, 0.2, 0.44, 0.8, '#5d4a3a', 0.5);
      p.rect(0.31, 0.24, 0.38, 0.72, '#6f5845', 0.5);
      glass(p, 0.34, 0.27, 0.32, 0.16, rng, false);
      p.rect(0.62, 0.58, 0.04, 0.03, '#ccc', 0.5);
      p.rect(0.42, 0.13, 0.16, 0.05, '#2f5d9a', 0.5);
      break;
    }
    case TILE.PLASTER: plaster(p, rng); break;
    default: plaster(p, rng);
  }
}

function makeFacadeAtlas() {
  const cc = canvas(2048, 2048), mc = canvas(2048, 2048);
  const c = cc.getContext('2d'), m = mc.getContext('2d');
  c.fillStyle = '#bbbbbb'; c.fillRect(0, 0, 2048, 2048);
  m.fillStyle = '#000'; m.fillRect(0, 0, 2048, 2048);
  const rng = new RNG(4242);
  for (let i = 0; i < 24; i++) drawTile(i, c, m, rng);
  const tc = new THREE.CanvasTexture(cc);
  tc.colorSpace = THREE.SRGBColorSpace;
  const tm = new THREE.CanvasTexture(mc);
  for (const t of [tc, tm]) {
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 8;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
  }
  T.facade = tc;
  T.facadeMask = tm;
}

// Tileable textures for ground and roads
function tileable(size, draw) {
  const cv = canvas(size, size);
  const c = cv.getContext('2d');
  draw(c, size, (x, y, fn) => { for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) fn(x + dx, y + dy); });
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeGround() {
  const rng = new RNG(77);
  T.grass = tileable(512, (c, s, wrap) => {
    c.fillStyle = '#5d7a32'; c.fillRect(0, 0, s, s);
    for (let i = 0; i < 260; i++) {
      const x = rng.next() * s, y = rng.next() * s, r = 8 + rng.next() * 40;
      const col = rng.pick(['rgba(110,140,55,0.25)', 'rgba(70,95,35,0.25)', 'rgba(130,135,70,0.2)', 'rgba(60,85,40,0.3)']);
      wrap(x, y, (xx, yy) => { c.fillStyle = col; c.beginPath(); c.arc(xx, yy, r, 0, 6.283); c.fill(); });
    }
    for (let i = 0; i < 9000; i++) {
      const x = rng.next() * s, y = rng.next() * s;
      const g = 90 + rng.next() * 90;
      c.strokeStyle = `rgba(${Math.round(g * 0.55)},${Math.round(g)},${Math.round(g * 0.35)},0.55)`;
      c.lineWidth = 1;
      const dx = (rng.next() - 0.5) * 3, dy = -2 - rng.next() * 4;
      wrap(x, y, (xx, yy) => { c.beginPath(); c.moveTo(xx, yy); c.lineTo(xx + dx, yy + dy); c.stroke(); });
    }
    for (let i = 0; i < 120; i++) {
      const x = rng.next() * s, y = rng.next() * s;
      const col = rng.pick(['#e8e070', '#f2f2f2', '#c9a0d8', '#f0f0a0']);
      wrap(x, y, (xx, yy) => { c.fillStyle = col; c.fillRect(xx, yy, 2, 2); });
    }
  });
  T.dirt = tileable(512, (c, s, wrap) => {
    c.fillStyle = '#7d6a52'; c.fillRect(0, 0, s, s);
    for (let i = 0; i < 5000; i++) {
      const x = rng.next() * s, y = rng.next() * s, r = 0.6 + rng.next() * 2.4;
      const g = 70 + rng.next() * 90;
      const col = `rgb(${Math.round(g * 1.05)},${Math.round(g * 0.9)},${Math.round(g * 0.72)})`;
      wrap(x, y, (xx, yy) => { c.fillStyle = col; c.beginPath(); c.arc(xx, yy, r, 0, 6.283); c.fill(); });
    }
  });
  T.asphalt = tileable(512, (c, s, wrap) => {
    c.fillStyle = '#4a4a4a'; c.fillRect(0, 0, s, s);
    for (let i = 0; i < 26000; i++) {
      const x = rng.next() * s, y = rng.next() * s;
      const g = 40 + rng.next() * 70;
      c.fillStyle = `rgb(${g},${g},${g})`;
      c.fillRect(x, y, 1.5, 1.5);
    }
    c.strokeStyle = 'rgba(20,20,20,0.5)';
    for (let k = 0; k < 7; k++) {
      let x = rng.next() * s, y = rng.next() * s;
      c.lineWidth = 0.8 + rng.next();
      c.beginPath(); c.moveTo(x, y);
      for (let j = 0; j < 12; j++) { x += (rng.next() - 0.5) * 30; y += (rng.next() - 0.5) * 30; c.lineTo(x, y); }
      c.stroke();
    }
    for (let i = 0; i < 6; i++) {
      const x = rng.next() * s, y = rng.next() * s, w = 30 + rng.next() * 80, h = 20 + rng.next() * 60;
      wrap(x, y, (xx, yy) => { c.fillStyle = 'rgba(30,30,30,0.22)'; c.fillRect(xx, yy, w, h); });
    }
  });
  T.paving = tileable(512, (c, s) => {
    const n = 8, cs = s / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n * 2; j++) {
      const off = (j % 2) * cs * 0.5;
      const g = 150 + rng.next() * 40;
      c.fillStyle = `rgb(${g},${g - 4},${g - 10})`;
      const x = i * cs + off, y = j * cs * 0.5;
      c.fillRect(x + 1, y + 1, cs - 2, cs * 0.5 - 2);
      c.fillRect(x + 1 - s, y + 1, cs - 2, cs * 0.5 - 2);
    }
  });
}

// Signs (shop names) packed in atlases of 4 x 25 slots of 512 x 80 px.
export function makeSignAtlases(signs, fontFamily) {
  const per = 100;
  const atlases = [];
  const rng = new RNG(99);
  const palettes = [['#1f4e8c', '#ffffff'], ['#b3202a', '#ffffff'], ['#1e6b3a', '#ffffff'], ['#f4f1e8', '#222222'],
    ['#2b2b2b', '#ffd54a'], ['#6a2c70', '#ffffff'], ['#d96b1c', '#ffffff'], ['#0f6b78', '#ffffff']];
  for (let a = 0; a * per < signs.length; a++) {
    const cv = canvas(2048, 2048);
    const c = cv.getContext('2d');
    c.fillStyle = '#333'; c.fillRect(0, 0, 2048, 2048);
    for (let k = 0; k < per && a * per + k < signs.length; k++) {
      const s = signs[a * per + k];
      const x = (k % 4) * 512, y = Math.floor(k / 4) * 80;
      const [bg, fg] = palettes[Math.floor(rng.next() * palettes.length)];
      c.fillStyle = bg; c.fillRect(x + 2, y + 2, 508, 76);
      c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 3; c.strokeRect(x + 6, y + 6, 500, 68);
      let size = 46;
      c.font = `bold ${size}px ${fontFamily}`;
      while (c.measureText(s.t).width > 480 && size > 16) { size -= 2; c.font = `bold ${size}px ${fontFamily}`; }
      c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(s.t, x + 256, y + 42);
      s.atlas = a; s.slot = k; s.fg = fg;
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    atlases.push(t);
  }
  return atlases;
}

export function makeTextTexture(text, w, h, bg, fg, fontFamily, size) {
  const cv = canvas(w, h);
  const c = cv.getContext('2d');
  if (bg) { c.fillStyle = bg; c.fillRect(0, 0, w, h); } else c.clearRect(0, 0, w, h);
  c.font = `bold ${size}px ${fontFamily}`;
  c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function makeStripes() {
  const cv = canvas(256, 256);
  const c = cv.getContext('2d');
  c.fillStyle = '#f2c230'; c.fillRect(0, 0, 256, 256);
  c.fillStyle = '#1d1d1d';
  for (let i = -4; i < 8; i++) { c.beginPath(); c.moveTo(i * 64, 0); c.lineTo(i * 64 + 32, 0); c.lineTo(i * 64 + 32 + 256, 256); c.lineTo(i * 64 + 256, 256); c.closePath(); c.fill(); }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  T.stripes = t;
}

function makeGlow() {
  const cv = canvas(128, 128);
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  T.glow = new THREE.CanvasTexture(cv);
  const cv2 = canvas(64, 64);
  const c2 = cv2.getContext('2d');
  const g2 = c2.createRadialGradient(32, 32, 0, 32, 32, 32);
  g2.addColorStop(0, 'rgba(255,255,255,0.9)'); g2.addColorStop(1, 'rgba(255,255,255,0)');
  c2.fillStyle = g2; c2.fillRect(0, 0, 64, 64);
  T.puff = new THREE.CanvasTexture(cv2);
}

export function makeAllTextures() {
  makeFacadeAtlas();
  makeGround();
  makeStripes();
  makeGlow();
}
