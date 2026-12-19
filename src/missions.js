// Missions (generator scripts), markers, cherries to collect, unique stunt jumps, rewards and progress.
import * as THREE from 'three';
import { G } from './game.js';
import { Vehicle } from './vehicle.js';
import { PathTracker } from './gps.js';
import { clamp, rng, angleDiff, fmtMoney, fmtTime } from './util.js';
import { LINES } from './peds.js';

// ------------------------------------------------------------------ markers
let GRAD = null;
function gradTex() {
  if (GRAD) return GRAD;
  const cv = document.createElement('canvas'); cv.width = 4; cv.height = 128;
  const c = cv.getContext('2d');
  const g = c.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.7, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0.9)');
  c.fillStyle = g; c.fillRect(0, 0, 4, 128);
  GRAD = new THREE.CanvasTexture(cv);
  return GRAD;
}
function iconTex(text, color) {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
  const c = cv.getContext('2d');
  c.fillStyle = color; c.beginPath(); c.arc(64, 64, 54, 0, Math.PI * 2); c.fill();
  c.lineWidth = 8; c.strokeStyle = '#ffffff'; c.stroke();
  c.fillStyle = '#ffffff'; c.font = 'bold 64px GGCond, GGFont, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, 64, 68);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Marker {
  constructor(x, z, r, color, icon, h = 2.2) {
    this.x = x; this.z = z; this.r = r;
    this.group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ map: gradTex(), color, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 32, 1, true), mat);
    cyl.position.y = h / 2;
    cyl.renderOrder = 7;
    this.group.add(cyl);
    const ring = new THREE.Mesh(new THREE.RingGeometry(r * 0.82, r, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
    ring.position.y = 0.08;
    this.group.add(ring);
    if (icon) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: iconTex(icon, '#' + new THREE.Color(color).getHexString()), depthTest: false, transparent: true }));
      sp.scale.set(1.6, 1.6, 1);
      sp.position.y = h + 1.4;
      sp.renderOrder = 9;
      this.group.add(sp);
      this.icon = sp;
    }
    this.group.position.set(x, Math.max(0, G.world.groundHeight(x, z)), z);
    G.scene.add(this.group);
    this.mat = mat;
  }
  update(t) { if (this.icon) this.icon.position.y = 3.6 + Math.sin(t * 2.5) * 0.25; this.mat.opacity = 0.75 + Math.sin(t * 4) * 0.2; }
  remove() {
    this.group.removeFromParent();
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map && o.material.map !== GRAD) o.material.map.dispose(); o.material.dispose(); } });
  }
  near(x, z, extra = 0) { return Math.hypot(x - this.x, z - this.z) < this.r + extra; }
}

const ARROW_GEO = new THREE.ConeGeometry(0.45, 0.9, 4).rotateX(Math.PI);
const ARROW_MAT = new THREE.MeshBasicMaterial({ color: 0x3fa9ff, transparent: true, opacity: 0.9, depthTest: false });

// ------------------------------------------------------------------ racer AI
class RacerDriver {
  constructor(v, tracker, skill) { this.v = v; this.t = tracker; this.skill = skill; this.stuck = 0; this.rev = 0; this.finished = false; this.go = false; }
  control(dt) {
    const v = this.v;
    if (!this.go || this.finished || v.dead) { v.inThrottle = 0; v.inHandbrake = 1; v.inSteer = 0; return; }
    const tr = this.t;
    tr.update(v.x, v.z);
    const sh = Math.sin(v.h), ch = Math.cos(v.h);
    const spd = Math.abs(v.fwdSpeed);
    const ld = clamp(5 + spd * 0.55, 6, 26);
    const p = tr.at(tr.d + ld, {});
    const rx = v.x - sh * v.b, rz = v.z - ch * v.b;
    const ax = p.x - rx, az = p.z - rz;
    const lf = ax * sh + az * ch, lr = -ax * ch + az * sh;
    const alpha = Math.atan2(-lr, lf);
    const delta = Math.atan2(2 * (v.a + v.b) * Math.sin(alpha), Math.max(4, Math.hypot(ax, az)));
    const lim = v.spec.steer / (1 + spd * 0.048);
    let steer = clamp(delta / lim, -1, 1);
    let want = v.vmax * this.skill * (this.boost || 1);
    for (const look of [14, 28, 45]) {
      const q = tr.at(tr.d + look + spd * 0.5, {});
      const turn = Math.abs(angleDiff(v.h, Math.atan2(q.dx, q.dz)));
      if (turn > 0.1) want = Math.min(want, Math.sqrt((8.5 * (look + spd * 0.5)) / turn));
    }
    if (spd < 1 && want > 3) this.stuck += dt; else this.stuck = Math.max(0, this.stuck - dt);
    if (this.stuck > 2) { this.rev = 1.2; this.stuck = 0; }
    if (this.rev > 0) { this.rev -= dt; v.inThrottle = -0.8; v.inSteer = -steer; v.inHandbrake = 0; return; }
    if (tr.off > 10) { want = Math.min(want, 12); }
    const err = want - v.fwdSpeed;
    v.inThrottle = clamp(err * 0.5, -1, 1);
    v.inSteer = steer; v.inHandbrake = 0; v.inBrake = 0;
    if (tr.remaining < 4) this.finished = true;
  }
}

