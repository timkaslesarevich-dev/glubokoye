#!/usr/bin/env node
// Single-file offline build of the game: dist/GrandTheftGlubokoye.html (or --out <file>).
//
// Same structure as the original build: index.html with
//   - @font-face URLs and window.__FONTS replaced by data: URIs (tools/vendor/fonts/subset/*.ttf),
//   - the importmap removed,
//   - data blocks before the fonts script: emb-mesh (data/city_mesh.b64.txt), emb-city, emb-world,
//     emb-map (data:image/png;base64), emb-manifest + one emb-asset:<path> block per file listed in
//     data/manifest.json (read by src/assets.js),
//   - <script type="module" src="./src/main.js"> replaced by an esbuild ESM bundle in which every bare
//     import is resolved through the importmap of index.html, mapped from the CDN to node_modules
//     ('three' -> node_modules/three/build/three.module.min.js, version-checked).
//
// Usage: node tools/build-single.mjs [--out file] [--minify] [--verify] [--shot file.png]
//        node tools/build-single.mjs --verify-only [--out file]       (check an existing build)
//        [--compare file]  structure reference (default: dist/GrandTheftGlubokoye.html, or its
//                          last committed version when the output is that file itself)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ttfCodepoints } from './lib/ttf.mjs';
import { readManifest, assetBlocks, scriptSafeJS, scriptSafeJSON, htmlBlocks, htmlSkeleton } from './lib/embed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT = path.join(ROOT, 'dist', 'GrandTheftGlubokoye.html');
const FONT_DIR = path.join(ROOT, 'tools', 'vendor', 'fonts', 'subset');

function parseArgs(argv) {
  const o = { out: DEFAULT_OUT, verify: false, verifyOnly: false, minify: false, compare: null, shot: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => { if (i + 1 >= argv.length) throw new Error(a + ': нужно значение'); return argv[++i]; };
    if (a === '--out') o.out = path.resolve(val());
    else if (a === '--verify') o.verify = true;
    else if (a === '--verify-only') { o.verify = true; o.verifyOnly = true; }
    else if (a === '--minify') o.minify = true;
    else if (a === '--compare') o.compare = path.resolve(val());
    else if (a === '--shot') o.shot = path.resolve(val());
    else if (a === '-h' || a === '--help') o.help = true;
    else throw new Error('неизвестный параметр ' + a);
  }
  return o;
}

const rel = (f) => { const r = path.relative(process.cwd(), f); return r && !r.startsWith('..') ? r : f; };
const kb = (n) => (n / 1024).toFixed(0) + ' КБ';
const mb = (n) => (n / 1048576).toFixed(2) + ' МБ';

