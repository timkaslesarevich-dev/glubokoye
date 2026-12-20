// Vehicle physics on the 2.5D ground: tyre model (slip angles, friction circle, handbrake drift),
// power-limited engine, ramps & jumps, water, collisions with walls/props/vehicles, damage, fire, explosions.
import * as THREE from 'three';
import { G, WATER_Y } from './game.js';
import { typeSpec, buildVehicleModel, BURNT_MAT, GLASS_MAT } from './cars.js';
import { clamp, rng } from './util.js';

const GRAV = 9.81;
let PLATE = 0, VID = 0;
const tmpC = { x: 0, z: 0, nx: 0, nz: 0, depth: 0, hit: false };

export class Vehicle {
  constructor(type, x, z, h, opts = {}) {
    const S = (this.spec = typeSpec(type));
    this.type = type;
    this.id = ++VID;
    this.color = opts.color || S.colors[Math.floor(rng.next() * S.colors.length)];
    this.model = buildVehicleModel(type, this.color, opts.plate ?? PLATE++);
    this.model.group.rotation.order = 'YXZ';
    G.scene.add(this.model.group);
    this.x = x; this.z = z; this.y = opts.y || 0; this.vy = 0; this.h = h;
    this.vx = 0; this.vz = 0; this.w = 0;
    this.steer = 0; this.aLong = 0; this.aLat = 0;
    this.inThrottle = 0; this.inSteer = 0; this.inBrake = 0; this.inHandbrake = 0;
    this.m = S.mass;
    this.I = (S.mass * (S.L * S.L + S.W * S.W)) / 12;
    this.a = S.wf; this.b = -S.wr;
    this.P = S.power * 1000 * 1.15;
    this.vmax = S.vmax / 3.6;
    this.drag = this.P / Math.pow(this.vmax, 3);
    this.hp = S.hp; this.maxHp = S.hp;
    this.dead = false; this.burn = 0; this.exploded = false; this.drowned = false; this.deadTime = 0;
    this.driver = null;           // 'player' | 'ai' | null
    this.ai = null;
    this.onGround = true; this.airTime = 0; this.air = null; this.pitch = 0; this.roll = 0; this.bodyPitch = 0;
    this.siren = false; this.sirenT = 0;
    this.slip = 0; this.wheelSpin = 0; this.rpm = 900; this.gear = 1;
    this.inWater = 0;
    this.persistent = !!opts.persistent;
    this.police = S.livery === 'police' || S.livery === 'amap';
    this.lastHitT = 0; this.lastHitBy = null; this.impact = 0;
    this.horn = 0;
    this.braking = false;
    this.mission = opts.mission || null;
    // collision circles along the length
    const rc = S.W / 2 + 0.02;
    const n = Math.max(2, Math.round((S.L - rc * 2) / (rc * 1.25)) + 1);
    this.rc = rc;
    this.circles = [];
    for (let i = 0; i < n; i++) this.circles.push(-S.L / 2 + rc + (i * (S.L - 2 * rc)) / (n - 1));
    this.bound = S.L / 2 + 0.3;
    G.vehicles.push(this);
    this.syncModel(0);
  }

  get speed() { return Math.hypot(this.vx, this.vz); }
  get fwdSpeed() { return this.vx * Math.sin(this.h) + this.vz * Math.cos(this.h); }
  get fx() { return Math.sin(this.h); }
  get fz() { return Math.cos(this.h); }

