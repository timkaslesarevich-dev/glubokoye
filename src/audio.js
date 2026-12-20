// All sound is synthesised with WebAudio: engines, tyres, horns, sirens, crashes, UI jingles and four procedural radio stations.
import { G } from './game.js';
import { clamp, RNG } from './util.js';

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class Audio {
  constructor() { this.ctx = null; this.ok = false; }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { this.ctx = null; return; }
    const c = this.ctx;
    this.master = c.createGain();
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.connect(this.master);
    this.musicBus = c.createGain(); this.musicBus.connect(this.master);
    this.applyVolume();
    // noise
    const len = c.sampleRate * 2;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // engine
    this.eng = { o1: c.createOscillator(), o2: c.createOscillator(), o3: c.createOscillator(), f: c.createBiquadFilter(), g: c.createGain(), am: c.createGain(), lfo: c.createOscillator(), lfoG: c.createGain() };
    const E = this.eng;
    E.o1.type = 'sawtooth'; E.o2.type = 'square'; E.o3.type = 'sine';
    E.f.type = 'lowpass'; E.f.frequency.value = 600; E.f.Q.value = 2;
    E.g.gain.value = 0;
    const shaper = c.createWaveShaper(); shaper.curve = distCurve(6);
    const m1 = c.createGain(); m1.gain.value = 0.32; const m2 = c.createGain(); m2.gain.value = 0.18; const m3 = c.createGain(); m3.gain.value = 0.5;
    E.o1.connect(m1); E.o2.connect(m2); E.o3.connect(m3);
    m1.connect(shaper); m2.connect(shaper); m3.connect(E.f); shaper.connect(E.f);
    E.f.connect(E.am); E.am.connect(E.g); E.g.connect(this.sfx);
    E.lfo.type = 'sine'; E.lfo.frequency.value = 12; E.lfoG.gain.value = 0.25; E.lfo.connect(E.lfoG); E.lfoG.connect(E.am.gain); E.am.gain.value = 0.75;
    for (const o of [E.o1, E.o2, E.o3, E.lfo]) o.start();
    // tyre screech, wind
    this.screech = this.loopNoise('bandpass', 1900, 7, 0);
    this.wind = this.loopNoise('lowpass', 420, 0.7, 0);
    this.water = this.loopNoise('lowpass', 900, 1, 0);
    // siren
    this.sir = { o: c.createOscillator(), f: c.createBiquadFilter(), g: c.createGain() };
    this.sir.o.type = 'sawtooth'; this.sir.f.type = 'bandpass'; this.sir.f.frequency.value = 1400; this.sir.f.Q.value = 0.8; this.sir.g.gain.value = 0;
    this.sir.o.connect(this.sir.f); this.sir.f.connect(this.sir.g); this.sir.g.connect(this.sfx); this.sir.o.start();
    this.radio = new Radio(this, this.musicBus);
    this.ok = true;
  }

  applyVolume() {
    if (!this.ctx) return;
    const s = G.settings;
    this.master.gain.value = s.volume;
    this.sfx.gain.value = s.sfx;
    this.musicBus.gain.value = s.music;
  }

  loopNoise(type, freq, q, gain) {
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.value = gain;
    src.connect(f); f.connect(g); g.connect(this.sfx); src.start();
    return { src, f, g };
  }

  // distance attenuation relative to the listener (camera)
  att(x, z, range = 90) {
    if (x === undefined) return 1;
    const cam = G.camera.position;
    const d = Math.hypot(cam.x - x, cam.z - z);
    return clamp(1 - d / range, 0, 1) ** 2;
  }

  tone(type, f0, f1, t0, dur, vol, dest = this.sfx, filt = 0) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    if (filt) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filt; o.connect(f); f.connect(g); } else o.connect(g);
    g.connect(dest);
    o.start(t0); o.stop(t0 + dur + 0.05);
    return o;
  }
  burst(type, freq, q, t0, dur, vol, dest = this.sfx, f1 = 0) {
    const c = this.ctx;
    const s = c.createBufferSource(); s.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t0, Math.random() * 1.5); s.stop(t0 + dur + 0.05);
  }
  get t() { return this.ctx.currentTime; }

  // ---------------------------------------------------------------- one shots
  crash(k, x, z) { if (!this.ok) return; const a = this.att(x, z) * k; if (a < 0.01) return; const t = this.t; this.burst('lowpass', 2600, 0.7, t, 0.35 + k * 0.3, 0.9 * a, this.sfx, 400); this.tone('sine', 110, 45, t, 0.25, 0.8 * a); this.tone('square', 320 + Math.random() * 200, 180, t, 0.12, 0.08 * a, this.sfx, 2500); }
  thud(k = 0.5, x, z) { if (!this.ok) return; const a = this.att(x, z) * k; const t = this.t; this.tone('sine', 140, 50, t, 0.18, 0.7 * a); this.burst('lowpass', 900, 1, t, 0.12, 0.4 * a); }
  punch() { if (!this.ok) return; const t = this.t; this.tone('sine', 180, 60, t, 0.12, 0.7); this.burst('bandpass', 1500, 1.2, t, 0.06, 0.5); }
  swish() { if (!this.ok) return; this.burst('bandpass', 2400, 2, this.t, 0.12, 0.12, this.sfx, 900); }
  jump() { if (!this.ok) return; this.burst('lowpass', 600, 1, this.t, 0.1, 0.12); }
  explosion(x, z) { if (!this.ok) return; const a = Math.max(0.15, this.att(x, z, 220)); const t = this.t; this.burst('lowpass', 1400, 0.8, t, 2.2, 1.6 * a, this.sfx, 120); this.tone('sine', 70, 28, t, 1.4, 1.4 * a); this.burst('highpass', 3000, 0.5, t + 0.05, 0.6, 0.3 * a); }
  splash(k = 1) { if (!this.ok) return; this.burst('lowpass', 1800, 0.7, this.t, 0.8, 0.5 * k, this.sfx, 300); }
  door() { if (!this.ok) return; const t = this.t; this.tone('square', 90, 60, t, 0.07, 0.25, this.sfx, 600); this.burst('lowpass', 700, 1, t, 0.08, 0.35); }
  horn(v) { if (!this.ok) return; const a = this.att(v ? v.x : undefined, v ? v.z : undefined, 120); if (a < 0.01) return; const t = this.t; const low = v && (v.spec.bus || v.spec.truck) ? 0.7 : v && v.type === 'zapor' ? 1.25 : 1; this.tone('square', 415 * low, 415 * low, t, 0.34, 0.12 * a, this.sfx, 1800); this.tone('square', 522 * low, 522 * low, t, 0.34, 0.12 * a, this.sfx, 1800); }
  beep(n) { if (!this.ok) return; this.tone('square', n ? 1320 : 880, 0, this.t, n ? 0.5 : 0.22, 0.12, this.sfx, 4000); }
  gunshot(kind, x, z) {
    if (!this.ok) return;
    const a = x === undefined ? 1 : Math.max(0.05, this.att(x, z, 200));
    const t = this.t;
    if (kind === 'shotgun') { this.burst('lowpass', 2200, 0.6, t, 0.55, 1.4 * a, this.sfx, 180); this.tone('sine', 110, 35, t, 0.35, 1.2 * a); }
    else if (kind === 'rifle') { this.burst('bandpass', 1900, 0.7, t, 0.16, 1.1 * a); this.tone('sine', 150, 55, t, 0.12, 0.8 * a); this.burst('highpass', 4000, 0.5, t, 0.05, 0.4 * a); }
    else { this.burst('bandpass', 2600, 0.8, t, 0.2, 1.0 * a); this.tone('sine', 170, 60, t, 0.14, 0.8 * a); this.burst('highpass', 5000, 0.5, t, 0.04, 0.35 * a); }
  }
  dryFire() { if (!this.ok) return; this.tone('square', 1800, 900, this.t, 0.03, 0.08, this.sfx, 5000); }
  bark() { if (!this.ok) return; const t = this.t; for (let i = 0; i < 2; i++) { this.tone('sawtooth', 520, 330, t + i * 0.22, 0.1, 0.12, this.sfx, 1600); this.burst('bandpass', 900, 2, t + i * 0.22, 0.08, 0.15); } }
  coin() { if (!this.ok) return; const t = this.t; this.tone('square', 988, 0, t, 0.08, 0.12, this.sfx, 5000); this.tone('square', 1319, 0, t + 0.08, 0.25, 0.12, this.sfx, 5000); }
  pickup() { if (!this.ok) return; const t = this.t; [72, 76, 79, 84].forEach((m, i) => this.tone('triangle', mtof(m), 0, t + i * 0.07, 0.3, 0.22)); }
  spray() { if (!this.ok) return; this.burst('highpass', 4000, 0.5, this.t, 1.0, 0.25); this.coin(); }
  alarm() { if (!this.ok) return; const t = this.t; for (let i = 0; i < 8; i++) this.tone('square', i % 2 ? 700 : 950, 0, t + i * 0.25, 0.22, 0.09, this.sfx, 3000); }
  wantedUp() { if (!this.ok) return; const t = this.t; this.tone('sawtooth', 300, 600, t, 0.35, 0.06, this.sfx, 1500); }
  missionStart() { if (!this.ok) return; const t = this.t; [60, 67, 72].forEach((m, i) => this.tone('sawtooth', mtof(m), 0, t + i * 0.12, 0.5, 0.08, this.sfx, 2200)); }
  missionPassed() {
    if (!this.ok) return;
    const t = this.t;
    const mel = [[67, 0], [72, 0.15], [76, 0.3], [79, 0.45], [84, 0.62], [79, 0.95], [84, 1.1]];
    mel.forEach(([m, d]) => { this.tone('square', mtof(m), 0, t + d, 0.28, 0.07, this.sfx, 3000); this.tone('triangle', mtof(m - 12), 0, t + d, 0.3, 0.12); });
    [48, 55, 60].forEach((m) => this.tone('sawtooth', mtof(m), 0, t + 0.62, 1.4, 0.05, this.sfx, 1200));
  }
  missionFailed() { if (!this.ok) return; const t = this.t; [64, 63, 62, 58].forEach((m, i) => this.tone('sawtooth', mtof(m), 0, t + i * 0.22, 0.4, 0.07, this.sfx, 1500)); }
  wasted() { if (!this.ok) return; const t = this.t; this.tone('sine', 220, 55, t, 2.5, 0.5); this.burst('lowpass', 500, 1, t, 2.5, 0.3, this.sfx, 80); }
  busted() { if (!this.ok) return; const t = this.t; for (let i = 0; i < 4; i++) this.tone('square', i % 2 ? 660 : 880, 0, t + i * 0.3, 0.28, 0.08, this.sfx, 3000); }
  enterVehicle(v) { if (this.radio && !v.spec.tractor && !v.police) this.radio.on(); }
  exitVehicle() { if (this.radio) this.radio.off(); }
  radioNext() { if (this.radio) this.radio.cycle(1); }
  radioPrev() { if (this.radio) this.radio.cycle(-1); }

  // ---------------------------------------------------------------- continuous
  update(dt) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime;
    const pl = G.player;
    const v = pl.vehicle;
    const playing = G.state === 'play';
    const E = this.eng;
    if (v && playing && !v.exploded && !v.drowned) {
      const S = v.spec;
      const k = S.bus || S.truck ? 0.55 : S.tractor ? 0.42 : S.sport ? 1.25 : v.type === 'zapor' ? 1.35 : 1;
      const f = (v.rpm / 30) * k;
      E.o1.frequency.setTargetAtTime(f, t, 0.03);
      E.o2.frequency.setTargetAtTime(f * 0.5, t, 0.03);
      E.o3.frequency.setTargetAtTime(f * 0.25, t, 0.03);
      E.lfo.frequency.setTargetAtTime(f * 0.25, t, 0.05);
      const thr = Math.abs(v.inThrottle);
      E.f.frequency.setTargetAtTime(250 + thr * 1400 * k + v.rpm * 0.08, t, 0.05);
      E.g.gain.setTargetAtTime((0.14 + thr * 0.16) * (v.dead ? 0.5 : 1), t, 0.05);
      this.screech.g.gain.setTargetAtTime(v.onGround ? clamp(v.slip - 0.25, 0, 1) * 0.35 : 0, t, 0.05);
      this.wind.g.gain.setTargetAtTime(clamp((v.speed - 10) / 40, 0, 1) * 0.25, t, 0.2);
      this.water.g.gain.setTargetAtTime(v.inWater > 0.1 && v.speed > 1 ? 0.25 : 0, t, 0.1);
    } else {
      E.g.gain.setTargetAtTime(0, t, 0.1);
      this.screech.g.gain.setTargetAtTime(0, t, 0.05);
      this.wind.g.gain.setTargetAtTime(0, t, 0.2);
      this.water.g.gain.setTargetAtTime(pl.swimming && pl.speed > 0.5 && playing ? 0.15 : 0, t, 0.1);
    }
    // nearest siren
    let best = 0;
    for (const u of G.vehicles) {
      if (!u.siren || u.exploded) continue;
      const a = this.att(u.x, u.z, 220);
      if (a > best) best = a;
    }
    const wob = 0.5 + 0.5 * Math.sin(t * 2 * Math.PI * (G.police && G.police.wanted >= 3 ? 1.6 : 0.45));
    this.sir.o.frequency.setTargetAtTime(620 + 520 * wob, t, 0.02);
    this.sir.g.gain.setTargetAtTime(playing ? best * 0.14 : 0, t, 0.1);
    if (this.radio) this.radio.update(dt);
  }

  pauseAll(p) { if (p && G.voice) G.voice.cancel(); if (!this.ctx) return; if (p) this.ctx.suspend().catch(() => {}); else this.ctx.resume().catch(() => {}); }
}

