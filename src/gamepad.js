// Gamepad support. The standard-mapping buttons are translated into the same
// key events the keyboard produces, so every existing binding keeps working;
// only the analogue sticks talk to the controls directly.
import { FOCUSABLE, activateControl, adjustControl, focusables, moveFocus, stepFocus } from './focusNav.js';

const DEAD = 0.18;
const LOOK_PX_PER_SEC = 1050; // right stick at full tilt, in mouse-pixel equivalents

// button index -> key code, per controls mode. Holdable keys get a keyup on release.
const COMMON = {
  2: 'KeyE', // X
  3: 'KeyF', // Y
  4: 'KeyQ', // LB
  8: 'KeyK', // View / Back — Field Survey Codex
  10: 'Slash', // L3 — Mission Help fallback when the OS/Steam swallows Guide
  16: 'Slash', // W3C standard Guide / Home — Mission Help
  11: 'KeyG', // R3 — Starcatch
  12: 'KeyJ', // d-pad up
  13: 'KeyH', // d-pad down
  15: 'KeyP', // d-pad right
};
const BY_MODE = {
  walk: { 0: 'Space', 1: 'KeyR', 6: 'KeyB', 7: 'ShiftLeft', 5: 'KeyT', 14: 'KeyO' }, // RT is KeyX with a tool in hand
  sit: { 0: 'Space', 1: 'Enter', 14: 'KeyO' }, // B skips the opening
  drive: { 0: 'Space', 6: 'KeyX', 7: 'ShiftLeft', 5: 'KeyL' },
  fly: { 0: 'Space', 7: 'Space', 6: 'ShiftLeft', 1: 'ShiftLeft', 5: 'KeyL', 14: 'KeyV' },
  ride: { 0: 'Space', 7: 'Space', 6: 'ShiftLeft', 1: 'ShiftLeft', 14: 'KeyV' },
  outside: { 14: 'KeyO', 1: 'KeyO' },
  eva: { 0: 'Space', 7: 'Space', 6: 'ShiftLeft', 1: 'ShiftLeft', 5: 'KeyL' },
};

// Synth pads, in X Y A LB RB order: Digit1..5 play the five crystals.
const SYNTH_PADS = [2, 3, 0, 4, 5];
// The synth's crystal pads play from the face buttons, so only its actions
// and close button take focus.
const MODAL_ITEMS = { synthModal: '.synth-actions button, #synthClose' };
const CLOSE_BTN = '.codex-head .icon-btn';
const SCROLLER = '.codex-body, .help-body, .synth-body, .finale-card, .pack-body';

const axis = (v) => {
  const a = Math.abs(v);
  if (a < DEAD) return 0;
  return Math.sign(v) * ((a - DEAD) / (1 - DEAD));
};

export class GamepadInput {
  constructor({ controls, menu, ui, onPause, onActive, arcade, toolReady }) {
    this.controls = controls;
    this.menu = menu;
    this.ui = ui;
    this.onPause = onPause;
    this.arcade = arcade;
    this.onActive = onActive;
    this.toolReady = toolReady; // true while a held tool can fire
    this.active = false; // true while the pad is the most recently used input
    this.connected = false;
    this._prev = [];
    this._held = new Map(); // button index -> key code currently held down
    this._navCooldown = 0;
    this._index = null;
    this._unavailable = false; // set once navigator.getGamepads() throws (e.g. Permissions-Policy)

    window.addEventListener('gamepadconnected', (e) => {
      this.connected = true;
      this._index = e.gamepad.index;
      ui.flash(`Gamepad connected · ${e.gamepad.id.split('(')[0].trim().slice(0, 40)}`);
    });
    window.addEventListener('gamepaddisconnected', (e) => {
      if (e.gamepad.index === this._index) this._index = null;
      this._releaseAll();
      this.controls.pad = null;
      this._setActive(false);
    });
    const yieldToKeys = (e) => { if (e.isTrusted) this._setActive(false); };
    window.addEventListener('keydown', yieldToKeys);
    window.addEventListener('mousedown', yieldToKeys);
  }

  _setActive(on) {
    if (this.active === on) return;
    this.active = on;
    this.onActive?.(on);
  }

  _key(type, code) {
    // dispatched on the body, not the window, so capture-phase listeners on the
    // window run before bubble-phase ones exactly as they do for a real key
    document.body.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
  }

