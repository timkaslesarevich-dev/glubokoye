// HUD: money, wanted stars, health, clock, minimap with GPS, speedometer, messages, speech bubbles,
// big map with waypoints and the pause menu (map, missions, stats, settings, controls, credits).
import * as THREE from 'three';
import { G } from './game.js';
import { clamp, fmtMoney, fmtTime } from './util.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, parent, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; if (parent) parent.appendChild(e); return e; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const BLIP = {
  mission: '#d0103a', target: '#ffd23a', checkpoint: '#ffd23a', mvehicle: '#3fa9ff', police: '#3060ff', ramp: '#f39c12', home: '#2ecc71', weapon: '#f39c12', health: '#40ff70',
  repair: '#ffffff', hospital: '#ff4d4d', policeSt: '#5b8cff', waypoint: '#c86bff', fuel: '#bbbbbb',
};

export class HUD {
  constructor() {
    const root = $('hud');
    this.root = root;
    root.innerHTML = `
      <div id="hTop"><div id="hClock">12:00</div><div id="hMoney">0 BYN</div><div id="hWeapon"></div><div id="hStars"></div><div id="hCounters"></div></div>
      <div id="hToast"></div><div id="hHint"></div>
      <div id="hRadio"><b></b><span></span></div>
      <div id="hBig"><div class="t"></div><div class="s"></div></div>
      <div id="hObjective"></div><div id="hSub"></div>
      <div id="hMini"><canvas id="miniCv" width="230" height="230"></canvas><div id="hMiniBar"><i class="hp"></i></div></div>
      <div id="hSpeed"><div class="v">0</div><div class="u">км/ч</div><div class="g"><i></i></div><div class="d"></div></div>
      <div id="hVeh"></div><div id="hArea"></div>
      <div id="hDamage"></div><div id="hFade"></div>
      <div id="hBubbles"></div>
      <div id="hFps"></div>
      <div id="hCross"></div>`;
    this.mini = $('miniCv');
    this.mctx = this.mini.getContext('2d');
    this.stars = [];
    for (let i = 0; i < 5; i++) this.stars.push(el('span', 'star', $('hStars'), '★'));
    this.bubbleEls = [];
    for (let i = 0; i < 6; i++) this.bubbleEls.push(el('div', 'bubble', $('hBubbles')));
    this.cache = {};
    this.toastT = 0; this.hintT = 0; this.bigT = 0; this.subT = 0; this.vehT = 0; this.areaT = 0; this.radioT = 0;
    this.dmg = 0;
    this.area = '';
    this.areaCheck = 0;
    this.route = null; this.routeT = 0; this.routeKey = '';
    this.menuOpen = false;
    this.fpsAcc = 0; this.fpsN = 0;
    this.buildMenu();
    this.legendPlaces();
  }

  set(id, v, prop = 'textContent') { if (this.cache[id] !== v) { this.cache[id] = v; $(id)[prop] = v; } }
  show(id, on) { const e = $(id); const v = on ? '1' : '0'; if (e.dataset.vis !== v) { e.dataset.vis = v; e.classList.toggle('on', !!on); } }

  // ---------------------------------------------------------------- messages
  toast(text, t = 3.5) { $('hToast').textContent = text; this.toastT = t; this.show('hToast', true); }
  hint(text, t = 2) { $('hHint').textContent = text; this.hintT = t; this.show('hHint', true); }
  big(title, sub = '', t = 3, style = '') {
    const b = $('hBig');
    b.className = style;
    b.querySelector('.t').textContent = title;
    b.querySelector('.s').textContent = sub;
    this.bigT = t; this.show('hBig', true);
  }
  subtitle(text, t = 3) { $('hSub').textContent = text; this.subT = t; this.show('hSub', !!text); if (text && G.voice) G.voice.line(text); }
  objective(text) { $('hObjective').textContent = text; this.show('hObjective', !!text); }
  vehicleName(n) { $('hVeh').textContent = n; this.vehT = 3; this.show('hVeh', true); }
  radio(name, color, tag) {
    const r = $('hRadio');
    r.querySelector('b').textContent = name;
    r.querySelector('b').style.color = color;
    r.querySelector('span').textContent = tag || '';
    this.radioT = tag ? 5 : 2.5;
    this.show('hRadio', true);
  }
  flashDamage(k) { this.dmg = Math.min(1, this.dmg + k); }
  dropBubble() { /* bubbles are rebuilt every frame */ }
  fade(on) { this.show('hFade', on); }

