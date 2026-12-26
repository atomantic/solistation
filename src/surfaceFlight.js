import * as THREE from 'three';

// Short, overlapping hull sections in each model's local coordinates:
// forward, up, starboard, radius. In particular the swept wings can strike a
// stalk while the pilot and nose are several metres clear of it.
const pair = (x, y, z, r) => [[x, y, z, r], [x, y, -z, r]];
const core = [
  [-8.7, 1.9, 0, 2.4], [-4.8, 2, 0, 2.8], [-0.4, 2, 0, 2.8],
  [3.6, 2.3, 0, 2.6], [7.3, 2, 0, 2.2], [10.4, 1.8, 0, 1.9],
  ...pair(-9.8, 1.9, 2.7, 1.7), ...pair(1.75, 1.9, 3.4, 1.75), ...pair(8, 1.9, 2.4, 2),
];
const hulls = {
  fighter: [
    ...core, [13.3, 1.7, 0, 1.5], [15.6, 1.7, 0, 1.1], [-7, 5, 0, 1.75], [-9, 5.3, 0, 1.5],
    ...pair(3.45, 1.8, 5.8, 1), ...pair(5.25, 1.8, 5.8, 1), ...pair(6.8, 1.8, 5.8, 0.8),
    ...pair(-6.8, 1.7, 4, 2.2), ...pair(-2.9, 1.7, 4.4, 2.1),
    ...pair(-7.2, 1.65, 7, 2), ...pair(-4.8, 1.65, 7.2, 1.8),
    ...pair(-8.7, 1.8, 9.4, 1.7), ...pair(-6.2, 1.55, 9.3, 1.5),
  ],
  explorer: [
    ...core, [13, 1.9, 0, 1.65], [-5.5, 4.6, 0, 2.35], [-2, 4.6, 0, 2.35],
    ...pair(4.5, 1.4, 4.8, 1.1), ...pair(6.5, 1.4, 4.8, 1), ...pair(3, 2.1, 8.8, 1.6),
    ...pair(-4.2, 2, 4.2, 2), ...pair(-4.2, 2, 7.1, 2),
    ...pair(-7.5, 1.75, 9.4, 2), ...pair(-4.1, 1.75, 9.65, 2.3),
    ...pair(-0.4, 2.1, 9.75, 2.4),
  ],
  hauler: [
    ...core, [11.6, 2, 0, 1.4], [-6.4, 4.1, 0, 2.25],
    ...pair(-8.3, 4.8, 3.8, 1.75), ...pair(6.8, 1.5, 4.05, 1.6),
    ...pair(-7.2, 1.9, 3.9, 2.35), ...pair(-3.7, 1.9, 4, 2.4),
    ...pair(-0.6, 3.25, 4.3, 2.2), ...pair(-1.2, 2.85, 7.5, 3),
    ...pair(-2.8, 2, 9.5, 1.45), ...pair(0.2, 2, 9.5, 1.45),
  ],
};
const REACH = 18; // encloses every section at any bank or pitch
const MAX_STEP = 0.7; // smaller than the thinnest gun pod's collision radius
const IMPACT_SPEED = 8; // suppress audio and rumble while nudging a surface

function overlaps(span, y, r) {
  return span && y + r > span.y0 && y - r < span.y1;
}

// Find the nearest exit along the horizontal normal. The outer radius is
// only a bound: a curved stalk may be much thinner this high up.
function sideDepth(o, x, y, z, r, n, limit) {
  let low = 0, high = limit;
  while (high - low > 0.015) {
    const mid = (low + high) * 0.5;
    if (overlaps(o.span(x + n.x * mid, z + n.z * mid, r), y, r)) low = mid;
    else high = mid;
  }
  return high;
}

// Reuse per-ship scratch space. Only manual flight near a surface obstacle
// pays for substeps, and the empty-sky path keeps the original integrator.
export class SurfaceFlight {
  constructor() {
    this.near = [];
    this.end = new THREE.Quaternion();
    this.rotation = new THREE.Quaternion();
    this.center = new THREE.Vector3();
    this.normal = new THREE.Vector3();
    this.point = new THREE.Vector3();
  }

  advance(ship, dt, floor, attitude) {
    const { position: p, quaternion: start } = ship.group;
    const { vel } = ship;
    const { near, rotation, center, normal, point } = this;
    const travel = vel.length() * dt;
    const obstacles = p.y < ship.spaceAt + REACH + travel && ship.world.flightObstacles?.();
    near.length = 0;
    let drift = 0;
    if (obstacles) for (const o of obstacles) {
      if (o.active === false) continue;
      const motion = Math.abs(o.dx || 0) + Math.abs(o.dy || 0) + Math.abs(o.dz || 0);
      const reach = REACH + travel + motion;
      if (o.y0 > p.y + reach || o.y1 < p.y - reach) continue;
      if ((p.x - o.x) ** 2 + (p.z - o.z) ** 2 > (reach + o.r) ** 2) continue;
      near.push(o);
      drift = Math.max(drift, motion);
    }
    if (!near.length) return p.addScaledVector(vel, dt);

    const hull = hulls[ship.shipSpec?.id] || hulls.fighter;
    const end = this.end.setFromEuler(attitude);
    // Limit relative travel, including a wingtip sweeping round in a roll.
    const steps = Math.max(1, Math.ceil((travel + REACH * start.angleTo(end) + drift) / MAX_STEP));
    let hit, speed = IMPACT_SPEED;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      rotation.slerpQuaternions(start, end, t);
      p.addScaledVector(vel, dt / steps);
      for (const [lx, ly, lz, r] of hull) {
        center.set(lx, ly, lz).applyQuaternion(rotation);
        for (const o of near) {
          // Query the animal's current pose in its translating reference frame.
          const { dx = 0, dy = 0, dz = 0 } = o;
          const y = p.y + center.y + dy * (1 - t);
          if (!overlaps(o, y, r)) continue;
          const x = p.x + center.x + dx * (1 - t), z = p.z + center.z + dz * (1 - t);
          const d2 = (x - o.x) ** 2 + (z - o.z) ** 2;
          if (d2 >= (r + o.r) ** 2) continue;
          const span = o.span ? o.span(x, z, r) : o;
          if (!overlaps(span, y, r)) continue;

          const d = Math.sqrt(d2);
          if (d) normal.set((x - o.x) / d, 0, (z - o.z) / d);
          else normal.set(1, 0, 0);
          const up = span.y1 - y + r, down = y + r - span.y0;
          const vertical = p.y - down < floor ? up : Math.min(up, down);
          let depth = Math.min(r + o.r - d, vertical);
          if (o.span) depth = sideDepth(o, x, y, z, r, normal, depth);
          if (depth === vertical) normal.set(0, vertical === up ? 1 : -1, 0);

          // Remove only inward speed relative to this obstacle. Leave the
          // pilot free to climb, turn away or slide along the cap.
          const incoming = (dx * normal.x + dy * normal.y + dz * normal.z) / dt - vel.dot(normal);
          if (incoming > 0) vel.addScaledVector(normal, incoming * 1.05);
          p.addScaledVector(normal, depth + 0.005);
          if (incoming > speed) {
            speed = incoming;
            hit = o;
            point.copy(p).add(center).addScaledVector(normal, -r);
          }
        }
      }
    }
    if (hit) ship.onEvent?.('surfaceContact', { obstacle: hit, speed, point: point.clone() });
  }
}
