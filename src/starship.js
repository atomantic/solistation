import * as THREE from 'three';
import { Builder } from './builder.js';
import { wallFrame, decorateWall, plate, vent, conduit, screen, pipeH, pipeV, transitPad } from './greebles.js';
import { chair, bench, table, bunk, locker, console as propConsole, rack, crate, pottedPlant } from './props.js';
import { rng } from './util.js';

export const ORBIT = { x: 0, y: 3000, z: 0 };
export const DECK = { main: 0, lower: -4.5 };

const DOOR_H = 2.6;
const POOL_SIZE = 6;
const POOL_TRANSITION_SEC = 0.4;

// Zone table for the Shearwater (ship-local coordinates relative to ORBIT).
// Walkable regions, doorways, sliding doors, lighting fixtures, zone culling,
// acoustics, and wayfinding all key off this table.
export const ZONES = [
  {
    id: 'concourse',
    name: 'Concourse',
    deck: 'main',
    bounds: { x0: -7.0, x1: 7.0, z0: -4.0, z1: 4.0 },
    floorY: DECK.main,
    height: 4.6,
    surface: 'deck',
    acoustics: { dims: [14, 4.6, 8], absorption: 0.14 },
    doors: [
      { to: 'spineAft', x0: 7.0, x1: 7.0, z0: -1.0, z1: 1.0 },
    ],
    fixtures: [
      { x: -3.5, y: 4.15, z: 0, color: 0xfff0dd, power: 18 },
      { x: 3.5, y: 4.15, z: 0, color: 0xfff0dd, power: 18 },
    ],
  },
  {
    id: 'spineAft',
    name: 'Main Spine (Aft)',
    deck: 'main',
    bounds: { x0: 7.0, x1: 13.8, z0: -1.2, z1: 1.2 },
    floorY: DECK.main,
    height: 3.8,
    surface: 'deck',
    acoustics: { dims: [6.8, 3.8, 2.4], absorption: 0.12 },
    doors: [
      { to: 'concourse', x0: 7.0, x1: 7.0, z0: -1.0, z1: 1.0 },
      { to: 'wardroom', x0: 9.4, x1: 11.2, z0: -1.2, z1: -1.2 },
      { to: 'medbay', x0: 7.8, x1: 9.4, z0: 1.2, z1: 1.2 },
      { to: 'stairwell', x0: 10.5, x1: 12.1, z0: 1.2, z1: 1.2 },
      { to: 'spineFore', x0: 13.8, x1: 13.8, z0: -1.0, z1: 1.0 },
    ],
    fixtures: [
      { x: 10.4, y: 3.45, z: 0, color: 0xfff0dd, power: 16 },
    ],
  },
  {
    id: 'spineFore',
    name: 'Main Spine (Forward)',
    deck: 'main',
    bounds: { x0: 13.8, x1: 20.0, z0: -1.2, z1: 1.2 },
    floorY: DECK.main,
    height: 3.8,
    surface: 'deck',
    acoustics: { dims: [6.2, 3.8, 2.4], absorption: 0.12 },
    doors: [
      { to: 'spineAft', x0: 13.8, x1: 13.8, z0: -1.0, z1: 1.0 },
      { to: 'surveyLab', x0: 15.8, x1: 17.6, z0: -1.2, z1: -1.2 },
      { to: 'quarters', x0: 14.2, x1: 15.8, z0: 1.2, z1: 1.2 },
      { to: 'bridge', x0: 20.0, x1: 20.0, z0: -1.0, z1: 1.0 },
    ],
    fixtures: [
      { x: 16.9, y: 3.45, z: 0, color: 0xfff0dd, power: 16 },
    ],
  },
  {
    id: 'wardroom',
    name: 'Wardroom & Galley',
    deck: 'main',
    bounds: { x0: 7.0, x1: 13.8, z0: -5.2, z1: -1.2 },
    floorY: DECK.main,
    height: 3.8,
    surface: 'deck',
    acoustics: { dims: [6.8, 3.8, 4.0], absorption: 0.22 },
    doors: [
      { to: 'spineAft', x0: 9.4, x1: 11.2, z0: -1.2, z1: -1.2 },
    ],
    fixtures: [
      { x: 9.0, y: 3.45, z: -3.2, color: 0xffebd2, power: 18 },
      { x: 12.0, y: 3.45, z: -3.2, color: 0xffebd2, power: 18 },
    ],
  },
  {
    id: 'surveyLab',
    name: 'Survey Lab',
    deck: 'main',
    bounds: { x0: 13.8, x1: 20.0, z0: -5.2, z1: -1.2 },
    floorY: DECK.main,
    height: 3.8,
    surface: 'deck',
    acoustics: { dims: [6.2, 3.8, 4.0], absorption: 0.16 },
    doors: [
      { to: 'spineFore', x0: 15.8, x1: 17.6, z0: -1.2, z1: -1.2 },
    ],
    fixtures: [
      { x: 15.6, y: 3.45, z: -3.2, color: 0xe6f6ff, power: 18 },
      { x: 18.4, y: 3.45, z: -3.2, color: 0xe6f6ff, power: 16 },
    ],
  },
  {
    id: 'medbay',
    name: 'Medbay',
    deck: 'main',
    bounds: { x0: 7.0, x1: 10.2, z0: 1.2, z1: 5.2 },
    floorY: DECK.main,
    height: 3.8,
    surface: 'deck',
    acoustics: { dims: [3.2, 3.8, 4.0], absorption: 0.18 },
    doors: [
      { to: 'spineAft', x0: 7.8, x1: 9.4, z0: 1.2, z1: 1.2 },
    ],
    fixtures: [
      { x: 8.6, y: 3.45, z: 3.2, color: 0xecfaff, power: 20 },
    ],
  },
  {
    id: 'stairwell',
    name: 'Stairwell Head',
    deck: 'main',
    bounds: { x0: 10.2, x1: 12.4, z0: 1.2, z1: 5.2 },
    floorY: DECK.main,
    height: 3.8,
    surface: 'grate',
    acoustics: { dims: [2.2, 3.8, 4.0], absorption: 0.11 },
    doors: [
      { to: 'spineAft', x0: 10.5, x1: 12.1, z0: 1.2, z1: 1.2 },
    ],
    fixtures: [
      { x: 11.3, y: 3.45, z: 3.2, color: 0xfff0dd, power: 16 },
    ],
  },
  {
    id: 'quarters',
    name: 'Crew Quarters',
    deck: 'main',
    bounds: { x0: 12.4, x1: 20.0, z0: 1.2, z1: 2.6 },
    floorY: DECK.main,
    height: 3.6,
    surface: 'deck',
    acoustics: { dims: [7.6, 3.6, 1.4], absorption: 0.2 },
    doors: [
      { to: 'spineFore', x0: 14.2, x1: 15.8, z0: 1.2, z1: 1.2 },
      { to: 'cabin1', x0: 13.25, x1: 14.1, z0: 2.6, z1: 2.6 },
      { to: 'cabin2', x0: 15.15, x1: 16.0, z0: 2.6, z1: 2.6 },
      { to: 'cabin3', x0: 17.05, x1: 17.9, z0: 2.6, z1: 2.6 },
      { to: 'cabin4', x0: 18.95, x1: 19.8, z0: 2.6, z1: 2.6 },
    ],
    fixtures: [
      { x: 14.4, y: 3.28, z: 1.9, color: 0xffebd4, power: 13 },
      { x: 18.2, y: 3.28, z: 1.9, color: 0xffebd4, power: 13 },
    ],
  },
  {
    id: 'cabin1',
    name: 'Cabin 1',
    deck: 'main',
    bounds: { x0: 12.4, x1: 14.3, z0: 2.6, z1: 5.2 },
    floorY: DECK.main,
    height: 3.4,
    surface: 'deck',
    acoustics: { dims: [1.9, 3.4, 2.6], absorption: 0.3 },
    doors: [
      { to: 'quarters', x0: 13.25, x1: 14.1, z0: 2.6, z1: 2.6 },
    ],
    fixtures: [
      { x: 13.35, y: 3.12, z: 3.9, color: 0xffe8cc, power: 13 },
    ],
  },
  {
    id: 'cabin2',
    name: 'Cabin 2',
    deck: 'main',
    bounds: { x0: 14.3, x1: 16.2, z0: 2.6, z1: 5.2 },
    floorY: DECK.main,
    height: 3.4,
    surface: 'deck',
    acoustics: { dims: [1.9, 3.4, 2.6], absorption: 0.3 },
    doors: [
      { to: 'quarters', x0: 15.15, x1: 16.0, z0: 2.6, z1: 2.6 },
    ],
    fixtures: [
      { x: 15.25, y: 3.12, z: 3.9, color: 0xffe8cc, power: 13 },
    ],
  },
  {
    id: 'cabin3',
    name: 'Cabin 3',
    deck: 'main',
    bounds: { x0: 16.2, x1: 18.1, z0: 2.6, z1: 5.2 },
    floorY: DECK.main,
    height: 3.4,
    surface: 'deck',
    acoustics: { dims: [1.9, 3.4, 2.6], absorption: 0.3 },
    doors: [
      { to: 'quarters', x0: 17.05, x1: 17.9, z0: 2.6, z1: 2.6 },
    ],
    fixtures: [
      { x: 17.15, y: 3.12, z: 3.9, color: 0xffe8cc, power: 13 },
    ],
  },
  {
    id: 'cabin4',
    name: 'Cabin 4',
    deck: 'main',
    bounds: { x0: 18.1, x1: 20.0, z0: 2.6, z1: 5.2 },
    floorY: DECK.main,
    height: 3.4,
    surface: 'deck',
    acoustics: { dims: [1.9, 3.4, 2.6], absorption: 0.3 },
    doors: [
      { to: 'quarters', x0: 18.95, x1: 19.8, z0: 2.6, z1: 2.6 },
    ],
    fixtures: [
      { x: 19.05, y: 3.12, z: 3.9, color: 0xffe8cc, power: 13 },
    ],
  },
  {
    id: 'bridge',
    name: 'Bridge',
    deck: 'main',
    bounds: { x0: 20.0, x1: 26.0, z0: -3.8, z1: 3.8 },
    floorY: DECK.main,
    height: 4.0,
    surface: 'deck',
    acoustics: { dims: [6.0, 4.0, 7.6], absorption: 0.16 },
    doors: [
      { to: 'spineFore', x0: 20.0, x1: 20.0, z0: -1.0, z1: 1.0 },
    ],
    fixtures: [
      { x: 22.0, y: 3.65, z: -1.8, color: 0xe6f4ff, power: 18 },
      { x: 22.0, y: 3.65, z: 1.8, color: 0xe6f4ff, power: 18 },
      { x: 24.4, y: 3.65, z: 0, color: 0xfff0dd, power: 16 },
    ],
  },
];

