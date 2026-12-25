import * as THREE from 'three';

function propMatrix(x, y, z, rotY = 0) {
  const m = new THREE.Matrix4().makeRotationY(rotY);
  m.setPosition(x, y, z);
  return m;
}

// Axis-aligned obstacle bounding box for a rotated footprint (w along local X, d along local Z),
// shifted by optional world origin { x, y, z } so it only blocks walking on its own deck.
function bounds(x, y, z, w, h, d, rotY = 0, origin = null) {
  const c = Math.abs(Math.cos(rotY));
  const s = Math.abs(Math.sin(rotY));
  const hw = (w * c + d * s) / 2;
  const hd = (w * s + d * c) / 2;
  const ox = origin ? origin.x : 0;
  const oy = origin ? origin.y : 0;
  const oz = origin ? origin.z : 0;
  return {
    x0: ox + x - hw,
    x1: ox + x + hw,
    z0: oz + z - hd,
    z1: oz + z + hd,
    y0: oy + y,
    y1: oy + y + h,
  };
}

export function chair(b, mats, x, y, z, { rotY = 0, seatMat = mats.cushion, command = false, origin = null } = {}) {
  const m = propMatrix(x, y, z, rotY);
  if (command) {
    // Raised command plinth + winged captain's chair
    b.cyl(0.58, 0.66, 0.22, 10, mats.shipHullDark, 0, 0.11, 0, { matrix: m });
    b.cyl(0.14, 0.2, 0.34, 8, mats.frame, 0, 0.38, 0, { matrix: m });
    b.box(0.68, 0.12, 0.62, seatMat, 0, 0.58, 0.02, { matrix: m });
    b.box(0.64, 0.78, 0.14, seatMat, 0, 1.0, -0.24, { matrix: m });
    b.box(0.46, 0.24, 0.14, mats.shipTeal, 0, 1.44, -0.24, { matrix: m });
    for (const sx of [-1, 1]) {
      b.box(0.1, 0.32, 0.54, mats.shipHullDark, sx * 0.36, 0.72, 0.0, { matrix: m });
      b.box(0.12, 0.06, 0.56, mats.frame, sx * 0.36, 0.89, 0.02, { matrix: m });
    }
    return bounds(x, y, z, 1.1, 1.6, 1.1, rotY, origin);
  }
  b.cyl(0.16, 0.24, 0.08, 8, mats.frame, 0, 0.04, 0, { matrix: m });
  b.cyl(0.05, 0.06, 0.38, 8, mats.frame, 0, 0.24, 0, { matrix: m });
  b.box(0.48, 0.08, 0.46, seatMat, 0, 0.46, 0, { matrix: m });
  b.box(0.46, 0.46, 0.08, seatMat, 0, 0.72, -0.2, { matrix: m });
  return bounds(x, y, z, 0.52, 0.96, 0.52, rotY, origin);
}

export function bench(b, mats, x, y, z, { rotY = 0, length = 2.0, depth = 0.52, seatMat = mats.cushion, origin = null } = {}) {
  const m = propMatrix(x, y, z, rotY);
  const legX = Math.max(0.2, length / 2 - 0.18);
  b.box(0.12, 0.38, depth - 0.08, mats.shipHullDark, -legX, 0.19, 0, { matrix: m });
  b.box(0.12, 0.38, depth - 0.08, mats.shipHullDark, legX, 0.19, 0, { matrix: m });
  b.box(length - 0.2, 0.1, depth - 0.18, mats.frame, 0, 0.28, 0, { matrix: m });
  b.box(length, 0.09, depth, seatMat, 0, 0.425, 0, { matrix: m });
  b.box(length - 0.06, 0.03, 0.05, mats.shipTeal, 0, 0.36, depth / 2 - 0.02, { matrix: m, ink: false });
  return bounds(x, y, z, length, 0.5, depth, rotY, origin);
}

