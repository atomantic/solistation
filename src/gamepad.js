// Gamepad support with first-class PlayStation DualSense (PS5), Xbox, and
// Nintendo detection, dynamic button glyphs, dual-rumble haptics, analog
// triggers, and Borderlands 4 / No Man's Sky style bindings across every mode.
import { FOCUSABLE, activateControl, adjustControl, focusables, moveFocus, stepFocus } from './focusNav.js';

const DEFAULT_DEADZONE = 0.16;
const TRIGGER_PRESS = 0.25; // hair-trigger threshold for analog L2 / R2
const LOOK_PX_PER_SEC = 1050; // right stick at full tilt, in mouse-pixel equivalents

export function detectPadProfile(id = '') {
  const s = String(id || '').toLowerCase();
  if (/xbox|xinput|microsoft|\b045e\b/.test(s)) return 'xbox';
  if (/nintendo|joy-con|pro controller|\b057e\b|switch/.test(s)) return 'nintendo';
  if (/dualsense|dualshock|playstation|sony|\b054c\b|\bps5\b|\bps4\b|^wireless controller\b/.test(s)) return 'playstation';
  return 'xbox';
}

export const PAD_GLYPHS = {
  playstation: {
    A: '×', B: '○', X: '□', Y: '△',
    LB: 'L1', RB: 'R1', LT: 'L2', RT: 'R2',
    L3: 'L3', R3: 'R3',
    View: 'Create', Menu: 'Options', Guide: 'PS', Touch: 'Touchpad',
    DUp: '↑', DDown: '↓', DLeft: '←', DRight: '→',
  },
  xbox: {
    A: 'A', B: 'B', X: 'X', Y: 'Y',
    LB: 'LB', RB: 'RB', LT: 'LT', RT: 'RT',
    L3: 'L3', R3: 'R3',
    View: 'View', Menu: 'Menu', Guide: 'Guide', Touch: 'View',
    DUp: '↑', DDown: '↓', DLeft: '←', DRight: '→',
  },
  nintendo: {
    A: 'B', B: 'A', X: 'Y', Y: 'X',
    LB: 'L', RB: 'R', LT: 'ZL', RT: 'ZR',
    L3: 'L3', R3: 'R3',
    View: '−', Menu: '+', Guide: 'Home', Touch: '−',
    DUp: '↑', DDown: '↓', DLeft: '←', DRight: '→',
  },
};

export function padPromptKey(key, profile = 'xbox') {
  const g = PAD_GLYPHS[profile] || PAD_GLYPHS.xbox;
  switch (key || 'E') {
    case 'E': return g.X;
    case 'F': return g.Y;
    case 'T': return g.RB;
    case 'Space': return g.A;
    case 'G': return g.R3;
    case 'V': return g.R3;
    case 'Q': return g.LB;
    case 'Z': return g.RB;
    case 'C': return g.B;
    case 'B': return `D-pad ${g.DUp}`;
    case 'N': return profile === 'playstation' ? g.Touch : `D-pad ${g.DLeft}`;
    default: return key;
  }
}

// button index -> key code, per controls mode. Holdable keys get a keyup on release.
const COMMON = {
  2: 'KeyE', // □ / X — interact, scan, board, exit rover
  3: 'KeyF', // △ / Y — pilot seat, dock, disembark
  4: 'KeyQ', // L1 / LB — radar pulse
  8: 'KeyK', // Create / View — fallback Codex when onCommandMenu is unset
  10: 'ShiftLeft', // L3 — Sprint / Hurry (Borderlands 4 standard!)
  16: 'Slash', // PS / Guide — Mission Help
  17: 'KeyN', // PS5 DualSense Touchpad click — Survey Map
  11: 'KeyV', // R3 — Toggle 1st / 3rd-Person Camera (on foot & EVA!)
  12: 'KeyJ', // d-pad up — Missions (upgraded to Field Pack KeyB outdoors)
  13: 'KeyH', // d-pad down — Crystal Synth
  15: 'KeyP', // d-pad right — Photo mode
};
const BY_MODE = {
  walk: { 0: 'Space', 1: 'KeyR', 6: 'KeyB', 7: 'ShiftLeft', 5: 'KeyT', 14: 'KeyO' }, // context-upgraded in update()
  sit: { 0: 'Space', 1: 'Enter', 14: 'KeyO' }, // ○ / B skips the opening
  drive: { 0: 'Space', 1: 'KeyX', 3: 'KeyL', 6: 'KeyX', 7: 'ShiftLeft', 5: 'KeyL', 14: 'KeyN' },
  fly: { 0: 'Space', 7: 'Space', 6: 'ShiftLeft', 1: 'ShiftLeft', 5: 'KeyL', 14: 'KeyV' },
  ride: { 0: 'Space', 7: 'Space', 6: 'ShiftLeft', 1: 'ShiftLeft', 14: 'KeyV' },
  outside: { 14: 'KeyO', 1: 'KeyO' },
  eva: { 0: 'Space', 7: 'Space', 6: 'ShiftLeft', 1: 'ShiftLeft', 5: 'KeyL' },
};

