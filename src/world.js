// 2D collision world on the flat ground: building walls (segments), round obstacles, breakable lamps,
// lakes (with shore slope and depth), bridges and stunt ramps.
import { G, WATER_Y } from './game.js';
import { Grid, closestOnSeg, pointInRing, segIntersect } from './util.js';

const tmp = { x: 0, z: 0, t: 0 };

export class World {
  constructor(wd) {
    this.bounds = wd.world;
    // building wall segments
    const segs = [];
    for (const b of wd.buildings) {
      for (const ring of b) {
        const n = ring.length >> 1;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          segs.push(ring[i * 2], ring[i * 2 + 1], ring[j * 2], ring[j * 2 + 1]);
        }
      }
    }
    this.seg = new Float32Array(segs);
    this.nseg = segs.length / 4;
    this.segGrid = new Grid(16);
    for (let i = 0; i < this.nseg; i++) {
      const a = i * 4;
      const x0 = this.seg[a], z0 = this.seg[a + 1], x1 = this.seg[a + 2], z1 = this.seg[a + 3];
      this.segGrid.add(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), i);
    }
    this.stamp = new Uint32Array(this.nseg);
    this.stampId = 1;
    // building polygons (for "inside building" tests)
    this.bpoly = wd.buildings;
    this.bGrid = new Grid(32);
    wd.buildings.forEach((b, i) => {
      const r = b[0];
      let a = Infinity, c = Infinity, e = -Infinity, f = -Infinity;
      for (let k = 0; k < r.length; k += 2) { a = Math.min(a, r[k]); c = Math.min(c, r[k + 1]); e = Math.max(e, r[k]); f = Math.max(f, r[k + 1]); }
      this.bGrid.add(a, c, e, f, i);
    });
    // static circles
    this.circ = wd.circles;
    this.circGrid = new Grid(16);
    this.circ.forEach((c, i) => this.circGrid.add(c[0] - c[2], c[1] - c[2], c[0] + c[2], c[1] + c[2], i));
    // lamps
    this.lampGrid = new Grid(16);
    wd.lamps.forEach((l, i) => this.lampGrid.add(l[0] - 0.2, l[1] - 0.2, l[0] + 0.2, l[1] + 0.2, i));
    // water polygons
    this.water = wd.water.map((w) => {
      let a = Infinity, c = Infinity, e = -Infinity, f = -Infinity;
      const r = w.r[0];
      for (let k = 0; k < r.length; k += 2) { a = Math.min(a, r[k]); c = Math.min(c, r[k + 1]); e = Math.max(e, r[k]); f = Math.max(f, r[k + 1]); }
      return { ...w, bb: [a, c, e, f] };
    });
    this.wGrid = new Grid(64);
    this.water.forEach((w, i) => this.wGrid.add(w.bb[0], w.bb[1], w.bb[2], w.bb[3], i));
    // bridges: [cx, cz, length, width, yaw]  (local x along the bridge)
    this.bridges = wd.bridges;
    // ramps: [x, z, yaw, len, h, w]
    this.ramps = wd.ramps;
  }

  // extra wall segments (hand-modelled buildings, fences): flat [x0,z0,x1,z1,...]
  addSegments(list) {
    const n0 = this.nseg, add = list.length >> 2;
    const arr = new Float32Array((n0 + add) * 4);
    arr.set(this.seg); arr.set(list, n0 * 4);
    this.seg = arr; this.nseg = n0 + add;
    this.stamp = new Uint32Array(this.nseg);
    for (let i = n0; i < this.nseg; i++) {
      const a = i * 4, x0 = arr[a], z0 = arr[a + 1], x1 = arr[a + 2], z1 = arr[a + 3];
      this.segGrid.add(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), i);
    }
  }

  // ------------------------------------------------------------ queries
  _nextStamp() { this.stampId++; if (this.stampId > 4e9) { this.stamp.fill(0); this.stampId = 1; } return this.stampId; }

  // Pushes a circle out of walls. Returns the accumulated push {x,z} and the deepest normal in out.
  collideCircle(x, z, r, out) {
    const st = this._nextStamp();
    let px = 0, pz = 0, hit = false, nx = 0, nz = 0, depth = 0;
    const seg = this.seg;
    this.segGrid.query(x, z, r + 0.5, (i) => {
      if (this.stamp[i] === st) return;
      this.stamp[i] = st;
      const a = i * 4;
      closestOnSeg(x + px, z + pz, seg[a], seg[a + 1], seg[a + 2], seg[a + 3], tmp);
      let dx = x + px - tmp.x, dz = z + pz - tmp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        let d = Math.sqrt(d2);
        if (d < 1e-5) { dx = -(seg[a + 3] - seg[a + 1]); dz = seg[a + 2] - seg[a]; d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d; d = 0; } else { dx /= d; dz /= d; }
        const pen = r - d;
        px += dx * pen; pz += dz * pen;
        if (pen > depth) { depth = pen; nx = dx; nz = dz; }
        hit = true;
      }
    });
    this.circGrid.query(x, z, r + 3, (i) => {
      const c = this.circ[i];
      let dx = x + px - c[0], dz = z + pz - c[1];
      const rr = r + c[2];
      const d2 = dx * dx + dz * dz;
      if (d2 < rr * rr) {
        const d = Math.sqrt(d2) || 1e-4;
        dx /= d; dz /= d;
        const pen = rr - d;
        px += dx * pen; pz += dz * pen;
        if (pen > depth) { depth = pen; nx = dx; nz = dz; }
        hit = true;
      }
    });
    out.x = px; out.z = pz; out.nx = nx; out.nz = nz; out.depth = depth; out.hit = hit;
    return out;
  }

  // lamps near a point: calls fn(index, lx, lz)
  lampsNear(x, z, r, fn) {
    const L = G.wd.lamps;
    this.lampGrid.query(x, z, r, (i) => {
      if (G.city && G.city.lampBroken[i]) return;
      const l = L[i];
      const dx = x - l[0], dz = z - l[1];
      if (dx * dx + dz * dz < (r + 0.15) * (r + 0.15)) fn(i, l[0], l[1]);
    });
  }

  insideBuilding(x, z) {
    const a = this.bGrid.cellAt(x, z);
    if (!a) return false;
    for (const i of a) { if (pointInRing(x, z, this.bpoly[i][0])) return true; }
    return false;
  }

  onBridge(x, z, margin = 0) {
    for (const b of this.bridges) {
      const [cx, cz, len, w, yaw] = b;
      const dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz > (len / 2 + w + 2) * (len / 2 + w + 2)) continue;
      // builder convention: local x (along the bridge) = (cos yaw, -sin yaw), local z = (sin yaw, cos yaw)
      const along = dx * Math.cos(yaw) - dz * Math.sin(yaw);
      const across = dx * Math.sin(yaw) + dz * Math.cos(yaw);
      if (Math.abs(along) <= len / 2 + margin && Math.abs(across) <= w / 2 + margin) return true;
    }
    return false;
  }

  // Water depth below the surface at (x, z): 0 on land. Includes the sloped shore band.
  waterDepth(x, z) {
    const a = this.wGrid.cellAt(x, z);
    if (!a) return 0;
    for (const i of a) {
      const w = this.water[i];
      const bb = w.bb;
      if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue;
      if (!pointInRing(x, z, w.r[0])) continue;
      let inHole = false;
      for (let k = 1; k < w.r.length; k++) if (pointInRing(x, z, w.r[k])) { inHole = true; break; }
      if (inHole) continue;
      if (this.onBridge(x, z, 0.5)) return 0;
      // distance to shore
      let dmin = Infinity;
      for (const ring of w.r) {
        const n = ring.length >> 1;
        for (let k = 0; k < n; k++) {
          const j = (k + 1) % n;
          closestOnSeg(x, z, ring[k * 2], ring[k * 2 + 1], ring[j * 2], ring[j * 2 + 1], tmp);
          const d = Math.hypot(x - tmp.x, z - tmp.z);
          if (d < dmin) dmin = d;
        }
        if (dmin < 0.2) break;
      }
      const f = Math.min(1, dmin / w.s);
      return Math.max(0, w.d * f + WATER_Y);   // bed depth below the water surface
    }
    return 0;
  }

  // ground height (bed, ramp) at a point; ground is y = 0 elsewhere.
  groundHeight(x, z) {
    for (const r of this.ramps) {
      const [rx, rz, yaw, len, h, w] = r;
      const dx = x - rx, dz = z - rz;
      if (dx * dx + dz * dz > (len + w) * (len + w)) continue;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const along = dx * fx + dz * fz + len / 2;
      const across = dx * fz - dz * fx;
      if (along >= 0 && along <= len && Math.abs(across) <= w / 2) return (h * along) / len;
    }
    const wd = this.waterDepth(x, z);
    if (wd > 0) return WATER_Y - wd;
    return 0;
  }

  // true if no building wall blocks the straight line
  lineOfSight(x0, z0, x1, z1) {
    const st = this._nextStamp();
    const len = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.ceil(len / 12);
    const seg = this.seg;
    for (let s = 0; s <= steps; s++) {
      const t = s / Math.max(1, steps);
      const cx = x0 + (x1 - x0) * t, cz = z0 + (z1 - z0) * t;
      let blocked = false;
      this.segGrid.query(cx, cz, 8, (i) => {
        if (blocked || this.stamp[i] === st) return;
        this.stamp[i] = st;
        const a = i * 4;
        if (segIntersect(x0, z0, x1, z1, seg[a], seg[a + 1], seg[a + 2], seg[a + 3]) >= 0) blocked = true;
      });
      if (blocked) return false;
    }
    return true;
  }

  // distance along a ray to the first wall (2D), up to maxLen
  rayWalls(x, z, dx, dz, maxLen) {
    const st = this._nextStamp();
    let best = maxLen;
    const steps = Math.ceil(maxLen / 10);
    const seg = this.seg;
    for (let s = 0; s <= steps; s++) {
      const cx = x + dx * s * 10, cz = z + dz * s * 10;
      this.segGrid.query(cx, cz, 8, (i) => {
        if (this.stamp[i] === st) return;
        this.stamp[i] = st;
        const a = i * 4;
        const t = segIntersect(x, z, x + dx * maxLen, z + dz * maxLen, seg[a], seg[a + 1], seg[a + 2], seg[a + 3]);
        if (t >= 0 && t * maxLen < best) best = t * maxLen;
      });
      if (best < s * 10) break;
    }
    return best;
  }

  inBounds(x, z, margin = 0) {
    const b = this.bounds;
    return x > b[0] + margin && x < b[2] - margin && z > b[1] + margin && z < b[3] - margin;
  }

  clampBounds(p, margin = 5) {
    const b = this.bounds;
    p.x = Math.min(Math.max(p.x, b[0] + margin), b[2] - margin);
    p.z = Math.min(Math.max(p.z, b[1] + margin), b[3] - margin);
  }
}
