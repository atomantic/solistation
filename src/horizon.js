// Serath's sky is carried with the camera. Paint the distant landscape once,
// then use the sun and the observer's altitude to light it in the dome pass.
import * as THREE from 'three';
import { noGlow } from './builder.js';
import { fbm, rng } from './util.js';

function panorama(height, paint) {
  const c = document.createElement('canvas');
  c.width = 4096;
  c.height = height;
  const ctx = c.getContext('2d');
  // Wrap each stroke around the meridian without advancing the seed twice.
  const stroke = (path) => {
    ctx.fill(path);
    for (const offset of [-c.width, c.width]) {
      ctx.save();
      ctx.translate(offset, 0);
      ctx.fill(path);
      ctx.restore();
    }
  };
  paint(ctx, stroke, c.width);
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export function paintRidges() {
  const r = rng(2371);
  return panorama(128, (ctx, fill, width) => {
    for (let layer = 0; layer < 3; layer++) {
      const base = 97 + layer * 13;
      const tint = ctx.createLinearGradient(0, base - 41, 0, base + 10);
      tint.addColorStop(0, ['#b46d9b', '#8a528f', '#563c7b'][layer]);
      tint.addColorStop(1, ['#ffae92', '#e58e9d', '#aa6392'][layer]);
      ctx.fillStyle = tint;
      // Broad eroded towers in front of a more serrated high range.
      for (let x = 0; x < width; x += r.range(13, 42)) {
        const w = r.range(24, 98), plateau = r.range(0.14, 0.63);
        const crest = fbm(x / 210, layer + 6);
        const height = (r.range(8, 48) + 39 * (crest - 0.5)) * (1 - layer * 0.15);
        const path = new Path2D();
        path.moveTo(x - w, 128);
        for (let i = 0; i <= 32; i++) {
          const u = i / 16 - 1;
          const shoulder = Math.max(0, (Math.abs(u) - plateau) / (1 - plateau));
          const erosion = layer ? Math.pow(shoulder, 0.34) : Math.abs(u);
          const y = base - height * (1 - erosion);
          path.lineTo(x + u * w, y + (fbm(i / 5, x, 3) - 0.5) * (layer ? 7 : 15));
        }
        path.lineTo(x + w, 128);
        fill(path);
      }
    }
  });
}

// Sixteen banks and their wind-torn wisps share a single curved strip. One
// draw call, no sorting the transparent layers, no noise in the frame loop.
export function buildClouds(r) {
  const map = panorama(256, (ctx, fill, width) => {
    const wind = rng(825);
    for (let i = 0; i < 16; i++) {
      const x = (i + r.range(-0.45, 0.45)) * width / 16;
      const y = r.range(60, 205), span = r.range(130, 340);
      const height = r.range(7, 40), slope = r.range(-0.09, 0.09);
      for (let j = 0; j < 15; j++) {
        const px = x + wind.range(-span * 0.48, span * 0.48);
        const py = y + wind.range(-26, 23) + (px - x) * slope;
        const w = span * wind.range(0.25, 1.1), h = height * (j < 5 ? 1 : 0.16);
        const path = new Path2D();
        path.moveTo(px, py);
        for (let k = 0; k <= 48; k++) {
          const u = k / 48;
          const lip = Math.sin(u * Math.PI) * (0.14 + fbm(u * 7, px, 3));
          path.lineTo(px + w * u, py + u * w * slope - lip * h);
        }
        path.quadraticCurveTo(px + w * 0.47, py + w * slope / 2 + h * 0.12, px, py);
        ctx.globalAlpha = wind.range(0.10, 0.42);
        ctx.fillStyle = '#ffdda9';
        fill(path);
        ctx.save();
        ctx.translate(0, 1.5);
        ctx.fillStyle = j < 5 ? '#f99397' : '#ffe5bd';
        fill(path);
        ctx.restore();
      }
    }
  });
  const cloud = new THREE.Mesh(new THREE.CylinderGeometry(575, 575, 230, 96, 1, true),
    noGlow(new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false, side: THREE.BackSide })));
  cloud.name = 'Serath cloud banks';
  cloud.position.y = 147;
  cloud.layers.set(1);
  cloud.renderOrder = -1;
  return cloud;
}

