import * as THREE from 'three';

// Merge plain (non-interleaved, non-morph) geometries into one fresh
// BufferGeometry. Always copies, so callers may dispose the inputs afterwards.
// Returns null when the inputs are empty or their layouts differ.
export function mergeGeometries(geometries) {
  if (!Array.isArray(geometries) || geometries.length === 0) return null;
  const first = geometries[0];
  const indexed = first.index !== null;
  const names = Object.keys(first.attributes);
  const counts = new Map();
  let totalVerts = 0;
  let totalIndices = 0;
  for (const g of geometries) {
    if ((g.index !== null) !== indexed) {
      console.error('mergeGeometries: mixed indexed and non-indexed geometries');
      return null;
    }
    const keys = Object.keys(g.attributes);
    if (keys.length !== names.length) {
      console.error('mergeGeometries: attribute sets differ');
      return null;
    }
    for (const name of names) {
      const a = g.attributes[name];
      const b = first.attributes[name];
      if (!a || a.isInterleavedBufferAttribute || a.array.constructor !== b.array.constructor
        || a.itemSize !== b.itemSize || a.normalized !== b.normalized || a.gpuType !== b.gpuType) {
        console.error(`mergeGeometries: attribute "${name}" is incompatible`);
        return null;
      }
    }
    totalVerts += g.attributes.position.count;
    if (indexed) totalIndices += g.index.count;
    for (const name of names) counts.set(name, (counts.get(name) || 0) + g.attributes[name].array.length);
  }

  const merged = new THREE.BufferGeometry();
  if (indexed) {
    const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);
    let at = 0;
    let vertexOffset = 0;
    for (const g of geometries) {
      const idx = g.index;
      for (let j = 0; j < idx.count; j++) indices[at++] = idx.getX(j) + vertexOffset;
      vertexOffset += g.attributes.position.count;
    }
    merged.setIndex(new THREE.BufferAttribute(indices, 1));
  }
  for (const name of names) {
    const src = first.attributes[name];
    const out = new src.array.constructor(counts.get(name));
    let offset = 0;
    for (const g of geometries) {
      const arr = g.attributes[name].array;
      out.set(arr, offset);
      offset += arr.length;
    }
    const attr = new THREE.BufferAttribute(out, src.itemSize, src.normalized);
    if (src.gpuType !== undefined) attr.gpuType = src.gpuType;
    merged.setAttribute(name, attr);
  }
  return merged;
}

// Toon material factory. Every material shares one gradient map and one set of
// halftone uniforms so the UI can retune them all at once.
export class Toon {
  constructor({ stock = false } = {}) {
    this.stock = stock;
    this.materials = [];
    this.uniforms = {
      uHalftone: { value: 0.3 },
      uDotScale: { value: 7 },
      uSteps: { value: 3 },
    };
    this.gradient = null;
    this.setSteps(3);
  }

  static makeGradient(n) {
    const data = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 1 : i / (n - 1);
      data[i] = Math.round(255 * (0.52 + 0.48 * Math.pow(t, 0.8)));
    }
    const tex = new THREE.DataTexture(data, n, 1, THREE.RedFormat, THREE.UnsignedByteType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  }

  setSteps(n) {
    if (this.gradient && this.uniforms.uSteps.value === n) return;
    const old = this.gradient;
    this.gradient = Toon.makeGradient(n);
    this.uniforms.uSteps.value = n;
    for (const m of this.materials) m.gradientMap = this.gradient;
    if (old) old.dispose();
  }