function distCurve(k) {
  const n = 1024, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i * 2) / n - 1; c[i] = ((1 + k) * x) / (1 + k * Math.abs(x)); }
  return c;
}

// ================================================================== radio
const STATIONS = [
  { name: 'Вишня FM', tag: 'Вишня FM — самая сладкая волна Глубокого!', style: 'pop', bpm: 122, color: '#e0244a' },
  { name: 'Глубокое Рок', tag: 'Глубокое Рок: громче, чем трактор на рассвете!', style: 'rock', bpm: 150, color: '#f39c12' },
  { name: 'Ночное озеро', tag: 'Ночное озеро — тише воды, глубже Великого.', style: 'lofi', bpm: 80, color: '#5dade2' },
  { name: 'Народнае радыё', tag: 'Народнае радыё: песні, якія спявала бабуля.', style: 'folk', bpm: 116, color: '#58d68d' },
];
const ADS = [
  'Реклама: Сгущёнка «Глыбокая» — сладко, как вишня!', 'Реклама: СТО «Гаечка» — покрасим, починим, вопросов не зададим.',
  'Реклама: Пекарня «Бульбачка»: драники с пылу с жару!', 'Реклама: Музей Сухого — приходите смотреть на самолёты!',
  'Реклама: Школа вождения «Ручник» — научим парковаться с разворотом!', 'Реклама: Фестиваль вишни — в июле на центральной площади!',
];
const PROG = [[0, 5, 3, 4], [0, 3, 4, 4], [5, 3, 0, 4], [0, 4, 5, 3], [1, 4, 0, 0], [0, 5, 1, 4], [5, 4, 3, 4], [0, 3, 0, 4]];
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], harm: [0, 2, 3, 5, 7, 8, 11] };

