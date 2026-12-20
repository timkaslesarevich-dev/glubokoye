// Voice-over for dialogue and passers-by using the system's speech synthesis (Microsoft voices in Windows/Edge).
// Works offline in Edge; silently does nothing where no Russian/Belarusian voice is installed (subtitles still show).
//
// speechSynthesis cannot be routed through WebAudio: there is only a per-utterance volume/pitch/rate/voice and a
// global cancel(). Pedestrian speech is therefore "spatialised" here:
//  - every category has an audible radius on foot and in a car (closed windows: much smaller radius, x0.3 volume);
//  - the volume of each phrase is computed from the distance to the player at the moment it starts; long lines are
//    split into phrases, so the volume is re-evaluated (and the rest dropped) while the player walks/drives away;
//  - speech of a pedestrian who left the radius (player drove off, got into a car, ped despawned) is cut;
//  - higher priority interrupts lower: story (missions, TV) > conversation > shouts > reactions > chatter.
import { G } from './game.js';
import { clamp } from './util.js';

// "Голоса жителей" slider; older saved settings have no such key (main.js merges saved settings over this)
if (G.settings.pedVoice === undefined) G.settings.pedVoice = 0.8;

const FEMALE = /irina|svetlana|dariya|daria|katya|ekaterina|elena|alena|alyona|milena|anna|polina|natalia|female|жен/i;
const MALE = /pavel|dmitr|maxim|yuri|ivan|nikolai|sergei|\bmale\b|муж/i;
const genderOf = (name) => (FEMALE.test(name) ? 'f' : MALE.test(name) ? 'm' : '?');

// audible radius on foot / in a car (m), loudness and priority of each speech category
export const SPEECH_CATS = {
  ambient: { foot: 11, car: 0, gain: 0.75, prio: 1 },   // chatter, jokes, complaints
  greet: { foot: 7, car: 0, gain: 0.8, prio: 1 },       // a passer-by greets the player
  react: { foot: 14, car: 4, gain: 0.95, prio: 2 },     // bumped, honked at, dodging, weapon, crash...
  shout: { foot: 20, car: 5, gain: 1.0, prio: 3 },      // panic, police orders, being run over
  talk: { foot: 8, car: 0, gain: 1.0, prio: 4 },        // conversation started by the player
  story: { foot: Infinity, car: Infinity, gain: 1, prio: 5 }, // missions, TV, scripted characters
};
const CAR_GAIN = 0.3;   // closed windows
const NEAR = 1.5;       // full volume up to this distance
const MIN_REL = 0.05;   // a phrase quieter than this (relative to the sliders) is not started at all

