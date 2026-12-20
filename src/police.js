// Wanted level, police pursuit AI, officers on foot, arrests, escapes and the respray garages («Покраска»).
import { G } from './game.js';
import { Vehicle } from './vehicle.js';
import { LaneDriver } from './traffic.js';
import { PathTracker } from './gps.js';
import { paintMaterial, typeSpec } from './cars.js';
import { clamp, rng, angleDiff } from './util.js';
import { makeWeaponModel } from './weapons.js';
import { BONES } from './humans.js';

const UNITS = [0, 1, 2, 3, 5, 7];

class PoliceDriver {
  constructor(v, police) {
    this.v = v; this.P = police;
    this.tracker = null; this.routeT = 0;
    this.stuck = 0; this.reverseT = 0; this.stopT = 0;
  }
  control(dt) {
    const v = this.v, pl = G.player;
    if (v.dead || v.drowned) { v.inThrottle = 0; v.inHandbrake = 1; return; }
    const S = v.spec;
    const sh = Math.sin(v.h), ch = Math.cos(v.h);
    const vF = v.fwdSpeed, spd = Math.abs(vF);
    const tv = pl.vehicle;
    const lead = tv ? clamp(Math.hypot(v.x - pl.x, v.z - pl.z) / 30, 0, 1.2) : 0;
    const tx = pl.x + (tv ? tv.vx * lead : 0), tz = pl.z + (tv ? tv.vz * lead : 0);
    const dx = tx - v.x, dz = tz - v.z;
    const dist = Math.hypot(dx, dz);
    let aimX = tx, aimZ = tz, want = this.v.vmax * 0.92;
    const direct = (dist < 90 && (this.P.losCache.get(v) ?? true)) || (this.tracker && this.tracker.remaining < 12 && dist < 160);
    if (!direct) {
      this.routeT -= dt;
      if (!this.tracker || this.routeT <= 0 || this.tracker.remaining < 15) {
        this.routeT = 1.6;
        const r = G.graph.route(v.x, v.z, pl.x, pl.z, sh, ch, 90, true);
        this.tracker = r ? new PathTracker(r.pts) : null;
      }
      if (this.tracker) {
        this.tracker.update(v.x, v.z);
        const ld = clamp(6 + spd * 0.6, 7, 26);
        const t = this.tracker.at(this.tracker.d + ld, {});
        aimX = t.x; aimZ = t.z;
        const t2 = this.tracker.at(this.tracker.d + 16 + spd, {});
        const turn = Math.abs(angleDiff(v.h, Math.atan2(t2.dx, t2.dz)));
        if (turn > 0.15) want = Math.min(want, Math.sqrt((7 * (16 + spd)) / turn));
      }
    } else {
      // close pursuit: arrive with a speed we can still brake from (stop next to a player on foot, box in a car)
      const stopD = tv ? 3.5 : 8;
      const tsp = tv ? tv.speed : 0;
      want = Math.min(want, tsp + Math.sqrt(2 * 6.5 * Math.max(0, dist - stopD)) + (tv ? 2 : 0));
    }
    // pure pursuit steering
    const rx = v.x - sh * v.b, rz = v.z - ch * v.b;
    const ax = aimX - rx, az = aimZ - rz;
    const lf = ax * sh + az * ch, lr = -ax * ch + az * sh;
    const alpha = Math.atan2(-lr, lf);
    const delta = Math.atan2(2 * (v.a + v.b) * Math.sin(alpha), Math.max(4, Math.hypot(ax, az)));
    const lim = S.steer / (1 + spd * 0.048);
    let steer = clamp(delta / lim, -1, 1);
    // target behind us: slow down and swing round (U-turn)
    if (Math.abs(alpha) > 1.75) { steer = alpha > 0 ? 1 : -1; want = Math.min(want, 7); }
    // wall feelers
    const W = G.world;
    const fl = 6 + spd * 0.9;
    const ang = 0.42;
    const dl = W.rayWalls(v.x, v.z, Math.sin(v.h + ang), Math.cos(v.h + ang), fl);
    const dr = W.rayWalls(v.x, v.z, Math.sin(v.h - ang), Math.cos(v.h - ang), fl);
    const df = W.rayWalls(v.x, v.z, sh, ch, fl * 1.2);
    if (dl < fl || dr < fl) steer += clamp((dl - dr) / fl, -1, 1) * 0.8;
    if (df < 6 + spd * 0.5) want = Math.min(want, Math.max(4, df * 0.8));
    steer = clamp(steer, -1, 1);
    // stuck -> reverse
    if (spd < 1.0 && want > 3) this.stuck += dt; else this.stuck = Math.max(0, this.stuck - dt * 2);
    if (this.stuck > 1.6) { this.reverseT = 1.3; this.stuck = 0; }
    if (this.reverseT > 0) { this.reverseT -= dt; v.inThrottle = -0.9; v.inSteer = -steer; v.inHandbrake = 0; return; }
    const err = want - vF;
    v.inThrottle = clamp(err * 0.5, -1, 1);
    if (want < 0.5 && spd < 1) { v.inThrottle = 0; v.inHandbrake = 1; } else v.inHandbrake = 0;
    v.inSteer = steer;
    v.inBrake = 0;
  }
}