  _releaseAll() {
    for (const code of this._held.values()) this._key('keyup', code);
    this._held.clear();
  }

  _pad() {
    if (this._unavailable || !navigator.getGamepads) return null;
    let pads;
    try {
      pads = navigator.getGamepads();
    } catch {
      // restricted contexts (Permissions-Policy gamepad=(), cross-origin iframes) throw SecurityError
      this._unavailable = true;
      return null;
    }
    if (!pads) return null;
    if (this._index !== null && pads[this._index]?.connected) return pads[this._index];
    for (const p of pads) if (p && p.connected && p.mapping === 'standard') { this._index = p.index; return p; }
    for (const p of pads) if (p && p.connected) { this._index = p.index; return p; }
    return null;
  }

  update(dt) {
    const pad = this._pad();
    if (!pad) {
      if (this._prev.length) {
        this.arcade?.(0, 0, false, () => false, 0);
        this._prev = [];
      }
      if (this.controls.pad) this.controls.pad = null;
      return;
    }
    const down = pad.buttons.map((b) => b.pressed || b.value > 0.5);
    const pressed = (i) => down[i] && !this._prev[i];
    const lx = axis(pad.axes[0] || 0), ly = axis(pad.axes[1] || 0);
    const rx = axis(pad.axes[2] || 0), ry = axis(pad.axes[3] || 0);
    if (lx || ly || rx || ry || down.some(Boolean)) this._setActive(true);

    const menuOpen = this.menu.open;
    const modalOpen = !menuOpen && this.ui.hasOpenModal();
    this._navCooldown = Math.max(0, this._navCooldown - dt);

    if (menuOpen || modalOpen) {
      this._releaseAll();
      this.controls.pad = null;
    }

    if (menuOpen) {
      let step = (pressed(12) || ly < -0.6) ? -1 : (pressed(13) || ly > 0.6) ? 1 : 0;
      if (this._navCooldown > 0 && !pressed(12) && !pressed(13)) step = 0;
      if (step) this._navCooldown = .22;
      if (this.arcade?.(lx, -ly, down[0], pressed, step)) {
        this._prev = down;
        return;
      }
      if (step) this.menu.moveFocus(step);
      if (pressed(0)) this.menu.activate();
      // B backs out of a Controls drawer before it leaves the menu itself
      if (pressed(1) && this.menu.closeControls?.()) {
        this._prev = down;
        return;
      }
      if ((pressed(1) || pressed(9)) && this.menu.pauseOpen) this.onPause(false);
    } else if (modalOpen) {
      this._modal(pressed, lx, ly, ry, dt);
    } else if (this.active && this.ui.panel && !this.ui.panel.hidden) {
      // The settings drawer: the pad drives its controls instead of walking
      // behind it. Keyboard players (pad inactive) keep walking with it open.
      this._releaseAll();
      this.controls.pad = null;
      this._panel(pressed, lx, ly, ry, dt);
    } else {
      const c = this.controls;
      c.pad = lx || ly ? { x: lx, y: -ly } : null;
      if (rx || ry) c._look(rx * Math.abs(rx) * LOOK_PX_PER_SEC * dt, ry * Math.abs(ry) * LOOK_PX_PER_SEC * dt * 0.8, c.mode === 'outside' ? 0.0042 : 0.0022);
      if (pressed(9)) this.onPause(true);

      const map = { ...COMMON, ...(BY_MODE[c.mode] || {}) };
      if (c.mode === 'walk' && this.toolReady?.()) map[7] = 'KeyX';
      if (this.ui.photoMode) {
        // Photo Mode: A captures, B exits; neither may jump/climb/boost underneath
        delete map[0];
        delete map[1];
        if (pressed(0)) this._key('keydown', 'Enter');
        if (pressed(1)) this.ui.togglePhotoMode(false);
      }
      // two buttons can drive one key (A and RT both climb): release only when neither holds it
      const wanted = new Set();
      for (const [idx, code] of Object.entries(map)) if (down[idx]) wanted.add(code);
      for (const [idx, code] of Object.entries(map)) {
        if (pressed(Number(idx)) && !this._held.has(Number(idx))) {
          const already = [...this._held.values()].includes(code);
          this._held.set(Number(idx), code);
          if (!already) this._key('keydown', code);
        }
      }
      for (const [idx, code] of [...this._held]) {
        if (!down[idx] || map[idx] !== code) {
          this._held.delete(idx);
          if (!wanted.has(code) || map[idx] !== code) this._key('keyup', code);
        }
      }
    }
    this._prev = down;
  }