// ------------------------------------------------------------------ helpers
const LM = (id) => G.data.landmarks.find((l) => l.id === id);
function carSpot(id) { const l = LM(id); return { x: l.car[0], z: l.car[1], h: l.car[2] }; }
function footSpot(id) { const l = LM(id); return { x: l.spawn[0], z: l.spawn[1], h: l.spawn[2] }; }
function placeOnRoad(x, z, fx = 0, fz = 0) {
  const n = G.graph.nearest(x, z, 80, fx, fz);
  if (!n) return { x, z, h: 0 };
  const p = G.graph.at(n.lane, n.d, {});
  return { x: p.x, z: p.z, h: Math.atan2(p.dx, p.dz) };
}

function freeSpot(p) {
  const W = G.world;
  const tmp = { x: 0, z: 0, nx: 0, nz: 0, depth: 0, hit: false };
  for (let r = 0; r < 30; r += 1.5) {
    for (let a = 0; a < 12; a++) {
      const x = p.x + Math.cos(a * 0.5236) * r, z = p.z + Math.sin(a * 0.5236) * r;
      if (W.insideBuilding(x, z) || W.waterDepth(x, z) > 0) continue;
      W.collideCircle(x, z, 1.4, tmp);
      if (!tmp.hit) return { x, z, h: p.h || 0 };
      if (r === 0) break;
    }
  }
  return p;
}

