// The player character: walking, sprinting, jumping, swimming, punching, entering/stealing vehicles, driving.
import * as THREE from 'three';
import { G, WATER_Y } from './game.js';
import { makeHuman, randomLook, animateHuman } from './humans.js';
import { clamp, dampAngle, angleDiff, rng, lerp } from './util.js';
import { vehicleName } from './cars.js';

const tmp = { x: 0, z: 0, nx: 0, nz: 0, depth: 0, hit: false };

export class Player {
  constructor(x, z, h) {
    this.human = makeHuman(randomLook(rng, 'player'));
    this.human.mesh.castShadow = true;
    this.human.blob.visible = false;
    G.scene.add(this.human.root);
    this.x = x; this.z = z; this.y = 0; this.vy = 0; this.h = h;
    this.vx = 0; this.vz = 0;
    this.health = 100;
    this.vehicle = null;
    this.entering = null;
    this.swimming = false;
    this.onGround = true;
    this.down = 0;
    this.punchCd = 0; this.punchPending = -1;
    this.kSteer = 0;
    this.moving = false;
    this.invuln = 0;
    this.stamina = 1;
    this.lastCarTime = 0;
    this.r = 0.33;
  }

  get pos() { return { x: this.x, z: this.z }; }

  // new random outfit (wardrobe at home)
  rebuildLook() {
    const vis = this.human.root.visible;
    const old = this.human;
    const look = randomLook(rng, 'man');
    look.scale = 1.0;
    this.human = makeHuman(look);
    this.human.mesh.castShadow = true;
    this.human.blob.visible = false;
    this.human.root.visible = vis;
    G.scene.add(this.human.root);
    old.root.removeFromParent();
    old.mesh.geometry.dispose();
    if (G.weapons) G.weapons.attach();
  }
  get speed() { return this.vehicle ? this.vehicle.speed : Math.hypot(this.vx, this.vz); }

  teleport(x, z, h = this.h) {
    if (this.vehicle) this.exitVehicle(true);
    this.x = x; this.z = z; this.y = G.world.groundHeight(x, z); this.vy = 0; this.vx = 0; this.vz = 0; this.h = h;
    this.entering = null; this.down = 0; this.swimming = false;
    this.human.root.visible = true;
    G.cam.snapBehind();
  }

  hurt(amount, src) {
    if (G.state !== 'play' || this.invuln > 0 || (G.cheats && G.cheats.god)) return;
    this.health -= amount;
    if (G.hud) G.hud.flashDamage(Math.min(1, amount / 30));
    if (this.health <= 0) { this.health = 0; G.game.wasted(src); }
  }

  knock(dx, dz, power, dmg) {
    if (this.vehicle) return;
    this.down = 1.6 + power * 0.06;
    this.vx = dx * power * 0.5; this.vz = dz * power * 0.5;
    this.vy = Math.min(6, power * 0.3);
    this.onGround = false;
    this.entering = null;
    this.hurt(dmg, 'car');
  }

  // ------------------------------------------------------------------ vehicles
  findVehicle() {
    let best = null, bd = 5.0;
    for (const v of G.vehicles) {
      if (v.exploded || v.drowned || v === this.vehicle) continue;
      if (v.y > 2.5) continue;
      const d = Math.hypot(v.x - this.x, v.z - this.z) - v.spec.L * 0.35;
      if (d < bd) { bd = d; best = v; }
    }
    const pi = G.parked ? G.parked.nearest(this.x, this.z, Math.min(bd, 4.0)) : -1;
    if (pi >= 0) return G.parked.activate(pi);
    return best;
  }

  startEnter(v) {
    if (v.driver === 'ai' && v.speed < 7 && v.ai) v.ai.stopFor = 3;
    this.entering = { v, t: 0, side: 1 };
    const dl = v.doorPos(1), dr = v.doorPos(-1);
    if (Math.hypot(dr.x - this.x, dr.z - this.z) + 0.6 < Math.hypot(dl.x - this.x, dl.z - this.z) && v.spec.bus !== true) this.entering.side = -1;
  }

