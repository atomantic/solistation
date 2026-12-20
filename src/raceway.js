import * as THREE from 'three';
import { rng, lerp } from './util.js';
import { Builder } from './builder.js';

const solid = color => new THREE.MeshBasicMaterial({ color });
const tau = 2 * Math.PI;

function makeGate() {
  const b = new Builder();
  const steel = solid(0x312153), trim = solid(0xfdf1df);
  const lit = solid(0x71ffff);
  const arc = (r, thickness, start, span, material) => {
    b.add(new THREE.TorusGeometry(r, thickness, 6, Math.ceil(span * 14), span).rotateZ(start), material, { ink: false });
  };
  arc(1.04, .053, 0, tau, steel);
  arc(.99, .036, 0, tau, lit);
  arc(.95, .009, 0, tau, trim);
  for (let j = 0; j < 8; j++) {
    const a = tau * j / 8;
    arc(1.095, .022, a + .11, .56, trim);
    arc(1.16, .032, a - .18, .36, lit);
    b.box(.23, .13, .25, steel, 1.07 * Math.cos(a), 1.07 * Math.sin(a), 0, { rotZ: a, ink: false });
    b.box(.14, .055, .28, trim, 1.06 * Math.cos(a), 1.06 * Math.sin(a), 0, { rotZ: a, ink: false });
    arc(.35, .008, a + .14, .47, lit);
  }
  const ring = b.finish(new THREE.Group());
  return { ring, lit };
}

// Build the scenery in short sections so the renderer can cull past and
// distant pieces. The open centre lane spans the full steering envelope, so
// nothing is placed inside |x| < 36 below the lane ceiling.
function kitMaterials(palette) {
  return {
    rock: new THREE.MeshLambertMaterial({ color: palette.rock, flatShading: true }),
    cap: new THREE.MeshLambertMaterial({ color: palette.cap, flatShading: true }),
    dark: solid(palette.dark), light: solid(palette.light), crystal: solid(palette.crystal),
    water: solid(palette.water), streak: solid(palette.streak),
  };
}

function lampPosts(b, r, m) {
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const x = side * 36, z = -40 * i, y = r.range(-26, 12);
      b.cyl(1, 2, 164, 6, m.dark, x, y - 82, z, { ink: false });
      for (let k = 0; k < 3; k++) b.cyl(1.3, 1.3, .66, 6, m.light, x, y - 2 * k, z, { ink: false });
      b.cyl(.11, .11, 8, 6, m.dark, x, y + 4, z, { ink: false });
      b.box(.6, .6, .6, m.light, x, y + 8, z, { ink: false });
    }
  }
}

function floor(b, r, m, litter = m.rock, accent = m.cap) {
  b.box(320, 1, 320, m.water, 0, -50, -160, { ink: false });
  for (let j = 0; j < 200; j++) {
    b.box(r.range(1, 13), .1, r.range(.2, .8), j % 5 ? litter : accent, r.range(-80, 80), -49.46, -r.next() * 320, { ink: false });
  }
}