// ------------------------------------------------------------------ mission scripts
// Each run(M) is a generator; yield M.until(fn) / M.wait(s) suspends it.
const MISSIONS = [
  {
    id: 'cherry', title: 'Вишнёвый рейс', who: 'Бабуля Зося', reward: 600, at: () => footSpot('cherry'),
    brief: 'Фестиваль вишни на носу! Забери ящики в саду и аккуратно довези до рынка.',
    *run(M) {
      const c = carSpot('cherry');
      const van = M.vehicle('buhanka', c.x, c.z, c.h, { color: '#59664a' });
      M.say('Бабуля Зося: Унучак, выручай! Вишню надо с сада на рынок перевезти, а мой дед опять на рыбалке.', 5);
      M.objective('Садитесь в «Буханку»');
      M.target(van);
      M.failIf(() => van.exploded || van.drowned, 'Машина уничтожена');
      yield M.until(() => G.player.vehicle === van);
      const o = G.wd.places.orchard[2] || G.wd.places.orchard[0];
      const orch = placeOnRoad(o[1], o[2]);
      M.objective('Езжайте в сад за вишней');
      M.target(orch, 6);
      yield M.until(() => M.inZone(orch, 7, van, 3));
      M.objective('Погрузка…');
      G.player.vehicle.inHandbrake = 1;
      M.freeze(true);
      yield M.wait(2.5);
      M.freeze(false);
      M.say('Сторож сада: Ящики в кузове. Вези ласкова — вишня мяккая, як пух!', 4);
      let cargo = 100;
      const onHit = (sp) => { cargo -= sp * 2.2; };
      M.hook('impact', van, onHit);
      M.counter('cargo', () => 'ВИШНЯ ' + Math.max(0, Math.round(cargo)) + '%');
      M.timer(260, 'Время');
      const mk = G.wd.places.market[0];
      const market = placeOnRoad(mk[1], mk[2]);
      M.objective('Отвезите вишню на рынок');
      M.target(market, 6);
      M.failIf(() => cargo <= 25, 'Вишня превратилась в варенье!');
      M.failIf(() => G.player.vehicle !== van && Math.hypot(G.player.x - van.x, G.player.z - van.z) > 80, 'Вы бросили машину с вишней');
      yield M.until(() => M.inZone(market, 7, van, 2.5));
      M.stopTimer();
      M.bonus = Math.round(cargo * 3);
      M.say('Бабуля Зося: Ай, малайчына! Трымай за працу — і вішанькі на дарогу!', 4);
    },
  },
  {
    id: 'taxi', title: 'Таксі «Вішня»', who: 'Диспетчер Галя', reward: 300, at: () => footSpot('busstation'),
    brief: 'Подработка в такси: развезите пятерых пассажиров по городу.',
    *run(M) {
      const c = carSpot('busstation');
      const car = M.vehicle('taxi', c.x, c.z, c.h);
      M.say('Диспетчер Галя: Таксі «Вішня» слухае! Сядай за руль — заказы ўжо ідуць.', 4);
      M.objective('Садитесь в такси');
      M.target(car);
      M.failIf(() => car.exploded || car.drowned, 'Такси разбито');
      yield M.until(() => G.player.vehicle === car);
      const spots = G.data.landmarks.filter((l) => Math.hypot(l.car[0], l.car[1]) < 1400);
      let fares = 0, earned = 0;
      for (let k = 0; k < 5; k++) {
        // passenger waiting at a bus stop or landmark nearby
        let from = null;
        for (let a = 0; a < 20 && !from; a++) {
          const s = rng.chance(0.5) ? G.data.bus_stops[Math.floor(rng.next() * G.data.bus_stops.length)] : null;
          const cand = s ? { x: s.x, z: s.z } : (() => { const l = spots[Math.floor(rng.next() * spots.length)]; return { x: l.car[0], z: l.car[1] }; })();
          const d = Math.hypot(cand.x - G.player.x, cand.z - G.player.z);
          if (d > 150 && d < 900) from = placeOnRoad(cand.x, cand.z);
        }
        if (!from) from = placeOnRoad(G.player.x + 200, G.player.z);
        const pass = M.ped(rng.chance(0.5) ? 'woman' : rng.chance(0.5) ? 'man' : 'granny', from.x - Math.cos(from.h) * 3.5, from.z + Math.sin(from.h) * 3.5);
        pass.script = true; pass.state = 'script'; pass.tspeed = 0; pass.human.wave = 99;
        M.objective('Заберите пассажира (' + (k + 1) + '/5)');
        M.target(from, 5);
        yield M.until(() => M.inZone(from, 6, car, 2.5));
        pass.human.wave = 0;
        pass.state = 'passenger';
        if (G.audio) G.audio.door();
        const dest = spots[Math.floor(rng.next() * spots.length)];
        let to = placeOnRoad(dest.car[0], dest.car[1]);
        if (Math.hypot(to.x - from.x, to.z - from.z) < 250) { const d2 = spots[(spots.indexOf(dest) + 7) % spots.length]; to = placeOnRoad(d2.car[0], d2.car[1]); }
        const lm = dest;
        const r = G.graph.route(from.x, from.z, to.x, to.z);
        const len = r ? r.len : Math.hypot(to.x - from.x, to.z - from.z) * 1.4;
        const time = Math.round(len / 9 + 25);
        M.say('Пассажир: Мне к «' + lm.title + '». И побыстрее, пожалуйста!', 4);
        M.objective('Отвезите пассажира: ' + lm.title);
        M.target(to, 6);
        M.timer(time, 'Время');
        const talk = setTimeout(() => { if (M.active) M.say('Пассажир: ' + lm.text.split('. ').slice(0, 2).join('. ') + '.', 7); }, 6000);
        yield M.until(() => M.inZone(to, 7, car, 2.5));
        clearTimeout(talk);
        const left = M.stopTimer();
        const fare = 40 + Math.round(len / 15) + Math.round(left * 0.8);
        earned += fare; fares++;
        G.money += fare;
        pass.state = 'script'; pass.x = to.x - Math.cos(to.h) * 3; pass.z = to.z + Math.sin(to.h) * 3; pass.tspeed = 1.3; pass.tx = -Math.cos(to.h); pass.tz = Math.sin(to.h);
        M.say('Пассажир: Дзякуй! Вось вам ' + fare + ' рублёў.', 3);
        G.hud.toast('+' + fmtMoney(fare));
        if (G.audio) G.audio.coin();
        M.release(pass, 6);
      }
      M.say('Диспетчер Галя: Вось гэта змена! Заработали ' + fmtMoney(earned) + '.', 4);
    },
  },
  {
    id: 'race', title: 'Кольцо Кагального', who: 'Стрит-рейсер Тоха', reward: 800, at: () => footSpot('kagalnoe'),
    brief: 'Уличная гонка вокруг озера Кагальное. Прийти нужно первым.',
    *run(M) {
      const loop = ['kagalnoe', 'cherry', 'victory', 'su24', 'wittgenstein', 'hospital1920', 'kagalnoe'].map(carSpot);
      let pts = [];
      for (let i = 0; i < loop.length - 1; i++) {
        const a = loop[i], b = loop[i + 1];
        const r = G.graph.route(a.x, a.z, b.x, b.z, Math.sin(a.h), Math.cos(a.h));
        const seg = r ? r.pts : [a.x, a.z, b.x, b.z];
        pts = pts.length ? pts.concat(seg.slice(2)) : seg.slice();
      }
      const path = new PathTracker(pts);
      // checkpoints every ~230 m
      const cps = [];
      for (let d = 230; d < path.len - 60; d += 230) { const p = path.at(d, {}); cps.push({ x: p.x, z: p.z, d }); }
      const fin = path.at(path.len, {});
      cps.push({ x: fin.x, z: fin.z, d: path.len, finish: true });
      const s0 = path.at(0, {});
      const h0 = Math.atan2(s0.dx, s0.dz);
      const car = M.vehicle('hatch', s0.x, s0.z, h0, { color: '#d9381e' });
      M.say('Тоха: О, новенький! Круг вокруг Кагального. Кто первый — тот и король Глубокого.', 5);
      M.objective('Садитесь в машину на старте');
      M.target(car);
      M.failIf(() => car.exploded || car.drowned, 'Машина разбита');
      yield M.until(() => G.player.vehicle === car);
      // grid
      const racers = [];
      const names = ['Тоха', 'Вован', 'Лёха'];
      const types = ['hatch', 'sedan', 'kopeyka'];
      for (let i = 0; i < 3; i++) {
        const back = 9 + i * 8;
        const sp = path.at(Math.max(0, 1), {});
        const side = i % 2 ? 1 : -1;
        const x = s0.x - s0.dx * back + s0.dz * side * 0.0 - Math.cos(h0) * side * 2.2;
        const z = s0.z - s0.dz * back + Math.sin(h0) * side * 2.2;
        void sp;
        const v = M.vehicle(types[i], x, z, h0, { color: ['#f1c40f', '#1b4f72', '#141414'][i] });
        v.driver = 'ai';
        v.ai = new RacerDriver(v, new PathTracker(pts), [0.9, 0.84, 0.78][i]);
        v.racerName = names[i];
        racers.push(v);
      }
      // place the player at the front of the grid
      car.x = s0.x; car.z = s0.z; car.h = h0; car.vx = car.vz = car.w = 0;
      M.objective('Приготовьтесь…');
      M.freeze(true);
      for (const n of ['3', '2', '1']) { G.hud.big(n, '', 0.9); if (G.audio) G.audio.beep(0); yield M.wait(1); }
      G.hud.big('ПОЕХАЛИ!', '', 1); if (G.audio) G.audio.beep(1);
      M.freeze(false);
      for (const r of racers) r.ai.go = true;
      const t0 = G.now;
      let k = 0;
      let cpMarker = M.target(cps[0], 7, { checkpoint: true });
      M.counter('race', () => {
        const ck = cps[Math.min(k, cps.length - 1)];
        const pd = ck.d - Math.hypot(G.player.x - ck.x, G.player.z - ck.z);
        let pos = 1;
        for (const r of racers) if (r.ai.finished || r.ai.t.d > pd) pos++;
        M.racePos = pos;
        return 'ПОЗИЦИЯ ' + pos + '/4   КП ' + k + '/' + cps.length + '   ' + fmtTime(G.now - t0);
      });
      M.failIf(() => G.player.vehicle !== car && Math.hypot(G.player.x - car.x, G.player.z - car.z) > 60, 'Вы бросили машину');
      // rubber band
      M.every(() => {
        const ck = cps[Math.min(k, cps.length - 1)];
        const pd = ck.d - Math.hypot(G.player.x - ck.x, G.player.z - ck.z);
        for (const r of racers) { const gap = r.ai.t.d - pd; r.ai.boost = gap < -120 ? 1.18 : gap < -40 ? 1.08 : gap > 150 ? 0.88 : 1.0; }
      });
      M.objective('Проезжайте через контрольные точки');
      while (k < cps.length) {
        yield M.until(() => M.inZone(cps[k], 8, null, 99));
        if (G.audio) G.audio.beep(1);
        k++;
        if (k < cps.length) { M.clearTargets(); cpMarker = M.target(cps[k], 7, { checkpoint: true, finish: cps[k].finish }); }
      }
      void cpMarker;
      const pos = M.racePos;
      if (pos > 1) { M.fail('Вы пришли ' + pos + '-м. Тоха смеётся…'); return; }
      M.say('Тоха: Ну ты дал! Теперь ты король Кагального.', 4);
      M.bonus = Math.max(0, Math.round(400 - (G.now - t0)));
    },
  },
  {
    id: 'steal', title: 'Угон на заказ', who: 'Сеня «Гаечка»', reward: 900, at: () => ({ x: G.wd.places.market[1][1] + 6, z: G.wd.places.market[1][2] + 6, h: 0 }),
    brief: 'Клиент хочет чёрную «Волжанку». Найдите, угоните и пригоните на склад у вокзала.',
    *run(M) {
      M.say('Сеня «Гаечка»: Есть клиент на чёрную «Волжанку». Где стоит — покажу. Только тихо!', 4);
      // pick a parking spot 350..900 m away
      const P = G.data.parking;
      let spot = null;
      for (let a = 0; a < 200 && !spot; a++) {
        const i = Math.floor(rng.next() * (P.length / 3)) * 3;
        const d = Math.hypot(P[i] - G.player.x, P[i + 1] - G.player.z);
        if (d > 350 && d < 900 && !G.world.insideBuilding(P[i], P[i + 1])) spot = { x: P[i], z: P[i + 1], h: P[i + 2] };
      }
      if (!spot) spot = placeOnRoad(G.player.x + 400, G.player.z);
      const car = M.vehicle('volzhanka', spot.x, spot.z, spot.h, { color: '#141414' });
      car.inHandbrake = 1;
      M.objective('Угоните чёрную «Волжанку»');
      M.target(car);
      M.failIf(() => car.exploded || car.drowned, 'Машина уничтожена — клиент не доволен');
      yield M.until(() => G.player.vehicle === car);
      G.police.setWanted(Math.max(G.police.wanted, 2), 'alarm');
      if (G.audio) G.audio.alarm();
      M.say('Сеня: Сигнализация?! Ну ты даёшь… Отрывайся от милиции и гони на склад!', 4);
      const st = LM('station');
      const dest = placeOnRoad(st.car[0], st.car[1]);
      M.objective('Пригоните машину на склад у вокзала');
      M.target(dest, 6);
      M.counter('car', () => 'СОСТОЯНИЕ ' + Math.max(0, Math.round((car.hp / car.maxHp) * 100)) + '%');
      M.failIf(() => car.hp < car.maxHp * 0.3, 'Машина слишком побита — клиент отказался');
      for (;;) {
        yield M.until(() => M.inZone(dest, 7, car, 3));
        if (G.police.wanted === 0) break;
        G.hud.hint('Сначала оторвитесь от милиции!', 3);
        yield M.until(() => !M.inZone(dest, 12, car, 99) || G.police.wanted === 0);
      }
      M.bonus = Math.round((car.hp / car.maxHp) * 300);
      M.say('Сеня: Красота! Клиент будет рад. Держи свою долю.', 3);
      M.releaseVehicle(car);
      G.player.exitVehicle(true);
      car.persistent = false; car.mission = null;
    },
  },
  {
    id: 'tour', title: 'Экскурсия по Глубокому', who: 'Экскурсовод Ирина', reward: 700, at: () => footSpot('center'),
    brief: 'Провезите туристов на автобусе по главным достопримечательностям.',
    *run(M) {
      const c = carSpot('center');
      const bus = M.vehicle('mazik', c.x, c.z, c.h, { color: '#e8c11c' });
      M.say('Экскурсовод Ирина: Туристы из Минска ждут! Автобус у площади. Только плавно — у нас пенсионеры.', 5);
      M.objective('Садитесь в автобус');
      M.target(bus);
      M.failIf(() => bus.exploded || bus.drowned, 'Автобус уничтожен');
      yield M.until(() => G.player.vehicle === bus);
      let mood = 100;
      M.hook('impact', bus, (sp) => { mood -= sp * 2.5; if (sp > 6) M.say(rng.pick(['Туристы: Ай!', 'Туристы: Осторожнее!', 'Ирина: Мы же не дрова везём!']), 2); });
      M.every((dt) => { if (bus.speed > 17) mood -= dt * 3; });
      M.counter('mood', () => 'НАСТРОЕНИЕ ТУРИСТОВ ' + Math.max(0, Math.round(mood)) + '%');
      M.failIf(() => mood <= 0, 'Туристы в ужасе сбежали из автобуса');
      M.failIf(() => G.player.vehicle !== bus && Math.hypot(G.player.x - bus.x, G.player.z - bus.z) > 60, 'Вы бросили автобус');
      const stops = ['cathedral', 'trinity', 'museum', 'kagalnoe', 'su24'];
      for (let i = 0; i < stops.length; i++) {
        const l = LM(stops[i]);
        const s = placeOnRoad(l.car[0], l.car[1]);
        M.objective('Остановка ' + (i + 1) + '/' + stops.length + ': ' + l.title);
        M.target(s, 8);
        yield M.until(() => M.inZone(s, 10, bus, 1.6));
        M.freeze(true);
        bus.inHandbrake = 1;
        M.say('Ирина: ' + l.text, Math.min(12, 4 + l.text.length / 22));
        yield M.wait(Math.min(10, 3 + l.text.length / 28));
        M.freeze(false);
      }
      const back = placeOnRoad(c.x, c.z);
      M.objective('Верните автобус на центральную площадь');
      M.target(back, 8);
      yield M.until(() => M.inZone(back, 10, bus, 2));
      M.bonus = Math.round(mood * 4);
      M.say('Ирина: Туристы в восторге! Говорят, приедут ещё — на фестиваль вишни.', 4);
    },
  },
  {
    id: 'post', title: 'Срочная пошта', who: 'Начальница почты', reward: 500, at: () => ({ x: -119.1 + 4, z: -60.2 + 4, h: 0 }),
    brief: 'Развезите пять посылок по адресам, пока не закрылся рабочий день.',
    *run(M) {
      const sp = placeOnRoad(-119.1, -60.2);
      const van = M.vehicle('pochta', sp.x, sp.z, sp.h);
      M.say('Начальница почты: Почтальон заболел, а посылки сами себя не доставят! Фургон у входа.', 4);
      M.objective('Садитесь в почтовый фургон');
      M.target(van);
      M.failIf(() => van.exploded || van.drowned, 'Фургон уничтожен');
      yield M.until(() => G.player.vehicle === van);
      const pool = G.data.pois.filter((p) => { const d = Math.hypot(p.x - van.x, p.z - van.z); return d > 120 && d < 1000; });
      const targets = [];
      for (let i = 0; i < 5 && pool.length; i++) {
        const p = pool.splice(Math.floor(rng.next() * pool.length), 1)[0];
        const s = placeOnRoad(p.x, p.z);
        s.name = p.n;
        targets.push(s);
      }
      M.timer(300, 'Время');
      M.failIf(() => G.player.vehicle !== van && Math.hypot(G.player.x - van.x, G.player.z - van.z) > 80, 'Вы бросили фургон');
      let left = targets.slice();
      while (left.length) {
        M.clearTargets();
        for (const t of left) M.target(t, 6, { many: true });
        M.objective('Доставьте посылки: осталось ' + left.length);
        let got = null;
        yield M.until(() => { for (const t of left) if (M.inZone(t, 7, van, 3)) { got = t; return true; } return false; });
        left = left.filter((t) => t !== got);
        G.money += 40;
        G.hud.toast('Посылка доставлена: ' + (got.name || 'адресат') + '  +40 BYN');
        if (G.audio) G.audio.coin();
      }
      M.bonus = Math.round(M.stopTimer() * 2);
      M.say('Начальница почты: Все посылки на месте! Премию выпишу.', 3);
    },
  },
  {
    id: 'chase', title: 'Отвлекающий манёвр', who: 'Дядя Вова', reward: 1000, at: () => ({ x: G.wd.places.police[0][1] - 40, z: G.wd.places.police[0][2] + 25, h: 0 }),
    brief: 'Отвлеките милицию на себя, продержитесь минуту, а потом уйдите от погони.',
    *run(M) {
      M.say('Дядя Вова: Мне надо, чтобы вся міліцыя смотрела на тебя ровно минуту. Потом — растворись.', 5);
      M.objective('Найдите машину');
      yield M.until(() => !!G.player.vehicle);
      M.say('Дядя Вова: Погнали!', 2);
      G.police.minWanted = 3;
      G.police.setWanted(3, 'mission');
      M.timer(60, 'Продержитесь');
      M.timerFail = false;
      M.objective('Продержитесь 60 секунд');
      yield M.until(() => M.timerLeft() <= 0);
      M.stopTimer();
      G.police.minWanted = 0;
      M.objective('Оторвитесь от милиции');
      M.timer(240, 'Время');
      yield M.until(() => G.police.wanted === 0);
      M.stopTimer();
      M.say('Дядя Вова: Чыста працавана! Никто ничего не заметил.', 3);
    },
    cleanup() { G.police.minWanted = 0; },
  },
  {
    id: 'baron', title: 'Полёт барона', who: 'Барон Мюнхгаузен', reward: 1200, at: () => footSpot('munchausen'),
    brief: 'Барон летал на ядре. Докажите, что на «Вишнёвом болиде» можно пролететь не меньше 30 метров.',
    *run(M) {
      const c = carSpot('munchausen');
      const car = M.vehicle('bolid', c.x, c.z, c.h);
      M.say('Барон Мюнхгаузен: Я летал на пушечном ядре! А вы, сударь, сможете пролететь хотя бы тридцать метров?', 5);
      M.objective('Садитесь в «Вишнёвый болид»');
      M.target(car);
      M.failIf(() => car.exploded, 'Болид разбит');
      yield M.until(() => G.player.vehicle === car);
      M.objective('Прыгните с трамплина на 30 метров и больше');
      for (const r of G.wd.ramps) M.blip(r[0], r[1], 'ramp');
      M.timer(240, 'Время');
      let best = 0;
      M.hook('jump', car, (dist) => { best = Math.max(best, dist); if (dist < 30) G.hud.toast('Прыжок ' + dist.toFixed(1) + ' м — слабовато!'); });
      M.counter('jump', () => 'ЛУЧШИЙ ПРЫЖОК ' + best.toFixed(1) + ' м');
      yield M.until(() => best >= 30);
      M.stopTimer();
      M.bonus = Math.round((best - 30) * 20);
      M.say('Барон: Браво! Почти как я на ядре! Болид — ваш.', 4);
      M.releaseVehicle(car);
      car.playerOwned = true;
    },
  },
];

