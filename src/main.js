// Grand Theft Glubokoye — bootstrap, main loop, game flow (title, play, pause, wasted, busted), saving.
import * as THREE from 'three';
import { G } from './game.js';
import { loadAll } from './data.js';
import { makeAllTextures } from './textures.js';
import { makeMaterials, U } from './materials.js';
import { City } from './city.js';
import { World } from './world.js';
import { Sky } from './sky.js';
import { FX } from './fx.js';
import { Input } from './input.js';
import { CamRig } from './camera.js';
import { Player } from './player.js';
import { Vehicle, collideVehicles } from './vehicle.js';
import { RoadGraph } from './gps.js';
import { Traffic, Parked } from './traffic.js';
import { Peds } from './peds.js';
import { Police } from './police.js';
import { Missions } from './missions.js';
import { Audio } from './audio.js';
import { HUD } from './hud.js';
import { House16 } from './house16.js';
import { Weapons } from './weapons.js';
import { Voice } from './voice.js';
import { clamp, rng } from './util.js';
import { installGround } from './ground.js';

const SAVE_KEY = 'ggg_save_v1', SET_KEY = 'ggg_settings_v1';
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const TEST = params.has('test');

function store(key, val) { try { if (val === undefined) return localStorage.getItem(key); localStorage.setItem(key, val); return true; } catch (e) { return null; } }

function showError(msg) {
  const e = $('err');
  e.style.display = 'block';
  e.textContent = 'Ошибка: ' + msg;
}
window.addEventListener('error', (e) => { showError((e.message || 'неизвестная') + (e.filename ? ' (' + e.filename.split('/').pop() + ':' + e.lineno + ')' : '')); });
window.addEventListener('unhandledrejection', (e) => showError(String(e.reason && (e.reason.stack || e.reason.message) || e.reason)));

