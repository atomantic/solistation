// Collision against a posed animal. Keep one cheap world bound per moving
// part. Only pose the surface triangles if a walker or ship gets that close.
import * as THREE from 'three';

const SKIN = 0.06; // gives thin sails thickness

// Extremes on the part of edge AB inside the player's vertical cylinder.
function edge(span, a, b, x, z, r2) {
  const dx = b.x - a.x, dz = b.z - a.z, ax = x - a.x, az = z - a.z;
  const d2 = dx * dx + dz * dz;
  const t = d2 ? (ax * dx + az * dz) / d2 : 0;
  const reach = r2 - (ax - t * dx) ** 2 - (az - t * dz) ** 2;
  if (reach < 0) return;
  const half = d2 ? Math.sqrt(reach / d2) : 1;
  const start = Math.max(0, t - half), end = Math.min(1, t + half);
  if (start > end) return;
  const lo = a.y + start * (b.y - a.y), hi = a.y + end * (b.y - a.y);
  span.y0 = Math.min(span.y0, lo, hi);
  span.y1 = Math.max(span.y1, lo, hi);
}

// Expand { y0, y1 } to include the part of ABC inside a vertical cylinder.
export function triangle(span, a, b, c, x, z, r) {
  if (x - r > Math.max(a.x, b.x, c.x) || x + r < Math.min(a.x, b.x, c.x) ||
      z - r > Math.max(a.z, b.z, c.z) || z + r < Math.min(a.z, b.z, c.z)) return;
  edge(span, a, b, x, z, r * r);
  edge(span, b, c, x, z, r * r);
  edge(span, c, a, x, z, r * r);

  // A sloping face may also reach an extreme *between* edges, uphill
  // or downhill on the cylinder rim. Test those points in barycentric space.
  const ux = b.x - a.x, uz = b.z - a.z, vx = c.x - a.x, vz = c.z - a.z;
  const det = ux * vz - uz * vx;
  if (Math.abs(det) < 1e-10) return; // vertical face covered by edges
  const uy = b.y - a.y, vy = c.y - a.y;
  const gx = uy * vz - vy * uz, gz = vy * ux - uy * vx;
  const k = r / (Math.sqrt(gx * gx + gz * gz) || 1);
  for (let s = -1; s <= 1; s += 2) {
    const dx = x - a.x + s * gx * k, dz = z - a.z + s * gz * k;
    const u = (dx * vz - dz * vx) / det, v = (dz * ux - dx * uz) / det;
    if (u < 0 || v < 0 || u + v > 1) continue;
    const y = a.y + u * uy + v * vy;
    span.y0 = Math.min(span.y0, y);
    span.y1 = Math.max(span.y1, y);
  }
}

// The paint pass splits triangles for rendering, but repeated vertices
// share the same skin weights or wing flex within each strip. Transform
// them once. Instances of a species also share this lookup.
const templates = new WeakMap();
function template(position, first, count) {
  const shared = count === position.count;
  if (shared && templates.has(position)) return templates.get(position);
  const ids = new Map(), vertices = [], faces = [];
  for (let i = first; i < first + count; i++) {
    const key = position.getX(i) + ',' + position.getY(i) + ',' + position.getZ(i);
    if (!ids.has(key)) {
      ids.set(key, vertices.length);
      vertices.push(i);
    }
    faces.push(ids.get(key));
  }
  const result = { vertices, faces };
  if (shared) templates.set(position, result);
  return result;
}

export class WildlifeHull {
  constructor(species, part, group, geometry, first = 0, count = geometry.attributes.position.count, sides = geometry.userData.ringSides ?? 0) {
    this.zone = 'outdoors';
    this.surface = 'hull';
    this.wildlife = true;
    this.species = species;
    this.part = part;
    this.group = group;
    this.position = geometry.attributes.position;
    this.template = template(this.position, first, count);
    this.sides = sides;
    this.x = this.y = this.z = this.r = this.y0 = this.y1 = 0;
    this.hide();
  }

  get active() { return this.posed && this.group.visible; }

  hide() {
    this.posed = false;
    this.dx = this.dy = this.dz = 0;
  }

  pose(box) {
    const { min, max } = box;
    const x = (min.x + max.x) * 0.5, y = (min.y + max.y) * 0.5, z = (min.z + max.z) * 0.5;
    this.dx = this.posed ? x - this.x : 0;
    this.dy = this.posed ? y - this.y : 0;
    this.dz = this.posed ? z - this.z : 0;
    this.x = x; this.y = y; this.z = z;
    this.halfX = max.x - x + SKIN;
    this.halfZ = max.z - z + SKIN;
    this.y0 = min.y - SKIN;
    this.y1 = max.y + SKIN;
    this.r = Math.hypot(max.x - x, max.z - z) + SKIN;
    this.posed = this.dirty = true;
  }

  span(x, z, margin = 0) {
    if (!this.active || Math.abs(x - this.x) > this.halfX + margin || Math.abs(z - this.z) > this.halfZ + margin) return null;
    if (!this.dirty && this.queryX === x && this.queryZ === z && this.margin === margin) return this.hit;
    const { vertices, faces } = this.template;
    if (!this.points) {
      this.world = vertices.map(() => new THREE.Vector3());
      this.points = faces.map((i) => this.world[i]);
    }
    if (this.dirty) {
      for (let i = 0; i < vertices.length; i++) {
        const index = vertices[i];
        this.transform(index, this.world[i].fromBufferAttribute(this.position, index));
      }
      this.dirty = false;
    }
    this.queryX = x; this.queryZ = z; this.margin = margin;
    const points = this.points;
    const hit = { y0: Infinity, y1: -Infinity }, r = margin + SKIN;
    for (let i = 0; i < points.length; i += 3) triangle(hit, points[i], points[i + 1], points[i + 2], x, z, r);
    // Close both ends of an open ring strip. Without these caps a jet
    // rising exactly along a shin can travel straight through its centre.
    const last = points.length - this.sides * 6 + 5;
    for (let i = 6; i < (this.sides - 1) * 6; i += 6) {
      triangle(hit, points[0], points[i], points[i + 6], x, z, r);
      triangle(hit, points[last], points[last + i], points[last + i + 6], x, z, r);
    }
    hit.y0 -= SKIN;
    hit.y1 += SKIN;
    this.hit = hit.y0 <= hit.y1 ? hit : null;
    return this.hit;
  }
}