// ------------------------------------------------------------------ runner
class Runner {
  constructor(sys, def) {
    this.sys = sys; this.def = def; this.active = true;
    this.waitFn = null; this.waitT = 0;
    this.fails = []; this.spawned = []; this.markers = []; this.blips = [];
    this.timerT = null; this.timerLabel = ''; this.timerFail = true;
    this.counters = new Map(); this.hooks = []; this.everyFns = [];
    this.bonus = 0;
    this.gen = def.run(this);
    this.step();
  }
  // ---- API for scripts
  until(fn) { return { fn }; }
  wait(s) { return { t: s }; }
  say(text, s = 3) { G.hud.subtitle(text, s); }
  objective(text) { G.hud.objective(text); }
  vehicle(type, x, z, h, opts = {}) {
    const v = new Vehicle(type, x, z, h, { ...opts, persistent: true, mission: this.def.id });
    v.mission = this.def.id;
    v.inHandbrake = 1;
    this.spawned.push(v);
    return v;
  }
  ped(kind, x, z) { const p = G.peds.spawnAt(kind, x, z); p.x = x; p.z = z; p.script = true; p.state = 'script'; p.tspeed = 0; this.spawned.push(p); return p; }
  release(p, t) { setTimeout(() => { if (G.peds.list.includes(p)) { p.script = false; p.state = 'walk'; G.peds.reattach(p); } }, t * 1000); }
  releaseVehicle(v) { const i = this.spawned.indexOf(v); if (i >= 0) this.spawned.splice(i, 1); v.persistent = false; v.mission = null; }
  target(t, r = 3, opts = {}) {
    if (!opts.many) this.clearTargets();
    const isVeh = t instanceof Vehicle;
    const m = { t, r, veh: isVeh, marker: null, opts };
    if (isVeh) { m.arrow = new THREE.Mesh(ARROW_GEO, ARROW_MAT); m.arrow.renderOrder = 9; G.scene.add(m.arrow); }
    if (!isVeh) m.marker = new Marker(t.x, t.z, r, opts.finish ? 0xffffff : opts.checkpoint ? 0xffd23a : 0xffc400, opts.finish ? '⚑' : null, 2.6);
    this.markers.push(m);
    this.sys.gpsTarget = isVeh ? t : { x: t.x, z: t.z };
    return m;
  }
  clearTargets() { for (const m of this.markers) { if (m.marker) m.marker.remove(); if (m.arrow) m.arrow.removeFromParent(); } this.markers.length = 0; this.sys.gpsTarget = null; }
  blip(x, z, kind) { this.blips.push({ x, z, kind }); }
  failIf(fn, reason) { this.fails.push({ fn, reason }); }
  timer(sec, label) { this.timerT = sec; this.timerLabel = label; this.timerFail = true; }
  timerLeft() { return this.timerT ?? 0; }
  stopTimer() { const t = this.timerT || 0; this.timerT = null; return t; }
  counter(key, fn) { this.counters.set(key, fn); }
  hook(kind, v, fn) { this.hooks.push({ kind, v, fn }); }
  every(fn) { this.everyFns.push(fn); }
  freeze(on) { G.game.frozen = on; }
  inZone(t, r, veh, maxSpeed) {
    const pl = G.player;
    if (veh && pl.vehicle !== veh) return false;
    const x = veh ? veh.x : pl.x, z = veh ? veh.z : pl.z;
    const s = veh ? veh.speed : pl.speed;
    return Math.hypot(x - t.x, z - t.z) < r && s < maxSpeed;
  }
  fail(reason) { this.sys.finish(this, false, reason); }

