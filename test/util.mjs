// Pure-node unit tests for src/util.js — seeded RNG, value noise and the
// math helpers. No browser involved; these are the cheapest regression net
// for the game's procedural foundations.
import assert from 'node:assert/strict';
import { rng, noise2, fbm, clamp, lerp, damp, keyBlockedByTarget } from '../src/util.js';

// --- rng ------------------------------------------------------------------
{
  const a = rng(42);
  const b = rng(42);
  const seqA = [a.next(), a.next(), a.next()];
  const seqB = [b.next(), b.next(), b.next()];
  assert.deepEqual(seqA, seqB, 'same seed produces the same sequence');

  const c = rng(43);
  assert.notDeepEqual([c.next(), c.next(), c.next()], seqA, 'different seed diverges');

  for (let i = 0; i < 200; i++) {
    const v = a.next();
    assert.ok(v >= 0 && v < 1, `next() in [0,1), got ${v}`);
  }

  const r = rng(7);
  for (let i = 0; i < 100; i++) {
    const v = r.range(3, 9);
    assert.ok(v >= 3 && v < 9, `range() in [lo,hi), got ${v}`);
  }

  const i2 = rng(11);
  for (let i = 0; i < 100; i++) {
    const v = i2.int(1, 5);
    assert.ok(Number.isInteger(v) && v >= 1 && v <= 5, `int() in [lo,hi], got ${v}`);
  }

  const ch = rng(13);
  for (let i = 0; i < 100; i++) {
    assert.equal(typeof ch.chance(0.5), 'boolean', 'chance() is a boolean');
  }
  const alwaysOn = rng(1);
  for (let i = 0; i < 20; i++) assert.equal(alwaysOn.chance(1), true, 'chance(1) is always true');
  const never = rng(1);
  for (let i = 0; i < 20; i++) assert.equal(never.chance(0), false, 'chance(0) is always false');

  const pk = rng(17);
  const arr = ['a', 'b', 'c'];
  for (let i = 0; i < 50; i++) assert.ok(arr.includes(pk.pick(arr)), 'pick() returns an array element');

  const sg = rng(19);
  for (let i = 0; i < 50; i++) assert.ok([-1, 1].includes(sg.sign()), 'sign() returns -1 or 1');
}

// --- value noise ----------------------------------------------------------
{
  assert.equal(noise2(3.7, 9.2), noise2(3.7, 9.2), 'noise2 is deterministic');
  for (let i = 0; i < 200; i++) {
    const v = noise2(i * 0.37, i * 0.19);
    assert.ok(v >= 0 && v < 1, `noise2 in [0,1), got ${v}`);
  }
}

// --- fbm ------------------------------------------------------------------
{
  assert.equal(fbm(1.5, 2.5), fbm(1.5, 2.5), 'fbm is deterministic');
  const v = fbm(1.5, 2.5);
  assert.ok(v >= 0 && v < 1, `fbm in [0,1), got ${v}`);
}

// --- math helpers ----------------------------------------------------------
{
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-1, 0, 10), 0);
  assert.equal(clamp(11, 0, 10), 10);

  assert.equal(lerp(0, 10, 0), 0);
  assert.equal(lerp(0, 10, 1), 10);
  assert.equal(lerp(0, 10, 0.5), 5);

  assert.equal(damp(2, 8, 4, 0), 2, 'damp at dt=0 returns the start');
  assert.ok(Math.abs(damp(2, 8, 4, 10) - 8) < 1e-3, 'damp converges toward the target');
  assert.ok(damp(0, 10, 4, 0.1) > 0, 'damp moves toward the target');
}

{
  const t = (tagName) => ({ tagName });
  assert.equal(keyBlockedByTarget(t('INPUT'), 'KeyW'), true, 'inputs swallow movement keys');
  assert.equal(keyBlockedByTarget(t('SELECT'), 'KeyW'), true);
  assert.equal(keyBlockedByTarget(t('TEXTAREA'), 'Space'), true);
  assert.equal(keyBlockedByTarget(t('BUTTON'), 'KeyW'), false, 'WASD passes a focused button');
  assert.equal(keyBlockedByTarget(t('BUTTON'), 'ArrowUp'), false);
  assert.equal(keyBlockedByTarget(t('BUTTON'), 'Space'), true, 'Space activates the button');
  assert.equal(keyBlockedByTarget(t('BUTTON'), 'Enter'), true);
  assert.equal(keyBlockedByTarget(t('DIV'), 'Space'), false);
  assert.equal(keyBlockedByTarget(null, 'Space'), false);
}

console.log('util OK');
