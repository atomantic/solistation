// Kestrel's printed signs, berth numbers and field posters share one 1K sheet.
// Bake their UV rectangles before Builder merges the whole deck by material.
import * as THREE from 'three';
import { noGlow } from './builder.js';
import { rng } from './util.js';

const INK = '#1b1832', PAPER = '#fff3d9', APRICOT = '#ff995a', ICE = '#76f6e4';
const SIZE = 1024;
const tiles = new Map();
let print;

export function placard(b, id, width, height, x, y, z, opts) {
  print ??= makeSheet();
  const [u, v, w, h] = tiles.get(id);
  const { uv } = b.plane(width, height, print, x, y, z, opts).attributes;
  // Leave a gutter between neighbouring prints as the mip level changes.
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (u + 4 + uv.getX(i) * (w - 8)) / SIZE, 1 - (v + h - 4 - uv.getY(i) * (h - 8)) / SIZE);
  }
}

function makeSheet() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const c = canvas.getContext('2d');
  c.fillStyle = INK;
  c.fillRect(0, 0, SIZE, SIZE);
  function tile(id, x, y, w, h, draw) {
    tiles.set(id, [x, y, w, h]);
    c.save();
    c.translate(x, y);
    c.beginPath();
    c.rect(0, 0, w, h);
    c.clip();
    draw();
    c.restore();
  }
  const rect = (color, ...dims) => { c.fillStyle = color; c.fillRect(...dims); };
  const circle = (color, x, y, r) => {
    c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
  };
  const polygon = (color, ...points) => {
    c.fillStyle = color; c.beginPath();
    for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
    c.fill();
  };
  const label = (str, color, size, x, y, max, mono = false) => {
    c.fillStyle = color;
    c.font = mono ? `bold ${size}px monospace` : `italic 900 ${size}px system-ui, sans-serif`;
    c.fillText(str, x, y, max);
  };
  tile('kestrel', 0, 0, 1024, 128, () => {
    // The twin peaks of the Survey Division insignia.
    polygon(PAPER, 17, 103, 82, 22, 105, 22, 58, 84, 86, 84, 69, 103);
    polygon(PAPER, 81, 103, 114, 57, 151, 103, 120, 103, 114, 92, 106, 103);
    circle(APRICOT, 131, 35, 14);
    label('KESTREL', PAPER, 110, 168, 102, 540);
    rect(APRICOT, 743, 25, 5, 80);
    label('SERATH', APRICOT, 48, 778, 63, 220, true);
    label('OUTPOST  /  07', PAPER, 25, 778, 99, 220, true);
  });
  [
    ['pod', ICE, 'POD', 'HOLO TABLE', 'B'],
    ['airlock', APRICOT, 'AIRLOCK', 'SURFACE', 'A'],
    ['vault', '#d8bcff', 'CRYO', 'VAULT LIFT', 'C'],
    ['transit', ICE, 'TRANSIT', 'SHEARWATER', '↑'],
    ['power', APRICOT, 'POWER', 'MAIN BREAKER', 'ϟ'],
    ['bay', APRICOT, 'BAY', 'OBSERVATION', 'A'],
  ].forEach(([id, color, title, sub, symbol], i) => {
    tile(id, i % 2 * 512, 128 + Math.floor(i / 2) * 128, 512, 128, () => {
      rect(color, 0, 0, 129, 128);
      c.textAlign = 'center';
      label(symbol, INK, 89, 62, 96, 106);
      c.textAlign = 'left';
      label(title, PAPER, 77, 147, 76, 335);
      label(sub, color, 29, 151, 111, 335, true);
    });
  });
  for (let i = 1; i <= 5; i++) {
    tile('berth' + i, 768, 512 + (i - 1) * 102, 256, 102, () => {
      label('0' + i, i === 5 ? APRICOT : ICE, 92, 14, 84, 130);
      label('CRYO', PAPER, 30, 158, 49, 84, true);
      for (let j = 0; j < 5; j++) rect(j < i ? PAPER : '#53456d', 158 + j * 17, 60, 12, 16);
    });
  }

  // A pair of block prints from the survey office, made before the blackout.
  const r = rng(125);
  tile('serath', 0, 512, 384, 512, () => {
    const sky = c.createLinearGradient(0, 0, 0, 370);
    sky.addColorStop(0, '#472e72'); sky.addColorStop(0.6, '#fc7776'); sky.addColorStop(1, '#ffc878');
    rect(sky, 0, 0, 384, 400);
    for (let i = 0; i < 56; i++) circle(PAPER, r.range(0, 384), r.range(0, 188), r.range(0.5, 2));
    circle('#ffe096', 211, 149, 100);
    circle('#ff925c', 229, 166, 91);
    circle('#854477', 247, 174, 80);
    c.strokeStyle = PAPER;
    for (const offset of [0, 12]) {
      c.beginPath(); c.ellipse(211, 149, 266, 30 + offset, -0.36, 0, Math.PI);
      c.lineWidth = offset ? 3 : 12; c.stroke();
    }
    for (const [layer, color] of ['#c35369', '#6b3669', INK].entries()) {
      for (let x = -20; x < 400; x += r.range(35, 80)) {
        const w = r.range(15, 58), y = r.range(192, 266) + layer * 64;
        polygon(color, x - 80, 406, x, y, x + w, y - 6, x + w + 68, 406);
      }
    }
    // Gliding Skyrays crossing the low sun.
    for (const [x, y, s] of [[113, 170, 1], [66, 147, 0.5], [165, 214, 0.7]]) {
      polygon(INK, x - 46 * s, y - 25 * s, x, y - 6 * s, x + 34 * s, y - 30 * s, x + 8 * s, y + 4 * s, x + 12 * s, y + 46 * s, x - 5 * s, y + 2 * s);
    }
    label('SERATH', PAPER, 80, 19, 440, 340);
    label('KESTREL FIELD SERIES   /   01', APRICOT, 18, 25, 478, 340, true);
  });
  tile('listen', 384, 512, 384, 512, () => {
    rect('#2b496b', 0, 0, 384, 512);
    for (let i = 1; i < 10; i++) {
      c.strokeStyle = i % 3 ? '#5b83a1' : ICE;
      c.lineWidth = 3;
      c.beginPath(); c.arc(192, 197, 22 * i, 0, Math.PI * 2); c.stroke();
    }
    // Five survey channels, one for each voice in Serath's chord.
    for (let i = 0; i < 5; i++) {
      const x = 72 + i * 60, y = [174, 125, 61, 153, 205][i], shade = i === 2 ? APRICOT : ICE;
      polygon(INK, x - 29, y + 76, x, y, x + 28, y + 86, x + 15, 365, x - 12, 365);
      polygon(shade, x - 29, y + 76, x, y, x - 12, 365);
      polygon(PAPER, x - 29, y + 76, x, y, x - 3, y + 68);
    }
    rect(INK, 0, 359, 384, 153);
    label('LISTEN', PAPER, 86, 19, 440, 340);
    label('KESTREL FIELD SERIES   /   02', ICE, 18, 25, 478, 340, true);
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return noGlow(new THREE.MeshBasicMaterial({ map }));
}
