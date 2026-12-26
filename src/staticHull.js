import * as THREE from 'three';
import { triangle } from './wildlifeHull.js';

const SKIN = 0.01;

// Bake the close-detail vertices once. The same cylinder against a closed
// surface gives true feet and head heights for walkers, hulls and shots.
export function solid({ x, y, z }, vertices, indices, properties) {
  let r = 0, y0 = Infinity, y1 = -Infinity;
  for (const v of vertices) {
    r = Math.max(r, Math.hypot(v.x - x, v.z - z) + SKIN);
    y0 = Math.min(y0, v.y - SKIN);
    y1 = Math.max(y1, v.y + SKIN);
  }
  return {
    x, y, z, r, y0, y1, zone: 'outdoors', ...properties,
    span(px, pz, margin = 0) {
      if ((px - x) ** 2 + (pz - z) ** 2 > (r + margin) ** 2) return null;
      const hit = { y0: Infinity, y1: -Infinity };
      for (let i = 0; i < indices.length; i += 3) {
        triangle(hit, vertices[indices[i]], vertices[indices[i + 1]], vertices[indices[i + 2]], px, pz, margin + SKIN);
      }
      if (hit.y0 > hit.y1) return null;
      hit.y0 = Math.max(y0, hit.y0 - SKIN);
      hit.y1 = Math.min(y1, hit.y1 + SKIN);
      return hit;
    },
  };
}

export function bake(position, matrix) {
  return Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(matrix));
}

// Bake each closed part before the renderer merges it with other parts of
// the same material. Joining them here would fill gaps beneath overhangs.
export function meshSolid(geometry, matrix, properties) {
  const vertices = bake(geometry.attributes.position, matrix);
  const center = new THREE.Box3().setFromPoints(vertices).getCenter(new THREE.Vector3());
  const indices = geometry.index?.array ?? Array.from(vertices.keys());
  return solid(center, vertices, indices, properties);
}