export class Police {
  constructor() {
    this.wanted = 0;
    this.units = [];
    this.officers = [];
    this.escapeT = 0;
    this.lastRaise = -10;
    this.reports = [];
    this.losCache = new Map();
    this.losI = 0;
    this.seen = false;
    this.bustT = 0;
    this.flash = 0;
    this.spawnT = 0;
    this.respray = { cool: 0, inside: -1 };
    this.minWanted = 0;
    this.patrolT = 5;
  }

  setWanted(n, reason) {
    n = clamp(Math.round(n), 0, 5);
    if (n === this.wanted) return;
    if (n > this.wanted) { if (G.audio) G.audio.wantedUp(); this.escapeT = 0; this.flash = 2.5; }
    this.wanted = n;
    if (n === 0) this.calmDown();
    void reason;
  }

  witnesses(x, z, r = 50) {
    for (const v of G.vehicles) {
      if (!v.police || v.dead || !v.driver || v.driver === 'player') continue;
      if (Math.hypot(v.x - x, v.z - z) < r && G.world.lineOfSight(v.x, v.z, x, z)) return true;
    }
    for (const o of this.officers) if (Math.hypot(o.x - x, o.z - z) < r && G.world.lineOfSight(o.x, o.z, x, z)) return true;
    return false;
  }

  crime(type, x, z) {
    if (G.state !== 'play') return;
    const seen = this.witnesses(x, z);
    const w = this.wanted;
    const raise = (to) => {
      if (G.now - this.lastRaise < 3 && to <= w + 1 && w > 0) return;
      this.lastRaise = G.now;
      this.setWanted(Math.max(w, to), type);
    };
    switch (type) {
      case 'carjack': if (seen) raise(Math.min(5, w + 1)); else if (w === 0 && rng.chance(0.3)) this.reports.push({ t: 5, lvl: 1 }); break;
      case 'copcar': raise(Math.max(1, Math.min(5, w + 1))); break;
      case 'hitped': if (seen) raise(Math.min(5, w + 1)); else if (w === 0 && rng.chance(0.5)) this.reports.push({ t: 4, lvl: 1 }); break;
      case 'punch': if (seen) raise(Math.max(1, w)); break;
      case 'hitcop': raise(Math.min(5, Math.max(2, w + 1))); break;
      case 'ramcop': raise(Math.min(5, Math.max(1, w + 1))); break;
      case 'vandal': if (seen && w === 0) raise(1); break;
      case 'shoot': if (seen) raise(Math.min(5, Math.max(2, w + (w >= 2 ? 1 : 0)))); else if (w < 2 && !this.reports.length && rng.chance(0.7)) this.reports.push({ t: 3, lvl: 2 }); break;
      case 'shootcop': raise(Math.min(5, Math.max(3, w + 1))); break;
      case 'explosion': if (seen) raise(Math.min(5, Math.max(2, w + 1))); else if (rng.chance(0.6)) this.reports.push({ t: 6, lvl: Math.max(1, w) }); break;
    }
  }

  calmDown() {
    for (const v of this.units) {
      v.siren = false;
      v.copUnit = false;
      if (v.driver === 'ai' && !v.dead) {
        const n = G.graph.nearest(v.x, v.z, 60, Math.sin(v.h), Math.cos(v.h));
        if (n) { v.ai = new LaneDriver(v, G.graph, n.lane, n.d); v.patrol = true; G.traffic.cars.push(v); }
      }
    }
    this.units.length = 0;
    for (const o of this.officers) { o.officer = false; o.state = 'walk'; G.peds.reattach(o); }
    this.officers.length = 0;
    this.bustT = 0;
  }

