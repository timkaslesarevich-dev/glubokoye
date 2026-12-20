// Directed road graph built from traffic lanes; nearest-lane queries and A* routing (GPS, police, racers).
import { Grid, closestOnSeg } from './util.js';

const tmp = { x: 0, z: 0, t: 0 };

class Heap {
  constructor() { this.a = []; }
  push(k, v) {
    const a = this.a; a.push([k, v]);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop() {
    const a = this.a; const top = a[0]; const last = a.pop();
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; }
    }
    return top;
  }
  get size() { return this.a.length; }
}

export class RoadGraph {
  constructor(lanes) {
    this.L = lanes.map((l) => {
      const p = l.p, n = p.length >> 1;
      const cum = new Float32Array(n);
      for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
      return { p, n, cum, len: cum[n - 1], s: l.s, next: (l.n || []).map((x) => x | 0), prev: [] };
    });
    this.L.forEach((l, i) => { for (const j of l.next) if (this.L[j]) this.L[j].prev.push(i); });
    this.grid = new Grid(40);
    this.segLane = []; this.segIdx = [];
    this.L.forEach((l, li) => {
      for (let i = 0; i < l.n - 1; i++) {
        const x0 = l.p[i * 2], z0 = l.p[i * 2 + 1], x1 = l.p[i * 2 + 2], z1 = l.p[i * 2 + 3];
        const id = this.segLane.length;
        this.segLane.push(li); this.segIdx.push(i);
        this.grid.add(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), id);
      }
    });
  }

  // nearest lane point; with heading (fx, fz) prefers lanes going the same way
  nearest(x, z, maxD = 60, fx = 0, fz = 0) {
    let best = null, bs = Infinity;
    for (const r of [maxD * 0.35, maxD]) {
      this.grid.query(x, z, r, (id) => {
        const li = this.segLane[id], si = this.segIdx[id];
        const l = this.L[li];
        const x0 = l.p[si * 2], z0 = l.p[si * 2 + 1], x1 = l.p[si * 2 + 2], z1 = l.p[si * 2 + 3];
        closestOnSeg(x, z, x0, z0, x1, z1, tmp);
        const d = Math.hypot(x - tmp.x, z - tmp.z);
        if (d > maxD) return;
        let score = d;
        if (fx || fz) {
          const sl = Math.hypot(x1 - x0, z1 - z0) || 1;
          const dot = ((x1 - x0) * fx + (z1 - z0) * fz) / sl;
          score += (1 - dot) * 6;
        }
        if (score < bs) { bs = score; best = { lane: li, seg: si, d: l.cum[si] + tmp.t * (l.cum[si + 1] - l.cum[si]), x: tmp.x, z: tmp.z, dist: d }; }
      });
      if (best) break;
    }
    return best;
  }

  // position & tangent at distance along lane
  at(li, d, out = {}) {
    const l = this.L[li];
    d = Math.max(0, Math.min(l.len, d));
    let lo = 0, hi = l.n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (l.cum[m] <= d) lo = m; else hi = m; }
    const sl = l.cum[hi] - l.cum[lo] || 1;
    const t = (d - l.cum[lo]) / sl;
    const x0 = l.p[lo * 2], z0 = l.p[lo * 2 + 1], x1 = l.p[hi * 2], z1 = l.p[hi * 2 + 1];
    out.x = x0 + (x1 - x0) * t; out.z = z0 + (z1 - z0) * t;
    const dl = Math.hypot(x1 - x0, z1 - z0) || 1;
    out.dx = (x1 - x0) / dl; out.dz = (z1 - z0) / dl;
    out.seg = lo;
    return out;
  }

  // A* over lanes; with allowReverse also tries starting on the opposite lane (U-turn)
  route(x0, z0, x1, z1, fx = 0, fz = 0, maxD = 120, allowReverse = false) {
    const r1 = this.route1(x0, z0, x1, z1, fx, fz, maxD);
    if (!allowReverse || (!fx && !fz)) return r1;
    const r2 = this.route1(x0, z0, x1, z1, -fx, -fz, maxD);
    if (r2 && r2.lanes && r1 && r1.lanes && r2.lanes[0] === r1.lanes[0]) return r1;
    if (r2 && (!r1 || r2.len + 35 < r1.len)) { r2.reversed = true; return r2; }
    return r1;
  }

  route1(x0, z0, x1, z1, fx = 0, fz = 0, maxD = 120) {
    const s = this.nearest(x0, z0, maxD, fx, fz);
    if (!s) return null;
    const goals = [];
    const g1 = this.nearest(x1, z1, maxD);
    if (!g1) return null;
    goals.push(g1);
    // the opposite lane of the same road is an equally good goal
    const g2 = this.nearestOther(x1, z1, g1.lane, 25);
    if (g2) goals.push(g2);
    const goalMap = new Map(goals.map((g) => [g.lane, g]));
    const L = this.L;
    const cost = (li) => L[li].len * (1 + 2.5 / Math.max(3, L[li].s));
    const hx = (li) => { const l = L[li]; return Math.hypot(l.p[l.n * 2 - 2] - x1, l.p[l.n * 2 - 1] - z1); };
    if (goalMap.has(s.lane) && goalMap.get(s.lane).d >= s.d) {
      const g = goalMap.get(s.lane);
      return this.build([s.lane], s.d, g.d, x0, z0, x1, z1);
    }
    const gs = new Map([[s.lane, 0]]);
    const from = new Map();
    const open = new Heap();
    open.push(hx(s.lane), s.lane);
    let found = -1, iter = 0;
    while (open.size && iter++ < 20000) {
      const [, cur] = open.pop();
      const gc = gs.get(cur);
      if (cur !== s.lane && goalMap.has(cur)) { found = cur; break; }
      for (const nx of L[cur].next) {
        const ng = gc + (goalMap.has(nx) ? goalMap.get(nx).d : cost(nx));
        if (ng < (gs.has(nx) ? gs.get(nx) : Infinity)) {
          gs.set(nx, ng); from.set(nx, cur);
          open.push(ng + (goalMap.has(nx) ? 0 : hx(nx)), nx);
        }
      }
    }
    if (found < 0) return null;
    const chain = [found];
    let c = found;
    while (from.has(c) && c !== s.lane) { c = from.get(c); chain.push(c); }
    chain.reverse();
    return this.build(chain, s.d, goalMap.get(found).d, x0, z0, x1, z1);
  }

  nearestOther(x, z, exclude, maxD) {
    let best = null, bd = maxD;
    this.grid.query(x, z, maxD, (id) => {
      const li = this.segLane[id];
      if (li === exclude) return;
      const si = this.segIdx[id], l = this.L[li];
      closestOnSeg(x, z, l.p[si * 2], l.p[si * 2 + 1], l.p[si * 2 + 2], l.p[si * 2 + 3], tmp);
      const d = Math.hypot(x - tmp.x, z - tmp.z);
      if (d < bd) { bd = d; best = { lane: li, seg: si, d: l.cum[si] + tmp.t * (l.cum[si + 1] - l.cum[si]), x: tmp.x, z: tmp.z, dist: d }; }
    });
    return best;
  }

  build(chain, d0, d1, x0, z0, x1, z1) {
    const pts = [x0, z0];
    const L = this.L;
    const pushPt = (x, z) => { const n = pts.length; if (Math.hypot(pts[n - 2] - x, pts[n - 1] - z) > 0.5) pts.push(x, z); };
    chain.forEach((li, k) => {
      const l = L[li];
      const a = k === 0 ? d0 : 0, b = k === chain.length - 1 ? d1 : l.len;
      const pa = this.at(li, a);
      pushPt(pa.x, pa.z);
      for (let i = 0; i < l.n; i++) if (l.cum[i] > a && l.cum[i] < b) pushPt(l.p[i * 2], l.p[i * 2 + 1]);
      const pb = this.at(li, b);
      pushPt(pb.x, pb.z);
    });
    pushPt(x1, z1);
    let len = 0;
    for (let i = 2; i < pts.length; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
    return { pts, len, lanes: chain };
  }
}

