// The Safari stand-in for CSS canvas filters must agree with the CSS definitions.
import assert from 'node:assert/strict';
import { filterMatrix, drawFiltered } from '../src/canvasFilter.js';

const run = (filter, rgb) => filterMatrix(filter).map((r) => r[0] * rgb[0] + r[1] * rgb[1] + r[2] * rgb[2] + r[3]);
const near = (got, want, what) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 0.004, `${what}: ${got} vs ${want}`));

near(run('hue-rotate(0deg) saturate(1) brightness(1) contrast(1)', [0.2, 0.5, 0.8]), [0.2, 0.5, 0.8], 'identity');
near(run('brightness(.5)', [0.2, 0.5, 0.8]), [0.1, 0.25, 0.4], 'brightness');
near(run('contrast(200%)', [0.5, 0.25, 0.6]), [0.5, 0, 0.7], 'contrast');
near(run('saturate(0)', [1, 0, 0]), [0.213, 0.213, 0.213], 'saturate');
near(run('hue-rotate(360deg)', [0.2, 0.5, 0.8]), [0.2, 0.5, 0.8], 'full turn');
near(run('hue-rotate(-90deg)', [0.5, 0.5, 0.5]), [0.5, 0.5, 0.5], 'grey keeps its colour');
near(run('brightness(.5) contrast(2)', [0.8, 0.8, 0.8]), [0.3, 0.3, 0.3], 'order');

const px = new Uint8ClampedArray([100, 200, 50, 255]);
const ctx = { canvas: { width: 1, height: 1 }, drawImage() {}, getImageData: () => ({ data: px }), putImageData() {} };
drawFiltered(ctx, null, 'brightness(.5)');
assert.deepEqual([...px], [50, 100, 25, 255], 'pixels change and alpha stays');
console.log('canvas filter tests passed');
