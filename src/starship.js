import * as THREE from 'three';
import { Builder } from './builder.js';
import { wallFrame, decorateWall, plate, vent, conduit, screen, pipeH, transitPad } from './greebles.js';

export const ORBIT = { x: 0, y: 3000, z: 0 };
export const DECK = { main: 0, lower: -4.5 };

// Helper: add an RCS quad thruster block at (x, y, z) with nozzles pointing
// outward along (sx, sy, sz).
function addRcsQuad(b, mats, x, y, z, sx, sy, sz) {
  b.box(0.85, 0.7, 0.85, mats.shipHullDark, x, y, z);
  b.cyl(0.08, 0.16, 0.34, 8, mats.frame, x + sx * 0.56, y, z, { rotZ: -sx * Math.PI / 2, ink: false });
  b.cyl(0.08, 0.16, 0.34, 8, mats.frame, x, y + sy * 0.48, z, { rotX: sy > 0 ? 0 : Math.PI, ink: false });
  b.cyl(0.08, 0.16, 0.34, 8, mats.frame, x, y, z + sz * 0.56, { rotX: sz * Math.PI / 2, ink: false });
  b.cyl(0.08, 0.16, 0.34, 8, mats.frame, x - sx * 0.56, y, z, { rotZ: sx * Math.PI / 2, ink: false });
}

// Helper: recessed viewport strip along a flank (zSide = -1 port, +1 starboard).
function addViewportStrip(b, mats, x0, x1, y0, y1, zFace, zSide, panes = 4) {
  const len = x1 - x0;
  const h = y1 - y0;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const rotY = zSide > 0 ? 0 : Math.PI;
  // dark backing + glass pane slightly proud of hull flank
  b.box(len + 0.24, h + 0.24, 0.12, mats.frame, cx, cy, zFace + zSide * 0.04);
  b.box(len, h, 0.08, mats.screenBody, cx, cy, zFace + zSide * 0.09, { ink: false });
  b.plane(len - 0.08, h - 0.08, mats.canopy, cx, cy, zFace + zSide * 0.145, { rotY });
  // vertical mullions
  for (let i = 1; i < panes; i++) {
    const mx = x0 + (len * i) / panes;
    b.box(0.14, h + 0.06, 0.14, mats.frame, mx, cy, zFace + zSide * 0.09, { ink: false });
  }
}