// Synth pads, in □ △ × L1 R1 (X Y A LB RB) order: Digit1..5 play the five crystals.
const SYNTH_PADS = [2, 3, 0, 4, 5];
// The synth's crystal pads play from the face buttons, so only its actions
// and close button take focus.
const MODAL_ITEMS = { synthModal: '.synth-actions button, #synthClose' };
const CLOSE_BTN = '.codex-head .icon-btn';
const SCROLLER = '.codex-body, .help-body, .synth-body, .finale-card, .pack-body';

const axis = (v, dead = DEFAULT_DEADZONE) => {
  const a = Math.abs(v);
  if (a < dead) return 0;
  return Math.sign(v) * ((a - dead) / (1 - dead));
};

export class GamepadInput {
  constructor({
    controls, menu, ui, onPause, onCommandMenu, onActive, onProfile, arcade,
    toolReady, exoReady, onPad, nearPilot, aboard, shuttleAirborne,
  }) {
    this.controls = controls;
    this.menu = menu;
    this.ui = ui;
    this.onPause = onPause;
    this.onCommandMenu = onCommandMenu || null; // (tab: 'settings' | 'skills') => void
    this.arcade = arcade;
    this.onActive = onActive;
    this.onProfile = onProfile;
    this.toolReady = toolReady; // true while a held tool can fire
    this.exoReady = exoReady; // true while outdoors with exo-suit mobility active
    this.onPad = onPad; // true while standing on a transit pad or cryo lift
    this.nearPilot = nearPilot; // true while in/near the shuttle pilot seat
    this.aboard = aboard; // true while aboard Shearwater in orbit
    this.shuttleAirborne = shuttleAirborne; // true while flying Ibis-7 in the air/orbit
    this.active = false; // true while the pad is the most recently used input
    this.connected = false;
    this.profile = 'xbox';
    this.padName = '';
    this.deadzone = DEFAULT_DEADZONE;
    this.vibration = true;
    this._prev = [];
    this._held = new Map(); // button index -> key code currently held down
    this._navCooldown = 0;
    this._index = null;
    this._unavailable = false; // set once navigator.getGamepads() throws (e.g. Permissions-Policy)

    window.addEventListener('gamepadconnected', (e) => {
      this.connected = true;
      this._index = e.gamepad.index;
      this._adoptProfile(e.gamepad);
      const label = this.profile === 'playstation' ? 'DualSense / PlayStation' : this.padName || 'Gamepad';
      ui.flash(`${label} connected`);
      this.rumble(0.25, 0.4, 90);
    });
    window.addEventListener('gamepaddisconnected', (e) => {
      if (e.gamepad.index === this._index) this._index = null;
      this.connected = false;
      this.padName = '';
      this._releaseAll();
      this.controls.pad = null;
      if ('ads' in this.controls) this.controls.ads = false;
      this._setActive(false);
      this.onProfile?.(this.profile, '');
    });
    const yieldToKeys = (e) => { if (e.isTrusted) this._setActive(false); };
    window.addEventListener('keydown', yieldToKeys);
    window.addEventListener('mousedown', yieldToKeys);
  }

