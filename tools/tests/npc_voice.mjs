// NPC voices on foot: phrase bank, range and distance fall-off per category, car muffling, cut-offs, pacing in a
// crowd, no repeats, reactions (bumped / sprint / weapon / crash), title-screen silence.
// Usage: node tools/tests/npc_voice.mjs   (server: python3 -m http.server 8812 from the repo root; PORT=... to change)
import { openGame, check, stats } from './npc_lib.mjs';

const results = [];
const { browser, page, errors } = await openGame();

// ---------------------------------------------------------------- phrase bank
const bank = await page.evaluate(async () => {
  const T = await import('/src/pedtalk.js');
  const missing = [];
  for (const [cat, arr] of Object.entries(T.LINES)) for (const t of arr) if (!T.BANK[cat] || !T.BANK[cat].some((e) => e.text === t)) missing.push(cat + ': ' + t);
  const sizes = {}; let total = 0;
  for (const [cat, arr] of Object.entries(T.BANK)) { sizes[cat] = arr.length; total += arr.length; }
  const ctx = { kind: 'man', tod: 'day', weather: 'dry', season: 'summer', to: 'him' };
  const draws = []; for (let i = 0; i < 30; i++) draws.push(T.phrase('ambient', null, ctx).text);
  const winter = []; for (let i = 0; i < 25; i++) winter.push(T.phrase('ambient', null, { ...ctx, season: 'winter', weather: 'snow', kind: 'granny' }).text);
  const summerOnly = T.BANK.ambient.filter((e) => e.s && !e.s.has('winter')).map((e) => e.text);
  const womanLines = T.BANK.ambient.filter((e) => e.k && !e.k.has('granny')).map((e) => e.text);
  // reactions: 12 in a row from one category share the history -> no repeats
  const dodge = []; for (let i = 0; i < 12; i++) dodge.push(T.phrase('dodge', null, ctx).text);
  return { missing, sizes, total, dup30: draws.length - new Set(draws).size, dupDodge: dodge.length - new Set(dodge).size,
    winterWrong: winter.filter((t) => summerOnly.includes(t) || womanLines.includes(t)), her: T.phrase('dodge', null, { ...ctx, to: 'her' }).text };
});
console.log('bank:', JSON.stringify({ sizes: bank.sizes, total: bank.total }));
check(results, 'all original LINES are in the bank', bank.missing.length === 0, bank.missing.slice(0, 5));
check(results, 'bank is varied (>= 250 lines, >= 90 chatter, >= 25 greetings)', bank.total >= 250 && bank.sizes.ambient >= 90 && bank.sizes.greet >= 25, bank.sizes);
check(results, 'shuffle bag: 30 chatter lines in a row without repeats', bank.dup30 === 0, { dup: bank.dup30 });
check(results, 'shuffle bag: 12 dodge reactions in a row without repeats', bank.dupDodge === 0, { dup: bank.dupDodge });
check(results, 'tags: a granny in snowy winter gets no summer or man/woman-only lines', bank.winterWrong.length === 0, bank.winterWrong);

