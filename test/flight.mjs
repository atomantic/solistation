import assert from 'node:assert/strict';
import { COURSES, COURSE_LOOK, Flight, flightMedal, formatTime, SAMPLE_RATE } from '../src/flight.js';

assert.equal(COURSE_LOOK.length, COURSES.length, 'one sky palette per course');

const dt = 1 / 120;
function fly(index, boostGates) {
  const r = new Flight(index);
  assert.equal(r.projectedTime, null);
  // Aim at each gate with legal stick inputs.
  for (let tick = 0; tick < 6000 && !r.finished; tick++) {
    const gate = r.gates[r.next];
    const t = Math.max(.13, (gate.d - r.d) / r.speed);
    const aim = v => Math.min(1, Math.max(-1, v / t * 1.07));
    r.step(dt, aim((gate.x - r.x) / 29), aim((gate.y - r.y) / 22), r.next < boostGates);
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
  assert.deepEqual(slow.missed, course.points.flatMap(([x,y], j) => Math.hypot(x,y) > course.radius ? [j + 1] : []));
  assert.equal(flightMedal(course, slow.time), null);
  assert.equal(slow.penalty, 3 * (slow.next - slow.hits));
  assert.ok(slow.penalty > 0);
  console.log(course.name, r.perfect, 'perfect gates in', formatTime(r.time));
}
assert.equal(formatTime(59.9999), '1:00.000');
