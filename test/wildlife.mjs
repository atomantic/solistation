// Unit tests for the living plains: the baked field, the animals, the
// Leviathan's flight and the jetpack. No browser needed.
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
globalThis.matchMedia ??= () => ({ matches: false });
const THREE = await import('three');
const { Fauna, SONGS } = await import('../src/fauna.js');
const { Leviathan, LENGTH, CEILING } = await import('../src/leviathan.js');
const { Controls } = await import('../src/controls.js');

const toon = { make: (o) => new THREE.MeshBasicMaterial({ color: o.color }) };
const ground = (x, z) => Math.sin(x * 0.03) * 2 + Math.cos(z * 0.04) * 2 - 3;
const finite = (v) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

// --- Fauna: ten minutes of roaming stays on the ground, out of the mesas and finite.
{
  const mesas = [{ x: -60, z: -120, r: 20 }, { x: 40, z: -180, r: 25 }];
  const heard = new Set();
  let steps = 0;
  const fauna = new Fauna(new THREE.Scene(), {
    toon, ground, field: { density: () => 1 }, mesas,
    on: { step: () => steps++, call: (s) => heard.add(s) },
  });
  const viewer = new THREE.Vector3(0, -3, -60);
  const ctx = { visible: true, viewer, speed: 0, facing: 0, night: 0, outdoors: true, calm: false, leader: null };
  // A distant Skyray under the reticle wins over a near one outside the prompt's cone.
  {
    const spots = fauna.flock.members.map((m) => m.pos.clone()), eye = new THREE.Vector3(), [far, close, ...rest] = fauna.flock.members;
    for (const m of rest) m.pos.set(0, 0, 400);
    far.pos.set(0, 0, -50);
    close.pos.set(12 * Math.sin(0.56), 0, -12 * Math.cos(0.56));
    assert.ok(fauna.spot('skyray', eye, new THREE.Vector3(0, 0, -1)).equals(far.pos));
    fauna.flock.members.forEach((m, i) => m.pos.copy(spots[i]));
  }
  const start = fauna.herd.members[0].pos.clone();
  let far = 0;
  for (let i = 0; i < 12000; i++) {
    fauna.update(0.05, i * 0.05, ctx);
    const m = fauna.herd.members[0];
    far = Math.max(far, m.pos.distanceTo(start));
    if (i % 200) continue;
    for (const s of fauna.herd.members) {
      assert.ok(finite(s.pos), 'strider position is finite');
      for (const b of mesas) assert.ok(Math.hypot(s.pos.x - b.x, s.pos.z - b.z) > b.r * 0.8, 'striders walk round mesas');
      for (const f of s.feet) if (f.t >= 1) assert.ok(Math.abs(f.at.y - ground(f.at.x, f.at.z)) < 1e-6, 'a planted foot is on the ground');
    }
    for (const r of fauna.flock.members) assert.ok(finite(r.pos) && r.pos.y > 2, 'skyrays stay in the air');
    for (const g of fauna.warren.members) assert.ok(finite(g.pos), 'glimmer position is finite');
  }
  assert.ok(far > 40, `the herd travels (${far.toFixed(0)} m)`);
  assert.ok(steps > 100, 'feet land');
  assert.equal(heard.size, SONGS.length, 'every species calls by itself');
  // standing still draws the glimmers in
  const near = Math.min(...fauna.warren.members.map((g) => g.pos.distanceTo(viewer)));
  viewer.set(fauna.warren.home.x + 9, 0, fauna.warren.home.y); viewer.y = ground(viewer.x, viewer.z);
  for (let i = 0; i < 600; i++) fauna.update(0.05, i * 0.05, ctx);
  assert.ok(Math.min(...fauna.warren.members.map((g) => g.pos.distanceTo(viewer))) < 4, `glimmers come to a still visitor (from ${near.toFixed(0)} m)`);
  for (const s of SONGS) {
    const at = fauna.spot(s.id, viewer, new THREE.Vector3(0, 0, -1));
    assert.ok(finite(at), `${s.id} can be aimed at`);
  }
}

// --- The Leviathan: comes when called, circles, carries a rider, stays in the sky.
{
  const mesaAt = (x, z) => (Math.hypot(x - 90, z + 90) < 30 ? 40 : ground(x, z));
  let arrived = 0, left = 0;
  const lev = new Leviathan(new THREE.Scene(), { toon, mats: { suitWhite: null, suitVisor: null }, surfaceAt: mesaAt, on: { arrive: () => arrived++, leave: () => left++ } });
  assert.equal(lev.near, false);
  const call = new THREE.Vector3(10, -3, -60);
  assert.equal(lev.summon(call), true);
  let t = 0;
  for (; lev.state === 'come' && t < 120; t += 0.05) lev.roam(0.05);
  assert.equal(lev.state, 'circle', 'she reaches the caller');
  assert.equal(arrived, 1);
  assert.ok(t > 5 && t < 60, `arrival takes ${t.toFixed(0)} s`);
  lev.mount();
  assert.equal(lev.summon(call), false, 'a ridden Leviathan cannot be called');
  const cam = new THREE.PerspectiveCamera();
  const input = { keys: new Set(['ShiftLeft', 'KeyW']), lookDX: 0, lookDY: 0, axis: { x: 0, y: 0 } };
  for (let i = 0; i < 3000; i++) {
    lev.update(0.05, input, cam);
    assert.ok(lev.pos.y > mesaAt(lev.pos.x, lev.pos.z), 'a dive never reaches the rock');
  }
  assert.ok(Math.hypot(lev.pos.x, lev.pos.z + 80) < 900, 'she turns for home at the edge of the plains');
  input.keys = new Set(['Space']);
  for (let i = 0; i < 2000; i++) lev.update(0.05, input, cam);
  assert.ok(lev.pos.y <= CEILING && lev.pos.y > CEILING - 40, 'she climbs to her ceiling and no further');
  assert.ok(finite(cam.position) && cam.position.distanceTo(lev.seat) < 4, 'the rider looks out from the seat');
  assert.ok(lev.seat.distanceTo(lev.pos) < LENGTH, 'the seat is on her back');
  lev.dismount();
  assert.equal(lev.state, 'circle');
  for (let i = 0; i < 4000 && !left; i++) lev.roam(0.05);
  assert.equal(left, 1, 'she leaves after a while');
  lev.reset();
  assert.equal(lev.state, 'far');
}

// --- Rock tops are floors for walkers and not for vehicles.
{
  const ctl = Object.create(Controls.prototype);
  Object.assign(ctl, { surfaces: [], obstacles: [{ x: 0, z: 0, r: 20, mesa: true }], jetAllowed: true, jetFlight: false });
  ctl.mesaTop = (x, z) => (Math.hypot(x, z) < 15 ? 12 : -Infinity);
  ctl.floorAt = () => 0;
  assert.equal(ctl.canStandAt(17, 0, 0), true, 'the foot of the rock can be walked up to');
  ctl.mesaTop = null;
  assert.equal(ctl.canStandAt(17, 0, 0), false, 'without the raster the circle still blocks');
}
console.log('wildlife tests passed');