// ---------------------------------------------------------------- range and fall-off per category
const range = await page.evaluate(() => {
  const { G, Vehicle, step } = window.__ggg; const H = window.__npc; const V = G.voice;
  G.settings.peds = 0; G.peds.clear(); G.settings.traffic = 0;
  const lane = H.street(200); const a0 = H.along(lane.p, 20);
  G.player.teleport(a0.x, a0.z, a0.h); step(5, 1 / 60);
  const pl = G.player;
  const p = G.peds.spawnAt('woman', pl.x + 2, pl.z); p.state = 'idle'; p.t = 1e6;
  const D = [1, 3, 5, 7, 9, 10.5, 12, 13.5, 15, 18, 22];
  const run = (cat) => D.map((d) => {
    V.cancel(); V.catNext = {}; V.pedEnd = -1e9; p._vt = {};
    p.x = pl.x + d; p.z = pl.z;
    const n0 = window.__tts.rec.length;
    const ok = V.ped(p, 'Проверка голоса.', cat, 'calm');
    const r = window.__tts.rec[n0];
    return ok && r ? +r.volume.toFixed(3) : 0;
  });
  const foot = { ambient: run('ambient'), greet: run('greet'), react: run('react'), shout: run('shout') };
  const v = new Vehicle('sedan', pl.x, pl.z, pl.h, {}); pl.finishEnter(v); step(2, 1 / 60);
  const car = { ambient: run('ambient'), react: run('react'), shout: run('shout') };
  // an open vehicle (motorbike: spec.open) - no glass, but engine and wind
  const spec0 = v.spec; v.spec = Object.assign(Object.create(spec0), { open: true });
  const open = { ambient: run('ambient'), react: run('react'), shout: run('shout') };
  v.spec = spec0;
  pl.exitVehicle(true); step(10, 1 / 60);
  G.peds.remove(p);
  return { D, foot, car, open };
});
const lastOn = (vols) => { let r = 0; range.D.forEach((d, i) => { if (vols[i] > 0) r = d; }); return r; };
const falling = (vols) => vols.every((x, i) => i === 0 || x <= vols[i - 1] + 1e-9);
console.log('range D =', JSON.stringify(range.D)); for (const [k, v] of Object.entries(range.foot)) console.log('  foot', k.padEnd(7), JSON.stringify(v)); for (const [k, v] of Object.entries(range.car)) console.log('  car ', k.padEnd(7), JSON.stringify(v));
// chatter/greetings start only within 7 / 5.5 m; reactions and shouts are audible to ~90 % of 14 / 20 m (fade-out)
check(results, 'on foot: chatter starts within 7 m, greetings 5.5 m, reactions heard to ~12-14 m, shouts ~18-20 m', lastOn(range.foot.ambient) === 7 && lastOn(range.foot.greet) === 5 && lastOn(range.foot.react) === 12 && lastOn(range.foot.shout) === 18,
  { ambient: lastOn(range.foot.ambient), greet: lastOn(range.foot.greet), react: lastOn(range.foot.react), shout: lastOn(range.foot.shout) });
check(results, 'on foot: volume falls with distance', Object.values(range.foot).every(falling) && range.foot.react[0] > 2.5 * range.foot.react[5], { react1m: range.foot.react[0], react10m: range.foot.react[5] });
check(results, 'in car: no chatter at all; reactions/shouts only within 4 m', range.car.ambient.every((x) => x === 0) && lastOn(range.car.react) <= 3 && lastOn(range.car.shout) <= 3 && range.car.react[0] > 0, { react: lastOn(range.car.react), shout: lastOn(range.car.shout) });
check(results, 'open vehicle: no chatter, half radius (reactions <= 7 m, shouts <= 10 m), x0.6', range.open.ambient.every((x) => x === 0) && lastOn(range.open.react) === 7 && lastOn(range.open.shout) === 9
  && range.open.react.every((x, i) => x === 0 || Math.abs(x - 0.6 * range.foot.react[i]) < 0.002), { react: lastOn(range.open.react), shout: lastOn(range.open.shout), react1m: range.open.react[0] });
check(results, 'in car: x0.3 of the on-foot volume', range.car.react.every((x, i) => x === 0 || Math.abs(x - 0.3 * range.foot.react[i]) < 0.002), { car1m: range.car.react[0], foot1m: range.foot.react[0] });

