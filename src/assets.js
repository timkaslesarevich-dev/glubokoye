// Shared asset loader for files under data/ (terrain, music, sound effects, ...).
//
// One API for both distributions of the game:
//  - multi-file (index.html served over http): fetches data/<path>;
//  - single-file build (dist/GrandTheftGlubokoye.html, opened from disk by the installer's launcher):
//    tools/build-single.mjs embeds every file listed in data/manifest.json as
//      <script type="application/octet-stream" id="emb-asset:<path>" data-size="<bytes>" [data-encoding="gzip"]>BASE64</script>
//    plus <script type="application/json" id="emb-manifest">{"version":1,"assets":[...]}</script>;
//    they are decoded here, no network access is needed.
//
// Only files listed in data/manifest.json exist for this API, in both modes — so whatever works in
// development is guaranteed to be inside the offline build too. Paths are relative to data/
// ('music/menu.ogg'; a leading 'data/' is accepted and stripped); allowed characters: A-Z a-z 0-9 . _ - /
//
//   await initAssets()        load the list (data.js loadAll() calls it first; idempotent)
//   hasAsset(path)            -> boolean (valid after initAssets)
//   listAssets(prefix = '')   -> string[] of listed paths that start with prefix ('music/')
//   assetBytes(path)          -> Promise<ArrayBuffer>, a fresh buffer on every call (safe for decodeAudioData)
//   assetText(path)           -> Promise<string> (UTF-8)
//   assetJSON(path)           -> Promise<any>
//   assetUrl(path, {blob})    -> Promise<string>, a same-origin URL for <audio>, <img>, new Image():
//                                multi-file: absolute http URL of data/<path> (streams; {blob: true} -> object URL),
//                                single-file: blob: object URL of the decoded bytes (cached per path).
//                                Same-origin in both modes, so WebAudio createMediaElementSource() and
//                                canvas getImageData() work without CORS problems.
//   releaseAssetUrl(path)     revoke a cached object URL when the asset is no longer needed
//   isSingleFile()            -> true inside the single-file build

const PREFIX = 'emb-asset:';
const MIME = {
  ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', flac: 'audio/flac',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml',
  json: 'application/json', txt: 'text/plain', bin: 'application/octet-stream',
};

let listed = null;        // Map<path, manifest entry>
let initPromise = null;
const objectUrls = new Map();   // path -> Promise<object URL>
let warnedEarly = false;

export function isSingleFile() {
  return !!(document.getElementById('emb-manifest') || document.getElementById('emb-mesh'));
}

export function normAssetPath(path) {
  let s = String(path).replace(/^\.\//, '').replace(/^\/+/, '');
  if (s.startsWith('data/')) s = s.slice(5);
  if (!/^[A-Za-z0-9._\-/]+$/.test(s) || s.split('/').some((x) => x === '' || x === '.' || x === '..')) {
    throw new Error('Недопустимый путь ресурса: ' + path);
  }
  return s;
}

function fromManifest(json) {
  const m = new Map();
  for (const e of (json && json.assets) || []) {
    const ent = typeof e === 'string' ? { path: e } : e;
    m.set(normAssetPath(ent.path), ent);
  }
  return m;
}

function readEmbeddedManifest() {
  const el = document.getElementById('emb-manifest');
  listed = fromManifest(el ? JSON.parse(el.textContent) : null);
}

const dataUrl = (p) => new URL('data/' + p, document.baseURI).href;

export function initAssets() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    if (isSingleFile()) { readEmbeddedManifest(); return; }
    try {
      const r = await fetch(dataUrl('manifest.json'), { cache: 'no-cache' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      listed = fromManifest(await r.json());
    } catch (e) {
      console.warn('assets: data/manifest.json не загружен (' + e.message + '), список ресурсов пуст');
      listed = new Map();
    }
  })();
  return initPromise;
}

export function hasAsset(path) {
  let p;
  try { p = normAssetPath(path); } catch (e) { return false; }
  if (!listed) {
    if (isSingleFile()) readEmbeddedManifest();
    else {
      if (!warnedEarly) { warnedEarly = true; console.warn('assets: hasAsset() вызван до initAssets()'); }
      return false;
    }
  }
  return listed.has(p);
}

export function listAssets(prefix = '') {
  if (!listed && isSingleFile()) readEmbeddedManifest();
  return listed ? [...listed.keys()].filter((p) => p.startsWith(prefix)) : [];
}

function need(path) {
  const p = normAssetPath(path);
  if (!listed.has(p)) throw new Error('Ресурс не найден: data/' + p + ' (нет в data/manifest.json)');
  return p;
}

// base64 -> bytes without fetch(data:) (no URL length limits, no network layer at all)
async function decodeBase64(text) {
  let s = text.trim();
  if (/\s/.test(s)) s = s.replace(/\s+/g, '');
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(s);
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0;
  const out = new Uint8Array(Math.floor((s.length * 3) / 4) - pad);
  const CH = 1 << 20;    // 1 MiB of base64 per slice, then yield to keep the page responsive
  let o = 0;
  for (let i = 0; i < s.length; i += CH) {
    const bin = atob(s.slice(i, i + CH));
    for (let k = 0; k < bin.length; k++) out[o++] = bin.charCodeAt(k);
    if (i + CH < s.length) await new Promise((r) => setTimeout(r, 0));
  }
  return out;
}

async function gunzip(u8) {
  const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function embeddedBytes(p) {
  const el = document.getElementById(PREFIX + p);
  if (!el) throw new Error('Ресурс data/' + p + ' не встроен в сборку');
  let u8 = await decodeBase64(el.textContent);
  if (el.dataset.encoding === 'gzip') u8 = await gunzip(u8);
  return u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength ? u8.buffer : u8.slice().buffer;
}

export async function assetBytes(path) {
  await initAssets();
  const p = need(path);
  if (isSingleFile()) return embeddedBytes(p);
  const r = await fetch(dataUrl(p));
  if (!r.ok) throw new Error('Не удалось загрузить data/' + p + ' (' + r.status + ')');
  return r.arrayBuffer();
}

export async function assetText(path) {
  return new TextDecoder().decode(await assetBytes(path));
}

export async function assetJSON(path) {
  return JSON.parse(await assetText(path));
}

export async function assetUrl(path, opts = {}) {
  await initAssets();
  const p = need(path);
  if (!isSingleFile() && !opts.blob) return dataUrl(p);
  let u = objectUrls.get(p);
  if (!u) {
    const type = MIME[p.slice(p.lastIndexOf('.') + 1).toLowerCase()] || 'application/octet-stream';
    u = assetBytes(p).then((buf) => URL.createObjectURL(new Blob([buf], { type })));
    objectUrls.set(p, u);
    u.catch(() => objectUrls.delete(p));
  }
  return u;
}

export function releaseAssetUrl(path) {
  const p = normAssetPath(path);
  const u = objectUrls.get(p);
  if (!u) return;
  objectUrls.delete(p);
  u.then((url) => URL.revokeObjectURL(url), () => {});
}
