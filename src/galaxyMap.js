// No Man's Sky-inspired Interactive 3D Universe / Galaxy Map & Serath System Orrery.
// Supports free 3D drag-to-orbit, zoom, NMS filters (All, Choir Path, Rich Economy,
// Low Conflict), live telemetry inspection, Pulse-Jump to any orbital body, and
// Hyper-Warp travel across 14 First Choir star systems.

export const GALAXY_FILTERS = ['all', 'choir', 'economy', 'peaceful'];

export const SYSTEM_BODIES = [
  {
    id: 'serath-orbit',
    name: 'Serath · Kestrel Basin',
    kind: 'Ringed Twilight World',
    color: '#d9a4ff',
    ring: '#9df3ff',
    orbitR: 0.0,
    angle: 0,
    radius: 16,
    resources: ['Lilac Quartz', 'Cyan Beryl', 'Sungold'],
    threat: 'Low · Surface Wardens',
    desc: 'Your home survey world. Drop through the lilac twilight deck to Kestrel Outpost, Mining Camp 04, the Fungal Grove, and the KSS Albatross wreck.',
    warpOffset: [0, 260, 140],
  },
  {
    id: 'prism-belt',
    name: 'Prism Asteroid Belt',
    kind: 'High-Yield Mining Field',
    color: '#ffc94d',
    orbitR: 0.44,
    angle: 0.85,
    radius: 8,
    resources: ['Tritium Fuel', 'Sungold Vein', 'Lilac Quartz', 'Cyan Beryl'],
    threat: 'Moderate · Raider Patrols',
    desc: 'Dense orbital belt of crystalline asteroids. Switch to the Phase Mining Beam (C / □) for +50% ore yield and instant Pulse Engine fuel refills.',
    warpOffset: [165, 680, -180],
  },
  {
    id: 'relay-r4',
    name: 'Orbital Relay KSO-R4',
    kind: 'Telemetry Black Box',
    color: '#ff7a8a',
    orbitR: 0.56,
    angle: -0.68,
    radius: 7,
    resources: ['Survey Telemetry', 'Ferrite'],
    threat: 'Low · Derelict Beacon',
    desc: 'Kestrel orbital relay silenced on Sol 126. Recover its black-box archive to restore the basin carrier signal.',
    warpOffset: [210, 710, -290],
  },
  {
    id: 'vespera',
    name: 'Vespera Shard',
    kind: 'Captured Moonlet · First Choir',
    color: '#9df3ff',
    ring: '#ffd27a',
    orbitR: 0.74,
    angle: 2.38,
    radius: 11,
    resources: ['Sungold', 'Cyan Beryl', 'Choir Harmonic'],
    threat: 'Elevated · Sentinel Interceptors',
    desc: 'Captured silicate moonlet ringed by Sungold shards and crowned with a pre-Kestrel harmonic amplifier arch.',
    warpOffset: [-265, 1300, -210],
  },
  {
    id: 'halcyon',
    name: 'Cryo-Comet Halcyon',
    kind: 'Volatile Ice Nucleus',
    color: '#7ef6ff',
    orbitR: 0.84,
    angle: -0.18,
    radius: 9,
    resources: ['Cyan Beryl Vapor', 'Sungold Grains', 'Tritium'],
    threat: 'Elevated · Ion Wake',
    desc: 'Periodic ice comet whose Sol 125 grazing passage awakened Serath’s mantle choir.',
    warpOffset: [420, 1490, 60],
  },
  {
    id: 'shearwater',
    name: 'KSO-1 Shearwater',
    kind: 'Orbital Expedition Carrier',
    color: '#7fffe0',
    orbitR: 0.94,
    angle: 1.48,
    radius: 10,
    resources: ['Flight Deck Dock', 'Drive Core', 'Hydroponics'],
    threat: 'Safe · Allied Station',
    desc: 'Two-deck flagship stationed in high orbit. Enter the luminous Flight Deck docking corridor to land and walk all 21 interior zones.',
    warpOffset: [-70, 2380, -320],
  },
];

