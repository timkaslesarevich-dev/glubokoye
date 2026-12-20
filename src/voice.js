// Voice-over for dialogue and passers-by using the system's speech synthesis (Microsoft voices in Windows/Edge).
// Works offline in Edge; where no Russian/Belarusian voice is installed (or the voice is switched off) the speech
// runs "virtually": same gating, pacing and timing, only the bubbles/subtitles show.
//
// speechSynthesis cannot be routed through WebAudio: there is only a per-utterance volume/pitch/rate/voice and a
// global cancel(). Pedestrian speech is therefore "spatialised" here:
//  - every category has an audible radius on foot and in a car (closed windows: <= 4 m, x0.3 volume; an open
//    vehicle with spec.open, e.g. a motorbike: half the radius, x0.6; no chatter in any vehicle);
//  - the volume of each phrase is computed from the distance to the player at the moment it starts; long lines are
//    split into phrases, so the volume is re-evaluated (and the rest dropped) while the player walks/drives away;
//  - speech of a pedestrian who left the radius (player walked/drove off, ped despawned) is cut, and so is any
//    pedestrian speech when the player gets into a vehicle (the door closes);
//  - higher priority interrupts lower: story (missions, TV) > conversation > shouts > reactions > chatter;
//  - pacing: per category a global gap between lines and a pause after any pedestrian line, plus a per-person
//    cooldown, so the town does not chatter non-stop.
// Story lines (missions, TV, scripted characters) are never cut by any of this.
import { G } from './game.js';
import { clamp } from './util.js';

// "Голоса жителей" slider; older saved settings have no such key (main.js merges saved settings over this)
if (G.settings.pedVoice === undefined) G.settings.pedVoice = 0.8;

const FEMALE = /irina|svetlana|dariya|daria|katya|ekaterina|elena|alena|alyona|milena|anna|polina|natalia|female|жен/i;
const MALE = /pavel|dmitr|maxim|yuri|ivan|nikolai|sergei|\bmale\b|муж/i;
const genderOf = (name) => (FEMALE.test(name) ? 'f' : MALE.test(name) ? 'm' : '?');

// foot/car: audible radius (m; the line fades out towards it and is cut past it); start: a line of this category
// only starts this close (chatter starts near the player, then fades as they walk away); gain: loudness;
// prio: priority; gap: s between line starts of this category (anyone); quiet: s of silence after any pedestrian
// line; cd: s before the same person says a line of this category again
export const SPEECH_CATS = {
  ambient: { foot: 11, start: 7, car: 0, gain: 0.75, prio: 1, gap: 9, quiet: 4, cd: 45 },  // chatter, jokes, complaints
  greet: { foot: 7, start: 5.5, car: 0, gain: 0.8, prio: 1, gap: 6, quiet: 2, cd: 120 },   // a passer-by greets the player
  react: { foot: 14, car: 4, gain: 0.95, prio: 2, gap: 1.2, quiet: 0, cd: 4 },   // bumped, honked at, weapon, crash...
  shout: { foot: 20, car: 4, gain: 1.0, prio: 3, gap: 0.4, quiet: 0, cd: 2.5 },  // panic, police orders, run over
  talk: { foot: 8, car: 0, gain: 1.0, prio: 4, gap: 0, quiet: 0, cd: 0 },        // conversation started by the player
  story: { foot: Infinity, car: Infinity, gain: 1, prio: 5, gap: 0, quiet: 0, cd: 0 }, // missions, TV, scripted
};
const CAR_GAIN = 0.3;   // closed windows
const OPEN_GAIN = 0.6;  // open vehicle (vehicle.spec.open, e.g. a motorbike): engine and wind, no glass
const NEAR = 1.5;       // full volume up to this distance
const MIN_REL = 0.05;   // a phrase quieter than this (relative to the sliders) is not started at all

export const EMOTIONS = {
  calm: { pitch: 0, rate: 0, gain: 1 },
  happy: { pitch: 0.08, rate: 0.05, gain: 1.05 },
  joke: { pitch: 0.05, rate: 0.03, gain: 1 },
  surprised: { pitch: 0.12, rate: 0.06, gain: 1.1 },
  angry: { pitch: -0.04, rate: 0.12, gain: 1.15 },
  scared: { pitch: 0.16, rate: 0.2, gain: 1.15 },
  shout: { pitch: 0.06, rate: 0.08, gain: 1.25 },
  sad: { pitch: -0.08, rate: -0.08, gain: 0.85 },
  grumble: { pitch: -0.1, rate: -0.04, gain: 0.8 },
  whisper: { pitch: 0.02, rate: -0.05, gain: 0.6 },
};

