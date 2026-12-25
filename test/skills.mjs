// Pure-node unit tests for Character Development & 3-Branch Exo-Suit Skill Tree (src/skills.js).
import assert from 'node:assert/strict';
import { Codex } from '../src/codex.js';
import {
  SKILLS, SKILL_BRANCHES, computePilotProgress, skillState,
  unlockSkill, respecSkills, computeSkillMods,
} from '../src/skills.js';

const codex = new Codex({ persist: false });

assert.equal(SKILL_BRANCHES.length, 3, '3 distinct evolution branches');
assert.equal(SKILLS.length, 12, '12 total unlockable skills (4 tiers per branch)');

// Fresh pilot starts at Level 1 with 1 starter Skill Point
let prog = computePilotProgress(codex);
assert.equal(prog.level, 1);
assert.equal(prog.availablePoints, 1, 'starts with 1 starter skill point');
assert.equal(skillState(codex, 'van_plating'), 'available', 'tier 1 skill is unlockable immediately');
assert.equal(skillState(codex, 'van_bolts'), 'locked', 'tier 2 skill requires tier 1');

// Unlock Tier 1 Vanguard skill
assert.equal(unlockSkill(codex, 'van_bolts'), false, 'cannot unlock tier 2 before tier 1');
assert.equal(unlockSkill(codex, 'van_plating'), true, 'unlocks tier 1 skill');
assert.equal(skillState(codex, 'van_plating'), 'unlocked');
assert.equal(skillState(codex, 'van_bolts'), 'need-sp', 'tier 2 awaits next skill point');

let mods = computeSkillMods(codex);
assert.equal(mods.shieldBonus, 35, 'Capacitor Plating adds +35 shield');
assert.equal(mods.blasterDmgMul, 1, 'Overclocked Bolts inactive until unlocked');

// Gaining expedition mastery levels up pilot and grants more Skill Points
codex.recordBioScan('strider');
codex.recordBioScan('skyray');
codex.recordBioScan('fungal');
codex.recordBioScan('freighter');
codex.markFlag('wreckSalvaged');
prog = computePilotProgress(codex);
assert.ok(prog.level >= 2, `pilot leveled up from discoveries (level=${prog.level}, xp=${prog.xp})`);
assert.ok(prog.availablePoints >= 1, 'new level grants skill points');

assert.equal(unlockSkill(codex, 'van_bolts'), true, 'unlocks tier 2 once SP earned');
mods = computeSkillMods(codex);
assert.equal(mods.blasterDmgMul, 1.3, 'Overclocked Bolts boosts blaster damage');

// Respec refunds all spent skill points cleanly
assert.equal(respecSkills(codex), true, 'respec refunds spent points');
assert.equal(codex.skills.size, 0);
assert.equal(computeSkillMods(codex).shieldBonus, 0);
assert.equal(computePilotProgress(codex).availablePoints, computePilotProgress(codex).totalPoints);

console.log('skills: 3-branch skill tree, XP leveling, modifiers & respec passed');
