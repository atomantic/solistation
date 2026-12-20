// Pure-node unit tests for src/codex.js (the Field Survey Codex) and the
// src/circuitMedal.js thresholds it shares. These run without a browser —
// previously the codex logic was only reachable through the headless-Chrome
// playthrough.
import assert from 'node:assert/strict';
import { Codex, CRYSTAL_TYPES, CRYSTAL_HZ, CREW_LOGS, MILESTONES, ZONE_TITLES } from '../src/codex.js';
import { CIRCUIT_MEDALS, circuitMedal } from '../src/circuitMedal.js';

// --- in-memory localStorage shim (restorable) ------------------------------
const _shimData = new Map();
const _localStorage = () => ({
  getItem: (k) => (_shimData.has(k) ? _shimData.get(k) : null),
  setItem: (k, v) => _shimData.set(k, String(v)),
  removeItem: (k) => _shimData.delete(k),
});
// The whole file runs against the shim — the native Node localStorage getter
// warns on every access, and the browser path is covered by the speedrun.
function useStorage() {
  _shimData.clear();
  globalThis.localStorage = _localStorage();
}
function clearStorage() {
  _shimData.clear();
  globalThis.localStorage = _localStorage();
}
process.on('exit', () => clearStorage());

// --- circuit medals (moved out of toys.js) ----------------------------------
{
  assert.equal(CIRCUIT_MEDALS.length, 3, 'three medal tiers');
  assert.deepEqual(
    CIRCUIT_MEDALS.map((m) => m.id),
    ['gold', 'silver', 'bronze'],
    'tiers are tightest-first, gold to bronze',
  );
  assert.equal(circuitMedal(13).id, 'gold', 'gold at the boundary');
  assert.equal(circuitMedal(12.99).id, 'gold');
  assert.equal(circuitMedal(13.01).id, 'silver');
  assert.equal(circuitMedal(19).id, 'silver', 'silver at the boundary');
  assert.equal(circuitMedal(20).id, 'bronze');
  assert.equal(circuitMedal(30).id, 'bronze', 'bronze at the boundary');
  assert.equal(circuitMedal(30.01), null, 'no medal past bronze');
  assert.equal(circuitMedal(NaN), null, 'non-numeric lap is no medal');
  assert.equal(circuitMedal(Infinity), null);
}

// --- data sanity -------------------------------------------------------------
{
  assert.equal(CRYSTAL_HZ.length, CRYSTAL_TYPES.length, 'one hum frequency per species');
  assert.equal(new Set(CRYSTAL_TYPES.map((t) => t.id)).size, CRYSTAL_TYPES.length, 'species ids unique');
  assert.equal(CRYSTAL_TYPES.length, 5, 'five crystal species');
  assert.ok(Object.keys(CREW_LOGS).length >= 4, 'crew logs present');
  assert.ok(Object.keys(MILESTONES).length > 10, 'milestones present');
  assert.ok(Object.keys(ZONE_TITLES).length > 10, 'zones present');
}

