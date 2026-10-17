import * as THREE from 'three';
import { rng } from './util.js';

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

// Sparse ink specks and scuffs: multiplies over toon colour for an illustrated surface.
export function speckleTexture(seed = 7, density = 90) {
  const r = rng(seed);
  return canvasTexture(256, (ctx, s) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < density; i++) {
      const x = r.range(0, s), y = r.range(0, s);
      ctx.fillStyle = `rgba(40, 30, 55, ${r.range(0.12, 0.4).toFixed(2)})`;
      if (r.chance(0.7)) {
        ctx.beginPath();
        ctx.arc(x, y, r.range(0.6, 2.2), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(r.range(0, Math.PI));
        ctx.fillRect(0, 0, r.range(3, 12), r.range(0.8, 1.6));
        ctx.restore();
      }
    }
  });
}

// Dark display with a grid of glowing readouts, three visual variants.
export function screenTexture(seed = 3, variant = 0) {
  const r = rng(seed);
  const tex = canvasTexture(256, (ctx, s) => {
    ctx.fillStyle = '#101424';
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = 'rgba(120, 200, 190, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(12, 12, s - 24, s - 24);
    const palette = ['#7fe3c8', '#59b7ff', '#f2d27a', '#ff8d8d', '#d9c4ef'];
    if (variant === 0) {
      // dot matrix readout
      const n = 10, cell = (s - 48) / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        if (!r.chance(0.55)) continue;
        ctx.fillStyle = r.chance(0.8) ? palette[0] : r.pick(palette);
        ctx.globalAlpha = r.range(0.35, 1);
        ctx.fillRect(24 + i * cell + 3, 24 + j * cell + 3, cell - 6, cell - 6);
      }
    } else if (variant === 1) {
      // bar graph
      const n = 14, w = (s - 48) / n;
      for (let i = 0; i < n; i++) {
        const h = r.range(10, s - 70);
        ctx.fillStyle = i % 4 === 0 ? palette[1] : palette[0];
        ctx.globalAlpha = 0.9;
        ctx.fillRect(24 + i * w + 2, s - 24 - h, w - 4, h);
      }
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = palette[0];
      ctx.beginPath();
      for (let x = 24; x < s - 24; x += 6) ctx.lineTo(x, 40 + r.range(0, 30));
      ctx.stroke();
    } else {
      // terrain scan: contour rings and a target
      ctx.globalAlpha = 0.6;
      ctx.strokeStyle = palette[0];
      for (let k = 1; k <= 5; k++) {
        ctx.beginPath();
        ctx.ellipse(s / 2, s / 2, k * 18, k * 12, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = palette[3];
      ctx.beginPath();
      ctx.arc(s / 2 + r.range(-40, 40), s / 2 + r.range(-30, 30), 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = palette[2];
      for (let i = 0; i < 5; i++) ctx.fillRect(24, 24 + i * 9, r.range(10, 60), 3);
    }
    ctx.globalAlpha = 1;
  });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

// Hazard / label stripes for small accents.
export function stripeTexture() {
  const tex = canvasTexture(64, (ctx, s) => {
    ctx.fillStyle = '#3a3142';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#e9d7a8';
    for (let x = -s; x < s * 2; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x, 0); ctx.lineTo(x + 8, 0); ctx.lineTo(x + 8 - s, s); ctx.lineTo(x - s, s);
      ctx.closePath(); ctx.fill();
    }
  });
  return tex;
}

// Soft round sprite for particles.
export function moteTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
