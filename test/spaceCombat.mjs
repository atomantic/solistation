// Pure-Node tests for orbital dogfighting (src/spaceCombat.js) and SpaceMiner
// Raider lock-on & pulse cannon sweeps.
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    const root = ${JSON.stringify(new URL('../vendor/three/', import.meta.url).href)};
    if (spec === 'three') return { url: root + 'three.module.min.js', shortCircuit: true };
    return next(spec, ctx);
  }
`));

const THREE = await import('three');
const { buildSpace } = await import('../src/space.js');
const { SpaceCombat, RAIDER_HP, SHIELD_MAX } = await import('../src/spaceCombat.js');
const { SpaceMiner } = await import('../src/spaceMining.js');
const { rng } = await import('../src/util.js');

const scene = new THREE.Scene();
const mats = {
  rock: new THREE.MeshBasicMaterial(),
  mesa: new THREE.MeshBasicMaterial(),
  hull: new THREE.MeshBasicMaterial(),
  hullDark: new THREE.MeshBasicMaterial(),
  rust: new THREE.MeshBasicMaterial(),
  frame: new THREE.MeshBasicMaterial(),
  redLamp: new THREE.MeshBasicMaterial(),
  crystalCyan: new THREE.MeshBasicMaterial(),
};
const space = buildSpace(scene, { mats, rng: rng(9001), floor: 480, ceiling: 1000 });

const bag = {};
const pack = {
  add(item, qty) { bag[item] = (bag[item] || 0) + qty; return qty; },
  built() { return false; },
};
const events = [];
const combat = new SpaceCombat(scene, {
  space,
  mats,
  pack,
  onEvent: (ev, data) => events.push({ ev, data }),
});

assert.equal(combat.raiders.length, 5, '5 orbital Raiders patrol Vespera Shard (3) and Comet Halcyon (2)');
assert.equal(combat.shield, SHIELD_MAX, 'shuttle shield starts at 100%');

const miner = new SpaceMiner(scene, { space, combat, pack });

// Position mock shuttle pointing directly at the first Raider
const r0 = combat.raiders[0];
const shipGroup = new THREE.Group();
shipGroup.position.copy(r0.pos).add(new THREE.Vector3(-90, 0, 0));
shipGroup.updateMatrixWorld(true);
const shuttle = {
  group: shipGroup,
  forward: new THREE.Vector3(1, 0, 0),
  vel: new THREE.Vector3(0, 0, 0),
  rollTimer: 0,
  boostFuel: 0.4,
};

// SpaceMiner locks onto the Raider ahead with lead position
const locked = miner.findTarget(shuttle.group.position, shuttle.forward);
assert.ok(locked && locked.isRaider && locked.raider === r0, 'SpaceMiner prioritizes and locks onto orbital Raider');

// Fire twin cannons and advance simulation until Raider is destroyed
for (let step = 0; step < 30 && r0.alive; step++) {
  shuttle.forward.subVectors(r0.pos, shuttle.group.position).normalize();
  miner.update(0.08, { active: true, firing: true, shuttle });
  combat.update(0.08, { active: true, shuttle });
}
assert.equal(r0.alive, false, 'Pulse cannon destroys locked orbital Raider');
assert.equal(combat.kills, 1, 'Raider kill counter increments');
assert.ok(events.some((e) => e.ev === 'raiderDown'), 'raiderDown event fires');
assert.ok((bag.sungold || 0) >= 12 && (bag.core || 0) >= 1, 'Destroying a Raider yields Sungold and Warden Core salvage');

// Test Raider firing and barrel-roll evade vs normal shield hit
const r1 = combat.raiders[1];
r1.pos.copy(shuttle.group.position).add(new THREE.Vector3(60, 0, 0));
r1.fireCool = 0;
shuttle.rollTimer = 0.4; // mid barrel roll!
combat.update(0.05, { active: true, shuttle });
assert.ok(events.some((e) => e.ev === 'raiderFire'), 'Engaged Raider fires plasma bolt');
for (let i = 0; i < 12; i++) combat.update(0.04, { active: true, shuttle });
assert.ok(events.some((e) => e.ev === 'rollEvade'), 'Barrel roll evades incoming Raider plasma bolt');
assert.ok(shuttle.boostFuel > 0.4, 'Barrel roll evade refills shuttle pulse boost fuel');
assert.equal(combat.shield, SHIELD_MAX, 'Barrel roll evade prevents shield loss');

// Normal hit without barrel roll drains shield, then recharges after delay
shuttle.rollTimer = 0;
r1.pos.copy(shuttle.group.position).add(new THREE.Vector3(55, 0, 0));
r1.fireCool = 0;
combat.update(0.05, { active: true, shuttle });
for (let i = 0; i < 12; i++) combat.update(0.04, { active: true, shuttle });
assert.ok(combat.shield < SHIELD_MAX, 'Un-evaded Raider bolt damages deflector shield');
const damagedShield = combat.shield;
for (let i = 0; i < 50; i++) combat.update(0.1, { active: false });
assert.ok(combat.shield > damagedShield, 'Deflector shield recharges smoothly out of combat');

// Reset restores full squadron and shield
combat.reset();
assert.equal(combat.kills, 0, 'reset clears kills');
assert.equal(combat.shield, SHIELD_MAX, 'reset restores full shield');
assert.ok(combat.raiders.every((r) => r.alive && r.hp === RAIDER_HP), 'reset restores all Raiders to full HP');

console.log('spaceCombat: all orbital dogfight, lock-on, shield & barrel-roll evade tests passed');