// ------------------------------------------------------------------ game flow
const game = {
  frozen: false,
  fadeT: 0,
  deathT: 0,
  wasted(src) {
    if (G.state !== 'play') return;
    G.state = 'wasted';
    G.stats.wasted++;
    this.deathT = 0;
    this.deathKind = 'wasted';
    G.hud.big('ПОТРАЧЕНО', src === 'explosion' ? 'Машина взорвалась вместе с вами' : '', 4.5, 'wasted');
    G.audio.wasted();
    G.renderer.domElement.style.filter = 'grayscale(1) contrast(1.1) brightness(0.85)';
    G.cam.startCine(G.player.x, G.player.z);
    G.missions.abort('ПОТРАЧЕНО');
  },
  busted() {
    if (G.state !== 'play') return;
    G.state = 'busted';
    G.stats.busted++;
    this.deathT = 0;
    this.deathKind = 'busted';
    G.hud.big('ЗАДЕРЖАН', 'Міліцыя не дрэмле', 4.5, 'busted');
    G.audio.busted();
    G.renderer.domElement.style.filter = 'saturate(0.3) brightness(0.9)';
    G.cam.startCine(G.player.x, G.player.z);
    G.missions.abort('Вас задержали');
  },
  respawn() {
    const pl = G.player;
    const kind = this.deathKind;
    const pl0 = kind === 'busted' ? G.wd.places.police[0] : G.wd.places.hospital[0];
    const n = G.graph.nearest(pl0[1], pl0[2], 200);
    const x = n ? n.x : pl0[1], z = n ? n.z : pl0[2];
    // stand on the pavement next to the road
    pl.teleport(x + 3.5, z + 3.5, 0);
    pl.health = 100;
    pl.invuln = 3;
    const fine = Math.min(G.money, Math.round(100 + G.money * 0.08));
    G.money -= fine;
    G.police.clear();
    G.renderer.domElement.style.filter = '';
    G.cam.stopCine();
    G.cam.snapBehind();
    G.state = 'play';
    G.hud.toast(kind === 'busted' ? 'Штраф и залог: −' + fine + ' BYN. Вас отпустили из ОВД.' : 'Лечение в ЦРБ: −' + fine + ' BYN.', 5);
    this.save();
  },
  fade(t, cb) {
    G.hud.fade(true);
    setTimeout(() => { try { cb && cb(); } finally { setTimeout(() => G.hud.fade(false), 150); } }, (t * 1000) / 2);
  },
  pause() {
    if (G.state !== 'play') return;
    G.state = 'pause';
    G.input.releaseLock();
    G.hud.openMenu('map');
    G.audio.pauseAll(true);
  },
  resume() {
    if (G.state !== 'pause') return;
    G.hud.closeMenu();
    G.state = 'play';
    G.audio.pauseAll(false);
    if (!G.input.lockFailed) G.input.requestLock();
  },
  toTitle() {
    if (G.stats.playTime > 1) this.save();
    G.hud.closeMenu();
    G.audio.pauseAll(false);
    if (G.audio.radio) G.audio.radio.off();
    G.state = 'title';
    $('title').classList.remove('hide');
    document.body.classList.add('intitle');
    updateTitleButtons();
  },
  saveData() {
    const pl = G.player;
    return {
      v: 1, money: G.money, stats: G.stats, progress: G.progress, time: G.time, winter: G.winter,
      pos: { x: pl.x, z: pl.z, h: pl.h }, t: Date.now(),
    };
  },
  save(show) {
    const data = this.saveData();
    hotSave = data;
    const ok = store(SAVE_KEY, JSON.stringify(data));
    if (show) G.hud.toast(ok ? 'Игра сохранена' : 'Не удалось сохранить (хранилище браузера недоступно)');
  },
  load() {
    const s = store(SAVE_KEY);
    if (!s) return hotSave;
    try { return JSON.parse(s); } catch (e) { return hotSave; }
  },
  saveSettings() { store(SET_KEY, JSON.stringify(G.settings)); },
  applyQuality() {
    const q = G.settings.quality;
    G.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q === 'high' ? 1.5 : q === 'medium' ? 1.0 : 0.75));
    G.renderer.shadowMap.enabled = q !== 'low';
    G.sky.setShadowQuality(q);
    G.city.drawDist = q === 'low' ? 800 : q === 'medium' ? 1150 : 1600;
    G.city.treeDist = q === 'low' ? 320 : q === 'medium' ? 480 : 680;
    G.city._t = 0;
    G.camera.far = q === 'low' ? 2200 : 4500;
    G.camera.updateProjectionMatrix();
    // materials need recompiling when shadows switch
    G.scene.traverse((o) => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) m.needsUpdate = true; } });
    onResize();
  },
  setSeason(w) {
    G.winter = w;
    G.city.setWinter(w ? 1 : 0);
    if (w && G.sky.weather === 'rain') G.sky.setWeather('snow');
    if (!w && G.sky.weather === 'snow') G.sky.setWeather('clear');
    G.hud.toast(w ? 'Зима в Глубоком' : 'Лето в Глубоком');
  },
};
G.game = game;

