// Salvage and equip a frame, then exercise its actual swept projectiles,
// model sockets, cap triggers and the same pad assist used in a browser.
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    const root = ${JSON.stringify(new URL('../vendor/three/', import.meta.url).href)};
    if (spec === 'three') return { url: root + 'three.module.min.js', shortCircuit: true };
    return next(spec, ctx);
  }
`));
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k),
};
globalThis.matchMedia ??= () => ({ matches: false });

const THREE = await import('three');
const { Codex } = await import('../src/codex.js');
const { Pack } = await import('../src/inventory.js');
const { Gear } = await import('../src/gear.js');
const { Wardens, eyePos } = await import('../src/wardens.js');
const { Deposits } = await import('../src/deposits.js');
const { FRAMES, equipFrame, equippedFrame, frameUnlocked, frameStats, readArmory, recoverFrame } = await import('../src/armory.js');

{
  const codex = new Codex(), pack = new Pack(codex);
  assert.deepEqual(codex.armory, readArmory());
  assert.deepEqual(readArmory({ equipped: 'unknown', finds: 'ibis' }), readArmory());
  assert.deepEqual(readArmory({ finds: ['twice', 'ibis', 'ibis', 'afterglow'] }).finds, ['ibis']);
  assert.equal(equipFrame(pack, 'finch'), false);
  assert.equal(recoverFrame(codex, false).id, 'ibis', 'can recover a frame with the rover');
  assert.equal(recoverFrame(codex, false), null, 'one copy per expedition');
  assert.equal(equipFrame(pack, 'ibis'), false, 'still needs its grip');
  pack.grant('blaster');
  assert.equal(equipFrame(pack, 'ibis'), true);
  assert.equal(equippedFrame(new Codex()).id, 'ibis');
  assert.equal(equipFrame(pack, 'shrike'), false);
  assert.equal(equipFrame(pack, 'afterglow'), false);
  codex.unlockMilestone('overlord');
  assert.equal(frameUnlocked(codex, 'shrike'), true, 'old trophies count');
  assert.equal(equipFrame(pack, 'shrike'), true);
  const stale = new Pack(new Codex());
  codex.reset();
  assert.equal(equipFrame(stale, 'finch'), false, 'cannot resurrect the old loadout in another tab');
  assert.deepEqual(new Codex().armory, readArmory());
}

const mats = {};
for (const key of ['shipHullDark', 'rust', 'suitWhite', 'screenBody', 'dark', 'shipTeal', 'hullDark', 'crystalCyan', 'hull', 'wall2', 'frame', 'sungold', 'rock']) {
  mats[key] = new THREE.MeshBasicMaterial();
}
const scene = new THREE.Scene(), ground = () => 0;
const outside = { crystals: [], boulders: [], blockers: [], mesaTop: () => undefined };
const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 300);
camera.position.set(0, 4, 0);
const controls = { pos: new THREE.Vector3(0, 2, 0), tether: null, trigger: false };
const codex = new Codex({ persist: false }), pack = new Pack(codex);
const gains = [], haptics = [];
const deposits = new Deposits(scene, { mats, outside, ground });
const wardens = new Wardens(scene, { mats, surfaceAt: ground, on: { down: (w) => gear.wardenDown(w) } });
const gear = new Gear(scene, {
  pack, camera, controls, outside, ground, mats, deposits, wardens,
  hud: { frameGain: (f) => gains.push(f.id), refresh() {}, gain() {}, hitMark() {}, update() {}, hurt() {} },
  sound: { play() {} }, flash() {},
  on: { haptic: (...args) => haptics.push(args), opened() {}, milestone: (id) => codex.unlockMilestone(id) },
});
const lidIndex = gear.caches.findIndex((c) => c.gear === 'blaster');
const closed = new THREE.Matrix4(), raised = new THREE.Matrix4();
gear.lids.getMatrixAt(lidIndex, closed);
assert.equal(gear.openCache('blaster'), true);
gear._drawCaches(0.55);
gear.lids.children[0].getMatrixAt(lidIndex, raised);
assert.ok(!closed.equals(raised), 'the Kestrel lid print moves with the hinged cap');
gear.lids.getMatrixAt(lidIndex, closed);
assert.ok(closed.equals(raised));
assert.deepEqual(gains, ['rook', 'finch']);
assert.equal(gear.openCache('blaster'), false);
assert.equal(pack.count('ferrite'), 20, 'cache contents deposited exactly once');
const [a, b, c] = wardens.members;
const resetRange = (d = 8) => {
  for (const w of [a, b, c]) {
    w.hp = 500;
    w.dead = 0;
    w.charge = w.primed = 0;
    w.yaw = Math.PI;
  }
  a.pos.set(0, 4, -d);
  b.pos.set(10, 4, -d);
  c.pos.set(16, 4, -d);
  gear._cool = gear.heat = 0;
  gear.jammed = false;
  gear._dir.set(0, 0, -1);
  gear._tip.copy(camera.position);
  for (const bolt of gear.bolts) bolt.life = 0;
};
const fire = () => {
  gear._cool = 0;
  assert.equal(gear._shoot(), true);
  assert.equal(gear.bolts.filter((bolt) => bolt.life > 0).length, gear.frame.pellets);
};
const fly = () => { for (let i = 0; i < 90; i++) gear._stepBolts(1 / 60); };

resetRange();
a.hp = 10;
fire();
fly();
assert.ok(a.dead && gains.includes('ibis'));
const boss = wardens.members.find((w) => w.boss);
wardens.damage(boss, boss.hp);
assert.equal(gains.at(-1), 'shrike');
codex.dispatches.add('last-light');

for (const frame of FRAMES) {
  resetRange();
  equipFrame(pack, frame.id);
  assert.equal(gear.frame, frame);
  assert.equal(gear.tool, 'blaster');
  const stats = frameStats(codex, frame.id);
  fire();
  fly();
  assert.equal(500 - a.hp, stats.damage * frame.pellets, frame.name + ' card damage equals contact damage');
  assert.ok(Math.abs(gear.heat - frame.heat) < 1e-6);
  gear._draw = 1;
  gear.update(1 / 60, 1, { allowed: true, visible: true, assist: true });
  const model = gear.models.blaster;
  assert.ok(model.visible && model.parent === gear.hand);
  assert.ok(gear._tip.distanceTo(model.userData.flare.getWorldPosition(new THREE.Vector3())) < 1e-6);
  model.traverse((m) => {
    if (m.geometry) assert.ok(m.geometry.attributes.position.array.every(Number.isFinite));
  });
}
assert.equal(gear.frameModels.size, FRAMES.length);
assert.ok(haptics.length > 0);
controls.adsZoom = 1;
gear._placeHand(0, true);
assert.ok(Math.abs(gear.hand.position.x) < 1e-6, 'full ADS brings the sight to center');
controls.adsZoom = 0;

resetRange(30);
equipFrame(pack, 'finch');
fire();
fly();
assert.equal(500 - a.hp, 8, 'only center pellet hits at distance');
resetRange(4);
a.yaw = 0;
gear.shield = 10;
codex.upgrades.add('capacitor');
fire();
fly();
assert.equal(gear.shield, 28, 'all pellets together discharge the capacitor once');
codex.upgrades.delete('capacitor');

resetRange(4);
b.pos.set(0, 4, -7);
c.pos.set(0, 4, -9);
equipFrame(pack, 'ibis');
fire();
equipFrame(pack, 'shrike');
gear._stepBolts(0.05);
assert.deepEqual([a.hp, b.hp, c.hp], [450, 450, 500], 'one sweep pierces once, even when switched in flight');
resetRange(4);
b.pos.set(0, 4, -7);
equipFrame(pack, 'ibis');
fire();
gear.ground = (x, z) => z < -5 ? 10 : 0;
fly();
assert.deepEqual([a.hp, b.hp], [450, 500], 'piercing still respects intervening terrain');
gear.ground = ground;

resetRange();
equipFrame(pack, 'shrike');
a.yaw = 0;
fire();
fly();
assert.ok(gear.heat < gear.frame.heat && gear.heat > 0, 'twin eye strikes refund heat once');

resetRange();
equipFrame(pack, 'afterglow');
fire();
fly();
assert.ok(a.primed > 0 && b.hp === 500);
fire();
fly();
assert.deepEqual([a.primed, a.hp, b.hp, c.hp], [0, 500 - 37 * 2 - 42, 466, 500], 'second shot shatters only nearby targets');
gear.update(1 / 60, 2, { allowed: true, visible: true });
assert.ok(gear.ripple.visible && gear.ripple.position.equals(a.pos));

resetRange(20);
a.yaw = 0.4;
gear._dir.subVectors(eyePos(a), camera.position).normalize();
const precise = gear._dir.clone();
gear._assistAim();
assert.deepEqual(gear._dir, precise, 'an accurate eye shot is left alone');
gear._dir.set(0.072, 0, -1).normalize();
const off = gear._dir.clone();
gear.ground = (x, z) => z < -5 ? 10 : 0;
gear._assistAim();
assert.deepEqual(gear._dir, off, 'no snap through a wall');
gear.ground = ground;
gear._assistAim();
assert.ok(!gear._dir.equals(off) && wardens.hit(camera.position, gear._dir, 60), 'pad helps a near miss');

const before = gear.beamRate;
codex.dispatches.add('ground-link');
gear.refresh();
assert.equal(gear.beamRate, before * 1.2);
pack.add('cell', 1);
gear.hurt(1000);
assert.equal(gear.shield, 65);
assert.equal(pack.count('cell'), 0);
codex.reset();
gear.reset();
assert.equal(gear.frame.id, 'rook');
assert.equal(gear.tool, null);
console.log('armory: ok');
