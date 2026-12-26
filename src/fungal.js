import * as THREE from 'three';
import { triangle } from './wildlifeHull.js';

const SKIN = 0.01;

// Bake the close-detail vertices once. The same cylinder against a closed
// surface gives true feet and head heights for walkers, hulls and shots.
function solid(fungal, mushroom, { x, y, z }, vertices, indices) {
  let r = 0, y0 = Infinity, y1 = -Infinity;
  for (const v of vertices) {
    r = Math.max(r, Math.hypot(v.x - x, v.z - z) + SKIN);
    y0 = Math.min(y0, v.y - SKIN);
    y1 = Math.max(y1, v.y + SKIN);
  }
  return {
    x, y, z, r, y0, y1, mushroom, fungal, zone: 'outdoors', surface: 'dust',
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

function bake(position, matrix) {
  return Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(matrix));
}

export function capCollider(geometry) {
  const pos = geometry.attributes.position, indices = Array.from(geometry.index.array);
  // SphereGeometry repeats the seam vertex. Close its lower rim at the
  // underside of the radial gills so a head cannot rise through the veil.
  const last = pos.count - geometry.parameters.widthSegments - 1;
  for (let i = last; i < pos.count - 1; i++) indices.push(pos.count, i, i + 1);
  return (mushroom, matrix) => {
    const vertices = bake(pos, matrix);
    vertices.push(new THREE.Vector3(0, -0.08, 0).applyMatrix4(matrix));
    return solid('cap', mushroom, new THREE.Vector3().setFromMatrixPosition(matrix), vertices, indices);
  };
}

// A single column can touch a flared root AND a tilted tip with several
// metres of empty air in between. Close short strips independently so a
// jetpack can skim the waist. All strips share their triangle indices.
export function stalkColliders(geometry, sides) {
  const stride = 2 * sides;
  const indices = Array.from(geometry.index.array.subarray(0, stride * 6));
  for (let i = 1; i < sides - 1; i++) {
    indices.push(0, i, i + 1, stride, stride + i, stride + i + 1);
  }
  return (mushroom, matrix) => {
    const vertices = bake(geometry.attributes.position, matrix), parts = [];
    for (let i = 0; i + stride < vertices.length; i += stride) {
      const center = vertices[i].clone().lerp(vertices[i + sides / 2], 0.5);
      parts.push(solid('stalk', mushroom, center, vertices.slice(i, i + stride + sides), indices));
    }
    return parts;
  };
}
