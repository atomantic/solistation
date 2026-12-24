// Node test for how things handle: turning to a marker, the rover round rocks,
// the shuttle through rings, a finger on a prop, and the view on a tall screen.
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
const THREE = await import('three');
const { Controls } = await import('../src/controls.js');
const { Interactables } = await import('../src/interact.js');
const { Rover, Shuttle } = await import('../src/vehicles.js');

const DT = 1 / 60;
const input = (more = {}) => ({ keys: new Set(), axis: { x: 0, y: 0 }, lookDX: 0, lookDY: 0, ...more });
const camera = () => new THREE.PerspectiveCamera(70, 1, 0.1, 100);

{ // The view: as set on a wide screen, wider on a tall one, never past 100 degrees.
  const ctl = Object.create(Controls.prototype);
  ctl.camera = { aspect: 16 / 9 };
  ctl.fov = 70;
  assert.equal(ctl.view, 70);
  ctl.camera.aspect = 390 / 844;
  assert.ok(ctl.view > 85 && ctl.view <= 100, `held upright: ${ctl.view.toFixed(0)} degrees`);
  ctl.fov = 95;
  assert.ok(ctl.view <= 100);
}

{ // Turning to a marker: one turn of the head on foot, and a look round cancels it.
  const ctl = Object.create(Controls.prototype);
  Object.assign(ctl, { mode: 'walk', pos: new THREE.Vector3(), eye: 1.6, yaw: 0, pitch: 0, sensitivity: 1, facing: null });
  ctl.faceTo({ pos: new THREE.Vector3(-10, 1.6, 0) });
  for (let i = 0; i < 120 && ctl.facing; i++) ctl._turn(DT);
  assert.ok(Math.abs(ctl.yaw - Math.PI / 2) < 0.05 && Math.abs(ctl.pitch) < 0.05, 'faces west');
  assert.equal(ctl.facing, null, 'and is done');
  ctl.yaw = 3;
  ctl.faceTo({ pos: new THREE.Vector3(1, 1.6, 10) });
  ctl._turn(DT);
  assert.ok(ctl.yaw > 3, 'the short way round');
  ctl._look(4, 0, 0.005);
  assert.equal(ctl.facing, null, 'until the player looks round');
  ctl.faceTo({ pos: undefined });
  ctl._turn(DT);
  assert.equal(ctl.facing, null, 'a marker that has gone is let go');

  // Floating, it follows a target that moves on, straight up included.
  const target = { pos: new THREE.Vector3(0, 0, -10) };
  Object.assign(ctl, { mode: 'eva', yaw: 0, pitch: 0 });
  ctl.faceTo(target);
  for (let i = 0; i < 60; i++) ctl._turn(DT);
  target.pos = new THREE.Vector3(0, 40, -1);
  for (let i = 0; i < 200; i++) ctl._turn(DT);
  assert.ok(ctl.facing && ctl.pitch > 1.3, 'still on it');
}

{ // Rocks in the way: { x, z, r }.
  const world = (rocks) => ({ floorAt: () => 0, free: (x, z, margin) => rocks.every((o) => Math.hypot(x - o.x, z - o.z) > o.r + margin) });
  const drive = (rocks, sec, more, setup) => {
    const rover = new Rover(new THREE.Group(), [], world(rocks)), cam = camera();
    setup?.(rover);
    let still = 0, worst = 0;
    for (let t = 0; t < sec; t += DT) {
      const { x, z } = rover;
      rover.update(DT, input({ axis: { x: 0, y: 1 }, ...more }), cam);
      still = Math.hypot(rover.x - x, rover.z - z) < 0.01 && t > 1 ? still + DT : 0;
      worst = Math.max(worst, still);
    }
    return { rover, worst };
  };
  const { rover, worst } = drive([{ x: 40, z: 1, r: 4 }], 8);
  assert.ok(rover.x > 60, `past a boulder without steering (x = ${rover.x.toFixed(0)})`);
  assert.ok(worst < 0.2, 'and without stopping');
  assert.ok(Math.abs(rover.heading) < 1.2, 'the nose has turned past it, not back');

  // Steering for a marker, through a field of them.
  const rocks = [[30, -20, 5], [50, -62, 7], [38, -48, 4], [70, -80, 6], [12, -30, 5]].map(([x, z, r]) => ({ x, z, r }));
  const goal = { pos: new THREE.Vector3(80, 0, -110) };
  const led = drive(rocks, 14, {}, (r) => { r.facing = goal; });
  assert.ok(Math.hypot(led.rover.x - 80, led.rover.z + 110) < 60 && led.rover.facing === null, 'finds the marker with the throttle alone, then lets go');
  const taken = drive([], 1, { axis: { x: -0.8, y: 1 } }, (r) => { r.facing = goal; });
  assert.equal(taken.rover.facing, null, 'a hand on the stick takes over');
  assert.ok(taken.rover.heading > 0, 'and steers');

  // A wall dead ahead still stops it.
  const wall = { floorAt: () => 0, free: (x) => x < 20 };
  const stuck = new Rover(new THREE.Group(), [], wall), cam = camera();
  for (let i = 0; i < 300; i++) stuck.update(DT, input({ axis: { x: 0, y: 1 } }), cam);
  assert.ok(stuck.x < 20, 'nothing drives through a wall');
}