// Helper: add an RCS quad thruster block at (x, y, z) with nozzles pointing
// outward along (sx, sy, sz).
function addRcsQuad(b, mats, x, y, z, sx, sy, sz) {
  b.box(0.85, 0.7, 0.85, mats.shipHullDark, x, y, z);
  b.cyl(0.08, 0.16, 0.34, 8, mats.frame, x + sx * 0.56, y, z, { rotZ: -sx * Math.PI / 2, ink: false });
  b.cyl(0.08, 0.16, 0.34, 8, mats.frame, x, y + sy * 0.48, z, { rotX: sy > 0 ? 0 : Math.PI, ink: false });
  b.cyl(0.08, 0.16, 0.34, 8, mats.frame, x, y, z + sz * 0.56, { rotX: sz * Math.PI / 2, ink: false });
  b.cyl(0.08, 0.16, 0.34, 8, mats.frame, x - sx * 0.56, y, z, { rotZ: sx * Math.PI / 2, ink: false });
}

// Helper: recessed viewport strip along an exterior hull flank (solid backing,
// used only where no transparent interior window sits behind it).
function addViewportStrip(b, mats, x0, x1, y0, y1, zFace, zSide, panes = 4) {
  const len = x1 - x0;
  const h = y1 - y0;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const rotY = zSide > 0 ? 0 : Math.PI;
  b.box(len + 0.24, h + 0.24, 0.12, mats.frame, cx, cy, zFace + zSide * 0.04);
  b.box(len, h, 0.08, mats.screenBody, cx, cy, zFace + zSide * 0.09, { ink: false });
  b.plane(len - 0.08, h - 0.08, mats.canopy, cx, cy, zFace + zSide * 0.145, { rotY });
  for (let i = 1; i < panes; i++) {
    const mx = x0 + (len * i) / panes;
    b.box(0.14, h + 0.06, 0.14, mats.frame, mx, cy, zFace + zSide * 0.09, { ink: false });
  }
}

// Helper: build a wall slab with rectangular openings (doors or windows) in
// wall-local coordinates (u along wall [-len/2..+len/2], v up [0..H], z thickness).
function addWallWithOpenings(b, mats, matrix, len, h, thick, openings, wallMat = mats.wall, { trim = true } = {}) {
  const uMin = -len / 2;
  const uMax = len / 2;
  const sorted = [...openings].sort((a, c) => a.u0 - c.u0);
  const zMid = -thick / 2;
  let cursor = uMin;

  for (const op of sorted) {
    const a = Math.max(uMin, op.u0);
    const c = Math.min(uMax, op.u1);
    if (a > cursor + 0.01) {
      const segW = a - cursor;
      const segU = (cursor + a) / 2;
      b.box(segW, h, thick, wallMat, segU, h / 2, zMid, { matrix });
      if (trim) {
        b.box(segW, 0.28, 0.06, mats.dark, segU, 0.14, 0.03, { matrix });
        b.box(segW, 0.2, 0.08, mats.shipHullDark, segU, h - 0.1, 0.04, { matrix });
      }
    }
    const ow = c - a;
    const ou = (a + c) / 2;
    if (ow > 0.01) {
      if (op.v0 > 0.01) {
        b.box(ow, op.v0, thick, wallMat, ou, op.v0 / 2, zMid, { matrix });
        if (trim) b.box(ow, 0.28, 0.06, mats.dark, ou, 0.14, 0.03, { matrix });
      }
      if (op.v1 < h - 0.01) {
        const hh = h - op.v1;
        b.box(ow, hh, thick, wallMat, ou, op.v1 + hh / 2, zMid, { matrix });
        if (trim) b.box(ow, 0.2, 0.08, mats.shipHullDark, ou, h - 0.1, 0.04, { matrix });
      }
      if (op.kind === 'door') {
        b.box(ow + 0.26, 0.2, 0.16, mats.frame, ou, op.v1 + 0.1, 0.04, { matrix });
        b.box(0.14, op.v1, 0.16, mats.frame, a - 0.06, op.v1 / 2, 0.04, { matrix });
        b.box(0.14, op.v1, 0.16, mats.frame, c + 0.06, op.v1 / 2, 0.04, { matrix });
        b.box(0.42, 0.06, 0.04, mats.shipTeal, ou, op.v1 + 0.24, 0.08, { matrix, ink: false });
      } else if (op.kind === 'window') {
        const oh = op.v1 - op.v0;
        const ov = (op.v0 + op.v1) / 2;
        b.box(ow + 0.16, 0.12, thick + 0.1, mats.frame, ou, op.v0 - 0.04, zMid, { matrix });
        b.box(ow + 0.16, 0.12, thick + 0.1, mats.frame, ou, op.v1 + 0.04, zMid, { matrix });
        b.box(0.12, oh + 0.16, thick + 0.1, mats.frame, a - 0.04, ov, zMid, { matrix });
        b.box(0.12, oh + 0.16, thick + 0.1, mats.frame, c + 0.04, ov, zMid, { matrix });
        const panes = op.panes || Math.max(1, Math.round(ow / 1.4));
        for (let i = 1; i < panes; i++) {
          const mu = a + (ow * i) / panes;
          b.box(0.09, oh, thick + 0.06, mats.frame, mu, ov, zMid, { matrix, ink: false });
        }
        b.plane(ow - 0.04, oh - 0.04, mats.glass, ou, ov, 0.01, { matrix });
      }
    }
    cursor = Math.max(cursor, c);
  }

  if (uMax > cursor + 0.01) {
    const segW = uMax - cursor;
    const segU = (cursor + uMax) / 2;
    b.box(segW, h, thick, wallMat, segU, h / 2, zMid, { matrix });
    if (trim) {
      b.box(segW, 0.28, 0.06, mats.dark, segU, 0.14, 0.03, { matrix });
      b.box(segW, 0.2, 0.08, mats.shipHullDark, segU, h - 0.1, 0.04, { matrix });
    }
  }
}

// Helper: build an exterior hull flank along z = zFace (zSide = -1 port, +1 starboard)
// with real transparent window cutouts so interior rooms look out at Serath & space.
function addExteriorFlank(b, mats, x0, x1, y0, y1, zFace, zSide, cutouts) {
  const len = x1 - x0;
  const h = y1 - y0;
  const cx = (x0 + x1) / 2;
  const rotY = zSide > 0 ? 0 : Math.PI;
  const m = wallFrame(new THREE.Vector3(cx, y0, zFace), rotY);
  const openings = cutouts.map((c) => {
    const uA = zSide > 0 ? c.x0 - cx : cx - c.x1;
    const uB = zSide > 0 ? c.x1 - cx : cx - c.x0;
    return { u0: uA, u1: uB, v0: c.y0 - y0, v1: c.y1 - y0, kind: 'window', panes: c.panes };
  });
  addWallWithOpenings(b, mats, m, len, h, 0.18, openings, mats.shipHull, { trim: false });
}

// Helper: convert zone doors on a specific side into wall-local openings.
function wallDoorOpenings(zone, side) {
  const { x0, x1, z0, z1 } = zone.bounds;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const eps = 0.05;
  const out = [];
  for (const d of zone.doors) {
    if (side === 'north' && Math.abs(d.z0 - z0) < eps && Math.abs(d.z1 - z0) < eps) {
      out.push({ u0: d.x0 - cx, u1: d.x1 - cx, v0: 0, v1: DOOR_H, kind: 'door' });
    } else if (side === 'south' && Math.abs(d.z0 - z1) < eps && Math.abs(d.z1 - z1) < eps) {
      out.push({ u0: cx - d.x1, u1: cx - d.x0, v0: 0, v1: DOOR_H, kind: 'door' });
    } else if (side === 'west' && Math.abs(d.x0 - x0) < eps && Math.abs(d.x1 - x0) < eps) {
      out.push({ u0: cz - d.z1, u1: cz - d.z0, v0: 0, v1: DOOR_H, kind: 'door' });
    } else if (side === 'east' && Math.abs(d.x0 - x1) < eps && Math.abs(d.x1 - x1) < eps) {
      out.push({ u0: d.z0 - cz, u1: d.z1 - cz, v0: 0, v1: DOOR_H, kind: 'door' });
    }
  }
  return out;
}