  // ------------------------------------------------------------------ physics
  step(dt) {
    if (this.exploded) { this.vx *= 0.9; this.vz *= 0.9; this.w *= 0.9; this.x += this.vx * dt; this.z += this.vz * dt; return; }
    const S = this.spec;
    const sh = Math.sin(this.h), ch = Math.cos(this.h);
    let vF = this.vx * sh + this.vz * ch;
    let vR = -this.vx * ch + this.vz * sh;
    const spd = Math.hypot(vF, vR);
    const alive = !this.dead && !this.drowned;
    let thr = alive ? this.inThrottle : 0;
    const hand = alive ? this.inHandbrake : 0.6;
    if (this.inWater > 0.9) thr *= 0.15;
    // steering
    const limit = S.steer / (1 + Math.abs(vF) * 0.048);
    const target = clamp(this.inSteer, -1, 1) * limit;
    const rate = (Math.sign(target - this.steer) !== Math.sign(this.steer) ? 6 : 3.2) * dt;
    this.steer += clamp(target - this.steer, -rate, rate);
    if (!this.onGround) {
      // ballistic: only drag
      const k = 1 - this.drag * spd * dt / this.m;
      this.vx *= k; this.vz *= k;
      this.h += this.w * dt;
      this.w *= 1 - 0.3 * dt;
      this.x += this.vx * dt; this.z += this.vz * dt;
      this.slip = 0;
      return;
    }
    const m = this.m, a = this.a, b = this.b, Lw = a + b;
    let mu = S.grip;
    if (G.rain > 0.5) mu *= 0.86;
    if (G.winter) mu *= S.offroad ? 0.82 : 0.7;
    if (this.inWater > 0.3) mu *= 0.6;
    const hcg = S.bus || S.truck ? 1.1 : 0.5;
    let Nf = (m * GRAV * b) / Lw - (this.aLong * m * hcg) / Lw;
    let Nr = (m * GRAV * a) / Lw + (this.aLong * m * hcg) / Lw;
    Nf = Math.max(Nf, 0.15 * m * GRAV); Nr = Math.max(Nr, 0.15 * m * GRAV);
    const Cf = 7.5 * (m * GRAV * 0.5) * mu, Cr = 7.0 * (m * GRAV * 0.5) * mu;
    const s = this.steer, cs = Math.cos(s), ss = Math.sin(s);
    const vRf = vR - a * this.w, vRr = vR + b * this.w;
    const vLf = vF * cs - vRf * ss, vTf = vF * ss + vRf * cs;
    const alphaF = Math.atan(vTf / Math.max(Math.abs(vLf), 1.6));
    const alphaR = Math.atan(vRr / Math.max(Math.abs(vF), 1.6));
    // longitudinal forces
    let Fxf = 0, Fxr = 0;
    const drive = S.drive;
    const muF = mu * Nf, muR = mu * Nr;
    this.braking = false;
    if (thr > 0.02) {
      if (vF < -0.6) { const fb = -Math.sign(vF) * (muF + muR) * 0.85 * thr; Fxf += fb * 0.6; Fxr += fb * 0.4; this.braking = true; }
      else {
        let F = (thr * this.P) / Math.max(Math.abs(vF), 3.5);
        if (vF > this.vmax * 1.02) F = 0;
        if (drive === 'R') Fxr += Math.min(F, muR * 1.05);
        else if (drive === 'F') Fxf += Math.min(F, muF * 1.05);
        else { Fxf += Math.min(F * 0.45, muF); Fxr += Math.min(F * 0.55, muR); }
        // burnout: wheelspin when power exceeds grip at low speed
        const lim = drive === 'R' ? muR : drive === 'F' ? muF : muF + muR;
        this.wheelSpin = clamp((F - lim) / lim, 0, 1) * (spd < 12 ? 1 : 0);
      }
    } else if (thr < -0.02) {
      if (vF > 0.6) { const fb = -(muF + muR) * 0.88 * -thr; Fxf += fb * 0.62; Fxr += fb * 0.38; this.braking = true; }
      else if (vF > -8) {
        const F = (thr * this.P * 0.5) / Math.max(Math.abs(vF), 3.5);
        if (drive === 'F') Fxf += Math.max(F, -muF * 0.6); else Fxr += Math.max(F, -muR * 0.6);
      }
      this.wheelSpin = 0;
    } else {
      // engine braking + rolling resistance
      const eb = -vF * m * 0.06 - Math.sign(vF) * Math.min(Math.abs(vF) * m * 0.5, 0.012 * m * GRAV);
      Fxr += eb;
      this.wheelSpin = 0;
    }
    let rearLat = muR;
    if (hand > 0.1) {
      Fxr = -Math.sign(vF) * Math.min(Math.abs(vF) * m * 2, muR * 0.75) * hand;
      rearLat = muR * (1 - 0.68 * hand);
      this.braking = true;
    }
    if (this.inBrake > 0.1) { const fb = -Math.sign(vF) * Math.min(Math.abs(vF) * m * 3, (muF + muR) * 0.85); Fxf += fb * 0.6; Fxr += fb * 0.4; this.braking = true; }
    // lateral with friction circle
    const capF = Math.sqrt(Math.max(0, muF * muF - Fxf * Fxf));
    const capR = Math.sqrt(Math.max(0, rearLat * rearLat - Fxr * Fxr));
    let Fyf = clamp(-Cf * alphaF, -capF, capF);
    let Fyr = clamp(-Cr * alphaR, -capR, capR);
    if (this.wheelSpin > 0 && drive !== 'F') Fyr *= 1 - 0.5 * this.wheelSpin;
    // body forces
    const Fdrag = -this.drag * vF * Math.abs(vF);
    const Fl = Fxr + Fxf * cs + Fyf * ss + Fdrag;
    const Ft = Fyr + Fyf * cs - Fxf * ss - vR * Math.abs(vR) * 0.5;
    const tau = -a * (Fyf * cs - Fxf * ss) + b * Fyr;
    const aF = Fl / m, aR = Ft / m;
    this.aLong += (aF - this.aLong) * Math.min(1, dt * 8);
    this.aLat += (aR - this.aLat) * Math.min(1, dt * 8);
    this.vx += (aF * sh - aR * ch) * dt;
    this.vz += (aF * ch + aR * sh) * dt;
    this.w += (tau / this.I) * dt;
    // low speed stabilisation
    if (spd < 2.5) {
      const k = 1 - spd / 2.5;
      const wk = (vF * Math.tan(s)) / Lw;
      this.w += (wk - this.w) * Math.min(1, dt * 10 * k);
      if (Math.abs(thr) < 0.02 && spd < 0.35) { this.vx *= 0.85; this.vz *= 0.85; }
    }
    if (this.inWater > 0.3) { const k = Math.exp(-dt * 1.1 * this.inWater); this.vx *= k; this.vz *= k; this.w *= k; }
    this.h += this.w * dt;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    // slip measure (for skid marks / tyre screech)
    const latSlip = Math.abs(vRr) + Math.abs(vTf) * 0.5;
    this.slip = clamp((latSlip - 2.2) / 6, 0, 1) + (hand > 0.1 && spd > 4 ? 0.6 : 0) + this.wheelSpin * 0.8 + (this.braking && spd > 6 && Math.abs(thr) > 0.9 ? 0.15 : 0);
    // rpm
    const fr = Math.abs(vF) / this.vmax;
    const sp = [0, 0.16, 0.31, 0.48, 0.68, 1.05];
    let g = 1;
    while (g < 5 && fr > sp[g]) g++;
    this.gear = g;
    const lo = sp[g - 1], hi = sp[g];
    const tr = clamp((fr - lo) / (hi - lo), 0, 1);
    const targetRpm = 850 + (g === 1 ? tr * 5200 : 2600 + tr * 3400) + this.wheelSpin * 2500 + (Math.abs(thr) > 0.1 && spd < 1 ? 1500 : 0);
    this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * 10);
  }

  // vertical motion: ramps, water bed, airborne
  vertical(dt) {
    const W = G.world;
    const sh = Math.sin(this.h), ch = Math.cos(this.h);
    const gC = W.groundHeight(this.x, this.z);
    const gF = W.groundHeight(this.x + sh * this.a, this.z + ch * this.a);
    const gR = W.groundHeight(this.x - sh * this.b, this.z - ch * this.b);
    const ground = Math.max(gC, (gF + gR) / 2);
    if (this.onGround) {
      if (this.y - ground > 0.35 && this.vy > 0.5) {
        this.onGround = false;
        this.airTime = 0;
        this.air = { x: this.x, z: this.z, maxY: this.y };
      } else {
        const ny = ground;
        const vy = (ny - this.y) / Math.max(dt, 1e-4);
        this.vy = clamp(vy, -15, 15);
        this.y = ny;
        const tp = Math.atan2(gF - gR, this.a + this.b);
        this.pitch += (tp - this.pitch) * Math.min(1, dt * 12);
      }
    }
    if (!this.onGround) {
      this.vy -= GRAV * dt;
      this.y += this.vy * dt;
      this.airTime += dt;
      if (this.air) this.air.maxY = Math.max(this.air.maxY, this.y);
      const tp = Math.atan2(this.vy, Math.max(4, this.speed)) * 0.6;
      this.pitch += (tp - this.pitch) * Math.min(1, dt * 2.5);
      if (this.y <= ground) {
        const impact = -this.vy;
        this.y = ground;
        this.vy = 0;
        this.onGround = true;
        if (impact > 7) this.damage((impact - 7) * 22, null);
        if (impact > 3 && this.driver === 'player') { G.cam && G.cam.shake(Math.min(1, impact / 14)); G.audio && G.audio.thud(Math.min(1, impact / 12)); }
        if (this.air) {
          const dist = Math.hypot(this.x - this.air.x, this.z - this.air.z);
          if (this.driver === 'player' && G.missions) G.missions.onJump(this, dist, this.airTime, this.air.maxY);
          this.air = null;
        }
        this.airTime = 0;
      }
    }
    // water
    const wd = W.waterDepth(this.x, this.z);
    const sub = clamp((WATER_Y - this.y - 0.25) / 0.9, 0, 1);
    if (wd > 0.05 && sub > 0 && this.inWater === 0 && this.speed > 3) G.fx && G.fx.splash(this.x, WATER_Y, this.z, Math.min(1.5, this.speed / 10));
    this.inWater = wd > 0.05 ? sub : 0;
    if (this.inWater > 0.85 && !this.drowned && (!this.spec.offroad || wd > 1.5)) {
      this.drowned = true;
      this.hp = 0;
      if (this.driver === 'player' && G.hud) G.hud.toast('Машина утонула!');
    }
  }

  // ------------------------------------------------------------------ collisions
  collideStatic() {
    const W = G.world;
    const sh = Math.sin(this.h), ch = Math.cos(this.h);
    const rc = this.rc;
    const flying = !this.onGround && this.y > 2.2;
    for (const off of this.circles) {
      const cx = this.x + sh * off, cz = this.z + ch * off;
      // breakable street lamps
      W.lampsNear(cx, cz, rc, (i, lx, lz) => {
        const spd = this.speed;
        if (spd > 3.5 || this.m > 5000) {
          G.city.breakLamp(i, this.vx / (spd || 1), this.vz / (spd || 1));
          const k = this.m > 5000 ? 0.97 : 0.82;
          this.vx *= k; this.vz *= k;
          this.damage(18, null);
          if (G.audio) G.audio.crash(0.4, lx, lz);
          if (G.fx) G.fx.sparks(lx, 0.6, lz, 10);
          if (this.driver === 'player' && G.police) G.police.crime('vandal', lx, lz);
        } else {
          let dx = cx - lx, dz = cz - lz;
          const d = Math.hypot(dx, dz) || 1;
          const pen = rc + 0.15 - d;
          if (pen > 0) { dx /= d; dz /= d; this.x += dx * pen; this.z += dz * pen; this.contact(cx - dx * rc, cz - dz * rc, dx, dz, 0.1); }
        }
      });
      if (flying) continue;
      W.collideCircle(cx, cz, rc, tmpC);
      if (tmpC.hit) {
        this.x += tmpC.x; this.z += tmpC.z;
        const nx = tmpC.nx, nz = tmpC.nz;
        this.contact(cx + tmpC.x - nx * rc, cz + tmpC.z - nz * rc, nx, nz, 0.25);
      }
    }
    // world edge
    const bd = G.wd.world;
    if (this.x < bd[0] + 3) { this.x = bd[0] + 3; this.vx = Math.abs(this.vx) * 0.3; }
    if (this.x > bd[2] - 3) { this.x = bd[2] - 3; this.vx = -Math.abs(this.vx) * 0.3; }
    if (this.z < bd[1] + 3) { this.z = bd[1] + 3; this.vz = Math.abs(this.vz) * 0.3; }
    if (this.z > bd[3] - 3) { this.z = bd[3] - 3; this.vz = -Math.abs(this.vz) * 0.3; }
  }

  // impulse at world contact point (px, pz) with normal n pointing towards this vehicle
  contact(px, pz, nx, nz, e) {
    const rx = px - this.x, rz = pz - this.z;
    const vpx = this.vx + this.w * rz, vpz = this.vz - this.w * rx;
    const vn = vpx * nx + vpz * nz;
    if (vn >= 0) return 0;
    const rn = rz * nx - rx * nz;
    const j = (-(1 + e) * vn) / (1 / this.m + (rn * rn) / this.I);
    this.vx += (j * nx) / this.m; this.vz += (j * nz) / this.m; this.w += (j * rn) / this.I;
    // friction along the wall
    const tx = -nz, tz = nx;
    const vt = vpx * tx + vpz * tz;
    const rt = rz * tx - rx * tz;
    let jt = -vt / (1 / this.m + (rt * rt) / this.I);
    jt = clamp(jt, -0.35 * j, 0.35 * j);
    this.vx += (jt * tx) / this.m; this.vz += (jt * tz) / this.m; this.w += (jt * rt) / this.I;
    const sp = -vn;
    this.onImpact(sp, px, pz, null);
    return sp;
  }

  onImpact(sp, px, pz, other) {
    if (sp > 3 && G.missions) G.missions.onImpact(this, sp);
    if (sp > 4) {
      const dmg = (sp - 4) * 28 * (other ? Math.min(2.5, other.m / this.m) : 1);
      this.damage(dmg, other);
      if (G.now - this.lastHitT > 0.15) {
        if (G.audio) G.audio.crash(Math.min(1, sp / 18), px, pz);
        if (G.fx && sp > 7) G.fx.sparks(px, 0.5, pz, Math.min(30, sp * 1.5));
        if (this.driver === 'player' && G.cam) G.cam.shake(Math.min(0.8, sp / 25));
        this.lastHitT = G.now;
      }
      this.impact = Math.max(this.impact, sp);
    }
  }

  damage(d, by) {
    if (this.exploded || d <= 0) return;
    if (G.cheats && G.cheats.god && this.driver === 'player') return;
    this.hp -= d;
    if (by) this.lastHitBy = by;
    if (this.hp <= 0 && !this.dead) {
      this.hp = 0;
      this.dead = true;
      this.burn = this.drowned ? 0 : 4 + rng.next() * 2;
    }
  }

  repair() {
    this.hp = this.maxHp; this.dead = false; this.burn = 0; this.drowned = false;
  }

  explode() {
    if (this.exploded) return;
    this.exploded = true;
    this.hp = 0;
    this.deadTime = G.now;
    this.model.paintMesh.material = BURNT_MAT;
    for (const m of this.model.meshes) if (m.material === GLASS_MAT) m.visible = false;
    this.model.lfMat.emissiveIntensity = 0; this.model.lrMat.emissiveIntensity = 0;
    this.siren = false;
    this.vy = 6; this.onGround = false; this.air = null;
    this.w += (rng.next() - 0.5) * 3;
    if (G.fx) G.fx.explosion(this.x, this.y + 0.8, this.z);
    if (G.audio) G.audio.explosion(this.x, this.z);
    if (G.onExplosion) G.onExplosion(this.x, this.z, this);
  }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    // fire & explosion countdown
    if (this.dead && !this.exploded && !this.drowned) {
      this.burn -= dt;
      if (G.fx) G.fx.fire(this.x + this.fx * this.spec.L * 0.32, this.y + 1.0, this.z + this.fz * this.spec.L * 0.32, 1);
      if (this.burn <= 0) this.explode();
    } else if (!this.exploded && !this.drowned && this.hp < this.maxHp * 0.35 && G.fx) {
      const front = this.type === 'zapor' ? -1 : 1;
      if (Math.random() < dt * (this.hp < this.maxHp * 0.15 ? 22 : 9)) G.fx.smoke(this.x + this.fx * this.spec.L * 0.38 * front, this.y + 1.0, this.z + this.fz * this.spec.L * 0.38 * front, this.hp < this.maxHp * 0.15);
    }
    if (this.exploded && Math.random() < dt * 6 && G.now - this.deadTime < 25 && G.fx) G.fx.smoke(this.x, this.y + 1.2, this.z, true);
    // skid marks
    if (this.slip > 0.35 && this.onGround && this.speed > 2 && G.fx && this.inWater === 0) {
      const sh = Math.sin(this.h), ch = Math.cos(this.h);
      const tw = this.spec.W / 2 - 0.2;
      for (const s of [1, -1]) {
        const wx = this.x - sh * this.b + ch * tw * s, wz = this.z - ch * this.b - sh * tw * s;
        G.fx.skid(this, s, wx, wz, Math.min(1, this.slip));
      }
    } else if (G.fx) G.fx.skidBreak(this);
    if (this.horn > 0) this.horn -= dt;
    this.syncModel(dt);
  }

  syncModel(dt) {
    const mdl = this.model;
    const g = mdl.group;
    g.position.set(this.x, this.y, this.z);
    g.rotation.y = this.h;
    g.rotation.x = -this.pitch;
    // body lean
    const tr = clamp(-this.aLat * 0.012, -0.07, 0.07), tp = clamp(this.aLong * 0.006, -0.05, 0.05);
    this.roll += (tr - this.roll) * Math.min(1, dt * 6);
    this.bodyPitch += (tp - this.bodyPitch) * Math.min(1, dt * 6);
    mdl.body.rotation.z = this.roll;
    mdl.body.rotation.x = this.bodyPitch;
    const vF = this.fwdSpeed;
    for (const w of mdl.wheels) {
      w.spin.rotation.x += (vF / w.r) * dt * (this.inHandbrake > 0.1 && !w.front ? 0 : 1) + (!w.front ? this.wheelSpin * dt * 30 : 0);
      if (w.front) w.pivot.rotation.y = this.steer;
    }
    // lights
    const night = G.night;
    const on = night > 0.35 || G.rain > 0.5;
    const alive = !this.exploded && !this.drowned;
    mdl.lfMat.emissiveIntensity = alive && on && this.driver ? 2.4 : 0.05;
    const brake = this.braking || this.inThrottle < -0.1;
    mdl.lrMat.emissiveIntensity = !alive ? 0 : brake && this.driver ? 3.2 : on && this.driver ? 0.9 : 0.15;
    for (const sp of mdl.glows) sp.material.opacity = alive && on && this.driver ? 0.75 * night + 0.2 : 0;
    mdl.driver.visible = !!this.driver && alive;
    const sir = mdl.extras.siren;
    if (sir) {
      if (this.siren && alive) {
        this.sirenT += dt;
        const ph = Math.floor(this.sirenT * 6) % 4;
        const bOn = ph === 0 || ph === 2, rOn = ph === 1 || ph === 3;
        sir.blue.emissiveIntensity = bOn ? 6 : 0.3;
        sir.red.emissiveIntensity = rOn ? 6 : 0.3;
        sir.gb.material.opacity = bOn ? 0.9 : 0;
        sir.gr.material.opacity = rOn ? 0.9 : 0;
      } else {
        sir.blue.emissiveIntensity = 0.2; sir.red.emissiveIntensity = 0.2; sir.gb.material.opacity = 0; sir.gr.material.opacity = 0;
      }
    }
  }

  // positions in world coordinates
  local(lx, lz) { const sh = Math.sin(this.h), ch = Math.cos(this.h); return { x: this.x + ch * lx + sh * lz, z: this.z - sh * lx + ch * lz }; }
  doorPos(side = 1) { return this.local(side * (this.spec.W / 2 + 0.6), this.spec.seat[0]); }

  destroy() {
    const i = G.vehicles.indexOf(this);
    if (i >= 0) G.vehicles.splice(i, 1);
    this.model.group.removeFromParent();
    // per-vehicle geometries (plates, decals, siren) — shared type geometries are kept
    this.model.group.traverse((o) => { if (o.geometry && o.userData.own) o.geometry.dispose(); });
    this.model.lfMat.dispose(); this.model.lrMat.dispose();
    if (this.model.extras.siren) { this.model.extras.siren.blue.dispose(); this.model.extras.siren.red.dispose(); }
    for (const sp of this.model.glows) sp.material.dispose();
    if (this.model.extras.siren) { this.model.extras.siren.gb.material.dispose(); this.model.extras.siren.gr.material.dispose(); }
    if (G.fx) G.fx.skidBreak(this);
    this.removed = true;
  }
}

