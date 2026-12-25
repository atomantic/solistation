// Pure-node unit tests for Step 3 frontier wonders (Prism Thermal Geysers,
// Obsidian Monolith) and the Vespera Shard orbital moonlet.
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
const { FrontierWonders, GEYSER_SITES, MONOLITH_SITE, FRONTIER_EXCLUSIONS } = await import('../src/geysers.js');
const { buildSpace } = await import('../src/space.js');
const { TrophyPedestal, TROPHY_SPECS } = await import('../src/trophies.js');
const { rng } = await import('../src/util.js');

const mat = () => new THREE.MeshBasicMaterial();
const mats = {
  rock: mat(), mesa: mat(), dark: mat(), shipHullDark: mat(), hullDark: mat(),
  frame: mat(), screenBody: mat(), redLamp: mat(), crystal: mat(), crystalCyan: mat(),
};

// 1. Prism Thermal Geysers launch the Exo-Suit skyward and recharge jetpack + dash
{
  const scene = new THREE.Scene();
  const fw = new FrontierWonders(scene, { mats, ground: () => 0 });
  assert.equal(fw.geysers.length, GEYSER_SITES.length);
  assert.equal(FRONTIER_EXCLUSIONS.length, GEYSER_SITES.length + 2);
  assert.equal(fw.obstacles.length, 8, 'monolith dais + observatory pedestal & 6 dome ribs');
  assert.ok(fw.obstacles.every((o) => Number.isFinite(o.y0) && Number.isFinite(o.y1)));

  const g0 = GEYSER_SITES[0];
  const controls = {
    mode: 'walk', exoAllowed: true, grounded: true, sliding: true, slamming: false,
    pos: new THREE.Vector3(g0.x, 0.2, g0.z),
    vy: 0, jetPower: 1, jetFlight: false, jetArm: 0.2, jetFuel: 0.1,
    dashCharges: 0, dashMax: 2, fovKick: 0,
  };
  const launches = [];
  fw.update(0.016, 1.0, { visible: true, controls, onLaunch: (g) => launches.push(g.id) });
  assert.deepEqual(launches, [g0.id], 'stepping onto a Prism Geyser triggers updraft launch');
  assert.ok(controls.vy >= 19, `updraft launches vertically (${controls.vy})`);
  assert.equal(controls.grounded, false);
  assert.equal(controls.sliding, false);
  assert.equal(controls.jetFuel, 1, 'updraft refills jetpack tank');
  assert.equal(controls.dashCharges, 2, 'updraft restores exo-dash charges');

  // Cooldown prevents double-firing on the very next frame
  fw.update(0.016, 1.016, { visible: true, controls, onLaunch: (g) => launches.push(g.id) });
  assert.equal(launches.length, 1, 'launch cooldown prevents immediate re-trigger');

  // Obsidian Monolith awakening & reset
  assert.equal(fw.awakened, false);
  assert.equal(fw.awaken(), true, 'first awaken returns true');
  assert.equal(fw.awakened, true);
  assert.equal(fw.awaken(), false, 'subsequent awaken returns false');
  fw.update(0.2, 2.0, { visible: true });
  assert.equal(fw.waveRing.visible, true);
  fw.reset();
  assert.equal(fw.awakened, false);
  assert.equal(fw.waveRing.visible, false);

  // Sunken Observatory Astrolabe
  assert.equal(fw.observatoryAwake, false);
  assert.equal(fw.awakenObservatory(), true, 'first observatory sync returns true');
  assert.equal(fw.observatoryAwake, true);
  assert.equal(fw.awakenObservatory(), false);
  fw.reset();
  assert.equal(fw.observatoryAwake, false);
}

// 2. Vespera Shard orbital moonlet & Cryo-Comet Halcyon in buildSpace()
{
  const scene = new THREE.Scene();
  const space = buildSpace(scene, { mats, rng: rng(77) });
  assert.ok(space.vespera, 'Vespera Shard moonlet constructed');
  assert.ok(space.halcyon, 'Cryo-Comet Halcyon constructed');
  assert.equal(space.vespera.synced, false);
  assert.equal(space.halcyon.synced, false);
  assert.ok(space.vespera.beaconPos.y > space.vespera.pos.y + 40, 'beacon crowns the north pole');
  assert.ok(space.vespera.group.userData.isRelay && space.vespera.group.userData.isMoonlet, 'moonlet is indestructible');
  assert.ok(space.halcyon.group.userData.isRelay && space.halcyon.group.userData.isComet, 'comet is indestructible');
  space.vespera.setSynced(true);
  space.halcyon.setSynced(true);
  assert.equal(space.vespera.synced, true);
  assert.equal(space.halcyon.synced, true);
  space.vespera.update(0.05, 3.0);
  space.halcyon.update(0.05, 3.0);
  space.resetAsteroids();
  assert.equal(space.vespera.synced, false, 'resetAsteroids resets Vespera sync state');
  assert.equal(space.halcyon.synced, false, 'resetAsteroids resets Halcyon sync state');
}

// 3. Kestrel Bay Expedition Trophy & Relic Pedestal
{
  const scene = new THREE.Scene();
  const pedestal = new TrophyPedestal(scene, { mats });
  assert.equal(pedestal.slots.length, TROPHY_SPECS.length, 'pedestal builds a socket for every relic spec');
  const mockCodex = { milestones: new Set(), finaleCompleted: false };
  assert.equal(pedestal.sync(mockCodex), 0, 'fresh codex has 0 relics lit');
  mockCodex.milestones.add('vespera');
  mockCodex.milestones.add('acePilot');
  mockCodex.finaleCompleted = true;
  assert.equal(pedestal.sync(mockCodex), 3, 'sync illuminates matching relics');
  pedestal.update(0.05, 4.0, true);
  assert.ok(pedestal.summary().includes('3/6 Relics lit'), 'summary lists lit relic count');
}

console.log('frontier: geysers, obsidian monolith, Vespera Shard & Trophy Pedestal tests passed');