// Helper: build the standard room shell (tiled floor, ceiling, 4 inset walls,
// floor guide strips, emissive ceiling fixtures) for a main-deck compartment.
// Returns wall descriptors { north, south, west, east } for decorateWall.
function buildCompartmentShell(b, mats, zone, { windows = {}, wallMat = mats.wall, floorMat = mats.floor } = {}) {
  const { x0, x1, z0, z1 } = zone.bounds;
  const W = x1 - x0;
  const D = z1 - z0;
  const H = zone.height;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const y0 = zone.floorY;

  // Floor plates (tiled in <= 2 m increments)
  const nx = Math.max(1, Math.round(W / 1.9));
  const nz = Math.max(1, Math.round(D / 1.9));
  const tw = W / nx;
  const td = D / nz;
  for (let ix = 0; ix < nx; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      b.box(tw - 0.04, 0.06, td - 0.04, floorMat, x0 + (ix + 0.5) * tw, y0 - 0.03, z0 + (iz + 0.5) * td);
    }
  }

  // Ceiling slab + transverse ribs
  b.box(W - 0.04, 0.08, D - 0.04, mats.ceiling, cx, y0 + H + 0.04, cz);
  const ribs = Math.max(1, Math.floor(W / 2.6));
  for (let i = 1; i <= ribs; i++) {
    const rx = x0 + (W * i) / (ribs + 1);
    b.box(0.16, 0.14, D - 0.18, mats.frame, rx, y0 + H - 0.07, cz);
  }

  // Emissive fixture panels (unlit MeshBasicMaterial so unlit rooms read as lit)
  for (const fx of zone.fixtures) {
    const fw = Math.min(1.8, W * 0.55);
    const fd = Math.min(0.42, D * 0.3);
    b.box(fw + 0.18, 0.08, fd + 0.14, mats.panelDark, fx.x, y0 + H - 0.04, fx.z);
    b.box(fw, 0.04, fd, mats.fixtureGlow, fx.x, y0 + H - 0.09, fx.z, { ink: false });
  }

  // Floor-edge teal guide strips
  b.box(W - 0.36, 0.015, 0.05, mats.shipTeal, cx, y0 + 0.008, z0 + 0.16, { ink: false });
  b.box(W - 0.36, 0.015, 0.05, mats.shipTeal, cx, y0 + 0.008, z1 - 0.16, { ink: false });

  // Four walls slightly inset (0.08 m thick inside bounds) so adjacent zone
  // builders never produce coplanar faces or z-fighting.
  const wallSpecs = [
    { side: 'north', pos: new THREE.Vector3(cx, y0, z0 + 0.08), rotY: 0, len: W - 0.04 },
    { side: 'south', pos: new THREE.Vector3(cx, y0, z1 - 0.08), rotY: Math.PI, len: W - 0.04 },
    { side: 'west', pos: new THREE.Vector3(x0 + 0.08, y0, cz), rotY: Math.PI / 2, len: D - 0.04 },
    { side: 'east', pos: new THREE.Vector3(x1 - 0.08, y0, cz), rotY: -Math.PI / 2, len: D - 0.04 },
  ];

  const walls = {};
  for (const ws of wallSpecs) {
    const m = wallFrame(ws.pos, ws.rotY);
    const openings = [
      ...wallDoorOpenings(zone, ws.side),
      ...(windows[ws.side] || []),
    ];
    addWallWithOpenings(b, mats, m, ws.len, H, 0.08, openings, wallMat);
    const exclude = openings.map((op) => [op.u0 - 0.25, op.u1 + 0.25, Math.max(0, op.v0 - 0.2), op.v1 + 0.35]);
    walls[ws.side] = {
      matrix: m,
      uMin: -ws.len / 2 + 0.25,
      uMax: ws.len / 2 - 0.25,
      vMin: 0.42,
      vMax: H - 0.36,
      exclude,
    };
  }
  return walls;
}

// Helper: create a sliding door mesh positioned at a doorway in ship-local space.
function makeShipDoor(mats, doorParent, ax, ay, az, d, floorY, zones) {
  const alongZ = Math.abs(d.x1 - d.x0) < 0.05;
  const span = alongZ ? Math.abs(d.z1 - d.z0) : Math.abs(d.x1 - d.x0);
  const cx = (d.x0 + d.x1) / 2;
  const cz = (d.z0 + d.z1) / 2;
  const w = Math.max(0.6, span - 0.04);
  const h = DOOR_H;
  const geo = alongZ ? new THREE.BoxGeometry(0.1, h, w) : new THREE.BoxGeometry(w, h, 0.1);
  const mesh = new THREE.Mesh(geo, mats.door);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x241c2e }));
  edges.layers.set(1);
  mesh.add(edges);

  const baseY = floorY + h / 2;
  mesh.position.set(cx, baseY, cz);
  doorParent.add(mesh);

  return {
    mesh,
    baseY,
    center: new THREE.Vector3(ax + cx, ay + floorY, az + cz),
    worldPos: new THREE.Vector3(ax + cx, ay + baseY, az + cz),
    slide: h - 0.14,
    zones,
  };
}

