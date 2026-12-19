// Downloads the game data with progress reporting.
import { G } from './game.js';
import { initAssets } from './assets.js';

async function fetchBytes(url, onBytes) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('Не удалось загрузить ' + url + ' (' + r.status + ')');
  if (!r.body || !r.body.getReader) {
    const b = new Uint8Array(await r.arrayBuffer());
    onBytes(b.length);
    return b;
  }
  const reader = r.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onBytes(value.length);
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

async function gunzip(u8) {
  if (u8[0] !== 0x1f || u8[1] !== 0x8b) return u8; // already decompressed by the server
  const ds = new DecompressionStream('gzip');
  const stream = new Blob([u8]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function loadImage(url) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('Не удалось загрузить ' + url));
    img.src = url;
  });
}

// Single-file build (installer / offline copy): data is embedded in the page.
async function loadEmbedded(progress) {
  const txt = (id) => document.getElementById(id).textContent;
  progress(0.2, 'Распаковка данных города…');
  const gz = new Uint8Array(await (await fetch('data:application/octet-stream;base64,' + txt('emb-mesh').trim())).arrayBuffer());
  const mesh = await gunzip(gz);
  G.meshBuf = mesh.buffer.slice(mesh.byteOffset, mesh.byteOffset + mesh.byteLength);
  progress(0.6, 'Чтение карты…');
  G.data = JSON.parse(txt('emb-city'));
  G.wd = JSON.parse(txt('emb-world'));
  G.mapImg = await loadImage(txt('emb-map').trim());
  progress(1, 'Готово');
}

function b64ToBytes(str) {
  const bin = atob(str.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function loadAll(progress) {
  await initAssets(); // asset list (data/manifest.json or the embedded copy) for src/assets.js
  if (document.getElementById('emb-mesh')) return loadEmbedded(progress);
  // hosts that cannot serve .gz files get the same bytes as base64 text
  const b64 = !!window.__MESH_B64;
  const total = (b64 ? 5630136 : 4222600) + 1716222 + 743456 + 3982637;
  let got = 0;
  const tick = (n) => { got += n; progress(Math.min(0.99, got / total), 'Загрузка данных города: ' + (got / 1048576).toFixed(1) + ' МБ'); };
  const dec = new TextDecoder();
  const [meshGz, cityBytes, worldBytes] = await Promise.all([
    fetchBytes(b64 ? 'data/city_mesh.b64.txt' : 'data/city_mesh.bin.gz', tick),
    fetchBytes('data/city.json', tick),
    fetchBytes('data/world.json', tick),
  ]);
  progress(0.97, 'Распаковка геометрии…');
  const mesh = await gunzip(b64 ? b64ToBytes(dec.decode(meshGz)) : meshGz);
  G.meshBuf = mesh.buffer.slice(mesh.byteOffset, mesh.byteOffset + mesh.byteLength);
  G.data = JSON.parse(dec.decode(cityBytes));
  G.wd = JSON.parse(dec.decode(worldBytes));
  G.mapImg = await loadImage('data/map.png');
  tick(3982637);
}