// ------------------------------------------------------------------ boot
let renderer, scene, camera, clock;
async function boot() {
  const bar = $('loadBar'), txt = $('loadTxt');
  const progress = (f, t) => { bar.style.width = (f * 100).toFixed(1) + '%'; if (t) txt.textContent = t; };
  let hadSettings = false;
  try {
    const s = store(SET_KEY);
    if (s) { Object.assign(G.settings, JSON.parse(s)); hadSettings = true; }
  } catch (e) { /* defaults */ }
  if (TEST) { G.settings.quality = params.get('q') || 'low'; }
  G.timeSpeed = G.settings.timeSpeed / 60;
  // fonts must be ready before canvas text is drawn
  progress(0.01, 'Шрифты…');
  const FU = window.__FONTS || {};
  const fonts = [['GGFont', FU.bold || 'fonts/DejaVuSans-Bold.ttf'], ['GGCond', FU.cond || 'fonts/DejaVuSansCondensed-Bold.ttf'], ['GGBody', FU.body || 'fonts/DejaVuSans.ttf']];
  await Promise.all(fonts.map(async ([n, u]) => { try { const f = new FontFace(n, `url(${u})`); await f.load(); document.fonts.add(f); } catch (e) { /* fallback fonts */ } }));
  await loadAll((f, t) => progress(0.02 + f * 0.5, t));
  progress(0.55, 'Текстуры фасадов…');
  await tick();
  makeAllTextures();
  makeMaterials();
  // renderer
  const canvas = $('c');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: G.settings.quality !== 'low', powerPreference: 'high-performance', preserveDrawingBuffer: TEST });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = G.settings.quality !== 'low';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  G.renderer = renderer;
  // first run: pick a quality level from the graphics card
  if (!hadSettings && !TEST) {
    let gpu = '';
    try { const gl = renderer.getContext(); const ext = gl.getExtension('WEBGL_debug_renderer_info'); gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ''; } catch (e) { gpu = ''; }
    const strong = /nvidia|geforce|rtx|gtx|radeon rx|radeon pro|amd radeon(?!.*(graphics|vega 3|vega 8))|arc a\d|apple m\d/i.test(gpu);
    G.settings.quality = strong ? 'high' : 'medium';
  }
  scene = new THREE.Scene();
  G.scene = scene;
  camera = new THREE.PerspectiveCamera(G.settings.fov, window.innerWidth / window.innerHeight, 0.3, 4500);
  G.camera = camera;
  G._camFwd = new THREE.Vector3(0, 0, 1);
  progress(0.58, 'Мир…');
  installGround();
  G.world = new World(G.wd);
  G.city = new City(scene);
  await G.city.build((f, t) => progress(0.58 + f * 0.3, t));
  G.sky = new Sky(scene, renderer);
  G.fx = new FX(scene);
  progress(0.9, 'Дороги и жители…');
  await tick();
  G.graph = new RoadGraph(G.data.lanes);
  G.input = new Input(canvas);
  G.cam = new CamRig(camera);
  const sp = G.data.spawn;
  G.player = new Player(sp[0], sp[1], sp[2]);
  G.audio = new Audio();
  G.parked = new Parked(G.data.parking);
  G.traffic = new Traffic(G.graph);
  G.peds = new Peds();
  G.police = new Police();
  G.hud = new HUD();
  G.missions = new Missions();
  G.house = new House16();
  G.weapons = new Weapons();
  G.voice = new Voice();
  G.waypoint = null;
  // permanent toys: the starter car and the cherry sports car in Victory Park
  const sc = G.data.spawn_car;
  const starter = new Vehicle('kopeyka', sc[0] + Math.sin(sc[2]) * 6, sc[1] + Math.cos(sc[2]) * 6, sc[2], { color: '#b4362d' });
  starter.inHandbrake = 1; starter.playerOwned = true; starter.persistent = true;
  const vic = G.data.landmarks.find((l) => l.id === 'victory');
  if (vic) { const b = new Vehicle('bolid', vic.car[0], vic.car[1], vic.car[2]); b.inHandbrake = 1; b.persistent = true; }
  progress(0.95, 'Шейдеры…');
  onResize();
  window.addEventListener('resize', onResize);
  G.game.applyQuality();
  G.sky.update(0.01, G.player, camera);
  G.city.update(1, G.player, 0);
  camera.position.set(200, 140, -260); camera.lookAt(300, 0, 0);
  try { if (renderer.compileAsync) await Promise.race([renderer.compileAsync(scene, camera), new Promise((r) => setTimeout(r, 15000))]); } catch (e) { /* compile lazily */ }
  progress(1, 'Готово');
  G.onKey = onKey;
  G.onExplosion = onExplosion;
  G.onVehicleHit = onVehicleHit;
  clock = new THREE.Clock();
  $('loading').classList.add('hide');
  $('menuBtns').classList.remove('hide');
  updateTitleButtons();
  window.__ggg = { G, THREE, Vehicle, step: (n, dt) => { for (let i = 0; i < n; i++) frame(dt || 1 / 60, true); }, start: () => startGame(false), render: () => renderer.render(scene, camera) };
  if (TEST && !params.has('title')) { startGame(params.has('cont')); }
  requestAnimationFrame(loop);
}
const tick = () => new Promise((r) => setTimeout(r, 0));
// keep progress across page reloads in hosts that support hot snapshots
let hotSave = null;
try {
  const hot = window.claude && window.claude.hot;
  if (hot) {
    if (hot.snapshot) hot.snapshot(() => (G.state !== 'title' && G.player ? game.saveData() : hotSave));
    if (hot.ready) hot.ready((d) => { if (d && d.v) hotSave = d; });
    else if (hot.data && hot.data.v) hotSave = hot.data;
  }
} catch (e) { /* optional */ }

