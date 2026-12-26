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
const { Meadow, createFieldUniforms } = await import('../src/flora.js');
const { SerathBiomes } = await import('../src/biomes.js');
const { Leviathan, LENGTH, CEILING } = await import('../src/leviathan.js');
const { Controls } = await import('../src/controls.js');

const toon = { make: (o) => new THREE.MeshBasicMaterial({ color: o.color }) };
const ground = (x, z) => Math.sin(x * 0.03) * 2 + Math.cos(z * 0.04) * 2 - 3;
const finite = (v) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
const triangles = (m) => (m.geometry.index ?? m.geometry.attributes.position).count / 3 * (m.count ?? m.geometry.instanceCount);

// --- Plant culling must preserve the same roots through a wrap or a turn.
{
  const data = new Uint16Array(512 * 512 * 4);
  for (let i = 1; i < data.length; i += 4) data[i] = THREE.DataUtils.toHalfFloat(1);
  const texture = new THREE.DataTexture(data, 512, 512, THREE.RGBAFormat, THREE.HalfFloatType);
  const meadow = new Meadow(new THREE.Scene(), toon, createFieldUniforms({ texture }));
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 2600);
  const tick = () => meadow.update(0.05, { camera, sun: 0.2 });
  const grass = meadow.grass.geometry;
  const submitted = () => grass.attributes.aSeed.array.slice(0, grass.instanceCount * 4);
  const check = () => {
    tick();
    const active = submitted(), roots = new Set();
    for (let i = 0; i < active.length; i += 4) roots.add(active[i] + ',' + active[i + 1]);
    const { radius, seeds } = meadow.patches[0];
    const wrap = (v, eye) => v + Math.round((eye - v) / (radius * 2)) * radius * 2;
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const p = new THREE.Vector3();
    let inView = 0;
    for (let i = 0; i < seeds.length; i += 4) {
      p.set(wrap(seeds[i], camera.position.x), 0, wrap(seeds[i + 1], camera.position.z));
      if (p.distanceTo(camera.position) > radius * 0.93 || !frustum.containsPoint(p)) continue;
      assert.ok(roots.has(seeds[i] + ',' + seeds[i + 1]), 'all visible roots stay planted');
      inView++;
    }
    assert.ok(inView > 2000 && grass.instanceCount < seeds.length / 8, 'under half the grass submitted at eye level');
  };
  camera.position.set(0, 1.6, 0);
  check();
  const initial = submitted(), version = grass.attributes.aSeed.version;
  tick();
  assert.equal(grass.attributes.aSeed.version, version, 'no seed upload at rest');
  camera.rotation.y = Math.PI;
  check();
  camera.position.set(-112.2, 1.6, 58.1);
  camera.rotation.y = 0.85;
  check();
  camera.position.set(0, 1.6, 0);
  camera.rotation.y = 0;
  check();
  assert.deepEqual(submitted(), initial);
  meadow.setAmount(0.25);
  tick();
  assert.ok(grass.instanceCount > 0 && grass.instanceCount < initial.length / 8, 'density setting reduces every patch');
  meadow.setAmount(1);
  camera.position.x = 700;
  tick();
  assert.equal(grass.instanceCount + meadow.stalks.geometry.instanceCount, 0, 'no draws outside the living field');
}

// --- Detail changes affect only rendered geometry. The scanner and the
// animation system retain one set of transforms as the camera pulls back.
{
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 2600);
  const fauna = new Fauna(new THREE.Scene(), { toon, ground, camera, field: { density: () => 1 }, mesas: [] });
  const ctx = { visible: true, viewer: new THREE.Vector3(), speed: 0, facing: 0, night: 0, outdoors: false };
  fauna.update(0.05, 1, ctx);
  const phase = fauna.flock.body.geometry.attributes.aRayPhase;
  const count = (detail) => detail.parts.reduce((sum, p) => sum + triangles(p.mesh), 0);
  for (const detail of fauna.detail) {
    const pos = detail.species.members[0].pos;
    camera.position.copy(pos);
    fauna.update(0, 1, ctx);
    const close = count(detail);
    assert.equal(detail.far, false);
    const transforms = detail.species.body.instanceMatrix.array.slice();
    camera.position.set(0, 350, 0);
    fauna.update(0, 1, ctx);
    assert.ok(count(detail) < close / 2, 'distant wildlife costs less than half as many triangles');
    assert.deepEqual(detail.species.body.instanceMatrix.array, transforms);
    assert.equal(fauna.flock.body.geometry.attributes.aRayPhase, phase, 'wing beats survive switching');
    for (const { mesh } of detail.parts) {
      assert.ok(mesh.frustumCulled, 'dynamic group can be culled');
      for (const m of detail.species.members) assert.ok(mesh.boundingSphere.containsPoint(m.pos));
    }
    camera.position.copy(pos);
    fauna.update(0, 1, ctx);
    assert.equal(count(detail), close, 'full geometry returns on approach');
  }

  const field = { density: (x) => x >= 0 ? 1 : 0 };
  const biomes = new SerathBiomes(new THREE.Scene(), { camera, ground, field, isClear: (x, z) => z < -25 });
  const trees = biomes.group.getObjectByName('Bulb-tree trunks');
  assert.ok(trees.count > 0);
  const root = new THREE.Matrix4();
  for (let i = 0; i < trees.count; i++) {
    trees.getMatrixAt(i, root);
    assert.ok(root.elements[12] >= 0 && root.elements[14] < -25, 'trees respect the meadow mask and obstacle checks');
  }
  const cost = () => biomes.groveParts.reduce((sum, [mesh]) => sum + triangles(mesh), 0);
  camera.position.copy(biomes.groveCenter);
  biomes.update(0, 1);
  const near = cost();
  camera.position.set(0, 1, 0);
  biomes.update(0, 1);
  assert.ok(cost() < near / 3);
  assert.equal(biomes.moths.visible, false);
  biomes.update(0, 0.34);
  assert.ok(biomes.sparks.visible && biomes.sparks.count > 0);
  assert.ok(biomes.sparks.instanceMatrix.array.every(Number.isFinite), 'rupture sparks follow finite flight paths');
  biomes.groundLink = true;
  biomes.update(0, 0.34, true, 0.4);
  assert.equal(biomes.sparks.visible, false, 'reconnecting kills the arc');
  const daytime = new THREE.Matrix4(), dusk = new THREE.Matrix4();
  assert.equal(biomes.moths.visible, true);
  biomes.moths.getMatrixAt(0, daytime);
  biomes.update(0, 1, true, 0.05);
  biomes.moths.getMatrixAt(0, dusk);
  assert.ok(daytime.elements[13] > dusk.elements[13] + 1, 'moths descend to the wreck at dusk');
  biomes.reset();
  biomes.update(0, 1, true, 0.05);
  assert.equal(biomes.moths.visible, false);
}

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