export const STAR_SYSTEMS = [
  {
    id: 'solis-iv',
    name: 'Solis-IV (Serath)',
    spectral: 'F6p · Lilac Twilight',
    color: '#d9a4ff',
    tintHex: 0xd9a4ff,
    x: 0.0, y: 0.0, z: 0.0,
    ly: 0,
    planets: 3,
    economy: 'High · Harmonic Survey',
    economyTier: 3,
    conflict: 'Low',
    conflictTier: 1,
    lifeform: 'First Choir Echoes',
    choirPath: true,
    resources: ['Lilac Quartz', 'Cyan Beryl', 'Sungold'],
    links: ['vespera-prime', 'kestrel-deep', 'aurelia-drift', 'halcyon-gate'],
    desc: 'Home expedition system anchoring Kestrel Outpost, Shearwater (KSO-1), Vespera Shard, and Cryo-Comet Halcyon.',
  },
  {
    id: 'vespera-prime',
    name: 'Vespera Prime',
    spectral: 'A2v · Sapphire Blue',
    color: '#7ef6ff',
    tintHex: 0x7ef6ff,
    x: -1.4, y: 0.55, z: -0.9,
    ly: 142,
    planets: 5,
    economy: 'Opulent · Crystal Mining',
    economyTier: 3,
    conflict: 'Low',
    conflictTier: 1,
    lifeform: 'Autonomous Custodians',
    choirPath: true,
    resources: ['Cyan Beryl', 'Tritium', 'Sungold'],
    links: ['solis-iv', 'lyras-loom', 'selenite-crown'],
    desc: 'Origin belt of the captured Vespera Shard moonlet. Rich blue-star plasma streams supercharge asteroid crystal veins.',
  },
  {
    id: 'aurelia-drift',
    name: 'Aurelia Drift',
    spectral: 'G4 · Golden Dwarf',
    color: '#ffd266',
    tintHex: 0xffd266,
    x: 1.5, y: 0.25, z: -1.1,
    ly: 188,
    planets: 4,
    economy: 'Booming · Trade Surge',
    economyTier: 3,
    conflict: 'Moderate',
    conflictTier: 2,
    lifeform: 'Nomad Cartographers',
    choirPath: false,
    resources: ['Sungold', 'Ferrite', 'Tritium'],
    links: ['solis-iv', 'halcyon-gate', 'okafor-beacon'],
    desc: 'Warm golden-star mining hub renowned for dense Sungold asteroid fields and salvageable freighter lanes.',
  },
  {
    id: 'halcyon-gate',
    name: 'Halcyon Gate',
    spectral: 'B8 · Cryo-Cyan',
    color: '#8ff0da',
    tintHex: 0x8ff0da,
    x: 1.25, y: -0.6, z: 1.05,
    ly: 215,
    planets: 2,
    economy: 'Flourishing · Ice Refinery',
    economyTier: 3,
    conflict: 'Low',
    conflictTier: 1,
    lifeform: 'First Choir Spire',
    choirPath: true,
    resources: ['Cyan Beryl', 'Tritium', 'Lilac Quartz'],
    links: ['solis-iv', 'aurelia-drift', 'choir-nexus'],
    desc: 'Long-period comet nursery where Cryo-Comet Halcyon passes every three centuries on its resonant loop.',
  },
  {
    id: 'kestrel-deep',
    name: 'Kestrel Deep',
    spectral: 'K3 · Amber Giant',
    color: '#ff9b6a',
    tintHex: 0xff9b6a,
    x: -1.35, y: -0.5, z: 1.15,
    ly: 164,
    planets: 4,
    economy: 'Medium · Frontier Salvage',
    economyTier: 2,
    conflict: 'High',
    conflictTier: 3,
    lifeform: 'Rogue Sentinels',
    choirPath: false,
    resources: ['Warden Cores', 'Ferrite', 'Sungold'],
    links: ['solis-iv', 'cinder-verge', 'obsidian-reach'],
    desc: 'Outer shipyard relay where KSS Albatross last transmitted before diverting toward Serath.',
  },
  {
    id: 'lyras-loom',
    name: "Lyra's Loom",
    spectral: 'O9 · Violet Supergiant',
    color: '#f29eff',
    tintHex: 0xf29eff,
    x: -2.4, y: 1.15, z: -1.9,
    ly: 326,
    planets: 6,
    economy: 'Opulent · Acoustic Labs',
    economyTier: 3,
    conflict: 'Low',
    conflictTier: 1,
    lifeform: 'Sky Leviathan Nursery',
    choirPath: true,
    resources: ['Lilac Quartz', 'Sungold', 'Cyan Beryl'],
    links: ['vespera-prime', 'selenite-crown', 'choir-nexus'],
    desc: 'Luminous violet nebula traversed by migrating Sky Leviathan pods singing in fifth-interval harmonics.',
  },
  {
    id: 'choir-nexus',
    name: 'Choir Nexus',
    spectral: 'F0 · Radiant White-Cyan',
    color: '#aef8ff',
    tintHex: 0xaef8ff,
    x: 0.4, y: 1.05, z: -2.6,
    ly: 410,
    planets: 5,
    economy: 'Opulent · Ancient Reliquary',
    economyTier: 3,
    conflict: 'Moderate',
    conflictTier: 2,
    lifeform: 'First Choir Architects',
    choirPath: true,
    resources: ['Sungold', 'Cyan Beryl', 'Warden Cores'],
    links: ['halcyon-gate', 'lyras-loom', 'galactic-core'],
    desc: 'Harmonic convergence of three ancient ring-worlds broadcasting the carrier chord across the local cluster.',
  },
  {
    id: 'cinder-verge',
    name: 'Cinder Verge',
    spectral: 'M2 · Crimson Dwarf',
    color: '#ff667a',
    tintHex: 0xff667a,
    x: -2.6, y: -0.95, z: 0.4,
    ly: 294,
    planets: 3,
    economy: 'Developing · Ore Smelting',
    economyTier: 1,
    conflict: 'High',
    conflictTier: 3,
    lifeform: 'Sentinel Swarm',
    choirPath: false,
    resources: ['Ferrite', 'Warden Cores', 'Sungold'],
    links: ['kestrel-deep', 'eos-rift'],
    desc: 'Volcanic crimson belt patrolled by Sovereign Interceptor wings guarding deep-core reactor lodes.',
  },
  {
    id: 'obsidian-reach',
    name: 'Obsidian Reach',
    spectral: 'K7 · Dusk Orange',
    color: '#ffad5c',
    tintHex: 0xffad5c,
    x: -0.6, y: -1.3, z: 2.35,
    ly: 278,
    planets: 4,
    economy: 'Medium · Basalt Quarries',
    economyTier: 2,
    conflict: 'Moderate',
    conflictTier: 2,
    lifeform: 'Monolith Custodians',
    choirPath: false,
    resources: ['Ferrite', 'Lilac Quartz', 'Sungold'],
    links: ['kestrel-deep', 'thalassa-veil'],
    desc: 'Home to towering hexagonal basalt sanctuaries tuned to the same frequency as Serath’s Obsidian Monolith.',
  },
  {
    id: 'selenite-crown',
    name: 'Selenite Crown',
    spectral: 'A5 · Rose-Silver',
    color: '#ffb8df',
    tintHex: 0xffb8df,
    x: -0.9, y: 1.55, z: -0.5,
    ly: 248,
    planets: 4,
    economy: 'High · Crystal Optics',
    economyTier: 3,
    conflict: 'Low',
    conflictTier: 1,
    lifeform: 'Peaceful Surveyors',
    choirPath: false,
    resources: ['Lilac Quartz', 'Cyan Beryl'],
    links: ['vespera-prime', 'lyras-loom'],
    desc: 'Crystalline rose-selenite cluster bathed in gentle twilight; ideal for calm orbital asteroid harvesting.',
  },
  {
    id: 'okafor-beacon',
    name: "Okafor's Beacon",
    spectral: 'G1 · Solar Gold',
    color: '#ffe082',
    tintHex: 0xffe082,
    x: 2.65, y: 0.75, z: -0.35,
    ly: 312,
    planets: 3,
    economy: 'High · Relay Logistics',
    economyTier: 3,
    conflict: 'Low',
    conflictTier: 1,
    lifeform: 'Kestrel Fleet Outpost',
    choirPath: false,
    resources: ['Tritium', 'Ferrite', 'Cyan Beryl'],
    links: ['aurelia-drift', 'thalassa-veil'],
    desc: 'Deep-space supply waypoint charted by Commander H. Okafor during the initial Shearwater survey.',
  },
  {
    id: 'eos-rift',
    name: 'Eos Rift',
    spectral: 'B3 · Electric Indigo',
    color: '#9aa8ff',
    tintHex: 0x9aa8ff,
    x: -2.2, y: -0.2, z: -2.4,
    ly: 382,
    planets: 5,
    economy: 'Medium · Ion Harvesting',
    economyTier: 2,
    conflict: 'High',
    conflictTier: 3,
    lifeform: 'Storm-Born Fauna',
    choirPath: false,
    resources: ['Cyan Beryl', 'Sungold', 'Warden Cores'],
    links: ['cinder-verge', 'galactic-core'],
    desc: 'Ionized purple rift shimmering with perpetual crystal storms and dense Tritium-rich belts.',
  },
  {
    id: 'thalassa-veil',
    name: 'Thalassa Veil',
    spectral: 'F2 · Seafoam Mint',
    color: '#7fffe0',
    tintHex: 0x7fffe0,
    x: 1.85, y: -1.05, z: 2.2,
    ly: 344,
    planets: 6,
    economy: 'Opulent · Bio-Reserves',
    economyTier: 3,
    conflict: 'Low',
    conflictTier: 1,
    lifeform: 'Pelagic Choir',
    choirPath: false,
    resources: ['Cyan Beryl', 'Lilac Quartz', 'Tritium'],
    links: ['obsidian-reach', 'okafor-beacon'],
    desc: 'Oceanic twilight worlds crowned by bioluminescent fungal archipelagos.',
  },
  {
    id: 'galactic-core',
    name: 'Galactic Core Relay',
    spectral: 'Q0 · Singularity Beacon',
    color: '#fff2b2',
    tintHex: 0xfff2b2,
    x: -0.15, y: 1.85, z: -3.75,
    ly: 685,
    planets: 1,
    economy: 'Transcendent · Core Anchor',
    economyTier: 3,
    conflict: 'Low',
    conflictTier: 1,
    lifeform: 'The First Choir',
    choirPath: true,
    resources: ['Sungold', 'Cyan Beryl', 'Lilac Quartz', 'Warden Cores'],
    links: ['choir-nexus', 'eos-rift'],
    desc: 'Radiant core beacon at the heart of the First Choir harmonic network. Every attuned star sings toward this horizon.',
  },
];