  finishEnter(v) {
    const S = v.spec;
    if (v.driver === 'ai') {
      if (G.peds) G.peds.ejectDriver(v, this);
      if (G.police) G.police.crime('carjack', v.x, v.z, v);
      G.stats.stolen++;
    } else if (!v.playerOwned) {
      G.stats.stolen++;
      if (v.police && G.police) G.police.crime('copcar', v.x, v.z, v);
    }
    v.playerOwned = true;
    v.ai = null;
    v.driver = 'player';
    v.inHandbrake = 0;
    this.vehicle = v;
    this.entering = null;
    this.human.root.visible = false;
    this.kSteer = 0;
    this.lastCarTime = G.now;
    G.hud.vehicleName(vehicleName(v.type));
    if (G.audio) { G.audio.door(); G.audio.enterVehicle(v); }
    if (G.missions) G.missions.onEnterVehicle(v);
    if (v.siren && !v.police) v.siren = false;
    void S;
  }

  exitVehicle(force) {
    const v = this.vehicle;
    if (!v) return;
    const spd = v.speed;
    const S = v.spec;
    let spot = null;
    for (const side of [1, -1]) {
      const p = v.doorPos(side);
      if (!G.world.insideBuilding(p.x, p.z) && G.world.collideCircle(p.x, p.z, 0.3, tmp) && !tmp.hit) { spot = p; break; }
    }
    if (!spot) spot = v.local(0, -(S.L / 2 + 0.8));
    v.driver = null;
    v.inThrottle = 0; v.inSteer = 0; v.inBrake = 0;
    v.inHandbrake = spd < 2 ? 1 : 0;
    v.siren = v.police ? v.siren : false;
    this.vehicle = null;
    this.x = spot.x; this.z = spot.z;
    this.y = Math.max(G.world.groundHeight(this.x, this.z), v.y);
    this.vy = 0;
    this.h = v.h;
    this.human.root.visible = true;
    if (!force && spd > 5) {
      // bail out at speed
      this.vx = v.vx * 0.6; this.vz = v.vz * 0.6;
      this.down = 1.4;
      this.hurt(Math.min(40, spd * 1.2), 'fall');
      if (G.audio) G.audio.thud(0.6);
    } else { this.vx = 0; this.vz = 0; }
    if (G.audio) { G.audio.door(); G.audio.exitVehicle(); }
    if (G.missions) G.missions.onExitVehicle(v);
  }

  // ------------------------------------------------------------------ update
  update(dt, input) {
    if (this.invuln > 0) this.invuln -= dt;
    if (this.vehicle) { this.updateDriving(dt, input); return; }
    this.updateFoot(dt, input);
  }

  updateDriving(dt, input) {
    const v = this.vehicle;
    const ctl = G.state === 'play' && !G.game.frozen;
    const pad = input.usingPad && input.pad;
    let steer;
    if (pad) steer = input.steerPad();
    else {
      const t = input.steerKeys();
      const rate = t === 0 ? 5 : Math.sign(t) !== Math.sign(this.kSteer) ? 7 : 2.6;
      this.kSteer += clamp(t - this.kSteer, -rate * dt, rate * dt);
      steer = this.kSteer;
    }
    v.inSteer = ctl ? steer : 0;
    const thr = input.throttle(), br = input.brake();
    v.inThrottle = ctl ? clamp(thr - br, -1, 1) : 0;
    v.inHandbrake = ctl && input.handbrake() ? 1 : 0;
    if (ctl && input.horn()) { if (v.horn <= 0 && G.audio) G.audio.horn(v); v.horn = 0.3; if (G.peds) G.peds.honk(v); }
    if (ctl && (input.hit('KeyQ') || input.padHit(4))) G.audio && G.audio.radioPrev();
    if (ctl && (input.hit('KeyE') || input.padHit(14) || input.padHit(15))) G.audio && G.audio.radioNext();
    if (ctl && v.police && input.hit('KeyG')) v.siren = !v.siren;
    this.x = v.x; this.z = v.z; this.y = v.y; this.h = v.h;
    this.vx = v.vx; this.vz = v.vz;
    if (ctl && input.enter() && G.now - this.lastCarTime > 0.4) this.exitVehicle(false);
    // drowning car: get out and swim
    if (v.drowned && v.inWater > 0.9) { this.exitVehicle(true); G.hud.toast('Выплывайте!'); }
    if (v.exploded) { this.exitVehicle(true); this.hurt(200, 'explosion'); }
  }

