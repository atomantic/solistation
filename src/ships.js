// Starship fleet catalog, NMS-style class ratings, live livery themes, and
// gameplay modifiers for SoliStation's playable ships. Pure data + helpers so
// both runtime modules (ship.js, vehicles.js, spaceMining.js, spaceCombat.js,
// inventory.js, ui.js) and Node unit tests share one authoritative spec.

export const SHIP_CLASS_IDS = ['fighter', 'explorer', 'hauler'];

export const SHIP_CLASSES = {
  fighter: {
    id: 'fighter',
    name: 'Ibis-7 Interceptor',
    shortName: 'Ibis-7',
    classCode: 'S',
    classLabel: 'S-CLASS FIGHTER',
    role: 'Dogfight & High-Speed Intercept',
    summary: 'Needle-nose vector hull with swept delta gull-wings, twin plasma cannons, and triple vector afterburners.',
    perks: [
      'Return Fire · Roll through a hit to send it back. Rail shots shatter a relay.',
      '+35% Pulse Cannon & Missile damage',
      '+24% Turn agility & 28% faster Barrel Roll',
      '+18% Top cruise & boost acceleration',
    ],
    stats: {
      damage: 94,
      shield: 72,
      hyperdrive: 78,
      maneuver: 96,
      cargo: 62,
    },
    mods: {
      dmgMul: 1.35,
      fireRateMul: 1.25,
      turnMul: 1.24,
      speedMul: 1.18,
      rollCdMul: 0.72,
      shieldMax: 100,
      hullMax: 60,
      pulseMul: 1.0,
      warpDurMul: 0.9,
      yieldMul: 1.0,
      beamHeatMul: 1.0,
      extraSlots: 0,
    },
    glbUrl: './src/assets/ship_fighter.glb',
    // Ship-local hardpoints (+X nose, +Y up, +Z starboard)
    plumes: [
      [-10.8, 1.65, 0, 1.18],
      [-10.3, 1.55, -2.35, 0.82],
      [-10.3, 1.55, 2.35, 0.82],
    ],
    cannons: [[7.2, 1.35, -5.8], [7.2, 1.35, 5.8]],
    missiles: [[4.5, 0.75, -4.4], [4.5, 0.75, 4.4]],
    beamOrigin: [14.2, 1.15, 0],
    spotlight: [14.6, 1.25, 0],
    cockpitEye: [6.4, 2.55, 0],
    chaseDist: 23,
    chaseHeight: 5.0,
  },

  explorer: {
    id: 'explorer',
    name: 'Kestrel-9 Surveyor',
    shortName: 'Kestrel-9',
    classCode: 'A',
    classLabel: 'A-CLASS EXPLORER',
    role: 'Deep-Space Survey & Solar Warp',
    summary: 'Science-frame surveyor with twin harmonic warp rings, curved iridescent solar-sail outriggers, and panoramic canopy.',
    perks: [
      'Dead Air · Roll through a hit to clear enemy fire and jam guns for 3s.',
      '+45% Pulse Engine fuel efficiency & 28% faster Hyper-Warp',
      '+25% Asteroid ore yield & 22% cooler Phase Mining Beam',
      '+30 Deflector Shield & +2 Star-Cargo Pack slots',
    ],
    stats: {
      damage: 74,
      shield: 84,
      hyperdrive: 98,
      maneuver: 88,
      cargo: 80,
    },
    mods: {
      dmgMul: 1.05,
      fireRateMul: 1.08,
      turnMul: 1.12,
      speedMul: 1.08,
      rollCdMul: 0.88,
      shieldMax: 130,
      hullMax: 80,
      pulseMul: 1.45,
      warpDurMul: 0.72,
      yieldMul: 1.25,
      beamHeatMul: 0.78,
      extraSlots: 2,
    },
    glbUrl: './src/assets/ship_explorer.glb',
    plumes: [
      [-10.5, 1.75, -2.7, 0.98],
      [-10.5, 1.75, 2.7, 0.98],
    ],
    cannons: [[7.2, 1.4, -4.8], [7.2, 1.4, 4.8]],
    missiles: [[5.5, 0.8, -3.9], [5.5, 0.8, 3.9]],
    beamOrigin: [12.8, 1.3, 0],
    spotlight: [13.1, 1.35, 0],
    cockpitEye: [6.4, 2.6, 0],
    chaseDist: 25,
    chaseHeight: 5.4,
  },

  hauler: {
    id: 'hauler',
    name: 'Albatross-IV Hauler',
    shortName: 'Albatross-IV',
    classCode: 'S',
    classLabel: 'S-CLASS HAULER',
    role: 'Heavy Armored Mining & Freight',
    summary: 'Heavy fan-wing dropship with canted VTOL turbine nacelles, underslung hexagonal ore pods, and quad heavy thrusters.',
    perks: [
      'Salvage Field · Roll through a hit to restore 36 shield and 9 hull.',
      '+85% Deflector Shield & double armored hull plating',
      '+65% Asteroid mining yield & 38% slower Phase Beam heat',
      '+4 Star-Cargo Pack slots for long orbital hauls',
    ],
    stats: {
      damage: 80,
      shield: 98,
      hyperdrive: 82,
      maneuver: 66,
      cargo: 98,
    },
    mods: {
      dmgMul: 1.15,
      fireRateMul: 0.95,
      turnMul: 0.86,
      speedMul: 0.93,
      rollCdMul: 1.15,
      shieldMax: 185,
      hullMax: 120,
      pulseMul: 1.15,
      warpDurMul: 0.95,
      yieldMul: 1.65,
      beamHeatMul: 0.62,
      extraSlots: 4,
    },
    glbUrl: './src/assets/ship_hauler.glb',
    plumes: [
      [-10.8, 1.4, -2.15, 0.92],
      [-10.8, 1.4, 2.15, 0.92],
      [-10.8, 2.7, -1.85, 0.82],
      [-10.8, 2.7, 1.85, 0.82],
    ],
    cannons: [[8.2, 1.35, -4.6], [8.2, 1.35, 4.6]],
    missiles: [[5.8, 0.6, -5.2], [5.8, 0.6, 5.2]],
    beamOrigin: [12.2, 1.2, 0],
    spotlight: [12.5, 1.3, 0],
    cockpitEye: [6.6, 2.65, 0],
    chaseDist: 27,
    chaseHeight: 5.8,
  },
};