export function table(b, mats, x, y, z, { rotY = 0, w = 2.0, d = 0.9, h = 0.76, topMat = mats.woodLam, origin = null } = {}) {
  const m = propMatrix(x, y, z, rotY);
  const legX = Math.max(0.15, w / 2 - 0.22);
  b.box(0.12, h - 0.08, d * 0.7, mats.shipHullDark, -legX, (h - 0.08) / 2, 0, { matrix: m });
  b.box(0.12, h - 0.08, d * 0.7, mats.shipHullDark, legX, (h - 0.08) / 2, 0, { matrix: m });
  b.box(w - 0.36, 0.08, 0.1, mats.frame, 0, h * 0.35, 0, { matrix: m });
  b.box(w, 0.08, d, topMat, 0, h - 0.04, 0, { matrix: m });
  b.box(w + 0.02, 0.03, d + 0.02, mats.frame, 0, h - 0.085, 0, { matrix: m, ink: false });
  return bounds(x, y, z, w, h, d, rotY, origin);
}

export function bunk(b, mats, x, y, z, { rotY = 0, bedMat = mats.bedding, messy = false, origin = null } = {}) {
  const m = propMatrix(x, y, z, rotY);
  const w = 0.72, d = 1.92;
  // Base frame + under-bunk storage drawers
  b.box(w, 0.36, d, mats.shipHullDark, 0, 0.18, 0, { matrix: m });
  for (const dz of [-0.46, 0.46]) {
    b.box(0.04, 0.24, 0.76, mats.panelDark, w / 2 + 0.01, 0.18, dz, { matrix: m, ink: false });
    b.box(0.05, 0.04, 0.22, mats.shipTeal, w / 2 + 0.03, 0.22, dz, { matrix: m, ink: false });
  }
  // Headboard & footboard
  b.box(w + 0.04, 0.78, 0.08, mats.frame, 0, 0.39, -d / 2 + 0.04, { matrix: m });
  b.box(w + 0.04, 0.56, 0.08, mats.frame, 0, 0.28, d / 2 - 0.04, { matrix: m });
  // Mattress
  b.box(w - 0.06, 0.16, d - 0.18, mats.bedding, 0, 0.44, 0, { matrix: m });
  // Pillow
  b.box(w - 0.18, 0.11, 0.34, mats.shipHull, messy ? 0.04 : 0, 0.56, -d / 2 + 0.32, { matrix: m, rotY: messy ? 0.18 : 0 });
  // Blanket (slightly askew if messy)
  b.box(w - 0.04, 0.07, d * 0.62, bedMat, messy ? 0.03 : 0, 0.54, 0.24, { matrix: m, rotY: messy ? -0.07 : 0 });
  return bounds(x, y, z, w, 0.8, d, rotY, origin);
}

export function locker(b, mats, x, y, z, { rotY = 0, w = 0.56, h = 1.9, d = 0.48, accentMat = mats.shipTeal, origin = null } = {}) {
  const m = propMatrix(x, y, z, rotY);
  b.box(w, h, d, mats.shipHullDark, 0, h / 2, 0, { matrix: m });
  b.box(w - 0.08, h - 0.14, 0.04, mats.panelDark, 0, h / 2, d / 2 + 0.01, { matrix: m });
  b.box(w - 0.16, 0.06, 0.03, accentMat, 0, h - 0.16, d / 2 + 0.03, { matrix: m, ink: false });
  // Handle + vent slats
  b.box(0.04, 0.22, 0.06, mats.frame, w / 2 - 0.1, h * 0.52, d / 2 + 0.04, { matrix: m, ink: false });
  for (let i = 0; i < 3; i++) {
    b.box(w - 0.2, 0.03, 0.02, mats.dark, 0, 0.34 + i * 0.08, d / 2 + 0.035, { matrix: m, ink: false });
  }
  return bounds(x, y, z, w, h, d, rotY, origin);
}

