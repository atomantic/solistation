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

export function showFaultOverlay(title, detail, message = 'Reload the page to try again.') {
  try {
    const byId = (id) => document.getElementById(id);
    const loading = byId('loading');
    if (loading) loading.hidden = true;
    for (const id of ['joystick', 'jumpBtn', 'downBtn', 'hurryBtn', 'actionBtn']) {
      const el = byId(id);
      if (el) el.hidden = true;
    }
    if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
    const titleEl = byId('faultTitle');
    if (titleEl) titleEl.textContent = title || 'SoliStation encountered an error';
    const msgEl = byId('faultMessage');
    if (msgEl) msgEl.textContent = message || '';
    const detailEl = byId('faultDetail');
    if (detailEl) detailEl.textContent = detail || '';
    const copyBtn = byId('faultCopy');
    if (copyBtn) copyBtn.textContent = 'Copy details';
    const faultEl = byId('fault');
    if (faultEl) faultEl.hidden = false;
  } catch {
    /* never throw from fault path */
  }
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
    this.faultEl = this.$('fault');
    this.isCoarse = matchMedia('(pointer: coarse)').matches;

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
    this.$('transitShip').addEventListener('click', () => handlers.onGo('starship'));
    this.outsideBtn = this.$('outsideView');
    this.outsideBtn?.addEventListener('click', () => handlers.onOutside?.());
    this.$('flyShip').addEventListener('click', () => handlers.onGo('fly'));
    this.hud = this.$('hud');
    this.$('resetPos').addEventListener('click', () => handlers.onResetPos());
    this.$('resetAll').addEventListener('click', () => handlers.onResetAll());
    this.infoBtn.addEventListener('click', () => this.togglePanel());
    this.isTouch = matchMedia('(pointer: coarse)').matches;
    this.jumpBtn = this.$('jumpBtn');
    this.downBtn = this.$('downBtn');
    this.hurryBtn = this.$('hurryBtn');
    this.actionBtn = this.$('actionBtn');
    this._hurry = false;
    this._action = null;
    this._mode = 'walk';
    this._releaseJump = this._bindHold(this.jumpBtn, () => { handlers.onClimb?.(true); handlers.onJump?.(); }, () => handlers.onClimb?.(false));
    this._releaseDown = this._bindHold(this.downBtn, () => handlers.onDescend?.(true), () => handlers.onDescend?.(false));
    this.hurryBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.setHurry(!this._hurry);
    });
    this.actionBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this._action?.run();
    });
    this.setMode('walk');
    this.$('faultReload')?.addEventListener('click', () => location.reload());
    const faultCopy = this.$('faultCopy');
    if (faultCopy) {
      faultCopy.addEventListener('click', () => {
        const pre = this.$('faultDetail');
        const text = pre?.textContent || '';
        const flashBtn = (label) => {
          faultCopy.textContent = label;
          clearTimeout(this._copyTimer);
          this._copyTimer = setTimeout(() => { faultCopy.textContent = 'Copy details'; }, 2000);
        };
        const selectFallback = () => {
          if (!pre) return;
          const range = document.createRange();
          range.selectNodeContents(pre);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
          flashBtn('Selected');
        };
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(text).then(() => flashBtn('Copied'), selectFallback);
        } else {
          selectFallback();
        }
      });
    }
    window.addEventListener('keydown', (e) => {
      if (this.faultEl && !this.faultEl.hidden) return;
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
    const resetAll = () => {
      this.keysBox.querySelectorAll('.on').forEach((k) => k.classList.remove('on'));
      this.resetTouchButtons();
    };
    window.addEventListener('blur', resetAll);
    document.addEventListener('visibilitychange', () => { if (document.hidden) resetAll(); });
    this.sync();
  }

  _bindHold(btn, onDown, onUp) {
    let activeId = null;
    const release = () => {
      if (activeId === null) return;
      activeId = null;
      btn.classList.remove('pressed');
      onUp();
    };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (activeId !== null) return;
      activeId = e.pointerId;
      btn.classList.add('pressed');
      try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      onDown();
    });
    const end = (e) => { if (e.pointerId === activeId) release(); };
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', end);
    btn.addEventListener('lostpointercapture', end);
    return release;
  }

  setHurry(on) {
    this._hurry = !!on;
    this.hurryBtn.setAttribute('aria-pressed', String(this._hurry));
    this.handlers.onHurry?.(this._hurry);
  }

  setMode(mode) {
    this._mode = mode;
    this._releaseJump();
    this._releaseDown();
    const controllable = mode === 'walk' || mode === 'drive' || mode === 'fly';
    this.jumpBtn.hidden = !this.isTouch || !controllable;
    this.downBtn.hidden = !this.isTouch || mode !== 'fly';
    this.hurryBtn.hidden = !this.isTouch || mode !== 'walk';
    if (mode !== 'walk' && this._hurry) this.setHurry(false);
  }

  setAction(action) {
    this._action = action;
    if (!this.isTouch || !action) {
      if (!this.actionBtn.hidden) this.actionBtn.hidden = true;
      return;
    }
    if (this.actionBtn.hidden) this.actionBtn.hidden = false;
    if (this.actionBtn.textContent !== action.label) this.actionBtn.textContent = action.label;
  }

  setOutsideState(enabled, active) {
    if (!this.outsideBtn) return;
    const wantDisabled = !enabled;
    if (this.outsideBtn.disabled !== wantDisabled) this.outsideBtn.disabled = wantDisabled;
    const label = active ? 'Back inside' : 'Outside view';
    if (this.outsideBtn.textContent !== label) this.outsideBtn.textContent = label;
  }

  resetTouchButtons() {
    this._releaseJump();
    this._releaseDown();
    if (this._hurry) this.setHurry(false);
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
    const bar = this.$('loadingBar');
    if (bar) bar.style.width = `${Math.round(p * 100)}%`;
    const sub = this.$('loadingText');
    if (text && sub) sub.textContent = text;
  }
  finishLoading() {
    if (!this.loading) return;
    this.loading.classList.add('done');
    const el = this.loading;
    setTimeout(() => el.remove(), 800);
  }
  fault(title, detail, message) {
    showFaultOverlay(title, detail, message);
  }
  clearFault() {
    const faultEl = this.$?.('fault') || this.faultEl;
    if (faultEl) faultEl.hidden = true;
    this.setMode(this._mode || 'walk');
    this.setAction(this._action);
  }
}