  // One focus/adjust step per D-pad press, or per stick tilt past 0.6 with a
  // short repeat delay. Returns [dx, dy] in -1..1.
  _navDir(pressed, lx, ly) {
    const dpad = [pressed(14) ? -1 : pressed(15) ? 1 : 0, pressed(12) ? -1 : pressed(13) ? 1 : 0];
    if (dpad[0] || dpad[1]) {
      this._navCooldown = .22;
      return dpad;
    }
    if (this._navCooldown > 0) return [0, 0];
    const dir = Math.abs(ly) >= Math.abs(lx)
      ? [0, ly < -0.6 ? -1 : ly > 0.6 ? 1 : 0]
      : [lx < -0.6 ? -1 : lx > 0.6 ? 1 : 0, 0];
    if (dir[0] || dir[1]) this._navCooldown = .22;
    return dir;
  }

  _modal(pressed, lx, ly, ry, dt) {
    const root = document.querySelector('.codex-modal:not([hidden])');
    if (pressed(1) || pressed(9) || pressed(8)) {
      this._key('keydown', 'Escape');
      return;
    }
    if (!root) return;
    const items = focusables(root, MODAL_ITEMS[root.id] || FOCUSABLE, CLOSE_BTN);
    const current = () => (items.includes(document.activeElement) ? document.activeElement : null);
    const [dx, dy] = this._navDir(pressed, lx, ly);
    const tab = current()?.classList.contains('codex-tab') ? current() : null;
    if (root.id === 'synthModal' && (dx || dy)) {
      // the actions are a short list; stepping off either end drops focus so
      // A goes back to playing pad 3
      const next = items.indexOf(current()) + (dx || dy);
      if (current() && (next < 0 || next >= items.length)) current().blur();
      else stepFocus(items, dx || dy);
    } else if (dx && tab) this._codexTab(dx, tab);
    else if (dx || dy) moveFocus(items, dx, dy);
    if (root.id === 'codexModal' && (pressed(4) || pressed(5))) this._codexTab(pressed(4) ? -1 : 1);
    // read focus after navigating, so A in the same frame acts on the new highlight
    const focused = current();
    const scroller = root.querySelector(SCROLLER);
    const scroll = ry || (items.length ? 0 : ly);
    if (scroller && scroll) scroller.scrollTop += scroll * 900 * dt;

    if (root.id === 'synthModal') {
      // A on a focused action button activates it; otherwise every face
      // button plays its crystal pad.
      if (focused && pressed(0)) {
        focused.click();
        // calibration wants all five pads at once, so give A back to pad 3
        if (focused.id === 'synthCalibrateBtn') focused.blur();
      }
      SYNTH_PADS.forEach((b, i) => {
        if (pressed(b) && !(b === 0 && focused)) this._key('keydown', `Digit${i + 1}`);
      });
      return;
    }
    if (pressed(0)) {
      if (focused) activateControl(focused);
      else stepFocus(items, 1);
    }
  }

  // Switch Codex tab: from the focused tab for D-pad moves, from the active
  // one for the bumpers.
  _codexTab(dir, from = null) {
    const tabs = focusables(document, '.codex-tab');
    if (!tabs.length) return;
    const idx = tabs.findIndex((t) => (from ? t === from : t.classList.contains('active')));
    const next = tabs[(idx + dir + tabs.length) % tabs.length];
    next.click();
    next.focus({ preventScroll: true });
  }

  _panel(pressed, lx, ly, ry, dt) {
    const panel = this.ui.panel;
    if (pressed(1) || pressed(9) || pressed(8)) {
      if (panel.contains(document.activeElement)) document.activeElement.blur();
      this.ui.togglePanel(false);
      return;
    }
    if (ry) panel.scrollTop += ry * 900 * dt;
    const items = focusables(panel);
    const current = () => (items.includes(document.activeElement) ? document.activeElement : null);
    const [dx, dy] = this._navDir(pressed, lx, ly);
    if (dx && current() && adjustControl(current(), dx)) return;
    if (dx || dy) moveFocus(items, dx, dy);
    const focused = current();
    if (pressed(0)) {
      if (focused) activateControl(focused);
      else stepFocus(items, 1);
    }
  }
}