// ------------------------------------------------------------------ fonts
function fontFileFor(url) {
  const name = decodeURIComponent(url.split(/[?#]/)[0].split('/').pop());
  const file = path.join(FONT_DIR, name);
  if (!fs.existsSync(file)) throw new Error(`шрифт ${name} (${url}) не найден в ${path.relative(ROOT, FONT_DIR)}`);
  return file;
}
const fontDataUri = (file) => 'data:font/ttf;base64,' + fs.readFileSync(file).toString('base64');

// Characters the page and the code can draw; warns about those the subset fonts lack.
function checkFontCoverage(fontFiles) {
  const texts = [fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')];
  const walk = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) walk(p); else if (n.name.endsWith('.js')) texts.push(fs.readFileSync(p, 'utf8')); } };
  walk(path.join(ROOT, 'src'));
  for (const f of ['city.json', 'world.json']) {
    const p = path.join(ROOT, 'data', f);
    if (fs.existsSync(p)) texts.push(fs.readFileSync(p, 'utf8'));
  }
  const used = new Map();
  for (const t of texts) for (const ch of t) { const c = ch.codePointAt(0); if (c > 0x7e && c !== 0xfeff && !(c >= 0x300 && c < 0x370) && !(c >= 0xd800 && c < 0xe000)) used.set(c, (used.get(c) || 0) + 1); }
  const missing = [];
  for (const f of fontFiles) {
    const cps = ttfCodepoints(fs.readFileSync(f));
    const miss = [...used.keys()].filter((c) => !cps.has(c)).sort((a, b) => a - b);
    if (miss.length) missing.push(`${path.basename(f)}: нет ${miss.length} симв.: ` + miss.slice(0, 24).map((c) => `${String.fromCodePoint(c)} U+${c.toString(16).toUpperCase().padStart(4, '0')}×${used.get(c)}`).join(', '));
  }
  return { used: used.size, missing };
}

// ------------------------------------------------------------------ import map -> node_modules
function localForUrl(url) {
  const m = /^https:\/\/(?:cdn\.jsdelivr\.net\/npm|unpkg\.com)\/((?:@[^/@]+\/)?[^/@]+)@([^/]+)\/(.*)$/.exec(url);
  if (m) {
    const [, pkg, ver, sub] = m;
    const pdir = path.join(ROOT, 'node_modules', pkg);
    const pj = path.join(pdir, 'package.json');
    if (!fs.existsSync(pj)) throw new Error(`пакет ${pkg} не установлен — выполните npm install (нужен ${pkg}@${ver})`);
    const have = JSON.parse(fs.readFileSync(pj, 'utf8')).version;
    if (have !== ver) throw new Error(`${pkg}: в node_modules версия ${have}, а importmap в index.html — ${ver}; выровняйте package.json и выполните npm install`);
    return path.join(pdir, sub);
  }
  if (/^[a-z]+:/i.test(url) || url.startsWith('//')) throw new Error(`importmap: адрес ${url} нельзя сопоставить с локальным файлом`);
  return path.resolve(ROOT, url);
}

function importMapPlugin(imports) {
  const prefixes = Object.keys(imports).filter((k) => k.endsWith('/')).sort((a, b) => b.length - a.length);
  const used = new Map();
  return {
    used,
    plugin: {
      name: 'importmap',
      setup(b) {
        b.onResolve({ filter: /^[^./]/ }, (args) => {
          const spec = args.path;
          let url = imports[spec];
          if (!url) { const k = prefixes.find((p) => spec.startsWith(p)); if (k) url = imports[k] + spec.slice(k.length); }
          if (!url) return { errors: [{ text: `импорт "${spec}" (${path.relative(ROOT, args.importer)}) отсутствует в importmap index.html — в браузере он не загрузится` }] };
          try {
            const file = localForUrl(url);
            if (!fs.existsSync(file)) return { errors: [{ text: `импорт "${spec}": нет файла ${path.relative(ROOT, file)}` }] };
            used.set(spec, path.relative(ROOT, file));
            return { path: file };
          } catch (e) { return { errors: [{ text: e.message }] }; }
        });
      },
    },
  };
}

async function bundle(entryRel, imports, minify) {
  let esbuild;
  try { esbuild = await import('esbuild'); } catch (e) { throw new Error('esbuild не найден — выполните npm install в корне проекта'); }
  const im = importMapPlugin(imports);
  const res = await esbuild.build({
    entryPoints: [path.join(ROOT, entryRel)], absWorkingDir: ROOT,
    bundle: true, format: 'esm', platform: 'browser', charset: 'utf8', minify,
    write: false, metafile: true, logLevel: 'silent', plugins: [im.plugin],
  }).catch((e) => { throw new Error('esbuild: ' + (e.errors || []).map((x) => x.text + (x.location ? ` (${x.location.file}:${x.location.line})` : '')).join('; ')); });
  const code = res.outputFiles[0].text;
  const inputs = Object.keys(res.metafile.inputs);
  return { code, inputs, resolved: im.used, warnings: res.warnings.map((w) => w.text) };
}

// ------------------------------------------------------------------ build
export async function buildSingle({ out = DEFAULT_OUT, minify = false, log = console.log } = {}) {
  const t0 = Date.now();
  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const notes = [];

  // import map: remembered for the bundler, removed from the page
  const imRe = /<script type="importmap">([\s\S]*?)<\/script>\n?/;
  const imM = imRe.exec(html);
  const imports = imM ? (JSON.parse(imM[1]).imports || {}) : {};
  if (imM) html = html.replace(imRe, '');

  // fonts in CSS
  const fontFiles = new Set();
  html = html.replace(/<style>([\s\S]*?)<\/style>/g, (m, css) => '<style>' + css.replace(/url\((['"]?)(https?:\/\/[^)'"]+\.ttf)\1\)/g, (mm, q, url) => {
    const f = fontFileFor(url); fontFiles.add(f); return `url(${fontDataUri(f)})`;
  }) + '</style>');

  // the classic script with window.__FONTS: fonts as data: URIs, __MESH_B64 not needed
  const fontsRe = /<script>([^<]*window\.__FONTS[\s\S]*?)<\/script>/;
  const fsM = fontsRe.exec(html);
  if (!fsM) throw new Error('index.html: не найден <script> с window.__FONTS');
  let fontsJs = fsM[1].replace(/window\.__MESH_B64\s*=\s*true;\s*/, '');
  fontsJs = fontsJs.replace(/window\.__FONTS\s*=\s*\{([\s\S]*?)\};?/, (m, body) => {
    const ent = [...body.matchAll(/(\w+)\s*:\s*"([^"]*)"/g)].map(([, k, url]) => { const f = fontFileFor(url); fontFiles.add(f); return `${JSON.stringify(k)}: ${JSON.stringify(fontDataUri(f))}`; });
    return `window.__FONTS = {${ent.join(', ')}};`;
  });

  // data blocks (verbatim copies of data/*, like the original build)
  const D = (f) => path.join(ROOT, 'data', f);
  const mesh = fs.existsSync(D('city_mesh.b64.txt')) ? fs.readFileSync(D('city_mesh.b64.txt'), 'utf8') : fs.readFileSync(D('city_mesh.bin.gz')).toString('base64');
  const city = scriptSafeJSON(fs.readFileSync(D('city.json'), 'utf8'));
  const world = scriptSafeJSON(fs.readFileSync(D('world.json'), 'utf8'));
  const map = 'data:image/png;base64,' + fs.readFileSync(D('map.png')).toString('base64');
  const man = readManifest(path.join(ROOT, 'data'));
  const assets = assetBlocks(man.entries);
  const dataBlocks = [
    `<script type="application/octet-stream" id="emb-mesh">${mesh}</script>`,
    `<script type="application/json" id="emb-city">${city}</script>`,
    `<script type="application/json" id="emb-world">${world}</script>`,
    `<script type="text/plain" id="emb-map">${map}</script>`,
    assets.html,
  ].join('\n');

  // game code
  const modRe = /<script type="module" src="([^"]+)"><\/script>/;
  const modM = modRe.exec(html);
  if (!modM) throw new Error('index.html: не найден <script type="module" src="...">');
  const b = await bundle(modM[1].replace(/^\.\//, ''), imports, minify);
  const safe = scriptSafeJS(b.code);
  if (safe.replaced) notes.push(`в коде экранировано ${safe.replaced} последовательностей </script или <!--`);

  // assemble: data blocks go right before the fonts script, the bundle replaces the module tag
  html = html.replace(fsM[0], () => `${dataBlocks}\n<script>${fontsJs}</script>`);
  html = html.replace(modRe, () => `<script type="module">\n${safe.code}\n</script>`);

  // offline guarantee: no external or relative resource may remain in markup or CSS
  const skel = htmlSkeleton(html);
  const bad = [...skel.matchAll(/\b(?:src|href)="(?!data:|blob:|#|javascript:)([^"]+)"/g)]
    .filter((m) => !/^<a\b/.test(skel.slice(skel.lastIndexOf('<', m.index), m.index + 2)))
    .map((m) => m[1]);
  for (const st of html.matchAll(/<style>([\s\S]*?)<\/style>/g)) for (const u of st[1].matchAll(/url\((['"]?)(?!data:)([^)'"]+)\1\)/g)) bad.push(u[2]);
  if (bad.length) throw new Error('в офлайн-сборке остались внешние ресурсы: ' + bad.slice(0, 8).join(', '));
  if (/https:\/\/cdn\.jsdelivr\.net/.test(safe.code)) notes.push('предупреждение: в коде встречается адрес cdn.jsdelivr.net');

  const cov = checkFontCoverage([...fontFiles]);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  const size = fs.statSync(out).size;
  log(`Собрано: ${rel(out)} — ${mb(size)} (${size} Б) за ${((Date.now() - t0) / 1000).toFixed(1)} с`);
  log(`  код: ${b.inputs.length} модулей, ${kb(Buffer.byteLength(safe.code))}${minify ? ' (минифицирован)' : ''}; импорты: ${[...b.resolved].map(([s, f]) => `${s} → ${f}`).join(', ') || 'нет'}`);
  log(`  шрифты: ${[...fontFiles].map((f) => path.basename(f)).join(', ')}; символов в тексте игры: ${cov.used}`);
  for (const m of cov.missing) log('  ВНИМАНИЕ, шрифт: ' + m);
  log(`  ресурсы data/manifest.json: ${assets.list.length}${assets.list.length ? ' — ' + assets.list.map((a) => `${a.path} ${kb(a.bytes)}${a.gzip ? ' gz' : ''}`).join(', ') : ''}`);
  for (const n of [...notes, ...b.warnings]) log('  ' + n);
  return { out, size, html, modules: b.inputs.length, assets: assets.list, fontWarnings: cov.missing };
}

// ------------------------------------------------------------------ structure comparison
function referenceHtml(out, compare) {
  if (compare) return { name: path.relative(process.cwd(), compare), html: fs.readFileSync(compare, 'utf8') };
  if (path.resolve(out) !== DEFAULT_OUT && fs.existsSync(DEFAULT_OUT)) return { name: 'dist/GrandTheftGlubokoye.html', html: fs.readFileSync(DEFAULT_OUT, 'utf8') };
  try {
    const html = execFileSync('git', ['show', 'HEAD:dist/GrandTheftGlubokoye.html'], { cwd: ROOT, maxBuffer: 256 << 20, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return { name: 'git HEAD:dist/GrandTheftGlubokoye.html', html };
  } catch (e) { return null; }
}

export function compareStructure(html, ref, log = console.log) {
  const a = htmlBlocks(html), b = htmlBlocks(ref.html);
  log(`Структура против ${ref.name}: ${mb(Buffer.byteLength(html))} против ${mb(Buffer.byteLength(ref.html))}`);
  const keys = [...new Set([...b.map((x) => x.key), ...a.map((x) => x.key)])];
  const pad = Math.max(...keys.map((k) => Math.min(40, k.length)));
  for (const k of keys) {
    const x = a.filter((e) => e.key === k).reduce((s, e) => s + e.chars, 0), xn = a.filter((e) => e.key === k).length;
    const y = b.filter((e) => e.key === k).reduce((s, e) => s + e.chars, 0), yn = b.filter((e) => e.key === k).length;
    const tag = !yn ? 'новый' : !xn ? 'НЕТ В НОВОЙ' : x === y ? 'одинаково' : (x > y ? '+' : '') + (x - y);
    log(`  ${(k.length > 40 ? k.slice(0, 39) + '…' : k).padEnd(pad)}  ${String(xn ? x : '-').padStart(9)}  ${String(yn ? y : '-').padStart(9)}  ${tag}`);
  }
  const order = (l) => l.map((e) => (e.id.startsWith('emb-asset:') ? 'emb-asset' : e.key)).filter((k, i, l2) => l2.indexOf(k) === i);
  const sa = htmlSkeleton(html).replace(/\[\d+\]/g, '[]'), sb = htmlSkeleton(ref.html).replace(/\[\d+\]/g, '[]');
  log(`  порядок блоков: ${order(a).join(' → ')}`);
  if (sa === sb) log('  разметка вне блоков: совпадает');
  else {
    const la = sa.split('\n'), lb = sb.split('\n');
    const i = la.findIndex((l, k) => l !== lb[k]);
    log(`  разметка вне блоков отличается (строк ${la.length} против ${lb.length}), первая разница в строке ${i + 1}: ${JSON.stringify((la[i] || '').slice(0, 100))} / ${JSON.stringify((lb[i] || '').slice(0, 100))}`);
  }
  return { missing: keys.filter((k) => !a.some((e) => e.key === k) && b.some((e) => e.key === k)) };
}

// ------------------------------------------------------------------ verification
export async function verifySingle(file, { shot = null, log = console.log, timeout = 180000 } = {}) {
  const { launchBrowser, blockNetwork, watchPage, waitForTitle, gameErrorText } = await import('./lib/browser.mjs');
  // an empty directory: nothing next to the page can be loaded by accident
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggg-verify-'));
  const target = path.join(dir, path.basename(file));
  fs.copyFileSync(file, target);
  const url = pathToFileURL(target).href;
  const browser = await launchBrowser();
  const problems = [];
  let info = null;
  try {
    const context = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
    const blocked = await blockNetwork(context, (u) => u === url);
    const page = await context.newPage();
    const w = watchPage(page);
    const t0 = Date.now();
    await page.goto(url, { waitUntil: 'load', timeout });
    try { await waitForTitle(page, timeout); } catch (e) { problems.push('главное меню не появилось за ' + timeout / 1000 + ' с: ' + (await page.evaluate(() => document.getElementById('loadTxt')?.textContent))); }
    const loadMs = Date.now() - t0;
    await page.waitForTimeout(1500);   // a few title-screen frames
    info = await page.evaluate(() => ({
      state: window.__ggg && window.__ggg.G.state,
      three: window.__ggg && window.__ggg.THREE.REVISION,
      fonts: [...document.fonts].map((f) => f.family.replace(/"/g, '') + ':' + f.status),
      embAssets: document.querySelectorAll('script[id^="emb-asset:"]').length,
      canvas: (() => { const c = document.getElementById('c'); return c ? c.width + 'x' + c.height : null; })(),
    }));
    info.loadMs = loadMs;
    const errBox = await gameErrorText(page);
    if (errBox) problems.push('окно ошибки игры: ' + errBox.slice(0, 300));
    if (shot) { fs.mkdirSync(path.dirname(shot), { recursive: true }); await page.screenshot({ path: shot }); }
    const other = w.requests.filter((u) => u !== url && !u.startsWith('data:') && !u.startsWith('blob:'));
    if (blocked.length) problems.push(`сетевые запросы (заблокированы): ${blocked.length} — ${blocked.slice(0, 5).join(', ')}`);
    else if (other.length) problems.push(`обращения к файлам рядом со страницей: ${other.slice(0, 5).join(', ')}`);
    for (const e of w.errors) problems.push(e);
    const notLoaded = info.fonts.filter((f) => !f.endsWith(':loaded'));
    if (notLoaded.length) problems.push('шрифты не загружены: ' + notLoaded.join(', '));
    log(`Проверка file:// без сети: меню за ${(loadMs / 1000).toFixed(1)} с, state=${info.state}, three r${info.three}, шрифты ${info.fonts.join(' ')}, canvas ${info.canvas}, встроенных ресурсов ${info.embAssets}, запросов вне страницы ${other.length}, ошибок консоли ${w.errors.length}`);
  } finally {
    await browser.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return { ok: problems.length === 0, problems, info };
}

// ------------------------------------------------------------------ CLI
async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.help) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 20).filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
    return 0;
  }
  let html;
  if (!o.verifyOnly) html = (await buildSingle({ out: o.out, minify: o.minify })).html;
  else html = fs.readFileSync(o.out, 'utf8');
  const ref = referenceHtml(o.out, o.compare);
  let missing = [];
  if (ref) missing = compareStructure(html, ref).missing;
  if (!o.verify) return 0;
  const v = await verifySingle(o.out, { shot: o.shot });
  if (missing.length) v.problems.push('в новой сборке нет блоков оригинала: ' + missing.join(', '));
  if (v.problems.length) { console.log('ПРОВЕРКА НЕ ПРОЙДЕНА:\n  ' + v.problems.join('\n  ')); return 1; }
  console.log('Проверка пройдена: офлайн-сборка доходит до главного меню без сети и без ошибок.');
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code), (e) => { console.error('Ошибка сборки: ' + (e && e.message || e)); process.exit(1); });
}
