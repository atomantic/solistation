// Pure-node unit tests for src/gamepad.js polling. navigator.getGamepads() can
// throw SecurityError (Permissions-Policy gamepad=()) or return null; the render
// loop calls _pad() every frame, so it must never throw and must stop polling.
import assert from 'node:assert/strict';
import { GamepadInput } from '../src/gamepad.js';

globalThis.window = { addEventListener() {} };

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

console.log('gamepad tests passed');