// The Shearwater (KSO-1): 64 m long x 18 m wide x 12 m tall orbital survey tender
// enclosing the main-deck arrival concourse and reserved main/lower deck volumes
// for phases 3 & 4.
export function buildStarship(scene, { mats, rng: r }, at = ORBIT) {
  const ax = at.x ?? ORBIT.x;
  const ay = at.y ?? ORBIT.y;
  const az = at.z ?? ORBIT.z;

  const W = 14, D = 8, H = 4.6;
  const hw = W / 2, hd = D / 2;
  const vpDz = 1.4;
  const tilt = Math.atan2(vpDz, H);
  const slant = Math.hypot(vpDz, H);
  const vpZ = -hd - vpDz / 2;
  const vpY = H / 2;

  const b = new Builder();

  // =========================================================================
  // 1. CENTRAL HABITAT SPINE (x = -16..+18, length 34 m)
  // =========================================================================
  // Main deck flanking hull sections around the concourse (x = -7..+7, z = -4..+4)
  // Forward habitat block (x = +7..+18, z = -5.4..+5.4)
  b.box(11.0, H + 0.16, 10.8, mats.shipHull, 12.5, H / 2, 0);
  // Aft habitat block (x = -16..-7, z = -5.4..+5.4)
  b.box(9.0, H + 0.16, 10.8, mats.shipHull, -11.5, H / 2, 0);
  // Starboard hull backing behind the concourse back wall (x = -7..+7, z = +4..+5.4)
  b.box(W, H + 0.16, 1.4, mats.shipHull, 0, H / 2, hd + 0.7);
  // Port & starboard chine fairings framing the concourse viewport
  b.box(0.6, H + 0.2, 1.6, mats.shipHullDark, -hw - 0.1, H / 2, -hd - 0.7);
  b.box(0.6, H + 0.2, 1.6, mats.shipHullDark, hw + 0.1, H / 2, -hd - 0.7);

  // Lower deck hull body (DECK.lower = -4.5 .. 0): stops at z = -4.0 so it
  // never obstructs looking down at Serath through the concourse viewport.
  b.box(34.0, 4.6, 8.0, mats.shipHullDark, 1.0, -2.4, 0);
  // Side armor strakes along the lower deck
  for (const sz of [-1, 1]) {
    b.box(32.0, 0.36, 0.24, mats.shipHull, 1.0, -0.35, sz * 4.08);
    b.box(30.0, 0.32, 0.22, mats.shipHull, 1.0, -4.35, sz * 4.06);
    b.box(32.0, 0.2, 0.08, mats.shipTeal, 1.0, -0.1, sz * 4.18, { ink: false });
  }

  // Two-deck viewport strips along the habitat spine (lining up with concourse)
  for (const sz of [-1, 1]) {
    // main deck viewports fore and aft of the concourse
    addViewportStrip(b, mats, 8.2, 16.8, 0.9, 2.7, sz * 5.4, sz, 4);
    addViewportStrip(b, mats, -15.0, -8.2, 0.9, 2.7, sz * 5.4, sz, 3);
    // lower deck viewports
    addViewportStrip(b, mats, 8.0, 16.4, -3.1, -1.5, sz * 4.0, sz, 4);
    addViewportStrip(b, mats, -14.8, -8.0, -3.1, -1.5, sz * 4.0, sz, 3);
  }
  // starboard concourse-span exterior viewports matching the port concourse bay
  addViewportStrip(b, mats, -6.2, 6.2, 0.9, 3.6, 5.4, 1, 5);
  addViewportStrip(b, mats, -5.6, 5.6, -3.1, -1.5, 4.0, 1, 4);

  // Roof deck slab & raised dorsal spine (y = 4.6..6.3)
  b.box(34.0, 0.65, 10.8, mats.shipHull, 1.0, H + 0.35, 0);
  b.box(32.0, 1.0, 6.4, mats.shipHull, 0.5, H + 1.18, 0);
  b.box(30.0, 0.16, 0.55, mats.shipTeal, 0.5, H + 1.72, 0, { ink: false });
  for (const sz of [-1, 1]) {
    b.box(31.0, 0.22, 0.12, mats.shipHullDark, 0.5, H + 1.15, sz * 3.24, { ink: false });
    b.box(33.4, 0.22, 0.1, mats.shipTeal, 1.0, H + 0.38, sz * 5.44, { ink: false });
  }

  // =========================================================================
  // 2. TAPERED FORWARD BRIDGE SECTION (x = +18..+32, length 14 m)
  // =========================================================================
  // Stepped tapering bow tiers
  b.box(6.0, 8.6, 9.4, mats.shipHull, 21.0, 0.5, 0);
  b.box(5.0, 6.4, 6.6, mats.shipHull, 26.5, 0.4, 0);
  b.box(3.2, 3.6, 4.0, mats.shipHullDark, 30.5, 0.2, 0);
  // Forward chin fairing & prow nose cap
  b.box(4.8, 1.1, 5.4, mats.shipHullDark, 26.2, -3.2, 0);
  b.box(1.4, 2.2, 2.4, mats.shipHull, 32.1, 0.3, 0);
  b.box(0.24, 1.6, 2.5, mats.shipTeal, 32.85, 0.3, 0, { ink: false });
  // Twin forward sensor booms extending from the prow
  for (const sz of [-1, 1]) {
    b.cyl(0.09, 0.16, 2.6, 8, mats.frame, 33.4, 0.1, sz * 1.1, { rotZ: Math.PI / 2 });
    b.box(5.6, 0.22, 0.08, mats.shipTeal, 21.0, 2.4, sz * 4.74, { ink: false });
    b.box(4.6, 0.22, 0.08, mats.shipTeal, 26.5, 1.8, sz * 3.34, { ink: false });
  }

  // Elevated forward bridge module with wraparound canopy band
  b.box(6.2, 1.8, 6.0, mats.shipHull, 21.2, 5.5, 0);
  b.box(6.6, 0.32, 6.4, mats.shipHullDark, 21.2, 6.48, 0);
  // Wraparound canopy band (front +X and both flanks +-Z)
  b.box(0.18, 0.96, 5.4, mats.screenBody, 24.34, 5.55, 0, { ink: false });
  b.plane(5.2, 0.86, mats.canopy, 24.46, 5.55, 0, { rotY: Math.PI / 2 });
  for (const mz of [-1.8, 0, 1.8]) b.box(0.24, 1.0, 0.16, mats.frame, 24.36, 5.55, mz, { ink: false });
  for (const sz of [-1, 1]) {
    b.box(5.2, 0.96, 0.18, mats.screenBody, 21.5, 5.55, sz * 3.04, { ink: false });
    b.plane(5.0, 0.86, mats.canopy, 21.5, 5.55, sz * 3.16, { rotY: sz > 0 ? 0 : Math.PI });
    for (const mx of [19.8, 21.6, 23.4]) b.box(0.16, 1.0, 0.24, mats.frame, mx, 5.55, sz * 3.06, { ink: false });
  }

  // =========================================================================
  // 3. VENTRAL HANGAR BAY WITH CLOSED CLAMSHELL DOORS (x = -10..+10)
  // =========================================================================
  b.box(20.0, 1.0, 7.6, mats.shipHullDark, 0, -5.0, 0);
  // Closed clamshell door leaves (phase 6 opens these later)
  for (const sz of [-1, 1]) {
    b.box(14.8, 0.28, 3.1, mats.door, 0, -5.54, sz * 1.62);
    // structural stiffening ribs across each clamshell leaf
    for (const rx of [-5.2, -1.8, 1.8, 5.2]) {
      b.box(0.24, 0.14, 2.9, mats.frame, rx, -5.68, sz * 1.62, { ink: false });
    }
    // hazard stripes along port & starboard hangar perimeter
    b.box(16.0, 0.1, 0.42, mats.stripes, 0, -5.52, sz * 3.45, { ink: false });
  }
  // Center seam & fore/aft hazard stripes
  b.box(15.0, 0.14, 0.14, mats.shipTeal, 0, -5.66, 0, { ink: false });
  for (const sx of [-1, 1]) {
    b.box(0.5, 0.1, 6.8, mats.stripes, sx * 7.8, -5.52, 0, { ink: false });
  }

  // =========================================================================
  // 4. AFT ENGINEERING BLOCK & TWIN DRIVE NACELLES (x = -32..-16)
  // =========================================================================
  // Core engineering block
  b.box(11.0, 9.6, 10.4, mats.shipHull, -21.5, 0.3, 0);
  b.box(9.6, 1.4, 6.2, mats.shipHullDark, -21.5, 5.7, 0);
  b.box(8.8, 1.1, 6.8, mats.shipHullDark, -21.5, -4.8, 0);
  // Aft transom & twin secondary vernier nozzles
  b.box(1.0, 6.8, 8.2, mats.shipHullDark, -27.3, 0.2, 0);
  for (const sz of [-1, 1]) {
    b.cyl(0.75, 0.95, 1.0, 12, mats.frame, -28.0, -0.6, sz * 2.4, { rotZ: Math.PI / 2 });
    b.cyl(0.58, 0.58, 0.16, 12, mats.engineGlow, -28.52, -0.6, sz * 2.4, { rotZ: Math.PI / 2, ink: false });
  }

  // Outboard pylons & twin drive nacelles (reaching z = +-9.0 -> 18 m total beam)
  for (const sz of [-1, 1]) {
    // Structural pylon linking engineering core to nacelle
    b.box(10.0, 2.2, 2.4, mats.shipHullDark, -21.5, 0.4, sz * 5.8);
    b.box(8.8, 0.24, 2.2, mats.shipTeal, -21.0, 1.56, sz * 5.8, { ink: false });

    // Main nacelle body (z center +-7.4, width 3.2 -> outer face at +-9.0)
    b.box(15.0, 3.6, 3.2, mats.shipHull, -22.0, 0.4, sz * 7.4);
    b.box(13.6, 0.34, 3.32, mats.shipHullDark, -22.0, 2.28, sz * 7.4);
    b.box(13.6, 0.34, 3.32, mats.shipHullDark, -22.0, -1.48, sz * 7.4);
    b.box(12.8, 0.26, 0.1, mats.shipTeal, -22.0, 0.4, sz * 9.04, { ink: false });

    // Forward nacelle intake cowling
    b.box(1.4, 3.0, 2.8, mats.shipHullDark, -14.1, 0.4, sz * 7.4);
    b.box(0.24, 2.2, 2.0, mats.screenBody, -13.36, 0.4, sz * 7.4, { ink: false });

    // Aft main drive shroud & glowing engine nozzle (reaches x = -32.0)
    b.cyl(1.42, 1.62, 2.0, 14, mats.shipHullDark, -30.5, 0.4, sz * 7.4, { rotZ: Math.PI / 2 });
    b.cyl(1.18, 1.32, 0.55, 14, mats.frame, -31.7, 0.4, sz * 7.4, { rotZ: Math.PI / 2 });
    b.cyl(1.06, 1.06, 0.18, 14, mats.engineGlow, -31.98, 0.4, sz * 7.4, { rotZ: Math.PI / 2, ink: false });
  }

  // =========================================================================
  // 5. DORSAL RADIATOR FINS, SENSOR MAST, AND SURVEY DISH
  // =========================================================================
  // Three pairs of dorsal radiator fins along the aft spine
  for (const fx of [-24.5, -21.0, -17.5]) {
    for (const sz of [-1, 1]) {
      b.box(2.2, 3.2, 0.24, mats.shipHullDark, fx, 7.6, sz * 2.2, { rotX: sz * 0.22 });
      b.box(1.8, 2.6, 0.3, mats.panelDark, fx, 7.6, sz * 2.2, { rotX: sz * 0.22, ink: false });
      b.box(2.25, 0.14, 0.28, mats.shipTeal, fx, 9.15, sz * 2.52, { rotX: sz * 0.22, ink: false });
    }
  }

  // Dorsal sensor mast with cross-yardarms
  b.cyl(0.22, 0.38, 4.8, 10, mats.frame, 12.2, 8.7, 0);
  b.box(0.55, 0.55, 3.2, mats.shipHullDark, 12.2, 9.6, 0);
  b.box(0.32, 0.22, 1.8, mats.shipTeal, 12.2, 10.4, 0, { ink: false });
  b.cyl(0.08, 0.12, 1.2, 8, mats.frame, 12.2, 11.4, 0);

  // Dorsal survey dish (a nod to Kestrel Outpost's dish)
  b.cyl(0.32, 0.48, 2.2, 10, mats.frame, -3.8, 7.4, 1.6);
  b.box(1.2, 0.36, 1.2, mats.shipHullDark, -3.8, 6.45, 1.6);
  const dishGeo = new THREE.SphereGeometry(2.1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 3);
  dishGeo.rotateX(-Math.PI / 2 + 0.55);
  dishGeo.rotateY(0.45);
  dishGeo.translate(-3.8, 8.5, 1.6);
  b.add(dishGeo, mats.shipHull, { angle: 60 });
  b.cyl(0.07, 0.1, 1.3, 8, mats.shipTeal, -3.25, 9.05, 0.75, { rotX: -0.95, rotZ: -0.45, ink: false });

  // =========================================================================
  // 6. RCS QUADS AT CORNERS
  // =========================================================================
  for (const sy of [-1, 1]) {
    for (const sz of [-1, 1]) {
      // Forward bow corner quads
      addRcsQuad(b, mats, 23.6, sy * 3.6 + 0.5, sz * 4.7, 1, sy, sz);
      // Aft nacelle outboard corner quads
      addRcsQuad(b, mats, -28.6, sy * 1.9 + 0.4, sz * 8.8, -1, sy, sz);
    }
  }

  // =========================================================================
  // 7. RUNNING LIGHTS (port red, starboard green, 1.6 s white strobes)
  // =========================================================================
  // Port (-Z) red nav lamps & Starboard (+Z) green nav lamps
  for (const sz of [-1, 1]) {
    const navMat = sz < 0 ? mats.redLamp : mats.greenLamp;
    b.box(0.55, 0.32, 0.24, navMat, 28.4, 1.6, sz * 3.42, { ink: false });
    b.box(0.65, 0.36, 0.26, navMat, -15.2, 1.8, sz * 9.12, { ink: false });
    b.box(0.48, 0.28, 0.22, navMat, 16.4, 4.7, sz * 5.5, { ink: false });
    // Aft nacelle wingtip white strobes
    b.box(0.36, 0.36, 0.36, mats.strobeLamp, -29.2, 2.45, sz * 9.0, { ink: false });
  }
  // Dorsal mast tip & ventral keel white strobes
  b.box(0.42, 0.42, 0.42, mats.strobeLamp, 12.2, 12.15, 0, { ink: false });
  b.box(0.42, 0.36, 0.42, mats.strobeLamp, 22.0, -4.05, 0, { ink: false });

  // =========================================================================
  // 8. EXTERIOR HULL DRESSING (greebles, panel seams, vents, conduits)
  // =========================================================================
  // Panel-seam vertical ribs along the habitat flanks
  for (const sz of [-1, 1]) {
    for (const rx of [-15.8, -7.2, 7.2, 17.8]) {
      b.box(0.24, H + 0.24, 0.14, mats.shipHullDark, rx, H / 2, sz * 5.44, { ink: false });
    }
    // Exterior wall frames for greebles on aft engineering flanks
    const engWall = {
      matrix: wallFrame(new THREE.Vector3(-21.5, -4.0, sz * 5.2), sz > 0 ? 0 : Math.PI),
      uMin: -4.6, uMax: 4.6, vMin: 0.6, vMax: 8.4,
      exclude: [[-1.6, 1.6, 5.2, 7.8]],
    };
    decorateWall(b, mats, r, engWall, { density: 0.48, cell: 1.8 });
    vent(b, mats, r, engWall, -3.2, 2.2, 1.8, 1.1);
    vent(b, mats, r, engWall, 3.2, 2.2, 1.8, 1.1);
    conduit(b, mats, r, engWall, 0, 1.8);

    // Targeted greebles on aft habitat lower flanks
    const habLow = {
      matrix: wallFrame(new THREE.Vector3(0, -4.5, sz * 4.0), sz > 0 ? 0 : Math.PI),
      uMin: -15.0, uMax: 17.0, vMin: 0.5, vMax: 4.0,
      exclude: [[-15.2, -7.6, 1.0, 3.5], [7.6, 16.8, 1.0, 3.5], [-6.2, 6.2, 1.0, 3.5]],
    };
    plate(b, mats, r, habLow, -6.8, 2.2, 1.4, 1.2);
    plate(b, mats, r, habLow, 6.8, 2.2, 1.4, 1.2);
    vent(b, mats, r, habLow, -15.4, 2.2, 1.2, 0.9);
    vent(b, mats, r, habLow, 17.2, 2.2, 1.2, 0.9);
  }
  // Aft maintenance hatch hazard stripes on engineering block
  for (const sz of [-1, 1]) {
    b.box(2.8, 0.16, 0.08, mats.stripes, -21.5, -3.2, sz * 5.26, { ink: false });
  }

  // =========================================================================
  // 9. CONCOURSE SHELL (floor plates, ceiling, angled viewport over Serath)
  // =========================================================================
  for (let x = -hw + 1; x < hw; x += 2) {
    for (let z = -hd + 1; z < hd; z += 2) {
      b.box(1.94, 0.06, 1.94, mats.floor, x, -0.03, z);
    }
  }
  b.box(W, 0.06, D + vpDz, mats.ceiling, 0, H + 0.03, -vpDz / 2);
  for (const x of [-4.5, -1.5, 1.5, 4.5]) b.box(0.24, 0.2, D + vpDz - 0.2, mats.frame, x, H - 0.1, -vpDz / 2);
  b.box(W, 0.18, 0.26, mats.frame, 0, H - 0.09, 0.2);

  // Angled full-height viewport wall overlooking Serath
  b.box(W + 0.2, 0.1, 0.28, mats.frame, 0, -0.05, -hd);
  b.box(W + 0.2, 0.24, 0.35, mats.frame, 0, H - 0.08, -hd - vpDz);
  for (const x of [-hw, -2.8, 2.8, hw]) {
    b.box(0.22, slant, 0.3, mats.frame, x, vpY, vpZ, { rotX: -tilt });
  }
  b.box(W, 0.14, 0.24, mats.frame, 0, 3.8, -hd - vpDz * (3.8 / H), { rotX: -tilt });
  b.plane(W, slant, mats.glass, 0, vpY, vpZ, { rotX: -tilt });

  const group = b.finish(scene);
  group.position.set(ax, ay, az);
  group.updateMatrixWorld(true);

  // =========================================================================
  // 10. EXTERIOR MARKINGS (layer 1 decals so ToonPost never boxes them)
  // =========================================================================
  const mb = new Builder();
  // "SHEARWATER" + "KSO-1" lettering on both flanks
  mb.plane(7.2, 1.8, mats.shipName, 12.5, 3.72, 5.46);
  mb.plane(7.2, 1.8, mats.shipName, 12.5, 3.72, -5.46, { rotY: Math.PI });
  // Registry "KSO-1" on aft engineering flanks and forward dorsal bow deck
  mb.plane(3.2, 1.2, mats.shipRegistry, -21.5, 2.6, 5.26);
  mb.plane(3.2, 1.2, mats.shipRegistry, -21.5, 2.6, -5.26, { rotY: Math.PI });
  mb.plane(3.4, 1.28, mats.shipRegistry, 26.5, 3.66, 0, { rotX: -Math.PI / 2 });
  // Original Shearwater emblem on the dorsal hull spine
  mb.plane(4.4, 4.4, mats.shipEmblem, 3.5, H + 1.74, 0, { rotX: -Math.PI / 2 });
  mb.finish(group, { layer: 1 });

  // =========================================================================
  // 11. INTERIOR FURNISHINGS & CONCOURSE EMBLEM (hidden in outside view)
  // =========================================================================
  const ib = new Builder();
  const obstacles = [];

  // slim viewport safety railing (kept low and near the glass so Serath stays clear below)
  const rz = -hd + 0.15;
  for (let x = -6.5; x <= 6.5; x += 2.6) ib.cyl(0.025, 0.025, 0.78, 8, mats.frame, x, 0.39, rz);
  ib.cyl(0.028, 0.028, 13.2, 8, mats.frame, 0, 0.78, rz, { rotZ: Math.PI / 2 });

  // kick plates, cornices, and floor-edge guide strips
  const trim = (len, x, z, rotY) => {
    const m = wallFrame(new THREE.Vector3(x, 0, z), rotY);
    ib.box(len, 0.32, 0.08, mats.dark, 0, 0.16, 0.04, { matrix: m });
    ib.box(len, 0.26, 0.1, mats.shipHullDark, 0, H - 0.13, 0.05, { matrix: m });
  };
  trim(W, 0, hd, Math.PI);
  trim(D, -hw, 0, Math.PI / 2);
  trim(D, hw, 0, -Math.PI / 2);
  ib.box(W - 0.6, 0.02, 0.07, mats.shipTeal, 0, 0.01, hd - 0.14, { ink: false });
  ib.box(0.07, 0.02, D - 0.6, mats.shipTeal, -hw + 0.14, 0.01, 0, { ink: false });
  ib.box(0.07, 0.02, D - 0.6, mats.shipTeal, hw - 0.14, 0.01, 0, { ink: false });

  // ceiling light strips
  for (const x of [-4.5, 0, 4.5]) {
    for (const z of [-1.8, 1.8]) {
      ib.box(2.4, 0.1, 0.48, mats.panelDark, x, H - 0.05, z);
      ib.box(2.1, 0.05, 0.26, mats.cabinLight, x, H - 0.11, z, { ink: false });
    }
  }

  // wall dressing via decorateWall (excluding emblem plaque on back wall)
  const left = { matrix: wallFrame(new THREE.Vector3(-hw, 0, 0), Math.PI / 2), uMin: -hd + 0.3, uMax: hd - 0.3, vMin: 0.45, vMax: H - 0.4, exclude: [] };
  const right = { matrix: wallFrame(new THREE.Vector3(hw, 0, 0), -Math.PI / 2), uMin: -hd + 0.3, uMax: hd - 0.3, vMin: 0.45, vMax: H - 0.4, exclude: [[-1.6, 2.8, 0, 3.6]] };
  const back = { matrix: wallFrame(new THREE.Vector3(0, 0, hd), Math.PI), uMin: -hw + 0.3, uMax: hw - 0.3, vMin: 0.45, vMax: H - 0.4, exclude: [[-5.2, 1.4, 0, 1.2], [-3.2, -1.2, 1.9, 3.3], [-4.4, -2.2, 1.5, 3.6], [1.4, 3.8, 1.5, 3.6]] };
  pipeH(ib, mats, r, back, 0, H - 0.65, 11);
  back.exclude.push([-6.5, 6.5, H - 0.9, H - 0.4]);
  screen(ib, mats, r, back, -2.2, 2.6, 1.3, 0.9, 2);
  decorateWall(ib, mats, r, left, { density: 0.75, cell: 1.1 });
  decorateWall(ib, mats, r, right, { density: 0.7, cell: 1.1 });
  decorateWall(ib, mats, r, back, { density: 0.72, cell: 1.1 });

  // Concourse Shearwater emblem plaque on back wall (facing -Z)
  ib.box(1.9, 1.9, 0.1, mats.shipHullDark, -2.6, 2.55, hd - 0.05);

  // sealed bulkhead door at the +X end, marked for the main deck (phase 3)
  const dm = wallFrame(new THREE.Vector3(hw, 0, 0), -Math.PI / 2);
  ib.box(2.6, 0.35, 0.35, mats.frame, 0, 2.95, 0.15, { matrix: dm });
  ib.box(0.28, 3.0, 0.35, mats.frame, -1.18, 1.5, 0.15, { matrix: dm });
  ib.box(0.28, 3.0, 0.35, mats.frame, 1.18, 1.5, 0.15, { matrix: dm });
  ib.box(2.08, 2.78, 0.16, mats.door, 0, 1.4, 0.08, { matrix: dm });
  ib.box(0.08, 2.7, 0.06, mats.shipTeal, 0, 1.4, 0.18, { matrix: dm, ink: false });
  ib.box(1.9, 0.12, 0.04, mats.stripes, 0, 0.42, 0.18, { matrix: dm, ink: false });
  ib.box(0.5, 0.08, 0.06, mats.redLamp, 0, 3.22, 0.16, { matrix: dm, ink: false });
  screen(ib, mats, r, right, 2.0, 2.1, 1.0, 0.75, 1);

  // benches along the back wall
  for (const bx of [0.2, 3.6]) {
    ib.box(2.4, 0.42, 0.58, mats.shipHullDark, bx, 0.21, hd - 0.65);
    ib.box(2.5, 0.08, 0.68, mats.shipTeal, bx, 0.46, hd - 0.65);
    obstacles.push({ x0: ax + bx - 1.3, x1: ax + bx + 1.3, z0: az + hd - 1.05, z1: az + hd, y0: ay, y1: ay + 1.2 });
  }

  // transit pad: glowing 1.2 m ring and pedestal console on the west side of the concourse
  const padLocal = { x: -3.8, z: 1.4 };
  const ped = transitPad(ib, mats, padLocal.x, padLocal.z, Math.PI, {
    ringMat: mats.crystalCyan,
    accentMat: mats.shipHullDark,
    screenVariant: 0,
  });
  obstacles.push({ x: ax + ped.x, z: az + ped.z, r: 0.45, y0: ay, y1: ay + 2.0 });

  const interior = ib.finish(group);
  // Concourse emblem decal on layer 1, parented to interior so it hides when outside
  const imb = new Builder();
  imb.plane(1.65, 1.65, mats.shipEmblem, -2.6, 2.55, hd - 0.12, { rotY: Math.PI });
  imb.finish(interior, { layer: 1 });

  // at most 2 PointLights, parented to interior so light count stays constant outside orbit
  for (const x of [-3.5, 3.5]) {
    const l = new THREE.PointLight(0xfff0dd, 18, 18, 2);
    l.position.set(x, H - 0.45, 0);
    interior.add(l);
  }

  return {
    group,
    interior,
    center: new THREE.Vector3(ax, ay + 0.5, az),
    allowed: [
      { x0: ax - hw + 0.4, x1: ax + hw - 0.4, z0: az - hd + 0.4, z1: az + hd - 0.4, y: ay, indoor: true, zone: 'concourse', surface: 'deck' },
    ],
    obstacles,
    doors: [],
    arrival: { pos: new THREE.Vector3(ax, ay, az - 3.48), yaw: 0 },
    pad: { x: ax + padLocal.x, z: az + padLocal.z, r: 1.5 },
  };
}
