// NPC voices while driving: a car crawls along a crowded street (pedestrians on both sidewalks, honking now and
// then). Expectation: no pedestrian speech from farther than ~4 m, quiet volume (closed windows), no ambient
// chatter in the car, and a line that started while on foot is cut when the player drives off.
// Usage: node tools/tests/npc_car.mjs   (server: python3 -m http.server 8812 from the repo root)
import { openGame, check, stats } from './npc_lib.mjs';

const results = [];
const { browser, page, errors } = await openGame();

const drive = await page.evaluate(() => {
  const { G, Vehicle, step } = window.__ggg; const H = window.__npc;
  const lane = H.street(300);
  const a0 = H.along(lane.p, 0);
  G.player.teleport(a0.x, a0.z, a0.h);
  G.time = 13; G.timeSpeed = 0;
  step(30, 1 / 60);
  let upTo = 0;
  const spawnTo = (s1) => { while (upTo < s1) { const seg = { p: [] }; void seg; const a = H.along(lane.p, upTo); for (const side of [1, -1]) { for (const k of [0, 3.5]) { const b = H.along(lane.p, upTo + k); const x = b.x + b.nx * 4.6 * side, z = b.z + b.nz * 4.6 * side; if (G.world.insideBuilding(x, z) || G.world.waterDepth(x, z) > 0) continue; const p = G.peds.spawnAt(['man', 'woman', 'granny'][(Math.random() * 3) | 0], x, z); p.x = x; p.z = z; } } void a; upTo += 7; } };
  spawnTo(70);
  const v = new Vehicle('sedan', a0.x, a0.z, a0.h, {});
  G.player.finishEnter(v);
  const rec0 = window.__tts.rec.length;
  const speed = 8.33; // 30 km/h
  const total = Math.min(H.polyLen(lane.p) - 5, 290);
  let s = 0, frames = 0, honks = 0, nearMin = 1e9, crowd = 0;
  const t0 = G.now;
  while (s < total && frames < 60 * 45) {
    s += speed / 60;
    spawnTo(s + 70);
    const a = H.along(lane.p, s);
    v.x = a.x; v.z = a.z; v.h = a.h; v.vx = Math.sin(a.h) * speed; v.vz = Math.cos(a.h) * speed; v.w = 0;
    if (frames % 360 === 180) { G.peds.honk(v); if (G.audio) G.audio.horn(v); honks++; }
    step(1, 1 / 60); frames++;
    if (frames % 30 === 0) { let n = 0; for (const p of G.peds.list) { const d = Math.hypot(p.x - v.x, p.z - v.z); if (d < 14) n++; if (d < nearMin) nearMin = d; } crowd += n; }
  }
  const recs = window.__tts.rec.slice(rec0).filter((r) => r.ctx && (r.ctx.src === 'ped' || r.ctx.cat));
  return {
    lane: { s: lane.s, len: Math.round(H.polyLen(lane.p)) }, frames, gameSec: +(G.now - t0).toFixed(1), honks,
    avgPedsWithin14m: +(crowd / Math.max(1, frames / 30)).toFixed(1), nearestPed: +nearMin.toFixed(2), pedsTotal: G.peds.list.length,
    inCar: !!G.player.vehicle,
    recs: recs.map((r) => ({ t: +(r.t - t0).toFixed(2), d: +r.ctx.d.toFixed(2), inCar: r.ctx.inCar, cat: r.ctx.cat || null, vol: +r.volume.toFixed(3), text: r.text, cut: r.cut !== null })),
  };
});

console.log('drive:', JSON.stringify({ ...drive, recs: undefined }));
for (const r of drive.recs) console.log('  ', JSON.stringify(r));
const inCar = drive.recs.filter((r) => r.inCar);
const far = inCar.filter((r) => r.d > 4.5);
check(results, 'driving setup: player in car, crowded street', drive.inCar && drive.avgPedsWithin14m >= 3, { avgPedsWithin14m: drive.avgPedsWithin14m, gameSec: drive.gameSec });
check(results, 'in car: zero pedestrian utterances farther than 4.5 m', far.length === 0, { far: far.length, total: inCar.length, dist: stats(inCar.map((r) => r.d)) });
check(results, 'in car: no ambient chatter / greetings', inCar.filter((r) => r.cat === 'ambient' || r.cat === 'greet').length === 0 && (inCar.length === 0 || inCar.every((r) => r.cat)), { cats: [...new Set(inCar.map((r) => r.cat))] });
check(results, 'in car: muffled volume (<= 0.35)', inCar.every((r) => r.vol <= 0.35), stats(inCar.map((r) => r.vol)));