const KITS = {
  // Classic: flat-topped spires with crystal tips either side of the lane.
  canyon(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 15; i++) {
        const radius = r.range(6, 30), x = (r.range(42, 117) + radius) * side;
        const y = r.range(-38, 39), z = r.range(-320, 0);
        for (let j = 0; j < 6; j++) {
          const px = x + r.range(-radius, radius) * .64;
          const pz = z + r.range(-radius, radius);
          const h = y - r.range(0, 16), size = radius * r.range(.27, .58);
          b.cyl(size, size * 1.4, 180, 6, m.rock, px, h - 90, pz, { ink: false });
          b.cyl(size * .97, size, 1.5, 6, m.cap, px, h, pz, { ink: false });
          if (j < 3) b.cyl(0, 2.2, 15, 5, m.crystal, px, h + 7, pz, { rotZ: r.range(-.3, .3), ink: false });
        }
      }
    }
    lampPosts(b, r, m);
    floor(b, r, m);
  },
  // Gale: floating islands at every height over a sea of cloud, with
  // pennant masts that show which way the wind is pulling.
  islands(b, r, m) {
    for (let i = 0; i < 34; i++) {
      const high = i % 3 === 0;
      const size = r.range(5, high ? 10 : 22);
      const x = high ? r.range(-120, 120) : r.sign() * r.range(44 + size, 140);
      const y = high ? r.range(42, 78) : r.range(-30, 42), z = r.range(-320, 0);
      b.cyl(size, size * .18, size * r.range(1.1, 1.8), 7, m.rock, x, y - size * .7, z, { ink: false, rotY: r.next() });
      b.cyl(size * 1.02, size, 1.2, 7, m.cap, x, y, z, { ink: false });
      for (let k = 0; k < 3; k++) {
        const a = r.next() * tau, d = r.range(0, size * .6);
        b.cyl(0, r.range(1.2, 2.6), r.range(4, 9), 5, m.crystal, x + d * Math.cos(a), y + 3, z + d * Math.sin(a), { ink: false });
      }
      if (i % 4 === 1) {
        b.cyl(.15, .15, 14, 5, m.dark, x, y + 7, z, { ink: false });
        b.box(5, 1.6, .1, m.light, x + 2.5, y + 12.5, z, { ink: false });
      }
    }
    // A cloud sea: overlapping lumpy billows over a pale base.
    b.box(320, 1, 320, m.cap, 0, -50, -160, { ink: false });
    for (let j = 0; j < 160; j++) {
      const g = new THREE.IcosahedronGeometry(r.range(6, 15), 1).scale(r.range(1.2, 2), r.range(.5, .8), 1);
      g.translate(r.range(-130, 130), -50 + r.range(0, 4), -r.next() * 320);
      b.add(g, j % 3 ? m.light : m.streak, { ink: false });
    }
  },
  // Drift: a field of tilted crystal shards growing out of dark scree, with
  // a few shards hanging loose in the air like the gates.
  shards(b, r, m) {
    for (let i = 0; i < 44; i++) {
      const loose = i % 5 === 0;
      const x = loose ? r.range(-110, 110) : r.sign() * r.range(42, 135);
      const y = loose ? r.range(30, 60) : r.range(-50, -10), z = r.range(-320, 0);
      const h = r.range(10, loose ? 18 : 64), w = h * r.range(.1, .2);
      const g = new THREE.OctahedronGeometry(1, 0).scale(w, h, w)
        .rotateZ(loose ? r.range(-.5, .5) : -Math.sign(x) * r.range(.05, .5)).rotateX(r.range(-.3, .3));
      g.translate(x, y + (loose ? 0 : h * .6), z);
      b.add(g, i % 3 ? m.crystal : m.light, { ink: false });
      if (!loose) b.cyl(w * 2.2, w * 3.4, 6, 6, m.rock, x, y - 1, z, { ink: false });
    }
    for (let i = 0; i < 26; i++) {
      const x = r.sign() * r.range(40, 120), z = r.range(-320, 0), s = r.range(4, 14);
      const g = new THREE.DodecahedronGeometry(s, 0).scale(1.3, .6, 1);
      g.translate(x, -46 + s * .3, z);
      b.add(g, i % 2 ? m.rock : m.cap, { ink: false });
    }
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
  },
  // Blackout: a skyline of tall dark masts with lit window bands and beacon
  // lamps, the only light along the night lane.
  towers(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 20; i++) {
        const w = r.range(4, 11), x = side * (r.range(42, 130) + w), z = r.range(-320, 0);
        const top = r.range(-10, 60);
        b.box(w, top + 140, w, m.rock, x, (top - 140) / 2, z, { ink: false });
        b.box(w * 1.06, 1.2, w * 1.06, m.cap, x, top, z, { ink: false });
        for (let k = 0; k < 5; k++) {
          if (r.chance(.4)) continue;
          b.box(w * 1.02, .5, w * 1.02, m.light, x, top - 6 - k * r.range(5, 11), z, { ink: false });
        }
        b.cyl(.12, .12, 6, 4, m.dark, x, top + 3, z, { ink: false });
        b.box(.9, .9, .9, m.crystal, x, top + 6.4, z, { ink: false });
      }
    }
    lampPosts(b, r, m);
    floor(b, r, m, m.dark, m.light);
  },
  // Pulse: slender beacon masts with a single bright cap each, rising over a
  // dark floor ringed with faint light panels — the breathing ring's own
  // beacons, distinct from Towers' windowed skyline and the canyon's
  // flat-topped spires.
  beacons(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 16; i++) {
        const w = r.range(3, 7), top = r.range(-20, 58);
        const x = side * (r.range(44, 118) + w), z = r.range(-320, 0);
        b.cyl(w * .55, w, top + 130, 6, m.rock, x, (top - 130) / 2, z, { ink: false });
        b.cyl(w * .62, w * .55, 2.2, 6, m.cap, x, top, z, { ink: false });
        b.box(1.5, 1.5, 1.5, m.crystal, x, top + 2.4, z, { ink: false });
        for (let k = 0; k < 4; k++) {
          if (r.chance(.35)) continue;
          b.cyl(w * .58, w * .58, .6, 6, m.light, x, top - 8 - k * r.range(7, 13), z, { ink: false });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 140; j++) {
      b.box(r.range(1.5, 9), .1, r.range(.2, .6), j % 4 ? m.streak : m.light, r.range(-85, 85), -49.46, -r.next() * 320, { ink: false, rotY: r.range(-.5, .5) });
    }
  },
  // Surge: stacked cantilevered slabs perched on slender masts over a floor
  // of racing light streaks — the surging pace made visible, distinct from
  // Towers' windowed skyline and Beacons' slender capped masts, and from the
  // canyon's flat-topped spires.
  surges(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const w = r.range(4, 9), top = r.range(-24, 46);
        const x = side * (r.range(45, 118) + w), z = r.range(-320, 0);
        b.cyl(w * .28, w * .6, top + 120, 6, m.rock, x, (top - 120) / 2, z, { ink: false });
        for (let k = 0; k < 5; k++) {
          if (r.chance(.3)) continue;
          const y = top - 6 - k * r.range(7, 12);
          b.box(w * r.range(1.7, 2.7), 1.5, w * .9, k % 2 ? m.cap : m.light, x + r.range(-2, 2), y, z, { rotZ: r.range(-.16, .16), ink: false });
        }
        b.box(2.2, 2.2, 2.2, m.crystal, x, top + 1.8, z, { ink: false });
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 150; j++) {
      b.box(r.range(2, 12), .1, r.range(.2, .6), j % 4 ? m.streak : m.crystal, r.range(-85, 85), -49.46, -r.next() * 320, { ink: false, rotY: r.range(-.6, .6) });
    }
  },
  // Reversal: mirrored slab platforms floating in the sky over a polished
  // floor — one thin slab with a bright polished cap and a tiny beacon per
  // platform, deliberately floating and calm rather than the stacked
  // cantilevers of Surge, the slender capped masts of Pulse or the shard-field
  // of Drift.
  mirror(b, r, m) {
    for (let i = 0; i < 22; i++) {
      const w = r.range(9, 22);
      const x = r.sign() * r.range(44, 120), z = r.range(-320, 0), y = r.range(-18, 58);
      const tilt = r.range(-.22, .22);
      b.box(w, 1.5, w * r.range(.72, 1.05), m.rock, x, y, z, { rotY: tilt, ink: false });
      b.box(w * .76, .9, w * .6, m.cap, x, y + 1.15, z, { rotY: tilt, ink: false });
      b.box(1.1, 1.1, 1.1, m.crystal, x + r.range(-w * .32, w * .32), y + 2.3, z, { ink: false });
      if (i % 3 === 0) {
        // A small mirrored down-light beneath the slab, as if the world were seen in it.
        b.box(w * .6, .12, w * .48, m.light, x, y - 1.05, z, { rotY: tilt, ink: false });
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 160; j++) {
      b.box(r.range(2, 11), .1, r.range(.2, .6), j % 4 ? m.streak : m.light, r.range(-88, 88), -49.46, -r.next() * 320, { ink: false, rotY: r.range(-.6, .6) });
    }
  },
  // Downdraft: hanging funnels — slender masts carrying dark cone-shaped
  // funnels that flare down, with a bright throat ring and falling light
  // beneath each, over a dark floor of thin rain streaks. Like Pulse's
  // beacons there is no windowed skyline, like Mirror's slabs the masses
  // hang high and calm, but the air itself is in motion: a sinking column
  // of falling light instead of a breathing cap.
  funnels(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 11; i++) {
        const x = side * r.range(45, 118), z = r.range(-320, 0), top = r.range(26, 62);
        const w = r.range(3.5, 7.5);
        b.cyl(w * .3, w * .46, top + 84, 6, m.dark, x, (top - 84) / 2, z, { ink: false });
        const g = new THREE.ConeGeometry(w * 2.0, w * 2.6, 7);
        g.translate(x, top - w * 1.3, z);
        b.add(g, i % 2 ? m.rock : m.cap, { ink: false });
        b.box(w * 1.35, .6, w * 1.35, m.crystal, x, top - w * 2.6, z, { ink: false });
        for (let k = 0; k < 3; k++) {
          b.box(.5, r.range(7, 18), .5, k % 2 ? m.light : m.crystal,
            x + r.range(-w * 1.1, w * 1.1), top - w * 2.6 - r.range(5, 24), z + r.range(-3, 3), { ink: false });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      b.box(r.range(.4, 1.1), r.range(3, 15), r.range(.2, .6), j % 4 ? m.streak : m.light,
        r.range(-90, 90), -49 + r.range(0, 1.4), -r.next() * 320, { ink: false, rotZ: r.range(-.06, .06) });
    }
  },
  // Echo: slender masts carrying stacked concentric echo rings that
  // step down the mast — the stored command replayed as a shelf of glowing
  // discs — over a dark floor of faint radiowave streaks. Like Beacons
  // there is no windowed skyline and like Fumes the masses stay calm,
  // but the rings read as sound hanging in the air rather than a spire.
  echoes(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 13; i++) {
        const x = side * r.range(45, 116), z = r.range(-320, 0), top = r.range(-18, 52);
        const w = r.range(2.6, 4.6);
        b.cyl(w * .45, w, top + 120, 6, m.rock, x, (top - 120) / 2, z, { ink: false });
        for (let k = 0; k < 4; k++) {
          const radius = (2.9 - k * .52) * w * .5;
          const g = new THREE.TorusGeometry(radius, .34 + .11 * k, 5, 18);
          g.rotateX(Math.PI / 2);
          g.translate(x, top + 2.4 + k * 2.4, z);
          b.add(g, k % 2 ? m.crystal : m.light, { ink: false });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 160; j++) {
      b.box(r.range(2, 10), .1, r.range(.2, .6), j % 4 ? m.streak : m.light, r.range(-85, 85), -49.46, -r.next() * 320, { ink: false, rotY: r.range(-.6, .6) });
    }
  },
  // Static: slender dark antennas carrying short crackling arc segments over
  // a dark floor of thin vertical bars — the buzzing field made visible,
  // distinct from Beacons' calm capped masts, Echoes' stacked rings and the
  // funnels' cones. Like Echoes there is no windowed skyline; like Downdraft
  // the masses stay calm; the bars read as crackle, not spires.
  static(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 15; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-14, 54);
        const w = r.range(1.1, 2.1);
        b.cyl(w * .42, w * .62, top + 110, 5, m.rock, x, (top - 110) / 2, z, { ink: false });
        // a crackling arc: two short stubs straddling the tip, like a buzz
        b.box(.3, .3, 1.8, m.crystal, x + r.range(-2.4, 2.4), top + 1.1, z + r.range(-2.4, 2.4), { rotX: r.range(-.5, .5), ink: false });
        b.box(.3, .3, 1.3, m.light, x + r.range(-2.4, 2.4), top + 2.6, z + r.range(-2.4, 2.4), { rotX: r.range(-.5, .5), ink: false });
        b.box(1.3, 1.3, 1.3, m.crystal, x, top + 4.0, z, { rotY: r.range(-.6, .6), ink: false });
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 170; j++) {
      b.box(r.range(.5, 1.1), r.range(3, 12), r.range(.2, .6), j % 4 ? m.streak : m.crystal,
        r.range(-88, 88), -50 + r.range(.2, 1.4), -r.next() * 320, { ink: false, rotZ: r.range(-.2, .2) });
    }
  },
  // Fray: slender masts carrying fine hanging threads — a swarm of thin
  // vertical strands with a tiny bright knot at the tip, over a dark floor
  // of fine vertical stitches — the frayed window made visible. Like Static
  // there is no windowed skyline, but the masses carry no arcs: the threads
  // themselves are the decoration, hanging slack under the tip.
  frays(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 13; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-10, 44);
        const w = r.range(1.6, 3.2);
        b.cyl(w * .28, w * .46, top + 100, 5, m.dark, x, (top - 100) / 2, z, { ink: false });
        for (let k = 0; k < 3; k++) {
          const sx = x + r.range(-2.6, 2.6), sz = z + r.range(-2.6, 2.6);
          const len = r.range(6, 17);
          b.box(.18, len, .18, k % 2 ? m.crystal : m.light, sx, top - 1 - len / 2, sz, { rotX: r.range(-.12, .12), rotZ: r.range(-.12, .12), ink: false });
        }
        b.box(1.1, 1.1, 1.1, m.crystal, x, top + 1.2, z, { ink: false });
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      b.box(r.range(.3, .75), r.range(2.5, 11), r.range(.2, .5), j % 4 ? m.streak : m.light,
        r.range(-88, 88), -50 + r.range(.2, 1.4), -r.next() * 320, { ink: false, rotZ: r.range(-.2, .2) });
    }
  },
  // Tether: slender mooring masts carrying a transverse taut bar across the
  // top with a small hanging buoy pod beneath — the harness made visible —
  // over a dark floor of long thin horizontal wave streaks. Like Fray there
  // is no windowed skyline; the masses stay calm; the taut bar and pod are
  // the decoration, so the masts read as moorings rather than threads.
  tethers(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 13; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 46);
        const w = r.range(1.6, 3.0);
        b.cyl(w * .30, w * .5, top + 96, 5, m.dark, x, (top - 96) / 2, z, { ink: false });
        // A transverse taut bar across the top, with a tiny bright float.
        b.box(w * 2.6, .55, .55, m.cap, x, top + .4, z, { rotY: r.range(-.18, .18), ink: false });
        b.cyl(.16, .16, 2.6, 5, m.dark, x + r.range(-w, w), top - 2.2, z, { ink: false });
        b.box(.8, .8, .8, i % 2 ? m.crystal : m.light, x + r.range(-w, w), top - 4.1, z, { ink: false });
        b.box(1.0, 1.0, 1.0, m.crystal, x, top + 1.6, z, { rotY: r.range(-.6, .6), ink: false });
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      const len = r.range(4, 16);
      b.box(len, .1, r.range(.2, .6), j % 4 ? m.streak : m.light,
        r.range(-88, 88), -50 + r.range(.2, 1.3), -r.next() * 320, { ink: false, rotY: r.range(-.22, .22) });
    }
  },
  // Thermal: slender masts carrying a rising shaft of light — a bright core
  // running up the spine with a small twin-fin arrowhead at the tip — over a
  // dark floor of thin vertical rising streaks. Like Funnels there is no
  // windowed skyline and like Beacons the masses stay calm, but the current
  // itself is the decoration: the masses rise instead of fall.
  thermals(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(26, 62);
        const w = r.range(2.0, 3.6);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // A bright core running up the spine of the mast.
        b.box(w * .34, top + 66, w * .34, i % 2 ? m.light : m.crystal, x, (top - 66) / 2 + 18, z, { ink: false });
        // A twin-fin arrowhead at the tip, pointing up the current.
        b.box(w * 1.6, .5, .5, m.cap, x, top + 2.0, z, { rotZ: .46, ink: false });
        b.box(w * 1.6, .5, .5, m.cap, x, top + 2.0, z, { rotZ: -.46, ink: false });
        b.box(1.0, 1.0, 1.0, m.crystal, x, top + 5.2, z, { rotY: r.range(-.6, .6), ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.4, r.range(6, 15), .4, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(3, 16), z + r.range(-2.5, 2.5), { ink: false });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      b.box(r.range(.4, 1.0), r.range(3, 14), r.range(.2, .6), j % 4 ? m.streak : m.crystal,
        r.range(-88, 88), -50 + r.range(.2, 1.5), -r.next() * 320, { ink: false, rotZ: r.range(-.06, .06) });
    }
  },
  // Drain: slender mooring masts carrying a depleting shaft of light — a
  // bright core running the spine with a small downward nozzle at the tip —
  // over a dark floor of thin falling light streaks. Like Funnels there is no
  // windowed skyline and like Tethers the masses stay calm, but the current
  // itself reads as draining: the shaft runs down rather than up, and the
  // light beneath the tip falls rather than rises.
  drains(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 48);
        const w = r.range(2.0, 3.4);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // A bright core running the length of the spine, narrowing toward the tip.
        b.cyl(.4, w * .34, top + 66, 5, i % 2 ? m.light : m.crystal, x, (top - 66) / 2 + 16, z, { ink: false });
        // A small downward nozzle at the tip, reading the tank running dry.
        b.box(w * 1.7, .5, .5, m.cap, x, top + 1.0, z, { rotZ: .46, ink: false });
        b.box(w * 1.7, .5, .5, m.cap, x, top + 1.0, z, { rotZ: -.46, ink: false });
        b.box(1.0, 1.0, 1.0, m.crystal, x, top + 3.4, z, { rotY: r.range(-.6, .6), ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.4, r.range(5, 13), .4, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(3, 15), z + r.range(-2.5, 2.5), { ink: false });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      b.box(r.range(.4, 1.0), r.range(3, 13), r.range(.2, .6), j % 4 ? m.streak : m.crystal,
        r.range(-88, 88), -50 + r.range(.2, 1.5), -r.next() * 320, { ink: false, rotZ: r.range(-.06, .06) });
    }
  },
  // Heat: slender masts carrying a stacked chain of glowing cells — a
  // bright segmented ladder down the spine with a small fanning flare at
  // the tip — over a dark floor of rising ember streaks. Like Thermals
  // there is no windowed skyline and like Drains the masses stay calm,
  // but the chain itself is the decoration: where Thermals carries a single
  // rising shaft, Heat carries a ladder of light cells, so the streak the
  // kite builds is visible at a glance rather than the current itself.
  heats(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 48);
        const w = r.range(1.8, 3.0);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // A bright segmented ladder of chain cells running down the spine.
        const cells = 3 + Math.floor(r.next() * 3);
        for (let k = 0; k < cells; k++) {
          const cy = top - r.range(6, 40);
          b.box(w * .74, r.range(2.4, 4.4), w * .74, k % 2 ? m.crystal : m.light, x, cy, z, { ink: false });
        }
        // A small fanning flare at the tip, like heat rising off the collar.
        b.box(w * 1.9, .5, .5, m.cap, x, top + 1.1, z, { rotZ: .46, ink: false });
        b.box(w * 1.9, .5, .5, m.cap, x, top + 1.1, z, { rotZ: -.46, ink: false });
        b.box(1.1, 1.1, 1.1, m.crystal, x, top + 2.9, z, { rotY: r.range(-.6, .6), ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.45, r.range(5, 14), .45, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(2, 14), z + r.range(-2.5, 2.5), { ink: false });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      b.box(r.range(.4, 1.0), r.range(3, 13), r.range(.2, .55), j % 4 ? m.streak : m.crystal,
        r.range(-88, 88), -50 + r.range(.2, 1.5), -r.next() * 320, { ink: false, rotZ: r.range(-.05, .05) });
    }
  },
  // Crescendo: slender masts carrying a rising staircase of light steps —
  // bright boxes stepping up the spine and growing wider toward the tip —
  // over a dark floor of thin forward-leaning speed-line streaks, the build-up
  // toward the finish made visible. Like heats there is no windowed skyline and
  // like drains the masses stay calm, but the staircase itself is the
  // decoration: where heats carries a segmented chain, crescendo carries an
  // ascent, so the kite's own build-up is visible in the scenery rather than
  // the streak itself.
  stairs(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 48);
        const w = r.range(1.8, 3.0);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // A rising staircase of light steps up the spine, wider and brighter
        // toward the tip — the crescendo itself.
        const steps = 4 + Math.floor(r.next() * 3);
        for (let k = 0; k < steps; k++) {
          const sy = top - r.range(8, 42);
          const sw = w * (.68 + k * .12);
          b.box(sw, r.range(2.2, 3.6), sw, k % 2 ? m.crystal : m.light, x, sy, z, { ink: false });
        }
        // A small forward-leaning crest at the tip — the kite running hot.
        b.box(w * 1.9, .5, .5, m.cap, x, top + 1.2, z, { rotZ: .44, ink: false });
        b.box(w * 1.9, .5, .5, m.cap, x, top + 1.2, z, { rotZ: -.44, ink: false });
        b.box(1.1, 1.1, 1.1, m.crystal, x, top + 2.9, z, { rotY: r.range(-.6, .6), ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.45, r.range(5, 14), .45, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(2, 14), z + r.range(-2.5, 2.5), { ink: false });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      b.box(r.range(.4, 1.0), r.range(2.5, 11), r.range(.2, .5), j % 4 ? m.streak : m.crystal,
        r.range(-88, 88), -50 + r.range(.2, 1.5), -r.next() * 320, { ink: false, rotX: r.range(-.32, .32) });
    }
  },
  // Swell: slender masts carrying a rolling swell — a series of bright crest
  // slabs stepping up and down the spine like a wave cresting — over a dark
  // floor of thin forward-leaning speed streaks, the lane's own rolling
  // motion made visible. Like heats there is no windowed skyline and like
  // drains the masses stay calm, but the swell itself is the decoration:
  // where heats carries a ladder of cells, swell carries a row of crest
  // slabs breathing the wave up and down, so the motion the gates ride is
  // legible at a glance rather than the streak itself.
  swells(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 48);
        const w = r.range(1.8, 3.0);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // A rolling swell up the spine — bright crest slabs stepping up and
        // down like a wave cresting, alternating in height and width.
        const crests = 4 + Math.floor(r.next() * 3);
        for (let k = 0; k < crests; k++) {
          const sy = top - r.range(6, 40);
          const lift = Math.sin(k * 1.35 + r.next() * .8) * 3.2;
          const sw = w * (1.0 + k * .14);
          b.box(sw, r.range(1.4, 2.4), sw * 1.35, k % 2 ? m.crystal : m.light, x, sy + lift, z, { rotZ: lift * .05, ink: false });
        }
        // A small crest at the tip — the kite cresting the wave.
        b.box(w * 2.0, .5, .5, m.cap, x, top + 1.1, z, { rotZ: .42, ink: false });
        b.box(w * 2.0, .5, .5, m.cap, x, top + 1.1, z, { rotZ: -.42, ink: false });
        b.box(1.1, 1.1, 1.1, m.crystal, x, top + 2.8, z, { rotY: r.range(-.6, .6), ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.45, r.range(5, 14), .45, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(2, 14), z + r.range(-2.5, 2.5), { ink: false });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      b.box(r.range(.4, 1.0), r.range(2.5, 11), r.range(.2, .5), j % 4 ? m.streak : m.crystal,
        r.range(-88, 88), -50 + r.range(.2, 1.5), -r.next() * 320, { ink: false, rotX: r.range(-.32, .32) });
    }
  },
  // Gyre: slender masts carrying a spiralling staircase — bright slabs
  // stepping up the spine, each rotated a little farther about the mast than
  // the last, like a spool of thread — over a dark floor of thin forward-
  // leaning speed streaks, the turning field made visible. Distinct from
  // heats' segmented ladder, stairs' flat ascent and swells' rolling crest:
  // here the slabs turn like a ratchet around the spine, so the kite's own
  // rotation is the decoration rather than the streak itself.
  gyres(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 48);
        const w = r.range(1.8, 3.0);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // A spiralling staircase of slabs climbing the spine, each rotated
        // further around the mast than the last — the spool's own wind.
        const rungs = 5 + Math.floor(r.next() * 3);
        for (let k = 0; k < rungs; k++) {
          const sy = top - r.range(7, 42);
          const spin = k * 1.15 + r.next() * .4;
          const sw = w * (.74 + k * .1);
          b.box(sw, r.range(1.7, 2.6), sw * 2.2, k % 2 ? m.crystal : m.light, x, sy, z, { rotY: spin, ink: false });
        }
        // A small spinning wheel cap at the tip — the field turning.
        b.cyl(w * .9, w * .9, .72, 8, m.cap, x, top + 1.5, z, { rotX: Math.PI / 2, ink: false });
        b.box(1.0, 1.0, 1.0, m.crystal, x, top + 3.3, z, { rotY: r.range(-.6, .6), ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.45, r.range(5, 14), .45, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(2, 14), z + r.range(-2.5, 2.5), { ink: false });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      b.box(r.range(.4, 1.0), r.range(2.5, 11), r.range(.2, .5), j % 4 ? m.streak : m.crystal,
        r.range(-88, 88), -50 + r.range(.2, 1.5), -r.next() * 320, { ink: false, rotX: r.range(-.32, .32) });
    }
  },
  // Stall: slender masts carrying a drooping windsock — a short crank arm
  // toward the lane with a tapered sock hanging dead down, like a flag with
  // no wind left to stream it — over a dark floor of still vertical streaks,
  // the wing losing lift made visible. Distinct from frays' slack hanging
  // threads (a thread swings slack; the sock drops dead straight) and from
  // drains' falling nozzle (the sock drops, but it is the lift that is gone,
  // not the tank running dry) — here the sock stands still and the floor
  // streaks do not lean, so the whole canyon reads as a held breath.
  stalls(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 48);
        const w = r.range(1.8, 3.0);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // A short crank arm toward the lane, carrying the drooping sock.
        const dir = side > 0 ? -1 : 1;
        const arm = w * 2.0;
        b.box(arm, .42, .42, m.dark, x + dir * arm * .45, top + .4, z, { ink: false });
        // The drooping sock — a tapered cone hanging dead down from the
        // arm's tip, swinging nowhere, like a flag with no wind at all.
        const tipX = x + dir * arm * .9;
        b.cyl(.64, .16, 3.4, 6, i % 2 ? m.crystal : m.light, tipX, top - 1.7, z, { ink: false });
        // A small ball cap on the spine — the sock's own mooring.
        b.box(1.0, 1.0, 1.0, m.cap, x, top + 2.1, z, { rotY: r.range(-.6, .6), ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.45, r.range(5, 14), .45, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(2, 14), z + r.range(-2.5, 2.5), { ink: false });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      b.box(r.range(.4, 1.0), r.range(2.5, 11), r.range(.2, .5), j % 4 ? m.streak : m.crystal,
        r.range(-88, 88), -50 + r.range(.2, 1.5), -r.next() * 320, { ink: false });
    }
  },
  // Snag: slender masts carrying a taut line with a small ring at the
  // tip — the kite's line catching on a spur, like a lasso caught on a
  // hook — over a dark floor of fine torn streaks. Distinct from frays'
  // slack hanging threads (a thread swings slack) and from stalls' drooping
  // windsock (a slack flag with no wind left to stream it) and tethers'
  // taut bar (a harness across the lane): the line here is straight and
  // taut, but it is a catch — the ring at the tip is the snag itself,
  // not the load.
  snags(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 48);
        const w = r.range(1.8, 3.0);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // A short crank arm toward the lane, carrying the taut line.
        const dir = side > 0 ? -1 : 1;
        const arm = w * 2.0;
        b.box(arm, .42, .42, m.dark, x + dir * arm * .45, top + .4, z, { ink: false });
        // The taut line — a thin strand dropping off the arm's tip.
        const tipX = x + dir * arm * .9;
        b.cyl(.055, .055, 3.2, 4, m.light, tipX, top - 1.45, z, { rotZ: dir * .07, ink: false });
        // The ring at the line's end — the snag itself, a mooring catching
        // the kite's own line, hanging taut at the bottom of the strand.
        const ring = new THREE.TorusGeometry(.95, .16, 5, 12).rotateY(Math.PI / 2);
        ring.translate(tipX, top - 3.6, z);
        b.add(ring, i % 2 ? m.crystal : m.cap, { ink: false });
        // A small mooring cap on the spine — the line's own anchor.
        b.box(1.0, 1.0, 1.0, m.cap, x, top + 2.1, z, { rotY: r.range(-.6, .6), ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.45, r.range(5, 14), .45, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(2, 14), z + r.range(-2.5, 2.5), { ink: false });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      b.box(r.range(.4, 1.0), r.range(2.5, 11), r.range(.2, .5), j % 4 ? m.streak : m.crystal,
        r.range(-88, 88), -50 + r.range(.2, 1.5), -r.next() * 320, { ink: false, rotX: r.range(-.32, .32) });
    }
  },
  // Knot: slender masts carrying a taut line with a fat braided knot at
  // the tip — the kite's own line tangled caught on the nearest spur — over
  // a dark floor of fine lashed streaks, the dead-weight drag made visible.
  // Distinct from snags' thin ring (a catch) and from frays' slack hanging
  // threads (a thread swings slack) and stalls' drooping windsock (a slack
  // flag with no lift to stream it): the line here is straight and held,
  // and the knot at the tip is fat and braided, not a ring.
  knots(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 48);
        const w = r.range(1.8, 3.0);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // A short crank arm toward the lane, carrying the taut line.
        const dir = side > 0 ? -1 : 1;
        const arm = w * 2.0;
        b.box(arm, .42, .42, m.dark, x + dir * arm * .45, top + .4, z, { ink: false });
        // The taut line — a thin strand dropping off the arm's tip.
        const tipX = x + dir * arm * .9;
        b.cyl(.055, .055, 3.4, 4, m.light, tipX, top - 1.5, z, { rotZ: dir * .07, ink: false });
        // The knot at the line's end — a fat braided bundle, three crossed
        // rings like a rope twisted tight, hanging at the bottom of the strand.
        for (let k = 0; k < 3; k++) {
          const ring = new THREE.TorusGeometry(.62 - k * .13, .15, 5, 11).rotateY(Math.PI / 2).rotateZ(k * 1.05);
          ring.translate(tipX, top - 3.85 - k * .34, z);
          b.add(ring, i % 2 ? m.crystal : m.cap, { ink: false });
        }
        // A small mooring cap on the spine — the line's own anchor.
        b.box(1.0, 1.0, 1.0, m.cap, x, top + 2.1, z, { rotY: r.range(-.6, .6), ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.45, r.range(5, 14), .45, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(2, 14), z + r.range(-2.5, 2.5), { ink: false, rotZ: r.range(-.16, .16) });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      b.box(r.range(.4, 1.0), r.range(2.5, 11), r.range(.2, .5), j % 4 ? m.streak : m.crystal,
        r.range(-88, 88), -50 + r.range(.2, 1.5), -r.next() * 320, { ink: false, rotZ: r.range(-.14, .14) });
    }
  },
  // Spark: slender masts carrying a flare at the tip — a bright orb with a
  // radiating fan of spark shards — over a dark floor of fine rising sparks,
  // the ignited flare made visible. Distinct from heats' stacked chain of
  // glowing cells (a climbing ladder) and from beacons' single capped orb
  // (a calm beacon, not a bursting flame): the spark here is one bright
  // core with six radiating shards, the one-shot burst, never a steady
  // ascent.
  sparks(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 48);
        const w = r.range(1.8, 3.0);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // The flare core — a bright orb at the tip.
        b.box(1.5, 1.5, 1.5, m.crystal, x, top + 2.1, z, { rotY: r.range(-.6, .6), ink: false });
        // Six radiating spark shards — the burst, the one-shot of the course.
        for (let k = 0; k < 6; k++) {
          const a = k / 6 * Math.PI * 2 + .26 * Math.sin(k * 1.7);
          b.box(.34, r.range(2.0, 4.4), .34, k % 2 ? m.light : m.streak,
            x + Math.cos(a) * 1.9, top + 2.1 + Math.sin(a) * 1.9, z + r.range(-.6, .6),
            { rotZ: a - Math.PI / 2, ink: false });
        }
        // A small mooring cap on the spine — the flare's own anchor.
        b.box(1.0, 1.0, 1.0, m.cap, x, top + .05, z, { rotY: r.range(-.6, .6), ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.45, r.range(5, 14), .45, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(2, 14), z + r.range(-2.5, 2.5), { ink: false, rotZ: r.range(-.16, .16) });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      b.box(r.range(.4, 1.0), r.range(2.5, 11), r.range(.2, .5), j % 4 ? m.streak : m.crystal,
        r.range(-88, 88), -50 + r.range(.2, 1.5), -r.next() * 320, { ink: false, rotZ: r.range(-.14, .14) });
    }
  },
  // Dive: slender masts carrying a wide, steep dive wing at the tip — a
  // shelf sloping down toward the finish — over a dark floor of fine
  // streaks slanting the same way, the fall made visible. Distinct from
  // funnels' down-flaring cones and from thermals' rising cores: this one
  // leans and keeps falling, never a rising current or a cone throat.
  dives(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 46);
        const w = r.range(2.0, 3.4);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // The dive wing — a wide shelf sloping steeply down off the spine.
        b.box(w * 4.4, .6, .6, i % 2 ? m.cap : m.light, x, top + 2.2, z, { rotZ: .46, ink: false });
        b.box(w * 4.4, .6, .6, i % 2 ? m.cap : m.light, x, top - .4, z, { rotZ: -.46, ink: false });
        // A small nadir fin at the tip, the kite's own dive line.
        b.box(1.1, 1.1, 1.1, m.crystal, x, top + 3.6, z, { rotY: r.range(-.6, .6), ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.4, r.range(5, 13), .4, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(3, 15), z + r.range(-2.5, 2.5), { ink: false, rotZ: r.range(.28, .55) });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      b.box(r.range(.4, 1.0), r.range(3, 14), r.range(.2, .6), j % 4 ? m.streak : m.crystal,
        r.range(-88, 88), -50 + r.range(.2, 1.5), -r.next() * 320, { ink: false, rotZ: r.range(.18, .5) });
    }
  },
  // Weight: slender masts carrying a heavy ballast slab — a wide, low
  // weight block balanced on the spine like a counterweight, with a small
  // hanging mooring pod beneath — over a dark floor of long, flat streaks.
  // Distinct from tethers' transverse taut bar (a harness line, not a heavy
  // block) and from surges' stacked cantilevers (a rising ladder, not one
  // low mass): here the mast carries ONE heavy load, and it does not move.
  weights(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 46);
        const w = r.range(1.8, 3.2);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // The ballast slab — one wide, low mass balanced on the spine.
        b.box(w * 4.2, w * .78, w * 1.9, i % 2 ? m.cap : m.rock, x, top + 1.1, z, { rotY: r.range(-.22, .22), ink: false });
        // A small bright collar riding the top of the slab — the load's own anchor.
        b.box(w * 1.1, .5, w * .52, m.light, x, top + w * .78 + .55, z, { ink: false });
        // The mooring pod — a small heavy hanging block beneath the mast,
        // like the ballast's own counter-weight.
        b.box(.9, .9, .9, m.crystal, x, top - w * .62 - 2.1, z, { rotY: r.range(-.6, .6), ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.4, r.range(5, 12), .4, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(3, 14), z + r.range(-2.5, 2.5), { ink: false, rotZ: r.range(.02, .08) });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      b.box(r.range(.5, 1.3), r.range(2.5, 11), r.range(.2, .55), j % 4 ? m.streak : m.crystal,
        r.range(-88, 88), -50 + r.range(.2, 1.4), -r.next() * 320, { ink: false, rotZ: r.range(.02, .1) });
    }
  },
  // Latch: slender masts carrying a short crank arm with a latch jaw at
  // the tip — a bar sweeping off the spine with two clamped jaws at the
  // end, the catch itself made visible — over a dark floor of fine vertical
  // notches. Distinct from tethers' transverse taut bar (a harness line,
  // not a jaw), stalls' drooping sock (a flag, not a clamp) and snags'
  // taut line (a single line with a ring, never a jaw): here the mast
  // carries a ratchet jaw, and it does not move.
  latches(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 46);
        const w = r.range(2.0, 3.2);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // The crank arm — a short sweep off the spine toward the lane.
        b.box(w * 2.6, .62, .62, i % 2 ? m.cap : m.light, x + side * -w * .9, top + 2.4, z, { rotY: r.range(-.2, .2), ink: false });
        // The latch jaw — two short jaws clamped at the arm's tip.
        b.box(.7, 1.15, 1.15, i % 2 ? m.crystal : m.light, x + side * -w * 2.25, top + 2.4, z, { rotZ: side * .5, ink: false });
        b.box(.7, 1.15, .55, i % 2 ? m.crystal : m.light, x + side * -w * 2.25, top + 2.4, z + .8, { rotZ: side * .5, ink: false });
        // A small mooring cap on the spine — the catch's own anchor.
        b.box(w * .85, .55, w * .5, m.cap, x, top - .6, z, { ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.4, r.range(5, 13), .4, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(3, 15), z + r.range(-2.5, 2.5), { ink: false, rotZ: r.range(-.06, .06) });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      b.box(r.range(.5, 1.4), r.range(2.5, 12), r.range(.2, .5), j % 4 ? m.streak : m.crystal,
        r.range(-88, 88), -50 + r.range(.2, 1.5), -r.next() * 320, { ink: false, rotZ: r.range(-.03, .03) });
    }
  },
  // Beat: slender masts carrying a short crank arm with a plumb bob
  // swinging beneath the tip — a swinging metronome, the wind rhythm
  // made visible — over a dark floor of hard level ticks. Distinct from
  // latches' crank arm with a clamped jaw (a jaws that hold, never a
  // bob), stalls' drooping sock (a flag, not a pendulum) and knots' fat
  // braid (a knot, never a plumb): here the arm carries a pendulum, and it
  // does not move.
  beats(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 46);
        const w = r.range(2.0, 3.2);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // The crank arm — a short sweep off the spine toward the lane.
        b.box(w * 2.6, .62, .62, i % 2 ? m.cap : m.light, x + side * -w * .9, top + 2.4, z, { rotY: r.range(-.2, .2), ink: false });
        // The plumb line and bob — a hanging pendulum at the arm's tip.
        const tipX = x + side * -w * 2.1;
        b.box(.32, r.range(4, 9), .32, i % 2 ? m.light : m.streak, tipX, top + 1.4, z, { ink: false });
        b.box(1.25, .95, .95, i % 2 ? m.crystal : m.cap, tipX, top + .05, z, { rotZ: side * .5, ink: false });
        // A small mooring cap on the spine — the pendulum's own anchor.
        b.box(w * .85, .55, w * .5, m.cap, x, top - .6, z, { ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.4, r.range(5, 13), .4, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(3, 15), z + r.range(-2.5, 2.5), { ink: false, rotZ: r.range(-.06, .06) });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 170; j++) {
      b.box(r.range(2.2, 6.5), .28, r.range(.2, .5), j % 4 ? m.streak : m.crystal,
        r.range(-86, 86), -50 + r.range(.2, 1.4), -r.next() * 320, { ink: false, rotY: r.range(-.2, .2) });
    }
  },
  // Spring: slender masts carrying a tight coil wrapped around the spine —
  // the harness's stretch made visible — over a dark floor of fine coiled
  // dashes. Distinct from latches' crank arm with a clamped jaw (a jaws that
  // hold), beats' crank arm with a plumb bob (a swinging pendulum) and
  // frays' anchored weave (a ladder of knots): here the coil is the whole
  // mast, never an arm and never a flag, and it does not stretch.
  springs(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 46);
        const w = r.range(2.0, 3.2);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // The coil — a helix of short rotated segments wrapped around the
        // spine, the harness made visible — never an arm, never a flag.
        const coils = 6;
        for (let k = 0; k < coils; k++) {
          const y = top - w * .85 - k * (w * .68);
          b.box(w * 1.3, .4, w * 1.3, k % 2 ? m.cap : m.light, x, y, z, { rotY: k % 2 ? .42 : -.42, ink: false });
        }
        // A bright hook at the tip — the harness' own anchor.
        b.box(w * .9, .62, w * .5, m.crystal, x, top - w * .3, z, { ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.4, r.range(5, 13), .4, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(3, 15), z + r.range(-2.5, 2.5), { ink: false, rotZ: r.range(-.06, .06) });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 170; j++) {
      b.box(r.range(2.2, 6.5), .28, r.range(.2, .5), j % 4 ? m.streak : m.crystal,
        r.range(-86, 86), -50 + r.range(.2, 1.4), -r.next() * 320, { ink: false, rotY: r.range(-.2, .2) });
    }
  },
  // Siphon: slender masts carrying a wide reservoir dish hugging the spine,
  // a fine wick dripping from its lip, over a dark floor of fine drip
  // ticks — the harness's own charge made visible. Distinct from springs'
  // tight coil wrapped around the spine (bands, never a dish), latches'
  // crank arm with a clamped jaw (a jaws that hold), beats' crank arm with
  // a plumb bob (a swinging pendulum), drains' shaft narrowing toward a
  // nozzle (a tube, never a dish) and thermals' rising shaft (a current,
  // never a reservoir): here the dish is an open reservoir, never a band
  // and never a tube, and it does not hold — it carries, opening downward.
  siphons(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 46);
        const w = r.range(2.0, 3.2);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // The reservoir — a wide flat-brimmed dish hugging the spine,
        // the charge the line drains held open overhead.
        b.cyl(w * 1.35, w * 1.05, .9, 10, i % 2 ? m.cap : m.light, x, top - .4, z, { ink: false });
        b.cyl(w * 1.42, w * 1.18, .9, 10, m.crystal, x, top - 1.15, z, { ink: false });
        // A fine wick dripping from the lip — the charge leaving the dish.
        b.box(.42, r.range(4, 9), .42, m.crystal, x, top - w * .85 - 2.4, z, { ink: false, rotZ: r.range(-.12, .12) });
        for (let k = 0; k < 2; k++) {
          b.box(.4, r.range(5, 13), .4, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(3, 15), z + r.range(-2.5, 2.5), { ink: false, rotZ: r.range(-.06, .06) });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 180; j++) {
      // A fine drip — a thin vertical streak with a small drip dot at the tip.
      const y = -50 + r.range(.2, 1.5);
      b.box(r.range(.42, .8), r.range(2.5, 6.5), r.range(.2, .5), j % 4 ? m.streak : m.crystal,
        r.range(-86, 86), y + r.range(1, 3.5), -r.next() * 320, { ink: false, rotZ: r.range(-.05, .05) });
      b.box(.5, .5, .28, j % 4 ? m.crystal : m.streak,
        r.range(-86, 86), y + r.range(0, 2.4), -r.next() * 320, { ink: false });
    }
  },
  // Bloom: slender masts carrying a ring of open petals hugging the spine —
  // the ring itself blooming with the streak — over a dark floor of fine
  // petal ticks. Distinct from siphons' wide reservoir dish (a dish, never
  // a ring), springs' coil (a helix of bands), latches' clamped jaw and
  // beats' plumb bob: here the ring carries petals, never a dish, an arm
  // or a bob, and the opening face is the point.
  blooms(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 46);
        const w = r.range(2.0, 3.2);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // The open ring — a wide shallow disc hugging the spine, the bloom
        // itself — the window the pilot flies made visible.
        b.cyl(w * 1.55, w * 1.35, .75, 12, i % 2 ? m.cap : m.light, x, top - .35, z, { ink: false });
        b.cyl(w * 1.6, w * 1.4, .75, 12, m.crystal, x, top - 1.05, z, { ink: false });
        // The petals — short blades opening off the ring's rim, the window
        // growing with the streak.
        for (let k = 0; k < 6; k++) {
          const ang = (k / 6) * Math.PI * 2 + r.next() * .35;
          const px = Math.cos(ang), pz = Math.sin(ang);
          b.box(.52, r.range(3.5, 7.5), .52, k % 2 ? m.crystal : m.cap,
            x + px * w * 1.65, top - 2.6 - r.range(0, 2.4), z + pz * w * 1.65, { rotZ: px * .4, rotY: pz * .4, ink: false });
        }
        // A bright heart at the centre — the window's own core.
        b.box(w * .72, .62, w * .5, m.crystal, x, top - .9, z, { ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.4, r.range(5, 13), .4, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(3, 15), z + r.range(-2.5, 2.5), { ink: false, rotZ: r.range(-.06, .06) });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 170; j++) {
      // A fine petal tick — a thin blade with a small petal dot at the tip.
      const y = -50 + r.range(.2, 1.5);
      b.box(r.range(.45, .95), r.range(2.5, 6.5), r.range(.2, .5), j % 4 ? m.streak : m.crystal,
        r.range(-86, 86), y + r.range(1, 3.2), -r.next() * 320, { ink: false, rotZ: r.range(-.05, .05) });
      b.box(.46, .46, .26, j % 4 ? m.crystal : m.streak,
        r.range(-86, 86), y + r.range(0, 2.4), -r.next() * 320, { ink: false });
    }
  },
  // Ledger: slender masts carrying a rimmed gauge dial hugging the spine —
  // the bank of seconds itself made visible — with a fine hand sweeping
  // inside the rim, over a dark floor of fine tick marks. Distinct from
  // siphons' wide reservoir dish (a dish, never a dial), blooms' ring of
  // petals (a ring, never a dial) and beats' crank arm with a plumb bob
  // (a bob, never a dial): the dial carries a hand and a tick, never a dish,
  // a ring or a bob, and the reading face is the point.
  ledgers(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), top = r.range(-8, 46);
        const w = r.range(2.0, 3.2);
        b.cyl(w * .32, w * .58, top + 100, 6, m.dark, x, (top - 100) / 2, z, { ink: false });
        // The rimmed dial — a shallow disc hugging the spine, the face the
        // pilot reads the credit against.
        b.cyl(w * 1.5, w * 1.3, .72, 12, i % 2 ? m.cap : m.light, x, top - .4, z, { ink: false });
        b.cyl(w * 1.58, w * 1.38, .72, 12, m.crystal, x, top - 1.0, z, { ink: false });
        // A fine hand sweeping inside the rim — the streak reading on the dial.
        const ang = r.range(-2.4, 2.4);
        const hx = Math.cos(ang), hz = Math.sin(ang);
        b.box(.42, .5, w * 1.15, m.light, x + hx * w * .42, top - .55, z + hz * w * .42, { rotY: Math.atan2(hx, hz), ink: false });
        // A bright heart at the centre — the dial's own core.
        b.box(w * .62, .6, w * .44, m.crystal, x, top - .75, z, { ink: false });
        // A tick at the bottom of the dial — the credit itself.
        b.box(.9, .45, .55, m.cap, x, top - 1.6, z, { ink: false });
        for (let k = 0; k < 2; k++) {
          b.box(.4, r.range(5, 13), .4, k % 2 ? m.streak : m.light,
            x + r.range(-w, w), top - w * .6 - r.range(3, 15), z + r.range(-2.5, 2.5), { ink: false, rotZ: r.range(-.06, .06) });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 170; j++) {
      // A fine tick mark — a thin blade with a small bright dot at the tip.
      const y = -50 + r.range(.2, 1.5);
      b.box(r.range(.45, .95), r.range(2.5, 6.5), r.range(.2, .5), j % 4 ? m.streak : m.crystal,
        r.range(-86, 86), y + r.range(1, 3.2), -r.next() * 320, { ink: false, rotZ: r.range(-.05, .05) });
      b.box(.46, .46, .26, j % 4 ? m.crystal : m.streak,
        r.range(-86, 86), y + r.range(0, 2.4), -r.next() * 320, { ink: false });
    }
  },
  // Glide: low-hung cloud rafts with hanging lantern pods over a pale mist
  // floor — the kite's own float made visible, distinct from islands' rocky
  // masses and mirror's polished slabs, and calm rather than windowed.
  rafts(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 13; i++) {
        const x = side * r.range(46, 118), z = r.range(-320, 0), y = r.range(-18, 44);
        const w = r.range(9, 18);
        const rot = r.range(-.4, .4);
        b.box(w, w * .18, w * r.range(.6, .85), m.rock, x, y, z, { rotY: rot, ink: false });
        b.box(w * .84, w * .1, w * .7, m.cap, x, y + w * .13, z, { rotY: rot, ink: false });
        b.box(1.3, 1.3, 1.3, m.crystal, x + r.range(-w * .3, w * .3), y + w * .24, z, { ink: false });
        // A hanging lantern pod beneath the raft.
        const lx = x + r.range(-w * .35, w * .35), lz = z + r.range(-w * .25, w * .25);
        b.cyl(.1, .1, 3.4, 4, m.dark, lx, y - 2.2, lz, { ink: false });
        b.box(.85, .85, .85, m.light, lx, y - 3.9, lz, { ink: false });
      }
    }
    b.box(320, 1, 320, m.water, 0, -50, -160, { ink: false });
    for (let j = 0; j < 160; j++) {
      b.box(r.range(2, 11), .1, r.range(.2, .6), j % 4 ? m.streak : m.light, r.range(-85, 85), -49.46, -r.next() * 320, { ink: false, rotY: r.range(-.55, .55) });
    }
  },
  // Fumes: terraces of hexagonal basalt columns over a floor of embers.
  columns(b, r, m) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 12; i++) {
        const cx = side * r.range(48, 125), cz = r.range(-320, 0), top = r.range(-36, 30);
        for (let j = 0; j < 9; j++) {
          const s = r.range(2.4, 4.4);
          const x = cx + r.range(-9, 9), z = cz + r.range(-9, 9);
          if (Math.abs(x) - s < 40) continue;
          const h = top - r.range(0, 12);
          b.cyl(s, s, 120, 6, m.rock, x, h - 60, z, { ink: false });
          b.cyl(s * .98, s * .98, .8, 6, m.cap, x, h + .1, z, { ink: false });
        }
      }
    }
    lampPosts(b, r, m);
    b.box(320, 1, 320, m.dark, 0, -50, -160, { ink: false });
    for (let j = 0; j < 160; j++) {
      b.box(r.range(2, 16), .12, r.range(.2, .7), j % 3 ? m.crystal : m.light, r.range(-90, 90), -49.4, -r.next() * 320, { ink: false, rotY: r.range(-.5, .5) });
    }
  },
};

