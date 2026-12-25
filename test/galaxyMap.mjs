// Pure-Node unit tests for the 3D Universe / Galaxy Map & Serath System Orrery (src/galaxyMap.js).
import assert from 'node:assert/strict';
import {
  GalaxyMap, STAR_SYSTEMS, SYSTEM_BODIES, GALAXY_FILTERS,
  SYSTEM_BY_ID, BODY_BY_ID,
} from '../src/galaxyMap.js';

assert.ok(STAR_SYSTEMS.length >= 14, '14 charted First Choir star systems');
assert.ok(SYSTEM_BODIES.length >= 6, '6 orbital destinations in Serath system');
assert.ok(SYSTEM_BY_ID['solis-iv'] && BODY_BY_ID['prism-belt']);

const selections = [];
const map = new GalaxyMap(null, { onSelect: (s) => selections.push(s) });

assert.equal(map.view, 'system');
assert.equal(map.currentSystemId, 'solis-iv');
assert.equal(map.getSelected().item.id, 'prism-belt');

// Cycle orbital bodies cleanly
map.cycleSelection(1);
assert.equal(map.getSelected().item.id, 'relay-r4');
assert.ok(selections.length >= 1);

// Switch to 3D Galaxy view & test NMS filters
map.setView('galaxy');
assert.equal(map.view, 'galaxy');
assert.equal(map.getSelected().item.id, 'vespera-prime');

map.setFilter('choir');
const choirStars = STAR_SYSTEMS.filter((s) => map.matchesFilter(s));
assert.ok(choirStars.length >= 5 && choirStars.every((s) => s.choirPath), 'Choir Path filter isolates golden hyperlane stars');

map.setFilter('peaceful');
assert.ok(STAR_SYSTEMS.filter((s) => map.matchesFilter(s)).every((s) => s.conflictTier === 1), 'Peaceful filter isolates low-conflict stars');

map.setFilter('all');
assert.equal(map.select('galactic-core'), true);
assert.equal(map.getSelected().item.name, 'Galactic Core Relay');
assert.equal(map.select('no-such-star'), false);

// Every hyperlane link points to a valid star system
for (const s of STAR_SYSTEMS) {
  for (const l of s.links) assert.ok(SYSTEM_BY_ID[l], `valid hyperlane ${s.id} -> ${l}`);
}
assert.deepEqual(GALAXY_FILTERS, ['all', 'choir', 'economy', 'peaceful']);

console.log('galaxyMap: 3D system orrery, 14-star galaxy cluster, filters & selection passed');