  make(params = {}) {
    const m = new THREE.MeshToonMaterial({
      gradientMap: this.gradient,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      ...params,
    });
    const u = this.uniforms;
    const stock = this.stock;
    m.onBeforeCompile = (shader) => {
      // The scene target's alpha channel is the glow mask the bloom pass reads.
      // Lit toon surfaces only glow by their emissive term; unlit materials keep
      // alpha 1 and bloom fully.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        /* glsl */ `#include <dithering_fragment>
        #ifdef OPAQUE
          gl_FragColor.a = clamp(dot(totalEmissiveRadiance, vec3(0.5)), 0.0, 1.0);
        #endif
        `
      );
      if (stock) return;
      shader.uniforms.uHalftone = u.uHalftone;
      shader.uniforms.uDotScale = u.uDotScale;
      shader.uniforms.uSteps = u.uSteps;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <gradientmap_pars_fragment>',
        /* glsl */ `
        uniform sampler2D gradientMap;
        uniform float uHalftone;
        uniform float uDotScale;
        uniform float uSteps;
        float lilacHalftone(vec2 fragCoord, float cover) {
          if (cover <= 0.001) return 0.0;
          vec2 p = mat2(0.7071, -0.7071, 0.7071, 0.7071) * (fragCoord / uDotScale);
          vec2 c = fract(p) - 0.5;
          float d = length(c);
          float r = sqrt(cover) * 0.68;
          return 1.0 - smoothstep(r - 0.07, r + 0.07, d);
        }
        vec3 getGradientIrradiance(vec3 normal, vec3 lightDirection) {
          float dotNL = dot(normal, lightDirection);
          float t = clamp(dotNL * 0.5 + 0.5, 0.0, 0.999);
          float stepped = texture2D(gradientMap, vec2(t, 0.0)).r;
          float lower = texture2D(gradientMap, vec2(max(t - 1.0 / uSteps, 0.0), 0.0)).r;
          float band = fract(t * uSteps);
          float cover = (1.0 - smoothstep(0.0, 0.38, band)) * uHalftone;
          float m = lilacHalftone(gl_FragCoord.xy, cover);
          return vec3(mix(stepped, lower, m));
        }
        `
      );
    };
    m.customProgramCacheKey = () => (stock ? 'lilac-toon-stock' : 'lilac-toon');
    this.materials.push(m);
    // Material.clone() drops the shader hooks and the registration, so route
    // clones back through the toon so they keep the halftone, the glow mask
    // and follow setSteps().
    m.clone = () => {
      const c = this.make();
      THREE.MeshToonMaterial.prototype.copy.call(c, m);
      c.gradientMap = this.gradient;
      c.onBeforeCompile = m.onBeforeCompile;
      c.customProgramCacheKey = m.customProgramCacheKey;
      return c;
    };
    return m;
  }
}

// Keeps a material out of the bloom pass by leaving the glow mask (the scene
// target's alpha) untouched. Use it for unlit surfaces that are not light
// sources, such as painted decals and hazard stripes.
export function noGlow(material) {
  if (material.transparent) {
    material.blending = THREE.CustomBlending;
    material.blendEquation = THREE.AddEquation;
    material.blendSrc = THREE.SrcAlphaFactor;
    material.blendDst = THREE.OneMinusSrcAlphaFactor;
    material.blendSrcAlpha = THREE.ZeroFactor;
    material.blendDstAlpha = THREE.OneFactor;
  } else {
    const prev = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      prev?.call(material, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        '#include <dithering_fragment>\n gl_FragColor.a = 0.0;'
      );
    };
    material.customProgramCacheKey = () => 'lilac-noglow';
  }
  return material;
}

// Collects geometry per material and merges it into a handful of draw calls,
// plus one merged LineSegments of ink edges.
export class Builder {
  constructor({ inkColor = 0x241c2e } = {}) {
    this.groups = new Map();
    this.ink = [];
    this.inkColor = inkColor;
  }

  // Pass `track: []` to learn where the geometry lands in the merged buffers:
  // finish() pushes one { attr, start, count } per position buffer it joins.
  add(geometry, material, { ink = true, angle = 24, track = null } = {}) {
    // indexed and non-indexed geometry cannot be merged together, so keep two lists per material
    const key = geometry.index ? material : this._flatKey(material);
    if (!this.groups.has(key)) this.groups.set(key, []);
    this.groups.get(key).push(geometry);
    const edges = ink ? new THREE.EdgesGeometry(geometry, angle) : null;
    if (edges) this.ink.push(edges);
    if (track) {
      geometry.userData.track = track;
      if (edges) edges.userData.track = track;
    }
  }

  static _report(list, attr) {
    let start = 0;
    for (const g of list) {
      const count = g.attributes.position.count;
      g.userData.track?.push({ attr, start, count });
      start += count;
    }
  }

  _flatKey(material) {
    if (!this.flatKeys) this.flatKeys = new Map();
    if (!this.flatKeys.has(material)) this.flatKeys.set(material, { material, flat: true });
    return this.flatKeys.get(material);
  }

  box(w, h, d, material, x, y, z, opts = {}) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (opts.rotX) g.rotateX(opts.rotX);
    if (opts.rotZ) g.rotateZ(opts.rotZ);
    if (opts.rotY) g.rotateY(opts.rotY);
    g.translate(x, y, z);
    if (opts.matrix) g.applyMatrix4(opts.matrix);
    this.add(g, material, opts);
    return g;
  }

  cyl(rTop, rBot, h, seg, material, x, y, z, opts = {}) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, !!opts.open);
    if (opts.rotX) g.rotateX(opts.rotX);
    if (opts.rotZ) g.rotateZ(opts.rotZ);
    if (opts.rotY) g.rotateY(opts.rotY);
    g.translate(x, y, z);
    if (opts.matrix) g.applyMatrix4(opts.matrix);
    this.add(g, material, { angle: 40, ...opts });
    return g;
  }

  plane(w, h, material, x, y, z, opts = {}) {
    const g = new THREE.PlaneGeometry(w, h);
    if (opts.rotX) g.rotateX(opts.rotX);
    if (opts.rotY) g.rotateY(opts.rotY);
    g.translate(x, y, z);
    if (opts.matrix) g.applyMatrix4(opts.matrix);
    this.add(g, material, { ink: false, ...opts });
    return g;
  }

  // Merged meshes and their ink keep frustum culling on by default: a merged
  // group's bounding sphere spans all of its parts, so this only skips a
  // group that is wholly out of view (e.g. the station behind the player).
  // Pass { frustumCulled: false } for geometry displaced in a vertex shader.
  finish(parent, { layer = 0, frustumCulled = true } = {}) {
    const group = new THREE.Group();
    for (const [key, list] of this.groups) {
      const material = key.flat ? key.material : key;
      const merged = mergeGeometries(list);
      if (!merged) {
        // Mismatched attribute sets make the whole group vanish silently —
        // always surface it, or a missing surface is indistinguishable from
        // a far-away one.
        console.warn(`Builder: could not merge ${list.length} geometry(ies) for "${material?.name || 'unnamed material'}" — group dropped`);
        for (const g of list) g.dispose();
        continue;
      }
      Builder._report(list, merged.attributes.position);
      const mesh = new THREE.Mesh(merged, material);
      merged.computeBoundingSphere();
      mesh.layers.set(layer);
      mesh.frustumCulled = frustumCulled;
      group.add(mesh);
      for (const g of list) g.dispose();
    }
    if (this.ink.length) {
      const merged = mergeGeometries(this.ink);
      if (!merged) {
        console.warn(`Builder: could not merge ${this.ink.length} ink edge set(s) — ink skipped`);
        for (const g of this.ink) g.dispose();
      } else {
        Builder._report(this.ink, merged.attributes.position);
        const lines = new THREE.LineSegments(merged, new THREE.LineBasicMaterial({ color: this.inkColor }));
        merged.computeBoundingSphere();
        lines.layers.set(1); // excluded from the normal/depth pass
        lines.frustumCulled = frustumCulled;
        group.add(lines);
        for (const g of this.ink) g.dispose();
      }
    }
    this.groups.clear();
    this.ink.length = 0;
    parent.add(group);
    return group;
  }
}
