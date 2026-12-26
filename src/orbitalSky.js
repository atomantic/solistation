// Off-world panoramas. The sky follows the camera. Worlds, satellites and
// rings use real depth, while the light years beyond fit in a single dome.
import * as THREE from 'three';
import { rng } from './util.js';

// The cloud banks, oceans, mantle and gas belts all sample the same tiny
// periodic volume. Hardware interpolation keeps it seamless at both poles.
function noiseVolume(seed) {
  const rand = rng(seed);
  const bytes = new Uint8Array(64 ** 3);
  for (let i = 0; i < bytes.length; i++) bytes[i] = rand.int(0, 255);
  const tex = new THREE.Data3DTexture(bytes, 64, 64, 64);
  tex.format = THREE.RedFormat;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

const mist = /* glsl */ `
  uniform highp sampler3D field;
  uniform vec3 sun, tint;
  uniform float clock;
  float grain(vec3 p) { return texture(field, p / 64.).r; }
  float cloud(vec3 p) {
    return grain(p) * .5 + grain(p * 2.06) * .26
         + grain(p * 4.22) * .15 + grain(p * 8.8) * .09;
  }
`;

const domeFrag = /* glsl */ `
  ${mist}
  varying vec3 ray;
  uniform vec3 nebula, pole, companion;
  uniform float corona;
  uniform bool binary, aurora;
  vec3 blaze(vec3 d, vec3 axis, vec3 hue, float size) {
    vec3 q = (d - axis) / size;
    float r = length(q);
    float halo = 1. / (1. + r * r * .29);
    float ray = exp(-abs(q.y) * 21.) / (1. + r * .3);
    return hue * (halo * 1.4 + ray * .83) + vec3(1. - smoothstep(.93, 1., r));
  }
  void main() {
    vec3 d = normalize(ray);
    float lat = dot(d, pole);
    float warp = cloud(d * 3.6);
    vec3 p = d * 10. + warp * 3.;
    float f = cloud(p);
    float plume = abs(lat + (warp - .5) * .63 + (f - .5) * .32);
    float dust = cloud(p * 4. + f * 4.);
    float ribbon = exp(-plume * 7.);
    vec3 col = vec3(.005, .006, .023) + nebula * (.12 + f * f * .41);
    col += mix(nebula, tint, .37) * ribbon * (.12 + .96 * smoothstep(.32, .7, dust));
    col *= .48 + .52 * smoothstep(.23,.55, f);
    col += tint * .53 * smoothstep(.57, .78, dust) * exp(-plume * 18.);
    if (aurora) {
      float curtain = d.y - .32 + .11 * sin(5. * d.x + clock * .15) + .16 * (warp - .5);
      float waves = grain(vec3(d.x * 57. + clock * .8, d.z * 57., clock * .2));
      col += mix(vec3(.08,.93,.64), vec3(.39,.14,.9), smoothstep(.0,.12,curtain))
           * (.14 + .41 * waves) * exp(-abs(curtain) * 14.) * smoothstep(-.018,.005,curtain);
    }
    col += blaze(d, sun, tint, corona);
    if (binary) col += blaze(d, companion, vec3(.46,.68,1.), corona * .48);
    gl_FragColor = vec4(col, smoothstep(.47,.92,max(col.r,max(col.g,col.b))));
  }
`;

const planetFrag = /* glsl */ `
  ${mist}
  varying vec3 coord, outward, toEye;
  uniform vec3 sea, land;
  uniform int kind;
  void main() {
    vec3 n = normalize(outward);
    vec3 p = normalize(coord);
    float mu = max(0., dot(n, normalize(toEye)));
    float limb = 1. - mu;
    float incidence = dot(n, sun);
    float day = smoothstep(-.13, .43, incidence);
    float light = .089 + day * (.35 + max(.0, incidence) * .67);
    float detail = 1. - smoothstep(.006, .025, length(fwidth(p)));
    vec3 glow = vec3(0.);
    vec3 albedo;
    float f = cloud(p * 4.3);
    float veins = cloud(p * 14. + f * 4.);
    if (kind == 0) {
      // Gas giant. Shear around an oval storm folds the bands back on themselves.
      vec2 v = (p.xy - vec2(-.08, -.18)) * vec2(.5, 1.);
      float eddy = length(v) + (veins - .5) * .026;
      float latitude = p.y + (f - .5) * .19 + (veins - .5) * .043
                     + sin(eddy * 26.) * exp(-eddy * 13.) * v.y * 2.4;
      float belt = grain(vec3(1., latitude * 19., 1.));
      float hair = grain(vec3(2., latitude * 132., 4.));
      albedo = mix(sea, land, smoothstep(.17,.81, belt * .82 + hair * .18));
      albedo = mix(albedo, tint, .54 * smoothstep(.43,.78, veins * .64 + hair * .36));
      if (p.z > 0.) {
        albedo = mix(albedo, land * .9, 1. - smoothstep(.091,.107,eddy));
        albedo = mix(albedo, sea, 1. - smoothstep(.058,.075,eddy));
      }
    } else if (kind == 1 || kind == 2) {
      // Tidewater worlds and glaciated satellites.
      float terrain = mix(f, veins, .34);
      float coast = smoothstep(.51,.544,terrain);
      vec3 water = mix(sea, tint * .67, smoothstep(.39,.545,terrain));
      albedo = mix(water, land * (.32 + veins), coast);
      float ice = abs(p.y) + (veins - .5) * .34;
      albedo = mix(albedo, vec3(.77,.94,1.), smoothstep(.78,.86,ice));
      if (kind == 2) {
        float crack = detail * (1. - smoothstep(.002,.021,abs(veins - .5)));
        albedo *= 1. - crack * .47;
        glow = tint * .3 * crack * (1. - day);
      } else {
        float reef = detail * (1. - smoothstep(.001,.024,abs(terrain - .524)));
        glow = tint * reef * (.06 + (1. - day) * .38);
      }
      float vapor = cloud(vec3(p.x, p.y * 1.55, p.z) * 10. + f * 3. + clock * .008);
      albedo = mix(albedo, vec3(.95,.97,1.), .87 * smoothstep(.49,.69,vapor));
    } else if (kind == 3) {
      // Incandescent rock glows through the night side.
      float heat = .72 * f + .28 * veins;
      float fault = 1. - smoothstep(.001,.024,abs(veins - .5));
      float lava = smoothstep(.537,.61,heat) + fault * smoothstep(.32,.53,heat);
      glow = mix(tint, vec3(1.,.62,.09), smoothstep(.63,.77,heat)) * lava;
      albedo = mix(sea, land, veins * veins);
    } else {
      // Accretion light bends back at the photon ring.
      float lens = pow(limb, 1.3);
      gl_FragColor = vec4(vec3(.002,.001,.006) + land * lens * (.38 + f), lens);
      return;
    }
    vec3 rim = tint * pow(limb, 2.5) * (.24 + day * .98);
    vec3 col = albedo * light + glow + rim + vec3(.005,.003,.017);
    gl_FragColor = vec4(col, min(1., dot(glow + rim, vec3(.4))));
  }
`;

const ringFrag = /* glsl */ `
  varying vec3 plane;
  uniform vec3 tint, sun;
  uniform float clock;
  uniform bool core;
  void main() {
    float r = length(plane);
    float t = (r - 1.13) / .75;
    float dense = .5 + .31 * sin(t * 24.) + .12 * sin(t * 76.) + .07 * sin(t * 163.);
    float strands = .5 + .5 * sin(t * 320.);
    float ink = smoothstep(.02, .04, abs(t - .68));
    float night = step(dot(plane, sun), 0.) * (1. - smoothstep(.92, 1.08, length(cross(plane, sun))));
    vec3 col = mix(tint, vec3(1.), dense * .52) * (1. - night * .85);
    float alpha = (.33 + .51 * dense + .15 * strands) * ink;
    if (core) {
      float sparks = sin(atan(plane.z,plane.x) * 8. + 42. * r - clock * 3.);
      alpha = (.63 + .19 * sparks + .14 * strands) * (1. - smoothstep(.46,.99,t));
      col = mix(vec3(1.,.22,.027),vec3(1.,.93,.64), 1. - t);
    }
    gl_FragColor = vec4(col, alpha);
  }
`;

const shell = /* glsl */ `
  varying vec3 coord, outward, toEye;
  void main() {
    coord = position;
    outward = mat3(modelMatrix) * normal;
    vec4 world = modelMatrix * vec4(position,1.);
    toEye = cameraPosition - world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

function mesh(parent, geometry, material) {
  const body = new THREE.Mesh(geometry, material);
  body.layers.set(1);
  parent.add(body);
  return body;
}

function stars(parent, rand) {
  const positions = [], colors = [];
  const p = new THREE.Vector3();
  for (let i = 0; i < 5200; i++) {
    p.setFromSphericalCoords(2360, Math.acos(rand.range(-1, 1)), rand.range(0, 6.283));
    positions.push(p.x, p.y, p.z);
    const v = .11 + rand.next() ** 4;
    colors.push(v * rand.range(.58, 1.1), v * .88, v * rand.range(.72, 1.2));
  }
  const points = new THREE.BufferGeometry();
  points.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  points.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const dust = new THREE.Points(points, new THREE.PointsMaterial({
    size: 1.6, sizeAttenuation: false, vertexColors: true, fog: false,
    depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
  }));
  dust.layers.set(1);
  parent.add(dust);
}

export function orbitalSky(parent, sys, look) {
  const { seed, world, position, radius, tilt, ring, sea, land, binary, aurora } = look;
  const rand = rng(seed);
  const rig = new THREE.Group();
  parent.add(rig);
  const field = noiseVolume(seed);
  const sun = new THREE.Vector3(-Math.sign(position[0]) * .53, .31, -1).normalize();
  const common = {
    clock: { value: 0 }, field: { value: field }, sun: { value: sun }, tint: { value: new THREE.Color(sys.tintHex) },
  };
  const sky = mesh(rig, new THREE.SphereGeometry(2500, 40, 24), new THREE.ShaderMaterial({
    uniforms: {
      ...common,
      nebula: { value: new THREE.Color(sys.nebulaHex) },
      pole: { value: new THREE.Vector3(rand.sign() * rand.range(.25, 1.3), 1, rand.range(-.24, .25)).normalize() },
      binary: { value: !!binary }, aurora: { value: !!aurora },
      companion: { value: sun.clone().add(new THREE.Vector3(.14, -.10, .01)).normalize() },
      corona: { value: world === 'core' ? .018 : rand.range(.037, .069) },
    },
    side: THREE.BackSide, depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 ray;
      void main() {
        ray = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }
    `,
    fragmentShader: domeFrag,
  }));
  sky.renderOrder = -500;
  stars(rig, rand);

  const bodies = [];
  function planet(kind, xyz, size, axisTilt, dark, bright, rings) {
    const center = new THREE.Group();
    center.position.fromArray(xyz);
    center.scale.setScalar(size);
    center.rotation.set(.17, .04, axisTilt, 'ZXY');
    rig.add(center);
    // Light each limb from the same star position. Using the eye's direction
    // at every body would leave the near hemispheres permanently in eclipse.
    const lighting = { ...common, sun: { value: sun.clone().multiplyScalar(3800).sub(center.position).normalize() } };
    const surface = mesh(center, new THREE.SphereGeometry(1, 80, 52), new THREE.ShaderMaterial({
      uniforms: {
        ...lighting, kind: { value: ['gas', 'ocean', 'ice', 'magma', 'core'].indexOf(kind) },
        sea: { value: new THREE.Color(dark) }, land: { value: new THREE.Color(bright) },
      },
      vertexShader: shell, fragmentShader: planetFrag,
    }));
    bodies.push(surface);
    const core = kind === 'core';
    const halo = mesh(center, new THREE.SphereGeometry(1, 80, 48), new THREE.ShaderMaterial({
      uniforms: { ...lighting, core: { value: core } },
      vertexShader: shell,
      fragmentShader: /* glsl */ `
        varying vec3 outward, toEye;
        uniform vec3 tint, sun;
        uniform bool core;
        void main() {
          vec3 n = normalize(outward);
          float mu = abs(dot(n,normalize(toEye)));
          float phase = .17 + .66 * smoothstep(-.13,.66,dot(n,sun));
          float density = pow(min(1., mu * 2.73), 9.);
          gl_FragColor = vec4(tint, density * (core ? 1. : phase));
        }
      `,
      side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    halo.scale.setScalar(1.075);
    if (rings) {
      const disc = mesh(center, new THREE.RingGeometry(1.13, 1.88, 180).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
        uniforms: { ...lighting, core: { value: core } },
        vertexShader: /* glsl */ `
          varying vec3 plane;
          void main() {
            plane = normalize(mat3(modelMatrix) * position) * length(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
          }
        `,
        fragmentShader: ringFrag,
        side: THREE.DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true,
      }));
      disc.rotation.x = rings;
    }
  }
  planet(world, position, radius, tilt, sea, land, ring);
  if (sys.planets > 1) {
    const x = -Math.sign(position[0]);
    planet('ice', [x * 1110, -292, -1690], 175, -.38, sea, sys.tintHex, 0);
    if (sys.planets >= 5) planet('ocean', [x * 832, -146, -1620], 58, .49, sea, land, 0);
  }
  // A second horizon on the far side rewards turning around.
  if (sys.planets >= 3) planet('gas', [-630, -240, 1390], 410, -.39, land, sea, .25);
  return {
    update(t, eye) {
      rig.position.copy(eye);
      common.clock.value = t;
      for (const body of bodies) body.rotation.y = Math.sin(t * .007) * .68;
    },
    dispose() { field.dispose(); },
  };
}
