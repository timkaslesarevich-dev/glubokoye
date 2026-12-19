// Builds the visible city: chunk meshes from city_mesh.bin, trees, street lamps, shop signs, ramps.
import * as THREE from 'three';
import { G } from './game.js';
import { M, U, layerMaterial } from './materials.js';
import { T, makeSignAtlases } from './textures.js';
import { RNG } from './util.js';

const CAST = { 3: true, 4: true, 7: true };

export class City {
  constructor(scene) {
    this.scene = scene;
    this.chunks = [];       // {mesh, cx, cz, r, far}
    this.treeChunks = [];
    this.lamps = null;
    this.lampHeads = null;
    this.lampBroken = [];
    this.drawDist = 1500;
    this.treeDist = 650;
    this._t = 0;
  }

  async build(progress) {
    const buf = G.meshBuf;
    const dv = new DataView(buf);
    const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
    if (magic !== 'GLBK') throw new Error('Повреждён файл геометрии');
    const count = dv.getUint32(8, true);
    let o = 12;
    const dec = new TextDecoder();
    for (let i = 0; i < count; i++) {
      const nl = dv.getUint16(o, true); o += 2;
      const name = dec.decode(new Uint8Array(buf, o, nl)); o += nl;
      const layer = dv.getUint32(o, true), flags = dv.getUint32(o + 4, true);
      const vc = dv.getUint32(o + 8, true), ic = dv.getUint32(o + 12, true);
      o += 16;
      const pos = new Float32Array(buf.slice(o, o + vc * 12)); o += vc * 12;
      const nrm = new Float32Array(buf.slice(o, o + vc * 12)); o += vc * 12;
      const uv = new Float32Array(buf.slice(o, o + vc * 8)); o += vc * 8;
      const uv2 = new Float32Array(buf.slice(o, o + vc * 8)); o += vc * 8;
      const idx = new Uint32Array(buf.slice(o, o + ic * 4)); o += ic * 4;
      // the file uses clockwise front faces (Godot); three.js wants counter-clockwise
      for (let k = 0; k < ic; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
      geo.setAttribute('aFac', new THREE.BufferAttribute(uv, 2));
      geo.setAttribute('aSty', new THREE.BufferAttribute(uv2, 2));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, layerMaterial(layer));
      mesh.name = name;
      mesh.castShadow = !!CAST[layer];
      mesh.receiveShadow = layer !== 5 && layer !== 8;
      mesh.matrixAutoUpdate = false;
      if (layer === 5 || layer === 8) mesh.renderOrder = 2;
      this.scene.add(mesh);
      const bs = geo.boundingSphere;
      this.chunks.push({ mesh, x: bs.center.x, z: bs.center.z, r: bs.radius, layer, far: layer === 0 || layer === 6 || layer === 5 });
      if (i % 40 === 0) { progress(i / count, 'Строим город: ' + i + ' / ' + count); await new Promise((r) => setTimeout(r, 0)); }
    }
    this.buildTrees();
    this.buildLamps();
    this.buildSigns();
    this.buildRamps();
    this.buildHorizon();
  }