// ---------------------------------------------------------------- cut-offs, phrases, story lines
const cuts = await page.evaluate(() => {
  const { G, Vehicle, step } = window.__ggg; const V = G.voice; const pl = G.player;
  const fresh = () => { V.cancel(); V.catNext = {}; V.pedEnd = -1e9; };
  const mk = (dx) => { const p = G.peds.spawnAt('granny', pl.x + dx, pl.z); p.x = pl.x + dx; p.z = pl.z; p.state = 'idle'; p.t = 1e6; p._vt = {}; return p; };
  const long = 'Ох, сынок, слухай. На Кагальном сегодня так клюёт, что сосед с утра три ведра карасей натаскал. А потом ещё и щуку поймал, во какую!';
  const out = {};
  // 1) walking away: the volume of each next phrase drops, the line is cut past the radius
  fresh(); let p = mk(1.5);
  let n0 = window.__tts.rec.length;
  out.parts = V.ped(p, long, 'ambient', 'calm') && V.cur ? V.cur.parts.length : 0;
  const vols = []; let cutD = null;
  for (let i = 0; i < 60 * 12 && cutD === null; i++) {
    pl.x -= 1.2 / 60; step(1, 1 / 60);
    const recs = window.__tts.rec.slice(n0); if (recs.length > vols.length) vols.push(+recs[recs.length - 1].volume.toFixed(3));
    if (!V.cur || V.cur.ped !== p) cutD = +Math.hypot(p.x - pl.x, p.z - pl.z).toFixed(1);
  }
  out.walkVols = vols; out.endD = cutD; out.lastWhy = (V.log.filter((e) => e.res === 'cut').pop() || {}).why || 'ended';
  // 2) teleport away mid-line: cut at once
  fresh(); p.x = pl.x + 2; p.z = pl.z; p._vt = {};
  V.ped(p, long, 'react', 'calm'); step(1, 1 / 60);
  pl.teleport(pl.x + 30, pl.z, pl.h); step(2, 1 / 60);
  out.teleportCut = !V.cur;
  pl.teleport(pl.x - 30, pl.z, pl.h); step(2, 1 / 60);
  // 3) getting into a car cuts pedestrian speech even right next to it
  fresh(); p.x = pl.x + 1.5; p.z = pl.z; p._vt = {};
  V.ped(p, long, 'react', 'calm'); step(1, 1 / 60);
  const v = new Vehicle('hatch', pl.x - 2, pl.z, pl.h, {}); pl.finishEnter(v); step(2, 1 / 60);
  out.carCut = !V.cur; out.carWhy = (V.log.filter((e) => e.res === 'cut').pop() || {}).why;
  // 4) a story line survives driving off, the car, distance
  fresh(); n0 = window.__tts.rec.length;
  V.line('Бабуля Зося: Унучак, выручай! Вишню надо с сада на рынок перевезти, а мой дед опять на рыбалке.');
  for (let i = 0; i < 90; i++) { v.x += 0.25; step(1, 1 / 60); }
  out.storyAlive = !!V.cur && V.cur.cat === 'story'; out.storyVol = window.__tts.rec[n0] ? window.__tts.rec[n0].volume : null;
  // 5) a pedestrian cannot interrupt a story line, a shout interrupts chatter
  p.x = pl.x + 1; p.z = pl.z; p._vt = {}; V.catNext = {}; V.pedEnd = -1e9;
  out.pedOverStory = V.ped(p, 'Ай!', 'shout', 'scared');
  pl.exitVehicle(true); step(10, 1 / 60); fresh();
  p.x = pl.x + 2; p.z = pl.z; p._vt = {};
  const q = mk(-2);
  V.ped(p, long, 'ambient'); out.shoutOverChat = V.ped(q, 'Міліцыя!!!', 'shout', 'shout') && V.cur && V.cur.ped === q;
  fresh(); G.peds.remove(p); G.peds.remove(q);
  return out;
});
console.log('cuts:', JSON.stringify(cuts));
check(results, 'long line split into phrases, volume re-evaluated per phrase while walking away', cuts.parts >= 2 && cuts.walkVols.length >= 2 && cuts.walkVols[1] < cuts.walkVols[0], { parts: cuts.parts, vols: cuts.walkVols });
check(results, 'walking away: the line ends/cuts before ~13 m', cuts.endD !== null && cuts.endD <= 13.5, { d: cuts.endD, why: cuts.lastWhy });
check(results, 'teleporting away cuts pedestrian speech', cuts.teleportCut);
check(results, 'getting into a car cuts pedestrian speech', cuts.carCut && cuts.carWhy === 'car', cuts.carWhy);
check(results, 'story line is not cut by the car or distance, full volume', cuts.storyAlive && cuts.storyVol > 0.6, { alive: cuts.storyAlive, vol: cuts.storyVol });
check(results, 'priorities: pedestrian cannot interrupt a story line; a shout interrupts chatter', cuts.pedOverStory === false && cuts.shoutOverChat === true, { pedOverStory: cuts.pedOverStory, shoutOverChat: cuts.shoutOverChat });