  updateFoot(dt, input) {
    const W = G.world;
    const ctl = G.state === 'play' && !G.game.frozen && this.down <= 0;
    if (this.down > 0) this.down -= dt;
    // entering a vehicle
    if (ctl && input.enter()) {
      if (this.entering) this.entering = null;
      else if (!(G.house && G.house.tryInteract(this))) { const v = this.findVehicle(); if (v) this.startEnter(v); }
    }
    let mx = ctl ? input.moveX() : 0, my = ctl ? input.moveY() : 0;
    let len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; len = 1; }
    const yaw = G.cam.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    let dirx = fx * my - fz * mx, dirz = fz * my + fx * mx;
    let speed = 0;
    const sprint = input.sprint();
    if (this.entering) {
      const e = this.entering;
      e.t += dt;
      const v = e.v;
      const door = v.doorPos(e.side);
      const ddx = door.x - this.x, ddz = door.z - this.z;
      const dd = Math.hypot(ddx, ddz);
      if (v.exploded || v.drowned || (v.speed > 9 && v.driver) || e.t > 4 || dd > 12 || (len > 0.5 && e.t > 0.4)) this.entering = null;
      else if (dd < 0.9 || (e.t > 2.2 && dd < 3)) { this.finishEnter(v); return; }
      else { dirx = ddx / dd; dirz = ddz / dd; len = 1; speed = 5.2; }
    }
    if (!this.entering) {
      if (this.swimming) speed = len * (sprint ? 3.3 : 2.2);
      else speed = len * (sprint && this.stamina > 0.05 ? 7.2 : 4.3);
      if (G.weapons && G.weapons.aiming) speed = Math.min(speed, 2.6);
    }
    if (sprint && len > 0.1 && !this.swimming) this.stamina = Math.max(0, this.stamina - dt * 0.07); else this.stamina = Math.min(1, this.stamina + dt * 0.15);
    const tvx = dirx * speed, tvz = dirz * speed;
    const accel = this.onGround || this.swimming ? (this.down > 0 ? 2 : 11) : 1.5;
    this.vx += (tvx - this.vx) * Math.min(1, dt * accel);
    this.vz += (tvz - this.vz) * Math.min(1, dt * accel);
    const aim = G.weapons && G.weapons.aiming && this.down <= 0;
    if (aim) this.h = dampAngle(this.h, G.cam.yaw, 20, dt);
    else if (speed > 0.1 && this.down <= 0) this.h = dampAngle(this.h, Math.atan2(dirx, dirz), 12, dt);
    this.moving = speed > 0.1;
    // jump
    if (ctl && input.jump() && this.onGround && !this.swimming && !this.entering) { this.vy = 5.2; this.onGround = false; if (G.audio) G.audio.jump(); }
    // integrate
    this.x += this.vx * dt; this.z += this.vz * dt;
    // collisions: walls, props
    W.collideCircle(this.x, this.z, this.r, tmp);
    if (tmp.hit) { this.x += tmp.x; this.z += tmp.z; const vn = this.vx * tmp.nx + this.vz * tmp.nz; if (vn < 0) { this.vx -= vn * tmp.nx; this.vz -= vn * tmp.nz; } }
    W.lampsNear(this.x, this.z, this.r, (i, lx, lz) => {
      let dx = this.x - lx, dz = this.z - lz; const d = Math.hypot(dx, dz) || 1; const pen = this.r + 0.15 - d;
      if (pen > 0) { this.x += (dx / d) * pen; this.z += (dz / d) * pen; }
    });
    // vehicles
    for (const v of G.vehicles) {
      const dx0 = this.x - v.x, dz0 = this.z - v.z;
      if (dx0 * dx0 + dz0 * dz0 > (v.bound + 1) * (v.bound + 1)) continue;
      if (this.y > v.y + 1.3 + (v.spec.bus || v.spec.truck ? 1.8 : 0)) continue;
      const sh = Math.sin(v.h), ch = Math.cos(v.h);
      for (const off of v.circles) {
        const cx = v.x + sh * off, cz = v.z + ch * off;
        let dx = this.x - cx, dz = this.z - cz;
        const d = Math.hypot(dx, dz);
        const rr = this.r + v.rc;
        if (d < rr && d > 1e-4) {
          dx /= d; dz /= d;
          // vehicle point velocity towards the player
          const rx = this.x - v.x, rz = this.z - v.z;
          const pvx = v.vx + v.w * rz, pvz = v.vz - v.w * rx;
          const rel = (pvx - this.vx) * dx + (pvz - this.vz) * dz;
          if (rel > 4.5 && this.down <= 0 && this.invuln <= 0) {
            this.knock(dx + pvx * 0.05, dz + pvz * 0.05, rel, rel * 3.2);
            if (G.audio) G.audio.thud(Math.min(1, rel / 12));
            v.vx *= 0.93; v.vz *= 0.93;
          }
          this.x += dx * (rr - d); this.z += dz * (rr - d);
        }
      }
    }
    if (G.parked) G.parked.pushCircle(this, this.r);
    W.clampBounds(this, 4);
    // vertical
    const ground = W.groundHeight(this.x, this.z);
    const wd = W.waterDepth(this.x, this.z);
    const surface = WATER_Y;
    if (wd > 0 && surface - ground > 1.25) {
      // swimming
      if (!this.swimming) { this.swimming = true; if (G.fx) G.fx.splash(this.x, surface, this.z, 0.6); if (G.audio) G.audio.splash(0.5); }
      this.y += (surface - 0.05 - this.y) * Math.min(1, dt * 5);
      this.vy = 0; this.onGround = false;
    } else {
      this.swimming = false;
      if (!this.onGround) {
        this.vy -= 15 * dt;
        this.y += this.vy * dt;
        if (this.y <= ground) { this.y = ground; this.vy = 0; this.onGround = true; }
      } else {
        if (ground < this.y - 0.4) { this.onGround = false; this.vy = 0; }
        else this.y = ground;
      }
    }
    // punch
    if (this.punchCd > 0) this.punchCd -= dt;
    if (ctl && input.punch() && this.punchCd <= 0 && !this.swimming && !this.entering && !(G.weapons && G.weapons.armed)) {
      this.human.punch = 0.3; this.punchCd = 0.42; this.punchPending = 0.12;
      if (G.audio) G.audio.swish();
    }
    if (this.punchPending > 0) {
      this.punchPending -= dt;
      if (this.punchPending <= 0) {
        this.punchPending = -1;
        if (G.peds) G.peds.playerPunch(this.x, this.z, this.h, G.weapons && G.weapons.cur === 'bat' ? 2 : 1);
      }
    }
    // animation
    const mode = this.down > 0 ? 'down' : this.swimming ? 'swim' : !this.onGround ? 'air' : speed > 5.5 ? 'run' : speed > 0.2 ? 'walk' : 'idle';
    animateHuman(this.human, dt, Math.hypot(this.vx, this.vz), aim ? 'idle' : mode, G.now);
    if (aim && mode !== 'down') { animateHuman(this.human, 0, 0, mode === 'run' ? 'walk' : mode, G.now); G.weapons.pose(this.human, true, G.cam.pitch, G.weapons.cur); }
    const r = this.human.root;
    r.position.set(this.x, this.y, this.z);
    r.rotation.y = this.h;
  }
}