function scenery(kit, seed, palette) {
  const b = new Builder();
  (KITS[kit] ?? KITS.canyon)(b, rng(seed), kitMaterials(palette));
  const group = b.finish(new THREE.Group());
  group.children.forEach(mesh => { mesh.frustumCulled = true; });
  return group;
}

export class Raceway {
  constructor(scene) {
    this.root = new THREE.Group();
    scene.add(this.root);
    this.blocks = [];
    this.rings = Array.from({ length: 5 }, makeGate);
    this.rings.forEach(({ ring }) => this.root.add(ring));
    this.dots = new THREE.InstancedMesh(new THREE.OctahedronGeometry(.53), solid(0xfffacf), 48);
    this.dots.frustumCulled = false;
    this.root.add(this.dots);
    this.matrix = new THREE.Matrix4();
    this.streaks = new THREE.InstancedMesh(new THREE.BoxGeometry(.034, .034, 1), solid(0xffebc7), 130);
    this.streaks.frustumCulled = false;
    this.root.add(this.streaks);
    const r = rng(345);
    this.dust = Array.from({ length: 130 }, () => [r.range(-37, 37), r.range(-23, 23), r.range(0, 115)]);
    this.air = new THREE.Vector2();
    this.slant = new THREE.Quaternion();
    this.axis = new THREE.Vector3();
    this.scale = new THREE.Vector3();
    this.spot = new THREE.Vector3();
  }