// ---------------------------------------------------------------- a walk through a crowd: pacing, range, no repeats
const crowd = await page.evaluate(() => {
  const { G, step } = window.__ggg; const H = window.__npc; const V = G.voice;
  G.settings.peds = 34; G.time = 13; G.timeSpeed = 0;
  const lane = H.street(260);
  H.populate(lane, 200, 6);
  V.cancel(); V.catNext = {}; V.pedEnd = -1e9;
  const l0 = V.log.length, r0 = window.__tts.rec.length, t0 = G.now;
  let s = 10, near = 0, samples = 0;
  for (let f = 0; f < 60 * 90; f++) {
    s += 1.3 / 60;
    const a = H.along(lane.p, s); G.player.teleport(a.x + a.nx * 4.6, a.z + a.nz * 4.6, a.h);
    step(1, 1 / 60);
    if (f % 60 === 0) { samples++; for (const p of G.peds.list) if (Math.hypot(p.x - G.player.x, p.z - G.player.z) < 11) near++; }
  }
  const log = V.log.slice(l0).filter((e) => e.kind && e.kind !== 'fixed');
  const spoken = log.filter((e) => e.res === 'spoken');
  const recs = window.__tts.rec.slice(r0).filter((r) => r.ctx && r.ctx.src === 'ped');
  const starts = spoken.map((e) => e.t);
  const gaps = starts.slice(1).map((t, i) => +(t - starts[i]).toFixed(2));
  const by = {}; for (const e of log) { by[e.cat] = by[e.cat] || {}; by[e.cat][e.res] = (by[e.cat][e.res] || 0) + 1; }
  return { sec: +(G.now - t0).toFixed(1), avgNear: +(near / samples).toFixed(1), by, spoken: spoken.map((e) => ({ t: +(e.t - t0).toFixed(1), cat: e.cat, d: e.d, vol: e.vol, text: e.text })),
    gaps, maxD: Math.max(0, ...recs.map((r) => r.ctx.d)), texts: spoken.map((e) => e.text) };
});
console.log('crowd:', JSON.stringify({ sec: crowd.sec, avgNear: crowd.avgNear, by: crowd.by }));
for (const s of crowd.spoken) console.log('  ', JSON.stringify(s));
const chat = crowd.spoken.filter((s) => s.cat === 'ambient' || s.cat === 'greet');
check(results, 'crowd walk: chatter happens, but not with everyone (<= 1 line per 6 s)', chat.length >= 3 && chat.length <= crowd.sec / 6, { lines: chat.length, sec: crowd.sec, avgPedsWithin11m: crowd.avgNear });
check(results, 'crowd walk: chatter starts only within 7 m (greetings 5.5 m), clearly audible', chat.every((s) => (s.cat === 'ambient' ? s.d <= 7 : s.d <= 5.5) && s.vol >= 0.1), { d: stats(chat.map((s) => s.d)), vol: stats(chat.map((s) => s.vol)) });
check(results, 'crowd walk: lines never overlap and keep a pause (>= 2 s between starts)', crowd.gaps.every((g) => g >= 2), stats(crowd.gaps));
check(results, 'crowd walk: no line repeated', new Set(crowd.texts).size === crowd.texts.length, { n: crowd.texts.length });

