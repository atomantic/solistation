import { CRYSTAL_TYPES, CREW_LOGS, MILESTONES } from './codex.js';

export const DEFAULTS = {
  mode: 'walk', stationMood: 'standard', dayCycle: false,
  pace: 3.4, exposure: 0, sun: 0.3,
  outline: 0.85, lineWeight: 1.2, steps: 3, halftone: 0.3, grain: 0.02,
  volume: 0.6, music: true, muted: false,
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
    for (const id of ['joystick', 'jumpBtn', 'downBtn', 'hurryBtn', 'scanBtn', 'actionBtn']) {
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
    this.reticle = this.$('reticle');
    this.interactPrompt = this.$('interactPrompt');
    this.promptKey = this.$('promptKey');
    this.promptText = this.$('promptText');
    this.zoneTag = this.$('zoneTag');
    this.zoneBanner = this.$('zoneBanner');
    this.zoneBannerTitle = this.$('zoneBannerTitle');
    this.zoneBannerSub = this.$('zoneBannerSub');
    this.compass = this.$('compass');
    this.compassTrack = this.$('compassTrack');
    this.toast = this.$('toast');
    this.toastKicker = this.$('toastKicker');
    this.toastBody = this.$('toastBody');
    this.codexModal = this.$('codexModal');
    this.codexBadge = this.$('codexBadge');
    this.codexStats = this.$('codexStats');
    this.codexBody = this.$('codexBody');
    this.isCoarse = matchMedia('(pointer: coarse)').matches;
    this.photoMode = false;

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

    const bindClick = (id, fn) => this.$(id)?.addEventListener('click', fn);
    bindClick('enterHall', () => handlers.onGo('hall'));
    bindClick('enterPod', () => handlers.onGo('pod'));
    bindClick('boardShip', () => handlers.onGo('ship'));
    bindClick('driveRover', () => handlers.onGo('rover'));
    bindClick('transitShip', () => handlers.onGo('starship'));
    bindClick('flyShip', () => handlers.onGo('fly'));
    bindClick('goCamp', () => handlers.onGo('camp'));
    bindClick('goBridge', () => handlers.onGo('bridge'));
    bindClick('goEngineering', () => handlers.onGo('engineering'));
    bindClick('goHydro', () => handlers.onGo('hydroponics'));
    bindClick('goHangar', () => handlers.onGo('flightDeck'));
    this.outsideBtn = this.$('outsideView');
    this.outsideBtn?.addEventListener('click', () => handlers.onOutside?.());
    bindClick('codexBtn', () => this.toggleCodex());
    bindClick('openCodexPanel', () => this.toggleCodex(true));
    bindClick('codexClose', () => this.toggleCodex(false));
    bindClick('photoBtn', () => this.togglePhotoMode());
    this.codexModal?.addEventListener('click', (e) => {
      if (e.target === this.codexModal) this.toggleCodex(false);
    });

    this.hud = this.$('hud');
    bindClick('resetPos', () => handlers.onResetPos());
    bindClick('resetAll', () => handlers.onResetAll());
    this.infoBtn.addEventListener('click', () => this.togglePanel());

    this.isTouch = matchMedia('(pointer: coarse)').matches;
    this.jumpBtn = this.$('jumpBtn');
    this.downBtn = this.$('downBtn');
    this.hurryBtn = this.$('hurryBtn');
    this.scanBtn = this.$('scanBtn');
    this.actionBtn = this.$('actionBtn');
    this._hurry = false;
    this._action = null;
    this._mode = 'walk';
    this._releaseJump = this._bindHold(this.jumpBtn, () => { handlers.onClimb?.(true); handlers.onJump?.(); }, () => handlers.onClimb?.(false));
    this._releaseDown = this._bindHold(this.downBtn, () => handlers.onDescend?.(true), () => handlers.onDescend?.(false));
    this.hurryBtn?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.setHurry(!this._hurry);
    });
    this.scanBtn?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handlers.onScanPulse?.();
    });
    this.actionBtn?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this._action?.run();
    });
    this.setMode('walk');

    bindClick('faultReload', () => location.reload());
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
      if (e.code === 'Tab') {
        e.preventDefault();
        this.toggleCodex();
        return;
      }
      if (e.code === 'Escape' && this.codexModal && !this.codexModal.hidden) {
        this.toggleCodex(false);
        return;
      }
      if (e.code === 'KeyP' && !e.repeat) {
        this.togglePhotoMode();
        return;
      }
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
    if (!btn) return () => {};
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
    this.hurryBtn?.setAttribute('aria-pressed', String(this._hurry));
    this.handlers.onHurry?.(this._hurry);
  }

  setMode(mode) {
    this._mode = mode;
    this._releaseJump();
    this._releaseDown();
    const controllable = mode === 'walk' || mode === 'drive' || mode === 'fly';
    if (this.jumpBtn) this.jumpBtn.hidden = !this.isTouch || !controllable;
    if (this.downBtn) this.downBtn.hidden = !this.isTouch || mode !== 'fly';
    if (this.hurryBtn) this.hurryBtn.hidden = !this.isTouch || mode !== 'walk';
    if (this.scanBtn) this.scanBtn.hidden = !this.isTouch || !controllable;
    if (mode !== 'walk' && this._hurry) this.setHurry(false);
    if (this.reticle) {
      this.reticle.classList.toggle('hidden', mode !== 'walk');
    }
  }

  setAction(action) {
    this._action = action;
    if (!this.actionBtn) return;
    if (!this.isTouch || !action) {
      if (!this.actionBtn.hidden) this.actionBtn.hidden = true;
      return;
    }
    if (this.actionBtn.hidden) this.actionBtn.hidden = false;
    if (this.actionBtn.textContent !== action.label) this.actionBtn.textContent = action.label;
  }

  setInteractPrompt(target) {
    if (!this.reticle || !this.interactPrompt) return;
    if (!target) {
      this.reticle.classList.remove('targeted');
      if (!this.interactPrompt.hidden) this.interactPrompt.hidden = true;
      return;
    }
    this.reticle.classList.add('targeted');
    this.interactPrompt.hidden = false;
    const key = target.key || 'E';
    if (this.promptKey.textContent !== key) this.promptKey.textContent = key;
    if (this.promptText.textContent !== target.label) this.promptText.textContent = target.label;
  }

  setZoneBanner(title, sub) {
    if (this.zoneTag && title) this.zoneTag.textContent = title;
    if (!this.zoneBanner || !title) return;
    this.zoneBannerTitle.textContent = title;
    this.zoneBannerSub.textContent = sub || '';
    this.zoneBanner.hidden = false;
    requestAnimationFrame(() => this.zoneBanner.classList.add('show'));
    clearTimeout(this._zoneTimer);
    this._zoneTimer = setTimeout(() => {
      this.zoneBanner.classList.remove('show');
      setTimeout(() => { if (!this.zoneBanner.classList.contains('show')) this.zoneBanner.hidden = true; }, 450);
    }, 2400);
  }

  showToast(kicker, body) {
    if (!this.toast) return;
    this.toastKicker.textContent = kicker;
    this.toastBody.textContent = body;
    this.toast.hidden = false;
    requestAnimationFrame(() => this.toast.classList.add('show'));
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.toast.classList.remove('show');
      setTimeout(() => { if (!this.toast.classList.contains('show')) this.toast.hidden = true; }, 320);
    }, 3600);
  }

  updateCompass(show, headingRad, markers = []) {
    if (!this.compass || !this.compassTrack) return;
    if (!show) {
      if (!this.compass.hidden) this.compass.hidden = true;
      return;
    }
    if (this.compass.hidden) this.compass.hidden = false;
    // headingRad: 0 = North (-Z), +PI/2 = West (-X) in standard yaw, so compute bearing clockwise from North:
    // Forward direction in world: (-sin(yaw), -cos(yaw)). Bearing clockwise from -Z = atan2(fx, -fz).
    const span = 1.65; // +/- ~95 deg visible
    const norm = (a) => {
      let d = ((a + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (d < -Math.PI) d += Math.PI * 2;
      return d;
    };
    const cardinals = [
      { label: 'N', ang: 0 },
      { label: 'E', ang: Math.PI / 2 },
      { label: 'S', ang: Math.PI },
      { label: 'W', ang: -Math.PI / 2 },
    ];
    const items = [];
    for (const c of cardinals) {
      const diff = norm(c.ang - headingRad);
      if (Math.abs(diff) > span) continue;
      items.push({ pct: 50 + (diff / span) * 46, cls: 'cardinal', text: c.label, prio: 2 });
    }
    for (const m of markers) {
      const diff = norm(m.bearing - headingRad);
      if (Math.abs(diff) > span) continue;
      const prio = m.kind === 'pinned' ? 3 : m.kind === 'crystal' ? 1 : 0;
      items.push({ pct: 50 + (diff / span) * 46, cls: m.kind || 'poi', text: `◆ ${m.label}`, prio });
    }
    // De-conflict overlapping labels cleanly: keep highest priority within 16% ribbon slots
    items.sort((a, b) => b.prio - a.prio);
    const placed = [];
    for (const it of items) {
      const crowded = placed.some((p) => Math.abs(p.pct - it.pct) < (it.cls === 'cardinal' ? 8 : 17));
      if (crowded) {
        if (it.cls !== 'cardinal' && !placed.some((p) => Math.abs(p.pct - it.pct) < 4)) {
          placed.push({ ...it, text: '◆' });
        }
        continue;
      }
      placed.push(it);
    }
    this.compassTrack.innerHTML = placed
      .map((p) => `<span class="compass-item ${p.cls}" style="left:${p.pct.toFixed(1)}%">${p.text}</span>`)
      .join('');
  }

  renderCodex(codex, waypoints = [], onPin = null) {
    if (!codex) return;
    const sum = codex.summary();
    if (this.codexBadge) this.codexBadge.textContent = `SURVEY ${sum.score}/${sum.maxScore}`;
    if (!this.codexModal || this.codexModal.hidden) return;

    this.codexStats.innerHTML = [
      [sum.zones, sum.totalZones, 'ZONES'],
      [sum.crystalTypes, sum.totalCrystalTypes, 'SPECIES'],
      [sum.logs, sum.totalLogs, 'LOGS'],
      [sum.gates, sum.totalGates, 'GATES'],
      [sum.milestones, sum.totalMilestones, 'GOALS'],
    ].map(([a, b, lbl]) => `<div class="stat-box"><div class="stat-num">${a}/${b}</div><div class="stat-lbl">${lbl}</div></div>`).join('');

    const wpHtml = waypoints.map((w) =>
      `<button class="wp-btn${codex.pinnedWaypoint === w.id ? ' active' : ''}" data-wp="${w.id}" type="button">${codex.pinnedWaypoint === w.id ? '★ ' : ''}${w.label}</button>`
    ).join('');

    const logsHtml = Object.values(CREW_LOGS).map((log) => {
      const found = codex.logs.has(log.id);
      return `<div class="codex-item ${found ? 'found' : 'locked'}">
        <div class="codex-item-title">${found ? log.title : 'ENCRYPTED CREW LOG'}</div>
        <div class="codex-item-sub">${found ? `${log.author} · ${log.role}` : `Explore ${log.id === 'relay' ? 'the Derelict Relay in the asteroid belt' : 'Shearwater ' + log.id.toUpperCase()} to recover`}</div>
        <p>${found ? log.body : 'Inspect the terminal screen to unlock this entry.'}</p>
      </div>`;
    }).join('');

    const crystalsHtml = CRYSTAL_TYPES.map((c) => {
      const found = codex.crystalTypes.has(c.id);
      return `<div class="codex-item ${found ? 'found' : 'locked'}">
        <div class="codex-item-title">${found ? c.name : 'UNSCANNED SIGNATURE'}</div>
        <div class="codex-item-sub">${found ? c.band : 'Press Q on Serath to ping crystal fields'}</div>
        <p>${found ? c.note : 'Approach a glowing crystal formation on Serath and press E to scan.'}</p>
      </div>`;
    }).join('');

    const mileHtml = Object.entries(MILESTONES).map(([key, m]) => {
      const found = codex.milestones.has(key);
      return `<div class="codex-item ${found ? 'found' : 'locked'}">
        <div class="codex-item-title">${found ? '✓ ' : '○ '}${m.title}</div>
        <p>${m.desc}</p>
      </div>`;
    }).join('');

    this.codexBody.innerHTML = `
      <div class="codex-sec"><h3>Pin Compass Waypoint</h3><div class="wp-row">${wpHtml}</div></div>
      <div class="codex-sec"><h3>Crew Logs &amp; Black Box (${sum.logs}/${sum.totalLogs})</h3><div class="codex-grid">${logsHtml}</div></div>
      <div class="codex-sec"><h3>Crystal Resonance Catalogue (${sum.crystals} clusters · ${sum.crystalTypes}/${sum.totalCrystalTypes} species)</h3><div class="codex-grid">${crystalsHtml}</div></div>
      <div class="codex-sec"><h3>Expedition Milestones (${sum.milestones}/${sum.totalMilestones})</h3><div class="codex-grid">${mileHtml}</div></div>
    `;

    this.codexBody.querySelectorAll('[data-wp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-wp');
        onPin?.(id);
      });
    });
  }

  toggleCodex(force) {
    if (!this.codexModal) return;
    const open = force ?? this.codexModal.hidden;
    this.codexModal.hidden = !open;
    if (open && document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
    this.handlers.onCodexToggle?.(open);
  }

  togglePhotoMode(force) {
    this.photoMode = force ?? !this.photoMode;
    document.body.classList.toggle('photo-mode', this.photoMode);
    if (this.photoMode) this.showToast('PHOTO MODE', 'HUD hidden · press P to restore interface');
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