  step() {
    for (;;) {
      const r = this.gen.next();
      if (!this.active) return;
      if (r.done) { this.sys.finish(this, true); return; }
      const y = r.value;
      if (y && y.fn) { if (y.fn()) continue; this.waitFn = y.fn; this.waitT = 0; return; }
      if (y && y.t !== undefined) { this.waitFn = null; this.waitT = y.t; return; }
    }
  }
  update(dt) {
    if (!this.active) return;
    for (const f of this.fails) if (f.fn()) { this.fail(f.reason); return; }
    for (const f of this.everyFns) f(dt);
    if (this.timerT !== null) {
      this.timerT -= dt;
      if (this.timerT <= 0 && this.timerFail) { this.timerT = 0; this.fail('Время вышло'); return; }
      if (this.timerT < 0) this.timerT = 0;
    }
    for (const m of this.markers) {
      if (m.marker) m.marker.update(G.now);
      if (m.arrow) {
        const v = m.t;
        m.arrow.visible = G.player.vehicle !== v && !v.removed;
        m.arrow.position.set(v.x, v.y + (v.spec.bus || v.spec.truck ? 4.6 : 3.0) + Math.sin(G.now * 3) * 0.25, v.z);
        m.arrow.rotation.y = G.now * 2;
      }
    }
    if (this.waitFn) { if (this.waitFn()) { this.waitFn = null; this.step(); } }
    else if (this.waitT > 0) { this.waitT -= dt; if (this.waitT <= 0) this.step(); }
  }
  hudLines() {
    const out = [];
    if (this.timerT !== null) out.push(this.timerLabel.toUpperCase() + ' ' + fmtTime(this.timerT));
    for (const fn of this.counters.values()) out.push(fn());
    return out;
  }
  cleanup() {
    this.active = false;
    this.clearTargets();
    G.game.frozen = false;
    for (const e of this.spawned) {
      if (e instanceof Vehicle) {
        if (e.removed) continue;
        e.persistent = false; e.mission = null;
        if (e.ai && e.ai.go !== undefined) { e.ai = null; e.driver = null; e.inHandbrake = 1; e.inThrottle = 0; }
        if (!G.parkedLive) G.parkedLive = [];
        G.parkedLive.push(e);
      } else if (G.peds.list.includes(e)) { e.script = false; e.state = 'walk'; G.peds.reattach(e); }
    }
    this.spawned.length = 0;
    if (this.def.cleanup) this.def.cleanup();
  }
}