// The Shearwater (KSO-1): 64 m long x 18 m wide x 12 m tall orbital survey tender
// with exterior hull shell, arrival concourse, full main deck compartments,
// fixed 6-light pool, sliding doors, and per-zone visibility culling.
export function buildStarship(scene, { mats, rng: r }, at = ORBIT) {
  const ax = at.x ?? ORBIT.x;
  const ay = at.y ?? ORBIT.y;
  const az = at.z ?? ORBIT.z;
  const origin = { x: ax, y: ay, z: az };

  const W = 14, D = 8, H = 4.6;
  const hw = W / 2, hd = D / 2;
  const vpDz = 1.4;
  const tilt = Math.atan2(vpDz, H);
  const slant = Math.hypot(vpDz, H);
  const vpZ = -hd - vpDz / 2;
  const vpY = H / 2;

  // =========================================================================
  // 1. EXTERIOR HULL SHELL (alwaysVisible when starship is visible)
  // =========================================================================
  const b = new Builder();

  // Aft habitat block (x = -16..-7, z = -5.4..+5.4)
  b.box(9.0, H + 0.16, 10.8, mats.shipHull, -11.5, H / 2, 0);
  // Starboard hull backing behind the concourse back wall (x = -7..+7, z = +4..+5.4)
  b.box(W, H + 0.16, 1.4, mats.shipHull, 0, H / 2, hd + 0.7);
  // Port & starboard chine fairings framing the concourse viewport
  b.box(0.6, H + 0.2, 1.6, mats.shipHullDark, -hw - 0.1, H / 2, -hd - 0.7);
  b.box(0.6, H + 0.2, 1.6, mats.shipHullDark, hw + 0.1, H / 2, -hd - 0.7);

  // Forward habitat hollow shell (x = +7..+20, z = -5.4..+5.4, y = 0..4.6)
  // Real window cutouts on port (-Z, Serath) and starboard (+Z, cabins/medbay)
  addExteriorFlank(b, mats, 7.0, 20.0, 0, H, -5.4, -1, [
    { x0: 7.8, x1: 13.0, y0: 0.85, y1: 2.95, panes: 4 }, // Wardroom overlooking Serath
    { x0: 14.6, x1: 19.2, y0: 1.0, y1: 2.8, panes: 3 },  // Survey lab overlooking Serath
  ]);
  addExteriorFlank(b, mats, 7.0, 20.0, 0, H, 5.4, 1, [
    { x0: 7.7, x1: 9.5, y0: 1.25, y1: 2.55, panes: 2 },  // Medbay
    { x0: 12.9, x1: 13.8, y0: 1.35, y1: 2.25, panes: 1 }, // Cabin 1 porthole
    { x0: 14.8, x1: 15.7, y0: 1.35, y1: 2.25, panes: 1 }, // Cabin 2 porthole
    { x0: 16.7, x1: 17.6, y0: 1.35, y1: 2.25, panes: 1 }, // Cabin 3 porthole
    { x0: 18.6, x1: 19.5, y0: 1.35, y1: 2.25, panes: 1 }, // Cabin 4 porthole
  ]);
  // Forward habitat belly slab below main deck floor
  b.box(13.0, 0.24, 10.8, mats.shipHullDark, 13.5, -0.22, 0, { ink: false });
  // Step-down transition shoulders at x = +20 from z = +-5.4 to bridge z = +-4.2
  for (const sz of [-1, 1]) {
    b.box(0.3, H + 0.16, 1.5, mats.shipHull, 20.0, H / 2, sz * 4.75);
  }

  // Lower deck hull body (DECK.lower = -4.5 .. 0): stops at z = -4.0 so it
  // never obstructs looking down at Serath through the concourse viewport.
  b.box(36.0, 4.6, 8.0, mats.shipHullDark, 2.0, -2.4, 0);
  for (const sz of [-1, 1]) {
    b.box(34.0, 0.36, 0.24, mats.shipHull, 2.0, -0.35, sz * 4.08);
    b.box(32.0, 0.32, 0.22, mats.shipHull, 2.0, -4.35, sz * 4.06);
    b.box(34.0, 0.2, 0.08, mats.shipTeal, 2.0, -0.1, sz * 4.18, { ink: false });
  }

  // Aft & lower-deck exterior viewport strips
  for (const sz of [-1, 1]) {
    addViewportStrip(b, mats, -15.0, -8.2, 0.9, 2.7, sz * 5.4, sz, 3);
    addViewportStrip(b, mats, 8.0, 18.4, -3.1, -1.5, sz * 4.0, sz, 4);
    addViewportStrip(b, mats, -14.8, -8.0, -3.1, -1.5, sz * 4.0, sz, 3);
  }
  addViewportStrip(b, mats, -6.2, 6.2, 0.9, 3.6, 5.4, 1, 5);
  addViewportStrip(b, mats, -5.6, 5.6, -3.1, -1.5, 4.0, 1, 4);

  // Roof deck slab & raised dorsal spine (y = 4.6..6.3)
  b.box(36.0, 0.65, 10.8, mats.shipHull, 2.0, H + 0.35, 0);
  b.box(34.0, 1.0, 6.4, mats.shipHull, 1.5, H + 1.18, 0);
  b.box(32.0, 0.16, 0.55, mats.shipTeal, 1.5, H + 1.72, 0, { ink: false });
  for (const sz of [-1, 1]) {
    b.box(33.0, 0.22, 0.12, mats.shipHullDark, 1.5, H + 1.15, sz * 3.24, { ink: false });
    b.box(35.4, 0.22, 0.1, mats.shipTeal, 2.0, H + 0.38, sz * 5.44, { ink: false });
  }

  // =========================================================================
  // 2. TAPERED FORWARD BRIDGE & BOW SECTION (x = +20..+32.8)
  // =========================================================================
  // Lower bow hull beneath the bridge deck (y = -3.8..-0.12)
  b.box(6.2, 3.68, 8.4, mats.shipHull, 23.0, -1.96, 0);
  // Bridge roof slab above the bridge deck (y = 4.05..4.75)
  b.box(6.2, 0.7, 8.2, mats.shipHull, 23.0, 4.4, 0);
  // Bridge exterior knee & header flanks (open at y = 1.05..3.35 for wraparound canopy)
  for (const sz of [-1, 1]) {
    b.box(6.2, 1.05, 0.22, mats.shipHull, 23.0, 0.525, sz * 4.0);
    b.box(6.2, 0.7, 0.22, mats.shipHull, 23.0, 3.7, sz * 4.0);
    b.box(5.8, 0.2, 0.08, mats.shipTeal, 23.0, 0.85, sz * 4.14, { ink: false });
  }
  // Forward prow below bridge sightline (y <= 0.95 so bridge canopy sees Serath & stars)
  b.box(4.4, 3.75, 6.4, mats.shipHull, 28.2, -0.92, 0);
  b.box(2.8, 2.6, 4.0, mats.shipHullDark, 30.8, -0.45, 0);
  b.box(4.8, 1.1, 5.4, mats.shipHullDark, 26.8, -3.2, 0);
  b.box(1.4, 1.8, 2.4, mats.shipHull, 32.1, -0.2, 0);
  b.box(0.24, 1.4, 2.5, mats.shipTeal, 32.85, -0.2, 0, { ink: false });
  for (const sz of [-1, 1]) {
    b.cyl(0.09, 0.16, 2.6, 8, mats.frame, 33.4, -0.35, sz * 1.1, { rotZ: Math.PI / 2 });
    b.box(4.2, 0.22, 0.08, mats.shipTeal, 28.2, 0.5, sz * 3.24, { ink: false });
  }

  // Elevated dorsal bridge superstructure (y = 4.75..6.5)
  b.box(6.0, 1.65, 5.8, mats.shipHull, 22.8, 5.55, 0);
  b.box(6.4, 0.3, 6.2, mats.shipHullDark, 22.8, 6.48, 0);
  b.box(0.18, 0.9, 5.2, mats.screenBody, 25.84, 5.58, 0, { ink: false });
  b.plane(5.0, 0.82, mats.canopy, 25.96, 5.58, 0, { rotY: Math.PI / 2 });
  for (const mz of [-1.7, 0, 1.7]) b.box(0.22, 0.94, 0.15, mats.frame, 25.86, 5.58, mz, { ink: false });
  for (const sz of [-1, 1]) {
    b.box(5.0, 0.9, 0.18, mats.screenBody, 23.0, 5.58, sz * 2.94, { ink: false });
    b.plane(4.8, 0.82, mats.canopy, 23.0, 5.58, sz * 3.06, { rotY: sz > 0 ? 0 : Math.PI });
    for (const mx of [21.3, 23.0, 24.7]) b.box(0.15, 0.94, 0.22, mats.frame, mx, 5.58, sz * 2.96, { ink: false });
  }

  // =========================================================================
  // 3. VENTRAL HANGAR BAY WITH CLOSED CLAMSHELL DOORS (x = -10..+10)
  // =========================================================================
  b.box(20.0, 1.0, 7.6, mats.shipHullDark, 0, -5.0, 0);
  for (const sz of [-1, 1]) {
    b.box(14.8, 0.28, 3.1, mats.door, 0, -5.54, sz * 1.62);
    for (const rx of [-5.2, -1.8, 1.8, 5.2]) {
      b.box(0.24, 0.14, 2.9, mats.frame, rx, -5.68, sz * 1.62, { ink: false });
    }
    b.box(16.0, 0.1, 0.42, mats.stripes, 0, -5.52, sz * 3.45, { ink: false });
  }
  b.box(15.0, 0.14, 0.14, mats.shipTeal, 0, -5.66, 0, { ink: false });
  for (const sx of [-1, 1]) {
    b.box(0.5, 0.1, 6.8, mats.stripes, sx * 7.8, -5.52, 0, { ink: false });
  }

  // =========================================================================
  // 4. AFT ENGINEERING BLOCK & TWIN DRIVE NACELLES (x = -32..-16)
  // =========================================================================
  b.box(11.0, 9.6, 10.4, mats.shipHull, -21.5, 0.3, 0);
  b.box(9.6, 1.4, 6.2, mats.shipHullDark, -21.5, 5.7, 0);
  b.box(8.8, 1.1, 6.8, mats.shipHullDark, -21.5, -4.8, 0);
  b.box(1.0, 6.8, 8.2, mats.shipHullDark, -27.3, 0.2, 0);
  for (const sz of [-1, 1]) {
    b.cyl(0.75, 0.95, 1.0, 12, mats.frame, -28.0, -0.6, sz * 2.4, { rotZ: Math.PI / 2 });
    b.cyl(0.58, 0.58, 0.16, 12, mats.engineGlow, -28.52, -0.6, sz * 2.4, { rotZ: Math.PI / 2, ink: false });
  }
  for (const sz of [-1, 1]) {
    b.box(10.0, 2.2, 2.4, mats.shipHullDark, -21.5, 0.4, sz * 5.8);
    b.box(8.8, 0.24, 2.2, mats.shipTeal, -21.0, 1.56, sz * 5.8, { ink: false });
    b.box(15.0, 3.6, 3.2, mats.shipHull, -22.0, 0.4, sz * 7.4);
    b.box(13.6, 0.34, 3.32, mats.shipHullDark, -22.0, 2.28, sz * 7.4);
    b.box(13.6, 0.34, 3.32, mats.shipHullDark, -22.0, -1.48, sz * 7.4);
    b.box(12.8, 0.26, 0.1, mats.shipTeal, -22.0, 0.4, sz * 9.04, { ink: false });
    b.box(1.4, 3.0, 2.8, mats.shipHullDark, -14.1, 0.4, sz * 7.4);
    b.box(0.24, 2.2, 2.0, mats.screenBody, -13.36, 0.4, sz * 7.4, { ink: false });
    b.cyl(1.42, 1.62, 2.0, 14, mats.shipHullDark, -30.5, 0.4, sz * 7.4, { rotZ: Math.PI / 2 });
    b.cyl(1.18, 1.32, 0.55, 14, mats.frame, -31.7, 0.4, sz * 7.4, { rotZ: Math.PI / 2 });
    b.cyl(1.06, 1.06, 0.18, 14, mats.engineGlow, -31.98, 0.4, sz * 7.4, { rotZ: Math.PI / 2, ink: false });
  }

  // =========================================================================
  // 5. DORSAL RADIATOR FINS, SENSOR MAST, AND SURVEY DISH
  // =========================================================================
  for (const fx of [-24.5, -21.0, -17.5]) {
    for (const sz of [-1, 1]) {
      b.box(2.2, 3.2, 0.24, mats.shipHullDark, fx, 7.6, sz * 2.2, { rotX: sz * 0.22 });
      b.box(1.8, 2.6, 0.3, mats.panelDark, fx, 7.6, sz * 2.2, { rotX: sz * 0.22, ink: false });
      b.box(2.25, 0.14, 0.28, mats.shipTeal, fx, 9.15, sz * 2.52, { rotX: sz * 0.22, ink: false });
    }
  }
  b.cyl(0.22, 0.38, 4.8, 10, mats.frame, 12.2, 8.7, 0);
  b.box(0.55, 0.55, 3.2, mats.shipHullDark, 12.2, 9.6, 0);
  b.box(0.32, 0.22, 1.8, mats.shipTeal, 12.2, 10.4, 0, { ink: false });
  b.cyl(0.08, 0.12, 1.2, 8, mats.frame, 12.2, 11.4, 0);

  b.cyl(0.32, 0.48, 2.2, 10, mats.frame, -3.8, 7.4, 1.6);
  b.box(1.2, 0.36, 1.2, mats.shipHullDark, -3.8, 6.45, 1.6);
  const dishGeo = new THREE.SphereGeometry(2.1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 3);
  dishGeo.rotateX(-Math.PI / 2 + 0.55);
  dishGeo.rotateY(0.45);
  dishGeo.translate(-3.8, 8.5, 1.6);
  b.add(dishGeo, mats.shipHull, { angle: 60 });
  b.cyl(0.07, 0.1, 1.3, 8, mats.shipTeal, -3.25, 9.05, 0.75, { rotX: -0.95, rotZ: -0.45, ink: false });

  // =========================================================================
  // 6. RCS QUADS & RUNNING LIGHTS
  // =========================================================================
  for (const sy of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addRcsQuad(b, mats, 25.4, sy * 3.6 + 0.5, sz * 4.4, 1, sy, sz);
      addRcsQuad(b, mats, -28.6, sy * 1.9 + 0.4, sz * 8.8, -1, sy, sz);
    }
  }
  for (const sz of [-1, 1]) {
    const navMat = sz < 0 ? mats.redLamp : mats.greenLamp;
    b.box(0.55, 0.32, 0.24, navMat, 28.4, 0.4, sz * 3.32, { ink: false });
    b.box(0.65, 0.36, 0.26, navMat, -15.2, 1.8, sz * 9.12, { ink: false });
    b.box(0.48, 0.28, 0.22, navMat, 18.4, 4.7, sz * 5.5, { ink: false });
    b.box(0.36, 0.36, 0.36, mats.strobeLamp, -29.2, 2.45, sz * 9.0, { ink: false });
  }
  b.box(0.42, 0.42, 0.42, mats.strobeLamp, 12.2, 12.15, 0, { ink: false });
  b.box(0.42, 0.36, 0.42, mats.strobeLamp, 22.0, -4.05, 0, { ink: false });

  // =========================================================================
  // 7. EXTERIOR HULL DRESSING & CONCOURSE EXTERIOR VIEWPORT FRAME
  // =========================================================================
  for (const sz of [-1, 1]) {
    for (const rx of [-15.8, -7.2, 7.2, 19.8]) {
      b.box(0.24, H + 0.24, 0.14, mats.shipHullDark, rx, H / 2, sz * 5.44, { ink: false });
    }
    const engWall = {
      matrix: wallFrame(new THREE.Vector3(-21.5, -4.0, sz * 5.2), sz > 0 ? 0 : Math.PI),
      uMin: -4.6, uMax: 4.6, vMin: 0.6, vMax: 8.4,
      exclude: [[-1.6, 1.6, 5.2, 7.8]],
    };
    decorateWall(b, mats, r, engWall, { density: 0.48, cell: 1.8 });
    vent(b, mats, r, engWall, -3.2, 2.2, 1.8, 1.1);
    vent(b, mats, r, engWall, 3.2, 2.2, 1.8, 1.1);
    conduit(b, mats, r, engWall, 0, 1.8);

    const habLow = {
      matrix: wallFrame(new THREE.Vector3(0, -4.5, sz * 4.0), sz > 0 ? 0 : Math.PI),
      uMin: -15.0, uMax: 18.0, vMin: 0.5, vMax: 4.0,
      exclude: [[-15.2, -7.6, 1.0, 3.5], [7.6, 18.8, 1.0, 3.5], [-6.2, 6.2, 1.0, 3.5]],
    };
    plate(b, mats, r, habLow, -6.8, 2.2, 1.4, 1.2);
    plate(b, mats, r, habLow, 6.8, 2.2, 1.4, 1.2);
    vent(b, mats, r, habLow, -15.4, 2.2, 1.2, 0.9);
    vent(b, mats, r, habLow, 18.6, 2.2, 1.2, 0.9);
    b.box(2.8, 0.16, 0.08, mats.stripes, -21.5, -3.2, sz * 5.26, { ink: false });
  }

  // Concourse angled viewport mullions & glass (visible both inside and in outside view)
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

  // Exterior markings (layer 1 decals so ToonPost never boxes them)
  const mb = new Builder();
  mb.plane(7.2, 1.8, mats.shipName, 13.5, 3.72, 5.48);
  mb.plane(7.2, 1.8, mats.shipName, 13.5, 3.72, -5.48, { rotY: Math.PI });
  mb.plane(3.2, 1.2, mats.shipRegistry, -21.5, 2.6, 5.26);
  mb.plane(3.2, 1.2, mats.shipRegistry, -21.5, 2.6, -5.26, { rotY: Math.PI });
  mb.plane(3.4, 1.28, mats.shipRegistry, 28.2, 0.98, 0, { rotX: -Math.PI / 2 });
  mb.plane(4.4, 4.4, mats.shipEmblem, 3.5, H + 1.74, 0, { rotX: -Math.PI / 2 });
  mb.finish(group, { layer: 1 });

  // =========================================================================
  // 8. INTERIOR ROOT (hidden in outside view) + PER-ZONE BUILDERS
  // =========================================================================
  const interior = new THREE.Group();
  group.add(interior);

  const obstacles = [];
  const allowed = [];
  const zoneGroups = new Map();
  const zoneById = new Map(ZONES.map((z) => [z.id, z]));
  const zoneNeighbors = new Map(ZONES.map((z) => [z.id, new Set(z.doors.map((d) => d.to))]));

  // --- Zone 1: Concourse
  const concourseZone = zoneById.get('concourse');
  const cb = new Builder();
  for (let x = -hw + 1; x < hw; x += 2) {
    for (let z = -hd + 1; z < hd; z += 2) {
      cb.box(1.94, 0.06, 1.94, mats.floor, x, -0.03, z);
    }
  }
  cb.box(W, 0.06, D + vpDz, mats.ceiling, 0, H + 0.03, -vpDz / 2);
  for (const x of [-4.5, -1.5, 1.5, 4.5]) cb.box(0.24, 0.2, D + vpDz - 0.2, mats.frame, x, H - 0.1, -vpDz / 2);
  cb.box(W, 0.18, 0.26, mats.frame, 0, H - 0.09, 0.2);

  // Viewport safety railing
  const rz = -hd + 0.15;
  for (let x = -6.5; x <= 6.5; x += 2.6) cb.cyl(0.025, 0.025, 0.78, 8, mats.frame, x, 0.39, rz);
  cb.cyl(0.028, 0.028, 13.2, 8, mats.frame, 0, 0.78, rz, { rotZ: Math.PI / 2 });

  // Concourse walls: west solid, south solid, east with doorway into Main Spine
  const cWestM = wallFrame(new THREE.Vector3(-hw + 0.04, 0, 0), Math.PI / 2);
  const cSouthM = wallFrame(new THREE.Vector3(0, 0, hd - 0.04), Math.PI);
  const cEastM = wallFrame(new THREE.Vector3(hw - 0.04, 0, 0), -Math.PI / 2);
  addWallWithOpenings(cb, mats, cWestM, D, H, 0.08, [], mats.wall);
  addWallWithOpenings(cb, mats, cSouthM, W, H, 0.08, [], mats.wall);
  addWallWithOpenings(cb, mats, cEastM, D, H, 0.08, wallDoorOpenings(concourseZone, 'east'), mats.wall);

  cb.box(W - 0.6, 0.02, 0.07, mats.shipTeal, 0, 0.01, hd - 0.14, { ink: false });
  cb.box(0.07, 0.02, D - 0.6, mats.shipTeal, -hw + 0.14, 0.01, 0, { ink: false });

  // Ceiling light strips (unlit fixtureGlow so concourse stays bright even when culled/adjacent)
  for (const x of [-4.5, 0, 4.5]) {
    for (const z of [-1.8, 1.8]) {
      cb.box(2.4, 0.1, 0.48, mats.panelDark, x, H - 0.05, z);
      cb.box(2.1, 0.05, 0.26, mats.fixtureGlow, x, H - 0.11, z, { ink: false });
    }
  }

  const cLeft = { matrix: cWestM, uMin: -hd + 0.3, uMax: hd - 0.3, vMin: 0.45, vMax: H - 0.4, exclude: [] };
  const cRight = { matrix: cEastM, uMin: -hd + 0.3, uMax: hd - 0.3, vMin: 0.45, vMax: H - 0.4, exclude: [[-1.5, 1.5, 0, 3.3], [1.4, 2.8, 1.4, 2.8]] };
  const cBack = { matrix: cSouthM, uMin: -hw + 0.3, uMax: hw - 0.3, vMin: 0.45, vMax: H - 0.4, exclude: [[-5.2, 1.4, 0, 1.2], [-3.8, -1.4, 1.5, 3.6], [1.4, 3.8, 1.5, 3.6]] };
  pipeH(cb, mats, r, cBack, 0, H - 0.65, 11);
  cBack.exclude.push([-6.5, 6.5, H - 0.9, H - 0.4]);
  screen(cb, mats, r, cBack, -2.2, 2.6, 1.3, 0.9, 2);
  screen(cb, mats, r, cRight, 2.2, 2.1, 1.0, 0.75, 1);
  decorateWall(cb, mats, r, cLeft, { density: 0.72, cell: 1.1 });
  decorateWall(cb, mats, r, cRight, { density: 0.68, cell: 1.1 });
  decorateWall(cb, mats, r, cBack, { density: 0.72, cell: 1.1 });

  // Concourse emblem plaque & benches
  cb.box(1.9, 1.9, 0.1, mats.shipHullDark, -2.6, 2.55, hd - 0.09);
  for (const bx of [0.2, 3.6]) {
    obstacles.push(bench(cb, mats, bx, 0, hd - 0.68, { length: 2.4, depth: 0.58, seatMat: mats.shipTeal, origin }));
  }
  const padLocal = { x: -3.8, z: 1.4 };
  const ped = transitPad(cb, mats, padLocal.x, padLocal.z, Math.PI, {
    ringMat: mats.crystalCyan,
    accentMat: mats.shipHullDark,
    screenVariant: 0,
  });
  obstacles.push({ x: ax + ped.x, z: az + ped.z, r: 0.45, y0: ay, y1: ay + 2.0 });

  const concourseGroup = cb.finish(interior);
  const imb = new Builder();
  imb.plane(1.65, 1.65, mats.shipEmblem, -2.6, 2.55, hd - 0.15, { rotY: Math.PI });
  imb.finish(concourseGroup, { layer: 1 });
  zoneGroups.set('concourse', concourseGroup);

  // --- Zones 2a & 2b: Main Spine (Aft & Forward)
  for (const id of ['spineAft', 'spineFore']) {
    const z = zoneById.get(id);
    const zb = new Builder();
    const walls = buildCompartmentShell(zb, mats, z);
    const span = z.bounds.x1 - z.bounds.x0 - 0.8;
    pipeH(zb, mats, r, walls.north, 0, z.height - 0.55, span);
    pipeH(zb, mats, r, walls.south, 0, z.height - 0.55, span);
    walls.north.exclude.push([-span / 2 - 0.3, span / 2 + 0.3, z.height - 0.85, z.height - 0.3]);
    walls.south.exclude.push([-span / 2 - 0.3, span / 2 + 0.3, z.height - 0.85, z.height - 0.3]);
    decorateWall(zb, mats, r, walls.north, { density: 0.65, cell: 1.15 });
    decorateWall(zb, mats, r, walls.south, { density: 0.65, cell: 1.15 });
    zoneGroups.set(z.id, zb.finish(interior));
  }

  // --- Zone 3: Wardroom & Galley
  {
    const z = zoneById.get('wardroom');
    const zb = new Builder();
    const cx = (z.bounds.x0 + z.bounds.x1) / 2;
    const walls = buildCompartmentShell(zb, mats, z, {
      windows: {
        north: [{ u0: 7.8 - cx, u1: 13.0 - cx, v0: 0.85, v1: 2.95, kind: 'window', panes: 4 }],
      },
    });
    // Long window bench overlooking Serath along the port viewport (z = -5.2)
    obstacles.push(bench(zb, mats, 10.4, 0, -4.78, { length: 4.8, depth: 0.5, seatMat: mats.cushion, origin }));
    // Mess table with flanking benches
    obstacles.push(table(zb, mats, 10.6, 0, -3.15, { w: 2.4, d: 0.96, h: 0.76, topMat: mats.woodLam, origin }));
    obstacles.push(bench(zb, mats, 10.6, 0, -2.35, { length: 2.1, depth: 0.42, seatMat: mats.cushion, origin }));
    obstacles.push(bench(zb, mats, 10.6, 0, -3.95, { length: 2.1, depth: 0.42, seatMat: mats.cushion, origin }));
    // Galley counter along west wall (x = 7.0) with food printer & hot-drink station
    const gx = 7.46;
    zb.box(0.68, 0.88, 2.7, mats.shipHullDark, gx, 0.44, -3.1);
    zb.box(0.72, 0.06, 2.74, mats.shipHull, gx, 0.91, -3.1);
    // Food printer
    zb.box(0.46, 0.52, 0.62, mats.panelDark, gx - 0.04, 1.2, -3.85);
    zb.box(0.32, 0.24, 0.44, mats.dark, gx + 0.14, 1.12, -3.85, { ink: false });
    zb.box(0.04, 0.05, 0.36, mats.crystalCyan, gx + 0.2, 1.38, -3.85, { ink: false });
    // Hot-drink station
    zb.box(0.4, 0.46, 0.52, mats.frame, gx - 0.06, 1.17, -2.45);
    zb.cyl(0.09, 0.1, 0.22, 8, mats.shipHull, gx + 0.14, 1.05, -2.45);
    zb.cyl(0.05, 0.05, 0.1, 8, mats.shipTeal, gx + 0.18, 0.99, -2.18, { ink: false });
    zb.cyl(0.05, 0.05, 0.1, 8, mats.woodLam, gx + 0.14, 0.99, -2.02, { ink: false });
    obstacles.push({ x0: ax + 7.08, x1: ax + 7.86, z0: az - 4.5, z1: az - 1.7, y0: ay, y1: ay + 1.6 });
    // Storage lockers along east wall (x = 13.8)
    obstacles.push(locker(zb, mats, 13.44, 0, -2.2, { rotY: -Math.PI / 2, origin }));
    obstacles.push(locker(zb, mats, 13.44, 0, -2.82, { rotY: -Math.PI / 2, origin }));
    obstacles.push(pottedPlant(zb, mats, 13.32, 0, -4.65, { scale: 1.05, seed: 3, origin }));

    walls.west.exclude.push([-1.6, 1.6, 0, 1.8]);
    walls.east.exclude.push([-0.6, 1.5, 0, 2.2]);
    decorateWall(zb, mats, r, walls.west, { density: 0.6, cell: 1.1 });
    decorateWall(zb, mats, r, walls.east, { density: 0.65, cell: 1.1 });
    decorateWall(zb, mats, r, walls.south, { density: 0.6, cell: 1.1 });
    zoneGroups.set(z.id, zb.finish(interior));
  }

  // --- Zone 4: Survey Lab
  {
    const z = zoneById.get('surveyLab');
    const zb = new Builder();
    const cx = (z.bounds.x0 + z.bounds.x1) / 2;
    const walls = buildCompartmentShell(zb, mats, z, {
      windows: {
        north: [{ u0: 14.6 - cx, u1: 19.2 - cx, v0: 1.0, v1: 2.8, kind: 'window', panes: 3 }],
      },
    });
    // Crystal-sample racks with glowing pink & cyan specimens along west wall (x = 13.8)
    obstacles.push(rack(zb, mats, 14.18, 0, -2.4, { rotY: Math.PI / 2, w: 1.4, items: 'crystals', origin }));
    obstacles.push(rack(zb, mats, 14.18, 0, -4.0, { rotY: Math.PI / 2, w: 1.4, items: 'crystals', origin }));
    // Assay bench with scanner arch in center-port
    const bx = 17.0, bz = -3.65;
    obstacles.push(table(zb, mats, bx, 0, bz, { w: 2.2, d: 0.9, h: 0.84, topMat: mats.shipHull, origin }));
    // Scanner arch over the assay bench + specimen crystal
    zb.box(0.14, 0.9, 0.14, mats.frame, bx - 0.68, 1.29, bz);
    zb.box(0.14, 0.9, 0.14, mats.frame, bx + 0.68, 1.29, bz);
    zb.box(1.5, 0.16, 0.26, mats.shipHullDark, bx, 1.76, bz);
    zb.box(1.1, 0.05, 0.08, mats.crystalCyan, bx, 1.66, bz, { ink: false });
    zb.cyl(0.03, 0.1, 0.32, 6, mats.crystal, bx, 1.0, bz);
    zb.cyl(0.02, 0.07, 0.24, 6, mats.crystalCyan, bx + 0.14, 0.96, bz + 0.08, { rotZ: -0.2 });
    // Core-sample freezer along east wall (x = 20.0)
    zb.box(0.76, 2.05, 1.45, mats.shipHull, 19.5, 1.025, -3.55);
    zb.box(0.06, 1.75, 1.24, mats.shipHullDark, 19.1, 1.025, -3.55);
    zb.box(0.08, 1.5, 0.08, mats.crystalCyan, 19.08, 1.05, -3.55, { ink: false });
    zb.box(0.08, 0.14, 0.45, mats.screenBody, 19.08, 1.82, -3.15, { ink: false });
    obstacles.push({ x0: ax + 19.1, x1: ax + 19.92, z0: az - 4.3, z1: az - 2.8, y0: ay, y1: ay + 2.1 });
    // Lab console on east wall near door
    obstacles.push(propConsole(zb, mats, 19.45, 0, -2.05, { rotY: -Math.PI / 2, w: 1.1, screenVariant: 2, origin }));

    walls.west.exclude.push([-1.8, 1.8, 0, 2.1]);
    walls.east.exclude.push([-1.8, 1.8, 0, 2.2]);
    decorateWall(zb, mats, r, walls.east, { density: 0.55, cell: 1.1 });
    decorateWall(zb, mats, r, walls.south, { density: 0.65, cell: 1.1 });
    zoneGroups.set(z.id, zb.finish(interior));
  }

  // --- Zone 5: Medbay
  {
    const z = zoneById.get('medbay');
    const zb = new Builder();
    const cx = (z.bounds.x0 + z.bounds.x1) / 2;
    const walls = buildCompartmentShell(zb, mats, z, {
      windows: {
        south: [{ u0: cx - 9.5, u1: cx - 7.7, v0: 1.25, v1: 2.55, kind: 'window', panes: 2 }],
      },
    });
    // Exam bed with overhead scanner in center-west
    const ex = 8.15, ez = 3.55;
    zb.box(0.92, 0.52, 2.05, mats.shipHull, ex, 0.26, ez);
    zb.box(0.86, 0.14, 1.96, mats.bedding, ex, 0.59, ez);
    zb.box(0.64, 0.09, 0.34, mats.shipTeal, ex, 0.69, ez + 0.72);
    // Overhead articulated medical scanner arch
    zb.box(0.16, 1.65, 0.16, mats.frame, ex - 0.55, 0.825, ez - 0.1);
    zb.box(0.75, 0.14, 0.36, mats.shipHullDark, ex - 0.16, 1.62, ez - 0.1);
    zb.cyl(0.32, 0.32, 0.1, 14, mats.shipHull, ex + 0.02, 1.52, ez - 0.1);
    zb.cyl(0.24, 0.24, 0.04, 14, mats.crystalCyan, ex + 0.02, 1.46, ez - 0.1, { ink: false });
    obstacles.push({ x0: ax + ex - 0.55, x1: ax + ex + 0.5, z0: az + ez - 1.05, z1: az + ez + 1.05, y0: ay, y1: ay + 1.8 });

    // Med console & supply cabinets along east wall (x = 10.2)
    obstacles.push(propConsole(zb, mats, 9.74, 0, 2.65, { rotY: -Math.PI / 2, w: 1.15, screenVariant: 0, origin }));
    obstacles.push(locker(zb, mats, 9.84, 0, 3.85, { rotY: -Math.PI / 2, accentMat: mats.crystalCyan, origin }));
    obstacles.push(locker(zb, mats, 9.84, 0, 4.46, { rotY: -Math.PI / 2, accentMat: mats.redLamp, origin }));

    walls.east.exclude.push([-1.8, 1.8, 0, 2.2]);
    decorateWall(zb, mats, r, walls.west, { density: 0.62, cell: 1.1 });
    decorateWall(zb, mats, r, walls.north, { density: 0.55, cell: 1.1 });
    zoneGroups.set(z.id, zb.finish(interior));
  }

  // --- Zone 6: Stairwell Head (railed off until Phase 4)
  {
    const z = zoneById.get('stairwell');
    const zb = new Builder();
    const walls = buildCompartmentShell(zb, mats, z);
    // Railed-off recessed shaft opening (x = 10.55..12.05, z = 2.55..4.75)
    const ox0 = 10.55, ox1 = 12.05, oz0 = 2.55, oz1 = 4.75;
    const ocx = (ox0 + ox1) / 2, ocz = (oz0 + oz1) / 2;
    const ow = ox1 - ox0, od = oz1 - oz0;
    // Recessed dark hatch plate + hazard border
    zb.box(ow, 0.04, od, mats.dark, ocx, 0.01, ocz);
    zb.box(ow + 0.16, 0.03, 0.12, mats.stripes, ocx, 0.025, oz0 - 0.04, { ink: false });
    zb.box(ow + 0.16, 0.03, 0.12, mats.stripes, ocx, 0.025, oz1 + 0.04, { ink: false });
    // Safety railings around the opening
    const railY = 0.96;
    for (const px of [ox0, ocx, ox1]) {
      zb.cyl(0.03, 0.03, railY, 8, mats.frame, px, railY / 2, oz0);
      zb.cyl(0.03, 0.03, railY, 8, mats.frame, px, railY / 2, oz1);
    }
    for (const pz of [oz0 + od * 0.33, oz0 + od * 0.67]) {
      zb.cyl(0.03, 0.03, railY, 8, mats.frame, ox0, railY / 2, pz);
      zb.cyl(0.03, 0.03, railY, 8, mats.frame, ox1, railY / 2, pz);
    }
    for (const ry of [0.5, railY]) {
      zb.cyl(0.028, 0.028, ow, 8, mats.shipTeal, ocx, ry, oz0, { rotZ: Math.PI / 2 });
      zb.cyl(0.028, 0.028, ow, 8, mats.shipTeal, ocx, ry, oz1, { rotZ: Math.PI / 2 });
      zb.cyl(0.028, 0.028, od, 8, mats.shipTeal, ox0, ry, ocz, { rotX: Math.PI / 2 });
      zb.cyl(0.028, 0.028, od, 8, mats.shipTeal, ox1, ry, ocz, { rotX: Math.PI / 2 });
    }
    obstacles.push({ x0: ax + ox0 - 0.05, x1: ax + ox1 + 0.05, z0: az + oz0 - 0.05, z1: az + oz1 + 0.05, y0: ay, y1: ay + 1.3 });

    pipeV(zb, mats, r, walls.west, -1.2, 2.0, 2.8);
    pipeV(zb, mats, r, walls.east, 1.2, 2.0, 2.8);
    decorateWall(zb, mats, r, walls.west, { density: 0.55, cell: 1.1 });
    decorateWall(zb, mats, r, walls.east, { density: 0.55, cell: 1.1 });
    decorateWall(zb, mats, r, walls.south, { density: 0.6, cell: 1.1 });
    zoneGroups.set(z.id, zb.finish(interior));
  }

  // --- Zone 7: Crew Quarters Side Corridor
  {
    const z = zoneById.get('quarters');
    const zb = new Builder();
    const walls = buildCompartmentShell(zb, mats, z);
    pipeH(zb, mats, r, walls.north, 0, z.height - 0.5, 6.8);
    walls.north.exclude.push([-3.6, 3.6, z.height - 0.8, z.height - 0.25]);
    decorateWall(zb, mats, r, walls.north, { density: 0.6, cell: 1.15 });
    decorateWall(zb, mats, r, walls.east, { density: 0.5, cell: 1.1 });
    decorateWall(zb, mats, r, walls.west, { density: 0.5, cell: 1.1 });
    zoneGroups.set(z.id, zb.finish(interior));
  }

  // --- Zones 8–11: Four Crew Cabins (varied by seed)
  const cabinIds = ['cabin1', 'cabin2', 'cabin3', 'cabin4'];
  const posterMats = [mats.shipTeal, mats.mesa, mats.woodLam, mats.crystalCyan];
  for (let i = 0; i < cabinIds.length; i++) {
    const z = zoneById.get(cabinIds[i]);
    const rc = rng(4100 + i * 97);
    const zb = new Builder();
    const cx = (z.bounds.x0 + z.bounds.x1) / 2;
    const walls = buildCompartmentShell(zb, mats, z, {
      windows: {
        south: [{ u0: -0.45, u1: 0.45, v0: 1.35, v1: 2.25, kind: 'window', panes: 1 }],
      },
    });
    // Bunk along the west wall (x = x0 + 0.44), leaving clear walking aisle on east side
    const messy = i % 2 === 1;
    const bedMat = i % 2 === 0 ? mats.beddingAlt : mats.cushion;
    obstacles.push(bunk(zb, mats, z.bounds.x0 + 0.46, 0, z.bounds.z1 - 1.08, { bedMat, messy, origin }));
    // Locker tucked in north-west corner by the bunk head
    obstacles.push(locker(zb, mats, z.bounds.x0 + 0.36, 0, z.bounds.z0 + 0.36, { w: 0.48, d: 0.44, rotY: Math.PI / 2, origin }));
    // Fold-down desk along east wall (slim 0.34 m deep so the aisle stays comfortably walkable)
    const deskX = z.bounds.x1 - 0.26;
    const deskZ = z.bounds.z0 + 1.55;
    zb.box(0.32, 0.05, 0.88, mats.woodLam, deskX, 0.74, deskZ);
    zb.box(0.28, 0.26, 0.06, mats.frame, deskX + 0.02, 0.6, deskZ - 0.34);
    zb.box(0.28, 0.26, 0.06, mats.frame, deskX + 0.02, 0.6, deskZ + 0.34);
    // Personal screen above the fold-down desk
    screen(zb, mats, rc, walls.east, deskZ - (z.bounds.z0 + z.bounds.z1) / 2, 1.32, 0.62, 0.42, i % 3);
    walls.east.exclude.push([-0.6, 0.8, 0.5, 1.8]);
    // Seeded variation: posters on west wall, potted plant or storage crate in south-east corner
    const posterU = rc.range(-0.4, 0.4);
    zb.box(0.56, 0.72, 0.03, mats.frame, posterU, 1.65, 0.02, { matrix: walls.west.matrix });
    zb.box(0.48, 0.64, 0.04, posterMats[i % posterMats.length], posterU, 1.65, 0.03, { matrix: walls.west.matrix, ink: false });
    walls.west.exclude.push([posterU - 0.35, posterU + 0.35, 1.2, 2.1]);

    if (i === 0 || i === 2) {
      obstacles.push(pottedPlant(zb, mats, z.bounds.x1 - 0.34, 0, z.bounds.z1 - 0.36, { scale: 0.78, seed: 10 + i, origin }));
    } else {
      obstacles.push(crate(zb, mats, z.bounds.x1 - 0.34, 0, z.bounds.z1 - 0.38, { w: 0.42, h: 0.38, d: 0.42, accentMat: posterMats[i % posterMats.length], origin }));
    }

    decorateWall(zb, mats, rc, walls.west, { density: 0.35, cell: 1.0 });
    decorateWall(zb, mats, rc, walls.east, { density: 0.32, cell: 1.0 });
    zoneGroups.set(z.id, zb.finish(interior));
  }

  // --- Zone 12: Bridge (forward, wraparound canopy overlooking Serath & stars)
  {
    const z = zoneById.get('bridge');
    const zb = new Builder();
    const walls = buildCompartmentShell(zb, mats, z, {
      windows: {
        east: [{ u0: -3.2, u1: 3.2, v0: 1.05, v1: 3.35, kind: 'window', panes: 5 }],
        north: [{ u0: -2.4, u1: 2.6, v0: 1.05, v1: 3.35, kind: 'window', panes: 4 }],
        south: [{ u0: -2.6, u1: 2.4, v0: 1.05, v1: 3.35, kind: 'window', panes: 4 }],
      },
    });
    // Raised command chair facing forward (+X)
    obstacles.push(chair(zb, mats, 22.1, 0, 0, { rotY: Math.PI / 2, command: true, origin }));
    // Astrogation table forward of the command chair with glowing tactical display
    const atx = 24.0, atz = 0;
    obstacles.push(table(zb, mats, atx, 0, atz, { w: 1.35, d: 1.7, h: 0.84, topMat: mats.shipHullDark, origin }));
    zb.box(1.12, 0.03, 1.46, mats.screenBody, atx, 0.86, atz);
    zb.cyl(0.42, 0.42, 0.02, 20, mats.crystalCyan, atx, 0.88, atz, { ink: false });
    zb.cyl(0.18, 0.18, 0.05, 14, mats.crystal, atx, 0.91, atz, { ink: false });
    // Helm (port) and Navigation (starboard) consoles with operator chairs
    obstacles.push(propConsole(zb, mats, 24.4, 0, -2.25, { rotY: -Math.PI / 2 - 0.35, w: 1.45, screenVariant: 1, origin }));
    obstacles.push(chair(zb, mats, 23.45, 0, -1.95, { rotY: Math.PI / 2 - 0.35, origin }));
    obstacles.push(propConsole(zb, mats, 24.4, 0, 2.25, { rotY: -Math.PI / 2 + 0.35, w: 1.45, screenVariant: 2, origin }));
    obstacles.push(chair(zb, mats, 23.45, 0, 1.95, { rotY: Math.PI / 2 + 0.35, origin }));
    // Aft tactical stations flanking the bridge entrance
    obstacles.push(propConsole(zb, mats, 20.6, 0, -2.55, { rotY: Math.PI / 2, w: 1.25, screenVariant: 0, origin }));
    obstacles.push(propConsole(zb, mats, 20.6, 0, 2.55, { rotY: Math.PI / 2, w: 1.25, screenVariant: 1, origin }));

    walls.west.exclude.push([-3.3, -1.7, 0, 1.6], [1.7, 3.3, 0, 1.6]);
    decorateWall(zb, mats, r, walls.west, { density: 0.65, cell: 1.1 });
    zoneGroups.set(z.id, zb.finish(interior));
  }

  // =========================================================================
  // 9. WALKABLE REGIONS & SLIDING DOORS (generated from ZONES)
  // =========================================================================
  const doorParent = new THREE.Group();
  interior.add(doorParent);
  const doors = [];
  const seenDoors = new Set();

  for (const z of ZONES) {
    const inset = z.id === 'concourse' ? 0.4 : (z.id === 'quarters' || z.id.startsWith('cabin') ? 0.26 : 0.32);
    allowed.push({
      x0: ax + z.bounds.x0 + inset,
      x1: ax + z.bounds.x1 - inset,
      z0: az + z.bounds.z0 + inset,
      z1: az + z.bounds.z1 - inset,
      y: ay + z.floorY,
      indoor: true,
      zone: z.id,
      surface: z.surface,
    });

    for (const d of z.doors) {
      const key = [z.id, d.to].sort().join('|');
      if (seenDoors.has(key)) continue;
      seenDoors.add(key);

      // Doorway threshold walkable bridge connecting the two zones cleanly
      const alongZ = Math.abs(d.x1 - d.x0) < 0.05;
      const pad = 0.48;
      const trim = 0.14;
      if (alongZ) {
        const dx = (d.x0 + d.x1) / 2;
        allowed.push({
          x0: ax + dx - pad,
          x1: ax + dx + pad,
          z0: az + Math.min(d.z0, d.z1) + trim,
          z1: az + Math.max(d.z0, d.z1) - trim,
          y: ay + z.floorY,
          indoor: true,
          zone: z.id,
          surface: z.surface,
        });
      } else {
        const dz = (d.z0 + d.z1) / 2;
        allowed.push({
          x0: ax + Math.min(d.x0, d.x1) + trim,
          x1: ax + Math.max(d.x0, d.x1) - trim,
          z0: az + dz - pad,
          z1: az + dz + pad,
          y: ay + z.floorY,
          indoor: true,
          zone: z.id,
          surface: z.surface,
        });
      }

      doors.push(makeShipDoor(mats, doorParent, ax, ay, az, d, z.floorY, [z.id, d.to]));
    }
  }

  // =========================================================================
  // 10. FIXED LIGHT POOL (exactly 6 PointLights, outside culled zone groups)
  // =========================================================================
  const lightPoolGroup = new THREE.Group();
  interior.add(lightPoolGroup);
  const lightPool = [];
  for (let i = 0; i < POOL_SIZE; i++) {
    const light = new THREE.PointLight(0xfff0dd, 0, 18, 2);
    light.position.set(0, 3.5, 0);
    lightPoolGroup.add(light);
    lightPool.push({
      light,
      fromPos: new THREE.Vector3(0, 3.5, 0),
      toPos: new THREE.Vector3(0, 3.5, 0),
      fromColor: new THREE.Color(0xfff0dd),
      toColor: new THREE.Color(0xfff0dd),
      fromPower: 0,
      toPower: 0,
      t: 1,
    });
  }

  let activeZoneId = null;

  function pickTargets(zoneId, px, pz) {
    const cur = zoneById.get(zoneId) || concourseZone;
    const dist2 = (f) => (f.x - px) * (f.x - px) + (f.z - pz) * (f.z - pz);
    const chosen = [...cur.fixtures].sort((a, c) => dist2(a) - dist2(c));
    if (chosen.length < POOL_SIZE) {
      const neighborFixtures = [];
      for (const nId of zoneNeighbors.get(cur.id) || []) {
        const nz = zoneById.get(nId);
        if (nz) neighborFixtures.push(...nz.fixtures);
      }
      neighborFixtures.sort((a, c) => dist2(a) - dist2(c));
      for (const nf of neighborFixtures) {
        if (chosen.length >= POOL_SIZE) break;
        chosen.push(nf);
      }
    }
    return chosen.slice(0, POOL_SIZE);
  }

  function retargetPool(zoneId, playerPos, immediate = false) {
    const px = playerPos ? playerPos.x - ax : 0;
    const pz = playerPos ? playerPos.z - az : 0;
    const targets = pickTargets(zoneId, px, pz);
    for (let i = 0; i < POOL_SIZE; i++) {
      const slot = lightPool[i];
      slot.fromPos.copy(slot.light.position);
      slot.fromColor.copy(slot.light.color);
      slot.fromPower = slot.light.intensity;
      const target = targets[i];
      if (target) {
        slot.toPos.set(target.x, target.y, target.z);
        slot.toColor.setHex(target.color);
        slot.toPower = target.power;
      } else {
        slot.toPos.copy(slot.light.position);
        slot.toColor.copy(slot.light.color);
        slot.toPower = 0;
      }
      slot.t = immediate ? 1 : 0;
      if (immediate) {
        slot.light.position.copy(slot.toPos);
        slot.light.color.copy(slot.toColor);
        slot.light.intensity = slot.toPower;
      }
    }
  }

  function applyZoneCulling(zoneId) {
    const cur = zoneById.has(zoneId) ? zoneId : 'concourse';
    const visibleSet = new Set([cur, ...(zoneNeighbors.get(cur) || [])]);
    for (const z of ZONES) {
      const zg = zoneGroups.get(z.id);
      if (zg) zg.visible = Boolean(z.alwaysVisible) || visibleSet.has(z.id);
    }
    for (const dr of doors) {
      dr.mesh.visible = dr.zones.some((zid) => visibleSet.has(zid));
    }
  }

  function update(dt, playerPos, zoneId) {
    const resolved = zoneById.has(zoneId) ? zoneId : (activeZoneId || 'concourse');
    if (resolved !== activeZoneId) {
      const first = activeZoneId === null;
      activeZoneId = resolved;
      applyZoneCulling(activeZoneId);
      retargetPool(activeZoneId, playerPos, first);
    }
    if (dt > 0) {
      for (const slot of lightPool) {
        if (slot.t >= 1) continue;
        slot.t = Math.min(1, slot.t + dt / POOL_TRANSITION_SEC);
        const u = slot.t * slot.t * (3 - 2 * slot.t);
        slot.light.position.lerpVectors(slot.fromPos, slot.toPos, u);
        slot.light.color.copy(slot.fromColor).lerp(slot.toColor, u);
        slot.light.intensity = slot.fromPower + (slot.toPower - slot.fromPower) * u;
      }
    }
  }

  // Initialize culling and light pool on the arrival concourse so precompile sees the exact setup
  update(0, new THREE.Vector3(ax, ay, az), 'concourse');

  return {
    group,
    interior,
    zones: ZONES,
    zoneGroups,
    lightPool,
    center: new THREE.Vector3(ax, ay + 0.5, az),
    allowed,
    obstacles,
    doors,
    arrival: { pos: new THREE.Vector3(ax, ay, az - 3.48), yaw: 0 },
    pad: { x: ax + padLocal.x, z: az + padLocal.z, r: 1.5 },
    update,
  };
}
