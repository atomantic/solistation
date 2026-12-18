// Serath Apron Rover Circuit medal thresholds and lookup — pure logic with no
// three.js import, so the codex, the campaign logic and the test runner can
// share it without dragging the GPU-less import chain along.

// Medal thresholds for a completed lap (seconds), tightest first. A lap earns
// the medal of the fastest tier it beats — the codex tracks every tier earned
// once, and the HUD/toast surface the best medal the current record carries.
// Balance: rover cruises at 14 m/s (24 boosted) over a ~160 m course, so a
// brisk lap lands around 11–15 s; gold is genuinely earned, not flicked.
export const CIRCUIT_MEDALS = [
  { id: 'gold', label: 'GOLD', max: 13, color: 0xffd700 },
  { id: 'silver', label: 'SILVER', max: 19, color: 0xd8dfeb },
  { id: 'bronze', label: 'BRONZE', max: 30, color: 0xd89a5a },
];

export function circuitMedal(sec) {
  if (!Number.isFinite(sec)) return null;
  for (const m of CIRCUIT_MEDALS) if (sec <= m.max) return m;
  return null;
}
