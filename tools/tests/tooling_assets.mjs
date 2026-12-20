#!/usr/bin/env node
// Proves src/assets.js works in both distributions with sample files:
//  1. multi-file: a test page next to data/ served over http (tools/lib/serve.mjs);
//  2. single-file: the same page with the files embedded by tools/lib/embed.mjs (the code
//     build-single.mjs uses) and the module bundled by esbuild, opened via file:// with all
//     network requests aborted.
// Checks: hasAsset/listAssets, assetJSON, assetBytes (+gzip entry, fresh buffers), assetUrl -> Image ->
// canvas getImageData (not tainted), assetUrl -> <audio> -> MediaElementSource -> Analyser (signal, i.e.
// same-origin), assetBytes -> decodeAudioData, unlisted file rejected, zero console errors.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServer } from '../lib/serve.mjs';
import { launchBrowser, watchPage, blockNetwork } from '../lib/browser.mjs';
import { readManifest, assetBlocks, scriptSafeJS } from '../lib/embed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function wav(seconds = 1, rate = 22050, hz = 440) {
  const n = Math.round(seconds * rate), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(2 * Math.PI * hz * i / rate) * 20000), 44 + i * 2);
  return b;
}

function png2x2() {   // red, green / blue, white
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.from([0, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255, 255]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function makeFixture(dir) {
  const D = (p) => path.join(dir, 'data', p);
  fs.mkdirSync(D('test'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'src', 'assets.js'), path.join(dir, 'src', 'assets.js'));
  fs.writeFileSync(D('test/sample.json'), JSON.stringify({ name: 'Глубокое', n: 42 }));
  fs.writeFileSync(D('test/tone.wav'), wav());
  fs.writeFileSync(D('test/pixel.png'), png2x2());
  const blob = Buffer.alloc(100000); for (let i = 0; i < blob.length; i++) blob[i] = (i * 7 + (i >> 9)) & 255;
  fs.writeFileSync(D('test/blob.bin'), blob);
  fs.writeFileSync(D('unlisted.txt'), 'not in the manifest');
  fs.writeFileSync(D('manifest.json'), JSON.stringify({ version: 1, assets: ['test/sample.json', 'test/tone.wav', 'test/pixel.png', { path: 'test/blob.bin', gzip: true }] }, null, 1));
  let sum = 0; for (const v of blob) sum = (sum * 31 + v) >>> 0;
  fs.writeFileSync(path.join(dir, 'test.js'), `import * as A from './src/assets.js';
const BLOB_LEN = ${blob.length}, BLOB_SUM = ${sum};
const R = { mode: A.isSingleFile() ? 'single' : 'multi', checks: {} };
const ok = (k, v) => { R.checks[k] = v; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function pixels(url) {
  const img = new Image(); img.src = url; await img.decode();
  const c = document.createElement('canvas'); c.width = 2; c.height = 2;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  return Array.from(g.getImageData(0, 0, 2, 2).data).join(',');
}
const PX = '255,0,0,255,0,255,0,255,0,0,255,255,255,255,255,255';
try {
  await A.initAssets();
  ok('hasAsset', A.hasAsset('test/sample.json') && A.hasAsset('data/test/tone.wav') && !A.hasAsset('unlisted.txt') && !A.hasAsset('../x') && !A.hasAsset('test/none.ogg'));
  ok('listAssets', JSON.stringify(A.listAssets('test/')) === JSON.stringify(['test/sample.json', 'test/tone.wav', 'test/pixel.png', 'test/blob.bin']));
  const j = await A.assetJSON('test/sample.json'); ok('assetJSON', j.name === 'Глубокое' && j.n === 42);
  const b = new Uint8Array(await A.assetBytes('test/blob.bin'));
  let s = 0; for (const v of b) s = (s * 31 + v) >>> 0;
  ok('assetBytes_gzip', b.length === BLOB_LEN && s === BLOB_SUM);
  const b2 = await A.assetBytes('test/blob.bin'); ok('freshBuffer', b2 !== b.buffer && b2.byteLength === BLOB_LEN);
  const iu = await A.assetUrl('test/pixel.png');
  R.imageUrl = iu.slice(0, 5);
  ok('image_canvas', (await pixels(iu)) === PX);
  ok('urlCached', (await A.assetUrl('test/pixel.png')) === iu);
  if (R.mode === 'multi') { const bu = await A.assetUrl('test/pixel.png', { blob: true }); ok('blobOption', bu.startsWith('blob:') && (await pixels(bu)) === PX); }
  const au = await A.assetUrl('test/tone.wav');
  const ctx = new AudioContext();
  const el = new Audio(); el.src = au; el.loop = true;
  const an = ctx.createAnalyser(); an.fftSize = 2048;
  const mute = ctx.createGain(); mute.gain.value = 0;
  ctx.createMediaElementSource(el).connect(an); an.connect(mute); mute.connect(ctx.destination);
  await ctx.resume(); await el.play();
  let peak = 0; const buf = new Float32Array(2048);
  for (let i = 0; i < 40 && peak < 0.2; i++) { await sleep(50); an.getFloatTimeDomainData(buf); for (const v of buf) peak = Math.max(peak, Math.abs(v)); }
  el.pause(); R.audioPeak = +peak.toFixed(3);
  ok('audio_mediaElementSource', peak > 0.2);
  const dec = await ctx.decodeAudioData(await A.assetBytes('test/tone.wav'));
  ok('decodeAudioData', Math.abs(dec.duration - 1) < 0.01);
  try { await A.assetBytes('unlisted.txt'); ok('unlistedRejected', false); } catch (e) { ok('unlistedRejected', /manifest\\.json/.test(e.message)); }
  A.releaseAssetUrl('test/pixel.png');
  ok('released', (await A.assetUrl('test/pixel.png')) !== iu || R.mode === 'multi');
  await ctx.close();
} catch (e) { R.error = String((e && e.stack) || e); }
window.__assetsResult = R;
`);
  fs.writeFileSync(path.join(dir, 'index.html'), '<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>assets.js test</title></head>\n<body>\n<script type="module" src="./test.js"></script>\n</body></html>\n');
}

async function singleFile(dir, outDir) {
  const esbuild = await import('esbuild');
  const res = await esbuild.build({ entryPoints: [path.join(dir, 'test.js')], bundle: true, format: 'esm', write: false, charset: 'utf8', logLevel: 'silent' });
  const { html: blocks } = assetBlocks(readManifest(path.join(dir, 'data')).entries);
  const page = fs.readFileSync(path.join(dir, 'index.html'), 'utf8')
    .replace('<script type="module" src="./test.js"></script>', () => `${blocks}\n<script type="module">\n${scriptSafeJS(res.outputFiles[0].text).code}\n</script>`);
  const file = path.join(outDir, 'assets-single.html');
  fs.writeFileSync(file, page);
  return file;
}

async function runPage(browser, url, { offline = false } = {}) {
  const context = await browser.newContext();
  const blocked = offline ? await blockNetwork(context, (u) => u === url) : [];
  const page = await context.newPage();
  const log = watchPage(page);
  await page.goto(url);
  await page.waitForFunction(() => window.__assetsResult, null, { timeout: 60000 });
  const r = await page.evaluate(() => window.__assetsResult);
  await context.close();
  return { r, log, blocked };
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ggg-assets-'));
  const fixture = path.join(tmp, 'site'), lone = path.join(tmp, 'lone');
  fs.mkdirSync(fixture); fs.mkdirSync(lone);
  makeFixture(fixture);
  const singlePath = await singleFile(fixture, lone);
  const srv = await startServer({ root: fixture });
  const browser = await launchBrowser({ args: ['--autoplay-policy=no-user-gesture-required'] });
  let failed = 0;
  try {
    const runs = [
      ['многофайловый (http)', await runPage(browser, srv.url + 'index.html')],
      ['один файл (file://, сеть отключена)', await runPage(browser, pathToFileURL(singlePath).href, { offline: true })],
    ];
    for (const [name, { r, log, blocked }] of runs) {
      const bad = Object.entries(r.checks).filter(([, v]) => v !== true).map(([k]) => k);
      const problems = [...bad.map((k) => 'не прошла проверка ' + k), ...(r.error ? ['исключение: ' + r.error] : []), ...log.errors, ...blocked.map((u) => 'сетевой запрос: ' + u)];
      console.log(`${problems.length ? 'FAIL' : 'ok  '} ${name}: режим=${r.mode}, проверок ${Object.keys(r.checks).length}, url картинки ${r.imageUrl}…, пик аудио ${r.audioPeak}`);
      for (const p of problems) console.log('     ' + p);
      if (problems.length) failed++;
    }
    const sz = fs.statSync(singlePath).size;
    console.log(`     размер тестовой однофайловой страницы: ${sz} Б`);
  } finally {
    await browser.close();
    await srv.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return failed ? 1 : 0;
}

main().then((c) => process.exit(c), (e) => { console.error(e); process.exit(1); });