  // ---------------------------------------------------------------- per frame
  update(dt) {
    const pl = G.player;
    const s = G.settings;
    if (this.toastT > 0 && (this.toastT -= dt) <= 0) this.show('hToast', false);
    if (this.hintT > 0 && (this.hintT -= dt) <= 0) this.show('hHint', false);
    if (this.bigT > 0 && (this.bigT -= dt) <= 0) this.show('hBig', false);
    if (this.subT > 0 && (this.subT -= dt) <= 0) this.show('hSub', false);
    if (this.vehT > 0 && (this.vehT -= dt) <= 0) this.show('hVeh', false);
    if (this.areaT > 0 && (this.areaT -= dt) <= 0) this.show('hArea', false);
    if (this.radioT > 0 && (this.radioT -= dt) <= 0) this.show('hRadio', false);
    this.dmg = Math.max(0, this.dmg - dt * 1.5);
    $('hDamage').style.opacity = this.dmg.toFixed(2);
    this.set('hClock', G.sky.timeString());
    this.set('hMoney', fmtMoney(G.money));
    const w = G.police.wanted;
    const flash = G.police.escapeT > 0 && !G.police.seen && w > 0 ? Math.floor(G.now * 3) % 2 === 0 : false;
    for (let i = 0; i < 5; i++) {
      const on = i < w;
      const cls = 'star' + (on ? ' on' : '') + (on && (flash || G.police.flash > 0 && Math.floor(G.now * 6) % 2) ? ' blink' : '');
      if (this.stars[i].className !== cls) this.stars[i].className = cls;
    }
    this.show('hStars', w > 0 || G.police.flash > 0);
    const hp = clamp(pl.health / 100, 0, 1);
    const hb = $('hMiniBar').firstChild;
    const hw = (hp * 100).toFixed(1) + '%';
    if (hb.style.width !== hw) hb.style.width = hw;
    hb.classList.toggle('low', hp < 0.3);
    // counters (mission)
    const lines = G.missions.hudLines();
    const ctext = lines.join('\n');
    if (this.cache.counters !== ctext) { this.cache.counters = ctext; $('hCounters').innerHTML = lines.map((l) => '<div>' + esc(l) + '</div>').join(''); }
    // speedometer
    const v = pl.vehicle;
    this.show('hSpeed', !!v && G.state === 'play');
    if (v) {
      const kmh = Math.round(Math.abs(v.fwdSpeed) * 3.6);
      const sp = $('hSpeed');
      sp.querySelector('.v').textContent = kmh;
      sp.querySelector('.g i').style.width = (clamp(v.hp / v.maxHp, 0, 1) * 100).toFixed(0) + '%';
      sp.querySelector('.g i').className = v.hp < v.maxHp * 0.35 ? 'low' : '';
      sp.querySelector('.d').textContent = (v.fwdSpeed < -0.5 ? 'R' : 'D' + v.gear) + (G.audio.radio && G.audio.radio.station >= 0 ? '  ♪ ' + G.audio.radio.stationName : '');
    }
    // area / street name
    this.areaCheck -= dt;
    if (this.areaCheck <= 0) {
      this.areaCheck = 1.0;
      const a = this.areaName(pl.x, pl.z);
      if (a && a !== this.area) { this.area = a; $('hArea').textContent = a; this.areaT = 3.5; this.show('hArea', true); }
    }
    // fps
    if (s.showFps) {
      this.fpsAcc += dt; this.fpsN++;
      if (this.fpsAcc > 0.5) { $('hFps').textContent = Math.round(this.fpsN / this.fpsAcc) + ' FPS'; this.fpsAcc = 0; this.fpsN = 0; }
    }
    this.show('hFps', s.showFps);
    const armed = G.weapons && G.weapons.armed && !pl.vehicle;
    this.show('hCross', !pl.vehicle && G.state === 'play' && (G.input.locked || armed));
    $('hCross').classList.toggle('gun', !!armed);
    if (G.weapons) this.set('hWeapon', G.weapons.cur === 'fist' ? '' : G.weapons.hudText());
    this.drawMini(dt);
    this.drawBubbles();
  }