  spawnUnit() {
    const pl = G.player;
    const g = G.graph;
    for (let a = 0; a < 10; a++) {
      const ang = rng.next() * 6.283, d = 130 + rng.next() * 90;
      const x = pl.x + Math.cos(ang) * d, z = pl.z + Math.sin(ang) * d;
      if (!G.world.inBounds(x, z, 30)) continue;
      const n = g.nearest(x, z, 60);
      if (!n) continue;
      const p = g.at(n.lane, n.d, {});
      const dd = Math.hypot(p.x - pl.x, p.z - pl.z);
      if (dd < 90) continue;
      const rt = g.route(p.x, p.z, pl.x, pl.z, p.dx, p.dz, 90);
      if (!rt || rt.len > dd * 1.9 + 60) continue;
      let ok = true;
      for (const o of G.vehicles) if (Math.hypot(o.x - p.x, o.z - p.z) < 10) { ok = false; break; }
      if (!ok) continue;
      const type = this.wanted >= 4 && rng.chance(0.4) ? 'amap' : 'police';
      const v = new Vehicle(type, p.x, p.z, Math.atan2(p.dx, p.dz));
      v.driver = 'ai';
      v.siren = true;
      v.copUnit = true;
      v.ai = new PoliceDriver(v, this);
      const sp = 10;
      v.vx = p.dx * sp; v.vz = p.dz * sp;
      this.units.push(v);
      return v;
    }
    return null;
  }

  spawnOfficers(v) {
    if (v.officersOut || v.dead) return;
    v.officersOut = true;
    for (const side of [1, -1]) {
      if (this.officers.length >= 6) break;
      const d = v.doorPos(side);
      const o = G.peds.spawnAt('police', d.x, d.z);
      o.x = d.x; o.z = d.z;
      o.officer = true; o.state = 'officer'; o.car = v; o.hp = 140;
      o.walkSpeed = 1.4;
      this.officers.push(o);
      if (rng.chance(0.6)) o.bark('police', 'shout', 2.4); // phrase bank (pedtalk.js); a shout: <= 4 m when the player is in a car
    }
  }