export function console(b, mats, x, y, z, { rotY = 0, w = 1.3, h = 1.15, d = 0.64, screenVariant = 0, screenMat = null, origin = null } = {}) {
  const m = propMatrix(x, y, z, rotY);
  b.box(w, 0.72, d, mats.shipHullDark, 0, 0.36, 0, { matrix: m });
  // Slanted control deck
  b.box(w + 0.04, 0.1, d * 0.62, mats.panelDark, 0, 0.77, d * 0.14, { matrix: m, rotX: 0.22 });
  // Upper screen hood
  b.box(w - 0.06, h - 0.74, 0.14, mats.screenBody, 0, 0.74 + (h - 0.74) / 2, -d * 0.22, { matrix: m, rotX: -0.22 });
  const sm = screenMat || mats.screens[screenVariant % mats.screens.length];
  // raised and trimmed so its lower edge clears the slanted control deck
  b.plane(w - 0.18, h - 0.9, sm, 0, 0.79 + (h - 0.74) / 2, -d * 0.22 + 0.085, { matrix: m, rotX: -0.22 });
  // Status indicator pips
  b.box(0.14, 0.03, 0.05, mats.greenLamp, -w * 0.32, 0.82, d * 0.26, { matrix: m, ink: false });
  b.box(0.14, 0.03, 0.05, mats.shipTeal, -w * 0.14, 0.82, d * 0.26, { matrix: m, ink: false });
  return bounds(x, y, z, w, h, d, rotY, origin);
}

export function rack(b, mats, x, y, z, { rotY = 0, w = 1.4, h = 1.85, d = 0.52, shelves = 3, items = null, origin = null } = {}) {
  const m = propMatrix(x, y, z, rotY);
  // Four corner posts
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box(0.07, h, 0.07, mats.frame, sx * (w / 2 - 0.04), h / 2, sz * (d / 2 - 0.04), { matrix: m });
    }
  }
  const step = (h - 0.25) / shelves;
  for (let i = 0; i < shelves; i++) {
    const sy = 0.28 + i * step;
    b.box(w - 0.04, 0.05, d - 0.04, mats.shipHullDark, 0, sy, 0, { matrix: m });
    if (items === 'crystals') {
      const cols = Math.max(2, Math.floor(w / 0.4));
      for (let c = 0; c < cols; c++) {
        const cx = -w / 2 + 0.22 + (c * (w - 0.44)) / Math.max(1, cols - 1);
        const cMat = (i + c) % 2 === 0 ? mats.crystal : mats.crystalCyan;
        const ch = 0.22 + ((i * 3 + c) % 3) * 0.06;
        b.cyl(0.08, 0.1, 0.04, 6, mats.dark, cx, sy + 0.045, 0, { matrix: m, ink: false });
        b.cyl(0.02, 0.075, ch, 6, cMat, cx, sy + 0.065 + ch / 2, 0, { matrix: m, rotZ: ((c % 2) - 0.5) * 0.16 });
      }
    } else if (items === 'supplies') {
      b.box(w * 0.36, 0.24, d * 0.65, i % 2 === 0 ? mats.shipHull : mats.panelDark, -w * 0.22, sy + 0.145, 0, { matrix: m });
      b.cyl(0.09, 0.09, 0.26, 8, mats.shipTeal, w * 0.2, sy + 0.155, 0, { matrix: m });
    }
  }
  return bounds(x, y, z, w, h, d, rotY, origin);
}

export function crate(b, mats, x, y, z, { rotY = 0, w = 0.72, h = 0.56, d = 0.64, accentMat = mats.shipTeal, origin = null } = {}) {
  const m = propMatrix(x, y, z, rotY);
  b.box(w, h, d, mats.shipHullDark, 0, h / 2, 0, { matrix: m });
  b.box(w + 0.04, 0.08, d + 0.04, mats.frame, 0, h - 0.04, 0, { matrix: m });
  b.box(w + 0.04, 0.08, d + 0.04, mats.frame, 0, 0.04, 0, { matrix: m });
  b.box(w * 0.72, 0.08, d + 0.02, accentMat, 0, h * 0.52, 0, { matrix: m, ink: false });
  return bounds(x, y, z, w, h, d, rotY, origin);
}

