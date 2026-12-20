#!/usr/bin/env node
// Edits and checks data/manifest.json — the list of files under data/ that the game loads through
// src/assets.js and that tools/build-single.mjs embeds into the single-file build.
//
//   node tools/manifest.mjs list
//   node tools/manifest.mjs add <file|dir>... [--gzip]   (paths as data/music/a.ogg or music/a.ogg; dirs recurse)
//   node tools/manifest.mjs remove <path>...
//   node tools/manifest.mjs check [--strict]   listed files exist; with --strict, files under data/
//                                              subfolders that are not listed are errors (else warnings)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readManifest, checkAssetPath } from './lib/embed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
// the original city data is loaded by src/data.js directly, not through the manifest
const CORE = new Set(['city.json', 'world.json', 'map.png', 'city_mesh.b64.txt', 'city_mesh.bin.gz', 'manifest.json']);

function toRel(arg) {
  const abs = path.resolve(arg.startsWith('data/') || arg.startsWith(DATA) || fs.existsSync(arg) ? arg : path.join(DATA, arg));
  const rel = path.relative(DATA, abs).split(path.sep).join('/');
  if (rel.startsWith('..')) throw new Error(`${arg}: файл вне data/`);
  return { abs, rel };
}

function filesUnder(abs) {
  if (fs.statSync(abs).isFile()) return [abs];
  return fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((d) => filesUnder(path.join(abs, d.name)));
}

function save(m) {
  fs.writeFileSync(m.file, JSON.stringify(m.json, null, 2) + '\n');
}

function unlisted(m) {
  const listed = new Set(m.entries.map((e) => e.path));
  return filesUnder(DATA).map((f) => path.relative(DATA, f).split(path.sep).join('/'))
    .filter((p) => !CORE.has(p) && !listed.has(p) && !p.split('/').some((s) => s.startsWith('.')));
}

function main(argv) {
  const cmd = argv[0] || 'list';
  const flags = new Set(argv.filter((a) => a.startsWith('--')));
  const args = argv.slice(1).filter((a) => !a.startsWith('--'));
  const m = readManifest(DATA);
  if (!m.json.about) m.json = { version: 1, about: 'see tools/manifest.mjs', ...m.json };
  if (cmd === 'list') {
    let total = 0;
    for (const e of m.entries) {
      const ok = fs.existsSync(e.abs);
      const size = ok ? fs.statSync(e.abs).size : 0;
      total += size;
      console.log(`${ok ? '   ' : 'НЕТ'} ${e.path}${e.gzip ? ' (gzip)' : ''}  ${(size / 1024).toFixed(1)} КБ`);
    }
    console.log(`${m.entries.length} файлов, ${(total / 1048576).toFixed(2)} МБ`);
    return 0;
  }
  if (cmd === 'add') {
    if (!args.length) throw new Error('add: укажите файлы или папки');
    const have = new Set(m.entries.map((e) => e.path));
    let n = 0;
    for (const a of args) {
      const { abs } = toRel(a);
      if (!fs.existsSync(abs)) throw new Error(`${a}: не найден`);
      for (const f of filesUnder(abs)) {
        const rel = checkAssetPath(path.relative(DATA, f).split(path.sep).join('/'));
        if (CORE.has(rel) || have.has(rel)) continue;
        m.json.assets.push(flags.has('--gzip') ? { path: rel, gzip: true } : rel);
        have.add(rel); n++;
        console.log('+ ' + rel);
      }
    }
    save(m);
    console.log(`добавлено: ${n}`);
    return 0;
  }
  if (cmd === 'remove') {
    const drop = new Set(args.map((a) => toRel(a).rel));
    const before = m.json.assets.length;
    m.json.assets = m.json.assets.filter((e) => !drop.has(typeof e === 'string' ? e : e.path));
    save(m);
    console.log(`удалено: ${before - m.json.assets.length}`);
    return 0;
  }
  if (cmd === 'check') {
    const missing = m.entries.filter((e) => !fs.existsSync(e.abs)).map((e) => e.path);
    const extra = unlisted(m);
    for (const p of missing) console.log('ОШИБКА: в манифесте, но нет файла: data/' + p);
    for (const p of extra) console.log(`${flags.has('--strict') ? 'ОШИБКА' : 'внимание'}: файл не в манифесте (не попадёт в офлайн-сборку): data/${p}`);
    console.log(`манифест: ${m.entries.length} файлов, отсутствуют: ${missing.length}, не в манифесте: ${extra.length}`);
    return missing.length || (flags.has('--strict') && extra.length) ? 1 : 0;
  }
  throw new Error('неизвестная команда ' + cmd + ' (list | add | remove | check)');
}

try { process.exit(main(process.argv.slice(2))); } catch (e) { console.error('Ошибка: ' + e.message); process.exit(1); }
