export const DEFAULTS = {
  mode: 'walk', pace: 3.4, exposure: 0, sun: 0.3,
  outline: 0.85, lineWeight: 1.2, steps: 3, halftone: 0.3, grain: 0.02,
  volume: 0.6, muted: false,
  fov: 70, resolution: 1, fps: false,
};
const FORMAT = {
  pace: (v) => v.toFixed(1), exposure: (v) => v.toFixed(2), sun: (v) => v.toFixed(2),
  outline: (v) => v.toFixed(2), lineWeight: (v) => v.toFixed(1), steps: (v) => String(v),
  halftone: (v) => v.toFixed(2), grain: (v) => v.toFixed(3), volume: (v) => v.toFixed(2),
  fov: (v) => String(Math.round(v)), resolution: (v) => v.toFixed(2),
};
const STORAGE_KEY = 'lilac-frontier-settings-v1';

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw);
    const out = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS)) if (k in parsed && typeof parsed[k] === typeof DEFAULTS[k]) out[k] = parsed[k];
    return out;
  } catch { return { ...DEFAULTS }; }
}
export function saveSettings(s) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch { /* storage unavailable */ }
}
export function clearSettings() {
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
}

export class UI {
  constructor(settings, handlers) {
    this.settings = settings;
    this.handlers = handlers;
    this.$ = (id) => document.getElementById(id);
    this.panel = this.$('panel');
    this.infoBtn = this.$('infoBtn');
    this.hint = this.$('hint');
    this.keysBox = this.$('keys');
    this.fpsBox = this.$('fpsBox');
    this.joystick = this.$('joystick');
    this.loading = this.$('loading');

    this.inputs = {};
    for (const key of Object.keys(DEFAULTS)) {
      const el = this.$(key);
      if (!el) continue;
      this.inputs[key] = el;
      el.addEventListener('input', () => {
        const v = el.type === 'checkbox' ? el.checked : el.tagName === 'SELECT' ? el.value : parseFloat(el.value);
        this.settings[key] = v;
        this._refreshOutput(key);
        handlers.onChange(key, v);
      });
    }
    this.$('enterHall').addEventListener('click', () => handlers.onGo('hall'));
    this.$('enterPod').addEventListener('click', () => handlers.onGo('pod'));
    this.$('boardShip').addEventListener('click', () => handlers.onGo('ship'));
    this.$('driveRover').addEventListener('click', () => handlers.onGo('rover'));
    this.$('flyShip').addEventListener('click', () => handlers.onGo('fly'));
    this.hud = this.$('hud');
    this.$('resetPos').addEventListener('click', () => handlers.onResetPos());
    this.$('resetAll').addEventListener('click', () => handlers.onResetAll());
    this.infoBtn.addEventListener('click', () => this.togglePanel());
    this.jumpBtn = this.$('jumpBtn');
    this.jumpBtn.hidden = !matchMedia('(pointer: coarse)').matches;
    this.jumpBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); handlers.onJump?.(); });
    window.addEventListener('keydown', (e) => {
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (e.code === 'KeyI') this.togglePanel();
      if (e.code === 'KeyR') handlers.onResetPos();
      if (e.code === 'KeyM' && !e.repeat) {
        this.settings.muted = !this.settings.muted;
        this.sync();
        handlers.onChange('muted', this.settings.muted);
        this.flash(this.settings.muted ? 'Sound muted' : 'Sound on');
      }
      const k = this.keysBox.querySelector(`[data-key="${e.code}"]`);
      if (k) k.classList.add('on');
    });
    window.addEventListener('keyup', (e) => {
      const k = this.keysBox.querySelector(`[data-key="${e.code}"]`);
      if (k) k.classList.remove('on');
    });
    window.addEventListener('blur', () => this.keysBox.querySelectorAll('.on').forEach((k) => k.classList.remove('on')));
    this.sync();
  }

  _refreshOutput(key) {
    const out = this.$(`${key}-out`);
    if (out && FORMAT[key]) out.value = FORMAT[key](this.settings[key]);
  }

  sync() {
    for (const [key, el] of Object.entries(this.inputs)) {
      if (el.type === 'checkbox') el.checked = !!this.settings[key];
      else el.value = String(this.settings[key]);
      this._refreshOutput(key);
    }
  }

  togglePanel(force) {
    const open = force ?? this.panel.hidden;
    this.panel.hidden = !open;
    this.infoBtn.setAttribute('aria-expanded', String(open));
    this.handlers.onPanel?.(open);
  }

  setHint(text) { this.hint.textContent = text; }
  setHud(text) { if (this.hud.textContent !== text) { this.hud.textContent = text; this.hud.hidden = !text; } }
  showFps(on) { this.fpsBox.hidden = !on; }
  setFps(n, calls) { this.fpsBox.textContent = `${Math.round(n)} fps · ${calls} draw calls`; }
  flash(text) {
    this.setHint(text);
    clearTimeout(this._flashTimer);
    this._flashTimer = setTimeout(() => this.handlers.onHintExpire?.(), 4000);
  }

  joystickEvent(kind, x, y, dx, dy) {
    if (kind === 'hide') { this.joystick.hidden = true; return; }
    this.joystick.hidden = false;
    this.joystick.style.left = `${x}px`;
    this.joystick.style.top = `${y}px`;
    this.joystick.firstElementChild.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }

  setProgress(p, text) {
    this.$('loadingBar').style.width = `${Math.round(p * 100)}%`;
    if (text) this.$('loadingText').textContent = text;
  }
  finishLoading() {
    this.loading.classList.add('done');
    setTimeout(() => this.loading.remove(), 800);
  }
  fail(message) {
    this.$('loadingText').textContent = message;
    this.$('loadingBar').style.background = '#ff8d8d';
  }
}
