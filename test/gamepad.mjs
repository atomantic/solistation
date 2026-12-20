// Pure-node unit tests for src/gamepad.js polling. navigator.getGamepads() can
// throw SecurityError (Permissions-Policy gamepad=()) or return null; the render
// loop calls _pad() every frame, so it must never throw and must stop polling.
import assert from 'node:assert/strict';
import { GamepadInput } from '../src/gamepad.js';

globalThis.window = { addEventListener() {} };
globalThis.document = { querySelector: () => null };

function withNavigator(getGamepads, fn) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { getGamepads }, configurable: true });
  try { return fn(); } finally {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  }
}

const make = () => new GamepadInput({
  controls: { pad: null }, menu: null, ui: { flash() {} }, onPause() {}, onActive() {}, arcade: null,
});

// restricted context: getGamepads throws, _pad() returns null and disables polling
{
  let calls = 0;
  const input = make();
  withNavigator(() => { calls++; throw new DOMException('blocked', 'SecurityError'); }, () => {
    assert.equal(input._pad(), null);
    assert.equal(input._pad(), null);
    assert.equal(input._pad(), null);
  });
  assert.equal(calls, 1, 'a throwing getGamepads is called once, then polling is disabled');
  assert.equal(input._unavailable, true);
}

// null return value is tolerated
{
  const input = make();
  withNavigator(() => null, () => assert.equal(input._pad(), null));
  assert.equal(input._unavailable, false, 'null is not treated as a permission failure');
}

// a connected standard pad is still found
{
  const input = make();
  const pad = { index: 2, connected: true, mapping: 'standard' };
  withNavigator(() => [null, null, pad], () => assert.equal(input._pad(), pad));
}

// Photo Mode: A captures (Enter) without jumping, B exits
{
  const keys = []; let exited = null;
  const btn = (n) => Array.from({ length: 16 }, (_, i) => ({ pressed: i === n, value: 0 }));
  const idle = btn(-1);
  let buttons = idle;
  const pad = { index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], get buttons() { return buttons; } };
  const input = new GamepadInput({
    controls: { pad: null, mode: 'walk', _look() {} }, menu: { open: false },
    ui: { photoMode: true, hasOpenModal: () => false, togglePhotoMode: (v) => { exited = v; } },
    onPause() {}, onActive() {}, arcade: null,
  });
  input._key = (type, code) => keys.push(`${type}:${code}`);
  withNavigator(() => [pad], () => {
    input.update(0.016);
    buttons = btn(0); input.update(0.016);
    assert.deepEqual(keys, ['keydown:Enter'], 'A captures and does not jump');
    buttons = idle; input.update(0.016);
    buttons = btn(1); input.update(0.016);
  });
  assert.equal(exited, false, 'B exits Photo Mode');
}

// ---- harness for update()-driven scenarios ----
function rig({ mode = 'walk', menu = { open: false }, modal = false, arcade = null } = {}) {
  const listeners = {};
  globalThis.window = { addEventListener: (t, f) => { listeners[t] = f; } };
  const log = { keys: [], looks: [], active: [], arcade: [], menu: [], pause: [], flash: [] };
  const state = { buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] };
  const pad = { index: 0, connected: true, mapping: 'standard', axes: state.axes, get buttons() { return state.buttons; } };
  const controls = { pad: null, mode, _look: (...a) => log.looks.push(a) };
  const ui = { hasOpenModal: () => ui.modal, modal, flash: (m) => log.flash.push(m) };
  const m = menu && {
    ...menu,
    moveFocus: (s) => log.menu.push(`move:${s}`),
    activate: () => log.menu.push('activate'),
  };
  const input = new GamepadInput({
    controls, menu: m, ui,
    onPause: (v) => log.pause.push(v), onActive: (v) => log.active.push(v),
    arcade: arcade && ((...a) => { log.arcade.push(a.slice(0, 3)); return arcade(...a); }),
  });
  input._key = (t, c) => log.keys.push(`${t}:${c}`);
  const hold = (...ns) => { state.buttons = Array.from({ length: 16 }, (_, i) => ({ pressed: ns.includes(i), value: 0 })); };
  const stick = (...a) => { state.axes = a; pad.axes = a; };
  let present = true;
  const step = (dt = 0.016) => withNavigator(() => [present ? pad : null], () => input.update(dt));
  return { input, controls, ui, m, log, listeners, hold, stick, step, gone: () => { present = false; } };
}