// ---------------------------------------------------------------- reactions
const react = await page.evaluate(() => {
  const { G, Vehicle, step } = window.__ggg; const V = G.voice; const pl = G.player; const P = G.peds;
  G.settings.peds = 0; P.clear(); step(2, 1 / 60);
  const fresh = () => { V.cancel(); V.catNext = {}; V.pedEnd = -1e9; };
  const mk = (dx, dz) => { const p = P.spawnAt('man', pl.x + dx, pl.z + dz); p.x = pl.x + dx; p.z = pl.z + dz; p.state = 'idle'; p.t = 1e6; return p; };
  const out = {};
  // bumped: the player walks into a person
  fresh(); let p = mk(Math.sin(pl.h) * 0.45, Math.cos(pl.h) * 0.45); let said = null;
  for (let i = 0; i < 12 && !said; i++) { p.bumpAt = -99; p._vt = {}; p.bubble = null; pl.vx = Math.sin(pl.h) * 3; pl.vz = Math.cos(pl.h) * 3; p.x = pl.x + Math.sin(pl.h) * 0.45; p.z = pl.z + Math.cos(pl.h) * 0.45; P.update(1 / 60); if (p.bubble) said = p.bubble.text; }
  out.bumped = said; P.remove(p);
  // sprinting past
  fresh(); p = mk(1.5, 0); said = null;
  for (let i = 0; i < 12 && !said; i++) { p.runAt = -99; p.bubble = null; p._vt = {}; pl.vx = 7; pl.vz = 0; P.notice(p, pl); if (p.bubble) said = p.bubble.text; }
  out.sprint = said; P.remove(p); pl.vx = 0;
  // a gun in hand, looking at a person
  fresh(); const w = G.weapons, cur = w.cur; w.cur = 'pistol';
  p = mk(Math.sin(pl.h) * 4, Math.cos(pl.h) * 4); P.notice(p, pl);
  out.weapon = p.bubble ? p.bubble.text : null; out.weaponFlee = p.state === 'flee'; w.cur = cur; P.remove(p);
  // the player's car crashes: the nearest person stops, looks and comments
  fresh(); p = mk(6, 0); p.state = 'walk';
  const v = new Vehicle('sedan', pl.x, pl.z, pl.h, {}); pl.finishEnter(v);
  v.vx = 12; v.vz = 0; P.crashCheck(pl); v.vx = 1.5; P.crashCheck(pl);
  out.crash = p.bubble ? p.bubble.text : null; out.crashIdle = p.state === 'idle';
  pl.exitVehicle(true); step(5, 1 / 60); P.remove(p);
  // the title screen: nobody talks
  fresh(); p = mk(2, 0); const st = G.state; G.state = 'title';
  const n0 = window.__tts.rec.length; out.titleOk = V.ped(p, 'Добры дзень!', 'ambient'); for (let i = 0; i < 4; i++) P.chatter(p, pl);
  out.titleSpoken = window.__tts.rec.length - n0; G.state = st; P.remove(p); fresh();
  return out;
});
console.log('reactions:', JSON.stringify(react));
check(results, 'reaction: shouldered aside by the player', !!react.bumped, react.bumped);
check(results, 'reaction: the player sprints past', !!react.sprint, react.sprint);
check(results, 'reaction: sees a gun (and may run)', !!react.weapon, { line: react.weapon, flee: react.weaponFlee });
check(results, 'reaction: witnesses the player crash (stops to look)', !!react.crash && react.crashIdle, react.crash);
check(results, 'title screen: pedestrians are silent', react.titleOk === false && react.titleSpoken === 0, react.titleSpoken);