// right next to the car (<= 4 m) a reaction is still heard, muffled
const near = await page.evaluate(() => {
  const { G, step } = window.__ggg;
  const pl = G.player, v = pl.vehicle;
  if (!v) return null;
  v.vx = 0; v.vz = 0; step(2, 1 / 60);
  const out = [];
  for (const d of [2, 3.5, 4.5, 6]) {
    const p = G.peds.spawnAt('man', pl.x + d, pl.z); p.x = pl.x + d; p.z = pl.z; p.state = 'idle'; p.t = 30;
    G.voice.cancel(); G.voice.catNext = {}; G.voice.pedEnd = -1e9;
    const n0 = window.__tts.rec.length;
    const ok = G.voice.ped(p, 'Ну чего сигналишь?', 'react', 'grumble');
    const r = window.__tts.rec[n0];
    out.push({ d, ok, vol: r ? +r.volume.toFixed(3) : null });
    G.peds.remove(p);
  }
  return out;
});
console.log('next to the car:', JSON.stringify(near));
check(results, 'in car: a reaction within 4 m is heard, muffled (<= 0.35); none beyond 4 m', near && near.filter((x) => x.d <= 4).every((x) => x.ok && x.vol > 0 && x.vol <= 0.35) && near.filter((x) => x.d > 4).every((x) => !x.ok), near);

// a line that starts while on foot next to a pedestrian is cut when the player drives off
const cut = await page.evaluate(() => {
  const { G, Vehicle, step } = window.__ggg; const H = window.__npc;
  if (G.player.vehicle) G.player.exitVehicle(true);
  step(5, 1 / 60);
  const pl = G.player;
  const p = G.peds.spawnAt('woman', pl.x + 1.6, pl.z + 0.4); p.x = pl.x + 1.6; p.z = pl.z + 0.4; p.state = 'idle'; p.t = 30;
  window.speechSynthesis.cancel();
  const text = 'Слыхал? На Кагальном сегодня так клюёт, что мой сосед с утра три ведра карасей натаскал, а потом ещё и щуку.';
  const n0 = window.__tts.rec.length;
  // fresh pacing (no cooldowns from the drive above), then the long line
  if (G.voice.catNext) { G.voice.catNext = {}; G.voice.pedEnd = -1e9; }
  const ok = G.voice.ped(p, text, 'ambient');
  step(1, 1 / 60);
  const r = window.__tts.rec.slice(n0).find((x) => text.startsWith(x.text.slice(0, 20)));
  if (!r) return { spoken: false, ok };
  const v = new Vehicle('hatch', pl.x - 2.5, pl.z, pl.h, {});
  G.player.finishEnter(v);
  const t0 = G.now; let cutAt = null;
  for (let i = 0; i < 240; i++) {
    const sp = 14; v.vx = Math.sin(v.h) * sp; v.vz = Math.cos(v.h) * sp; v.x += v.vx / 60; v.z += v.vz / 60;
    step(1, 1 / 60);
    if (r.cut !== null && cutAt === null) cutAt = { t: +(G.now - t0).toFixed(2), d: +Math.hypot(p.x - pl.x, p.z - pl.z).toFixed(1) };
  }
  return { spoken: true, vol: r.volume, dur: +r.dur.toFixed(2), cutAt, chunkText: r.text.slice(0, 40), later: window.__tts.rec.slice(n0 + 1).filter((x) => x.ctx && x.ctx.d !== undefined).map((x) => ({ d: +x.ctx.d.toFixed(1), text: x.text.slice(0, 30) })) };
});
console.log('drive-off:', JSON.stringify(cut));
check(results, 'speech playing on foot is cut after the player gets in and drives off', cut.spoken && cut.cutAt && cut.cutAt.t < cut.dur, cut.cutAt || 'not cut');
check(results, 'no further chunks of that line after driving off', cut.spoken && (!cut.later || cut.later.filter((x) => x.text && cut.chunkText && x.text !== cut.chunkText && x.d > 4.5).length === 0), cut.later);

check(results, 'zero console errors', errors.length === 0, errors.slice(0, 5));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
