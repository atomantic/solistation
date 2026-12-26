// Exercise encounters on the simulation clock with no renderer or DOM.
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    if (spec === 'three') return { url: ${JSON.stringify(new URL('../vendor/three/three.module.min.js', import.meta.url).href)}, shortCircuit: true };
    return next(spec, ctx);
  }
`));

const THREE = await import('three');
const { Wardens } = await import('../src/wardens.js');

function patrol(boss = false, surfaceAt = () => 0) {
  const events = { hits: [], shots: [], phases: [], waves: [], cleared: [], warnings: [] };
  const wardens = new Wardens(new THREE.Scene(), {
    mats: { shipHullDark: new THREE.MeshBasicMaterial(), rust: new THREE.MeshBasicMaterial() },
    surfaceAt,
    on: {
      hit: (n) => events.hits.push(n),
      shot: (at) => events.shots.push(at.clone()),
      phase: (w, phase) => events.phases.push(phase),
      nova: (at) => events.waves.push(at.clone()),
      cleared: (site) => events.cleared.push(site.id),
      warn: (site) => events.warnings.push(site.id),
    },
  });
  const site = wardens.sites.find((s) => s.boss === boss);
  const target = site.home.clone();
  target.x += 12;
  const team = wardens.members.filter((w) => w.site === site);
  // Isolate just the attack being exercised without changing the other patrols.
  for (const w of team) w.wait = 100;
  let t = 0;
  const tick = (n = 1, dt = 0.05, exposed = true) => {
    for (let i = 0; i < n; i++) {
      t += dt;
      wardens.update(dt, t, { visible: true, exposed, target });
    }
  };
  return { wardens, site, team, target, tick, ...events };
}

{
  const { wardens, site, team, target, tick, shots, hits, warnings, cleared } = patrol();
  tick(80);
  assert.deepEqual(warnings, [site.id]);
  assert.equal(wardens.fighting, false);
  assert.deepEqual(shots, []);
  assert.equal(new Set(team.map((w) => w.name)).size, 3);
  const [anchor] = team;
  wardens.provoke(site.id);
  anchor.wait = 1;
  tick();
  assert.ok(anchor.locked && anchor.field.outer.mesh.visible);
  const lock = anchor.aim.clone();
  assert.ok(wardens.telegraph.count > 0);
  tick(8, 0, false);
  assert.equal(anchor.wait, 0.95, 'pausing never breaks a lock');
  target.z += 4;
  tick(20);
  assert.deepEqual(shots, [lock], 'ground column strikes its marked location');
  assert.deepEqual(hits, [], 'one sidestep escapes the column');

  anchor.wait = 0.95;
  tick();
  wardens.damage(anchor, 10, { crit: true });
  tick(20);
  assert.equal(shots.length, 1, 'critical interrupt cancelled the cast');
  assert.ok(!anchor.field.outer.mesh.visible);
  tick(24);
  assert.deepEqual(hits, [18], 'standing inside the next marked column takes damage once');
  for (const w of team) wardens.damage(w, w.maxHp);
  tick();
  assert.deepEqual(cleared, [site.id]);
  assert.ok(!anchor.field.outer.mesh.visible && wardens.telegraph.count === 0);
  const color = new THREE.Color();
  for (const w of team) {
    wardens.dial.getColorAt(wardens.members.indexOf(w), color);
    assert.equal(color.getHex(), 0x7fffe0, 'cleared segments match the mint vault lamps at rest');
  }
}

{
  const { wardens, site, team: [anchor, talon, lancer], tick } = patrol();
  wardens.provoke(site.id);
  talon.wait = 0.2;
  tick();
  assert.equal(wardens.telegraph.count, 2, 'each dart gets its own lock line');
  tick(4);
  assert.equal(wardens.boltMesh.count, 2);
  assert.ok(talon.vel.length() > 5, 'the Talon uses recoil to leap away');
  const origin = new THREE.Vector3(0, 1, 0), ray = new THREE.Vector3(0, 0, -1);
  anchor.pos.set(0, 1, -5);
  lancer.pos.set(0, 1, -12);
  assert.equal(wardens.hit(origin, ray, 30).warden, anchor);
  assert.equal(wardens.hit(origin, ray, 30, 0, anchor).warden, lancer, 'piercing rounds can select the next hull');
}

for (const dodge of [true, false]) {
  const { wardens, site, team, target, tick, hits } = patrol();
  wardens.provoke(site.id);
  const lancer = team[2];
  lancer.wait = 0.65;
  tick();
  assert.ok(lancer.locked);
  if (dodge) target.z += 5;
  tick(14, 0.1);
  assert.deepEqual(hits, dodge ? [] : [23], 'Lancer bolt respects the lock and sweeps the suit between frames');
}

{
  // A low ridge occludes the target and delays the charge until sight returns.
  let wall = true;
  const { wardens, site, team, tick, shots } = patrol(false, (x) => wall && x > 132 && x < 134 ? 15 : 0);
  wardens.provoke(site.id);
  team[0].wait = 0.05;
  tick();
  assert.deepEqual(shots, []);
  assert.equal(team[0].charge, 0);
  wall = false;
  tick(32);
  assert.equal(shots.length, 1);
}

for (const jump of [true, false]) {
  const { wardens, site, team: [boss], target, tick, hits, phases, waves } = patrol(true);
  wardens.damage(boss, boss.maxHp * 0.4);
  assert.equal(boss.phase, 2);
  boss.wait = 0.48;
  tick();
  assert.equal(wardens.telegraph.count, 4, 'forked salvo reserves a centre gap');
  tick(10);
  assert.equal(wardens.boltMesh.count, 4);
  assert.equal(boss.spread.length, 3, 'next salvo covers the centre');
  wardens.damage(boss, boss.maxHp * 0.3);
  assert.equal(boss.phase, 3);
  assert.deepEqual(phases, [2, 3]);
  assert.equal(waves.length, 1);
  assert.equal(waves[0].x, boss.pos.x);
  assert.equal(waves[0].z, boss.pos.z);
  assert.ok(waves[0].distanceTo(target) > 1, 'wave originates beneath the Overlord');
  const arrival = 0.48 + waves[0].distanceTo(target) / 15;
  tick(1, arrival - 0.08);
  assert.ok(!hits.includes(20), 'the warning and lead-up do no damage');
  if (jump) target.y += 0.5;
  tick(3);
  assert.equal(hits.filter((n) => n === 20).length, jump ? 0 : 1, 'jump clears the advancing rim');
  target.y = 0;
  tick(5);
  assert.equal(hits.filter((n) => n === 20).length, jump ? 0 : 1, 'the interior is safe');
  wardens.damage(boss, boss.maxHp);
  assert.ok(!wardens.nova.active && !wardens.nova.ring.mesh.visible, 'defeat cancels a live nova');
  wardens.reset();
  assert.ok(wardens.pristine);
  assert.equal(boss.phase, 1);
  assert.ok(!boss.locked && !wardens.telegraph.count && !wardens.boltMesh.count);
}

{
  let cliff = Infinity;
  const { wardens, team: [boss], target, tick, hits } = patrol(true, (x) => x > cliff ? 15 : 0);
  cliff = (boss.pos.x + target.x) / 2;
  target.y = 15;
  wardens.damage(boss, boss.maxHp * 0.8);
  tick(17);
  assert.ok(!hits.length, 'a mesa summit is safe from a wave below');
  const vertices = wardens.nova.ring.mesh.geometry.attributes.position;
  for (let i = 0; i < vertices.count; i++) assert.ok(vertices.getY(i) < 2, 'wave stays at ground level');
  wardens.update(0, 1, { visible: false, exposed: false, target });
  assert.ok(!wardens.fighting && !wardens.nova.active, 'leaving for orbit cancels attacks');
}
console.log('sentries: sentry tactics, attack locks, interrupts, piercing, vault dials, Sovereign phases and nova timing passed');