export const SHIP_THEME_IDS = ['kestrel', 'crimson', 'solar', 'cobalt', 'emerald'];

export const SHIP_THEMES = {
  kestrel: {
    id: 'kestrel',
    name: 'Kestrel Pearl',
    swatch: ['#ece9f2', '#38c7bd', '#2d2840'],
    hull: 0xece9f2,
    dark: 0x2d2840,
    accent: 0x38c7bd,
    metal: 0x9aa0b8,
    canopy: 0x62d9f5,
    glow: 0x7ef6ff,
  },
  crimson: {
    id: 'crimson',
    name: 'Crimson Vector',
    swatch: ['#c93b4b', '#f2e8dc', '#241e2e'],
    hull: 0xd94352,
    dark: 0x241e2e,
    accent: 0xf4e9dc,
    metal: 0x8f94a8,
    canopy: 0xffb86b,
    glow: 0xff8c5a,
  },
  solar: {
    id: 'solar',
    name: 'Solar Vanguard',
    swatch: ['#e8b43c', '#f5f2fa', '#28233a'],
    hull: 0xe8b43c,
    dark: 0x28233a,
    accent: 0xf5f2fa,
    metal: 0x9ba2b8,
    canopy: 0x7ef6ff,
    glow: 0xffdf7a,
  },
  cobalt: {
    id: 'cobalt',
    name: 'Cobalt Stealth',
    swatch: ['#344675', '#6ef3ff', '#1b1d2e'],
    hull: 0x3a4d80,
    dark: 0x1b1d2e,
    accent: 0x5be7ff,
    metal: 0x7a85a3,
    canopy: 0xa68cff,
    glow: 0x88f2ff,
  },
  emerald: {
    id: 'emerald',
    name: 'Emerald Frontier',
    swatch: ['#3d8c73', '#f0b854', '#232836'],
    hull: 0x3f8f76,
    dark: 0x232836,
    accent: 0xf0b854,
    metal: 0x909aa8,
    canopy: 0x8cf5d8,
    glow: 0x7effc4,
  },
};

export function getShipClass(id) {
  return SHIP_CLASSES[id] || SHIP_CLASSES.fighter;
}

export function getShipTheme(id) {
  return SHIP_THEMES[id] || SHIP_THEMES.kestrel;
}

export const SHIP_STAT_META = [
  { key: 'damage', label: 'Damage Potential', color: '#ff6f80' },
  { key: 'shield', label: 'Shield Strength', color: '#6ee7ff' },
  { key: 'hyperdrive', label: 'Hyperdrive / Pulse', color: '#c08dff' },
  { key: 'maneuver', label: 'Maneuverability', color: '#6ff0b4' },
  { key: 'cargo', label: 'Mining & Cargo', color: '#ffd166' },
];