// Latitude bands are baked as a small texture. Sample a continuous
// 2D patch in planet-local space, so the belts stay fixed when the pilot rolls.
function windBands() {
  const width = 256, height = 512;
  const data = new Uint8Array(width * height);
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const x = i / width, y = j / height;
      const swirl = fbm(x * 15, y * 24, 3) * 11;
      const streaks = fbm(x * 5, y * 174 + swirl, 4);
      const bands = Math.sin(y * 86 + swirl * 0.2);
      data[j * width + i] = 255 * (0.15 + 0.7 * streaks + 0.15 * bands);
    }
  }
  const map = new THREE.DataTexture(data, width, height, THREE.RedFormat);
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export function buildVarrel() {
  const radius = 346;
  const uniforms = {
    uTime: { value: 0 }, uAir: { value: 1 }, uSun: { value: 0.3 },
    uWind: { value: windBands() },
  };
  const sphere = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: true,
    vertexShader: /* glsl */ `
      varying vec3 vLocal, vEye, vWorldN;
      void main() {
        vLocal = normal;
        vWorldN = mat3(modelMatrix) * normal;
        vEye = cameraPosition - (modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uWind;
      uniform float uTime, uAir, uSun;
      varying vec3 vLocal, vEye, vWorldN;
      void main() {
        vec3 n = normalize(vLocal);
        // View and atmosphere both use the sphere's real world-space normal.
        vec3 world = normalize(vWorldN);
        float rim = 1. - clamp(dot(world, normalize(vEye)), 0., 1.);
        float noon = smoothstep(.32, .95, uSun);
        float lit = dot(n, normalize(vec3(-.85, .50 + uSun * .48, .12)));
        vec2 uv = .5 + vec2(n.x * .40 + .06 * sin(uTime * .043), n.y * .49);
        float wind = texture2D(uWind, uv).r;
        float latitude = n.y + .06 * (wind - .5);
        vec3 belt = mix(vec3(.24, .10, .40), vec3(.77, .20, .40), smoothstep(-.64, .64, latitude));
        float teal = 1. - smoothstep(.06, .13, abs(latitude + .25));
        belt = mix(belt, vec3(.09, .36, .55), teal * .76);
        belt = mix(belt, vec3(1., .49, .25), smoothstep(.23, .89, latitude));
        belt *= .48 + 1.14 * wind;
        belt += vec3(.25, .16, .09) * smoothstep(.60, .78, wind);
        vec3 shadow = vec3(.035, .018, .113) + .22 * belt;
        vec3 c = mix(shadow, belt, smoothstep(-.33, .80, lit));
        c += vec3(.53, .21, .09) * smoothstep(.37, .88, lit);
        // Violet air softens the far limb at noon. At dusk its edge catches fire.
        float gleam = smoothstep(-.62, .8, lit);
        c += mix(vec3(.08, .045, .32), vec3(1., .69, .42), gleam) *
             (pow(rim, 4.) * .43 + smoothstep(.84, .99, rim));
        vec3 haze = mix(vec3(.64, .20, .32), vec3(.42, .58, .96), noon);
        c = mix(c, haze, uAir * (.065 + .15 * noon + .17 * smoothstep(.0, .94, -world.y)));
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  // The material writes its true depth so only the near side of the ring
  // crosses the disc. The ring rotates with the belts and casts no ink.
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 36), noGlow(sphere));
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 1.18, radius * 2.05, 128),
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 vRing;
        void main() {
          vRing = uv * 2. - 1.;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vRing;
        void main() {
          float r = length(vRing);
          // On the far arc a whole band can shrink below one pixel.
          // Fade unresolved frequencies and widen the rim's filter there.
          float pixel = max(.0001, fwidth(r));
          float dust = smoothstep(.58, .83, r);
          float broad = 1. - smoothstep(1.6, 3.14, 145. * pixel);
          float fine = 1. - smoothstep(1.6, 3.14, 357. * pixel);
          float bands = .48 + broad * .35 * sin(r * 145.) + fine * .17 * sin(r * 357.);
          float gap = smoothstep(.009 - .5 * pixel, .014 + .5 * pixel, abs(r - .865));
          float outer = 1. - smoothstep(.95, .992, r);
          float edge = 1. - smoothstep(.005 - .5 * pixel, .005 + .5 * pixel, abs(r - .979));
          edge *= min(1., .010 / pixel);
          vec3 c = mix(vec3(.88, .23, .26), vec3(1., .76, .43), bands);
          float shadow = smoothstep(.28, .59, abs(vRing.y)) + step(vRing.x, .0);
          c *= mix(vec3(.36, .25, .60), vec3(1.), min(1., shadow));
          gl_FragColor = vec4(c + edge * .25, (.43 + bands * .56) * outer * gap * dust + edge * .90);
        }`,
    }));
  ring.rotation.x = -Math.PI / 2;
  ring.layers.set(1);
  ring.renderOrder = -1.5;
  return { mesh, uniforms, radius, ring };
}