export const SYSTEM_BY_ID = Object.fromEntries(STAR_SYSTEMS.map((s) => [s.id, s]));
export const BODY_BY_ID = Object.fromEntries(SYSTEM_BODIES.map((b) => [b.id, b]));

export class GalaxyMap {
  constructor(canvas, { onSelect = null, onWarp = null } = {}) {
    this.canvas = canvas;
    this.onSelect = onSelect;
    this.onWarp = onWarp;
    this._systemBodies = SYSTEM_BODIES;
    this._starSystems = STAR_SYSTEMS;
    this.view = 'system'; // 'system' (Serath Orrery) | 'galaxy' (14-star 3D Cluster)
    this.filter = 'all';
    this.currentSystemId = 'solis-iv';
    this.selectedId = 'prism-belt';
    this.yaw = 0.42;
    this.pitch = 0.56;
    this.zoom = 0.78;
    this._t = 0;
    this._projected = []; // [{ id, x, y, r, z }]
    this._drag = null;

    // Background 3D starfield for parallax depth
    this._bgStars = Array.from({ length: 160 }, (_, i) => {
      const a = i * 2.39996;
      const z = ((i * 37) % 200) / 100 - 1;
      const r = Math.sqrt(Math.max(0.01, 1 - z * z));
      return { x: Math.cos(a) * r * 5.2, y: z * 4.5, z: Math.sin(a) * r * 5.2, s: 0.7 + (i % 3) * 0.45, alpha: 0.25 + (i % 5) * 0.12 };
    });

    if (canvas) this._bindInput(canvas);
  }

