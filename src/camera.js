// Third person camera: orbit on foot, chase camera in vehicles, wall avoidance, shake, speed FOV.
import * as THREE from 'three';
import { G, WATER_Y } from './game.js';
import { clamp, angleDiff, damp } from './util.js';

export class CamRig {
  constructor(camera) {
    this.cam = camera;
    this.yaw = 0; this.pitch = 0.28;
    this.lookYaw = 0; this.lookPitch = 0; this.idle = 0;
    this.preset = 0;
    this.shakeAmt = 0;
    this.pos = new THREE.Vector3(0, 5, -8);
    this.look = new THREE.Vector3();
    this.dist = 4.6;
    this.fov = G.settings.fov;
    this.cine = null;     // {x,z,t} orbit for wasted/busted
    this.mode = 'foot';
  }
  shake(a) { this.shakeAmt = Math.min(1.5, this.shakeAmt + a); }
  shakeAt(x, z, a) {
    const p = G.player;
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < 80) this.shake(a * (1 - d / 80));
  }
  snapBehind() {
    const p = G.player;
    if (p.vehicle) this.yaw = p.vehicle.h; else this.yaw = p.h;
    this.lookYaw = 0;
  }

  update(dt, input) {
    const p = G.player;
    const W = G.world;
    const cam = this.cam;
    if (input.hit('KeyC') || input.padHit(13)) { this.preset = (this.preset + 1) % 3; }
    let tx, ty, tz, wantDist, wantPitch;
    if (this.cine) {
      this.cine.t += dt;
      const a = this.cine.a0 + this.cine.t * 0.25;
      const d = 9 + this.cine.t * 0.8;
      tx = this.cine.x; tz = this.cine.z; ty = 1.0;
      this.pos.set(tx - Math.sin(a) * d, 4 + this.cine.t * 0.6, tz - Math.cos(a) * d);
      cam.position.copy(this.pos);
      cam.lookAt(tx, ty, tz);
      return;
    }
    const v = p.vehicle;
    if (v) {
      const S = v.spec;
      if (this.mode !== 'car') { this.mode = 'car'; this.lookYaw = angleDiff(v.h, this.yaw); }
      const lx = input.lookX(), ly = input.lookY();
      if (Math.abs(lx) > 0.0005 || Math.abs(ly) > 0.0005) this.idle = 0; else this.idle += dt;
      this.lookYaw -= lx;
      this.lookPitch = clamp(this.lookPitch + ly, -0.25, 0.9);
      if (this.idle > 1.6) { this.lookYaw = damp(this.lookYaw, 0, 2.5, dt); this.lookPitch = damp(this.lookPitch, 0, 2.5, dt); }
      // follow heading, lean towards velocity when drifting fast
      let base = v.h;
      const sp = v.speed;
      if (sp > 4 && v.fwdSpeed > 0) base = v.h + clamp(angleDiff(v.h, Math.atan2(v.vx, v.vz)), -0.6, 0.6) * 0.5;
      if (v.fwdSpeed < -2 && this.idle > 0.5) base = v.h;
      this.yaw += angleDiff(this.yaw, base) * Math.min(1, dt * (v.onGround ? 3.5 : 1.2));
      const mult = [1, 1.45, 0.62][this.preset];
      wantDist = (3.2 + S.L * 0.62 + (S.bus || S.truck ? 2.5 : 0)) * mult;
      wantPitch = 0.2 + this.lookPitch + (this.preset === 2 ? -0.05 : 0);
      const hgt = S.bus || S.truck ? 2.6 : S.tractor ? 2.2 : S.van ? 1.8 : 1.25;
      tx = v.x; tz = v.z; ty = v.y + hgt;
      this.fov = damp(this.fov, G.settings.fov + clamp((sp - 12) * 0.45, 0, 16), 3, dt);
    } else {
      if (this.mode !== 'foot') { this.mode = 'foot'; this.yaw += this.lookYaw; this.lookYaw = 0; }
      this.yaw -= input.lookX();
      this.pitch = clamp(this.pitch + input.lookY(), -0.45, 1.25);
      if (input.usingPad && Math.abs(input.padAxis(2)) < 0.05 && p.moving && Math.abs(input.moveX()) < 0.5) this.yaw += angleDiff(this.yaw, p.h) * Math.min(1, dt * 0.8);
      wantDist = [4.4, 6.2, 2.8][this.preset];
      wantPitch = this.pitch;
      tx = p.x; tz = p.z; ty = p.y + (p.swimming ? 0.5 : 1.55);
      if (G.weapons && G.weapons.aiming) { wantDist = 2.5; tx += -Math.cos(this.yaw) * 0.6; tz += Math.sin(this.yaw) * 0.6; ty += 0.1; }
      if (G.house && G.house.inside) { wantDist = 7.2; wantPitch = Math.max(this.pitch, 1.0); this.indoor = true; } else this.indoor = false;
      this.fov = damp(this.fov, G.settings.fov, 3, dt);
    }
    const yaw = this.yaw + (v ? this.lookYaw : 0);
    const cp = Math.cos(wantPitch), spt = Math.sin(wantPitch);
    const dx = -Math.sin(yaw) * cp, dz = -Math.cos(yaw) * cp;
    // wall avoidance (2D ray from target backwards)
    const hd = Math.hypot(dx, dz) || 1;
    let d = wantDist;
    const hit = this.indoor ? 1e9 : W.rayWalls(tx, tz, dx / hd, dz / hd, wantDist * hd + 0.5);
    if (hit < wantDist * hd + 0.5) d = Math.max(0.9, (hit - 0.45) / hd);
    this.dist = d < this.dist ? d : damp(this.dist, d, 2.5, dt);
    const px = tx + dx * this.dist, pz = tz + dz * this.dist;
    let py = ty + spt * this.dist + 0.25;
    const gh = Math.max(W.groundHeight(px, pz), W.waterDepth(px, pz) > 0 ? WATER_Y : 0);
    py = Math.max(py, gh + 0.35);
    const k = v ? 12 : 20;
    this.pos.x = damp(this.pos.x, px, k, dt);
    this.pos.y = damp(this.pos.y, py, k, dt);
    this.pos.z = damp(this.pos.z, pz, k, dt);
    if (this.pos.distanceTo(cam.position) > 60) this.pos.set(px, py, pz);
    cam.position.copy(this.pos);
    if (this.shakeAmt > 0.001) {
      const s = this.shakeAmt * 0.25;
      cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; cam.position.z += (Math.random() - 0.5) * s;
      this.shakeAmt = Math.max(0, this.shakeAmt - dt * 2.2);
    }
    this.look.set(tx, ty + (v ? 0.2 : 0), tz);
    cam.lookAt(this.look);
    if (Math.abs(cam.fov - this.fov) > 0.05) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
  }

  startCine(x, z) { this.cine = { x, z, t: 0, a0: this.yaw }; }
  stopCine() { this.cine = null; }
}
