// Title screen and pause menu. Both are plain DOM overlays; the world keeps
// rendering behind them. While either is open the body carries `menu-open`,
// which the rest of the UI treats like an open modal.

import { trapFocus, releaseFocus } from './focusTrap.js';
import { isTouch } from './touchText.js';

// Action, keyboard, gamepad, touch. The table shows touch or keyboard, never both.
const CONTROL_ROWS = [
  ['Move', 'W A S D', 'Left stick', 'Left thumb'],
  ['Look', 'Mouse', 'Right stick', 'Right thumb'],
  ['Jump · lift off · climb', 'Space', 'A', 'JUMP · UP'],
  ['Jetpack (once found, in the air)', 'Hold Space', 'Hold A', 'Hold JUMP'],
  ['Hold mining beam · blaster · grapple', '1 · 2 · 3 · wheel', 'B', 'Tool icons'],
  ['Use the held tool', 'Left mouse · X', 'RT', 'MINE · FIRE · HOOK'],
  ['Field pack and workbench', 'B', 'LT on foot', 'Bag icon'],
  ['Run · boost', 'Shift', 'RT', 'Push left thumb further'],
  ['Descend', 'Shift', 'LT', 'DOWN'],
  ['Interact · scan · rover', 'E', 'X', 'Tap it, or the blue button'],
  ['Pilot seat · dock', 'F', 'Y', 'SEAT · DOCK'],
  ['Radar pulse', 'Q', 'LB', 'PING'],
  ['Starcatch (reticle on comet head)', 'G', 'R3', 'STARCATCH'],
  ['Lights · transit pad', 'L · T', 'RB', 'LAMP · TRANSIT'],
  ['Field Survey Codex', 'K', 'View', 'SURVEY'],
  ['Survey map', 'N', '–', 'MAP'],
  ['Missions · crystal synth', 'J · H', 'D-pad ↑ ↓', '◆ goal · pause menu'],
  ['Photo mode · outside view', 'P · O', 'D-pad → ←', 'Pause menu · Settings'],
  ['Mission Help', '?', 'Guide · L3', 'HELP'],
  ['Pause', 'Esc', 'Menu', '❚❚'],
];

const MENU_ITEMS = 'button, a[href]';

export class Menu {
  constructor(handlers) {
    this.handlers = handlers;
    const $ = (id) => document.getElementById(id);
    this.titleEl = $('titleScreen');
    this.pauseEl = $('pauseMenu');
    this.titleStatus = $('titleStatus');
    this.continueBtn = $('titleContinue');
    this.newBtn = $('titleNew');
    this.replayBtn = $('titleReplay');
    this.fullscreenBtns = [$('titleFullscreen'), $('pauseFullscreen')].filter(Boolean);
    this._confirmNew = false;
    this._hasSave = false;

    for (const id of ['titleControls', 'pauseControls']) {
      const el = $(id);
      if (!el) continue;
      el.innerHTML = `<table><thead><tr><th scope="col">Action</th><th scope="col">${isTouch ? 'Touch' : 'Keyboard'}</th><th scope="col">Gamepad</th></tr></thead><tbody>${
        CONTROL_ROWS.map(([a, k, g, t]) => `<tr><td>${a}</td><td>${isTouch ? t : k}</td><td>${g}</td></tr>`).join('')}</tbody></table>`;
    }

    const on = (id, fn) => $(id)?.addEventListener('click', fn);
    this.newBtn.addEventListener('blur', () => {
      if (!this._confirmNew) return;
      this._confirmNew = false;
      this.newBtn.textContent = 'New expedition';
      this.newBtn.classList.remove('danger');
    });
    on('titleContinue', () => handlers.onStart('continue'));
    on('titleNew', () => {
      if (this._hasSave && !this._confirmNew) {
        this._confirmNew = true;
        this.newBtn.textContent = 'Erase progress and start over?';
        this.newBtn.classList.add('danger');
        return;
      }
      handlers.onStart('new');
    });
    on('titleReplay', () => handlers.onStart('replay'));
    on('titleHow', () => this._showTitleControls(true));
    on('titleClose', () => this._showTitleControls(false));
    this.titleEl.addEventListener('keydown', e => {
      if (e.code === 'Escape' && this.titleEl.classList.contains('show-controls')) this._showTitleControls(false);
      if (e.code.startsWith('Arrow')) {
        e.preventDefault();
        this.moveFocus(['ArrowUp', 'ArrowLeft'].includes(e.code) ? -1 : 1);
      }
    });
    on('pauseControlsBtn', () => this._showPauseControls(true));
    on('pauseControlsBack', () => this._showPauseControls(false));
    on('pauseResume', () => handlers.onResume());
    on('pauseSettings', () => handlers.onSettings());
    on('pauseCodex', () => handlers.onCodex());
    on('pausePack', () => handlers.onPack());
    on('pauseSynth', () => handlers.onSynth());
    on('pausePhoto', () => handlers.onPhoto());
    on('pauseBay', () => handlers.onBay());
    on('pauseTitle', () => handlers.onTitle());
    for (const btn of this.fullscreenBtns) btn.addEventListener('click', () => this.toggleFullscreen());
    if (!document.documentElement.requestFullscreen) for (const btn of this.fullscreenBtns) btn.hidden = true;
    document.addEventListener('fullscreenchange', () => this._syncFullscreen());
    this.pauseEl?.addEventListener('click', (e) => { if (e.target === this.pauseEl) handlers.onResume(); });
  }