  _bindInput(canvas) {
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture?.(e.pointerId);
      this._drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this._drag || this._drag.id !== e.pointerId) return;
      const dx = e.clientX - this._drag.x;
      const dy = e.clientY - this._drag.y;
      this._drag.x = e.clientX;
      this._drag.y = e.clientY;
      this._drag.moved += Math.hypot(dx, dy);
      this.yaw += dx * 0.008;
      this.pitch = Math.max(-1.2, Math.min(1.25, this.pitch + dy * 0.007));
    });
    const end = (e) => {
      if (!this._drag || this._drag.id !== e.pointerId) return;
      const wasClick = this._drag.moved < 8;
      this._drag = null;
      if (wasClick) {
        const rect = canvas.getBoundingClientRect();
        this.pickAt(e.clientX - rect.left, e.clientY - rect.top);
      }
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom = Math.max(0.55, Math.min(2.2, this.zoom * (e.deltaY > 0 ? 0.92 : 1.09)));
    }, { passive: false });
  }

  setView(view) {
    if (view !== 'system' && view !== 'galaxy') return;
    this.view = view;
    this.selectedId = view === 'system' ? 'prism-belt' : (this.currentSystemId === 'solis-iv' ? 'vespera-prime' : 'solis-iv');
    this.onSelect?.(this.getSelected());
  }

  setFilter(filter) {
    if (!GALAXY_FILTERS.includes(filter)) return;
    this.filter = filter;
  }

  matchesFilter(sys) {
    if (this.filter === 'choir') return Boolean(sys.choirPath);
    if (this.filter === 'economy') return sys.economyTier >= 3;
    if (this.filter === 'peaceful') return sys.conflictTier === 1;
    return true;
  }

  getSelected() {
    if (this.view === 'system') {
      const b = BODY_BY_ID[this.selectedId] || SYSTEM_BODIES[0];
      return { view: 'system', item: b };
    }
    const s = SYSTEM_BY_ID[this.selectedId] || STAR_SYSTEMS[0];
    return { view: 'galaxy', item: s };
  }

  select(id) {
    const valid = this.view === 'system' ? Boolean(BODY_BY_ID[id]) : Boolean(SYSTEM_BY_ID[id]);
    if (!valid) return false;
    this.selectedId = id;
    this.onSelect?.(this.getSelected());
    return true;
  }

  cycleSelection(dir = 1) {
    const list = this.view === 'system'
      ? SYSTEM_BODIES
      : STAR_SYSTEMS.filter((s) => this.matchesFilter(s));
    if (!list.length) return null;
    const idx = list.findIndex((o) => o.id === this.selectedId);
    const next = list[(idx + dir + list.length) % list.length];
    this.selectedId = next.id;
    const sel = this.getSelected();
    this.onSelect?.(sel);
    return sel;
  }

  pickAt(px, py) {
    let best = null;
    let bestD = 34;
    for (const p of this._projected) {
      const d = Math.hypot(p.x - px, p.y - py);
      if (d < Math.max(bestD, p.r + 14)) {
        bestD = d;
        best = p;
      }
    }
    if (best) {
      this.selectedId = best.id;
      this.onSelect?.(this.getSelected());
      return best.id;
    }
    return null;
  }

  _project(x, y, z, w, h, scale) {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const rx = x * cy - z * sy;
    const rz0 = x * sy + z * cy;
    const ry = y * cp - rz0 * sp;
    const rz = y * sp + rz0 * cp;
    const camZ = 6.2;
    const persp = camZ / Math.max(1.2, camZ + rz);
    return {
      x: w * 0.5 + rx * scale * persp,
      y: h * 0.5 - ry * scale * persp,
      z: rz,
      persp,
    };
  }

  render(dt = 0.016, { shipPos = null } = {}) {
    this._t += dt;
    if (!this.canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth || 720;
    const h = this.canvas.clientHeight || 420;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);

    // Deep cosmos nebula backdrop
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, this.view === 'galaxy' ? 'rgba(62, 34, 108, 0.92)' : 'rgba(34, 24, 62, 0.96)');
    bg.addColorStop(0.55, 'rgba(13, 11, 24, 0.98)');
    bg.addColorStop(1, 'rgba(6, 5, 12, 1)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle galactic nebula wisps
    const neb = ctx.createRadialGradient(w * 0.32, h * 0.36, 10, w * 0.32, h * 0.36, w * 0.42);
    neb.addColorStop(0, 'rgba(142, 244, 255, 0.08)');
    neb.addColorStop(1, 'rgba(142, 244, 255, 0)');
    ctx.fillStyle = neb;
    ctx.fillRect(0, 0, w, h);

    const scale = Math.min(w, h) * 0.34 * this.zoom;
    // Parallax background stars
    for (const st of this._bgStars) {
      const p = this._project(st.x, st.y, st.z, w, h, scale * 0.55);
      ctx.fillStyle = `rgba(225, 232, 255, ${st.alpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, st.s * p.persp, 0, Math.PI * 2);
      ctx.fill();
    }

    this._projected = [];

    if (this.view === 'system') {
      this._renderSystem(ctx, w, h, scale, shipPos);
    } else {
      this._renderGalaxy(ctx, w, h, scale);
    }

    ctx.restore();
  }

  _renderSystem(ctx, w, h, scale, shipPos) {
    // Draw orbital rings & shimmering Prism Asteroid Belt dots
    for (const b of SYSTEM_BODIES) {
      if (b.orbitR <= 0) continue;
      ctx.strokeStyle = b.id === 'prism-belt' ? 'rgba(255, 201, 77, 0.25)' : 'rgba(142, 244, 255, 0.16)';
      ctx.lineWidth = b.id === 'prism-belt' ? 1.5 : 1;
      ctx.beginPath();
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        const p = this._project(Math.cos(a) * b.orbitR * 1.72, 0, Math.sin(a) * b.orbitR * 1.72, w, h, scale);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }

    // 96 sparkling asteroid belt specks along Prism Asteroid Belt
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2 + this._t * 0.04;
      const rr = (0.40 + ((i * 19) % 10) * 0.01) * 1.72;
      const y = (((i * 7) % 10) - 5) * 0.012;
      const p = this._project(Math.cos(a) * rr, y, Math.sin(a) * rr, w, h, scale);
      ctx.fillStyle = i % 5 === 0 ? 'rgba(255, 201, 77, 0.72)' : i % 3 === 0 ? 'rgba(142, 244, 255, 0.58)' : 'rgba(220, 180, 255, 0.45)';
      ctx.fillRect(p.x, p.y, 2, 2);
    }

    // Project & depth-sort bodies
    const drawList = SYSTEM_BODIES.map((b) => {
      const ang = b.angle + this._t * (b.orbitR > 0 ? 0.05 / (0.4 + b.orbitR) : 0);
      const bx = Math.cos(ang) * b.orbitR * 1.72;
      const bz = Math.sin(ang) * b.orbitR * 1.72;
      const by = b.id === 'vespera' ? 0.24 : b.id === 'halcyon' ? -0.18 : 0;
      const proj = this._project(bx, by, bz, w, h, scale);
      return { b, proj };
    }).sort((a, c) => c.proj.z - a.proj.z);

    for (const { b, proj } of drawList) {
      const r = b.radius * proj.persp * Math.max(0.85, Math.min(1.4, this.zoom));
      const selected = b.id === this.selectedId;
      this._projected.push({ id: b.id, x: proj.x, y: proj.y, r, z: proj.z });

      // Glow halo
      const halo = ctx.createRadialGradient(proj.x, proj.y, r * 0.2, proj.x, proj.y, r * 2.4);
      halo.addColorStop(0, `${b.color}66`);
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, r * 2.4, 0, Math.PI * 2);
      ctx.fill();

      // Planetary ring if present
      if (b.ring) {
        ctx.strokeStyle = b.ring;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(proj.x, proj.y, r * 1.9, r * 0.58, -0.25, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Core sphere
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, r, 0, Math.PI * 2);
      ctx.fill();

      // Target lock reticle around selected body
      if (selected) {
        ctx.strokeStyle = '#7ef6ff';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(proj.x, proj.y, r + 8 + Math.sin(this._t * 5) * 2, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Crisp label
      ctx.font = selected ? '700 11px ui-monospace, monospace' : '600 10px ui-monospace, monospace';
      ctx.fillStyle = selected ? '#8ef4ff' : 'rgba(235, 232, 246, 0.86)';
      ctx.textAlign = 'center';
      ctx.fillText(b.name.toUpperCase(), proj.x, proj.y + r + 18);
    }

    // Live Ibis-7 position indicator badge
    if (shipPos) {
      const altNorm = Math.min(0.95, Math.max(0.08, (shipPos.y || 0) / 2450));
      const sp = this._project(Math.cos(0.4) * altNorm * 2.0, 0.12, Math.sin(0.4) * altNorm * 2.0, w, h, scale);
      ctx.fillStyle = '#ffe082';
      ctx.beginPath();
      ctx.moveTo(sp.x, sp.y - 6);
      ctx.lineTo(sp.x + 5, sp.y + 5);
      ctx.lineTo(sp.x - 5, sp.y + 5);
      ctx.closePath();
      ctx.fill();
    }
  }

  _renderGalaxy(ctx, w, h, scale) {
    // Draw hyperlane jump lines first
    const drawn = new Set();
    for (const s of STAR_SYSTEMS) {
      const p1 = this._project(s.x * 0.72, s.y * 0.72, s.z * 0.72, w, h, scale);
      for (const linkId of s.links) {
        const key = s.id < linkId ? `${s.id}:${linkId}` : `${linkId}:${s.id}`;
        if (drawn.has(key)) continue;
        drawn.add(key);
        const other = SYSTEM_BY_ID[linkId];
        if (!other) continue;
        const p2 = this._project(other.x * 0.72, other.y * 0.72, other.z * 0.72, w, h, scale);
        const choirEdge = s.choirPath && other.choirPath;
        ctx.strokeStyle = choirEdge ? 'rgba(255, 214, 102, 0.62)' : 'rgba(142, 244, 255, 0.18)';
        ctx.lineWidth = choirEdge ? 2.0 : 1.0;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }
    }

    // Depth-sort stars
    const stars = STAR_SYSTEMS.map((s) => ({
      s,
      proj: this._project(s.x * 0.72, s.y * 0.72, s.z * 0.72, w, h, scale),
    })).sort((a, c) => c.proj.z - a.proj.z);

    for (const { s, proj } of stars) {
      const match = this.matchesFilter(s);
      const selected = s.id === this.selectedId;
      const here = s.id === this.currentSystemId;
      const r = (here ? 10 : selected ? 9 : 6.5) * proj.persp;
      this._projected.push({ id: s.id, x: proj.x, y: proj.y, r, z: proj.z });

      ctx.globalAlpha = match || selected || here ? 1 : 0.24;

      // Spectral corona glow
      const halo = ctx.createRadialGradient(proj.x, proj.y, 1, proj.x, proj.y, r * 3.4);
      halo.addColorStop(0, `${s.color}bb`);
      halo.addColorStop(0.45, `${s.color}33`);
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, r * 3.4, 0, Math.PI * 2);
      ctx.fill();

      // Core star
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, r * 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, r, 0, Math.PI * 2);
      ctx.fill();

      if (here) {
        ctx.strokeStyle = '#ffd266';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(proj.x, proj.y, r + 5, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (selected) {
        ctx.strokeStyle = '#7ef6ff';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(proj.x, proj.y, r + 10 + Math.sin(this._t * 5) * 2, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (match || selected || here) {
        ctx.font = selected || here ? '700 10px ui-monospace, monospace' : '500 9px ui-monospace, monospace';
        ctx.fillStyle = selected ? '#8ef4ff' : here ? '#ffe082' : 'rgba(235, 232, 246, 0.8)';
        ctx.textAlign = 'center';
        ctx.fillText(here ? `★ ${s.name.toUpperCase()}` : s.name.toUpperCase(), proj.x, proj.y + r + 15);
      }
      ctx.globalAlpha = 1;
    }
  }
}
