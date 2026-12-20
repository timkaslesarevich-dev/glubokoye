// Pedestrians: walk along footways and sidewalks, chat, dodge cars, get knocked down (non-lethal), flee or fight back.
import { G } from './game.js';
import { makeHuman, randomLook, animateHuman, disposeHuman } from './humans.js';
import { RNG, rng, clamp, dampAngle, Grid, angleDiff } from './util.js';
import { LINES, phrase } from './pedtalk.js';
import { SPEECH_CATS } from './voice.js';

const tmp = { x: 0, z: 0, nx: 0, nz: 0, depth: 0, hit: false };

// the phrase bank lives in pedtalk.js; LINES (the original lines) stays exported from here for missions.js
export { LINES };

class Ped {
  constructor(kind, x, z, path, seg, dir) {
    this.kind = kind;
    this.human = makeHuman(randomLook(rng, kind));
    G.scene.add(this.human.root);
    this.x = x; this.z = z; this.y = 0; this.h = 0;
    this.vx = 0; this.vz = 0;
    this.path = path; this.seg = seg; this.dir = dir;
    this.walkSpeed = kind === 'granny' ? 0.8 + rng.next() * 0.3 : 1.15 + rng.next() * 0.45;
    this.state = 'walk';
    this.t = 0; this.hp = 100;
    this.talkT = 6 + rng.next() * 20;
    this.bubble = null;
    this.punchCd = 0;
    this.fx = 0; this.fz = 0;
    this.id = Math.random();
  }
  // speak a line: `cat` is the speech category of voice.js (radius, priority, pacing), `emo` the emotion.
  // Chatter and greetings show their bubble only when actually uttered; reactions always show it.
  say(text, time = 2.6, cat = 'react', emo = 'calm') {
    const uttered = G.voice ? G.voice.ped(this, text, cat, emo) : true;
    if (uttered || (cat !== 'ambient' && cat !== 'greet')) this.bubble = { text, t: Math.max(time, G.voice ? G.voice.estimate(text) + 0.3 : 0) };
    return uttered;
  }
  // say a line of phrase-bank category `bank` (no repeats, fits the speaker and the moment)
  bark(bank, cat = 'react', time = 2.2) { const ph = phrase(bank, this); return ph ? this.say(ph.text, time, cat, ph.emo) : false; }
  dispose() { disposeHuman(this.human); }
}