  // ------------------------------------------------------------- trees
  treeGeometry(kind) {
    const parts = [];
    const add = (g, color, m) => {
      g.applyMatrix4(m);
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { col[i * 3] = color[0]; col[i * 3 + 1] = color[1]; col[i * 3 + 2] = color[2]; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      parts.push(g.index ? g.toNonIndexed() : g);
    };
    const T_ = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
    const S_ = (x, y, z, sx, sy, sz) => new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeScale(sx, sy, sz));
    const bark = kind === 'birch' ? [0.85, 0.84, 0.8] : [0.28, 0.2, 0.14];
    const W = [1, 1, 1];
    switch (kind) {
      case 'spruce':
        add(new THREE.CylinderGeometry(0.08, 0.17, 3, 6), bark, T_(0, 1.5, 0));
        add(new THREE.ConeGeometry(2.3, 3.6, 8), W, T_(0, 2.5, 0));
        add(new THREE.ConeGeometry(1.8, 3.4, 8), W, T_(0, 4.3, 0));
        add(new THREE.ConeGeometry(1.2, 3.2, 8), W, T_(0, 6.2, 0));
        break;
      case 'pine':
        add(new THREE.CylinderGeometry(0.14, 0.22, 9, 6), bark, T_(0, 4.5, 0));
        add(new THREE.IcosahedronGeometry(1, 1), W, S_(0, 9.6, 0, 2.4, 2.0, 2.4));
        add(new THREE.IcosahedronGeometry(1, 0), W, S_(0.9, 8.3, 0.4, 1.5, 1.1, 1.5));
        break;
      case 'birch':
        add(new THREE.CylinderGeometry(0.07, 0.15, 7.5, 6), bark, T_(0, 3.75, 0));
        add(new THREE.IcosahedronGeometry(1, 1), W, S_(0, 6.6, 0, 2.2, 3.4, 2.2));
        break;
      case 'oak':
        add(new THREE.CylinderGeometry(0.2, 0.32, 4.2, 7), bark, T_(0, 2.1, 0));
        add(new THREE.IcosahedronGeometry(1, 1), W, S_(0, 6.0, 0, 3.6, 3.0, 3.6));
        add(new THREE.IcosahedronGeometry(1, 0), W, S_(1.4, 7.4, -0.6, 2.0, 1.8, 2.0));
        break;
      case 'fruit':
        add(new THREE.CylinderGeometry(0.07, 0.11, 1.6, 6), bark, T_(0, 0.8, 0));
        add(new THREE.IcosahedronGeometry(1, 1), W, S_(0, 2.6, 0, 1.7, 1.35, 1.7));
        break;
      default:
        add(new THREE.IcosahedronGeometry(1, 1), W, S_(0, 0.8, 0, 1.3, 0.9, 1.3));
    }
    return mergeGeometries(parts);
  }

  buildTrees() {
    const trees = G.data.trees || {};
    const CH = 400;
    const tint = {
      pine: [[0.17, 0.30, 0.15], [0.24, 0.36, 0.18]], spruce: [[0.11, 0.24, 0.14], [0.16, 0.30, 0.17]],
      birch: [[0.38, 0.52, 0.18], [0.48, 0.60, 0.22]], oak: [[0.25, 0.40, 0.14], [0.33, 0.47, 0.17]],
      fruit: [[0.30, 0.46, 0.16], [0.38, 0.52, 0.20]], bush: [[0.26, 0.40, 0.15], [0.34, 0.46, 0.19]],
    };
    const density = G.settings.quality === 'low' ? 0.35 : G.settings.quality === 'medium' ? 0.65 : 1.0;
    const rng = new RNG(31);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    for (const kind of Object.keys(tint)) {
      const arr = trees[kind];
      if (!arr) continue;
      const geo = this.treeGeometry(kind);
      const leafy = kind !== 'pine' && kind !== 'spruce';
      const buckets = new Map();
      for (let i = 0; i < arr.length; i += 3) {
        if (density < 1 && rng.next() > density) continue;
        const key = Math.floor(arr[i] / CH) * 100000 + Math.floor(arr[i + 1] / CH);
        let b = buckets.get(key);
        if (!b) { b = []; buckets.set(key, b); }
        b.push(i);
      }
      for (const ids of buckets.values()) {
        const im = new THREE.InstancedMesh(geo, leafy ? M.treesLeaf : M.trees, ids.length);
        let cx = 0, cz = 0;
        ids.forEach((i, j) => {
          const x = arr[i], z = arr[i + 1], sc = arr[i + 2];
          cx += x; cz += z;
          const h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
          const fr = h - Math.floor(h);
          q.setFromAxisAngle(up, fr * 6.283);
          s.set(sc, sc * (0.85 + 0.3 * fr), sc);
          p.set(x, 0, z);
          m4.compose(p, q, s);
          im.setMatrixAt(j, m4);
          const [a, b] = tint[kind];
          col.setRGB(a[0] + (b[0] - a[0]) * fr, a[1] + (b[1] - a[1]) * fr, a[2] + (b[2] - a[2]) * fr);
          im.setColorAt(j, col);
        });
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.castShadow = true;
        im.receiveShadow = true;
        im.computeBoundingSphere();
        this.scene.add(im);
        this.treeChunks.push({ mesh: im, x: cx / ids.length, z: cz / ids.length });
      }
    }
  }

