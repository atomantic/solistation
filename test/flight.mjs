import assert from 'node:assert/strict';
import { COURSES, Flight, formatTime, SAMPLE_RATE } from '../src/flight.js';

const dt = 1 / 120;
for (const [i, course] of COURSES.entries()) {
  const r = new Flight(i);
  // Aim at each gate with legal stick inputs, holding boost all the way.
  for (let tick = 0; tick < 6000 && !r.finished; tick++) {
    const gate = r.gates[r.next];
    const t = Math.max(.13, (gate.d - r.d) / r.speed);
    const aim = v => Math.min(1, Math.max(-1, v / t * 1.07));
    r.step(dt, aim((gate.x - r.x) / 29), aim((gate.y - r.y) / 22), true);
    assert.ok(r.charge >= 0 && r.charge <= 1);
  }
  assert.equal(r.perfect, course.points.length, course.name);
  assert.equal(r.penalty, 0);
  assert.equal(r.samples.length, 1 + Math.floor(r.elapsed * SAMPLE_RATE));
  assert.ok(r.samples.every((p, j) => !j || p[2] > r.samples[j - 1][2]));
  const slow = new Flight(i);
  for (let tick = 0; tick < 6000 && !slow.finished; tick++) slow.step(dt, 0, 0, false);
  assert.ok(slow.finished && slow.time > r.time);
  assert.ok(Math.abs(slow.elapsed - course.points.length * course.spacing / course.speed) < 1e-6);
  assert.equal(slow.penalty, 3 * (slow.next - slow.hits));
  assert.ok(slow.penalty > 0);
  console.log(course.name, r.perfect, 'perfect gates in', formatTime(r.time));
}
assert.equal(formatTime(59.9999), '1:00.000');