  _showTitleControls(on) {
    this.titleEl.classList.toggle('show-controls', on);
    document.getElementById('titleHow').setAttribute('aria-expanded', on);
    document.getElementById(on ? 'titleClose' : 'titleHow').focus();
  }

  _showPauseControls(on) {
    this.pauseEl.classList.toggle('show-controls', on);
    document.getElementById('pauseControlsBtn').setAttribute('aria-expanded', on);
    document.getElementById(on ? 'pauseControlsBack' : 'pauseControlsBtn').focus();
  }

  // Gamepad B: close whichever Controls drawer is showing, returning focus to
  // the button that opened it. False when no drawer was open.
  closeControls() {
    if (this.titleOpen && this.titleEl.classList.contains('show-controls')) this._showTitleControls(false);
    else if (this.pauseOpen && this.pauseEl.classList.contains('show-controls')) this._showPauseControls(false);
    else return false;
    return true;
  }

  get titleOpen() { return Boolean(this.titleEl && !this.titleEl.hidden); }
  get pauseOpen() { return Boolean(this.pauseEl && !this.pauseEl.hidden); }
  get open() { return this.titleOpen || this.pauseOpen; }

  _sync() {
    document.body.classList.toggle('menu-open', this.open);
    document.body.classList.toggle('title-open', this.titleOpen);
    this.handlers.onChange?.(this.open);
  }

  // save: null for a fresh browser, else { chapter, chapterTitle, rank, score, maxScore, complete }
  showTitle(save) {
    if (!this.titleEl) return;
    this._renderSave(save);
    this.titleEl.classList.remove('show-controls');
    if (this.pauseEl) {
      this.pauseEl.hidden = true;
      releaseFocus(this.pauseEl, { restore: false });
    }
    this.titleEl.hidden = false;
    this.titleEl.classList.remove('leaving');
    this._sync();
    trapFocus(this.titleEl, { initial: save ? this.continueBtn : this.newBtn, returnTo: null });
  }

  // Another tab changed the stored expedition while the title is open: redraw
  // Continue / New and the status line in place, without moving focus or
  // leaving the controls overlay or a Sky Run screen.
  updateTitleSave(save) {
    if (!this.titleOpen) return;
    const had = document.activeElement;
    this._renderSave(save);
    if (had?.hidden && this.titleEl.contains(had)) this.newBtn.focus({ preventScroll: true });
  }

  _renderSave(save) {
    this._hasSave = Boolean(save);
    this._confirmNew = false;
    this.newBtn.classList.remove('danger');
    this.replayBtn.hidden = !save;
    if (save) {
      this.continueBtn.hidden = false;
      this.newBtn.textContent = 'New expedition';
      this.newBtn.classList.remove('accent');
      this.titleStatus.textContent = save.complete
        ? `Expedition complete · ${save.rank} · ${save.score}/${save.maxScore} surveyed`
        : `Chapter ${save.chapter} · ${save.chapterTitle} · ${save.score}/${save.maxScore} surveyed`;
    } else {
      this.continueBtn.hidden = true;
      this.newBtn.textContent = 'Begin expedition';
      this.newBtn.classList.add('accent');
      this.titleStatus.textContent = 'Explore a violet world, from outpost to orbit.';
    }
  }

  hideTitle() {
    if (!this.titleOpen) return;
    this.titleEl.hidden = true;
    releaseFocus(this.titleEl, { restore: false }); // the caller focuses the world
    this._sync();
  }

  showPause(on) {
    if (!this.pauseEl || this.titleOpen || this.pauseOpen === on) return;
    this.pauseEl.hidden = !on;
    this.pauseEl.classList.remove('show-controls');
    document.getElementById('pauseControlsBtn')?.setAttribute('aria-expanded', 'false');
    this._sync();
    if (on) trapFocus(this.pauseEl, { initial: document.getElementById('pauseResume') });
    else releaseFocus(this.pauseEl);
  }

  toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }

  _syncFullscreen() {
    for (const btn of this.fullscreenBtns) (btn.querySelector('span') || btn).textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen';
  }

  // Gamepad / keyboard focus stepping through the visible buttons and links of the open menu.
  moveFocus(dir) {
    const root = this.titleOpen ? this.titleEl : this.pauseOpen ? this.pauseEl : null;
    if (!root) return;
    const items = [...root.querySelectorAll(MENU_ITEMS)].filter((b) => !b.hidden && !b.disabled && b.offsetParent !== null);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    items[(idx + dir + items.length) % items.length].focus({ preventScroll: true });
  }

  activate() {
    const root = this.titleOpen ? this.titleEl : this.pauseOpen ? this.pauseEl : null;
    if (!root) return;
    const el = root.contains(document.activeElement) && document.activeElement.matches(MENU_ITEMS)
      ? document.activeElement
      : root.querySelector('button:not([hidden])');
    el?.click();
  }
}
