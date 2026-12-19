// Weapons: fists, bat, pistol, sawn-off shotgun, assault rifle. Hitscan shooting from the camera crosshair,
// tracers, muzzle flashes, pickups around town (and health kits at pharmacies), police that shoot back.
// Cartoon rules: nobody bleeds — people who are hit fall down, lie for a while, get up and run.
import * as THREE from 'three';
import { G } from './game.js';
import { clamp, rng } from './util.js';
import { BONES } from './humans.js';

export const WEAPONS = {
  fist: { name: 'Кулаки' },
  bat: { name: 'Бита', melee: true },
  pistol: { name: 'Пистолет', dmg: 34, rate: 0.28, range: 85, spread: 0.012, pellets: 1, snd: 'pistol', clip: 12 },
  shotgun: { name: 'Обрез', dmg: 17, rate: 0.95, range: 32, spread: 0.075, pellets: 7, snd: 'shotgun', clip: 6 },
  rifle: { name: 'Автомат', dmg: 26, rate: 0.1, range: 130, spread: 0.026, pellets: 1, auto: true, snd: 'rifle', clip: 30 },
};
const ORDER = ['fist', 'bat', 'pistol', 'shotgun', 'rifle'];
const KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'];

// ------------------------------------------------------------------ models (barrel along −Y of the forearm bone)
const GM = {};
function mats() {
  if (GM.black) return GM;
  GM.black = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.35, metalness: 0.7 });
  GM.wood = new THREE.MeshStandardMaterial({ color: 0x6b3f22, roughness: 0.6 });
  GM.steel = new THREE.MeshStandardMaterial({ color: 0x8a8f95, roughness: 0.3, metalness: 0.8 });
  GM.bat = new THREE.MeshStandardMaterial({ color: 0xc9a46a, roughness: 0.55 });
  GM.glow = new THREE.MeshBasicMaterial({ color: 0xffb030, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
  GM.glowG = new THREE.MeshBasicMaterial({ color: 0x40ff70, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
  return GM;
}
export function makeWeaponModel(id) {
  const M = mats();
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = true; g.add(m); return m; };
  if (id === 'pistol') {
    add(new THREE.BoxGeometry(0.035, 0.2, 0.05), M.black, 0, -0.1, 0.0);
    add(new THREE.BoxGeometry(0.03, 0.06, 0.1), M.black, 0, 0.0, -0.04);
  } else if (id === 'shotgun') {
    add(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 8), M.steel, -0.018, -0.24, 0);
    add(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 8), M.steel, 0.018, -0.24, 0);
    add(new THREE.BoxGeometry(0.05, 0.2, 0.07), M.wood, 0, 0.06, -0.02);
  } else if (id === 'rifle') {
    add(new THREE.BoxGeometry(0.05, 0.42, 0.08), M.black, 0, -0.12, 0);
    add(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 8), M.black, 0, -0.48, 0.02);
    add(new THREE.BoxGeometry(0.045, 0.16, 0.06), M.wood, 0, -0.3, 0.05);
    add(new THREE.BoxGeometry(0.045, 0.24, 0.07), M.wood, 0, 0.18, -0.02);
    add(new THREE.BoxGeometry(0.04, 0.05, 0.16), M.black, 0, -0.1, 0.1, 0.35);
  } else if (id === 'bat') {
    add(new THREE.CylinderGeometry(0.045, 0.022, 0.85, 10), M.bat, 0, -0.38, 0);
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, id === 'rifle' ? -0.64 : id === 'shotgun' ? -0.46 : -0.22, 0.02);
  g.add(muzzle);
  g.userData.muzzle = muzzle;
  g.position.set(0, -0.27, 0.04);
  return g;
}