  areaName(x, z) {
    // nearest street within 40 m, else district / landmark
    let best = null, bd = 32;
    for (const s of G.data.streets) {
      const p = s.p;
      for (let i = 0; i < p.length - 2; i += 2) {
        const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
        if (Math.abs(ax - x) > 300 && Math.abs(bx - x) > 300) continue;
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        let t = ((x - ax) * dx + (z - az) * dz) / l2; t = clamp(t, 0, 1);
        const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
        if (d < bd) { bd = d; best = s.n; }
      }
    }
    if (best) return best;
    let lm = null, ld = Infinity;
    for (const l of G.data.landmarks) { const d = Math.hypot(l.x - x, l.z - z); if (d < l.r + 40 && d < ld) { ld = d; lm = l.title; } }
    if (lm) return lm;
    let dn = null; ld = 900;
    for (const d of G.data.districts) { const dd = Math.hypot(d.x - x, d.z - z); if (dd < ld) { ld = dd; dn = d.n; } }
    return dn || 'Глубокое';
  }

  // ---------------------------------------------------------------- GPS route
  gpsTarget() {
    const mt = G.missions.gpsTarget;
    if (mt) return { x: mt.x, z: mt.z };
    return G.waypoint;
  }
  updateRoute(dt) {
    const t = this.gpsTarget();
    const pl = G.player;
    this.routeT -= dt;
    if (!t) { this.route = null; return; }
    if (Math.hypot(t.x - pl.x, t.z - pl.z) < 25) { this.route = null; if (G.waypoint && t === G.waypoint) G.waypoint = null; return; }
    const key = Math.round(t.x) + ',' + Math.round(t.z);
    if (this.routeT > 0 && key === this.routeKey) return;
    this.routeT = 1.5; this.routeKey = key;
    const v = pl.vehicle;
    const r = G.graph.route(pl.x, pl.z, t.x, t.z, v ? Math.sin(v.h) : 0, v ? Math.cos(v.h) : 0, 150);
    this.route = r ? r.pts : null;
  }

