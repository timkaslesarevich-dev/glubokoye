// Pieces of the single-file build shared by tools/build-single.mjs and the tests:
// data/manifest.json handling, <script> data blocks for src/assets.js, HTML block listing.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const ASSET_PATH_RE = /^[A-Za-z0-9._\-/]+$/;

export function checkAssetPath(p) {
  if (typeof p !== 'string' || !ASSET_PATH_RE.test(p) || p.startsWith('/') || p.split('/').some((x) => x === '' || x === '.' || x === '..')) {
    throw new Error(`manifest: недопустимый путь "${p}" (разрешены A-Z a-z 0-9 . _ - /, путь относительно data/)`);
  }
  if (p === 'manifest.json') throw new Error('manifest: сам data/manifest.json в список не входит');
  return p;
}

// Reads data/manifest.json -> { file, json, entries: [{ path, gzip, abs }] }; validates every entry.
export function readManifest(dataDir) {
  const file = path.join(dataDir, 'manifest.json');
  if (!fs.existsSync(file)) return { file, json: { version: 1, assets: [] }, entries: [] };
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (json.version !== 1 || !Array.isArray(json.assets)) throw new Error(`${file}: ожидается { "version": 1, "assets": [...] }`);
  const seen = new Set();
  const entries = json.assets.map((e) => {
    const ent = typeof e === 'string' ? { path: e } : e;
    if (!ent || typeof ent !== 'object') throw new Error(`${file}: неверная запись ${JSON.stringify(e)}`);
    const p = checkAssetPath(ent.path);
    if (seen.has(p)) throw new Error(`${file}: путь "${p}" указан дважды`);
    seen.add(p);
    return { path: p, gzip: ent.gzip === true, abs: path.join(dataDir, p) };
  });
  return { file, json, entries };
}

// Makes text safe inside a <script> element: '</script' and '<!--' must not appear in it.
// '<' -> '\x3C' keeps the meaning in JS strings, template literals and regular expressions.
export function scriptSafeJS(code) {
  let n = 0;
  const out = code.replace(/<(\/script|!--)/gi, (m, rest) => { n++; return '\\x3C' + rest; });
  return { code: out, replaced: n };
}

// JSON variant: '\u003c' is a valid JSON escape with the same parsed value.
export function scriptSafeJSON(text) {
  return text.replace(/<(\/script|!--)/gi, (m, rest) => '\\u003c' + rest);
}

const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// <script> blocks for src/assets.js: the embedded manifest plus one base64 block per listed file.
// Returns { html, list: [{ path, bytes, stored, gzip }] }.
export function assetBlocks(entries) {
  const list = [];
  const parts = [];
  for (const e of entries) {
    if (!fs.existsSync(e.abs) || !fs.statSync(e.abs).isFile()) throw new Error(`manifest: файл data/${e.path} не найден`);
    const raw = fs.readFileSync(e.abs);
    const stored = e.gzip ? zlib.gzipSync(raw, { level: 9 }) : raw;
    const b64 = stored.toString('base64');
    list.push({ path: e.path, bytes: raw.length, stored: b64.length, gzip: e.gzip });
    parts.push(`<script type="application/octet-stream" id="emb-asset:${attr(e.path)}" data-size="${raw.length}"${e.gzip ? ' data-encoding="gzip"' : ''}>${b64}</script>`);
  }
  const manifest = { version: 1, assets: list.map((a) => (a.gzip ? { path: a.path, size: a.bytes, encoding: 'gzip' } : { path: a.path, size: a.bytes })) };
  const html = [`<script type="application/json" id="emb-manifest">${scriptSafeJSON(JSON.stringify(manifest))}</script>`, ...parts].join('\n');
  return { html, list };
}

// Lists the <script>/<style> blocks of an HTML page: [{ key, tag, type, id, chars }].
export function htmlBlocks(html) {
  const out = [];
  const re = /<(script|style)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(html))) {
    const a = m[2];
    const type = (/\btype="([^"]*)"/.exec(a) || [])[1] || '';
    const id = (/\bid="([^"]*)"/.exec(a) || [])[1] || '';
    const src = (/\bsrc="([^"]*)"/.exec(a) || [])[1] || '';
    let key = m[1].toLowerCase();
    if (id) key += '#' + id;
    else if (type) key += '[' + type + ']';
    else if (src) key += '[src=' + src + ']';
    out.push({ key, tag: m[1].toLowerCase(), type, id, chars: m[3].length });
  }
  return out;
}

// Everything outside <script>/<style> bodies (for structural comparisons and URL scans).
export function htmlSkeleton(html) {
  return html.replace(/<(script|style)\b([^>]*)>([\s\S]*?)<\/\1>/gi, (m, t, a, b) => `<${t}${a}>[${b.length}]</${t}>`);
}
