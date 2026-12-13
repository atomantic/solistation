import assert from 'node:assert/strict';
import { COURSES, COURSE_LOOK, courseDifficulty, courseSlug, parseSkyRoute, DIFFICULTY, Flight, flightMedal, formatTime, PULSE, SAMPLE_RATE, TWISTS } from '../src/flight.js';

assert.equal(COURSE_LOOK.length, COURSES.length, 'one sky palette per course');
for (const course of COURSES) {
  assert.ok(!course.twist || TWISTS[course.twist], course.name + ' names a known twist');
}
const tiers = COURSES.map(c => courseDifficulty(c).tier);
DIFFICULTY.forEach((name, tier) => assert.ok(tiers.includes(tier), 'some course is rated ' + name));

const dt = 1 / 120;
function fly(index, boostGates) {
  const r = new Flight(index);
  assert.equal(r.projectedTime, null);
  // Aim at each gate with legal stick inputs.
  for (let tick = 0; tick < 6000 && !r.finished; tick++) {
    // Lead a drifting gate and lean into the wind.
    const t = Math.max(.13, (r.gates[r.next].d - r.d) / r.speed);
    const gate = r.gateAt(r.next, r.elapsed + t);
    const aim = (v, wind, max) => Math.min(1, Math.max(-1, (v / t * 1.07 - wind) / max));
    r.step(dt, aim(gate.x - r.x, r.wind.x, 29), aim(gate.y - r.y, r.wind.y, 22), r.next < boostGates);
    assert.ok(r.charge >= 0 && r.charge <= 1);
  }
  assert.ok(r.finished);
  assert.equal(r.projectedTime, r.time);
  assert.deepEqual(r.missed, []);
  return r;
}

for (const [i, course] of COURSES.entries()) {
  const r = fly(i, course.points.length);
  assert.equal(r.perfect, course.points.length, course.name);
  assert.equal(r.penalty, 0);
  assert.equal(flightMedal(course, r.time).name, 'Gold');
  assert.equal(flightMedal(course, r.time + 3).name, 'Silver');
  assert.equal(flightMedal(course, fly(i, 8).time).name, 'Silver');
  assert.equal(flightMedal(course, fly(i, 0).time).name, 'Bronze');
  for (const [index, medal] of course.medals.entries()) {
    assert.equal(flightMedal(course, medal.limit + .0004), medal);
    assert.equal(flightMedal(course, medal.limit + .0006), course.medals[index + 1] ?? null);
  }
  assert.equal(flightMedal(course, null), null);
  assert.equal(r.samples.length, 1 + Math.floor(r.elapsed * SAMPLE_RATE));
  assert.ok(r.samples.every((p, j) => !j || p[2] > r.samples[j - 1][2]));
  const slow = new Flight(i);
  const cruiseTime = course.points.length * course.spacing / course.speed;
  for (let tick = 0; tick < 6000 && !slow.finished; tick++) {
    if (slow.step(dt, 0, 0, false)) {
      assert.ok(Math.abs(slow.projectedTime - cruiseTime - slow.penalty) < 1e-6);
    }
  }
  assert.ok(slow.finished && slow.time > r.time);
  assert.ok(Math.abs(slow.elapsed - cruiseTime) < 1e-6);
  // Wind and swaying gates move the judged positions, so only still air
  // over fixed gates has a closed-form list of misses. Breathing rings move
  // the judged window, so pulse is excluded too.
  if (!['gale', 'drift', 'pulse'].includes(course.twist)) {
    assert.deepEqual(slow.missed, course.points.flatMap(([x,y], j) => Math.hypot(x,y) > course.radius ? [j + 1] : []));
  }
  assert.equal(flightMedal(course, slow.time), null);
  assert.equal(slow.penalty, 3 * (slow.next - slow.hits));
  assert.ok(slow.penalty > 0);
  console.log(course.name, r.perfect, 'perfect gates in', formatTime(r.time));
}
assert.equal(formatTime(59.9999), '1:00.000');

// Arcade routes: every course has its own address, and anything else is not
// a Sky Run address at all.
const slugs = COURSES.map(courseSlug);
assert.equal(new Set(slugs).size, slugs.length, 'course slugs are unique');
slugs.forEach((slug, i) => {
  assert.match(slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.equal(parseSkyRoute('#/sky/' + slug), i);
});
assert.equal(courseSlug({ name: 'Moiré' }), 'moire');
assert.equal(parseSkyRoute('#/sky/FIRST-LIGHT/'), 0);
assert.equal(parseSkyRoute('#/sky'), -1);
assert.equal(parseSkyRoute('#/sky/'), -1);
assert.equal(parseSkyRoute('#/sky/no-such-course'), -1);
for (const hash of ['', '#', '#/', '#/skyline', '#sky', '#/sky/a/b']) assert.equal(parseSkyRoute(hash), null, hash);

// Each twist changes the simulation in the way its card promises.
const byTwist = twist => COURSES.findIndex(c => c.twist === twist);
{
  const r = new Flight(byTwist('gale'));
  for (let i = 0; i < 240; i++) r.step(dt, 0, 0, false);
  assert.ok(Math.hypot(r.wind.x, r.wind.y) > 1 && Math.abs(r.x) > 1, 'gale pushes an idle kite off line');
}
{
  const r = new Flight(byTwist('drift'));
  const start = { x: r.gates[3].x, y: r.gates[3].y };
  for (let i = 0; i < 120; i++) r.step(dt, 0, 0, false);
  assert.ok(Math.hypot(r.gates[3].x - start.x, r.gates[3].y - start.y) > .5, 'drift gates sway');
  while (!r.next) r.step(dt, 0, 0, false);
  const judged = { x: r.gates[0].x, y: r.gates[0].y };
  for (let i = 0; i < 60; i++) r.step(dt, 0, 0, false);
  assert.deepEqual({ x: r.gates[0].x, y: r.gates[0].y }, judged, 'a flown gate stays where it was judged');
}
{
  const r = new Flight(byTwist('fumes'));
  assert.ok(r.charge < .5, 'fumes starts with a low tank');
  // The first gate is dead centre: a pass 4 m wide clears without refuelling.
  r.x = r.gates[0].x + 4;
  const charge = r.charge;
  let result;
  while (!(result = r.step(dt, 0, 0, false)));
  assert.ok(result === 'clear' && r.charge === charge, 'fumes refuels only on perfect passes');
  r.x = r.gates[1].x;
  r.y = r.gates[1].y;
  while (!(result = r.step(dt, 0, 0, false)));
  assert.ok(result === 'perfect' && r.charge > charge);
}
{
  const r = new Flight(byTwist('pulse'));
  const gate = r.gates[3];
  let lo = Infinity, hi = -Infinity;
  for (let t = 0; t < 8; t += .1) {
    const v = r.liveRadius(gate, t);
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  assert.ok(hi - lo > .1 * r.course.radius, 'pulse rings breathe');
  assert.ok(lo >= r.course.radius * (1 - PULSE.swell) && hi <= r.course.radius * (1 + PULSE.swell),
    'pulse stays within its swell');
  // Wide enough that a pass decided against the shrunk window is decided
  // differently at the widened window.
  assert.ok(hi - lo >= r.course.radius * .4, 'the breathing is wide enough to be felt');
}
assert.equal(new Flight(0).wind.x, 0);

