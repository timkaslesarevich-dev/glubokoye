// Ambient traffic driven by physics + lane following AI, and parked cars rendered with instancing.
import * as THREE from 'three';
import { G } from './game.js';
import { Vehicle } from './vehicle.js';
import { TRAFFIC_MIX, PARK_MIX, pickWeighted, parkedGeometry, DETAIL_MAT, typeSpec } from './cars.js';
import { RNG, rng, clamp, angleDiff, Grid } from './util.js';

const P = {};

// ------------------------------------------------------------------ lane driver
export class LaneDriver {
  constructor(v, graph, lane, d) {
    this.v = v; this.g = graph; this.lane = lane; this.d = d;
    this.next = -1;
    this.cruise = 0.82 + rng.next() * 0.28;
    this.stopFor = 0; this.stuck = 0; this.reverseT = 0; this.honkT = 0; this.blocked = 0; this.lost = 0;
    this.shock = 0;
  }
  chooseNext() {
    const l = this.g.L[this.lane];
    const end = this.g.at(this.lane, l.len);
    const opts = [];
    for (const n of l.next) {
      const s = this.g.at(n, Math.min(4, this.g.L[n].len));
      const dot = end.dx * s.dx + end.dz * s.dz;
      if (dot > -0.6) opts.push(n);
    }
    if (!opts.length) return l.next.length ? l.next[0] : -1;
    return opts[Math.floor(rng.next() * opts.length)];
  }
  // point at distance ahead along lane chain
  ahead(dist, out) {
    let li = this.lane, d = this.d + dist;
    let L = this.g.L[li];
    if (d > L.len) {
      if (this.next < 0) this.next = this.chooseNext();
      if (this.next >= 0) { d -= L.len; li = this.next; L = this.g.L[li]; }
    }
    return this.g.at(li, Math.min(d, L.len), out);
  }
  track() {
    const v = this.v, g = this.g;
    let L = g.L[this.lane];
    const p = g.at(this.lane, this.d, P);
    // project vehicle onto lane locally
    let best = Infinity, bd = this.d;
    for (let k = Math.max(0, p.seg - 1); k < Math.min(L.n - 1, p.seg + 3); k++) {
      const x0 = L.p[k * 2], z0 = L.p[k * 2 + 1], x1 = L.p[k * 2 + 2], z1 = L.p[k * 2 + 3];
      const dx = x1 - x0, dz = z1 - z0, l2 = dx * dx + dz * dz || 1;
      let t = ((v.x - x0) * dx + (v.z - z0) * dz) / l2;
      const over = t > 1 ? (t - 1) * Math.sqrt(l2) : 0;
      t = clamp(t, 0, 1);
      const cx = x0 + dx * t, cz = z0 + dz * t;
      const dd = Math.hypot(v.x - cx, v.z - cz);
      if (dd < best) { best = dd; bd = L.cum[k] + t * (L.cum[k + 1] - L.cum[k]) + over; }
    }
    this.d = Math.max(this.d, bd);
    if (this.d >= L.len - 0.3) {
      if (this.next < 0) this.next = this.chooseNext();
      if (this.next < 0) return 99;
      this.d = Math.max(0, this.d - L.len);
      this.lane = this.next; this.next = -1;
    }
    return best;
  }
  reacquire() {
    const v = this.v;
    const n = this.g.nearest(v.x, v.z, 30, Math.sin(v.h), Math.cos(v.h));
    if (!n) return false;
    this.lane = n.lane; this.d = n.d; this.next = -1;
    return true;
  }
  control(dt) {
    const v = this.v;
    if (v.dead || v.drowned) { v.inThrottle = 0; v.inSteer = 0; v.inHandbrake = 1; return; }
    const off = this.track();
    if (off > 7) {
      this.lost += dt;
      if (!this.reacquire()) { v.inThrottle = 0; v.inBrake = 1; return; }
    } else this.lost = 0;
    const S = v.spec;
    const sh = Math.sin(v.h), ch = Math.cos(v.h);
    const vF = v.fwdSpeed;
    const spd = Math.abs(vF);
    // pure pursuit from the rear axle
    const ld = clamp(4.5 + spd * 0.55, 5, 24);
    const t = this.ahead(ld, P);
    const rx = v.x - sh * v.b, rz = v.z - ch * v.b;
    const dx = t.x - rx, dz = t.z - rz;
    const lf = dx * sh + dz * ch, lr = -dx * ch + dz * sh;
    const alpha = Math.atan2(-lr, lf);
    const Lw = v.a + v.b;
    const delta = Math.atan2(2 * Lw * Math.sin(alpha), Math.hypot(dx, dz));
    const lim = S.steer / (1 + spd * 0.048);
    let steer = clamp(delta / lim, -1, 1);
    // target speed
    const lane = this.g.L[this.lane];
    let want = lane.s * this.cruise;
    if (S.bus || S.truck) want *= 0.85;
    if (S.tractor) want = Math.min(want, 9);
    const look = 14 + spd * 1.2;
    const t2 = this.ahead(look, {});
    const turn = Math.abs(angleDiff(Math.atan2(sh, ch), Math.atan2(t2.dx, t2.dz)));
    if (turn > 0.12) want = Math.min(want, Math.sqrt((4.2 * look) / turn));
    // obstacles ahead
    let obst = Infinity, obstV = 0;
    const scan = 7 + spd * 1.9;
    const halfW = S.W / 2;
    const check = (ox, oz, rad, ov) => {
      const ddx = ox - v.x, ddz = oz - v.z;
      const f = ddx * sh + ddz * ch - S.L / 2;
      if (f < -1.5 || f > scan) return;
      const r = -ddx * ch + ddz * sh;
      const steerShift = steer * Math.min(f, 12) * 0.25;
      if (Math.abs(r + steerShift) < halfW + rad + 0.35) { if (f < obst) { obst = f; obstV = ov; } }
    };
    for (const o of G.vehicles) {
      if (o === v) continue;
      const ddx = o.x - v.x, ddz = o.z - v.z;
      if (ddx * ddx + ddz * ddz > (scan + 12) * (scan + 12)) continue;
      const ofs = o.fwdSpeed * Math.cos(angleDiff(o.h, v.h));
      check(o.x, o.z, o.spec.W / 2, ofs);
      check(o.x + Math.sin(o.h) * o.spec.L * 0.4, o.z + Math.cos(o.h) * o.spec.L * 0.4, o.spec.W / 2, ofs);
      check(o.x - Math.sin(o.h) * o.spec.L * 0.4, o.z - Math.cos(o.h) * o.spec.L * 0.4, o.spec.W / 2, ofs);
    }
    const pl = G.player;
    if (!pl.vehicle) check(pl.x, pl.z, 0.5, 0);
    if (G.peds) for (const p of G.peds.list) if (p.state !== 'passenger') check(p.x, p.z, 0.4, 0);
    if (obst < Infinity) {
      const follow = Math.max(0, obstV) + (obst - 4.0) * 0.55;
      want = Math.min(want, Math.max(0, follow));
      if (obst < 2.5) want = 0;
    }
    if (this.stopFor > 0) { this.stopFor -= dt; want = 0; }
    if (this.shock > 0) { this.shock -= dt; want = 0; }
    // blocked by player: honk
    if (want < 1 && obst < 10 && spd < 1) {
      this.blocked += dt;
      if (this.blocked > 2.5 && this.honkT <= 0 && G.player.vehicle && Math.hypot(G.player.x - v.x, G.player.z - v.z) < 14) { if (G.audio) G.audio.horn(v); v.horn = 0.4; this.honkT = 3 + rng.next() * 3; }
    } else this.blocked = 0;
    if (this.honkT > 0) this.honkT -= dt;
    // stuck (e.g. pushed against a wall)
    if (want > 2 && spd < 0.6 && obst === Infinity) this.stuck += dt; else this.stuck = Math.max(0, this.stuck - dt);
    if (this.stuck > 3) { this.reverseT = 1.8; this.stuck = 0; }
    if (this.reverseT > 0) {
      this.reverseT -= dt;
      v.inThrottle = -0.7; v.inSteer = -steer; v.inHandbrake = 0; v.inBrake = 0;
      return;
    }
    const err = want - vF;
    let thr = clamp(err * 0.35, -1, 1);
    if (err > 0 && thr < 0.15) thr = 0.15;
    if (want < 0.3 && spd < 0.8) { thr = 0; v.inHandbrake = 1; } else v.inHandbrake = 0;
    v.inThrottle = thr;
    v.inBrake = obst < 3 && spd > 1 ? 1 : 0;
    v.inSteer = steer;
  }
}