// --- codex behavior, persistence off -----------------------------------------
{
  clearStorage();
  const c = new Codex();
  assert.equal(c.summary().zones, 0);

  assert.equal(c.markFlag('podHoloCycled'), true, 'first markFlag returns true');
  assert.equal(c.markFlag('podHoloCycled'), false, 'a flag re-marks as already set');

  // recordOrbGoal: +1 per goal, +3 for golden, best/streak tracking, milestone
  const g1 = c.recordOrbGoal(1, false);
  assert.deepEqual(g1.score, 1);
  assert.equal(g1.isBest, true, 'first goal is the best');
  assert.ok(c.milestones.has('orb'), 'orb milestone logged');
  const g2 = c.recordOrbGoal(3, true);
  assert.deepEqual(g2.score, 4, 'golden goal adds three points');
  assert.equal(g2.golden, true);
  assert.equal(g2.bestStreak, 3, 'streak tracked');
  assert.equal(c.goldenGoals, 1);

  // recordRoverLap: one-time medals, best-sec tracking
  const lapGold = c.recordRoverLap(12.4);
  assert.deepEqual(lapGold.medal?.id, 'gold', 'sub-13s lap is gold');
  assert.equal(lapGold.isNewMedal, true, 'gold medal fires once');
  assert.equal(lapGold.best, 12.4);
  const lapSilver = c.recordRoverLap(17.5);
  assert.deepEqual(lapSilver.medal?.id, 'silver', 'a 17.5s lap is silver');
  assert.equal(lapSilver.isNewMedal, true, 'silver medal fires once');
  assert.equal(lapSilver.isBest, false, 'slower lap is not the best');
  const lapSilverAgain = c.recordRoverLap(16.1);
  assert.equal(lapSilverAgain.isNewMedal, false, 'silver medal does not re-fire');
  assert.equal(lapSilverAgain.isBest, false, '16.1s is slower than the 12.4s best');
  const lapBest = c.recordRoverLap(11.9);
  assert.equal(lapBest.isBest, true, 'a faster lap is the best');
  assert.equal(c.roverBestSec, 11.9, 'best lap is the minimum');
  assert.ok(c.milestones.has('circuit'), 'circuit milestone logged');

  // recordStarCatch: ids increment, 3rd catch lights Skywatcher
  assert.deepEqual(c.recordStarCatch().count, 1);
  assert.deepEqual(c.recordStarCatch().count, 2);
  const third = c.recordStarCatch();
  assert.deepEqual(third.count, 3);
  assert.ok(c.milestones.has('skywatch'), 'skywatch milestone at three catches');
  assert.ok(third.milestone, 'skywatch milestone reported');

  // recordEchoShard: unique, 5th shard lights Echo Hunter
  for (let i = 0; i < 4; i++) assert.deepEqual(c.recordEchoShard(`shard-${i}`).isNew, true);
  assert.deepEqual(c.recordEchoShard('shard-4').isNew, true);
  assert.ok(c.milestones.has('echo'), 'echo milestone at five shards');
  assert.deepEqual(c.recordEchoShard('shard-4').isNew, false, 're-recovering a shard is not new');
  assert.deepEqual(c.recordEchoShard('shard-4').count, 5);

  // recordBellRing: strikes count, 5 distinct species lights Carillon
  assert.equal(c.recordBellRing(0).isNew, true);
  assert.equal(c.recordBellRing(1).isNew, true);
  assert.equal(c.recordBellRing(2).isNew, true);
  assert.equal(c.recordBellRing(3).isNew, true);
  const fifth = c.recordBellRing(4);
  assert.equal(fifth.isNew, true);
  assert.ok(c.milestones.has('carillon'), 'carillon milestone at five species');
  assert.equal(c.bellStrikes, 5);
  assert.equal(c.recordBellRing(4).isNew, false, 're-ringing a species is not new');
  assert.equal(c.bellStrikes, 6, 'every strike counts');

  // visitZone: distinct zones only
  assert.equal(c.visitZone('bay'), true);
  assert.equal(c.visitZone('bay'), false);
  assert.equal(c.visitZone('outdoors'), true);
  assert.equal(c.visitZone(''), false, 'empty zone id ignored');
  assert.equal(c.zones.size, 2);

  // scanCrystal: new-type vs new-cluster semantics
  const sc = c.scanCrystal(100, 0);
  assert.equal(sc.isNewCluster, true);
  assert.equal(sc.isNewType, true);
  const scDup = c.scanCrystal(100, 1);
  assert.equal(scDup.isNewCluster, false, 'already-scanned cluster is not new');
  assert.equal(scDup.isNewType, true, 'a new species type is still new');

  // discoverSpecies: chorus discovery counts as a species discovery
  const d = c.discoverSpecies(4);
  assert.equal(d.isNewType, true);
  const dDup = c.discoverSpecies(4);
  assert.equal(dDup.isNewType, false);

  // unlockLog: unknown id is refused
  assert.equal(c.unlockLog('nope'), null);
  const log = c.unlockLog('cabin1');
  assert.equal(log.entry.id, 'cabin1');
  assert.equal(log.isNew, true);
  assert.equal(c.unlockLog('cabin1').isNew, false, 'log unlock is one-shot');

  // unlockMilestone: one-shot per key, unknown keys refused
  assert.equal(c.unlockMilestone('nope'), false);
  assert.equal(c.unlockMilestone('ridge'), true);
  assert.equal(c.unlockMilestone('ridge'), false);

  // calibrateHullNode: once per id, unlocks hullSurvey at the total
  assert.equal(c.calibrateHullNode('node-1', 'Hull Node 1', 2), true);
  assert.equal(c.calibrateHullNode('node-1', 'Hull Node 1', 2), false);
  assert.equal(c.calibrateHullNode('node-2', 'Hull Node 2', 2), true);
  assert.ok(c.milestones.has('hullSurvey'), 'hullSurvey milestone at the full set');

  // passGate: new-gate notification is one-shot
  assert.equal(c.passGate(0), true);
  assert.equal(c.passGate(0), false);
  assert.equal(c.gates.size, 1);

  // summary: counts and max score
  const s = c.summary();
  assert.equal(s.totalZones, Object.keys(ZONE_TITLES).length);
  assert.equal(s.totalCrystalTypes, CRYSTAL_TYPES.length);
  assert.equal(s.totalLogs, Object.keys(CREW_LOGS).length);
  assert.equal(s.totalMilestones, Object.keys(MILESTONES).length);
  assert.equal(s.totalGates, 6);
  assert.equal(s.maxScore, s.totalZones + s.totalCrystalTypes + s.totalLogs + s.totalMilestones + 6);
  assert.equal(s.zones, 2);
  assert.equal(s.gates, 1);
  assert.ok(s.score >= s.zones + s.milestones + s.gates, 'score at least the logged counts');
}

