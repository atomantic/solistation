import * as THREE from 'three';

// Bake the fitted, rigid airframe before it is attached to the shuttle. Each
// 16 cm column records both surfaces, so a wing can be walked under AND landed
// on. Queries stay in ship space even after landing somewhere else or docking.
const CELL = 0.16;
export function bakeHull(root) {
  root.updateMatrixWorld(true);
  const { min, max } = new THREE.Box3().setFromObject(root);
  const width = Math.ceil((max.x - min.x) / CELL) + 1;
  const depth = Math.ceil((max.z - min.z) / CELL) + 1;
  const bottom = new Float32Array(width * depth).fill(Infinity);
  const top = new Float32Array(width * depth).fill(-Infinity);
  const point = new THREE.Vector3(), weights = new THREE.Vector3();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  function sample(x, z, y) {
    const i = z * width + x;
    bottom[i] = Math.min(bottom[i], y);
    top[i] = Math.max(top[i], y);
  }
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const { attributes: { position }, index } = mesh.geometry;
    const vertex = (v, i) => {
      v.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
      v.x = (v.x - min.x) / CELL;
      v.z = (v.z - min.z) / CELL;
      sample(Math.round(v.x), Math.round(v.z), v.y); // narrow fins and vertical edges
      const y = v.y;
      v.y = 0;
      return y;
    };
    for (let i = 0, n = index?.count ?? position.count; i < n; i += 3) {
      const ay = vertex(a, i), by = vertex(b, i + 1), cy = vertex(c, i + 2);
      const x1 = Math.max(a.x, b.x, c.x), z1 = Math.max(a.z, b.z, c.z);
      for (let z = Math.ceil(Math.min(a.z, b.z, c.z)); z <= z1; z++) {
        for (let x = Math.ceil(Math.min(a.x, b.x, c.x)); x <= x1; x++) {
          if (!THREE.Triangle.getBarycoord(point.set(x, 0, z), a, b, c, weights)) continue;
          if (weights.x >= 0 && weights.y >= 0 && weights.z >= 0) {
            sample(x, z, weights.x * ay + weights.y * by + weights.z * cy);
          }
        }
      }
    }
  });
  return (x, z, margin) => {
    const x0 = Math.max(0, Math.ceil((x - margin - min.x) / CELL));
    const x1 = Math.min(width - 1, Math.floor((x + margin - min.x) / CELL));
    const z0 = Math.max(0, Math.ceil((z - margin - min.z) / CELL));
    const z1 = Math.min(depth - 1, Math.floor((z + margin - min.z) / CELL));
    let y0 = Infinity, y1 = -Infinity;
    for (let j = z0; j <= z1; j++) {
      for (let i = j * width + x0; i <= j * width + x1; i++) {
        y0 = Math.min(y0, bottom[i]);
        y1 = Math.max(y1, top[i]);
      }
    }
    return y1 >= y0 ? { y0, y1 } : null;
  };
}

// The common walkable interior is hollow, even while the GLB is loading.
// Carve the hatch only below its header and leave the roof continuous.
export function hullSpan(profile, x, z, margin) {
  const skin = profile?.(x, z, margin);
  if (x < -8.9 - margin || x > 8.95 + margin || Math.abs(z) > 3.2 + margin) return skin;
  const cabin = x > -8.6 + margin && x < 8.9 - margin && Math.abs(z) < 2.55 - margin;
  const door = x > 0.3 + margin && x < 2.3 - margin && z >= 2.55 - margin;
  return { y0: door ? 2.4 : cabin ? 3.2 : -2, y1: Math.max(3.45, skin?.y1 ?? 0) };
}