// Follows a polyline path (used by police and racers): progress tracking + lookahead.
export class PathTracker {
  constructor(pts) { this.set(pts); }
  set(pts) {
    this.pts = pts; this.n = pts.length >> 1; this.i = 0;
    this.cum = new Float32Array(this.n);
    for (let k = 1; k < this.n; k++) this.cum[k] = this.cum[k - 1] + Math.hypot(pts[k * 2] - pts[k * 2 - 2], pts[k * 2 + 1] - pts[k * 2 - 1]);
    this.len = this.n ? this.cum[this.n - 1] : 0;
    this.d = 0;
  }
  update(x, z) {
    let best = Infinity, bd = this.d;
    const p = this.pts;
    for (let k = Math.max(0, this.i - 1); k < Math.min(this.n - 1, this.i + 6); k++) {
      closestOnSeg(x, z, p[k * 2], p[k * 2 + 1], p[k * 2 + 2], p[k * 2 + 3], tmp);
      const dd = Math.hypot(x - tmp.x, z - tmp.z);
      if (dd < best) { best = dd; bd = this.cum[k] + tmp.t * (this.cum[k + 1] - this.cum[k]); this.i = k; }
    }
    this.d = Math.max(this.d, bd);
    this.off = best;
    return best;
  }
  at(d, out = {}) {
    d = Math.max(0, Math.min(this.len, d));
    let k = this.i;
    while (k < this.n - 2 && this.cum[k + 1] < d) k++;
    while (k > 0 && this.cum[k] > d) k--;
    const sl = this.cum[k + 1] - this.cum[k] || 1;
    const t = (d - this.cum[k]) / sl;
    const p = this.pts;
    out.x = p[k * 2] + (p[k * 2 + 2] - p[k * 2]) * t;
    out.z = p[k * 2 + 1] + (p[k * 2 + 3] - p[k * 2 + 1]) * t;
    const dl = Math.hypot(p[k * 2 + 2] - p[k * 2], p[k * 2 + 3] - p[k * 2 + 1]) || 1;
    out.dx = (p[k * 2 + 2] - p[k * 2]) / dl; out.dz = (p[k * 2 + 3] - p[k * 2 + 1]) / dl;
    return out;
  }
  get remaining() { return this.len - this.d; }
}
