// Keyboard (layout independent via event.code), mouse with pointer lock or drag fallback, gamepad.
import { G } from './game.js';

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.hits = new Set();
    this.mx = 0; this.my = 0; this.wheel = 0;
    this.buttons = new Set();
    this.clicks = new Set();
    this.locked = false;
    this.lockFailed = false;
    this.dragging = false;
    this.lastMouseT = -10;
    this.pad = null; this.padPrev = [];
    this.padHits = new Set();
    this.usingPad = false;
    const kd = (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (!e.repeat) this.hits.add(e.code);
      this.keys.add(e.code);
      this.usingPad = false;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Backspace'].includes(e.code)) e.preventDefault();
      if (G.onKey) G.onKey(e);
    };
    const ku = (e) => { this.keys.delete(e.code); };
    window.addEventListener('keydown', kd, { passive: false });
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', () => { this.keys.clear(); this.buttons.clear(); });
    canvas.addEventListener('mousedown', (e) => {
      this.buttons.add(e.button);
      this.clicks.add(e.button);
      this.dragging = true;
      this.downX = e.clientX; this.downY = e.clientY;
      if (G.state === 'play' && !this.locked && !this.lockFailed) this.requestLock();
    });
    window.addEventListener('mouseup', (e) => { this.buttons.delete(e.button); this.dragging = false; });
    window.addEventListener('mousemove', (e) => {
      if (this.locked || (this.dragging && G.state === 'play')) {
        this.mx += e.movementX || 0;
        this.my += e.movementY || 0;
        this.lastMouseT = G.now;
      }
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; });
    document.addEventListener('pointerlockerror', () => { this.lockFailed = true; });
    window.addEventListener('gamepadconnected', () => { this.usingPad = true; if (G.hud) G.hud.toast('Геймпад подключён'); });
  }

  requestLock() {
    try {
      const p = this.canvas.requestPointerLock && this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => { this.lockFailed = true; });
    } catch (e) { this.lockFailed = true; }
  }
  releaseLock() { try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* ignore */ } }

  down(...codes) { for (const c of codes) if (this.keys.has(c)) return true; return false; }
  hit(...codes) { for (const c of codes) if (this.hits.has(c)) return true; return false; }
  click(b) { return this.clicks.has(b); }
  mouse(b) { return this.buttons.has(b); }

  poll() {
    let pads = [];
    try { pads = navigator.getGamepads ? navigator.getGamepads() : []; } catch (e) { pads = []; }
    this.pad = null;
    for (const p of pads) if (p && p.connected) { this.pad = p; break; }
    this.padHits.clear();
    if (this.pad) {
      const b = this.pad.buttons.map((x) => x.pressed);
      for (let i = 0; i < b.length; i++) if (b[i] && !this.padPrev[i]) { this.padHits.add(i); this.usingPad = true; }
      this.padPrev = b;
      const ax = this.pad.axes;
      if (Math.abs(ax[0] || 0) > 0.3 || Math.abs(ax[1] || 0) > 0.3) this.usingPad = true;
    }
  }
  padBtn(i) { return !!(this.pad && this.pad.buttons[i] && this.pad.buttons[i].pressed); }
  padVal(i) { return this.pad && this.pad.buttons[i] ? this.pad.buttons[i].value : 0; }
  padAxis(i) { const v = this.pad ? this.pad.axes[i] || 0 : 0; return Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85; }
  padHit(i) { return this.padHits.has(i); }

  // ---------------- high level actions
  moveX() { return (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0) + this.padAxis(0); }
  moveY() { return (this.down('KeyW', 'ArrowUp') ? 1 : 0) - (this.down('KeyS', 'ArrowDown') ? 1 : 0) - this.padAxis(1); }
  throttle() { return (this.down('KeyW', 'ArrowUp') ? 1 : 0) + this.padVal(7); }
  brake() { return (this.down('KeyS', 'ArrowDown') ? 1 : 0) + this.padVal(6); }
  steerKeys() { return (this.down('KeyA', 'ArrowLeft') ? 1 : 0) - (this.down('KeyD', 'ArrowRight') ? 1 : 0); }
  steerPad() { return -this.padAxis(0); }
  handbrake() { return this.down('Space') || this.padBtn(5) || this.padBtn(0); }
  sprint() { return this.down('ShiftLeft', 'ShiftRight') || this.padBtn(2) || this.padBtn(10); }
  jump() { return this.hit('Space') || this.padHit(0); }
  enter() { return this.hit('KeyF', 'Enter', 'NumpadEnter') || this.padHit(3); }
  punch() { return this.click(0) || this.hit('ControlLeft', 'ControlRight', 'KeyX') || this.padHit(1); }
  horn() { return this.down('KeyH') || this.padBtn(11); }
  lookX() { let v = this.mx * 0.0025 * G.settings.mouse; v += this.padAxis(2) * 0.045; if (this.down('KeyQ') && !G.player?.vehicle) v -= 0.04; if (this.down('KeyE') && !G.player?.vehicle) v += 0.04; return v; }
  lookY() { return this.my * 0.0025 * G.settings.mouse * (G.settings.invertY ? -1 : 1) + this.padAxis(3) * 0.03; }

  endFrame() {
    this.hits.clear();
    this.clicks.clear();
    this.mx = 0; this.my = 0; this.wheel = 0;
  }
}
