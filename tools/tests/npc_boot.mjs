// Boot check without the speech stub (the browser's own speechSynthesis; headless has no Russian voice, so voice.js
// runs "virtually"): the game starts, pedestrians chat (bubbles) near the player, the settings menu shows the
// "Голоса жителей" slider, zero console errors. Usage: node tools/tests/npc_boot.mjs [shot.png]
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const PORT = Number(process.env.PORT || 8812);
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + String(e)));
await page.goto(`http://localhost:${PORT}/?test`);
await page.waitForFunction(() => window.__ggg && window.__ggg.G && window.__ggg.G.state === 'play', null, { timeout: 180000 });
const r = await page.evaluate(() => {
  window.__gggManual = true;
  const { G, step } = window.__ggg; const V = G.voice;
  const pl = G.player; const n0 = V.log.length;
  // a few people around the player
  for (let i = 0; i < 8; i++) { const a = i * 0.8; const p = G.peds.spawnAt(['man', 'woman', 'granny'][i % 3], pl.x + Math.sin(a) * 4, pl.z + Math.cos(a) * 4); p.x = pl.x + Math.sin(a) * 4; p.z = pl.z + Math.cos(a) * 4; }
  let bubbles = 0;
  for (let f = 0; f < 60 * 40; f++) { step(1, 1 / 60); if (f % 30 === 0) bubbles += G.peds.list.filter((p) => p.bubble).length > 0 ? 1 : 0; }
  const log = V.log.slice(n0);
  G.hud.openMenu('settings');
  const el = document.getElementById('sPedVoice');
  el.scrollIntoView({ block: 'center' });
  const rc = el.getBoundingClientRect();
  return { ok: V.ok, voices: V.voices.length, uttered: log.filter((e) => e.res === 'spoken' || e.res === 'virtual').map((e) => e.res + ' ' + e.cat + ' ' + e.text),
    framesWithBubble: bubbles, slider: { x: Math.round(rc.x), y: Math.round(rc.y), w: Math.round(rc.width), h: Math.round(rc.height), visible: rc.width > 0 && rc.y >= 0 && rc.bottom <= innerHeight } };
});
console.log(JSON.stringify(r));
if (process.argv[2]) { await page.evaluate(() => window.__ggg.render()); await page.screenshot({ path: process.argv[2] }); }
console.log(errors.length ? 'FAIL console errors: ' + JSON.stringify(errors.slice(0, 5)) : 'PASS zero console errors');
const ok = !errors.length && r.uttered.length > 0 && r.slider.visible;
console.log(ok ? 'PASS boot' : 'FAIL boot');
await browser.close();
process.exit(ok ? 0 : 1);