function updateTitleButtons() {
  const sv = game.load();
  $('bCont').style.display = sv ? '' : 'none';
}

function startGame(cont) {
  G.audio.init();
  const sv = cont ? game.load() : null;
  if (sv) {
    G.money = sv.money ?? 250;
    Object.assign(G.stats, sv.stats || {});
    G.progress = { cherries: [], jumps: [], missions: [], ...(sv.progress || {}) };
    G.time = sv.time ?? 13;
    if (sv.winter) game.setSeason(true);
    if (sv.pos) G.player.teleport(sv.pos.x, sv.pos.z, sv.pos.h);
    // reflect collected cherries / jumps
    for (const c of G.missions.cherries) { c.got = G.progress.cherries.includes(c.i); c.g.visible = !c.got; }
    for (const j of G.missions.jumps) j.done = G.progress.jumps.includes(j.i);
    G.missions.refreshStarts();
  } else if (cont === false && G.state === 'title' && G.stats.playTime > 0) {
    // new game after playing: reset progress
    G.money = 250;
    G.progress = { cherries: [], jumps: [], missions: [] };
    for (const k of Object.keys(G.stats)) G.stats[k] = 0;
    for (const c of G.missions.cherries) { c.got = false; c.g.visible = true; }
    for (const j of G.missions.jumps) j.done = false;
    G.missions.refreshStarts();
    const sp = G.data.spawn;
    G.player.teleport(sp[0], sp[1], sp[2]);
  }
  $('title').classList.add('hide');
  document.body.classList.remove('intitle');
  G.state = 'play';
  G.cam.snapBehind();
  if (!TEST) G.input.requestLock();
  if (!cont && G.stats.playTime < 1) {
    setTimeout(() => G.hud.big('ГЛУБОКОЕ', 'Витебская область • 55°08′ с. ш.  27°41′ в. д.', 4), 400);
    setTimeout(() => G.hud.toast('WASD — ходьба, F — сесть в машину (рядом стоит «Копейка»), M — карта, Esc — меню. Красные маркеры — миссии. Зелёная «Д» — ваш дом на Горького, 16А: там кровать для сохранения и сейф с оружием.', 11), 4800);
  }
}

function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

// ------------------------------------------------------------------ cheats & keys
let typed = '';
const CHEATS = {
  BULBA: () => { G.money += 5000; return 'Бульба! +5 000 BYN'; },
  БУЛЬБА: () => { G.money += 5000; return 'Бульба! +5 000 BYN'; },
  MILICIYA: () => { G.police.setWanted(0); G.police.clear(); return 'Розыск снят'; },
  МИЛИЦИЯ: () => { G.police.setWanted(0); G.police.clear(); return 'Розыск снят'; },
  BOLID: () => { spawnNear('bolid'); return 'Вишнёвый болид!'; },
  TRAKTOR: () => { spawnNear('traktor'); return 'Беларусик подан!'; },
  MAZ: () => { spawnNear('mazik'); return 'МАЗик подан!'; },
  ZIMA: () => { game.setSeason(!G.winter); return G.winter ? 'Зима!' : 'Лето!'; },
  NOCH: () => { G.time = 23; return 'Ночь'; },
  DEN: () => { G.time = 12; return 'День'; },
  ZDOROVIE: () => { G.player.health = 100; if (G.player.vehicle) G.player.vehicle.repair(); return 'Здоровье и ремонт'; },
  ORUZHIE: () => { for (const [w, a] of [['bat', 0], ['pistol', 60], ['shotgun', 24], ['rifle', 150]]) G.weapons.give(w, a); return 'Арсенал!'; },
  DOM: () => { G.player.teleport(1160.05, -92.0, Math.PI); return 'Дом, милый дом'; },
  ZVEZDY: () => { G.police.setWanted(Math.min(5, G.police.wanted + 2)); return 'Больше звёзд!'; },
};
function spawnNear(type) {
  const pl = G.player;
  const h = pl.vehicle ? pl.vehicle.h : pl.h;
  const x = pl.x + Math.sin(h) * 7, z = pl.z + Math.cos(h) * 7;
  const v = new Vehicle(type, x, z, h);
  v.inHandbrake = 1;
  if (!G.parkedLive) G.parkedLive = [];
  G.parkedLive.push(v);
}
function onKey(e) {
  if (G.state === 'title') return;
  if (e.code === 'Escape' || e.code === 'KeyP') { if (G.state === 'play') game.pause(); else if (G.state === 'pause') game.resume(); return; }
  if (e.code === 'KeyM' && G.state === 'play') { game.pause(); return; }
  if (e.code === 'KeyM' && G.state === 'pause') { game.resume(); return; }
  if (e.code === 'F2') { e.preventDefault(); game.save(true); return; }
  if (e.code === 'F11') return;
  if (G.state !== 'play') return;
  if (e.key && e.key.length === 1) {
    typed = (typed + e.key.toUpperCase()).slice(-12);
    for (const k of Object.keys(CHEATS)) if (typed.endsWith(k)) { G.hud.toast('Чит-код: ' + CHEATS[k](), 3); typed = ''; if (G.audio) G.audio.coin(); break; }
  }
}

