// A layered sky painting made from the same seed on every visit. The planet,
// rings and cloud banks are drawn once, never in the flight loop.
import * as THREE from 'three';
import { rng, fbm } from './util.js';

export function paintSky() {
  const canvas = document.createElement('canvas');
  const w = canvas.width = 3072, h = canvas.height = 1440;
  const c = canvas.getContext('2d');
  const r = rng(546);
  const tau = Math.PI * 2;
  function stops(g, colors) {
    colors.forEach((col, i) => g.addColorStop(i / (colors.length - 1), col));
    return g;
  }
  function glow(x, y, radius, colors) {
    c.fillStyle = stops(c.createRadialGradient(x, y, 0, x, y, radius), colors);
    c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  function disc(x, y, radius, color) {
    c.beginPath();
    c.arc(x, y, radius, 0, tau);
    c.fillStyle = color;
    c.fill();
  }
  c.fillStyle = stops(c.createLinearGradient(0, 0, 0, h), [
    '#100f34', '#2c2561', '#614b9b', '#d27ea3', '#ffc48c', '#f68178', '#863f83', '#25184f',
  ]);
  c.fillRect(0, 0, w, h);
  glow(1730, 820, 1150, ['#ffdf9b', '#f47f7b66', '#ff6a9300']);
  for (let i = 0; i < 2350; i++) {
    const x = r.next() * w, y = r.next() * 820;
    const size = r.range(.4, 1.7);
    c.globalAlpha = r.range(.25, 1) * (1 - y / 950);
    disc(x, y, size, '#fff4df');
    if (i % 66 === 0) {
      glow(x, y, 18, ['#fff', '#f9b0ff44', '#ffffff00']);
      c.fillStyle = '#fff';
      c.fillRect(x - 1, y - 8, 2, 16);
      c.fillRect(x - 6, y - 1, 12, 2);
    }
  }
  c.globalAlpha = 1;
  // High, thin streaks of ice.
  for (let i = 0; i < 13; i++) {
    const x = r.next() * w, y = r.range(60, 680);
    c.save();
    c.translate(x, y);
    c.rotate(-.37);
    const len = r.range(80, 340);
    c.fillStyle = stops(c.createLinearGradient(0, 0, len, 0), ['#ffe5c5', '#ffbaa000']);
    c.fillRect(0, 0, len, 2);
    c.restore();
  }

  c.save();
  c.translate(2090, 425);
  c.rotate(-.32);
  const radius = 337;
  glow(0, 0, 585, ['#ffb289', '#ff917589', '#ff777700']);
  function rings(start) {
    for (const [a, width, color] of [[600, 2, '#fff0ce'], [586, 4, '#ffdaac'],
      [566, 24, '#ffd8ade0'], [542, 14, '#ffc59ec4'], [512, 28, '#ff938e9c'],
      [490, 3, '#fff8cd'], [476, 6, '#ffaf89ab'], [450, 21, '#f69ba03d']]) {
      c.beginPath();
      c.ellipse(0, 0, a * 1.65, a * .24, 0, start, start + Math.PI);
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke();
    }
  }
  rings(Math.PI);
  c.save();
  disc(0, 0, radius, stops(c.createLinearGradient(-190, -290, 120, 330),
    ['#fff0ba', '#ffaf84', '#f47879', '#cf5780', '#694284']));
  c.clip();
  for (let i = 0; i < 210; i++) {
    const y = r.range(-340, 330);
    c.beginPath();
    for (let x = -350; x <= 350; x += 5) {
      const limb = Math.sqrt(Math.max(0, radius ** 2 - x * x - y * y));
      c.lineTo(x, y + limb * .15 + (fbm(x / 73, y / 13, 3) - .5) * 21);
    }
    c.lineWidth = r.pick([1, 2, 3, 5, 9, 21]);
    c.strokeStyle = r.pick(['#fff8dc30', '#fff4b830', '#993a671a', '#d74e5e30']);
    c.stroke();
  }
  glow(179, 146, 534, ['#342469e6', '#462578db', '#69367cb8', '#84327985', '#f9828500']);
  c.beginPath();
  c.arc(0, 0, radius, 0, tau);
  c.strokeStyle = stops(c.createLinearGradient(-220, -260, 220, 250), ['#fff6cf', '#ffcc9a', '#ffa08829']);
  c.lineWidth = 9;
  c.shadowColor = '#fff4aa';
  c.shadowBlur = 22;
  c.stroke();
  c.restore();
  rings(0);
  c.restore();
  disc(1550, 265, 44, stops(c.createRadialGradient(1571, 288, 18, 1568, 286, 74),
    ['#573178', '#773d84', '#fe927a', '#ffe9ba']));

  // Broken bands of clouds. Each bank has a lit lip and a shadow below it.
  for (let i = 0; i < 145; i++) {
    const x = r.range(-600, w), y = r.range(577, 1230);
    const len = r.range(180, 1050), height = r.range(7, 95);
    const edge = new Path2D();
    for (let j = 0; j <= 100; j++) {
      const u = j / 100;
      edge.lineTo(x + u * len, y - height * Math.sin(u * Math.PI) * fbm(u * 8, i, 4));
    }
    edge.quadraticCurveTo(x + len * .55, y + height * .25, x, y);
    c.globalAlpha = r.range(.1, .55);
    c.fillStyle = y < 823 ? '#ffe8b9' : '#ffb492';
    c.fill(edge);
    c.save();
    c.translate(0, 4);
    c.fillStyle = y < 823 ? '#d6789a' : '#873d84';
    c.fill(edge);
    c.restore();
  }
  c.globalAlpha = 1;
  // Layers of distant table mountains descending into the cloud sea.
  for (let layer = 0; layer < 5; layer++) {
    const base = 878 + layer * 121;
    for (let x = -130; x < w; x += r.range(35, 170)) {
      const width = r.range(50, 254);
      const y = base - r.range(0, 185) * (.38 + Math.abs(x - 1650) / 1650);
      c.beginPath();
      c.moveTo(x - 180, base + 230);
      for (let j = 0; j <= 24; j++) {
        const u = j / 24;
        c.lineTo(x + width * u, y + r.range(0, 9) + (u < .23 || u > .83 ? 73 * fbm(u * 4, x) : 0));
      }
      c.lineTo(x + width + 130, base + 230);
      c.fillStyle = stops(c.createLinearGradient(0, y, 0, base + 200),
        [['#c4718a', '#feaf8d'], ['#994f82', '#f78f88'], ['#69377c', '#e0758b'],
          ['#39255d', '#a34777'], ['#21193f', '#432364']][layer]);
      c.fill();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