export function pottedPlant(b, mats, x, y, z, { scale = 1, seed = 1, origin = null } = {}) {
  const s = scale;
  const m = propMatrix(x, y, z, seed * 0.9);
  // Tapered pot + teal rim + dark soil
  b.cyl(0.22 * s, 0.16 * s, 0.34 * s, 8, mats.shipHullDark, 0, 0.17 * s, 0, { matrix: m });
  b.cyl(0.24 * s, 0.23 * s, 0.05 * s, 8, mats.shipTeal, 0, 0.33 * s, 0, { matrix: m, ink: false });
  b.cyl(0.2 * s, 0.2 * s, 0.03 * s, 8, mats.dark, 0, 0.34 * s, 0, { matrix: m, ink: false });
  // Stylised toon foliage built from cones & angled leaf blades (zero textures)
  b.cyl(0.025 * s, 0.04 * s, 0.26 * s, 6, mats.plant, 0, 0.45 * s, 0, { matrix: m, ink: false });
  const leaves = 6;
  for (let i = 0; i < leaves; i++) {
    const ang = (i / leaves) * Math.PI * 2 + seed * 0.4;
    const tilt = 0.55 + (i % 2) * 0.22;
    const len = (0.34 + (i % 3) * 0.08) * s;
    const lx = Math.cos(ang) * 0.12 * s;
    const lz = Math.sin(ang) * 0.12 * s;
    const leafMat = i % 2 === 0 ? mats.plant : mats.plantLight;
    const g = new THREE.ConeGeometry(0.11 * s, len, 5);
    g.rotateX(tilt);
    g.rotateY(-ang + Math.PI / 2);
    g.translate(lx, (0.48 + (i % 2) * 0.1) * s, lz);
    g.applyMatrix4(m);
    b.add(g, leafMat, { angle: 35 });
  }
  const crown = new THREE.ConeGeometry(0.12 * s, 0.36 * s, 5);
  crown.translate(0, 0.68 * s, 0);
  crown.applyMatrix4(m);
  b.add(crown, mats.plantLight, { angle: 35 });
  return bounds(x, y, z, 0.48 * s, 0.9 * s, 0.48 * s, 0, origin);
}

// Tiered hydroponics grow rack with UV light bars and stylised violet/emerald foliage.
export function growRack(b, mats, x, y, z, { rotY = 0, w = 2.0, h = 2.2, d = 0.68, tiers = 3, seed = 1, origin = null } = {}) {
  const m = propMatrix(x, y, z, rotY);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box(0.08, h, 0.08, mats.frame, sx * (w / 2 - 0.04), h / 2, sz * (d / 2 - 0.04), { matrix: m });
    }
  }
  const step = (h - 0.28) / tiers;
  for (let i = 0; i < tiers; i++) {
    const ty = 0.24 + i * step;
    // Grow bed trough + soil
    b.box(w - 0.08, 0.12, d - 0.08, mats.shipHullDark, 0, ty, 0, { matrix: m });
    b.box(w - 0.18, 0.04, d - 0.18, mats.dark, 0, ty + 0.06, 0, { matrix: m, ink: false });
    // Overhead UV grow-light strip
    b.box(w - 0.22, 0.04, 0.09, mats.growLight, 0, ty + step - 0.08, 0, { matrix: m, ink: false });
    // Lush foliage tufts along the trough
    const tufts = Math.max(3, Math.floor(w / 0.45));
    for (let k = 0; k < tufts; k++) {
      const tx = -w / 2 + 0.28 + (k * (w - 0.56)) / Math.max(1, tufts - 1);
      const tz = ((k + i + seed) % 2 - 0.5) * 0.14;
      const mat = (k + i) % 3 === 0 ? mats.plantLight : (k + i) % 3 === 1 ? mats.plant : mats.mesa;
      const cone = new THREE.ConeGeometry(0.14, 0.26 + ((k + i) % 2) * 0.08, 6);
      cone.translate(tx, ty + 0.2, tz);
      cone.applyMatrix4(m);
      b.add(cone, mat, { angle: 40 });
    }
  }
  return bounds(x, y, z, w, h, d, rotY, origin);
}