// ------------------------------------------------------------------ traffic manager
export class Traffic {
  constructor(graph) {
    this.g = graph;
    this.cars = [];
    this.timer = 0;
    // lanes usable for spawning (skip very short)
    this.spawnLanes = [];
    graph.L.forEach((l, i) => { if (l.len > 25) this.spawnLanes.push(i); });
    this.grid = new Grid(200);
    this.spawnLanes.forEach((li) => {
      const l = graph.L[li];
      for (let k = 0; k < l.n; k += 2) this.grid.add(l.p[k * 2], l.p[k * 2 + 1], l.p[k * 2], l.p[k * 2 + 1], li);
    });
  }

  spawn(type, li, d, opts = {}) {
    const g = this.g;
    const p = g.at(li, d, {});
    const v = new Vehicle(type, p.x, p.z, Math.atan2(p.dx, p.dz), opts);
    v.driver = 'ai';
    v.ai = new LaneDriver(v, g, li, d);
    const sp = g.L[li].s * 0.6;
    v.vx = p.dx * sp; v.vz = p.dz * sp;
    this.cars.push(v);
    return v;
  }

  trySpawn() {
    const pl = G.player;
    const cand = [];
    this.grid.query(pl.x, pl.z, 260, (li) => cand.push(li));
    if (!cand.length) return;
    for (let attempt = 0; attempt < 6; attempt++) {
      const li = cand[Math.floor(rng.next() * cand.length)];
      const l = this.g.L[li];
      const d = rng.next() * l.len;
      const p = this.g.at(li, d, {});
      const dist = Math.hypot(p.x - pl.x, p.z - pl.z);
      if (dist < 110 || dist > 270) continue;
      // keep out of the camera view when close
      const cam = G.camera;
      const vx = p.x - cam.position.x, vz = p.z - cam.position.z;
      const fwd = new THREE.Vector3(); cam.getWorldDirection(fwd);
      const inView = (vx * fwd.x + vz * fwd.z) / (Math.hypot(vx, vz) || 1) > 0.5;
      if (inView && dist < 170) continue;
      let ok = true;
      for (const o of G.vehicles) if (Math.hypot(o.x - p.x, o.z - p.z) < 16) { ok = false; break; }
      if (!ok) continue;
      if (G.world.insideBuilding(p.x, p.z)) continue;
      const type = pickWeighted(rng, TRAFFIC_MIX);
      if (typeSpec(type).bus && l.s < 9) continue;
      this.spawn(type, li, d);
      return;
    }
  }