class Radio {
  constructor(A, out) {
    this.A = A; this.ctx = A.ctx;
    this.out = this.ctx.createGain(); this.out.gain.value = 0;
    this.filt = this.ctx.createBiquadFilter(); this.filt.type = 'lowpass'; this.filt.frequency.value = 9000;
    this.out.connect(this.filt); this.filt.connect(out);
    this.idx = 0; this.enabled = false; this.station = -1;
    this.epoch = STATIONS.map(() => this.ctx.currentTime - Math.random() * 400);
    this.next = 0; this.step = 0;
    this.songs = new Map();
    this.shaper = this.ctx.createWaveShaper(); this.shaper.curve = distCurve(18);
    this.dist = this.ctx.createGain(); this.dist.gain.value = 0.5;
    this.shaper.connect(this.dist); this.dist.connect(this.out);
    this.lastSong = -1;
  }
  get stationName() { return this.station >= 0 ? STATIONS[this.station].name : 'Радио выключено'; }
  on() { this.enabled = true; this.tune(this.idx); }
  off() { this.enabled = false; this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3); this.station = -1; }
  cycle(d) {
    const n = STATIONS.length + 1;
    let i = this.station < 0 ? STATIONS.length : this.station;
    i = (i + d + n) % n;
    if (i === STATIONS.length) { this.station = -1; this.idx = 0; this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1); G.hud.radio('Радио выключено', '#aaa'); return; }
    this.idx = i;
    this.tune(i);
  }
  tune(i) {
    if (!this.enabled) return;
    this.station = i;
    const S = STATIONS[i];
    const sd = 60 / S.bpm / 4;
    const now = this.ctx.currentTime;
    const st = now - this.epoch[i];
    this.step = Math.ceil(st / sd);
    this.next = this.epoch[i] + this.step * sd;
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setValueAtTime(0, now);
    this.out.gain.linearRampToValueAtTime(0.55, now + 0.4);
    // static crackle when switching
    this.A.burst('bandpass', 3000, 0.5, now, 0.25, 0.25, this.out);
    G.hud.radio(S.name, S.color);
    this.lastSong = -1;
  }
  song(si, k) {
    const key = si + '_' + k;
    if (this.songs.has(key)) return this.songs.get(key);
    const r = new RNG(1000 + si * 7919 + k * 104729);
    const S = STATIONS[si];
    const scaleName = S.style === 'pop' ? (r.chance(0.6) ? 'minor' : 'major') : S.style === 'rock' ? (r.chance(0.5) ? 'minor' : 'dorian') : S.style === 'lofi' ? (r.chance(0.5) ? 'dorian' : 'major') : (r.chance(0.6) ? 'minor' : 'harm');
    const song = {
      root: 40 + Math.floor(r.next() * 9), scale: SCALES[scaleName], prog: PROG[Math.floor(r.next() * PROG.length)],
      progB: PROG[Math.floor(r.next() * PROG.length)],
      motif: Array.from({ length: 16 }, () => (r.chance(0.72) ? Math.floor(r.next() * 8) : -1)),
      motifB: Array.from({ length: 16 }, () => (r.chance(0.6) ? Math.floor(r.next() * 8) + 2 : -1)),
      arp: Array.from({ length: 8 }, () => Math.floor(r.next() * 4)),
      fill: r.next(),
    };
    if (this.songs.size > 40) this.songs.clear();
    this.songs.set(key, song);
    return song;
  }
  deg(song, d, oct = 0) { const s = song.scale; const o = Math.floor(d / 7); return song.root + s[((d % 7) + 7) % 7] + 12 * (o + oct); }
  chordNotes(song, deg) { return [this.deg(song, deg), this.deg(song, deg + 2), this.deg(song, deg + 4)]; }

  update() {
    if (!this.enabled || this.station < 0) return;
    const S = STATIONS[this.station];
    const sd = 60 / S.bpm / 4;
    const ahead = this.ctx.currentTime + 0.25;
    let guard = 0;
    while (this.next < ahead && guard++ < 64) {
      this.schedule(this.station, this.step, this.next, sd);
      this.step++;
      this.next += sd;
    }
  }

  schedule(si, step, t, sd) {
    const S = STATIONS[si];
    const BARS = 36;
    const bar16 = step % 16;
    const barAll = Math.floor(step / 16);
    const k = Math.floor(barAll / BARS);
    const bar = barAll % BARS;
    if (k !== this.lastSong && bar16 === 0 && bar === 0) {
      this.lastSong = k;
      if (G.player.vehicle) G.hud.radio(S.name, S.color, k % 3 === 2 ? ADS[k % ADS.length] : S.tag);
    }
    const song = this.song(si, k);
    if (bar >= 34) { if (bar16 === 0 && bar === 34) this.jingle(si, t, sd); return; }
    const section = bar < 2 ? 'intro' : bar < 10 ? 'A' : bar < 18 ? 'B' : bar < 26 ? 'A' : bar < 32 ? 'B' : 'outro';
    const prog = section === 'B' ? song.progB : song.prog;
    const chordDeg = prog[Math.floor(bar / 2) % 4];
    const A = this.A, o = this.out;
    const swing = S.style === 'lofi' && step % 2 === 1 ? sd * 0.33 : 0;
    const tt = t + swing;
    const full = section === 'A' || section === 'B';
    const drums = section !== 'intro' || bar16 >= 8;
    switch (S.style) {
      case 'pop': {
        if (drums && bar16 % 4 === 0) this.kick(tt, 0.9);
        if (full && (bar16 === 4 || bar16 === 12)) this.clap(tt, 0.35);
        if (drums && bar16 % 4 === 2) A.burst('highpass', 8000, 0.7, tt, 0.09, 0.12, o);
        if (bar16 % 2 === 0) { const n = this.deg(song, chordDeg, -1) + (bar16 % 4 === 2 ? 12 : 0); A.tone('sawtooth', mtof(n), 0, tt, sd * 1.6, 0.11, o, 700); }
        if (bar16 === 0 && bar % 2 === 0) for (const n of this.chordNotes(song, chordDeg)) A.tone('sawtooth', mtof(n + 12), 0, tt, sd * 30, 0.025, o, 1600);
        if (section === 'B' && bar16 % 2 === 0) { const cn = this.chordNotes(song, chordDeg); A.tone('square', mtof(cn[song.arp[(bar16 / 2) % 8] % 3] + 24), 0, tt, sd * 1.2, 0.035, o, 3500); }
        if (section === 'A') { const m = song.motif[bar16]; if (m >= 0 && bar16 % 2 === 0) A.tone('square', mtof(this.deg(song, m + chordDeg % 2, 2)), 0, tt, sd * 1.8, 0.045, o, 2800); }
        break;
      }
      case 'rock': {
        if (drums && (bar16 === 0 || bar16 === 8 || bar16 === 10 || (bar % 4 === 3 && bar16 === 14))) this.kick(tt, 1);
        if (drums && (bar16 === 4 || bar16 === 12)) this.snare(tt, 0.5);
        if (drums && bar16 % 2 === 0) A.burst('highpass', 7000, 0.6, tt, 0.05, 0.08, o);
        if (bar % 8 === 7 && bar16 >= 12) this.snare(tt, 0.4);
        if (bar16 % 2 === 0) {
          const r = this.deg(song, chordDeg, 0);
          const len = bar16 % 8 === 6 ? sd * 3 : sd * 1.4;
          for (const n of [r, r + 7, r + 12]) A.tone('sawtooth', mtof(n), 0, tt, len, 0.06, this.shaper, 2200);
          A.tone('sawtooth', mtof(r - 12), 0, tt, len, 0.1, o, 500);
        }
        if (section === 'B') { const m = song.motifB[bar16]; if (m >= 0 && bar16 % 2 === 0) A.tone('sawtooth', mtof(this.deg(song, m, 2)), 0, tt, sd * 2.5, 0.04, this.shaper, 3000); }
        break;
      }
      case 'lofi': {
        if (drums && (bar16 === 0 || bar16 === 7 || bar16 === 10)) this.kick(tt, 0.6);
        if (drums && (bar16 === 4 || bar16 === 12)) this.snare(tt, 0.18);
        if (drums && bar16 % 2 === 0) A.burst('highpass', 9000, 0.5, tt, 0.04, 0.05, o);
        if (bar16 === 0) A.burst('bandpass', 2500, 0.3, tt, sd * 16, 0.015, o);
        if (bar16 === 0 && bar % 2 === 0) {
          const ch = this.chordNotes(song, chordDeg).concat([this.deg(song, chordDeg + 6)]);
          for (const n of ch) A.tone('triangle', mtof(n + 12), 0, tt, sd * 28, 0.05, o, 1800);
          A.tone('sine', mtof(this.deg(song, chordDeg, -1)), 0, tt, sd * 14, 0.18, o);
        }
        if (full) { const m = song.motif[bar16]; if (m >= 0 && bar16 % 4 === 0) A.tone('sine', mtof(this.deg(song, m, 2)), 0, tt, sd * 5, 0.05, o); }
        break;
      }
      case 'folk': {
        if (bar16 % 4 === 0) { const n = this.deg(song, chordDeg + (bar16 % 8 === 4 ? 4 : 0), -1); A.tone('triangle', mtof(n), 0, tt, sd * 1.5, 0.2, o); if (bar16 === 0) this.kick(tt, 0.5); }
        if (bar16 % 4 === 2) for (const n of this.chordNotes(song, chordDeg)) { A.tone('sawtooth', mtof(n + 12), 0, tt, sd * 1.4, 0.028, o, 2400); A.tone('sawtooth', mtof(n + 12) * 1.006, 0, tt, sd * 1.4, 0.022, o, 2400); }
        if (drums && bar16 % 2 === 0) A.burst('highpass', 6000, 1.5, tt, 0.06, 0.07, o);
        if (full) {
          const mot = section === 'A' ? song.motif : song.motifB;
          const m = mot[bar16];
          if (m >= 0) { const osc = A.tone('sawtooth', mtof(this.deg(song, m + chordDeg % 3, 1)), 0, tt, sd * 1.3, 0.04, o, 3200); this.vibrato(osc, tt, sd * 1.3); }
        }
        break;
      }
    }
  }
  vibrato(osc, t, dur) {
    const c = this.ctx;
    const l = c.createOscillator(); l.frequency.value = 6;
    const g = c.createGain(); g.gain.value = 6;
    l.connect(g); g.connect(osc.frequency);
    l.start(t); l.stop(t + dur + 0.05);
  }
  kick(t, v) { this.A.tone('sine', 150, 42, t, 0.32, 0.9 * v, this.out); }
  snare(t, v) { this.A.burst('highpass', 1600, 0.6, t, 0.16, v, this.out); this.A.tone('triangle', 210, 160, t, 0.1, v * 0.5, this.out); }
  clap(t, v) { for (let i = 0; i < 3; i++) this.A.burst('bandpass', 1300, 1.2, t + i * 0.012, 0.1, v, this.out); }
  jingle(si, t, sd) {
    const base = [72, 76, 79, 83][si];
    [0, 4, 7, 12].forEach((d, i) => this.A.tone('triangle', mtof(base + d), 0, t + i * sd * 2, sd * 6, 0.12, this.out));
    this.A.tone('sine', mtof(base + 24), 0, t + sd * 8, sd * 16, 0.08, this.out);
  }
}

export { STATIONS };