{ // Rings on a thumb: turn to the marker, push the stick, and go through.
  const sky = { floorAt: () => 0 };
  const rings = [[10, 560, -110], [120, 740, -210], [210, 960, -280], [130, 1280, -170]].map((p) => new THREE.Vector3(...p));
  const fly = (assist) => {
    const shuttle = new Shuttle(new THREE.Group(), sky, {}), cam = camera(), p = shuttle.group.position;
    p.set(0, 60, 0);
    Object.assign(shuttle, { landed: false });
    let t = 0, next = 0;
    for (; t < 90 && next < rings.length; t += DT) {
      const ring = rings[next];
      if (assist) {
        shuttle.goal = { pos: ring, halt: 0 };
        if (!shuttle.facing && p.distanceTo(ring) > 40) shuttle.facing = { pos: ring, halt: 0 };
      } else { // the nose turned to it by hand, flat out
        const to = ring.clone().sub(p), yaw = Math.atan2(-to.z, to.x) - shuttle.yaw;
        shuttle.yaw += Math.max(-0.02, Math.min(0.02, Math.atan2(Math.sin(yaw), Math.cos(yaw)) * 0.05));
        shuttle.pitch += Math.max(-0.017, Math.min(0.017, (Math.atan2(to.y, Math.hypot(to.x, to.z)) - shuttle.pitch) * 0.05));
      }
      shuttle.update(DT, input({ axis: { x: 0, y: 1 } }), cam);
      if (p.distanceTo(ring) < 24) { next++; shuttle.boost(); shuttle.facing = null; }
    }
    return { next, t };
  };
  const helped = fly(true);
  assert.equal(helped.next, rings.length, `all of them (${helped.next} in ${helped.t.toFixed(0)} s)`);
  assert.ok(helped.t < 40, `in good time (${helped.t.toFixed(0)} s)`);

  // Something to stop at.
  const shuttle = new Shuttle(new THREE.Group(), sky, {}), cam = camera(), p = shuttle.group.position;
  p.set(0, 900, 0);
  shuttle.landed = false;
  const relay = { pos: new THREE.Vector3(400, 900, 0), halt: 40 };
  shuttle.goal = relay;
  let fastest = 0;
  for (let i = 0; i < 60 * 13; i++) { shuttle.update(DT, input({ axis: { x: 0, y: 1 } }), cam); fastest = Math.max(fastest, shuttle.speed); }
  assert.ok(fastest > 80, 'full speed in the open');
  assert.ok(p.distanceTo(relay.pos) < 60 && shuttle.speed < 8, `eases to a crawl beside it (${p.distanceTo(relay.pos).toFixed(0)} m, ${shuttle.speed.toFixed(0)} m/s)`);
  shuttle.yaw = Math.PI; // turn away
  for (let i = 0; i < 60 * 4; i++) shuttle.update(DT, input({ axis: { x: 0, y: 1 } }), cam);
  assert.ok(shuttle.speed > 40, 'and lets go when the pilot leaves');
}

{ // A finger on a prop: the nearest thing to it, a little further than the reticle reaches.
  const things = Object.create(Interactables.prototype);
  Object.assign(things, { items: [], _toTarget: new THREE.Vector3(), _targetPos: new THREE.Vector3() });
  const used = [];
  const add = (id, pos, more) => things.add({ id, pos: new THREE.Vector3(...pos), radius: 0.6, maxDist: 4, onInteract: () => used.push(id), ...more });
  add('cup', [0, 1, -3]);
  add('lamp', [1.2, 1, -3]);
  add('far', [0, 1, -30]);
  add('chair', [-1.5, 1, -3], { enabled: () => false });
  const tap = (x, y, z) => things.pick(new THREE.Ray(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x, y, z).normalize()), { mode: 'walk', aboard: false })?.id;
  assert.equal(tap(0, 0, -1), 'cup');
  assert.equal(tap(1.1, 0, -3), 'lamp');
  assert.equal(tap(-1.5, 0, -3), undefined, 'what is switched off cannot be used');
  assert.equal(tap(0, 0, 1), undefined, 'nothing behind');
  assert.equal(tap(0.55, 0, -3), 'cup', 'near enough');
  add('song', [4, 6, -30], { radius: 9, maxDist: 48, near: 12 });
  assert.equal(tap(4, 3.5, -30), 'cup', 'not the animal singing far behind it');
  assert.equal(tap(3.5, 8.5, -30), 'song', 'which can be tapped over the top of it');
}

{ // The reticle: a landmark at hand comes before an animal singing far behind it.
  const things = Object.create(Interactables.prototype);
  Object.assign(things, { items: [], pingBeacons: [], marker: new THREE.Mesh(), _camDir: new THREE.Vector3(), _toTarget: new THREE.Vector3(), _targetPos: new THREE.Vector3() });
  const cam = camera();
  const aim = () => things.update(DT, 0, cam, { mode: 'walk', aboard: false })?.id;
  things.add({ id: 'song', pos: new THREE.Vector3(0, 2, -14), radius: 9, maxDist: 48, near: 12 });
  assert.equal(aim(), 'song', 'heard from afar');
  things.add({ id: 'spire', pos: new THREE.Vector3(0, 0, -6), radius: 3.4, maxDist: 11 });
  assert.equal(aim(), 'spire');
  cam.rotation.y = 0.9;
  assert.equal(aim(), undefined);
}
console.log('handling: rover, shuttle, view, touch and reticle tests passed');
