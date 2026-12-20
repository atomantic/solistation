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
let moteTex = null;
export function moteTexture() {
  if (moteTex) return moteTex;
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
  moteTex = tex;
  return tex;
}

// Hull lettering decal: ship name and registry stencil in crisp ink-and-teal style.
export function shipNameTexture(name = 'SHEARWATER', registry = 'KSO-1') {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);

  // subtle accent bars
  ctx.fillStyle = '#49b2aa';
  ctx.fillRect(36, 46, 952, 10);
  ctx.fillRect(36, 200, 952, 10);

  // main vessel name
  ctx.fillStyle = '#241c2e';
  ctx.font = '700 104px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 44, 126);

  // registry tag on the right
  ctx.fillStyle = '#4f5c73';
  ctx.fillRect(772, 82, 210, 86);
  ctx.fillStyle = '#e6edf7';
  ctx.font = '700 54px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(registry, 877, 127);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

// Compact registry stencil for dorsal / bow hull markings.
export function shipRegistryTexture(registry = 'KSO-1') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);

  ctx.strokeStyle = '#241c2e';
  ctx.lineWidth = 8;
  ctx.strokeRect(18, 22, c.width - 36, c.height - 44);
  ctx.fillStyle = '#49b2aa';
  ctx.fillRect(18, 22, 22, c.height - 44);

  ctx.fillStyle = '#241c2e';
  ctx.font = '700 96px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(registry, c.width / 2 + 12, c.height / 2 + 4);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

// Original Shearwater emblem: stylised seabird soaring over Serath's arc.
export function shipEmblemTexture() {
  const tex = canvasTexture(512, (ctx, s) => {
    const cx = s / 2, cy = s / 2;
    ctx.clearRect(0, 0, s, s);

    // circular crest background
    ctx.fillStyle = '#241c2e';
    ctx.beginPath();
    ctx.arc(cx, cy, 228, 0, Math.PI * 2);
    ctx.fill();

    // teal outer ring
    ctx.strokeStyle = '#49b2aa';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(cx, cy, 206, 0, Math.PI * 2);
    ctx.stroke();

    // clip inside inner disc for Serath's arc
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 194, 0, Math.PI * 2);
    ctx.clip();

    // Serath planetary arc rising from bottom
    ctx.fillStyle = '#9c7eb8';
    ctx.beginPath();
    ctx.arc(cx, cy + 225, 250, Math.PI * 1.05, Math.PI * 1.95);
    ctx.closePath();
    ctx.fill();

    // lilac atmospheric rim along Serath's limb
    ctx.strokeStyle = '#d9c4ef';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy + 225, 250, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();

    // tiny orbital star glint
    ctx.fillStyle = '#9df3ff';
    ctx.beginPath();
    ctx.arc(cx + 92, cy - 96, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // stylised shearwater seabird silhouette with swept gull wings
    ctx.fillStyle = '#e6edf7';
    ctx.beginPath();
    ctx.moveTo(cx - 156, cy - 34);
    ctx.quadraticCurveTo(cx - 72, cy - 116, cx - 4, cy - 38);
    ctx.quadraticCurveTo(cx + 34, cy - 68, cx + 150, cy - 84);
    ctx.quadraticCurveTo(cx + 70, cy - 10, cx + 18, cy + 6);
    ctx.lineTo(cx + 42, cy + 32);
    ctx.lineTo(cx - 22, cy + 16);
    ctx.quadraticCurveTo(cx - 88, cy - 36, cx - 156, cy - 34);
    ctx.closePath();
    ctx.fill();

    // ink accent line along wing crest
    ctx.strokeStyle = '#49b2aa';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(cx - 118, cy - 42);
    ctx.quadraticCurveTo(cx - 56, cy - 86, cx - 2, cy - 26);
    ctx.quadraticCurveTo(cx + 48, cy - 52, cx + 112, cy - 62);
    ctx.stroke();

    // subtle registry caption at bottom of crest
    ctx.fillStyle = '#e6edf7';
    ctx.font = '700 32px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('KSO-1', cx, cy + 132);
  });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

// Soft cel-shaded cloud wisp: a thin lit lip over a pale body and a shaded
// underside, dissolving to transparent at the ends and the top/bottom edges,
// so a thin plane sweeps across the sky as a soft bright streak instead of a
// flat grey slab. Shares the sky's lilac-and-ember palette.
export function wispTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  const body = ctx.createLinearGradient(0, 0, 0, 64);
  body.addColorStop(0, 'rgba(255, 244, 220, 0)');
  body.addColorStop(0.2, 'rgba(255, 241, 214, 1)');
  body.addColorStop(0.52, 'rgba(244, 232, 250, 0.94)');
  body.addColorStop(0.8, 'rgba(196, 168, 221, 0.66)');
  body.addColorStop(1, 'rgba(178, 152, 206, 0)');
  ctx.fillStyle = body;
  ctx.fillRect(0, 0, 256, 64);
  // Dissolve the wisp at the two ends along its length.
  const endFade = ctx.createLinearGradient(0, 0, 256, 0);
  endFade.addColorStop(0, 'rgba(255,255,255,0)');
  endFade.addColorStop(0.14, 'rgba(255,255,255,1)');
  endFade.addColorStop(0.86, 'rgba(255,255,255,1)');
  endFade.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = endFade;
  ctx.fillRect(0, 0, 256, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
