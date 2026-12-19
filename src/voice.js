// Voice-over for dialogue and passers-by using the system's speech synthesis (Microsoft voices in Windows/Edge).
// Works offline in Edge; silently does nothing where no Russian voice is installed.
import { G } from './game.js';
import { clamp } from './util.js';

const FEMALE = /irina|svetlana|dariya|daria|katya|ekaterina|elena|alena|milena|anna|female|жен/i;
const MALE = /pavel|dmitr|maxim|yuri|male|муж/i;

export class Voice {
  constructor() {
    this.ok = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
    this.voices = [];
    if (!this.ok) return;
    const load = () => {
      try { this.voices = speechSynthesis.getVoices().filter((v) => /^(ru|be|uk)/i.test(v.lang)); } catch (e) { this.voices = []; }
    };
    load();
    try { speechSynthesis.addEventListener('voiceschanged', load); } catch (e) { /* old browsers */ }
  }
  pick(female) {
    const ru = this.voices.filter((v) => /^ru/i.test(v.lang));
    const list = ru.length ? ru : this.voices;
    const want = list.filter((v) => (female ? FEMALE : MALE).test(v.name));
    return (want[0] || list[0]) || null;
  }
  // who: speaker name (decides gender/pitch); priority lines interrupt chatter
  say(text, opts = {}) {
    if (!this.ok || !G.settings.voice || !this.voices.length || !text) return;
    try {
      if (opts.priority) speechSynthesis.cancel();
      else if (speechSynthesis.speaking || speechSynthesis.pending) return;
      const u = new SpeechSynthesisUtterance(text.replace(/[«»"*]/g, '').replace(/\s+/g, ' '));
      const female = opts.female ?? false;
      const v = this.pick(female);
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'ru-RU';
      u.pitch = clamp(opts.pitch ?? 1, 0.1, 2);
      u.rate = clamp(opts.rate ?? 1.05, 0.5, 2);
      u.volume = clamp(G.settings.volume * G.settings.sfx, 0, 1);
      speechSynthesis.speak(u);
    } catch (e) { /* speech is optional */ }
  }
  // "Имя: реплика" — guess the speaker's voice from the name
  line(text) {
    const m = /^([^:]{2,40}):\s*(.+)$/.exec(text);
    if (!m) { this.say(text, { priority: true }); return; }
    const who = m[1].trim();
    const female = /(а|я|Ирина|Галя|Зося|почты)\b|бабул|начальниц|экскурсовод|диктар|дыктар/i.test(who) && !/барон|тоха|сеня|вова|гаечка|сторож|пассажир/i.test(who);
    let h = 0; for (const ch of who) h = (h * 31 + ch.charCodeAt(0)) % 997;
    const pitch = (female ? 1.1 : 0.85) + (h % 7) * 0.04 + (/бабул/i.test(who) ? 0.15 : 0) + (/барон/i.test(who) ? -0.15 : 0);
    this.say(m[2], { priority: true, female, pitch, rate: /барон/i.test(who) ? 0.95 : 1.05 });
  }
  ped(p, text) {
    const pl = G.player;
    if (Math.hypot(p.x - pl.x, p.z - pl.z) > 14) return;
    const female = p.kind === 'woman' || p.kind === 'granny';
    const pitch = p.kind === 'granny' ? 1.3 : female ? 1.12 : p.kind === 'police' ? 0.75 : 0.88;
    this.say(text, { female, pitch: pitch + ((p.id * 10) % 1) * 0.1, rate: p.kind === 'granny' ? 0.92 : 1.08 });
  }
  cancel() { if (this.ok) try { speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
}