// ---------------------------------------------------------------- voices, profiles, phrases, settings
const prof = await page.evaluate(async () => {
  const { G } = window.__ggg; const V = G.voice; const pl = G.player;
  const VM = await import('/src/voice.js');
  const out = { kinds: {} };
  for (const kind of ['man', 'woman', 'granny', 'police']) {
    const ps = []; for (let i = 0; i < 12; i++) { const p = G.peds.spawnAt(kind, pl.x + 3, pl.z); ps.push(p); }
    const vp = ps.map((p) => V.profile(p));
    const voices = vp.map((x) => (V.pick(x.female, x.seed) || {}).name || '-');
    out.kinds[kind] = { pitch: [+Math.min(...vp.map((x) => x.pitch)).toFixed(2), +Math.max(...vp.map((x) => x.pitch)).toFixed(2)], rate: [+Math.min(...vp.map((x) => x.rate)).toFixed(2), +Math.max(...vp.map((x) => x.rate)).toFixed(2)],
      voices: [...new Set(voices.map((n) => n.split(' ')[1]))], female: vp.every((x) => x.female) ? 'all' : vp.some((x) => x.female) ? 'some' : 'none' };
    for (const p of ps) G.peds.remove(p);
  }
  out.recVoices = [...new Set(window.__tts.rec.map((r) => r.voice))];
  out.recLangs = [...new Set(window.__tts.rec.map((r) => r.lang))];
  out.split = VM.phrases('Слыхал? На Кагальном сегодня так клюёт, что мой сосед с утра три ведра карасей натаскал, а потом ещё и щуку.');
  out.split2 = VM.phrases('Ох, сынок, слухай. На Кагальном сегодня так клюёт, что сосед с утра три ведра карасей натаскал. А потом ещё и щуку поймал, во какую!');
  // "Голоса жителей": slider in the settings menu, persisted
  G.hud.openMenu('settings');
  const el = document.getElementById('sPedVoice');
  out.slider = !!el; out.sliderLabel = el ? el.parentElement.textContent.trim() : null; out.default = el ? Number(el.value) : null;
  if (el) { el.value = '0.35'; el.dispatchEvent(new Event('input')); }
  out.setting = G.settings.pedVoice;
  try { out.saved = JSON.parse(localStorage.getItem('ggg_settings_v1')).pedVoice; } catch (e) { out.saved = null; }
  G.hud.closeMenu(); G.settings.pedVoice = out.default; G.game.saveSettings();
  return out;
});
console.log('profiles:', JSON.stringify(prof.kinds));
console.log('voices used:', JSON.stringify(prof.recVoices), JSON.stringify(prof.recLangs));
console.log('phrases:', JSON.stringify(prof.split), JSON.stringify(prof.split2));
const K = prof.kinds;
check(results, 'profiles: women/grannies female and higher, men/police male and lower, grannies slower, spread within a type', K.woman.female === 'all' && K.granny.female === 'all' && K.man.female === 'none' && K.police.female === 'none'
  && K.granny.pitch[0] > K.man.pitch[1] && K.granny.rate[1] < K.man.rate[1] && K.man.pitch[1] - K.man.pitch[0] > 0.15 && K.woman.rate[1] - K.woman.rate[0] > 0.08, K);
check(results, 'several voices per gender are used (stable per person)', K.man.voices.length >= 2 && K.woman.voices.length >= 2, { man: K.man.voices, woman: K.woman.voices });
check(results, 'only Russian voices spoke (the en-US default was never used)', prof.recLangs.every((l) => /^ru/.test(l)) && !prof.recVoices.some((v) => /English/.test(v || '')), prof.recLangs);
check(results, 'overlong sentences split at a comma, sentences kept whole otherwise', prof.split.length === 2 && prof.split.every((x) => x.length >= 25) && prof.split2.length === 3, prof.split.map((x) => x.length));
check(results, 'setting "Голоса жителей": slider, default 0.8, persisted', prof.slider && /Голоса жителей/.test(prof.sliderLabel) && prof.default === 0.8 && prof.setting === 0.35 && prof.saved === 0.35, { label: prof.sliderLabel, def: prof.default, set: prof.setting, saved: prof.saved });

check(results, 'zero console errors', errors.length === 0, errors.slice(0, 5));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