  // The scenery is rebuilt per course from the twist's kit, with the course's
  // own materials and seeded arrangement, so no two courses read as the same
  // stretch of track. Old blocks and materials are disposed; the streak
  // material is swapped in place.
  setCourse(index, canyon, kit = 'canyon') {
    for (const block of this.blocks) {
      this.root.remove(block);
      block.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    }
    const offset = index * 137;
    this.blocks = [121, 485, 872].map(seed => scenery(kit, seed + offset, canyon));
    this.root.add(...this.blocks);
    this.streaks.material.dispose();
    this.streaks.material = solid(canyon.streak);
    this.courseIndex = index;
    this.air.set(0, 0);
    this.clock = 0;
  }

  update(run) {
    const { gates, d, next } = run;
    this.blocks.forEach((block, i) => {
      block.position.z = d - i * 320 - 960 * Math.floor((d - i * 320 + 540) / 960);
    });
    // Blackout lights only the gate just flown and the next two.
    const dark = run.twist === 'blackout';
    let n = 0;
    this.rings.forEach(({ ring, lit }, i) => {
      const index = next + i - 1;
      const gate = gates[index];
      ring.visible = !!gate && gate.d - d > -26 && !(dark && i > 2);
      if (!ring.visible) return;
      ring.position.set(gate.x, gate.y, d - gate.d);
      // A pulse course breathes its rings around the charted radius.
      ring.scale.setScalar(run.liveRadius(gate, run.elapsed));
      ring.rotation.z = run.elapsed * .28 + index;
      // While a reversal field is flipped, the upcoming target gate glows hot magenta.
      const inverted = run.twist === 'reversal' && run.inverted;
      lit.color.setHex(i === 0 ? (run.chain ? 0x96ffaf : 0xff4141)
        : i === 1 ? (inverted ? 0xff4fd8 : 0x61ffff) : 0xffb056);
      if (dark && i > 1) return;
      const prev = gates[index - 1] || { x: 0, y: 0, d: 0 };
      for (let j = 1; j < 12; j++) {
        const t = j / 12;
        const z = d - lerp(prev.d, gate.d, t);
        if (z > -4) continue;
        this.dots.setMatrixAt(n++, this.matrix.makeTranslation(lerp(prev.x, gate.x, t), lerp(prev.y, gate.y, t), z));
      }
    });
    this.dots.count = n;
    this.dots.instanceMatrix.needsUpdate = true;
    // Streaks lengthen as the kite's pace rises — a gale leans them with the
    // wind, and a surge course stretches them with the current, so the pace
    // reads before the clock does.
    const dt = Math.max(0, run.elapsed - this.clock);
    this.clock = run.elapsed;
    const { wind } = run;
    this.air.x += wind.x * dt * 1.6;
    this.air.y += wind.y * dt * 1.6;
    this.slant.setFromUnitVectors(this.axis.set(0, 0, 1), this.spot.set(wind.x * .9, wind.y * .9, run.speed).normalize());
    const speedRatio = run.speed / run.course.speed;
    this.scale.set(1, 1, run.boosting ? 8 : 1.3 * Math.max(.55, speedRatio));
    const wrap = (v, half) => ((v + half) % (2 * half) + 2 * half) % (2 * half) - half;
    this.dust.forEach(([x, y, z], i) => {
      this.spot.set(wrap(x + this.air.x, 37), wrap(y + this.air.y, 23), (z + d) % 115 - 97);
      this.streaks.setMatrixAt(i, this.matrix.compose(this.spot, this.slant, this.scale));
    });
    this.streaks.instanceMatrix.needsUpdate = true;
  }
}
