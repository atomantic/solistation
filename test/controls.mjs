// Node test for Controls.canStandAt (src/controls.js): saved positions inside
// on-foot obstacles must be rejected; vehicle-only obstacles must not count.
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    const root = ${JSON.stringify(new URL('../vendor/three/', import.meta.url).href)};
    if (spec === 'three') return { url: root + 'three.module.min.js', shortCircuit: true };
    if (spec.startsWith('three/addons/')) return { url: root + 'addons/' + spec.slice(13), shortCircuit: true };
    return next(spec, ctx);
  }
`));
const { Controls } = await import('../src/controls.js');

const ctl = Object.create(Controls.prototype);
ctl.obstacles = [
  { x0: 5.9, x1: 10.1, z0: -23.5, z1: -20.5, y0: -3, y1: 0 },
  { x0: 20, x1: 22, z0: 0, z1: 2, vehicleOnly: true },
];
assert.equal(ctl.canStandAt(8, -2.75, -22), false, 'inside the rover obstacle');
assert.equal(ctl.canStandAt(5.7, -2.75, -22), false, 'inside the walker margin');
assert.equal(ctl.canStandAt(0, -2.75, 0), true, 'open ground');
assert.equal(ctl.canStandAt(21, -2.75, 1), true, 'vehicle-only obstacles do not trap walkers');
console.log('controls: ok');