  update(dt) {
    const pl = G.player;
    if (this.flash > 0) this.flash -= dt;
    // delayed civilian reports
    for (let i = this.reports.length - 1; i >= 0; i--) {
      const r = this.reports[i];
      r.t -= dt;
      if (r.t <= 0) {
        this.reports.splice(i, 1);
        if (this.wanted < r.lvl) { this.setWanted(r.lvl, 'report'); if (G.hud) G.hud.toast('Кто-то позвонил в милицию!'); }
      }
    }
    if (this.wanted < this.minWanted) this.setWanted(this.minWanted, 'mission');
    // ambient patrols (no pursuit)
    this.patrolT -= dt;
    if (this.patrolT <= 0) {
      this.patrolT = 6;
      const patrols = G.traffic.cars.filter((v) => v.police && !v.removed).length;
      if (patrols < 2 && this.wanted === 0) {
        const lanes = G.traffic.spawnLanes;
        for (let a = 0; a < 10; a++) {
          const li = lanes[Math.floor(rng.next() * lanes.length)];
          const p = G.graph.at(li, G.graph.L[li].len * 0.5, {});
          const d = Math.hypot(p.x - pl.x, p.z - pl.z);
          if (d < 140 || d > 260) continue;
          const v = G.traffic.spawn('police', li, G.graph.L[li].len * 0.5);
          v.patrol = true;
          break;
        }
      }
    }
    // patrol cars witnessing pursuit join it
    if (this.wanted > 0) {
      for (const v of G.traffic.cars) {
        if (v.police && v.patrol && v.driver === 'ai' && !v.dead && Math.hypot(v.x - pl.x, v.z - pl.z) < 120) {
          v.patrol = false; v.siren = true; v.copUnit = true; v.ai = new PoliceDriver(v, this);
          this.units.push(v);
        }
      }
      G.traffic.cars = G.traffic.cars.filter((v) => !v.copUnit);
    }
    // clean units
    for (let i = this.units.length - 1; i >= 0; i--) {
      const v = this.units[i];
      if (v.removed) { this.units.splice(i, 1); continue; }
      if (v.driver === 'player') { this.units.splice(i, 1); continue; }
      const d = Math.hypot(v.x - pl.x, v.z - pl.z);
      if ((v.exploded && G.now - v.deadTime > 30) || d > 420 || (v.dead && d > 150)) { v.destroy(); this.units.splice(i, 1); }
    }
    if (this.wanted === 0) { this.updateRespray(dt); return; }
    // spawn units
    const want = UNITS[this.wanted];
    const alive = this.units.filter((v) => !v.dead && v.driver === 'ai').length;
    this.spawnT -= dt;
    if (alive < want && this.spawnT <= 0) { this.spawnT = 2.5; this.spawnUnit(); }
    for (const v of this.units) if (v.driver === 'ai' && v.ai && v.ai.control) v.ai.control(dt);
    // line of sight (round robin)
    const n = this.units.length + this.officers.length;
    for (let k = 0; k < Math.min(3, n); k++) {
      this.losI = (this.losI + 1) % Math.max(1, n);
      const u = this.losI < this.units.length ? this.units[this.losI] : this.officers[this.losI - this.units.length];
      if (!u) continue;
      const d = Math.hypot(u.x - pl.x, u.z - pl.z);
      this.losCache.set(u, d < 75 && G.world.lineOfSight(u.x, u.z, pl.x, pl.z));
    }
    let seen = false;
    for (const u of this.units) if (!u.dead && u.driver === 'ai' && this.losCache.get(u)) { seen = true; break; }
    if (!seen) for (const o of this.officers) if (this.losCache.get(o)) { seen = true; break; }
    this.seen = seen;
    if (seen) this.escapeT = 0;
    else {
      this.escapeT += dt;
      const need = 8 + this.wanted * 4;
      if (this.escapeT > need && this.wanted > this.minWanted) {
        this.escapeT = 0;
        this.setWanted(this.wanted - 1, 'escape');
        if (this.wanted === 0 && G.hud) G.hud.toast('Вы ушли от погони');
        if (this.wanted === 0) return;
      }
    }
    // officers on foot
    for (const v of this.units) {
      if (v.dead || v.driver !== 'ai') continue;
      const d = Math.hypot(v.x - pl.x, v.z - pl.z);
      if (v.speed < 2.5 && d < (pl.vehicle ? 14 : 70)) this.spawnOfficers(v);
    }
    for (let i = this.officers.length - 1; i >= 0; i--) {
      const o = this.officers[i];
      if (!G.peds.list.includes(o)) { this.officers.splice(i, 1); continue; }
      const dx = pl.x - o.x, dz = pl.z - o.z, d = Math.hypot(dx, dz) || 1;
      if (o.state === 'down') continue;
      if (d > 140) { G.peds.remove(o); this.officers.splice(i, 1); continue; }
      o.state = 'officer';
      if (pl.vehicle && d > 20 && o.car && !o.car.dead && !o.car.removed) {
        // back to the car
        const door = o.car.doorPos(1);
        const ddx = door.x - o.x, ddz = door.z - o.z, dd = Math.hypot(ddx, ddz) || 1;
        o.tx = ddx / dd; o.tz = ddz / dd; o.tspeed = 4.5;
        if (dd < 1.2) { o.car.officersOut = false; G.peds.remove(o); this.officers.splice(i, 1); }
        continue;
      }
      o.tx = dx / d; o.tz = dz / d;
      o.tspeed = d > 1.1 ? (d > 6 ? 5.6 : 3.5) : 0;
      o.tface = Math.atan2(dx, dz);
      // no line of sight: run round the buildings along the streets
      if (this.losCache.get(o) === false && d > 8) {
        o.routeT = (o.routeT || 0) - dt;
        if (!o.tracker || o.routeT <= 0) { o.routeT = 2; const r = G.graph.route(o.x, o.z, pl.x, pl.z, 0, 0, 60); o.tracker = r ? new PathTracker(r.pts) : null; }
        if (o.tracker) { o.tracker.update(o.x, o.z); const t = o.tracker.at(o.tracker.d + 3, {}); const ex = t.x - o.x, ez = t.z - o.z, el = Math.hypot(ex, ez) || 1; o.tx = ex / el; o.tz = ez / el; }
      } else o.tracker = null;
      // armed response from three stars: stop, aim, shoot
      if (this.wanted >= 3 && G.weapons && d < 32 && d > 3 && this.losCache.get(o) !== false) {
        if (!o.gun) { o.gun = makeWeaponModel('pistol'); o.human.bones[BONES.ELR].add(o.gun); }
        o.shootT = (o.shootT ?? 1 + rng.next()) - dt;
        if (d < 18) o.tspeed = 0;
        if (o.tspeed === 0) { o.h = o.tface; G.weapons.pose(o.human, true, 0, 'pistol'); }
        if (o.shootT <= 0) { o.shootT = 1.0 + rng.next() * 0.9; o.h = o.tface; G.weapons.npcShot(o, pl); }
      }
      if (d < 1.3 && !pl.vehicle && rng.next() < dt * 0.8) { o.human.punch = 0.3; pl.hurt(4, 'baton'); if (G.audio) G.audio.punch(); }
    }
    // arrest
    let bust = false;
    if (!pl.vehicle) {
      for (const o of this.officers) if (o.state !== 'down' && Math.hypot(o.x - pl.x, o.z - pl.z) < 1.4) bust = true;
      if (bust && pl.speed > 5.5) bust = false;
    } else if (pl.vehicle.speed < 1.3) {
      for (const v of this.units) if (!v.dead && v.driver === 'ai' && Math.hypot(v.x - pl.x, v.z - pl.z) < 7.5) bust = true;
      for (const o of this.officers) if (Math.hypot(o.x - pl.x, o.z - pl.z) < 3) bust = true;
    }
    this.bustT = bust ? this.bustT + dt : Math.max(0, this.bustT - dt * 2);
    if (this.bustT > (pl.vehicle ? 2.6 : 1.1)) { this.bustT = 0; G.game.busted(); }
    this.updateRespray(dt);
  }