// --- persistence round-trip --------------------------------------------------
{
  useStorage();
  const c = new Codex();
  c.visitZone('bay');
  c.visitZone('pod');
  c.scanCrystal(100, 0);
  c.recordOrbGoal(2, true);
  c.recordRoverLap(12.4);
  c.recordStarCatch();
  c.recordBellRing(0);
  c.passGate(0);
  c.unlockMilestone('ridge');
  c.unlockLog('cabin1');
  c.calibrateHullNode('node-1', 'Hull Node 1', 5);
  c.discoverSpecies(2);
  c.markFlag('medScanned');
  const snap = {
    zones: [...c.zones],
    crystals: [...c.crystals],
    crystalTypes: [...c.crystalTypes],
    logs: [...c.logs],
    milestones: [...c.milestones],
    gates: [...c.gates],
    hullNodes: [...c.hullNodes],
    orbBest: c.orbBest,
    orbBestStreak: c.orbBestStreak,
    goldenGoals: c.goldenGoals,
    roverBestSec: c.roverBestSec,
    circuitMedals: [...c.circuitMedals],
    echoShards: [...c.echoShards],
    starCatches: [...c.starCatches],
    resonance: [...c.resonance],
    bellStrikes: c.bellStrikes,
    synthCalibrated: c.synthCalibrated,
    finaleCompleted: c.finaleCompleted,
    podHoloCycled: c.podHoloCycled,
    medScanned: c.medScanned,
    hydroMisted: c.hydroMisted,
    lastCrystal: c.lastCrystal,
  };
  assert.ok(_shimData.size > 0, 'codex persisted to storage');
  const reloaded = new Codex();
  assert.deepEqual([...reloaded.zones].sort(), [...snap.zones].sort());
  assert.deepEqual([...reloaded.crystals].sort(), [...snap.crystals].sort());
  assert.deepEqual([...reloaded.crystalTypes].sort(), [...snap.crystalTypes].sort());
  assert.deepEqual([...reloaded.logs].sort(), [...snap.logs].sort());
  assert.deepEqual([...reloaded.milestones].sort(), [...snap.milestones].sort());
  assert.deepEqual([...reloaded.gates].sort(), [...snap.gates].sort());
  assert.deepEqual([...reloaded.hullNodes].sort(), [...snap.hullNodes].sort());
  assert.equal(reloaded.orbBest, snap.orbBest);
  assert.equal(reloaded.orbBestStreak, snap.orbBestStreak);
  assert.equal(reloaded.goldenGoals, snap.goldenGoals);
  assert.equal(reloaded.roverBestSec, snap.roverBestSec);
  assert.deepEqual([...reloaded.circuitMedals].sort(), [...snap.circuitMedals].sort());
  assert.deepEqual([...reloaded.echoShards].sort(), [...snap.echoShards].sort());
  assert.deepEqual([...reloaded.starCatches].sort(), [...snap.starCatches].sort());
  assert.deepEqual([...reloaded.resonance].sort(), [...snap.resonance].sort());
  assert.equal(reloaded.bellStrikes, snap.bellStrikes);
  assert.equal(reloaded.synthCalibrated, snap.synthCalibrated);
  assert.equal(reloaded.finaleCompleted, snap.finaleCompleted);
  assert.equal(reloaded.medScanned, snap.medScanned);
  assert.equal(reloaded.podHoloCycled, snap.podHoloCycled);
  assert.equal(reloaded.hydroMisted, snap.hydroMisted);
  assert.deepEqual(reloaded.lastCrystal?.id, snap.lastCrystal?.id);
  assert.equal(reloaded.lastCrystal?.name, snap.lastCrystal?.name);

  // reset() clears memory and storage
  reloaded.reset();
  assert.equal(reloaded.zones.size, 0);
  assert.equal(reloaded.medScanned, false);
  const afterReset = new Codex();
  assert.equal(afterReset.zones.size, 0, 'reset persisted');
  clearStorage();
}