// deadzone and look scaling
{
  const r = rig();
  r.stick(0.1, -0.1, 0.1, 0.1);
  r.step();
  assert.equal(r.controls.pad, null, 'sticks inside the deadzone leave pad null');
  assert.equal(r.log.looks.length, 0);
  assert.equal(r.log.active.length, 0, 'deadzone motion does not claim active');
  r.stick(1, 0, 1, 1);
  r.step(1);
  assert.deepEqual(r.controls.pad, { x: 1, y: -0 });
  assert.equal(r.log.looks.length, 1);
  assert.equal(r.log.looks[0][0], 1050);
  assert.ok(Math.abs(r.log.looks[0][1] - 840) < 1e-9);
  assert.equal(r.log.looks[0][2], 0.0022);
  const o = rig({ mode: 'outside' });
  o.stick(0, 0, 1, 0); o.step(1);
  assert.equal(o.log.looks[0][2], 0.0042, 'outside mode uses its own sensitivity');
}

// active handoff: pad claims, trusted input yields, untrusted does not
{
  const r = rig();
  r.stick(1, 0, 0, 0); r.step();
  assert.equal(r.input.active, true);
  assert.deepEqual(r.log.active, [true]);
  r.listeners.keydown({ isTrusted: false });
  assert.equal(r.input.active, true, 'synthetic key events do not yield');
  r.listeners.keydown({ isTrusted: true });
  assert.equal(r.input.active, false);
  r.stick(1, 0, 0, 0); r.step();
  r.listeners.mousedown({ isTrusted: true });
  assert.deepEqual(r.log.active, [true, false, true, false]);
}

// shared-key reference counting and mode-switch release
{
  const r = rig({ mode: 'fly' });
  r.hold(0); r.step();
  r.hold(0, 7); r.step();
  assert.deepEqual(r.log.keys, ['keydown:Space'], 'Space goes down once for two buttons');
  r.hold(7); r.step();
  assert.deepEqual(r.log.keys, ['keydown:Space'], 'no keyup while another button holds Space');
  r.hold(); r.step();
  assert.deepEqual(r.log.keys, ['keydown:Space', 'keyup:Space']);
}
{
  const r = rig({ mode: 'walk' });
  r.hold(5); r.step();
  r.controls.mode = 'drive'; r.step();
  assert.deepEqual(r.log.keys, ['keydown:KeyT', 'keyup:KeyT']);
}

// menu / modal transitions
{
  const r = rig({ menu: { open: false, pauseOpen: true } });
  r.hold(2); r.step();
  r.stick(1, 0, 0, 0); r.step();
  assert.ok(r.controls.pad);
  r.m.open = true; r.step();
  assert.ok(r.log.keys.includes('keyup:KeyE'), 'opening the menu releases held keys');
  assert.equal(r.controls.pad, null);
  r.hold(0); r.step();
  assert.ok(r.log.menu.includes('activate'));
  r.hold(1); r.step();
  assert.deepEqual(r.log.pause, [false]);
  r.hold(13); r.step();
  assert.ok(r.log.menu.includes('move:1'));
}
{
  let handled = true;
  const r = rig({ menu: { open: true }, arcade: () => handled });
  r.hold(0); r.step();
  assert.equal(r.log.arcade.length, 1);
  assert.deepEqual(r.log.menu, [], 'arcade consumes input when it handles it');
  handled = false;
  r.hold(); r.step(); r.hold(0); r.step();
  assert.ok(r.log.menu.includes('activate'));
}
{
  const r = rig();
  r.hold(3); r.step();
  r.ui.modal = true; r.hold(); r.step();
  assert.ok(r.log.keys.includes('keyup:KeyF'), 'opening a modal releases held keys');
  assert.equal(r.controls.pad, null);
  r.hold(1); r.step();
  r.hold(); r.step();
  r.hold(2); r.step();
  r.hold(5); r.step();
  assert.deepEqual(r.log.keys.filter((k) => k.startsWith('keydown:') && k !== 'keydown:KeyF'), ['keydown:Escape', 'keydown:Digit1', 'keydown:Digit5']);
}

// disconnect and missing pad
{
  const r = rig({ arcade: () => false });
  r.hold(2); r.stick(1, 0, 0, 0); r.step();
  r.listeners.gamepaddisconnected({ gamepad: { index: 0 } });
  assert.ok(r.log.keys.includes('keyup:KeyE'));
  assert.equal(r.controls.pad, null);
  assert.equal(r.input.active, false);
  r.input._prev = [true];
  r.gone(); r.step(); r.step();
  assert.equal(r.log.arcade.filter((a) => a[0] === 0 && a[1] === 0 && a[2] === false).length, 1, 'arcade notified once on disappearance');
}

console.log('gamepad tests passed');