const EMOTIONS = {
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
// split a long line into phrases of at least ~28 characters (sentence boundaries only)
function phrases(text) {
  if (text.length <= 48) return [text];
  const parts = text.match(/[^.!?…]+[.!?…]+[»"]?\s*|[^.!?…]+$/g) || [text];
  const out = [];
  let cur = '';
  for (const p of parts) {
    if (!cur || cur.length < 28) cur += p;
    else { out.push(cur.trim()); cur = p; }
  }
  if (cur.trim()) { if (out.length && cur.trim().length < 12) out[out.length - 1] += ' ' + cur.trim(); else out.push(cur.trim()); }
  return out;
}
const frac = (x) => x - Math.floor(x);

export class Voice {
  constructor() {
    this.ok = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
    this.voices = [];
    this.cur = null;      // the request being spoken: { tok, cat, prio, ped, me, parts, i, ... }
    this.tok = 0;
    this.log = [];        // recent requests (spoken, gated, cut...) for diagnostics and tests
    this.counts = { spoken: 0, gated: 0, busy: 0, cut: 0, quiet: 0 };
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
  // a stable voice character for a pedestrian: pitch/rate ranges by type
  profile(p) {
    if (p.vp) return p.vp;
    const r1 = frac(p.id * 7.31 + 0.13), r2 = frac(p.id * 13.7 + 0.71), r3 = frac(p.id * 29.3 + 0.37);
    const k = p.kind;
    const female = k === 'woman' || k === 'granny';
    let pitch, rate;
    if (k === 'granny') { pitch = 1.16 + r2 * 0.24; rate = 0.84 + r3 * 0.1; }
    else if (female) { pitch = 1.02 + r2 * 0.28; rate = 0.98 + r3 * 0.16; }
    else if (k === 'police') { pitch = 0.72 + r2 * 0.12; rate = 1.0 + r3 * 0.08; }
    else { pitch = 0.74 + r2 * 0.3; rate = 0.94 + r3 * 0.18; }
    p.vp = { female, pitch, rate, seed: r1, loud: 0.9 + r3 * 0.2 };
    return p.vp;
  }
  playerProfile() {
    const a = G.player && G.player.appearance;
    const female = !!(a && (a.gender === 'female' || a.sex === 'f'));
    return { female, pitch: female ? 1.08 : 0.96, rate: 1.03, seed: 0.77, loud: 1 };
  }

  // ---------------------------------------------------------------- volume
  // 0..1 relative loudness (no sliders); 0 = out of range
  rel(cat, d, inCar, emoGain = 1, loud = 1) {
    const C = SPEECH_CATS[cat] || SPEECH_CATS.react;
    const R = inCar ? C.car : C.foot;
    if (!(R > 0) || d > R) return 0;
    const fall = d <= NEAR ? 1 : Math.pow(clamp(1 - (d - NEAR) / (C.foot - NEAR), 0, 1), 1.3);
    return C.gain * emoGain * loud * fall * (inCar ? CAR_GAIN : 1);
  }
  distTo(p) { const pl = G.player; return Math.hypot(p.x - pl.x, p.z - pl.z); }

  // ---------------------------------------------------------------- public API
  // story / mission dialogue "Имя: реплика": normal volume, interrupts everything; the speaker decides the voice
  line(text, opts = {}) {
    const m = /^([^:]{2,40}):\s*(.+)$/.exec(text);
    if (!m) { this.speak({ text, cat: 'story', female: false, pitch: 1, rate: 1.05, seed: 0.5 }); return; }
    const who = m[1].trim();
    const female = /(а|я|Ирина|Галя|Зося|почты)\b|бабул|начальниц|экскурсовод|диктар|дыктар/i.test(who) && !/барон|тоха|сеня|вова|гаечка|сторож|пассажир/i.test(who);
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
  // a pedestrian speaks: positional, by category and emotion; returns true when speech started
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
  // seconds a line takes (used when speech is unavailable and for pacing)
  estimate(text, rate = 1.05) { return 0.35 + (text.length * 0.062) / Math.max(0.5, rate); }

  speaking(p) { return !!(this.cur && p && this.cur.ped === p); }
  busy(prio = 0) { return !!(this.cur && this.cur.prio >= prio); }
  // cut whatever is playing (pause, settings, game over)
  cancel() { this.stop('cancel'); }
  // cut pedestrian speech but keep story lines
  stopPeds(reason = 'stop') { if (this.cur && this.cur.cat !== 'story') this.stop(reason); }
  cancelSpeaker(p, reason = 'speaker') { if (this.cur && this.cur.ped === p) this.stop(reason); }

  // per frame: cut pedestrian speech that went out of range
  update() {
    const c = this.cur;
    if (!c) return;
    let synthBusy = true;
    try { synthBusy = speechSynthesis.speaking || speechSynthesis.pending; } catch (e) { synthBusy = false; }
    if (this.cur !== c) return; // the poll above may have finished it (end event)
    const now = G.now;
    if ((!synthBusy && now - c.partAt > 0.6) || now > c.deadline) { this.finish(c, 'end'); return; }
    if (c.cat === 'story') return;
    const pl = G.player;
    if (G.state !== 'play') { this.stop('state'); return; }
    if (c.me) { if (pl.vehicle) this.stop('car'); return; }
    const p = c.ped;
    if (!p) return;
    const C = SPEECH_CATS[c.cat];
    const inCar = !!pl.vehicle;
    const R = inCar ? C.car : C.foot;
    const d = this.distTo(p);
    const gone = !c.req.fixed && (p.state === 'passenger' || (G.peds && !G.peds.list.includes(p)));
    if (gone || !(R > 0) || d > R * 1.12 + 0.6) this.stop(gone ? 'gone' : inCar && R < C.foot ? 'car' : 'range', d);
  }

  // ---------------------------------------------------------------- internals
  speak(req) {
    const cat = req.cat || 'react';
    const C = SPEECH_CATS[cat] || SPEECH_CATS.react;
    const prio = C.prio;
    const pl = G.player;
    const inCar = !!(pl && pl.vehicle);
    const d = req.ped ? this.distTo(req.ped) : 0;
    const entry = { t: +G.now.toFixed(2), text: req.text, cat, kind: req.kind || null, d: +d.toFixed(2), inCar, res: '' };
    const done = (res, extra) => { entry.res = res; if (extra) Object.assign(entry, extra); this.log.push(entry); if (this.log.length > 400) this.log.splice(0, 100); if (this.counts[res] !== undefined) this.counts[res]++; return res === 'spoken'; };
    if (!req.text) return false;
    if (cat !== 'story' && G.state !== 'play') return done('gated');
    if (req.ped || req.me) {
      const rel = req.me ? (inCar ? 0 : 1) : this.rel(cat, d, inCar, req.gain || 1, 1);
      if (rel <= 0) return done('gated');
      if (rel < MIN_REL) return done('quiet');
    }
    if (!this.ok || !G.settings.voice || !this.voices.length) return done('off');
    if (this.cur) {
      const interrupt = prio > this.cur.prio || (prio === this.cur.prio && prio >= 4);
      if (!interrupt) return done('busy');
      this.stop('interrupt');
    }
    const c = { tok: ++this.tok, cat, prio, ped: req.ped || null, me: !!req.me, req, parts: req.ped || req.me ? phrases(req.text) : [req.text], i: 0, partAt: 0, deadline: 0 };
    this.cur = c;
    if (!this.speakPart(c)) { this.cur = null; return done('quiet'); }
    return done('spoken', { vol: +c.vol.toFixed(3), pitch: +c.pitch.toFixed(2), rate: +c.rate.toFixed(2), voice: c.voiceName });
  }

  speakPart(c) {
    const req = c.req;
    const text = c.parts[c.i];
    const s = G.settings;
    let vol;
    const pl = G.player;
    const inCar = !!pl.vehicle;
    const d = c.ped ? this.distTo(c.ped) : 0;
    if (c.cat === 'story') vol = s.volume * s.sfx;
    else if (c.me) vol = inCar ? 0 : s.volume * s.pedVoice * (req.gain || 1);
    else {
      const rel = this.rel(c.cat, d, inCar, req.gain || 1, 1);
      if (rel < MIN_REL) return false;
      vol = s.volume * s.pedVoice * rel;
    }
    vol = clamp(vol, 0, 1);
    if (vol <= 0.001) return false;
    const v = this.pick(req.female, req.seed || 0, isBelarusian(text));
    const tok = c.tok;
    try {
      const u = new SpeechSynthesisUtterance(speakable(text, v ? v.lang : 'ru-RU'));
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'ru-RU';
      // a male character with only a female voice available (or vice versa): shift the pitch
      let pitch = req.pitch ?? 1;
      if (v) { const g = genderOf(v.name); if (req.female && g === 'm') pitch += 0.25; if (!req.female && g === 'f') pitch -= 0.3; }
      u.pitch = clamp(pitch, 0.1, 2);
      u.rate = clamp(req.rate ?? 1.05, 0.5, 2);
      u.volume = vol;
      u._dbg = { src: c.me ? 'player' : c.ped ? 'ped' : 'story', cat: c.cat, d, inCar, kind: req.kind || null, part: c.i };
      u.onend = () => { if (this.cur && this.cur.tok === tok) this.next(this.cur); };
      u.onerror = () => { if (this.cur && this.cur.tok === tok) this.finish(this.cur, 'error'); };
      c.vol = vol; c.pitch = u.pitch; c.rate = u.rate; c.voiceName = v ? v.name : '';
      c.partAt = G.now;
      c.deadline = c.partAt + this.estimate(text, u.rate) * 2.2 + 2.5;
      speechSynthesis.speak(u);
      return true;
    } catch (e) { return false; }
  }

  next(c) {
    if (c.i + 1 >= c.parts.length) { this.finish(c, 'end'); return; }
    c.i++;
    if (!this.speakPart(c)) this.finish(c, 'faded');
  }

  finish(c, why) { if (this.cur === c) { this.cur = null; c.why = why; } }

  stop(reason, d) {
    const c = this.cur;
    this.cur = null;
    if (c && reason !== 'interrupt' && reason !== 'cancel') {
      this.counts.cut++;
      this.log.push({ t: +G.now.toFixed(2), text: c.req.text, cat: c.cat, kind: c.req.kind || null, d: d !== undefined ? +d.toFixed(2) : null, inCar: !!(G.player && G.player.vehicle), res: 'cut', why: reason });
    }
    if (!this.ok) return;
    try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  }
}
