import * as THREE from 'three';
import { bake, solid } from './staticHull.js';

export function capCollider(geometry) {
  const pos = geometry.attributes.position, indices = Array.from(geometry.index.array);
  // SphereGeometry repeats the seam vertex. Close its lower rim at the
  // underside of the radial gills so a head cannot rise through the veil.
  const last = pos.count - geometry.parameters.widthSegments - 1;
  for (let i = last; i < pos.count - 1; i++) indices.push(pos.count, i, i + 1);
  return (mushroom, matrix) => {
    const vertices = bake(pos, matrix);
    vertices.push(new THREE.Vector3(0, -0.08, 0).applyMatrix4(matrix));
    return solid(new THREE.Vector3().setFromMatrixPosition(matrix), vertices, indices, { fungal: 'cap', mushroom, surface: 'dust' });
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
      parts.push(solid(center, vertices.slice(i, i + stride + sides), indices, { fungal: 'stalk', mushroom, surface: 'dust' }));
    }
    return parts;
  };
}
