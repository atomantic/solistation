import { clamp, damp } from './util.js';

// Clean flights at cruise earn bronze. Silver takes some boost, and
// even at full boost a single three-second miss costs gold.
const targets = (gold, silver, bronze) => [
  { name: 'Gold', limit: gold },
  { name: 'Silver', limit: silver },
  { name: 'Bronze', limit: bronze },
];

// Flight coordinates are metres, positive Y up and distance downrange.
// Each course starts straight and introduces one manoeuvre at a time.
export const COURSES = [
  { name: 'First Light', speed: 48, radius: 12, spacing: 110, medals: targets(25, 32, 42), points: [
    [0,0], [9,0], [17,4], [6,8], [-9,6], [-18,0], [-14,-7], [0,-9],
    [13,-3], [18,6], [7,10], [-7,4], [-16,-3], [-9,-7], [0,0],
  ] },
  { name: 'Rift Valley', speed: 55, radius: 10, spacing: 104, medals: targets(26, 32, 42), points: [
    [0,0], [-12,-4], [-21,-9], [-3,-4], [13,6], [20,10], [6,1], [-13,-7],
    [-16,6], [1,10], [18,3], [5,-8], [-14,-10], [-20,4], [-2,9], [16,-1],
    [7,-10], [-10,-2], [0,8],
  ] },
  { name: 'Terminal Velocity', speed: 64, radius: 8, spacing: 98, medals: targets(25, 31, 41), points: [
    [0,0], [15,6], [3,10], [-14,0], [-18,-10], [2,-4], [19,7], [0,10],
    [-19,5], [0,-6], [20,-9], [9,6], [-10,9], [-21,-4], [0,0], [21,8],
    [7,-9], [-13,-6], [-2,10], [16,2], [1,-10], [-18,1], [0,8],
  ] },
  { name: 'Ember Drift', speed: 68, radius: 8, spacing: 96, medals: targets(22.5, 28.5, 33.5), points: [
    [0,0], [11,0], [-12,3], [2,-8], [16,-2], [9,9], [-11,-6], [2,-12],
    [-2,3], [15,-7], [19,5], [-4,9], [0,-9], [-9,2], [8,0], [14,-4],
    [-5,-7], [11,7], [-6,5], [1,-8], [12,10], [-6,-3],
  ] },
  { name: 'Starfall', speed: 68, radius: 8, spacing: 102, medals: targets(22.5, 30.5, 35.5), points: [
    [0,0], [11,2], [-6,8], [-13,-2], [-1,-8], [10,-4], [15,5], [3,9],
    [-9,4], [-11,-6], [0,-9], [12,-5], [9,8], [-4,6], [-10,-2], [6,-8],
    [14,-3], [-8,9], [2,-5], [11,2], [-5,-7], [1,4],
  ] },
  // Sharp switch-backs: gates alternate sides by 20+ m, so holding boost
  // through every turn is the only way to keep gold pace.
  { name: 'Duskline', speed: 70, radius: 9, spacing: 100, medals: targets(19.5, 25.5, 29.5), points: [
    [0,0], [12,4], [-11,-5], [10,-3], [-12,5], [10,7], [-11,-5], [9,-5],
    [-10,6], [11,-6], [-10,4], [10,-7], [-11,-2], [10,8], [-10,-4], [11,1],
    [-8,7], [10,-2], [-4,-8], [2,3],
  ] },
  // Long, sweeping crescent: gates arc away on a wide radius, so smooth boost
  // through the middle dip earns gold more than rapid flicks. 20 gates at a dense
  // 94 m spacing with the field's fastest cruise speed.
  { name: 'Meridian', speed: 72, radius: 8, spacing: 94, medals: targets(19.5, 25.5, 29), points: [
    [0,0], [16,2], [22,9], [15,15], [3,14], [-10,14], [-20,12], [-23,3], [-14,-5], [-3,-9],
    [9,-8], [17,-3], [16,5], [8,11], [-4,14], [-15,10], [-19,0], [-12,-10], [0,-13], [10,-8],
  ] },
  // A tight coil: gates spiral around the lane on a near-golden rotation at
  // alternating radii, so the stick flicks are short and frequent rather than
  // one smooth arc. 27 gates at a dense spacing with the field's fastest cruise.
  { name: 'Zenith', speed: 74, radius: 8, spacing: 92, medals: targets(23.5, 31.5, 36.5), points: [
    [0,0], [4.4,0.8], [3.5,4.9], [-2.5,7.3], [-9.9,4.3], [-12.5,-3.9], [-1.8,-3.5], [2.7,-5.2],
    [8.4,-2.5], [9.8,4.4], [3.4,10.9], [-2.4,3.2], [-6.6,1.1], [-7.2,-4.4], [-1.4,-9.4], [8.5,-8.7],
    [4.5,-0.2], [4.8,4], [-0.2,7.6], [-8.2,6.3], [-13.2,-1], [-2.8,-3], [1,-5.6], [7.4,-4.2],
    [10.8,2.1], [6.6,9.8], [-1.3,3.7],
  ] },
];

