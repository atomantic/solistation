// Kestrel supply cases. Fixed hardware joins the existing site batches.
// All 16 lids share one coloured mesh and one sheet of printed markings.
import * as THREE from 'three';
import { mergeGeometries, noGlow } from './builder.js';

const TYPES = ['multitool', 'jetpack', 'blaster', 'grapple', 'salvage'];
const LABELS = ['EXTRACTION', 'THRUST', 'ARMORY', 'TETHER', 'SALVAGE'];

// Screen print a small class plate for each case and a common winged mark
// for the inside and outside of the lid. No external fonts or texture files.
function printMaterial() {
  if (typeof document === 'undefined') return new THREE.MeshBasicMaterial();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d');
  c.fillStyle = '#201d35';
  c.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < TYPES.length; i++) {
    const y = i * 128;
    c.fillStyle = i === 4 ? '#ffb765' : '#72e3d2';
    c.fillRect(19, y + 14, 166, 100);
    c.fillStyle = '#211d37';
    c.font = 'italic 1000 88px sans-serif';
    c.fillText(i === 4 ? 'S' : '0' + (i + 1), 47, y + 96);
    c.fillStyle = '#f1eaf6';
    c.font = 'italic 900 94px sans-serif';
    c.fillText(LABELS[i], 209, y + 98);
    for (let k = 0; k < 7; k++) c.fillRect(905 + k * 14, y + 24, k % 3 ? 5 : 10, 82);
  }
  c.save();
  c.translate(512, 742);
  for (const s of [1, -1]) {
    c.save();
    c.scale(s, 1);
    c.fillStyle = '#ffb361';
    for (let i = 0; i < 3; i++) {
      const x = 80 + i * 36, y = -62 + i * 47;
      c.beginPath();
      c.moveTo(x, y); c.lineTo(444 - i * 82, y);
      c.lineTo(390 - i * 82, y + 34); c.lineTo(x + 26, y + 34);
      c.fill();
    }
    c.restore();
  }
  c.fillStyle = '#edecfa';
  c.rotate(Math.PI / 4);
  c.fillRect(-48, -48, 96, 96);
  c.fillStyle = '#69f4dc';
  c.fillRect(-24, -24, 48, 48);
  c.restore();
  c.textAlign = 'center';
  c.fillStyle = '#f4ecfb';
  c.font = 'italic 900 115px sans-serif';
  c.fillText('K E S T R E L', 512, 943);
  c.fillStyle = '#90d8d7';
  c.font = 'bold 37px monospace';
  c.fillText('F I E L D   / /   S U P P L Y', 512, 997);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return noGlow(new THREE.MeshBasicMaterial({ map }));
}

function label(w, h, top, height) {
  const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (top + 3 + (height - 6) * (1 - uv.getY(i))) / 1024);
  return g;
}

export function lockerLids(mats, count) {
  // Lid coordinates are measured from the hinge. Per-instance scale fits
  // a full expedition locker or a narrower rover salvage pod.
  const parts = [];
  const plate = (w, h, d, hex, x, y, z) => {
    const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    const n = g.attributes.position.count;
    const colors = new THREE.BufferAttribute(new Float32Array(n * 3), 3), color = new THREE.Color(hex);
    for (let i = 0; i < n; i++) colors.setXYZ(i, color.r, color.g, color.b);
    g.setAttribute('color', colors);
    parts.push(g);
  };
  plate(1, 0.92, 1, 0x454159, 0, 0.46, 0.5);
  plate(0.94, 0.6, 0.99, 0xe7dcdd, 0, 0.81, 0.51);
  plate(0.64, 0.29, 0.6, 0x252135, 0, 1.1, 0.5);
  plate(0.65, 0.16, 0.59, 0x272036, 0, -0.03, 0.5);
  plate(0.32, 0.31, 0.04, 0x242136, 0, 0.65, 1.008);
  for (const s of [-1, 1]) {
    plate(0.102, 1.22, 1.014, 0x383244, s * 0.404, 0.61, 0.5);
    plate(0.062, 1.27, 1.025, 0xffa653, s * 0.404, 0.6, 0.5);
    for (let i = 0; i < 3; i++) {
      plate(0.084, 0.08, 0.042, 0x352840, s * 0.404, 1.23, 0.25 + i * 0.25);
      plate(0.077, 0.12, 0.046, 0x777096, s * 0.404, -0.045, 0.25 + i * 0.25);
    }
  }
  const material = mats.wall2.clone();
  material.vertexColors = true;
  material.color.set(0xffffff);
  const lids = new THREE.InstancedMesh(mergeGeometries(parts), material, count);
  const mark = label(0.58, 0.43, 640, 384);
  const graphics = mergeGeometries([
    mark.clone().rotateX(-Math.PI / 2).translate(0, 1.26, 0.5),
    mark.rotateX(Math.PI / 2).translate(0, -0.13, 0.5),
  ]);
  const decals = new THREE.InstancedMesh(graphics, printMaterial(), count);
  decals.layers.set(1);
  decals.instanceMatrix = lids.instanceMatrix;
  lids.frustumCulled = decals.frustumCulled = false;
  lids.add(decals);
  return { lids, print: decals.material };
}

export function dressCase(b, mats, print, { w, h, d, gear }, matrix) {
  const dark = mats.screenBody, steel = mats.shipHullDark;
  const trim = gear ? mats.shipTeal : mats.rust;
  const box = (width, height, depth, mat, x, y, z, rotZ = 0) =>
    b.box(width, height, depth, mat, x, y, z, { matrix, rotZ, ink: false });
  const front = d / 2, latchY = h + 0.02;
  // Armoured corner straps, rotating lid pins and side grab handles.
  for (const s of [-1, 1]) {
    const x = s * w * 0.405;
    box(w * 0.106, h, d + 0.074, steel, x, h * 0.5 + 0.1, 0);
    box(w * 0.13, 0.175, d + 0.12, dark, x, 0.17, 0);
    box(w * 0.128, 0.245, 0.094, dark, x, latchY - 0.045, front + 0.039);
    box(w * 0.083, 0.131, 0.035, mats.hullDark, x, latchY - 0.043, front + 0.1);
    box(w * 0.042, 0.07, 0.035, trim, x, latchY - 0.018, front + 0.12);
    b.cyl(0.068, 0.068, w * 0.17, 8, steel, x, h + 0.1, -front, { matrix, rotZ: Math.PI / 2, ink: false });
    for (const z of [-0.19, 0.19]) box(0.084, 0.102, 0.062, steel, s * w / 2, h * 0.77, z);
    box(0.056, 0.047, 0.43, dark, s * (w / 2 + 0.045), h * 0.77, 0);
    for (let i = 0; i < 3; i++) {
      box(w * 0.017, 0.1, 0.022, dark, s * w * (0.259 + 0.034 * i), h * 0.45, front + 0.018, -0.4);
      box(0.069, 0.014, d - 0.32, steel, s * w * (0.14 + 0.068 * i), h + 0.127, 0);
    }
  }
  box(0.43, 0.149, 0.058, dark, 0, h * 0.8, front + 0.013);
  for (const s of [-1, 1]) {
    const type = TYPES.indexOf(gear ?? 'salvage');
    const tag = label(w * 0.46, w * 0.062, type * 128, 128);
    tag.rotateY(s < 0 ? Math.PI : 0).translate(0, h * 0.45, s * (front + 0.032));
    b.add(tag.applyMatrix4(matrix), print, { ink: false });
  }
}
