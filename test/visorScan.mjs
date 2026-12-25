// Pure-Node unit tests for No Man's Sky Analysis Visor Biometric Scanner & Serath Biomes.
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
const { VisorScanner, BIO_SPECIES, BIO_TOTAL } = await import('../src/visorScan.js');
const { SerathBiomes, BIOME_SITES } = await import('../src/biomes.js');

assert.ok(BIO_TOTAL >= 9, 'At least 9 distinct scannable species, constructs & biome wonders');

const scene = new THREE.Scene();
const biomes = new SerathBiomes(scene, { ground: () => -2.5 });
assert.ok(biomes.scanTargets.length >= 5, 'Biomes register Fungal Grove, KSS Albatross wreck & First Choir arches as scan targets');
assert.ok(biomes.obstacles.length > 10, 'Biomes register collision obstacles');
assert.equal(biomes.claimWreckSalvage(), true, 'KSS Albatross salvage pod claims once');
assert.equal(biomes.claimWreckSalvage(), false, 'KSS Albatross salvage pod deduplicates');
biomes.update(0.05, 1.5, true);

const bag = {};
const pack = { add: (it, q) => { bag[it] = (bag[it] || 0) + q; return q; } };
let completed = null;
const scanner = new VisorScanner({ pack, onComplete: (d) => { completed = d; } });

// Aim straight at the Bioluminescent Fungal Grove
const fungalTarget = biomes.scanTargets.find((t) => t.id === 'fungal');
const origin = fungalTarget.pos.clone().add(new THREE.Vector3(0, 0, 24));
const dir = new THREE.Vector3(0, 0, -1);

const mid = scanner.update(0.5, { active: true, origin, dir, biomes });
assert.ok(mid && mid.id === 'fungal' && mid.progress > 0.3 && mid.progress < 0.7, 'VisorScanner locks onto biome target and advances progress');
assert.equal(completed, null, 'Not yet complete mid-scan');

const done = scanner.update(0.8, { active: true, origin, dir, biomes });
assert.ok(done && done.scanned && done.progress === 1, 'VisorScanner completes scan at 100%');
assert.ok(completed && completed.id === 'fungal' && completed.count === 1, 'onComplete fires with discovery count');
assert.equal(bag.beryl, BIO_SPECIES.fungal.reward.beryl, 'Discovery resource reward deposited into pack');

// Already-scanned species reports scanned immediately without re-awarding
completed = null;
const repeat = scanner.update(0.5, { active: true, origin, dir, biomes });
assert.equal(repeat.scanned, true, 'Repeat visor look recognizes already-scanned discovery');
assert.equal(completed, null, 'Already-scanned species does not duplicate reward');

console.log('visorScan & biomes: Analysis Visor biometric scanning, rewards, Fungal Grove, Wreck & Choir Arches passed');