  // ------------------------------------------------------------- street lamps (instanced, breakable)
  buildLamps() {
    const L = G.wd.lamps;
    const pole = new THREE.CylinderGeometry(0.06, 0.09, 8, 6).translate(0, 4, 0);
    const arm = new THREE.BoxGeometry(0.08, 0.08, 1.8).translate(0, 7.9, 0.9);
    const poleGeo = mergeGeometries([pole.toNonIndexed(), arm.toNonIndexed()]);
    const headGeo = new THREE.BoxGeometry(0.35, 0.16, 0.7).translate(0, 7.78, 1.95);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x5c625e, roughness: 0.5, metalness: 0.4 });
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xfff1c8, emissive: 0xffd590, emissiveIntensity: 0 });
    this.lamps = new THREE.InstancedMesh(poleGeo, poleMat, L.length);
    this.lampHeads = new THREE.InstancedMesh(headGeo, this.headMat, L.length);
    // light pools on the ground under lamps (night only)
    const poolGeo = new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2).translate(0, 0.08, 2.0);
    this.poolMat = new THREE.MeshBasicMaterial({ map: T.glow, color: 0xffc070, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    this.pools = new THREE.InstancedMesh(poolGeo, this.poolMat, L.length);
    const m = new THREE.Matrix4();
    for (let i = 0; i < L.length; i++) {
      const [x, z, yaw] = L[i];
      m.makeRotationY(yaw).setPosition(x, 0, z);
      this.lamps.setMatrixAt(i, m); this.lampHeads.setMatrixAt(i, m); this.pools.setMatrixAt(i, m);
      this.lampBroken.push(false);
    }
    this.lamps.castShadow = true;
    for (const im of [this.lamps, this.lampHeads, this.pools]) { im.computeBoundingSphere(); this.scene.add(im); }
    this.pools.renderOrder = 3;
  }

  breakLamp(i, dirx, dirz) {
    if (this.lampBroken[i]) return;
    this.lampBroken[i] = true;
    const [x, z, yaw] = G.wd.lamps[i];
    const axis = new THREE.Vector3(dirz, 0, -dirx).normalize();
    const m = new THREE.Matrix4().makeTranslation(x, 0, z)
      .multiply(new THREE.Matrix4().makeRotationAxis(axis, 1.45))
      .multiply(new THREE.Matrix4().makeRotationY(yaw));
    this.lamps.setMatrixAt(i, m); this.lampHeads.setMatrixAt(i, m);
    this.pools.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
    this.lamps.instanceMatrix.needsUpdate = true;
    this.lampHeads.instanceMatrix.needsUpdate = true;
    this.pools.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------- shop signs
  buildSigns() {
    const signs = G.wd.signs;
    const atlases = makeSignAtlases(signs, 'GGFont, DejaVu Sans, Arial, sans-serif');
    const placed = [];
    atlases.forEach((tex, a) => {
      const list = signs.filter((s) => s.atlas === a);
      const pos = [], uv = [], nrm = [], idx = [];
      list.forEach((s, k) => {
        const w = s.w, h = Math.min(0.9, Math.max(0.55, w * 0.16));
        const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);       // facing direction
        const rx = fz, rz = -fx;                                 // right along the wall (seen from outside)
        // several shops on one facade: spread the boards along the wall
        let n = 0, nw = 0;
        for (const o of placed) if (Math.hypot(o.x - s.x, o.z - s.z) < 3.5 && Math.abs(Math.sin(o.yaw - s.yaw)) < 0.3) { n++; nw = Math.max(nw, o.w); }
        placed.push(s);
        const shift = n ? Math.ceil(n / 2) * ((w + nw) / 2 + 0.5) * (n % 2 ? 1 : -1) : 0;
        const y0 = 3.05, y1 = y0 + h;
        const corners = [[-w / 2 + shift, y0], [w / 2 + shift, y0], [w / 2 + shift, y1], [-w / 2 + shift, y1]];
        const col = s.slot % 4, row = Math.floor(s.slot / 4);
        const u0 = (col * 512 + 4) / 2048, u1 = (col * 512 + 508) / 2048;
        const v0 = 1 - (row * 80 + 78) / 2048, v1 = 1 - (row * 80 + 2) / 2048;
        const base = pos.length / 3;
        corners.forEach(([cx, cy], j) => {
          pos.push(s.x + rx * cx, cy, s.z + rz * cx);
          nrm.push(fx, 0, fz);
          uv.push(j === 0 || j === 3 ? u0 : u1, j < 2 ? v0 : v1);
        });
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      (this.signMats || (this.signMats = [])).push(mat);
    });
  }

  // ------------------------------------------------------------- stunt ramps
  buildRamps() {
    const mat = new THREE.MeshStandardMaterial({ map: T.stripes, roughness: 0.6 });
    const side = new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 0.9 });
    this.rampMeshes = [];
    for (const [x, z, yaw, len, h, w] of G.wd.ramps) {
      const g = new THREE.BufferGeometry();
      const hw = w / 2;
      // wedge rising along +Z (local), from z=0 to z=len
      const v = [
        -hw, 0, 0, hw, 0, 0, hw, h, len, -hw, h, len,   // slope
        -hw, 0, len, hw, 0, len, hw, h, len, -hw, h, len, // back
        -hw, 0, 0, -hw, 0, len, -hw, h, len,              // left
        hw, 0, 0, hw, h, len, hw, 0, len,                 // right
      ];
      const uvs = [0, 0, 2, 0, 2, 3, 0, 3, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 1, 0];
      const index = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 8, 9, 10, 11, 12, 13];
      g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(index);
      g.computeVertexNormals();
      g.addGroup(0, 6, 0); g.addGroup(6, 12, 1);
      const mesh = new THREE.Mesh(g, [mat, side]);
      mesh.position.set(x - Math.sin(yaw) * len / 2, 0, z - Math.cos(yaw) * len / 2);
      mesh.rotation.y = yaw;
      mesh.castShadow = true; mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.rampMeshes.push(mesh);
    }
  }

  buildHorizon() {
    const [x0, z0, x1, z1] = G.wd.world;
    const far = 14000;
    const mat = new THREE.MeshStandardMaterial({ color: 0x4f6b33, roughness: 1 });
    this.horizonMat = mat;
    const strips = [[x0 - far, z0 - far, x1 - x0 + 2 * far, far], [x0 - far, z1, x1 - x0 + 2 * far, far], [x0 - far, z0, far, z1 - z0], [x1, z0, far, z1 - z0]];
    for (const [x, z, w, h] of strips) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), mat);
      m.position.set(x + w / 2, -0.05, z + h / 2);
      m.receiveShadow = false;
      this.scene.add(m);
    }
  }

  setWinter(v) {
    if (this.horizonMat) this.horizonMat.color.set(v > 0.5 ? 0xdfe6ee : 0x4f6b33);
  }

  update(dt, focus, night) {
    this._t -= dt;
    if (this.headMat) this.headMat.emissiveIntensity = night * 3.0;
    if (this.poolMat) this.poolMat.opacity = night * 0.55;
    if (this.signMats) for (const m of this.signMats) m.emissiveIntensity = night * 0.55;
    if (this._t > 0) return;
    this._t = 0.4;
    const dd = this.drawDist, td = this.treeDist;
    for (const c of this.chunks) {
      if (c.far) continue;
      const d = Math.hypot(c.x - focus.x, c.z - focus.z) - c.r;
      const lim = c.layer === 3 || c.layer === 4 ? dd * 1.4 : dd;
      c.mesh.visible = d < lim;
    }
    for (const c of this.treeChunks) c.mesh.visible = Math.hypot(c.x - focus.x, c.z - focus.z) < td + 200;
  }
}

// Minimal geometry merge (non-indexed inputs with identical attribute sets).
export function mergeGeometries(geos) {
  const names = Object.keys(geos[0].attributes);
  const out = new THREE.BufferGeometry();
  for (const n of names) {
    const size = geos[0].attributes[n].itemSize;
    let total = 0;
    for (const g of geos) total += g.attributes[n].count * size;
    const arr = new Float32Array(total);
    let o = 0;
    for (const g of geos) { arr.set(g.attributes[n].array, o); o += g.attributes[n].count * size; }
    out.setAttribute(n, new THREE.BufferAttribute(arr, size));
  }
  return out;
}
