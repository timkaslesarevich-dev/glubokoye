// Shared helpers for tools/tests/npc_*.mjs.
// - launches Chromium (swiftshader), opens the game in ?test mode, stops the RAF loop (manual stepping, no render);
// - replaces window.speechSynthesis with a recording stub: every utterance is stored with text, volume, pitch, rate,
//   voice, game time and speaker info (u._dbg set by voice.js, or window.__ttsCtx set by a wrapper around G.voice.ped
//   so the old code can be measured too). Utterances "play" for an estimated duration measured in GAME time, so
//   deterministic stepping behaves like real speech (speaking/pending, onend, cancel()).
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

export const PORT = Number(process.env.PORT || 8812);
export const BASE = `http://localhost:${PORT}/`;

function ttsStub() {
  const rec = [];
  const voices = [
    { name: 'Microsoft Pavel - Russian (Russia)', lang: 'ru-RU', voiceURI: 'pavel', localService: true, default: false },
    { name: 'Microsoft Irina - Russian (Russia)', lang: 'ru-RU', voiceURI: 'irina', localService: true, default: false },
    { name: 'Microsoft Dmitry Online (Natural) - Russian (Russia)', lang: 'ru-RU', voiceURI: 'dmitry', localService: false, default: false },
    { name: 'Microsoft Svetlana Online (Natural) - Russian (Russia)', lang: 'ru-RU', voiceURI: 'svetlana', localService: false, default: false },
    { name: 'Google US English', lang: 'en-US', voiceURI: 'gus', localService: false, default: true },
  ];
  let cur = null;
  const queue = [];
  const now = () => (window.__ggg && window.__ggg.G ? window.__ggg.G.now : performance.now() / 1000);
  const fire = (u, ev, extra) => { try { if (typeof u[ev] === 'function') u[ev]({ utterance: u, ...extra }); } catch (e) { console.error('tts stub handler', e); } };
  function startNext() {
    if (cur || !queue.length) return;
    const u = queue.shift();
    const dur = 0.35 + (u.text.length * 0.062) / (u.rate || 1);
    const ctx = u._dbg || window.__ttsCtx || null;
    const r = { t: now(), text: u.text, volume: u.volume, pitch: u.pitch, rate: u.rate, voice: u.voice ? u.voice.name : null, lang: u.lang, dur, ctx: ctx ? JSON.parse(JSON.stringify(ctx)) : null, cut: null };
    rec.push(r);
    cur = { u, r, end: now() + dur };
    fire(u, 'onstart');
  }
  function settle() {
    if (cur && now() >= cur.end) { const c = cur; cur = null; fire(c.u, 'onend'); }
    startNext();
  }
  const synth = {
    getVoices: () => voices.slice(),
    speak(u) { queue.push(u); startNext(); },
    cancel() {
      const c = cur; cur = null;
      const q = queue.splice(0);
      if (c) { c.r.cut = now(); fire(c.u, 'onerror', { error: 'interrupted' }); }
      for (const u of q) fire(u, 'onerror', { error: 'canceled' });
    },
    pause() {}, resume() {},
    get speaking() { settle(); return !!cur; },
    get pending() { settle(); return queue.length > 0; },
    get paused() { return false; },
    addEventListener() {}, removeEventListener() {},
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true, writable: true });
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; this.volume = 1; this.pitch = 1; this.rate = 1; this.voice = null; this.lang = ''; } };
  window.__tts = { rec, settle, get current() { return cur ? cur.r : null; } };
}

function pageHelpers() {
  const { G } = window.__ggg;
  const H = {};
  H.polyLen = (p) => { let L = 0; for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return L; };
  H.along = (p, s) => {
    for (let i = 2; i < p.length; i += 2) {
      const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], l = Math.hypot(dx, dz) || 1;
      if (s <= l || i === p.length - 2) { const k = Math.max(0, Math.min(1, s / l)); return { x: p[i - 2] + dx * k, z: p[i - 1] + dz * k, h: Math.atan2(dx, dz), nx: -dz / l, nz: dx / l }; }
      s -= l;
    }
    return null;
  };
  // a long urban lane (the kind that gets sidewalks) near the player
  H.street = (minLen = 260) => {
    const pl = G.player; let best = null, bd = 1e9;
    for (const l of G.data.lanes) {
      if (l.s < 9 || l.p.length < 6) continue;
      if (H.polyLen(l.p) < minLen) continue;
      const d = Math.hypot(l.p[0] - pl.x, l.p[1] - pl.z);
      if (d < bd) { bd = d; best = l; }
    }
    return best;
  };
  // pedestrians on both sidewalks along the first `len` metres of the lane
  H.populate = (lane, len, step = 7, off = 4.6) => {
    const kinds = ['man', 'woman', 'granny'];
    const out = [];
    for (let s = 6; s < len; s += step) {
      const a = H.along(lane.p, s);
      for (const side of [1, -1]) {
        const x = a.x + a.nx * off * side, z = a.z + a.nz * off * side;
        if (G.world.insideBuilding(x, z) || G.world.waterDepth(x, z) > 0) continue;
        const p = G.peds.spawnAt(kinds[out.length % 3], x, z); p.x = x; p.z = z; out.push(p);
      }
    }
    return out;
  };
  // attribute old-API speech (G.voice.ped) to a speaker/distance
  const V = G.voice;
  if (V && V.ped && !V.__wrapped) {
    const orig = V.ped.bind(V);
    V.ped = function (p, text, ...rest) {
      const pl = G.player;
      window.__ttsCtx = { src: 'ped', kind: p.kind, d: Math.hypot(p.x - pl.x, p.z - pl.z), inCar: !!pl.vehicle };
      try { return orig(p, text, ...rest); } finally { window.__ttsCtx = null; }
    };
    V.__wrapped = true;
  }
  window.__npc = H;
}

export async function openGame({ query = '' } = {}) {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + String(e)));
  await page.addInitScript(ttsStub);
  await page.goto(BASE + '?test' + query);
  await page.waitForFunction(() => window.__ggg && window.__ggg.G && window.__ggg.G.state === 'play', null, { timeout: 180000 });
  await page.evaluate(() => { window.__gggManual = true; window.__gggNoRender = true; });
  await page.evaluate(pageHelpers);
  return { browser, page, errors };
}

export function stats(arr) {
  if (!arr.length) return { n: 0 };
  const s = arr.slice().sort((a, b) => a - b);
  return { n: s.length, min: +s[0].toFixed(3), max: +s[s.length - 1].toFixed(3), mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(3) };
}

export function check(results, name, ok, info) {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== undefined ? '  — ' + (typeof info === 'string' ? info : JSON.stringify(info)) : ''}`);
}