  updateRespray(dt) {
    const pl = G.player, v = pl.vehicle;
    const R = this.respray;
    if (R.cool > 0) R.cool -= dt;
    if (!v) { R.inside = -1; return; }
    let inside = -1;
    G.wd.places.repair.forEach((r, i) => { if (Math.hypot(r[1] - v.x, r[2] - v.z) < 6) inside = i; });
    if (inside < 0) { R.inside = -1; return; }
    if (R.inside === inside || R.cool > 0 || v.speed > 4) { if (R.inside !== inside && v.speed > 4) G.hud.hint('Остановитесь в «Покраске», чтобы перекрасить машину', 2); return; }
    R.inside = inside;
    if (v.police || typeSpec(v.type).bus) { G.hud.toast('Эту машину здесь не перекрасят'); return; }
    if (this.wanted > 0 && this.seen) { G.hud.toast('Милиция видит вас — сначала оторвитесь!'); return; }
    const cost = 100;
    if (G.money < cost) { G.hud.toast('Покраска стоит 100 BYN — не хватает денег'); return; }
    G.money -= cost;
    R.cool = 8;
    G.game.fade(1.4, () => {
      const S = v.spec;
      const cols = S.colors.length > 1 ? S.colors : ['#2f5d8a', '#7b1e22', '#1e8449', '#141414', '#e6dcc8'];
      let c = cols[Math.floor(rng.next() * cols.length)];
      if (c === v.color) c = cols[(cols.indexOf(c) + 1) % cols.length];
      v.color = c;
      v.model.paintMesh.material = paintMaterial(c);
      v.model.paintMat = v.model.paintMesh.material;
      v.repair();
      const had = this.wanted;
      this.setWanted(this.minWanted, 'respray');
      G.hud.big(had ? 'НОВЫЙ ЦВЕТ — НОВАЯ ЖИЗНЬ' : 'ПОКРАСКА', '−100 BYN', 2.5);
      if (G.audio) G.audio.spray();
    });
  }

  clear() {
    for (const v of this.units) if (!v.removed && v.driver !== 'player') v.destroy();
    this.units.length = 0;
    for (const o of this.officers) G.peds.remove(o);
    this.officers.length = 0;
    this.wanted = 0; this.escapeT = 0; this.bustT = 0; this.reports.length = 0; this.minWanted = 0;
  }
}