const isBelarusian = (s) => /[ўЎіІ]/.test(s);
// Russian voices do not know the Belarusian letters: і → и, ў → у, apostrophe before a vowel → ъ
function speakable(text, lang) {
  let s = text.replace(/[«»"*„“”]/g, '').replace(/\s+/g, ' ').trim();
  if (!/^be/i.test(lang || '')) s = s.replace(/ў/g, 'у').replace(/Ў/g, 'У').replace(/і/g, 'и').replace(/І/g, 'И').replace(/['’ʼ](?=[яеёюиЯЕЁЮИ])/g, 'ъ');
  return s;
}
// split a sentence longer than ~90 characters at the comma/dash nearest to its middle (each half >= 25 chars)
function halve(s) {
  if (s.length <= 90) return [s];
  let best = -1;
  const re = /[,;:]\s|\s[—–]\s/g;
  for (let m; (m = re.exec(s));) { const i = m.index + (m[0][0] === ' ' ? 0 : 1); if (i >= 25 && s.length - i >= 25 && (best < 0 || Math.abs(i - s.length / 2) < Math.abs(best - s.length / 2))) best = i; }
  if (best < 0) return [s];
  return [...halve(s.slice(0, best).trim()), ...halve(s.slice(best).replace(/^[\s—–]+/, '').trim())];
}
// split a long line into phrases of at least ~28 characters at sentence boundaries (overlong sentences at a comma)
export function phrases(text) {
  if (text.length <= 48) return [text];
  const parts = text.match(/[^.!?…]+[.!?…]+[»"]?\s*|[^.!?…]+$/g) || [text];
  const out = [];
  let cur = '';
  for (const p of parts) {
    if (!cur || cur.length < 28) cur += p;
    else { out.push(cur.trim()); cur = p; }
  }
  if (cur.trim()) { if (out.length && cur.trim().length < 12) out[out.length - 1] += ' ' + cur.trim(); else out.push(cur.trim()); }
  return out.flatMap(halve);
}
const frac = (x) => x - Math.floor(x);
// a word ending (Cyrillic-aware: \b only knows ASCII letters)
const END = '(?![а-яёіўА-ЯЁІЎ])';
const FEMALE_SPEAKER = new RegExp(`(а|я|Ирина|Галя|Зося|почты)${END}|бабул|начальниц|экскурсовод|диктар|дыктар`, 'i');
const MALE_SPEAKER = /барон|тоха|сеня|вова|гаечка|сторож|пассажир|барбос|турист/i;

export class Voice {
  constructor() {
    this.ok = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
    this.voices = [];
    this.cur = null;      // the request being spoken: { tok, cat, prio, ped, me, parts, i, pt, virtual, ... }
    this.tok = 0;
    this.log = [];        // recent requests (spoken, gated, cut...) for diagnostics and tests
    this.counts = { spoken: 0, virtual: 0, gated: 0, quiet: 0, cool: 0, busy: 0, cut: 0 };
    this.catNext = {};    // category -> game time before which no new line of it starts
    this.pedEnd = -1e9;   // game time the last pedestrian line ended
    this.wasInCar = false;
    if (!this.ok) return;
    const load = () => {
      try { this.voices = speechSynthesis.getVoices().filter((v) => /^(ru|be|uk)/i.test(v.lang)); } catch (e) { this.voices = []; }
    };
    load();
    try { speechSynthesis.addEventListener('voiceschanged', load); } catch (e) { /* old browsers */ }
  }

  // ---------------------------------------------------------------- voices and profiles
  // be-BY for Belarusian lines when installed, otherwise ru-RU (then be, uk); `seed` picks a stable voice per speaker
  pick(female, seed = 0, be = false) {
    const by = (re) => this.voices.filter((v) => re.test(v.lang));
    let list = (be && by(/^be/i).length) ? by(/^be/i) : by(/^ru/i);
    if (!list.length) list = by(/^be/i);
    if (!list.length) list = this.voices;
    if (!list.length) return null;
    const want = list.filter((v) => genderOf(v.name) === (female ? 'f' : 'm'));
    const any = want.length ? want : list.filter((v) => genderOf(v.name) === '?');
    const pool = any.length ? any : list;
    return pool[Math.floor(frac(seed) * pool.length) % pool.length];
  }
  // a stable voice character for a pedestrian: voice, pitch/rate ranges and loudness by type
  profile(p) {
    if (p.vp) return p.vp;
    const id = typeof p.id === 'number' ? p.id : Math.random();
    const r1 = frac(id * 7.31 + 0.13), r2 = frac(id * 13.7 + 0.71), r3 = frac(id * 29.3 + 0.37);
    const k = p.kind;
    let female = k === 'woman' || k === 'granny';
    let pitch, rate;
    if (k === 'granny') { pitch = 1.16 + r2 * 0.24; rate = 0.84 + r3 * 0.1; }
    else if (k === 'kid') { female = r1 < 0.5; pitch = 1.4 + r2 * 0.25; rate = 1.06 + r3 * 0.14; }
    else if (female) { pitch = 1.02 + r2 * 0.28; rate = 0.98 + r3 * 0.16; }
    else if (k === 'police') { pitch = 0.72 + r2 * 0.12; rate = 1.0 + r3 * 0.08; }
    else { pitch = 0.74 + r2 * 0.3; rate = 0.94 + r3 * 0.18; }
    p.vp = { female, pitch, rate, seed: r1, loud: (k === 'kid' ? 0.8 : 0.9) + r3 * 0.2 };
    return p.vp;
  }
  playerProfile() {
    const a = G.player && G.player.appearance;
    const female = !!(a && (a.gender === 'female' || a.sex === 'f'));
    return { female, pitch: female ? 1.08 : 0.96, rate: 1.03, seed: 0.77, loud: 1 };
  }

  // ---------------------------------------------------------------- volume
  // 0..1 relative loudness (no sliders); 0 = out of range
  rel(cat, d, inCar, gain = 1) {
    const C = SPEECH_CATS[cat] || SPEECH_CATS.react;
    const R = this.radius(C, inCar);
    if (!(R > 0) || d > R) return 0;
    const fall = d <= NEAR ? 1 : Math.pow(clamp(1 - (d - NEAR) / (C.foot - NEAR), 0, 1), 1.3);
    return C.gain * gain * fall * (inCar ? (this.open() ? OPEN_GAIN : CAR_GAIN) : 1);
  }
  // audible radius of a category for the player on foot / in a closed car / on an open vehicle (half the foot
  // radius, at least the car one; never chatter)
  radius(C, inCar) {
    if (!inCar) return C.foot;
    return this.open() ? (C.car > 0 ? Math.max(C.car, C.foot * 0.5) : 0) : C.car;
  }
  open() { const v = G.player && G.player.vehicle; return !!(v && v.spec && v.spec.open); }
  distTo(p) { const pl = G.player; return pl ? Math.hypot(p.x - pl.x, p.z - pl.z) : 0; }
  inCar() { return !!(G.player && G.player.vehicle); }

  // ---------------------------------------------------------------- public API
  // story / mission dialogue "Имя: реплика": normal volume, interrupts everything; the speaker decides the voice
  line(text, opts = {}) {
    const m = /^([^:]{2,40}):\s*(.+)$/.exec(text);
    if (!m) { this.speak({ text, cat: 'story', female: false, pitch: 1, rate: 1.05, seed: 0.5 }); return; }
    const who = m[1].trim();
    const female = FEMALE_SPEAKER.test(who) && !MALE_SPEAKER.test(who);
    let h = 0; for (const ch of who) h = (h * 31 + ch.charCodeAt(0)) % 997;
    const pitch = (female ? 1.1 : 0.85) + (h % 7) * 0.04 + (/бабул/i.test(who) ? 0.15 : 0) + (/барон/i.test(who) ? -0.15 : 0);
    // opts.at = {x, z} with opts.cat (e.g. 'react') makes the line positional, like a pedestrian's
    const at = opts.at && opts.cat && opts.cat !== 'story' ? opts.at : null;
    this.speak({ text: m[2], cat: at ? opts.cat : 'story', ped: at, fixed: !!at, female, pitch, rate: /барон/i.test(who) ? 0.95 : 1.05, seed: h / 997, kind: at ? 'fixed' : null });
  }
  // low-level (kept for compatibility): priority lines interrupt chatter
  say(text, opts = {}) {
    this.speak({ text, cat: opts.priority ? 'story' : 'react', female: !!opts.female, pitch: opts.pitch ?? 1, rate: opts.rate ?? 1.05, seed: opts.seed ?? 0.5 });
  }
  // a pedestrian speaks: positional, by category and emotion; true when the line is uttered (heard, or shown
  // as a bubble in virtual mode); false when out of range, too quiet, cooling down or the channel is busy
  ped(p, text, cat = 'react', emo = 'calm') {
    const vp = this.profile(p);
    const E = EMOTIONS[emo] || EMOTIONS.calm;
    return this.speak({ text, cat, ped: p, emo, female: vp.female, pitch: vp.pitch + E.pitch, rate: vp.rate + E.rate, gain: E.gain * vp.loud, seed: vp.seed, kind: p.kind });
  }
  // the player's own line in a conversation
  player(text, emo = 'calm') {
    const vp = this.playerProfile();
    const E = EMOTIONS[emo] || EMOTIONS.calm;
    return this.speak({ text, cat: 'talk', me: true, female: vp.female, pitch: vp.pitch + E.pitch, rate: vp.rate + E.rate, gain: E.gain, seed: vp.seed, kind: 'player' });
  }
  // could pedestrian `p` start a line of category `cat` right now? (range, state, cooldowns, channel)
  ready(p, cat) {
    const C = SPEECH_CATS[cat];
    if (!C || G.state !== 'play' || !G.player) return false;
    const d = this.distTo(p);
    if ((C.start && d > C.start) || this.rel(cat, d, this.inCar(), 1) < MIN_REL) return false;
    if (!this.cooled(p, cat, C)) return false;
    return !this.cur || C.prio > this.cur.prio;
  }
  // seconds a line takes (used when speech is unavailable and for pacing)
  estimate(text, rate = 1.05) { return 0.35 + (text.length * 0.062) / Math.max(0.5, rate); }

  speaking(p) { return !!(this.cur && p && this.cur.ped === p); }
  busy(prio = 0) { return !!(this.cur && this.cur.prio >= prio); }
  // cut whatever is playing (pause, settings, game over)
  cancel() { this.stop('cancel'); }
  // cut pedestrian speech but keep story lines
  stopPeds(reason = 'stop') { if (this.cur && this.cur.cat !== 'story') this.stop(reason); }
  cancelSpeaker(p, reason = 'speaker') { if (this.cur && this.cur.ped === p) this.stop(reason); }

  // per frame: advance virtual speech, catch lost end events, cut pedestrian speech that went out of range
  update() {
    const inCar = this.inCar();
    const entered = inCar && !this.wasInCar;
    this.wasInCar = inCar;
    const c = this.cur;
    if (!c) return;
    const now = G.now;
    if (c.virtual) {
      if (now >= c.endAt) { this.next(c); if (this.cur !== c) return; }
    } else {
      let synthBusy = true;
      try { synthBusy = speechSynthesis.speaking || speechSynthesis.pending; } catch (e) { synthBusy = false; }
      if (this.cur !== c) return; // the poll above may have finished it (end event)
      if (now > c.deadline) { this.stop('timeout'); return; }
      // the end event got lost (happens in Chrome): go on with the next phrase
      if (!synthBusy && now - c.partAt > 0.6) { this.next(c); if (this.cur !== c) return; }
    }
    if (c.cat === 'story') return;
    if (G.state !== 'play') { this.stop('state'); return; }
    if (entered) { this.stop('car'); return; }
    if (c.me) { if (inCar) this.stop('car'); return; }
    const p = c.ped;
    if (!p) return;
    const C = SPEECH_CATS[c.cat];
    const R = this.radius(C, inCar);
    const d = this.distTo(p);
    const gone = !c.req.fixed && (p.state === 'passenger' || (G.peds && !G.peds.list.includes(p)));
    if (gone || !(R > 0) || d > R * 1.12 + 0.6) this.stop(gone ? 'gone' : inCar && R < C.foot ? 'car' : 'range', d);
  }

  // ---------------------------------------------------------------- internals
  cooled(p, cat, C) {
    const now = G.now;
    if (now < (this.catNext[cat] || -1e9)) return false;
    if (C.quiet && now - this.pedEnd < C.quiet) return false;
    if (C.cd && p && p._vt && now - (p._vt[cat] ?? -1e9) < C.cd) return false;
    return true;
  }

  speak(req) {
    const cat = req.cat || 'react';
    const C = SPEECH_CATS[cat] || SPEECH_CATS.react;
    const prio = C.prio;
    const inCar = this.inCar();
    const d = req.ped ? this.distTo(req.ped) : 0;
    const entry = { t: +G.now.toFixed(2), text: req.text, cat, kind: req.kind || null, d: +d.toFixed(2), inCar, res: '' };
    const done = (res, extra) => {
      entry.res = res; if (extra) Object.assign(entry, extra);
      this.log.push(entry); if (this.log.length > 400) this.log.splice(0, 100);
      if (this.counts[res] !== undefined) this.counts[res]++;
      return res === 'spoken' || res === 'virtual';
    };
    if (!req.text) return false;
    if (cat !== 'story' && G.state !== 'play') return done('gated');
    if (req.ped || req.me) {
      const rel = req.me ? (inCar ? 0 : 1) : this.rel(cat, d, inCar, req.gain || 1);
      if (rel <= 0 || (C.start && !req.fixed && !req.me && d > C.start)) return done('gated');
      if (rel < MIN_REL) return done('quiet');
      if (!req.fixed && !this.cooled(req.me ? null : req.ped, cat, C)) return done('cool');
    }
    if (this.cur) {
      const interrupt = prio > this.cur.prio || (prio === this.cur.prio && prio >= 4);
      if (!interrupt) return done('busy');
      this.stop('interrupt');
    }
    const c = { tok: ++this.tok, cat, prio, ped: req.ped || null, me: !!req.me, req, parts: req.ped || req.me ? phrases(req.text) : [req.text], i: 0, pt: 0, partAt: 0, endAt: 0, deadline: 0, virtual: false };
    this.cur = c;
    if (!this.speakPart(c)) { this.cur = null; return done('quiet'); }
    if (cat !== 'story') {
      this.catNext[cat] = G.now + C.gap * (0.8 + Math.random() * 0.5);
      if (req.ped && !req.fixed) (req.ped._vt || (req.ped._vt = {}))[cat] = G.now;
    }
    return done(c.virtual ? 'virtual' : 'spoken', { vol: +c.vol.toFixed(3), pitch: +c.pitch.toFixed(2), rate: +c.rate.toFixed(2), voice: c.voiceName, parts: c.parts.length });
  }

  speakPart(c) {
    const req = c.req;
    const text = c.parts[c.i];
    const s = G.settings;
    const inCar = this.inCar();
    const d = c.ped ? this.distTo(c.ped) : 0;
    let vol;
    if (c.cat === 'story') vol = s.volume * s.sfx;
    else if (c.me) { if (inCar) return false; vol = s.volume * s.pedVoice * (req.gain || 1); }
    else {
      const rel = this.rel(c.cat, d, inCar, req.gain || 1);
      if (rel < MIN_REL) return false;
      vol = s.volume * s.pedVoice * rel;
    }
    vol = clamp(vol, 0, 1);
    const rate = clamp(req.rate ?? 1.05, 0.5, 2);
    const pt = ++c.pt;
    c.vol = vol; c.rate = rate; c.pitch = req.pitch ?? 1; c.voiceName = '';
    c.partAt = G.now;
    c.endAt = c.partAt + this.estimate(text, rate);
    c.deadline = c.partAt + this.estimate(text, rate) * 2.2 + 2.5;
    // no synthesis (unsupported, switched off, no Russian voice, muted): keep the timing, show text only
    c.virtual = !this.ok || !s.voice || !this.voices.length || vol <= 0.001;
    if (c.virtual) return true;
    const v = this.pick(req.female, req.seed || 0, isBelarusian(text));
    try {
      const u = new SpeechSynthesisUtterance(speakable(text, v ? v.lang : 'ru-RU'));
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'ru-RU';
      // a male character with only a female voice available (or vice versa): shift the pitch
      let pitch = req.pitch ?? 1;
      if (v) { const g = genderOf(v.name); if (req.female && g === 'm') pitch += 0.25; if (!req.female && g === 'f') pitch -= 0.3; }
      u.pitch = clamp(pitch, 0.1, 2);
      u.rate = rate;
      u.volume = vol;
      u._dbg = { src: c.me ? 'player' : c.ped ? 'ped' : 'story', cat: c.cat, d, inCar, kind: req.kind || null, part: c.i };
      u.onend = () => { if (this.cur === c && c.pt === pt) this.next(c); };
      u.onerror = () => { if (this.cur === c && c.pt === pt) this.finish(c, 'error'); };
      c.pitch = u.pitch; c.voiceName = v ? v.name : '';
      speechSynthesis.speak(u);
      return true;
    } catch (e) { c.virtual = true; return true; }
  }

  next(c) {
    if (c.i + 1 >= c.parts.length) { this.finish(c, 'end'); return; }
    c.i++;
    if (!this.speakPart(c)) this.finish(c, 'faded');
  }

  finish(c, why) {
    if (this.cur !== c) return;
    this.cur = null; c.why = why;
    if (c.cat !== 'story') this.pedEnd = G.now;
  }

  stop(reason, d) {
    const c = this.cur;
    this.cur = null;
    if (c && c.cat !== 'story') this.pedEnd = G.now;
    if (c && reason !== 'interrupt' && reason !== 'cancel') {
      this.counts.cut++;
      this.log.push({ t: +G.now.toFixed(2), text: c.req.text, cat: c.cat, kind: c.req.kind || null, d: d !== undefined ? +d.toFixed(2) : null, inCar: this.inCar(), res: 'cut', why: reason });
    }
    if (!this.ok || (c && c.virtual)) return;
    try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  }
}