// One palette per course, in the same order: what the washed-out base sky is
// tinted into, and the canyon fog colour. A course with no entry degrades to
// the first course's look, so a mismatch is a bug the test suite checks.
export const COURSE_LOOK = [
  { tint: null, fog: 0xffab99 },
  { tint: 'hue-rotate(-115deg) brightness(.8)', fog: 0x859de6 },
  { tint: 'hue-rotate(-42deg) saturate(1.6)', fog: 0xf782cb },
  { tint: 'hue-rotate(-14deg) saturate(2.1) brightness(.96)', fog: 0xff7043 },
  { tint: 'hue-rotate(-75deg) saturate(1.35) brightness(.92)', fog: 0x5b4b8c },
  // Desaturated slate dusk — distinct from every saturated course look.
  { tint: 'saturate(.32) brightness(.72) contrast(1.22)', fog: 0x43475f },
  // A cold teal dawn: the sky shifts from the base violet-peach into a jade
  // lit-through-fog look, distinct from every other course.
  { tint: 'hue-rotate(138deg) saturate(1.18) brightness(1.02)', fog: 0x1d5c63 },
  // A golden-hour look: the sky shifts from the base violet-peach into warm
  // amber with a lit-through-haze fog, distinct from every other course.
  { tint: 'hue-rotate(38deg) saturate(1.5) brightness(1.12)', fog: 0xd08a4a },
];

export const SAMPLE_RATE = 15;
// Judge the same millisecond the pilot sees on the clock.
const milliseconds = seconds => Math.round(seconds * 1000);
export function flightMedal(course, seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return course.medals.find(m => milliseconds(seconds) <= milliseconds(m.limit)) ?? null;
}

export const formatTime = seconds => {
  const ms = milliseconds(seconds);
  return Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0')
    + '.' + String(ms % 1000).padStart(3, '0');
};

export class Flight {
  constructor(index) {
    this.course = COURSES[index];
    this.gates = this.course.points.map(([x, y], i) => ({ x, y, d: (i + 1) * this.course.spacing }));
    this.x = this.y = this.d = this.vx = this.vy = 0;
    this.speed = this.course.speed;
    this.elapsed = this.penalty = this.next = this.hits = this.perfect = this.chain = 0;
    this.missed = [];
    this.charge = 1;
    this.samples = [[0, 0, 0]];
  }

  get finished() { return this.next === this.gates.length; }
  get time() { return this.elapsed + this.penalty; }

  // Extrapolate average flying speed after the first gate. A penalty
  // already incurred counts once, regardless of where it happened.
  get projectedTime() {
    if (!this.next) return null;
    if (this.finished) return this.time;
    return this.elapsed * this.gates.at(-1).d / this.d + this.penalty;
  }

  step(dt, x, y, boost) {
    if (this.finished) return;
    this.boosting = boost && this.charge > 0;
    this.speed = damp(this.speed, this.course.speed * (this.boosting ? 1.55 : 1), 4, dt);
    const gate = this.gates[this.next];
    const crossing = this.d + this.speed * dt >= gate.d;
    // Carry overshoot through intermediate gates. Only the finish line
    // ends a physics step early.
    if (crossing && this.next === this.gates.length - 1) dt = (gate.d - this.d) / this.speed;
    this.elapsed += dt;
    if (this.boosting) this.charge = Math.max(0, this.charge - dt * .29);
    this.vx = damp(this.vx, x * 29, 10, dt);
    this.vy = damp(this.vy, y * 22, 10, dt);
    this.x = clamp(this.x + this.vx * dt, -26, 26);
    this.y = clamp(this.y + this.vy * dt, -14, 14);
    this.d += this.speed * dt;
    if (this.elapsed * SAMPLE_RATE >= this.samples.length) {
      this.samples.push([this.x, this.y, this.d].map(v => Math.round(v * 100) / 100));
    }
    if (!crossing) return;
    this.next++;
    const error = Math.hypot(gate.x - this.x, gate.y - this.y);
    if (error > this.course.radius) {
      this.missed.push(this.next);
      this.chain = 0;
      this.penalty += 3;
      return 'miss';
    }
    this.hits++;
    this.chain++;
    const perfect = error <= this.course.radius * .35;
    if (perfect) this.perfect++;
    this.charge = Math.min(1, this.charge + (perfect ? .55 : .22));
    return perfect ? 'perfect' : 'clear';
  }
}