// Stenciled cargo crate rack with crystal-ore containers.
export function crateRack(b, mats, x, y, z, { rotY = 0, w = 2.0, h = 2.25, d = 0.72, origin = null } = {}) {
  const m = propMatrix(x, y, z, rotY);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box(0.09, h, 0.09, mats.frame, sx * (w / 2 - 0.05), h / 2, sz * (d / 2 - 0.05), { matrix: m });
    }
  }
  for (let i = 0; i < 3; i++) {
    const sy = 0.16 + i * 0.72;
    b.box(w - 0.06, 0.06, d - 0.06, mats.shipHullDark, 0, sy, 0, { matrix: m });
    for (const side of [-0.48, 0.48]) {
      const cw = w * 0.4;
      b.box(cw, 0.48, d * 0.76, (i + (side > 0 ? 1 : 0)) % 2 === 0 ? mats.rust : mats.shipHull, side * (w * 0.52), sy + 0.28, 0, { matrix: m });
      b.box(cw * 0.8, 0.07, d * 0.78, i === 1 ? mats.crystal : mats.stripes, side * (w * 0.52), sy + 0.3, 0, { matrix: m, ink: false });
    }
  }
  return bounds(x, y, z, w, h, d, rotY, origin);
}

// EVA suit locker with hanging procedural pressure suit (built from boxes/cylinders).
export function suitLocker(b, mats, x, y, z, { rotY = 0, accentMat = mats.shipTeal, origin = null } = {}) {
  const m = propMatrix(x, y, z, rotY);
  const w = 0.86, h = 2.15, d = 0.64;
  // Open-front alcove frame
  b.box(w, h, 0.08, mats.shipHullDark, 0, h / 2, -d / 2 + 0.04, { matrix: m });
  b.box(0.07, h, d, mats.frame, -w / 2 + 0.035, h / 2, 0, { matrix: m });
  b.box(0.07, h, d, mats.frame, w / 2 - 0.035, h / 2, 0, { matrix: m });
  b.box(w, 0.1, d, mats.shipHullDark, 0, h - 0.05, 0, { matrix: m });
  b.box(w - 0.14, 0.05, 0.06, accentMat, 0, h - 0.12, d / 2 - 0.04, { matrix: m, ink: false });
  // Hanging EVA suit
  b.cyl(0.16, 0.17, 0.28, 10, mats.suitWhite, 0, 1.72, -0.02, { matrix: m });
  b.box(0.24, 0.16, 0.12, mats.suitVisor, 0, 1.73, 0.12, { matrix: m, ink: false }); // gold visor
  b.box(0.42, 0.52, 0.24, mats.suitWhite, 0, 1.28, -0.02, { matrix: m }); // torso
  b.box(0.26, 0.14, 0.08, accentMat, 0, 1.32, 0.12, { matrix: m, ink: false }); // chest pack
  for (const sx of [-1, 1]) {
    b.cyl(0.075, 0.065, 0.46, 8, mats.suitWhite, sx * 0.27, 1.24, 0, { matrix: m }); // arms
    b.cyl(0.085, 0.075, 0.62, 8, mats.suitWhite, sx * 0.12, 0.68, 0, { matrix: m }); // legs
    b.box(0.14, 0.12, 0.22, mats.shipHullDark, sx * 0.12, 0.32, 0.04, { matrix: m }); // boots
  }
  return bounds(x, y, z, w, h, d, rotY, origin);
}

// Life-support atmospheric scrubber & water-reclaim tower.
export function scrubber(b, mats, x, y, z, { rotY = 0, origin = null } = {}) {
  const m = propMatrix(x, y, z, rotY);
  b.box(1.1, 0.24, 0.72, mats.shipHullDark, 0, 0.12, 0, { matrix: m });
  for (const sx of [-0.28, 0.28]) {
    b.cyl(0.22, 0.22, 1.9, 12, mats.shipHull, sx, 1.18, 0, { matrix: m });
    b.cyl(0.24, 0.24, 0.14, 12, mats.shipTeal, sx, 1.7, 0, { matrix: m, ink: false });
    b.cyl(0.24, 0.24, 0.14, 12, mats.frame, sx, 0.68, 0, { matrix: m, ink: false });
  }
  b.box(0.7, 0.26, 0.36, mats.panelDark, 0, 2.24, 0, { matrix: m });
  b.box(0.14, 0.06, 0.06, mats.greenLamp, -0.2, 2.24, 0.2, { matrix: m, ink: false });
  b.box(0.14, 0.06, 0.06, mats.crystalCyan, 0.2, 2.24, 0.2, { matrix: m, ink: false });
  return bounds(x, y, z, 1.15, 2.4, 0.78, rotY, origin);
}