// ------------------------------------------------------------------ mission system
export class Missions {
  constructor() {
    this.defs = MISSIONS;
    this.current = null;
    this.starts = [];
    this.gpsTarget = null;
    this.cool = 0;
    for (const d of this.defs) {
      const p = freeSpot(d.at());
      this.starts.push({ def: d, x: p.x, z: p.z, marker: null });
    }
    this.refreshStarts();
    // cherries
    this.cherryGroup = new THREE.Group();
    G.scene.add(this.cherryGroup);
    const cg = new THREE.SphereGeometry(0.22, 12, 8);
    const cm = new THREE.MeshStandardMaterial({ color: 0xb1001c, roughness: 0.25, metalness: 0.1, emissive: 0x400008 });
    const sm = new THREE.MeshStandardMaterial({ color: 0x3a6b1f });
    const lg = new THREE.SphereGeometry(0.16, 8, 4).scale(1, 0.25, 0.6);
    this.cherries = G.wd.pickups.map(([x, z], i) => {
      const g = new THREE.Group();
      const a = new THREE.Mesh(cg, cm); a.position.set(-0.17, 0, 0);
      const b = new THREE.Mesh(cg, cm); b.position.set(0.17, -0.05, 0);
      const s1 = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.45), sm); s1.position.set(-0.08, 0.25, 0); s1.rotation.z = -0.5;
      const s2 = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.45), sm); s2.position.set(0.08, 0.22, 0); s2.rotation.z = 0.5;
      const leaf = new THREE.Mesh(lg, sm); leaf.position.set(0.1, 0.45, 0);
      g.add(a, b, s1, s2, leaf);
      g.scale.setScalar(1.6);
      g.position.set(x, 1.2 + Math.max(0, G.world.groundHeight(x, z)), z);
      this.cherryGroup.add(g);
      const got = G.progress.cherries.includes(i);
      g.visible = !got;
      return { x, z, g, got, i };
    });
    this.jumps = G.wd.ramps.map((r, i) => ({ x: r[0], z: r[1], done: G.progress.jumps.includes(i), i }));
  }

  refreshStarts() {
    for (const s of this.starts) {
      if (s.marker) { s.marker.remove(); s.marker = null; }
      if (this.current) continue;
      const done = G.progress.missions.includes(s.def.id);
      s.marker = new Marker(s.x, s.z, 1.3, done ? 0x9a7a80 : 0xd0103a, s.def.title[0], 2.2);
    }
  }

  start(def) {
    if (this.current) return;
    G.hud.big(def.title.toUpperCase(), def.who + ': ' + def.brief, 3.5);
    if (G.audio) G.audio.missionStart();
    this.current = null;
    for (const s of this.starts) if (s.marker) { s.marker.remove(); s.marker = null; }
    this.current = new Runner(this, def);
  }

  finish(run, ok, reason) {
    if (!run.active) return;
    run.active = false;
    const def = run.def;
    if (ok) {
      const first = !G.progress.missions.includes(def.id);
      const reward = Math.round((first ? def.reward : def.reward * 0.4) + (run.bonus || 0));
      G.money += reward;
      if (first) { G.progress.missions.push(def.id); G.stats.missions++; }
      G.hud.big('МИССИЯ ВЫПОЛНЕНА', '+' + fmtMoney(reward), 4, 'pass');
      if (G.audio) G.audio.missionPassed();
      if (G.progress.missions.length === this.defs.length && first) setTimeout(() => G.hud.big('ЛЕГЕНДА ГЛУБОКОГО', 'Все миссии пройдены! Город ваш.', 6, 'pass'), 4500);
      G.game.save();
    } else {
      G.hud.big('МИССИЯ ПРОВАЛЕНА', reason || '', 4, 'fail');
      if (G.audio) G.audio.missionFailed();
    }
    G.hud.objective('');
    run.cleanup();
    this.current = null;
    this.cool = 4;
    this.refreshStarts();
  }

  abort(reason) { if (this.current) this.finish(this.current, false, reason); }

  // ---- events from the world
  onEnterVehicle(v) { void v; }
  onExitVehicle(v) { void v; }
  onImpact(v, sp) { if (this.current) for (const h of this.current.hooks) if (h.kind === 'impact' && h.v === v) h.fn(sp); }
  onJump(v, dist, air, maxY) {
    if (this.current) for (const h of this.current.hooks) if (h.kind === 'jump' && h.v === v) h.fn(dist);
    G.slowmo = 1;
    if (air < 0.7 || dist < 12) return;
    // which ramp?
    let ramp = null;
    for (const j of this.jumps) if (Math.hypot(this.takeoff?.x - j.x, this.takeoff?.z - j.z) < 14) ramp = j;
    G.stats.jumps = Math.max(G.stats.jumps || 0, Math.round(dist));
    if (ramp && !ramp.done && dist >= 18) {
      ramp.done = true;
      G.progress.jumps.push(ramp.i);
      const n = this.jumps.filter((j) => j.done).length;
      G.money += 150;
      G.hud.big('УНИКАЛЬНЫЙ ПРЫЖОК!', n + '/' + this.jumps.length + '  •  ' + dist.toFixed(1) + ' м  •  +150 BYN', 3.5, 'pass');
      if (G.audio) G.audio.coin();
      if (n === this.jumps.length) { G.money += 1000; setTimeout(() => G.hud.big('ВСЕ ПРЫЖКИ!', '+1 000 BYN', 4, 'pass'), 3600); }
      G.game.save();
    } else {
      G.hud.toast('Прыжок: ' + dist.toFixed(1) + ' м, ' + air.toFixed(1) + ' с' + (maxY > 3 ? ', высота ' + maxY.toFixed(1) + ' м' : ''));
    }
  }

  update(dt) {
    const pl = G.player;
    if (this.cool > 0) this.cool -= dt;
    // takeoff detection for slow motion over ramps
    const v = pl.vehicle;
    if (v && !v.onGround && v.airTime < 0.05) this.takeoff = { x: v.x, z: v.z };
    if (v && !v.onGround && v.airTime > 0.25 && this.takeoff) {
      const j = this.jumps.find((q) => Math.hypot(this.takeoff.x - q.x, this.takeoff.z - q.z) < 14);
      G.slowmo = j && !j.done && v.speed > 14 ? 0.45 : 1;
    } else if (G.slowmo !== 1 && (!v || v.onGround)) G.slowmo = 1;
    if (this.current) this.current.update(dt);
    else if (this.cool <= 0 && G.state === 'play') {
      for (const s of this.starts) {
        if (!s.marker) continue;
        s.marker.update(G.now);
        if (s.marker.near(pl.x, pl.z, 0.4) && (!pl.vehicle || pl.vehicle.speed < 3) && G.police.wanted === 0) { this.start(s.def); break; }
        else if (s.marker.near(pl.x, pl.z, 0.4) && G.police.wanted > 0) G.hud.hint('Сначала уйдите от милиции', 1);
      }
    }
    // cherries
    for (const c of this.cherries) {
      if (c.got) continue;
      const d = Math.hypot(c.x - pl.x, c.z - pl.z);
      if (d < 120) { c.g.rotation.y = G.now * 2 + c.i; c.g.position.y = 1.2 + Math.sin(G.now * 3 + c.i) * 0.15; }
      c.g.visible = d < 300;
      if (d < (pl.vehicle ? 2.8 : 1.6)) {
        c.got = true; c.g.visible = false;
        G.progress.cherries.push(c.i);
        G.stats.cherries = G.progress.cherries.length;
        const n = G.progress.cherries.length;
        G.money += 50;
        G.hud.big('ВИШЕНКА', n + ' / ' + this.cherries.length + '   +50 BYN', 2.2, 'pass');
        if (G.audio) G.audio.pickup();
        if (n === this.cherries.length) { G.money += 2000; setTimeout(() => G.hud.big('ВСЕ ВИШЕНКИ СОБРАНЫ!', 'Глубокое — вишнёвая столица! +2 000 BYN', 5, 'pass'), 2400); }
        G.game.save();
      }
    }
  }

  blips() {
    const out = [];
    if (!this.current) for (const s of this.starts) out.push({ x: s.x, z: s.z, kind: 'mission', label: s.def.title[0], done: G.progress.missions.includes(s.def.id), title: s.def.title });
    else {
      for (const m of this.current.markers) {
        const t = m.t;
        out.push({ x: t.x, z: t.z, kind: m.veh ? 'mvehicle' : m.opts.checkpoint ? 'checkpoint' : 'target' });
      }
      for (const b of this.current.blips) out.push(b);
    }
    return out;
  }

  hudLines() { return this.current ? this.current.hudLines() : []; }
}

export { MISSIONS, LINES as PED_LINES };