  update(dt) {
    const pl = G.player;
    this.timer -= dt;
    const want = Math.round(G.settings.traffic * (G.night > 0.6 ? 0.55 : 1));
    if (this.timer <= 0) {
      this.timer = 0.25;
      const n = this.cars.length;
      if (n < want) this.trySpawn();
      // despawn far cars
      for (let i = this.cars.length - 1; i >= 0; i--) {
        const v = this.cars[i];
        if (v.removed) { this.cars.splice(i, 1); continue; }
        if (v.driver === 'player' || v.persistent || v.mission) { this.cars.splice(i, 1); continue; }
        const d = Math.hypot(v.x - pl.x, v.z - pl.z);
        const tooMany = this.cars.length > want + 4 && d > 150;
        if (d > 340 || tooMany || (v.exploded && G.now - v.deadTime > 40 && d > 60) || (v.ai && v.ai.lost > 8 && d > 80)) {
          v.destroy();
          this.cars.splice(i, 1);
        }
      }
    }
    for (const v of this.cars) if (v.ai && v.driver === 'ai') v.ai.control(dt);
  }

  clear() {
    for (const v of this.cars) if (!v.removed && v.driver !== 'player') v.destroy();
    this.cars.length = 0;
  }
}

// ------------------------------------------------------------------ parked cars (instanced until touched)
const CH = 400;
export class Parked {
  constructor(spots) {
    const rng2 = new RNG(77);
    this.items = [];
    for (let i = 0; i < spots.length; i += 3) {
      if (rng2.next() > 0.52) continue;
      const type = pickWeighted(rng2, PARK_MIX);
      const S = typeSpec(type);
      this.items.push({ x: spots[i], z: spots[i + 1], h: spots[i + 2] + (rng2.next() < 0.5 ? Math.PI : 0), type, color: S.colors[Math.floor(rng2.next() * S.colors.length)], active: false, L: S.L, W: S.W });
    }
    this.grid = new Grid(16);
    this.items.forEach((it, i) => this.grid.add(it.x - 3, it.z - 3, it.x + 3, it.z + 3, i));
    this.paintMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.5 });
    this.groups = [];
    const buckets = new Map();
    this.items.forEach((it, i) => {
      const key = it.type + '|' + Math.floor(it.x / CH) + '|' + Math.floor(it.z / CH);
      let b = buckets.get(key);
      if (!b) { b = { type: it.type, ids: [], cx: 0, cz: 0 }; buckets.set(key, b); }
      b.ids.push(i);
      b.cx += it.x; b.cz += it.z;
    });
    const m = new THREE.Matrix4(), col = new THREE.Color();
    for (const b of buckets.values()) {
      const geo = parkedGeometry(b.type);
      const ip = new THREE.InstancedMesh(geo.paint, this.paintMat, b.ids.length);
      const ir = new THREE.InstancedMesh(geo.rest, DETAIL_MAT, b.ids.length);
      b.ids.forEach((id, k) => {
        const it = this.items[id];
        m.makeRotationY(it.h).setPosition(it.x, 0, it.z);
        ip.setMatrixAt(k, m); ir.setMatrixAt(k, m);
        ip.setColorAt(k, col.set(it.color));
        it.bucket = b; it.slot = k;
      });
      for (const im of [ip, ir]) { im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); G.scene.add(im); }
      b.ip = ip; b.ir = ir; b.cx /= b.ids.length; b.cz /= b.ids.length;
      this.groups.push(b);
    }
    this._t = 0;
  }

  circles(it, fn) {
    const sh = Math.sin(it.h), ch = Math.cos(it.h);
    const rc = it.W / 2 + 0.02;
    const off = it.L / 2 - rc;
    fn(it.x + sh * off, it.z + ch * off, rc);
    fn(it.x, it.z, rc);
    fn(it.x - sh * off, it.z - ch * off, rc);
  }

  nearest(x, z, r) {
    let best = -1, bd = r;
    this.grid.query(x, z, r + 3, (i) => {
      const it = this.items[i];
      if (it.active) return;
      const d = Math.hypot(it.x - x, it.z - z) - it.L * 0.35;
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  activate(i) {
    const it = this.items[i];
    if (it.active) return it.vehicle;
    it.active = true;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    it.bucket.ip.setMatrixAt(it.slot, zero); it.bucket.ir.setMatrixAt(it.slot, zero);
    it.bucket.ip.instanceMatrix.needsUpdate = true; it.bucket.ir.instanceMatrix.needsUpdate = true;
    const v = new Vehicle(it.type, it.x, it.z, it.h, { color: it.color });
    v.inHandbrake = 1;
    v.fromParked = true;
    it.vehicle = v;
    if (!G.parkedLive) G.parkedLive = [];
    G.parkedLive.push(v);
    return v;
  }

  // static push for a circle-shaped object (player, ped)
  pushCircle(o, r) {
    this.grid.query(o.x, o.z, r + 3, (i) => {
      const it = this.items[i];
      if (it.active) return;
      this.circles(it, (cx, cz, rc) => {
        let dx = o.x - cx, dz = o.z - cz;
        const d = Math.hypot(dx, dz);
        const rr = r + rc;
        if (d < rr && d > 1e-4) { o.x += (dx / d) * (rr - d); o.z += (dz / d) * (rr - d); }
      });
    });
  }

  // moving vehicles touching a parked car wake it up
  touchVehicle(v) {
    if (v.speed < 0.3 && v.driver !== 'player') return;
    this.grid.query(v.x, v.z, v.bound + 3, (i) => {
      const it = this.items[i];
      if (it.active) return;
      if (Math.hypot(it.x - v.x, it.z - v.z) > v.bound + it.L / 2 + 0.5) return;
      let touch = false;
      const sh = Math.sin(v.h), ch = Math.cos(v.h);
      for (const off of v.circles) {
        const ax = v.x + sh * off, az = v.z + ch * off;
        this.circles(it, (cx, cz, rc) => { if (Math.hypot(ax - cx, az - cz) < rc + v.rc) touch = true; });
      }
      if (touch) this.activate(i);
    });
  }

  update(dt) {
    this._t -= dt;
    if (this._t > 0) return;
    this._t = 0.5;
    const p = G.player;
    for (const b of this.groups) {
      const vis = Math.hypot(b.cx - p.x, b.cz - p.z) < 650;
      b.ip.visible = vis; b.ir.visible = vis;
    }
    // re-park woken cars that are far away and untouched
    if (G.parkedLive) {
      for (let i = G.parkedLive.length - 1; i >= 0; i--) {
        const v = G.parkedLive[i];
        if (v.removed) { G.parkedLive.splice(i, 1); continue; }
        if (v.driver || v.mission || v.playerOwned && Math.hypot(v.x - p.x, v.z - p.z) < 400) continue;
        if (Math.hypot(v.x - p.x, v.z - p.z) > 300) { v.destroy(); G.parkedLive.splice(i, 1); }
      }
    }
  }
}