// Retro-futuristic Sky Run arcade cabinet with glowing marquee, ball-top
// joystick, illuminated buttons, and a live animated CRT display. The screen
// plane sits proud of the upper bezel so rays along its normal stay clear.
export function arcadeCabinet(b, mats, x, y, z, { rotY = 0, screenMat = null, origin = null } = {}) {
  const m = propMatrix(x, y, z, rotY);
  const w = 0.86, d = 0.74, h = 2.02;
  // Lower pedestal & coin door
  b.box(w, 0.9, d, mats.shipHullDark, 0, 0.45, 0, { matrix: m });
  b.box(w - 0.14, 0.54, 0.04, mats.panelDark, 0, 0.42, d / 2 + 0.01, { matrix: m });
  // Coin slots + speaker grille
  for (const sx of [-0.12, 0.12]) {
    b.box(0.1, 0.14, 0.03, mats.engineGlow, sx, 0.46, d / 2 + 0.03, { matrix: m, ink: false });
  }
  for (let i = 0; i < 3; i++) {
    b.box(0.42, 0.025, 0.02, mats.dark, 0, 0.18 + i * 0.055, d / 2 + 0.03, { matrix: m, ink: false });
  }
  // Upper screen housing (recessed behind the control shelf)
  b.box(w, 1.06, d * 0.72, mats.shipHullDark, 0, 1.43, -d * 0.14, { matrix: m });
  // Glowing cyan side T-molding trim
  for (const sx of [-1, 1]) {
    b.box(0.035, 0.9, 0.04, mats.shipTeal, sx * (w / 2 + 0.008), 0.45, d / 2 - 0.02, { matrix: m, ink: false });
    b.box(0.035, 1.04, 0.04, mats.crystalCyan, sx * (w / 2 + 0.008), 1.43, d * 0.22, { matrix: m, ink: false });
  }
  // Top marquee header (flush with upper housing, never overhanging screen normal)
  b.box(w + 0.02, 0.24, d * 0.74, mats.panelDark, 0, 1.96, -d * 0.14, { matrix: m });
  b.box(w - 0.1, 0.15, 0.04, mats.engineGlow, 0, 1.96, d * 0.235, { matrix: m, ink: false });
  // Slanted control deck protruding forward
  b.box(w + 0.02, 0.1, 0.34, mats.panelDark, 0, 0.92, d * 0.34, { matrix: m, rotX: 0.14 });
  b.box(w, 0.03, 0.04, mats.crystal, 0, 0.9, d * 0.51, { matrix: m, ink: false });
  // Ball-top joystick (left) + 4 illuminated arcade buttons (right)
  b.cyl(0.016, 0.02, 0.09, 8, mats.frame, -0.22, 1.01, d * 0.34, { matrix: m, ink: false });
  b.cyl(0.036, 0.036, 0.055, 10, mats.crystalCyan, -0.22, 1.065, d * 0.34, { matrix: m, ink: false });
  const btnMats = [mats.crystal, mats.crystalCyan, mats.greenLamp, mats.engineGlow];
  for (let i = 0; i < 4; i++) {
    b.cyl(0.03, 0.034, 0.025, 8, btnMats[i], 0.04 + (i % 2) * 0.11, 0.985, d * 0.29 + Math.floor(i / 2) * 0.1, { matrix: m, ink: false });
  }
  // CRT bezel & live animated screen (vertical face at z = d * 0.245, clear of control deck below and marquee above)
  b.box(w - 0.1, 0.56, 0.06, mats.screenBody, 0, 1.44, d * 0.21, { matrix: m });
  const sm = screenMat || mats.screens[0];
  b.plane(w - 0.18, 0.46, sm, 0, 1.44, d * 0.246, { matrix: m });
  return bounds(x, y, z, w + 0.06, h + 0.1, d + 0.12, rotY, origin);
}