export class Peds {
  constructor() {
    this.list = [];
    this.paths = [];
    for (const w of G.data.walks) if (w.length >= 4) this.paths.push(w);
    // sidewalks along urban streets (offset to the right of the lane)
    for (const l of G.data.lanes) {
      if (l.s < 9 || l.p.length < 4) continue;
      const p = l.p, n = p.length >> 1;
      let cur = [];
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
        let dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1];
        const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
        // right of direction (dx,dz) is (-dz, dx)
        const x = p[i * 2] - dz * 4.6, z = p[i * 2 + 1] + dx * 4.6;
        if (G.world.insideBuilding(x, z)) { if (cur.length >= 4) this.paths.push(cur); cur = []; continue; }
        cur.push(x, z);
      }
      if (cur.length >= 4) this.paths.push(cur);
    }
    this.grid = new Grid(60);
    this.paths.forEach((p, pi) => { for (let i = 0; i < p.length; i += 2) this.grid.add(p[i], p[i + 1], p[i], p[i + 1], pi * 100000 + (i >> 1)); });
    this.timer = 0;
    this.rng = new RNG(5);
  }

  spawnAt(kind, x, z) {
    // attach to the nearest path point
    let best = null, bd = 40;
    this.grid.query(x, z, 40, (id) => {
      const pi = Math.floor(id / 100000), k = id % 100000;
      const p = this.paths[pi];
      const d = Math.hypot(p[k * 2] - x, p[k * 2 + 1] - z);
      if (d < bd) { bd = d; best = [pi, k]; }
    });
    const path = best ? this.paths[best[0]] : [x, z, x + 1, z];
    const seg = best ? Math.min(best[1], (path.length >> 1) - 2) : 0;
    const p = new Ped(kind, x, z, path, Math.max(0, seg), rng.chance(0.5) ? 1 : -1);
    this.list.push(p);
    return p;
  }

  trySpawn() {
    const pl = G.player;
    const cand = [];
    this.grid.query(pl.x, pl.z, 120, (id) => cand.push(id));
    if (!cand.length) return;
    for (let a = 0; a < 8; a++) {
      const id = cand[Math.floor(rng.next() * cand.length)];
      const pi = Math.floor(id / 100000), k = id % 100000;
      const path = this.paths[pi];
      const x = path[k * 2], z = path[k * 2 + 1];
      const d = Math.hypot(x - pl.x, z - pl.z);
      if (d < 35 || d > 120) continue;
      const cam = G.camera;
      const vx = x - cam.position.x, vz = z - cam.position.z;
      const fwd = G._camFwd;
      const dot = (vx * fwd.x + vz * fwd.z) / (Math.hypot(vx, vz) || 1);
      if (dot > 0.55 && d < 75) continue;
      if (G.world.insideBuilding(x, z) || G.world.waterDepth(x, z) > 0) continue;
      const r = rng.next();
      const kind = r < 0.44 ? 'man' : r < 0.84 ? 'woman' : 'granny';
      const p = new Ped(kind, x, z, path, Math.min(k, (path.length >> 1) - 2), rng.chance(0.5) ? 1 : -1);
      p.h = rng.next() * 6.28;
      this.list.push(p);
      return;
    }
  }

  remove(p) {
    const i = this.list.indexOf(p);
    if (i >= 0) this.list.splice(i, 1);
    p.dispose();
    if (G.hud) G.hud.dropBubble(p);
  }

  // ---------------------------------------------------------------- events
  knock(p, dx, dz, power, by) {
    if (p.state === 'down' || p.state === 'passenger') return;
    p.state = 'down';
    p.t = 2.5 + power * 0.25 + rng.next() * 2;
    p.vx = dx * power * 0.55; p.vz = dz * power * 0.55;
    p.hp -= power * 7;
    if (p.hp <= 0) { p.t += 6; p.hp = 30; }
    p.h = Math.atan2(-dx, -dz);
    if (rng.chance(0.6)) p.bark('hit', 'shout', 2);
    if (G.audio) G.audio.thud(Math.min(1, power / 12), p.x, p.z);
    if (G.fx) G.fx.hitStars(p.x, 1.2, p.z);
    G.stats.knocked++;
    this.panic(p.x, p.z, 18, p);
    if (by === 'player' && G.police) G.police.crime(p.officer ? 'hitcop' : 'hitped', p.x, p.z);
  }
  panic(x, z, r, except) {
    for (const q of this.list) {
      if (q === except || q.officer || q.state === 'down' || q.state === 'fight' || q.state === 'passenger' || q.script) continue;
      if (Math.hypot(q.x - x, q.z - z) < r) { q.state = 'flee'; q.t = 6 + rng.next() * 4; q.fx = x; q.fz = z; if (rng.chance(0.25)) q.bark('panic', 'shout', 1.8); }
    }
  }
  shot(p, dmg, dx, dz) {
    if (p.state === 'passenger') return;
    p.hp -= dmg;
    if (G.fx) G.fx.hitStars(p.x, 1.3, p.z);
    if (p.hp <= 0 || p.state === 'down') {
      const was = p.state === 'down';
      if (!was) this.knock(p, dx, dz, 5, null);
      p.state = 'down'; p.t = 18 + rng.next() * 10; p.hp = 40; p.afterDown = 'flee';
    } else {
      p.vx += dx * 2; p.vz += dz * 2;
      p.bark('shot', 'shout', 2);
      if (!p.officer) { p.state = 'flee'; p.t = 10; p.fx = G.player.x; p.fz = G.player.z; }
    }
    this.panic(p.x, p.z, 40, p);
  }
  playerPunch(x, z, h, power = 1) {
    const fx = Math.sin(h), fz = Math.cos(h);
    let best = null, bd = 1.6;
    for (const p of this.list) {
      if (p.state === 'passenger') continue;
      const dx = p.x - x, dz = p.z - z;
      const d = Math.hypot(dx, dz);
      if (d < bd && (dx * fx + dz * fz) / (d || 1) > 0.35) { bd = d; best = p; }
    }
    if (!best) return false;
    const p = best;
    if (G.audio) G.audio.punch();
    if (G.fx) G.fx.hitStars(p.x, 1.5, p.z);
    p.hp -= 34 * power;
    if (G.police) G.police.crime(p.officer ? 'hitcop' : 'punch', p.x, p.z);
    if (power > 1 || p.hp <= 40 || p.state === 'down' || rng.chance(0.3)) { this.knock(p, fx, fz, 3 * power, null); }
    else {
      p.vx += fx * 2.5; p.vz += fz * 2.5;
      if (!p.officer && p.kind === 'man' && rng.chance(0.55)) { p.state = 'fight'; p.t = 12; p.bark('fight', 'shout', 2); }
      else {
        p.bark('punched', 'react', 2);
        if (!p.officer) { p.state = 'flee'; p.t = 8; p.fx = x; p.fz = z; }
      }
    }
    this.panic(p.x, p.z, 12, p);
    return true;
  }
  ejectDriver(v, by) {
    const door = v.doorPos(1);
    const r = rng.next();
    const p = this.spawnAt(r < 0.55 ? 'man' : r < 0.9 ? 'woman' : 'granny', door.x, door.z);
    p.x = door.x; p.z = door.z;
    p.state = 'down'; p.t = 1.1;
    p.h = v.h + Math.PI / 2;
    p.bark('jacked', 'shout', 3);
    p.afterDown = p.kind === 'man' && rng.chance(0.4) ? 'fight' : 'flee';
    p.fx = v.x; p.fz = v.z;
    return p;
  }
  honk(v) {
    const sh = Math.sin(v.h), ch = Math.cos(v.h);
    for (const p of this.list) {
      const dx = p.x - v.x, dz = p.z - v.z;
      const f = dx * sh + dz * ch, r = -dx * ch + dz * sh;
      if (f > 0 && f < 14 && Math.abs(r) < 3 && p.state === 'walk') {
        p.state = 'dodge'; p.t = 0.7; p.dodgeDir = r > 0 ? 1 : -1; p.dsh = sh; p.dch = ch;
        if (rng.chance(0.5)) p.bark('honk', 'react', 2);
      }
    }
  }
  explosion(x, z) {
    for (const p of this.list) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < 9) { const k = (9 - d) / 9; this.knock(p, (p.x - x) / (d || 1), (p.z - z) / (d || 1), 6 + k * 8, null); }
    }
    this.panic(x, z, 45, null);
  }

  // ---------------------------------------------------------------- update
  update(dt) {
    const pl = G.player;
    this.timer -= dt;
    const want = Math.round(G.settings.peds * (G.night > 0.6 ? 0.45 : 1) * (G.rain > 0.5 ? 0.6 : 1));
    if (this.timer <= 0) {
      this.timer = 0.2;
      const ambient = this.list.filter((p) => !p.officer && !p.script).length;
      if (ambient < want) this.trySpawn();
      for (let i = this.list.length - 1; i >= 0; i--) {
        const p = this.list[i];
        if (p.officer || p.script) continue;
        const d = Math.hypot(p.x - pl.x, p.z - pl.z);
        if (d > 150 || (ambient > want + 4 && d > 90)) this.remove(p);
      }
    }
    const W = G.world;
    const talkative = G.state === 'play' && !pl.vehicle;
    this.crashCheck(pl);
    for (const p of this.list) {
      if (p.state === 'passenger') { p.human.root.visible = false; continue; }
      p.human.root.visible = true;
      let speed = 0, mode = 'idle';
      let tx = 0, tz = 0;
      if (p.bubble) { p.bubble.t -= dt; if (p.bubble.t <= 0) p.bubble = null; }
      // chatter and greetings near the player, reactions to what the player does on foot
      if (p.state === 'walk' || p.state === 'idle') {
        p.talkT -= dt;
        if (p.talkT < 0) { p.talkT = 6 + rng.next() * 14; this.chatter(p, pl); }
        if (talkative) this.notice(p, pl);
      }
      switch (p.state) {
        case 'walk': {
          const path = p.path, n = path.length >> 1;
          let ni = p.seg + (p.dir > 0 ? 1 : 0);
          ni = clamp(ni, 0, n - 1);
          const gx = path[ni * 2], gz = path[ni * 2 + 1];
          const dx = gx - p.x, dz = gz - p.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.8) {
            p.seg += p.dir;
            if (p.seg >= n - 1) { p.seg = n - 2; p.dir = -1; }
            if (p.seg < 0) { p.seg = 0; p.dir = 1; }
          }
          tx = dx / (d || 1); tz = dz / (d || 1);
          speed = p.walkSpeed; mode = 'walk';
          if (rng.next() < dt * 0.025) { p.state = 'idle'; p.t = 2 + rng.next() * 5; }
          break;
        }
        case 'idle':
          p.t -= dt;
          if (p.t <= 0) p.state = 'walk';
          if (rng.next() < dt * 0.1) p.human.wave = 1.2;
          break;
        case 'dodge':
          p.t -= dt;
          tx = -p.dch * p.dodgeDir; tz = p.dsh * p.dodgeDir;
          speed = 4.5; mode = 'run';
          if (p.t <= 0) p.state = 'walk';
          break;
        case 'flee': {
          p.t -= dt;
          let dx = p.x - p.fx, dz = p.z - p.fz;
          const d = Math.hypot(dx, dz) || 1;
          tx = dx / d; tz = dz / d;
          speed = p.kind === 'granny' ? 2.8 : 5.2; mode = 'run';
          if (p.t <= 0) { p.state = 'walk'; this.reattach(p); }
          break;
        }
        case 'fight': {
          p.t -= dt;
          const dx = pl.x - p.x, dz = pl.z - p.z;
          const d = Math.hypot(dx, dz) || 1;
          if (pl.vehicle || d > 28 || p.t <= 0) { p.state = 'flee'; p.t = 5; p.fx = pl.x; p.fz = pl.z; break; }
          tx = dx / d; tz = dz / d;
          if (d > 1.05) { speed = 5.0; mode = 'run'; }
          else {
            p.h = Math.atan2(dx, dz);
            p.punchCd -= dt;
            if (p.punchCd <= 0) { p.punchCd = 0.85 + rng.next() * 0.4; p.human.punch = 0.3; setTimeout(() => { if (Math.hypot(pl.x - p.x, pl.z - p.z) < 1.5 && !pl.vehicle) { pl.hurt(6 + rng.next() * 4, 'punch'); if (G.audio) G.audio.punch(); } }, 120); }
          }
          break;
        }
        case 'down':
          p.t -= dt;
          mode = 'down';
          p.vx *= Math.exp(-dt * 3); p.vz *= Math.exp(-dt * 3);
          if (p.t <= 0) {
            const nxt = p.afterDown || (rng.chance(0.75) ? 'flee' : 'walk');
            p.afterDown = null;
            p.state = nxt; p.t = nxt === 'fight' ? 12 : 7;
            if (nxt === 'flee') { p.fx = pl.x; p.fz = pl.z; }
            if (nxt === 'walk') this.reattach(p);
          }
          break;
        case 'officer': case 'script':
          tx = p.tx || 0; tz = p.tz || 0; speed = p.tspeed || 0; mode = speed > 3 ? 'run' : speed > 0.1 ? 'walk' : 'idle';
          if (p.tface !== undefined && speed < 0.1) p.h = dampAngle(p.h, p.tface, 6, dt);
          if (p.downT > 0) { p.downT -= dt; mode = 'down'; speed = 0; }
          break;
      }
      if (p.state !== 'down') {
        const k = Math.min(1, dt * 8);
        p.vx += (tx * speed - p.vx) * k;
        p.vz += (tz * speed - p.vz) * k;
        if (speed > 0.1) p.h = dampAngle(p.h, Math.atan2(tx, tz), 8, dt);
      }
      p.x += p.vx * dt; p.z += p.vz * dt;
      W.collideCircle(p.x, p.z, 0.3, tmp);
      if (tmp.hit) {
        p.x += tmp.x; p.z += tmp.z;
        if (p.state === 'walk') { p.blockT = (p.blockT || 0) + dt; if (p.blockT > 1.5) { p.dir = -p.dir; p.seg = clamp(p.seg + p.dir, 0, (p.path.length >> 1) - 2); p.blockT = 0; } }
      }
      if (G.parked) G.parked.pushCircle(p, 0.3);
      // cars
      for (const v of G.vehicles) {
        const dx0 = p.x - v.x, dz0 = p.z - v.z;
        if (dx0 * dx0 + dz0 * dz0 > (v.bound + 1.5) * (v.bound + 1.5)) continue;
        const sh = Math.sin(v.h), ch = Math.cos(v.h);
        const spd = v.speed;
        // dodge cars heading at us
        if (spd > 4 && p.state === 'walk') {
          const f = dx0 * sh + dz0 * ch, r = -dx0 * ch + dz0 * sh;
          if (f > 0 && f < 4 + spd * 0.5 && Math.abs(r) < v.spec.W / 2 + 0.8 && rng.chance(0.85)) { p.state = 'dodge'; p.t = 0.6; p.dodgeDir = r > 0 ? 1 : -1; p.dsh = sh; p.dch = ch; if (rng.chance(0.4)) p.bark('dodge', 'react', 1.6); }
        }
        if (p.y > v.y + 1.5) continue;
        for (const off of v.circles) {
          const cx = v.x + sh * off, cz = v.z + ch * off;
          let dx = p.x - cx, dz = p.z - cz;
          const d = Math.hypot(dx, dz);
          const rr = 0.3 + v.rc;
          if (d < rr && d > 1e-4) {
            dx /= d; dz /= d;
            const rel = (v.vx - p.vx) * dx + (v.vz - p.vz) * dz;
            if (rel > 2.6 && p.state !== 'down') {
              this.knock(p, dx * 0.4 + v.vx / (spd || 1) * 0.6, dz * 0.4 + v.vz / (spd || 1) * 0.6, rel, v.driver === 'player' ? 'player' : null);
              v.vx *= 0.97; v.vz *= 0.97;
            }
            p.x += dx * (rr - d); p.z += dz * (rr - d);
          }
        }
      }
      // player body
      if (!pl.vehicle) {
        const dx = p.x - pl.x, dz = p.z - pl.z, d = Math.hypot(dx, dz);
        if (d < 0.62 && d > 1e-4) {
          p.x += (dx / d) * (0.62 - d) * 0.5; p.z += (dz / d) * (0.62 - d) * 0.5;
          // shouldered aside by the player walking/running into them
          const push = (pl.vx * dx + pl.vz * dz) / d;
          if (push > 1.6 && (p.state === 'walk' || p.state === 'idle') && G.now - (p.bumpAt ?? -99) > 4) { p.bumpAt = G.now; if (rng.chance(0.7)) p.bark('bumped', 'react', 2); }
        }
      }
      p.y = Math.max(0, W.groundHeight(p.x, p.z));
      animateHuman(p.human, dt, Math.hypot(p.vx, p.vz), mode, G.now);
      const root = p.human.root;
      root.position.set(p.x, p.y, p.z);
      root.rotation.y = p.h;
    }
  }

  // ---------------------------------------------------------------- speech triggers
  // a passer-by near the player on foot greets them or says something about life; voice.js keeps the pacing
  // (global gaps, per-person cooldowns), so only some of these timers end in a line
  chatter(p, pl) {
    if (G.state !== 'play' || pl.vehicle || !G.voice || p.officer || p.script) return;
    const d = Math.hypot(p.x - pl.x, p.z - pl.z);
    if (d > SPEECH_CATS.ambient.foot) return;
    const facing = Math.abs(angleDiff(p.h, Math.atan2(pl.x - p.x, pl.z - p.z))) < 1.2;
    if (d < SPEECH_CATS.greet.foot - 1 && facing && G.voice.ready(p, 'greet')) {
      if (p.bark('greet', 'greet', 2.4)) { p.human.wave = 1.2; return; }
    }
    if (G.voice.ready(p, 'ambient')) p.bark('ambient', 'ambient', 3.2);
  }
  // reactions to the player on foot nearby: a gun in hand, sprinting past
  notice(p, pl) {
    if (p.officer || p.script) return;
    const dx = p.x - pl.x, dz = p.z - pl.z, d = Math.hypot(dx, dz);
    if (d > 9) return;
    const now = G.now, Wp = G.weapons;
    if (Wp && Wp.armed && now - (p.gunAt ?? -99) > 20) {
      const look = (dx * Math.sin(pl.h) + dz * Math.cos(pl.h)) / (d || 1);
      if (look > 0.8 || (Wp.aiming && d < 6)) {
        p.gunAt = now;
        p.bark('weapon', 'react', 2.4);
        if (rng.chance(p.kind === 'granny' ? 0.4 : 0.6)) { p.state = 'flee'; p.t = 5 + rng.next() * 3; p.fx = pl.x; p.fz = pl.z; }
        return;
      }
    }
    if (d < 2.6 && Math.hypot(pl.vx, pl.vz) > 5.5 && now - (p.runAt ?? -99) > 12) { p.runAt = now; if (rng.chance(0.45)) p.bark('sprint', 'react', 1.8); }
  }
  // the player's car stopped abruptly (hit something): people around comment
  crashCheck(pl) {
    const v = pl.vehicle;
    if (!v) { this.crashV = null; return; }
    const sp = v.speed;
    if (this.crashV === v && this.crashSp > 6 && this.crashSp - sp > 3.5 && G.now - (this.crashAt ?? -99) > 4 && G.state === 'play') {
      this.crashAt = G.now;
      const near = this.list.filter((p) => (p.state === 'walk' || p.state === 'idle') && !p.officer && !p.script && Math.hypot(p.x - v.x, p.z - v.z) < 22);
      near.sort((a, b) => Math.hypot(a.x - v.x, a.z - v.z) - Math.hypot(b.x - v.x, b.z - v.z));
      // the nearest one or two stop, turn to look and comment
      for (let i = 0; i < Math.min(2, near.length); i++) {
        if (i > 0 && !rng.chance(0.5)) break;
        const q = near[i];
        q.state = 'idle'; q.t = 2 + rng.next() * 2; q.h = Math.atan2(v.x - q.x, v.z - q.z);
        q.bark('crash', 'react', 2.4);
      }
    }
    this.crashV = v; this.crashSp = sp;
  }

  reattach(p) {
    let best = null, bd = 60;
    this.grid.query(p.x, p.z, 60, (id) => {
      const pi = Math.floor(id / 100000), k = id % 100000;
      const path = this.paths[pi];
      const d = Math.hypot(path[k * 2] - p.x, path[k * 2 + 1] - p.z);
      if (d < bd) { bd = d; best = [pi, k]; }
    });
    if (best) { p.path = this.paths[best[0]]; p.seg = clamp(best[1], 0, (p.path.length >> 1) - 2); p.dir = rng.chance(0.5) ? 1 : -1; }
  }

  clear() {
    for (const p of this.list.slice()) if (!p.officer && !p.script) this.remove(p);
  }
}

export { Ped };