// circle-circle collision between two vehicles
export function collideVehicles(A, B) {
  if (A.exploded && B.exploded) return;
  const dx0 = A.x - B.x, dz0 = A.z - B.z;
  const R = A.bound + B.bound;
  if (dx0 * dx0 + dz0 * dz0 > R * R) return;
  if (Math.abs(A.y - B.y) > 1.6) return;
  const shA = Math.sin(A.h), chA = Math.cos(A.h), shB = Math.sin(B.h), chB = Math.cos(B.h);
  for (const oa of A.circles) {
    for (const ob of B.circles) {
      const ax = A.x + shA * oa, az = A.z + chA * oa;
      const bx = B.x + shB * ob, bz = B.z + chB * ob;
      let nx = ax - bx, nz = az - bz;
      const d = Math.hypot(nx, nz);
      const rr = A.rc + B.rc;
      if (d >= rr || d < 1e-5) continue;
      nx /= d; nz /= d;
      const pen = rr - d;
      const ia = 1 / A.m, ib = 1 / B.m;
      A.x += nx * pen * (ia / (ia + ib)); A.z += nz * pen * (ia / (ia + ib));
      B.x -= nx * pen * (ib / (ia + ib)); B.z -= nz * pen * (ib / (ia + ib));
      const px = bx + nx * B.rc, pz = bz + nz * B.rc;
      const rax = px - A.x, raz = pz - A.z, rbx = px - B.x, rbz = pz - B.z;
      const vax = A.vx + A.w * raz, vaz = A.vz - A.w * rax;
      const vbx = B.vx + B.w * rbz, vbz = B.vz - B.w * rbx;
      const vn = (vax - vbx) * nx + (vaz - vbz) * nz;
      if (vn >= 0) continue;
      const rna = raz * nx - rax * nz, rnb = rbz * nx - rbx * nz;
      const j = (-(1 + 0.3) * vn) / (ia + ib + (rna * rna) / A.I + (rnb * rnb) / B.I);
      A.vx += j * nx * ia; A.vz += j * nz * ia; A.w += (j * rna) / A.I;
      B.vx -= j * nx * ib; B.vz -= j * nz * ib; B.w -= (j * rnb) / B.I;
      const sp = -vn;
      A.onImpact(sp, px, pz, B);
      B.onImpact(sp, px, pz, A);
      if (G.onVehicleHit) G.onVehicleHit(A, B, sp);
    }
  }
}