// ------------------------------------------------------------------ world events
function onExplosion(x, z, src) {
  const pl = G.player;
  for (const v of G.vehicles) {
    if (v === src || v.exploded) continue;
    const d = Math.hypot(v.x - x, v.z - z);
    if (d < 9) {
      const k = (9 - d) / 9;
      v.damage(350 * k + 50, src);
      const dx = (v.x - x) / (d || 1), dz = (v.z - z) / (d || 1);
      v.vx += dx * k * 9; v.vz += dz * k * 9; v.w += (Math.random() - 0.5) * k * 3;
    }
  }
  const d = Math.hypot(pl.x - x, pl.z - z);
  if (!pl.vehicle && d < 8) { pl.knock((pl.x - x) / (d || 1), (pl.z - z) / (d || 1), 8, (8 - d) * 9); }
  else if (pl.vehicle && pl.vehicle !== src && d < 7) pl.hurt((7 - d) * 4, 'explosion');
  G.peds.explosion(x, z);
  const byPlayer = src && (src.driver === 'player' || src.playerOwned || (src.lastHitBy && src.lastHitBy.driver === 'player'));
  if (byPlayer) G.police.crime('explosion', x, z);
}
function onVehicleHit(A, B, sp) {
  const pv = G.player.vehicle;
  if (!pv || (A !== pv && B !== pv)) return;
  const o = A === pv ? B : A;
  if (sp > 4 && o.police && o.driver === 'ai') G.police.crime('ramcop', o.x, o.z);
  if (o.ai && o.ai.shock !== undefined && sp > 3) o.ai.shock = 1.2 + Math.random();
  if (o.driver === 'ai' && sp > 6 && !o.police && Math.random() < 0.5 && G.audio) setTimeout(() => G.audio.horn(o), 600);
}

// ------------------------------------------------------------------ automatic quality step-down
const perf = { t: 0, n: 0, done: false };
function perfWatch(real) {
  if (perf.done || G.state !== 'play' || TEST || window.__gggManual) return;
  perf.t += real; perf.n++;
  if (perf.t < 12) return;
  const fps = perf.n / perf.t;
  perf.t = 0; perf.n = 0;
  const order = ['low', 'medium', 'high'];
  const qi = order.indexOf(G.settings.quality);
  if (fps < 26 && qi > 0) {
    G.settings.quality = order[qi - 1];
    game.applyQuality();
    game.saveSettings();
    G.hud.toast('Графика переключена на «' + (qi - 1 === 0 ? 'Низкое' : 'Среднее') + '» качество для плавности (меняется в Настройках).', 6);
  } else perf.done = true;
}

// ------------------------------------------------------------------ loop
let acc = 0;
function loop() {
  requestAnimationFrame(loop);
  if (window.__gggManual) return;
  const real = Math.min(0.1, clock.getDelta());
  frame(real, false);
}