  _adoptProfile(pad) {
    if (!pad) return;
    const nextProfile = detectPadProfile(pad.id);
    const cleanName = String(pad.id || '').split('(')[0].trim().slice(0, 40);
    if (nextProfile !== this.profile || cleanName !== this.padName) {
      this.profile = nextProfile;
      this.padName = cleanName;
      this.onProfile?.(this.profile, this.padName);
    }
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

  // DualSense / standard gamepad haptic pulse (safe no-op when unsupported or muted).
  rumble(strong = 0.4, weak = 0.4, duration = 120) {
    if (!this.vibration) return false;
    const pad = this._pad();
    const act = pad?.vibrationActuator;
    if (!act || typeof act.playEffect !== 'function') return false;
    try {
      const p = act.playEffect('dual-rumble', {
        startDelay: 0,
        duration: Math.max(15, Math.min(1000, duration)),
        strongMagnitude: Math.max(0, Math.min(1, strong)),
        weakMagnitude: Math.max(0, Math.min(1, weak)),
      });
      if (p && typeof p.catch === 'function') p.catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  update(dt) {
    const pad = this._pad();
    if (!pad) {
      if (this._prev.length) {
        this.arcade?.(0, 0, false, () => false, 0);
        this._prev = [];
      }
      if (this.controls.pad) this.controls.pad = null;
      if (this.controls.ads) this.controls.ads = false;
      return;
    }
    if (!this.connected) {
      this.connected = true;
      this._adoptProfile(pad);
    } else if (pad.id && !this.padName) {
      this._adoptProfile(pad);
    }

    const down = pad.buttons.map((b, i) => {
      const thresh = (i === 6 || i === 7) ? TRIGGER_PRESS : 0.5;
      return Boolean(b.pressed || b.value > thresh);
    });
    const pressed = (i) => Boolean(down[i] && !this._prev[i]);
    const dead = this.deadzone;
    const lx = axis(pad.axes[0] || 0, dead), ly = axis(pad.axes[1] || 0, dead);
    const rx = axis(pad.axes[2] || 0, dead), ry = axis(pad.axes[3] || 0, dead);
    if (lx || ly || rx || ry || down.some(Boolean)) this._setActive(true);

    const menuOpen = this.menu.open;
    const modalOpen = !menuOpen && this.ui.hasOpenModal();
    this._navCooldown = Math.max(0, this._navCooldown - dt);

    if (menuOpen || modalOpen) {
      this._releaseAll();
      this.controls.pad = null;
      if (this.controls.ads) this.controls.ads = false;
    }

    if (menuOpen) {
      let step = (pressed(12) || ly < -0.6) ? -1 : (pressed(13) || ly > 0.6) ? 1 : 0;
      if (this._navCooldown > 0 && !pressed(12) && !pressed(13)) step = 0;
      if (step) this._navCooldown = .22;
      if (this.arcade?.(lx, -ly, Boolean(down[0] || down[7]), pressed, step)) {
        this._prev = down;
        return;
      }
      if (step) this.menu.moveFocus(step);
      if (pressed(0)) this.menu.activate();
      // ○ / B backs out of a Controls drawer before it leaves the menu itself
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
      if (this.controls.ads) this.controls.ads = false;
      this._panel(pressed, lx, ly, ry, dt);
    } else {
      // Check if Sky Run is running in-station (outside the title menu)
      if (this.arcade?.(lx, -ly, Boolean(down[0] || down[7]), pressed, (pressed(12) || ly < -0.6) ? -1 : (pressed(13) || ly > 0.6) ? 1 : 0)) {
        this._releaseAll();
        this.controls.pad = null;
        if (this.controls.ads) this.controls.ads = false;
        this._prev = down;
        return;
      }

      const c = this.controls;
      const toolOut = c.mode === 'walk' && Boolean(this.toolReady?.());
      const exoOut = c.mode === 'walk' && Boolean(this.exoReady?.());
      const adsHeld = (toolOut || exoOut) && Boolean(down[6]);
      if ('ads' in c) c.ads = adsHeld;
      if (c.mode === 'drive') {
        // Borderlands 4 vehicle triggers: R2 analog accelerate (+turbo at full pull), L2 analog brake/reverse, R1 mining turret
        c.padDrive = {
          throttle: pad.buttons[7]?.value || (down[7] ? 1 : 0),
          brake: pad.buttons[6]?.value || (down[6] ? 1 : 0),
          fire: Boolean(down[5]),
        };
      } else if (c.padDrive) {
        c.padDrive = null;
      }

      c.pad = lx || ly ? { x: lx, y: -ly } : null;
      if (rx || ry) {
        const adsScale = adsHeld ? 0.48 : 1;
        c._look(
          rx * Math.abs(rx) * LOOK_PX_PER_SEC * dt * adsScale,
          ry * Math.abs(ry) * LOOK_PX_PER_SEC * dt * 0.8 * adsScale,
          c.mode === 'outside' ? 0.0042 : 0.0022,
        );
      }
      if (pressed(9)) {
        if (this.onCommandMenu) this.onCommandMenu('settings');
        else this.onPause(true);
      } else if (pressed(8) && this.onCommandMenu) {
        this.onCommandMenu('skills');
      }

      const map = { ...COMMON, ...(BY_MODE[c.mode] || {}) };
      if (this.onCommandMenu) delete map[8]; // handled directly above for Skills & Suit Command Hub
      if (c.mode === 'walk') {
        if (toolOut) {
          map[7] = 'KeyX'; // R2 / RT fires or mines
          delete map[6]; // L2 / LT holds precision ADS zoom
        }
        if (exoOut) {
          map[1] = 'KeyC'; // ○ / B slides on ground or kinetic ground-slams in air (Borderlands 4!)
          if (!this.onPad?.()) map[5] = 'KeyZ'; // R1 / RB fires Exo-Dash outdoors
          if (!this.nearPilot?.()) map[3] = 'KeyR'; // △ / Y cycles multitool / blaster / grapple
          map[12] = 'KeyB'; // D-pad up opens Field Pack & Base Tech outdoors
          delete map[6]; // L2 holds No Man's Sky Analysis Visor / precision ADS even empty-handed
        }
        if (this.aboard && !this.aboard()) map[14] = 'KeyN'; // D-pad left opens Survey Map on surface
      } else if (c.mode === 'eva') {
        map[14] = 'KeyV'; // D-pad left also toggles 1st / 3rd-person EVA camera (alongside R3)
      } else if (c.mode === 'fly' && this.shuttleAirborne?.()) {
        // No Man's Sky style starship flight bindings when airborne:
        // R2 fires active starship weapon (Pulse Cannon / Phase Mining Beam),
        // ○ triggers Pulse Boost, R1 executes Barrel Roll, L2 hovers/brakes/descends,
        // × climbs, □ swaps Pulse Cannon ↔ Phase Mining Beam (KeyC),
        // R3 toggles Chase / Cockpit view (KeyV), L3 toggles spotlight, Touchpad opens Galaxy Map.
        map[7] = 'Digit1';
        map[1] = 'KeyR';
        map[5] = 'KeyZ';
        map[10] = 'KeyL';
        map[2] = 'KeyC';
        map[6] = 'KeyX';
        map[17] = 'KeyY';
      }

      if (this.ui.photoMode) {
        // Photo Mode: ×/A captures, ○/B exits; neither may jump/climb/boost underneath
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
    if (pressed(1) || pressed(9) || pressed(8) || (root?.id === 'mapModal' && pressed(17))) {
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
      // × / A goes back to playing pad 3
      const next = items.indexOf(current()) + (dx || dy);
      if (current() && (next < 0 || next >= items.length)) current().blur();
      else stepFocus(items, dx || dy);
    } else if (dx && tab) this._codexTab(dx, tab);
    else if (dx || dy) moveFocus(items, dx, dy);
    if (root.id === 'codexModal' && (pressed(4) || pressed(5))) this._codexTab(pressed(4) ? -1 : 1);
    // read focus after navigating, so × / A in the same frame acts on the new highlight
    const focused = current();
    const scroller = root.querySelector(SCROLLER);
    const scroll = ry || (items.length ? 0 : ly);
    if (scroller && scroll) scroller.scrollTop += scroll * 900 * dt;

    if (root.id === 'synthModal') {
      // × / A on a focused action button activates it; otherwise every face
      // button plays its crystal pad.
      if (focused && pressed(0)) {
        focused.click();
        // calibration wants all five pads at once, so give × / A back to pad 3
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
    // L1 / R1 switch tabs inside the Full-Screen AAA Command Hub!
    if (pressed(4) || pressed(5)) {
      this.ui.stepHubTab?.(pressed(4) ? -1 : 1);
      return;
    }
    const hubBody = panel.querySelector?.('#hubBody');
    const scroller = hubBody?.id === 'hubBody' ? hubBody : panel;
    if (ry && scroller) scroller.scrollTop += ry * 900 * dt;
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
