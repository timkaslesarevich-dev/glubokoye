// Playwright helpers shared by tools/smoke.mjs, tools/build-single.mjs --verify and tools/tests/*.mjs.
// Playwright is not a project dependency (its version is tied to the installed browsers), so it is
// resolved like require() does: local node_modules first, then NODE_PATH / global installs.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export function loadPlaywright() {
  try { return require('playwright'); } catch (e) {
    throw new Error('Playwright не найден. Установите: npm i -g playwright && npx playwright install chromium\n' + e.message);
  }
}

// Software WebGL so the game renders in headless containers without a GPU.
export const GL_ARGS = ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'];

export async function launchBrowser({ headed = false, args = [] } = {}) {
  const { chromium } = loadPlaywright();
  return chromium.launch({ headless: !headed, args: [...GL_ARGS, ...args] });
}

// Records everything that counts as a problem on a page: console errors, uncaught exceptions,
// failed requests and HTTP error responses. `log.requests` lists every request URL seen.
export function watchPage(page, { ignoreConsole = [] } = {}) {
  const log = { errors: [], warnings: [], requests: [] };
  const ignored = (t) => ignoreConsole.some((re) => re.test(t));
  page.on('console', (m) => {
    const text = m.text();
    if (m.type() === 'error' && !ignored(text)) log.errors.push('console.error: ' + text);
    else if (m.type() === 'warning') log.warnings.push(text);
  });
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + (e.stack || e.message || String(e)).split('\n').slice(0, 4).join(' | ')));
  page.on('request', (r) => log.requests.push(r.url()));
  page.on('requestfailed', (r) => {
    const f = r.failure();
    log.errors.push(`request failed: ${short(r.url())} (${f ? f.errorText : '?'})`);
  });
  page.on('response', (r) => { if (r.status() >= 400) log.errors.push(`HTTP ${r.status()}: ${short(r.url())}`); });
  return log;
}

// Abort every request except data:/blob: URLs and those `allow(url)` accepts; returns the list of
// blocked URLs (filled as the page runs).
export async function blockNetwork(context, allow = () => false) {
  const blocked = [];
  await context.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith('data:') || u.startsWith('blob:') || allow(u)) return route.continue();
    blocked.push(u);
    return route.abort('internetdisconnected');
  });
  return blocked;
}

export function short(u, n = 140) { return u.length > n ? u.slice(0, n) + '…' : u; }

// ---- game-specific waits (see docs/contracts.md "Тестовый доступ к игре")

// Title menu is shown: loading bar hidden, menu buttons visible, window.__ggg installed.
export async function waitForTitle(page, timeout = 180000) {
  await page.waitForFunction(() => {
    const m = document.getElementById('menuBtns'), l = document.getElementById('loading');
    return !!(window.__ggg && m && !m.classList.contains('hide') && l && l.classList.contains('hide'));
  }, null, { timeout, polling: 250 });
}

// A game is running (?test auto-starts one).
export async function waitForPlay(page, timeout = 180000) {
  await page.waitForFunction(() => !!(window.__ggg && window.__ggg.G && window.__ggg.G.state === 'play'), null, { timeout, polling: 250 });
}

// Error box of the game (#err) — the game shows uncaught errors there.
export async function gameErrorText(page) {
  return page.evaluate(() => { const e = document.getElementById('err'); return e && e.style.display === 'block' ? e.textContent : ''; });
}

// Measures real frame times with requestAnimationFrame for `ms` milliseconds.
export async function sampleFrames(page, ms) {
  return page.evaluate((ms) => new Promise((res) => {
    const d = []; let last = performance.now(); const t0 = last;
    const f = (t) => {
      d.push(t - last); last = t;
      if (t - t0 < ms) requestAnimationFrame(f);
      else {
        d.shift();
        const s = [...d].sort((a, b) => a - b);
        const avg = d.reduce((a, b) => a + b, 0) / Math.max(1, d.length);
        res({ frames: d.length, avgMs: +avg.toFixed(2), p95Ms: +(s[Math.floor(s.length * 0.95)] || 0).toFixed(2), maxMs: +(s[s.length - 1] || 0).toFixed(2), fps: +(1000 / avg).toFixed(1) });
      }
    };
    requestAnimationFrame(f);
  }), ms);
}