function frame(real, manual) {
  const dtR = Math.min(real, 1 / 20);
  const st = G.state;
  const sm = st === 'wasted' || st === 'busted' ? 0.35 : G.slowmo;
  const dt = st === 'pause' ? 0 : dtR * sm;
  G.dt = dt;
  G.input.poll();
  if (st === 'pause' && (G.input.padHit(9))) game.resume();
  else if (st === 'play' && G.input.padHit(9)) game.pause();
  if (dt > 0) {
    G.now += dt;
    U.uTime.value += dt;
    const playing = st === 'play' || st === 'wasted' || st === 'busted';
    if (playing) {
      if (st === 'play') { G.stats.playTime += dtR; G.player.update(dt, G.input); G.weapons.update(dt, G.input); }
      G.house.update(dt);
      G.traffic.update(dt);
      G.police.update(dt);
      // physics substeps
      const n = 2, h = dt / n;
      const V = G.vehicles;
      for (let s = 0; s < n; s++) {
        for (const v of V) { v.step(h); v.vertical(h); v.collideStatic(); }
        for (let i = 0; i < V.length; i++) for (let j = i + 1; j < V.length; j++) collideVehicles(V[i], V[j]);
        for (const v of V) if (v.speed > 0.4 || v.driver === 'player') G.parked.touchVehicle(v);
      }
      for (const v of V.slice()) v.update(dt);
      if (G.player.vehicle) G.stats.distance += G.player.vehicle.speed * dt;
      perfWatch(real);
      G.peds.update(dt);
      G.missions.update(dt);
      G.parked.update(dt);
      if (st !== 'play') { game.deathT += dtR; if (game.deathT > 4.2 && !game.respawning) { game.respawning = true; game.fade(1.2, () => { game.respawn(); game.respawning = false; }); } }
    } else if (st === 'title') {
      G.traffic.update(dt);
      for (const v of G.vehicles) { v.step(dt); v.vertical(dt); v.collideStatic(); v.update(dt); }
      G.peds.update(dt);
    }
    G.fx.update(dt);
  }
  // camera
  if (st === 'title') {
    const t = performance.now() * 0.00003;
    const cx = 380, cz = -60;
    camera.position.set(cx + Math.cos(t) * 420, 150, cz + Math.sin(t) * 420);
    camera.lookAt(cx, 0, cz);
    G.player.human.root.visible = !G.player.vehicle;
  } else if (st !== 'pause') G.cam.update(dtR, G.input);
  const co = window.__camOverride;
  if (co) { camera.position.set(co[0], co[1], co[2]); camera.lookAt(co[3], co[4], co[5]); }
  camera.getWorldDirection(G._camFwd);
  const focus = st === 'title' ? { x: 380, z: -60 } : G.player;
  G.sky.update(dt, focus, camera);
  G.city.update(dtR, focus, G.night);
  if (G.audio.ok) G.audio.update(dtR);
  if (G.voice) G.voice.update(dtR); // npc_voice: phrase pacing, range/vehicle cut-off of pedestrian speech
  if (st !== 'title') G.hud.update(dtR);
  G.input.endFrame();
  if (!window.__gggNoRender) renderer.render(scene, camera);
  void acc; void manual; void clamp; void rng;
}

// ------------------------------------------------------------------ title screen buttons
$('bNew').addEventListener('click', () => startGame(false));
$('bCont').addEventListener('click', () => startGame(true));
$('bSet').addEventListener('click', () => { G.audio.init(); G.state = 'pause'; $('title').classList.add('hide'); G.hud.openMenu('settings'); G.state = 'pause'; titleReturn = true; });
$('bHelp').addEventListener('click', () => { G.state = 'pause'; $('title').classList.add('hide'); G.hud.openMenu('controls'); titleReturn = true; });
let titleReturn = false;
const origResume = game.resume.bind(game);
game.resume = function () {
  if (titleReturn) { titleReturn = false; G.hud.closeMenu(); G.state = 'title'; $('title').classList.remove('hide'); return; }
  origResume();
};

boot().catch((e) => { showError(e && (e.stack || e.message) || String(e)); console.error(e); });