  // ---------------------------------------------------------------- minimap
  drawMini(dt) {
    this.updateRoute(dt);
    const ctx = this.mctx, cv = this.mini;
    const W = cv.width, R = W / 2;
    const pl = G.player;
    const m = G.data.map;
    const img = G.mapImg;
    const sp = pl.vehicle ? pl.vehicle.speed : 0;
    const target = clamp(0.85 - sp * 0.012, 0.42, 0.85);
    this.zoom = this.zoom ? this.zoom + (target - this.zoom) * Math.min(1, dt * 1.5) : target;
    const s = this.zoom; // px per metre
    const yaw = G.cam.yaw + (pl.vehicle ? G.cam.lookYaw : 0);
    const th = -Math.PI / 2 - Math.atan2(Math.cos(yaw), Math.sin(yaw));
    ctx.clearRect(0, 0, W, W);
    ctx.save();
    ctx.beginPath(); ctx.arc(R, R, R - 3, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#3c5a2c'; ctx.fillRect(0, 0, W, W);
    ctx.translate(R, R);
    ctx.rotate(th);
    const ppx = (pl.x - m.x0) / m.mpp, ppy = (pl.z - m.z0) / m.mpp;
    const k = m.mpp * s;
    const rr = (R * 1.5) / k;
    const sx = Math.max(0, ppx - rr), sy = Math.max(0, ppy - rr);
    const ex = Math.min(m.w, ppx + rr), ey = Math.min(m.h, ppy + rr);
    if (img && ex > sx && ey > sy) ctx.drawImage(img, sx, sy, ex - sx, ey - sy, (sx - ppx) * k, (sy - ppy) * k, (ex - sx) * k, (ey - sy) * k);
    // GPS route
    if (this.route) {
      ctx.strokeStyle = 'rgba(208,16,58,0.92)'; ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      const p = this.route;
      for (let i = 0; i < p.length; i += 2) { const x = (p[i] - pl.x) * s, y = (p[i + 1] - pl.z) * s; if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke();
    }
    ctx.restore();
    // blips (unrotated canvas coords)
    const cs = Math.cos(th), sn = Math.sin(th);
    const toMini = (x, z) => { const dx = (x - pl.x) * s, dz = (z - pl.z) * s; return [R + dx * cs - dz * sn, R + dx * sn + dz * cs]; };
    const drawBlip = (x, z, color, label, clampEdge, shape) => {
      let [bx, by] = toMini(x, z);
      const dx = bx - R, dy = by - R, d = Math.hypot(dx, dy);
      const lim = R - 12;
      if (d > lim) { if (!clampEdge) return; bx = R + (dx / d) * lim; by = R + (dy / d) * lim; }
      ctx.save();
      ctx.fillStyle = color; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
      ctx.beginPath();
      if (shape === 'sq') ctx.rect(bx - 5, by - 5, 10, 10); else ctx.arc(bx, by, label ? 8 : 6, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      if (label) { ctx.fillStyle = '#fff'; ctx.font = 'bold 10px GGCond, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, bx, by + 0.5); }
      ctx.restore();
    };
    for (const p of this.places) if (p.kind === 'home') drawBlip(p.x, p.z, BLIP.home, p.label, true, 'sq'); else if (Math.hypot(p.x - pl.x, p.z - pl.z) < 500) drawBlip(p.x, p.z, BLIP[p.kind], p.label, false, 'sq');
    if (G.weapons) for (const b of G.weapons.blips()) if (Math.hypot(b.x - pl.x, b.z - pl.z) < 160) drawBlip(b.x, b.z, BLIP[b.kind], b.kind === 'health' ? '+' : 'О', false);
    for (const b of G.missions.blips()) drawBlip(b.x, b.z, b.done ? '#8a6a70' : BLIP[b.kind] || '#fff', b.label, b.kind !== 'ramp' && !b.done, b.kind === 'ramp' ? 'sq' : null);
    if (G.waypoint) drawBlip(G.waypoint.x, G.waypoint.z, BLIP.waypoint, 'W', true);
    const blink = Math.floor(G.now * 4) % 2;
    for (const u of G.vehicles) if (u.police && u.driver === 'ai' && !u.dead && (u.siren || Math.hypot(u.x - pl.x, u.z - pl.z) < 150)) drawBlip(u.x, u.z, u.siren ? (blink ? '#3060ff' : '#ff3030') : '#5b8cff', null, false);
    // player arrow
    const ph = pl.vehicle ? pl.vehicle.h : pl.h;
    const a = th + Math.atan2(Math.cos(ph), Math.sin(ph));
    ctx.save();
    ctx.translate(R, R); ctx.rotate(a + Math.PI / 2);
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    // north marker
    const [nx, ny] = (() => { const ang = th - Math.PI / 2; return [R + Math.cos(ang) * (R - 14), R + Math.sin(ang) * (R - 14)]; })();
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.beginPath(); ctx.arc(nx, ny, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 11px GGCond, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('С', nx, ny + 0.5);
    // ring
    ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(R, R, R - 3, 0, Math.PI * 2); ctx.stroke();
    if (G.police.wanted > 0) { ctx.strokeStyle = blink ? 'rgba(48,96,255,0.9)' : 'rgba(255,48,48,0.9)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(R, R, R - 6, 0, Math.PI * 2); ctx.stroke(); }
  }

  legendPlaces() {
    const P = G.wd.places;
    this.places = [];
    for (const r of P.repair) this.places.push({ x: r[1], z: r[2], kind: 'repair', label: 'П', name: 'Покраска / ремонт: ' + (r[0] || 'СТО') });
    for (const r of P.hospital) this.places.push({ x: r[1], z: r[2], kind: 'hospital', label: '+', name: r[0] });
    for (const r of P.police) this.places.push({ x: r[1], z: r[2], kind: 'policeSt', label: 'М', name: r[0] });
    for (const r of P.fuel) this.places.push({ x: r[1], z: r[2], kind: 'fuel', label: 'А', name: r[0] || 'АЗС' });
    this.places.push({ x: 1165, z: -92, kind: 'home', label: 'Д', name: 'Дом на Горького, 16А' });
  }

  // ---------------------------------------------------------------- speech bubbles
  drawBubbles() {
    const cam = G.camera;
    const pl = G.player;
    const v3 = this._v3 || (this._v3 = new THREE.Vector3());
    const list = [];
    for (const p of G.peds.list) if (p.bubble && p.state !== 'passenger') { const d = Math.hypot(p.x - pl.x, p.z - pl.z); if (d < 28) list.push([d, p]); }
    list.sort((a, b) => a[0] - b[0]);
    const W = window.innerWidth, H = window.innerHeight;
    for (let i = 0; i < this.bubbleEls.length; i++) {
      const e = this.bubbleEls[i];
      const it = list[i];
      if (!it || G.state !== 'play') { if (e.style.display !== 'none') e.style.display = 'none'; continue; }
      const p = it[1];
      v3.set(p.x, p.y + 2.15, p.z).project(cam);
      if (v3.z > 1 || Math.abs(v3.x) > 1.1 || Math.abs(v3.y) > 1.1) { e.style.display = 'none'; continue; }
      e.style.display = 'block';
      if (e.textContent !== p.bubble.text) e.textContent = p.bubble.text;
      e.style.transform = `translate(${((v3.x + 1) / 2) * W}px, ${((1 - v3.y) / 2) * H}px) translate(-50%, -100%)`;
      e.style.opacity = String(clamp(1 - it[0] / 28, 0.35, 1));
    }
  }

  // ================================================================ pause menu
  buildMenu() {
    const m = $('menu');
    m.innerHTML = `
      <div class="mHead"><div class="logo-s">GRAND THEFT <b>GLUBOKOYE</b></div>
        <div class="tabs"><button data-t="map">Карта</button><button data-t="missions">Миссии</button><button data-t="stats">Статистика</button><button data-t="settings">Настройки</button><button data-t="controls">Управление</button><button data-t="about">Об игре</button></div></div>
      <div class="mBody">
        <div class="page" id="p-map"><canvas id="bigMap"></canvas><div class="mapHelp">Колесо — масштаб, перетаскивание — сдвиг, клик — поставить метку GPS, правый клик — убрать метку</div><div id="mapLegend"></div></div>
        <div class="page" id="p-missions"></div>
        <div class="page" id="p-stats"></div>
        <div class="page" id="p-settings"></div>
        <div class="page" id="p-controls"></div>
        <div class="page" id="p-about"></div>
      </div>
      <div class="mFoot"><button id="mResume">Продолжить</button><button id="mSave">Сохранить</button><button id="mTitle">Главное меню</button></div>`;
    m.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => this.tab(b.dataset.t)));
    $('mResume').onclick = () => G.game.resume();
    $('mSave').onclick = () => { G.game.save(true); };
    $('mTitle').onclick = () => G.game.toTitle();
    this.mapCv = $('bigMap');
    this.mapView = { cx: 0, cz: 0, s: 0.35 };
    const cv = this.mapCv;
    let drag = null, moved = false;
    cv.addEventListener('mousedown', (e) => { drag = { x: e.clientX, y: e.clientY, cx: this.mapView.cx, cz: this.mapView.cz }; moved = false; });
    window.addEventListener('mousemove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
      this.mapView.cx = drag.cx - dx / this.mapView.s; this.mapView.cz = drag.cz - dy / this.mapView.s;
      this.drawBigMap();
    });
    window.addEventListener('mouseup', (e) => {
      if (drag && !moved && e.target === cv) {
        const r = cv.getBoundingClientRect();
        const x = this.mapView.cx + (e.clientX - r.left - r.width / 2) / this.mapView.s;
        const z = this.mapView.cz + (e.clientY - r.top - r.height / 2) / this.mapView.s;
        if (e.button === 2) G.waypoint = null; else G.waypoint = { x, z };
        this.routeT = 0;
        this.drawBigMap();
      }
      drag = null;
    });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('wheel', (e) => { e.preventDefault(); this.mapView.s = clamp(this.mapView.s * (e.deltaY > 0 ? 0.85 : 1.18), 0.08, 3); this.drawBigMap(); }, { passive: false });
    this.buildSettings();
    $('p-controls').innerHTML = `
      <div class="cols"><div><h3>Пешком</h3><table>
      <tr><td>W A S D / стрелки</td><td>Ходьба</td></tr><tr><td>Shift</td><td>Бег</td></tr><tr><td>Пробел</td><td>Прыжок</td></tr>
      <tr><td>ЛКМ / Ctrl / X</td><td>Удар / выстрел</td></tr><tr><td>ПКМ</td><td>Прицелиться</td></tr><tr><td>1–5, колесо</td><td>Оружие</td></tr><tr><td>F / Enter</td><td>Сесть в машину (угнать)</td></tr><tr><td>Мышь, Q / E</td><td>Камера</td></tr></table></div>
      <div><h3>За рулём</h3><table>
      <tr><td>W / S</td><td>Газ / тормоз, задний ход</td></tr><tr><td>A / D</td><td>Руль</td></tr><tr><td>Пробел</td><td>Ручник (дрифт)</td></tr>
      <tr><td>H</td><td>Сигнал</td></tr><tr><td>Q / E</td><td>Радиостанция</td></tr><tr><td>G</td><td>Мигалка (в милицейской машине)</td></tr><tr><td>F / Enter</td><td>Выйти</td></tr><tr><td>C</td><td>Вид камеры</td></tr></table></div>
      <div><h3>Общее</h3><table>
      <tr><td>M</td><td>Карта</td></tr><tr><td>Esc / P</td><td>Пауза</td></tr><tr><td>F2</td><td>Сохранить</td></tr><tr><td>F11</td><td>Полный экран</td></tr></table>
      <h3>Геймпад</h3><table><tr><td>Левый стик</td><td>Движение / руль</td></tr><tr><td>RT / LT</td><td>Газ / тормоз</td></tr><tr><td>A</td><td>Прыжок / ручник</td></tr><tr><td>B</td><td>Удар</td></tr><tr><td>Y</td><td>Сесть / выйти</td></tr><tr><td>LB / D-pad</td><td>Радио</td></tr><tr><td>Start</td><td>Пауза</td></tr></table></div></div>`;
    $('p-about').innerHTML = `
      <h3>Grand Theft Glubokoye</h3>
      <p>Пародийная игра-песочница в духе классических GTA, действие которой происходит в настоящем городе Глубокое (Витебская область, Беларусь). Улицы, дома, озёра, храмы, памятники, остановки, фонари и деревья построены по данным OpenStreetMap — город можно узнать.</p>
      <p>Все машины, радиостанции, реклама и персонажи вымышлены. Насилие — мультяшное: прохожие падают и встают, оружия нет.</p>
      <p><b>Данные карты © участники OpenStreetMap</b>, лицензия ODbL (openstreetmap.org/copyright).<br>Движок: three.js (MIT). Шрифты: DejaVu (свободная лицензия). Звук и музыка синтезируются в реальном времени.</p>
      <p>Подсказки: собирайте 30 вишенок, ищите 8 трамплинов для уникальных прыжков, перекрашивайте машину в «Покраске», чтобы сбросить розыск.</p>`;
  }

  buildSettings() {
    const s = G.settings;
    const p = $('p-settings');
    p.innerHTML = `
      <div class="set"><label>Качество графики</label><select id="sQuality"><option value="low">Низкое</option><option value="medium">Среднее</option><option value="high">Высокое</option></select></div>
      <div class="set"><label>Громкость</label><input type="range" id="sVolume" min="0" max="1" step="0.05"></div>
      <div class="set"><label>Музыка (радио)</label><input type="range" id="sMusic" min="0" max="1" step="0.05"></div>
      <div class="set"><label>Звуки</label><input type="range" id="sSfx" min="0" max="1" step="0.05"></div>
      <div class="set"><label>Чувствительность мыши</label><input type="range" id="sMouse" min="0.2" max="3" step="0.1"></div>
      <div class="set"><label>Инвертировать мышь по Y</label><input type="checkbox" id="sInvert"></div>
      <div class="set"><label>Поле зрения</label><input type="range" id="sFov" min="55" max="95" step="1"></div>
      <div class="set"><label>Машин на дорогах</label><input type="range" id="sTraffic" min="0" max="50" step="1"></div>
      <div class="set"><label>Прохожих</label><input type="range" id="sPeds" min="0" max="60" step="1"></div>
      <div class="set"><label>Скорость времени суток</label><select id="sTime"><option value="0">Остановить</option><option value="0.5">Медленно</option><option value="1">Обычно</option><option value="3">Быстро</option></select></div>
      <div class="set"><label>Время суток</label><select id="sHour"><option value="">—</option><option value="7">Утро</option><option value="13">День</option><option value="19.5">Закат</option><option value="23">Ночь</option></select></div>
      <div class="set"><label>Сезон</label><select id="sSeason"><option value="summer">Лето</option><option value="winter">Зима</option></select></div>
      <div class="set"><label>Погода</label><select id="sWeather"><option value="clear">Ясно</option><option value="rain">Дождь</option><option value="snow">Снег</option></select></div>
      <div class="set"><label>Показывать FPS</label><input type="checkbox" id="sFps"></div>
      <div class="set"><label>Озвучка реплик (голос Windows)</label><input type="checkbox" id="sVoice"></div>
      <div class="set"><label>Голоса жителей</label><input type="range" id="sPedVoice" min="0" max="1" step="0.05"></div>
      <div class="set note">Качество «Низкое» отключает тени и уменьшает дальность прорисовки — для слабых компьютеров.</div>`;
    const bind = (id, key, conv, after) => {
      const e = $(id);
      if (e.type === 'checkbox') e.checked = !!s[key]; else e.value = String(s[key]);
      e.addEventListener(e.tagName === 'SELECT' || e.type === 'checkbox' ? 'change' : 'input', () => {
        s[key] = e.type === 'checkbox' ? e.checked : conv ? conv(e.value) : e.value;
        if (after) after();
        G.game.saveSettings();
      });
    };
    bind('sQuality', 'quality', null, () => G.game.applyQuality());
    bind('sVolume', 'volume', Number, () => G.audio.applyVolume());
    bind('sMusic', 'music', Number, () => G.audio.applyVolume());
    bind('sSfx', 'sfx', Number, () => G.audio.applyVolume());
    bind('sMouse', 'mouse', Number);
    bind('sInvert', 'invertY');
    bind('sFov', 'fov', Number);
    bind('sTraffic', 'traffic', Number);
    bind('sPeds', 'peds', Number);
    bind('sTime', 'timeSpeed', Number, () => { G.timeSpeed = s.timeSpeed / 60; });
    bind('sFps', 'showFps');
    bind('sVoice', 'voice', null, () => { if (!G.settings.voice && G.voice) G.voice.cancel(); });
    bind('sPedVoice', 'pedVoice', Number, () => { if (!G.settings.pedVoice && G.voice) G.voice.stopPeds('settings'); });
    $('sHour').addEventListener('change', (e) => { if (e.target.value) { G.time = Number(e.target.value); } e.target.value = ''; });
    $('sSeason').value = G.winter ? 'winter' : 'summer';
    $('sSeason').addEventListener('change', (e) => G.game.setSeason(e.target.value === 'winter'));
    $('sWeather').addEventListener('change', (e) => { G.sky.setWeather(e.target.value); G.sky._weatherTimer = 900; });
  }

  tab(t) {
    this.curTab = t;
    document.querySelectorAll('#menu .tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    document.querySelectorAll('#menu .page').forEach((p) => p.classList.toggle('on', p.id === 'p-' + t));
    if (t === 'map') { const pl = G.player; this.mapView.cx = pl.x; this.mapView.cz = pl.z; requestAnimationFrame(() => this.drawBigMap()); }
    if (t === 'missions') this.fillMissions();
    if (t === 'stats') this.fillStats();
    if (t === 'settings') { $('sSeason').value = G.winter ? 'winter' : 'summer'; $('sWeather').value = G.sky.weather; }
  }

  openMenu(t = 'map') { this.menuOpen = true; $('menu').classList.add('on'); this.tab(t); }
  closeMenu() { this.menuOpen = false; $('menu').classList.remove('on'); }

  fillMissions() {
    const done = G.progress.missions;
    const rows = G.missions.defs.map((d) => {
      const ok = done.includes(d.id);
      return `<div class="mis ${ok ? 'done' : ''}"><div class="mt"><span class="mi">${esc(d.title[0])}</span>${esc(d.title)} <small>— ${esc(d.who)}</small></div><div class="md">${esc(d.brief)}</div><div class="mr">${ok ? '✔ выполнена' : 'Награда: ' + fmtMoney(d.reward)}</div></div>`;
    });
    $('p-missions').innerHTML = `<div class="prog">Миссии: ${done.length}/${G.missions.defs.length} • Вишенки: ${G.progress.cherries.length}/${G.missions.cherries.length} • Уникальные прыжки: ${G.progress.jumps.length}/${G.missions.jumps.length}</div>` + rows.join('') +
      '<p class="note">Маркеры миссий — красные круги с буквой на карте и мини-карте. Подойдите к маркеру, чтобы начать.</p>';
  }
  fillStats() {
    const st = G.stats;
    const pct = Math.round(((G.progress.missions.length / G.missions.defs.length) * 60 + (G.progress.cherries.length / G.missions.cherries.length) * 25 + (G.progress.jumps.length / G.missions.jumps.length) * 15));
    const row = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;
    $('p-stats').innerHTML = `<table class="stats">
      ${row('Прогресс игры', pct + '%')}${row('Деньги', fmtMoney(G.money))}${row('Время в игре', fmtTime(st.playTime))}
      ${row('Проехано', (st.distance / 1000).toFixed(1) + ' км')}${row('Угнано машин', st.stolen)}${row('Сбито с ног прохожих', st.knocked)}
      ${row('Самый длинный прыжок', (st.jumps || 0) + ' м')}${row('Задержаний', st.busted)}${row('«Потрачено»', st.wasted)}
      ${row('Миссий выполнено', G.progress.missions.length + ' / ' + G.missions.defs.length)}${row('Вишенок собрано', G.progress.cherries.length + ' / ' + G.missions.cherries.length)}
      ${row('Уникальных прыжков', G.progress.jumps.length + ' / ' + G.missions.jumps.length)}</table>`;
  }

  drawBigMap() {
    const cv = this.mapCv;
    const r = cv.getBoundingClientRect();
    if (r.width < 10) return;
    if (cv.width !== Math.round(r.width) || cv.height !== Math.round(r.height)) { cv.width = Math.round(r.width); cv.height = Math.round(r.height); }
    const ctx = cv.getContext('2d');
    const m = G.data.map, V = this.mapView;
    const W = cv.width, H = cv.height;
    ctx.fillStyle = '#2b3d22'; ctx.fillRect(0, 0, W, H);
    const k = V.s * m.mpp;
    const ox = W / 2 - (V.cx - m.x0) * V.s, oy = H / 2 - (V.cz - m.z0) * V.s;
    if (G.mapImg) ctx.drawImage(G.mapImg, ox, oy, m.w * k, m.h * k);
    const P = (x, z) => [W / 2 + (x - V.cx) * V.s, H / 2 + (z - V.cz) * V.s];
    if (this.route) {
      ctx.strokeStyle = 'rgba(208,16,58,0.9)'; ctx.lineWidth = 4; ctx.beginPath();
      for (let i = 0; i < this.route.length; i += 2) { const [x, y] = P(this.route[i], this.route[i + 1]); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke();
    }
    const dot = (x, z, color, label, size = 9, sq) => {
      const [px, py] = P(x, z);
      ctx.fillStyle = color; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
      ctx.beginPath(); if (sq) ctx.rect(px - size * 0.7, py - size * 0.7, size * 1.4, size * 1.4); else ctx.arc(px, py, size, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (label) { ctx.fillStyle = '#fff'; ctx.font = 'bold 11px GGCond, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, px, py + 0.5); }
    };
    // labels for landmarks when zoomed in
    if (V.s > 0.5) {
      ctx.font = 'bold 12px GGCond, sans-serif'; ctx.textAlign = 'center';
      for (const l of G.data.landmarks) { const [x, y] = P(l.x, l.z); ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(l.title, x + 1, y - 13); ctx.fillStyle = '#ffe9a8'; ctx.fillText(l.title, x, y - 14); }
    }
    for (const p of this.places) dot(p.x, p.z, BLIP[p.kind], p.label, 7, true);
    for (const b of G.missions.blips()) dot(b.x, b.z, b.done ? '#8a6a70' : BLIP[b.kind] || '#fff', b.label, 10);
    if (G.waypoint) dot(G.waypoint.x, G.waypoint.z, BLIP.waypoint, 'W', 9);
    const pl = G.player;
    const [px, py] = P(pl.x, pl.z);
    const h = pl.vehicle ? pl.vehicle.h : pl.h;
    ctx.save(); ctx.translate(px, py); ctx.rotate(Math.atan2(Math.cos(h), Math.sin(h)) + Math.PI / 2);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(8, 9); ctx.lineTo(0, 5); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    $('mapLegend').innerHTML = [['home', 'Ваш дом (Горького, 16А)'], ['mission', 'Миссия'], ['repair', 'Покраска / СТО'], ['hospital', 'Больница'], ['policeSt', 'Милиция'], ['fuel', 'АЗС'], ['waypoint', 'Метка GPS']]
      .map(([k2, n]) => `<span><i style="background:${BLIP[k2]}"></i>${n}</span>`).join('') + '<span class="attr">© участники OpenStreetMap</span>';
  }
}