// --- non-persistent mode leaves stored progress untouched --------------------
{
  useStorage();
  const saved = new Codex();
  saved.visitZone('bay');
  const stored = localStorage.getItem('solistation-codex-v1');
  assert.ok(stored, 'baseline save written');
  const mem = new Codex({ persist: false });
  mem.visitZone('hallway');
  mem.unlockMilestone('x');
  assert.ok(mem.zones.has('hallway'), 'in-memory change applied');
  assert.equal(localStorage.getItem('solistation-codex-v1'), stored, 'no write when persist is false');
  mem.reset();
  assert.equal(mem.zones.size, 0, 'in-memory reset applied');
  assert.equal(localStorage.getItem('solistation-codex-v1'), stored, 'no removal when persist is false');
  mem.persist = true;
  mem.reset();
  assert.equal(localStorage.getItem('solistation-codex-v1'), null, 'persist true removes the key');
  clearStorage();
}

// Legacy save migration + rounding boundary for Rover Circuit medals (#216).
{
  clearStorage();
  localStorage.setItem('solistation-codex-v1', JSON.stringify({ roverBestSec: 12.4, milestones: ['circuit'] }));
  const legacy = new Codex();
  assert.ok(legacy.circuitMedals.has('gold'), 'legacy roverBestSec backfills its medal');
  clearStorage();
  const r = new Codex({ persist: false });
  const lap = r.recordRoverLap(13.004);
  assert.equal(r.roverBestSec, 13, 'best stored rounded');
  assert.equal(lap.medal.id, 'gold', 'medal judged on rounded time');
  assert.ok(r.circuitMedals.has('gold'));
}

// --- corrupted persisted payloads fall back to defaults ----------------------
{
  const reload = (raw) => {
    _shimData.clear();
    if (raw !== undefined) _shimData.set('solistation-codex-v1', raw);
    return new Codex();
  };
  const fresh = new Codex({ persist: false });
  for (const raw of ['null', '5', '"x"', '[]', 'true', '{not json']) {
    const c = reload(raw);
    assert.equal(c.lastCrystal, null, `payload ${raw} leaves no specimen`);
    assert.equal(c.roverBestSec, fresh.roverBestSec, `payload ${raw} keeps default lap`);
  }
  for (const bad of ['"Serath"', '42', '[1,2]', '{"name":"X"}', '{"band":"412 Hz"}', '{"name":3,"band":"x"}', 'null']) {
    const c = reload(`{"lastCrystal":${bad}}`);
    assert.equal(c.lastCrystal, null, `lastCrystal ${bad} rejected`);
  }
  const specimen = { id: 'serath', name: 'Serath Lilac Quartz', band: '412 Hz · Piezo-Violet' };
  assert.deepEqual(reload(JSON.stringify({ lastCrystal: specimen })).lastCrystal, specimen, 'valid specimen kept');
  // Raw JSON: 1e309 parses to Infinity (JSON.stringify would emit null instead).
  const bad = reload('{"orbBest":-4,"orbBestStreak":1e309,"goldenGoals":"3","bellStrikes":1.5,"roverBestSec":0}');
  assert.equal(bad.orbBest, 0, 'negative best rejected');
  assert.equal(bad.orbBestStreak, 0, 'infinite streak rejected');
  assert.equal(bad.goldenGoals, 0, 'string count rejected');
  assert.equal(bad.bellStrikes, 0, 'fractional strike count rejected');
  assert.equal(bad.roverBestSec, null, 'zero lap rejected');
  const ok = reload(JSON.stringify({ orbBest: 7, orbBestStreak: 2, goldenGoals: 0, bellStrikes: 5, roverBestSec: 12.5 }));
  assert.equal(ok.orbBest, 7);
  assert.equal(ok.orbBestStreak, 2);
  assert.equal(ok.goldenGoals, 0, 'zero counter accepted');
  assert.equal(ok.bellStrikes, 5);
  assert.equal(ok.roverBestSec, 12.5);
  clearStorage();
}

console.log('codex OK');