// ------------------------------------------------------------------ pickups
function freeSpot(x, z) {
  const W = G.world, tmp = { x: 0, z: 0, nx: 0, nz: 0, depth: 0, hit: false };
  for (let r = 0; r < 40; r += 2) for (let a = 0; a < 12; a++) {
    const px = x + Math.cos(a * 0.52) * r, pz = z + Math.sin(a * 0.52) * r;
    if (W.insideBuilding(px, pz) || W.waterDepth(px, pz) > 0) continue;
    W.collideCircle(px, pz, 0.8, tmp);
    if (!tmp.hit) return [px, pz];
    if (r === 0) break;
  }
  return [x, z];
}

export class Weapons {
  constructor() {
    this.has = { fist: true };
    this.ammo = { pistol: 0, shotgun: 0, rifle: 0 };
    this.cur = 'fist';
    this.cool = 0;
    this.aiming = false;
    this.model = null;
    this.tracers = [];
    this.tracerMat = new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.9 });
    this.flash = new THREE.PointLight(0xffc060, 0, 12, 2);
    this.flash.position.y = -100;
    G.scene.add(this.flash);
    this.flashT = 0;
    // pickups: weapons in memorable places, health kits at pharmacies
    const P = G.wd.places;
    const lm = (id) => G.data.landmarks.find((l) => l.id === id);
    const spots = [];
    if (P.stadium[0]) spots.push(['bat', P.stadium[0][1], P.stadium[0][2]]);
    const st = lm('station'); if (st) spots.push(['pistol', st.car[0], st.car[1]]);
    if (P.orchard[2]) spots.push(['shotgun', P.orchard[2][1], P.orchard[2][2]]);
    if (P.milk[0]) spots.push(['shotgun', P.milk[0][1], P.milk[0][2]]);
    if (P.stadium[1]) spots.push(['rifle', P.stadium[1][1], P.stadium[1][2]]);
    const s17 = lm('su17'); if (s17) spots.push(['rifle', s17.car[0], s17.car[1]]);
    const mk = lm('kagalnoe'); if (mk) spots.push(['pistol', mk.spawn[0] + 6, mk.spawn[1]]);
    for (const p of G.data.pois) if (p.c === 'amenity=pharmacy' || p.c === 'amenity=hospital') spots.push(['health', p.x, p.z]);
    this.pickups = spots.map(([id, x, z]) => {
      const [px, pz] = freeSpot(x, z);
      const g = new THREE.Group();
      const m = id === 'health' ? this.healthModel() : makeWeaponModel(id);
      m.position.set(0, 0, 0);
      m.rotation.z = id === 'health' ? 0 : Math.PI / 2;
      const holder = new THREE.Group(); holder.add(m); holder.position.y = 1.0; holder.scale.setScalar(id === 'health' ? 1 : 1.8);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.75, 24).rotateX(-Math.PI / 2), id === 'health' ? mats().glowG : mats().glow);
      ring.position.y = 0.06;
      g.add(holder, ring);
      g.position.set(px, 0, pz);
      G.scene.add(g);
      return { id, x: px, z: pz, g, holder, t: 0 };
    });
  }
  healthModel() {
    const g = new THREE.Group();
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.36, 0.2), new THREE.MeshStandardMaterial({ color: 0xf4f4f4 }));
    const r1 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.21), new THREE.MeshStandardMaterial({ color: 0xd0202a }));
    const r2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.21), r1.material);
    g.add(w, r1, r2);
    return g;
  }

  get armed() { return !!WEAPONS[this.cur].dmg; }
  give(id, ammo = 0) {
    const first = !this.has[id];
    this.has[id] = true;
    if (ammo) this.ammo[id] = (this.ammo[id] || 0) + ammo;
    if (first || this.cur === 'fist') this.select(id);
  }
  select(id) {
    if (!this.has[id]) return;
    this.cur = id;
    this.attach();
    if (G.hud) G.hud.toast(WEAPONS[id].name + (WEAPONS[id].dmg ? ' • патроны: ' + this.ammo[id] : ''), 1.5);
  }
  cycle(d) {
    let i = ORDER.indexOf(this.cur);
    for (let k = 0; k < ORDER.length; k++) { i = (i + d + ORDER.length) % ORDER.length; const id = ORDER[i]; if (this.has[id] && (!WEAPONS[id].dmg || this.ammo[id] > 0)) { this.select(id); return; } }
  }
  attach() {
    if (this.model) { this.model.removeFromParent(); this.model = null; }
    if (this.cur === 'fist') return;
    this.model = makeWeaponModel(this.cur);
    G.player.human.bones[BONES.ELR].add(this.model);
  }
  muzzle(out) {
    if (this.model) { this.model.userData.muzzle.getWorldPosition(out); return out; }
    const p = G.player;
    return out.set(p.x + Math.sin(p.h) * 0.5, p.y + 1.4, p.z + Math.cos(p.h) * 0.5);
  }

  // pose: arm(s) forward while aiming, following the camera pitch
  pose(human, aiming, pitch, id) {
    if (!aiming) return;
    const b = human.bones;
    const up = clamp(-pitch, -0.9, 1.0);
    b[BONES.SHR].rotation.set(-1.52 - up * 0.9, 0, -0.05);
    b[BONES.ELR].rotation.set(0, 0, 0);
    if (id === 'shotgun' || id === 'rifle') { b[BONES.SHL].rotation.set(-1.3 - up * 0.8, 0, -0.55); b[BONES.ELL].rotation.set(-0.55, 0, 0); }
    else { b[BONES.SHL].rotation.set(-1.25 - up * 0.8, 0, -0.45); b[BONES.ELL].rotation.set(-0.45, 0, 0); }
    b[BONES.SPINE].rotation.y = 0;
  }

  // ------------------------------------------------------------------ shooting
  raycast(o, d, maxT, ignore) {
    let best = { t: maxT, kind: 'none' };
    if (d.y < -1e-4) { const t = (0.02 - o.y) / d.y; if (t > 0 && t < best.t) best = { t, kind: 'ground' }; }
    const hl = Math.hypot(d.x, d.z);
    if (hl > 1e-4) {
      const wt = G.world.rayWalls(o.x, o.z, d.x / hl, d.z / hl, best.t * hl) / hl;
      if (wt < best.t && o.y + d.y * wt < 12) best = { t: wt, kind: 'wall' };
    }
    for (const p of G.peds.list) {
      if (p === ignore || p.state === 'passenger') continue;
      const px = p.x - o.x, pz = p.z - o.z;
      const t = px * d.x + pz * d.z + ((p.y + 1.0) - o.y) * d.y;
      if (t < 0 || t > best.t) continue;
      const cx = o.x + d.x * t - p.x, cz = o.z + d.z * t - p.z, cy = o.y + d.y * t - p.y;
      const lying = p.state === 'down';
      if (Math.hypot(cx, cz) < (lying ? 0.9 : 0.38) && cy > 0 && cy < (lying ? 0.45 : 1.85)) best = { t, kind: 'ped', p };
    }
    for (const v of G.vehicles) {
      if (v === G.player.vehicle || v === ignore) continue;
      const dx = v.x - o.x, dz = v.z - o.z;
      if (dx * dx + dz * dz > (best.t + 8) * (best.t + 8)) continue;
      const sh = Math.sin(v.h), ch = Math.cos(v.h);
      const hgt = v.spec.bus || v.spec.truck ? 3 : v.spec.van ? 2.1 : 1.5;
      for (const off of v.circles) {
        const cx = v.x + sh * off - o.x, cz = v.z + ch * off - o.z;
        // 2D ray (d.x,d.z per unit t) against a circle
        const a = d.x * d.x + d.z * d.z;
        if (a < 1e-8) continue;
        const bq = -2 * (cx * d.x + cz * d.z), c = cx * cx + cz * cz - v.rc * v.rc;
        const disc = bq * bq - 4 * a * c;
        if (disc < 0) continue;
        const t = (-bq - Math.sqrt(disc)) / (2 * a);
        if (t < 0 || t > best.t) continue;
        const y = o.y + d.y * t - v.y;
        if (y > 0 && y < hgt) best = { t, kind: 'veh', v };
      }
    }
    return best;
  }

  fire() {
    const W = WEAPONS[this.cur];
    const pl = G.player;
    this.ammo[this.cur]--;
    this.cool = W.rate;
    const cam = G.camera;
    const o = cam.position.clone();
    const fwd = new THREE.Vector3(); cam.getWorldDirection(fwd);
    // start the ray at the player's depth so nothing between the camera and the player is hit
    const skip = Math.max(0, (pl.x - o.x) * fwd.x + (pl.y + 1.4 - o.y) * fwd.y + (pl.z - o.z) * fwd.z);
    o.addScaledVector(fwd, skip + 0.4);
    const mz = this.muzzle(new THREE.Vector3());
    let shotCop = false, hitAny = false;
    for (let k = 0; k < W.pellets; k++) {
      const d = fwd.clone();
      d.x += (rng.next() - 0.5) * 2 * W.spread; d.y += (rng.next() - 0.5) * 2 * W.spread; d.z += (rng.next() - 0.5) * 2 * W.spread;
      d.normalize();
      const h = this.raycast(o, d, W.range);
      const hp = o.clone().addScaledVector(d, h.t);
      // a wall between the muzzle and the aim point stops the bullet
      const bx = hp.x - mz.x, bz = hp.z - mz.z, bl = Math.hypot(bx, bz);
      if (bl > 0.5) {
        const wt = G.world.rayWalls(mz.x, mz.z, bx / bl, bz / bl, bl);
        if (wt < bl - 0.3) { const f = wt / bl; hp.set(mz.x + bx * f, mz.y + (hp.y - mz.y) * f, mz.z + bz * f); h.kind = 'wall'; }
      }
      this.tracer(mz, hp);
      if (h.kind === 'ped') {
        hitAny = true;
        if (h.p.officer) shotCop = true;
        G.peds.shot(h.p, W.dmg, d.x, d.z);
      } else if (h.kind === 'veh') {
        hitAny = true;
        h.v.damage(W.dmg * 4, null);
        h.v.lastHitBy = { driver: 'player' };
        if (h.v.police && h.v.driver === 'ai') shotCop = true;
        if (h.v.ai && h.v.ai.shock !== undefined) h.v.ai.shock = 2;
        G.fx.sparks(hp.x, hp.y, hp.z, 6);
      } else if (h.kind !== 'none') {
        G.fx.sparks(hp.x, hp.y, hp.z, 3);
        if (h.kind === 'ground') G.fx.dust(hp.x, hp.z, 0.4);
      }
    }
    // muzzle flash, sound, recoil, panic and police reaction
    this.flash.position.copy(mz); this.flash.intensity = 40; this.flashT = 0.06;
    G.fx.fireP.spawn(mz.x, mz.y, mz.z, fwd.x * 2, fwd.y * 2, fwd.z * 2, 0.06, 0.35, 0.1, 1, 0.8, 0.4, 1, 1, 0);
    if (G.audio) G.audio.gunshot(W.snd);
    G.cam.pitch -= this.cur === 'shotgun' ? 0.035 : this.cur === 'rifle' ? 0.008 : 0.015;
    G.cam.shake(this.cur === 'shotgun' ? 0.25 : 0.06);
    G.peds.panic(pl.x, pl.z, 45, null);
    if (G.police) G.police.crime(shotCop ? 'shootcop' : 'shoot', pl.x, pl.z);
    void hitAny;
    if (this.ammo[this.cur] <= 0) { G.hud.toast('Патроны кончились', 1.5); this.cycle(1); }
  }

  tracer(a, b) {
    const g = new THREE.BufferGeometry().setFromPoints([a.clone(), b.clone()]);
    const l = new THREE.Line(g, this.tracerMat.clone());
    G.scene.add(l);
    this.tracers.push({ l, t: 0.07 });
  }

  // a police officer fires at the player
  npcShot(o, target) {
    const from = new THREE.Vector3(o.x + Math.sin(o.h) * 0.4, 1.35, o.z + Math.cos(o.h) * 0.4);
    const d = Math.hypot(target.x - o.x, target.z - o.z);
    const v = target.vehicle;
    const p = clamp(0.5 - d / 70, 0.1, 0.45) * (v ? 0.65 : 1) * (target.speed > 5 ? 0.7 : 1);
    const hit = rng.next() < p;
    const miss = hit ? 0 : 1.5 + rng.next() * 2;
    const to = new THREE.Vector3(target.x + (rng.next() - 0.5) * miss, (v ? 1.0 : target.y + 1.2) + (rng.next() - 0.5) * miss * 0.5, target.z + (rng.next() - 0.5) * miss);
    this.tracer(from, to);
    if (G.audio) G.audio.gunshot('pistol', o.x, o.z);
    if (hit) { if (v) v.damage(40, null); else target.hurt(7 + rng.next() * 4, 'shot'); }
    else G.fx.sparks(to.x, Math.max(0.1, to.y), to.z, 2);
  }

  update(dt, input) {
    const pl = G.player;
    if (this.cool > 0) this.cool -= dt;
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) { this.flash.intensity = 0; this.flash.position.y = -100; } }
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.t -= dt;
      t.l.material.opacity = Math.max(0, t.t / 0.07);
      if (t.t <= 0) { t.l.removeFromParent(); t.l.geometry.dispose(); t.l.material.dispose(); this.tracers.splice(i, 1); }
    }
    // pickups
    for (const k of this.pickups) {
      if (k.t > 0) { k.t -= dt; k.g.visible = k.t <= 0; continue; }
      const d = Math.hypot(pl.x - k.x, pl.z - k.z);
      k.g.visible = d < 250;
      if (d < 120) k.holder.rotation.y += dt * 2;
      if (d < (pl.vehicle ? 3 : 1.6)) {
        if (k.id === 'health') {
          if (pl.health >= 100) continue;
          pl.health = 100; G.hud.toast('Аптечка: здоровье восстановлено', 2);
        } else {
          const amt = { bat: 0, pistol: 36, shotgun: 16, rifle: 90 }[k.id];
          this.give(k.id, amt);
          G.hud.big(WEAPONS[k.id].name.toUpperCase(), amt ? '+' + amt + ' патронов' : '', 1.8, 'pass');
        }
        if (G.audio) G.audio.pickup();
        k.t = 150; k.g.visible = false;
      }
    }
    const ctl = G.state === 'play' && !G.game.frozen;
    if (pl.vehicle || !ctl || pl.down > 0 || pl.swimming) {
      this.aiming = false;
      if (this.model) this.model.visible = !pl.vehicle;
      return;
    }
    if (this.model) this.model.visible = true;
    for (let i = 0; i < KEYS.length; i++) if (input.hit(KEYS[i])) this.select(ORDER[i]);
    if (input.wheel) this.cycle(input.wheel > 0 ? 1 : -1);
    if (input.padHit(5)) this.cycle(1);
    if (input.padHit(4)) this.cycle(-1);
    const W = WEAPONS[this.cur];
    if (!W.dmg) { this.aiming = false; return; }
    const trig = W.auto ? input.mouse(0) || input.padVal(7) > 0.5 : input.click(0) || (input.padVal(7) > 0.5 && !this.padHeld);
    this.padHeld = input.padVal(7) > 0.5;
    this.aiming = input.mouse(2) || input.mouse(0) || input.padVal(6) > 0.5 || this.cool > 0;
    if (trig && this.cool <= 0) {
      if (this.ammo[this.cur] > 0) this.fire();
      else { if (G.audio) G.audio.dryFire(); this.cool = 0.3; }
    }
  }

  blips() { return this.pickups.filter((k) => k.t <= 0).map((k) => ({ x: k.x, z: k.z, kind: k.id === 'health' ? 'health' : 'weapon' })); }
  hudText() { const W = WEAPONS[this.cur]; return W.dmg ? W.name.toUpperCase() + '  ' + this.ammo[this.cur] : W.name.toUpperCase(); }
}
