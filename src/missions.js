// Operation Harmonic Dawn — 6-Chapter Expedition Campaign & Completion Engine.
// Objectives evaluate dynamically from Codex state so players can explore freely
// in any order while always having clear, motivating next goals and a grand finale.

export const CHAPTERS = [
  {
    id: 'ch1',
    num: 1,
    title: 'Wake Kestrel Outpost',
    subtitle: 'Survey the station & step onto Serath',
    hint: 'Greet PIP-1 in the bay, cycle the Pod hologram, then exit the Airlock.',
    tasks: [
      { id: 't_drone', label: 'Greet an outpost drone (PIP-1, TERN-2, or GULL-3)', check: (c) => c.milestones.has('drone') },
      { id: 't_holo', label: 'Cycle the Observation Pod holo table', check: (c) => c.podHoloCycled },
      { id: 't_out', label: 'Step outside onto the Serath frontier', check: (c) => c.zones.has('outdoors') },
    ],
  },
  {
    id: 'ch2',
    num: 2,
    title: 'The Singing Crust',
    subtitle: 'Sample Serath crystals & power Mining Camp 04',
    hint: 'Press Q outdoors to ping crystal fields, drive the Rover to Mining Camp 04, and try a field toy.',
    tasks: [
      { id: 't_mining', label: 'Bring Mining Camp 04 Deep-Core Extractor online', check: (c) => c.milestones.has('mining') },
      { id: 't_crystals', label: 'Catalog 3 distinct Serath crystal species', check: (c) => c.crystalTypes.size >= 3, progress: (c) => `${Math.min(3, c.crystalTypes.size)}/3` },
      { id: 't_toy', label: 'Score a Grav-Orb hoop OR finish a Rover Circuit lap', check: (c) => c.milestones.has('orb') || c.milestones.has('circuit') },
    ],
  },
  {
    id: 'ch3',
    num: 3,
    title: 'Ascent Through the Belt',
    subtitle: 'Fly the Ibis-7 to orbit & dock with Shearwater',
    hint: 'Board the Ibis-7 (F), fly through Belt Gates, download Relay KSO-R4, and dock at the Flight Deck.',
    tasks: [
      { id: 't_liftoff', label: 'Lift off from Serath in the Ibis-7 shuttle', check: (c) => c.milestones.has('liftoff') },
      { id: 't_gates', label: 'Fly through 3 Orbital Telemetry Gates', check: (c) => c.gates.size >= 3, progress: (c) => `${Math.min(3, c.gates.size)}/3` },
      { id: 't_relay', label: 'Recover Derelict Relay KSO-R4 telemetry', check: (c) => c.milestones.has('relay') },
      { id: 't_dock', label: 'Dock aboard the Shearwater Flight Deck', check: (c) => c.milestones.has('dock') },
    ],
  },
  {
    id: 'ch4',
    num: 4,
    title: 'Heart of the Shearwater',
    subtitle: 'Investigate Deck 01 & Deck 02 ship systems',
    hint: 'Explore both decks: Survey Lab assay, Medbay bioscan, Crew Cabin logs, Engineering Drive Core, and the Deck 02 spacewalk.',
    tasks: [
      { id: 't_assay', label: 'Run a Harmonic Crystal Assay in Survey Lab', check: (c) => c.milestones.has('assay') },
      { id: 't_logs', label: 'Recover 2 Crew Logs aboard Deck 01', check: (c) => c.logs.size >= 2, progress: (c) => `${Math.min(2, c.logs.size)}/2` },
      { id: 't_core', label: 'Modulate the Harmonic Drive Core on Deck 02', check: (c) => c.milestones.has('overdrive') },
      { id: 't_eva', label: 'Align all 5 exterior hull sensor nodes on the Deck 02 spacewalk', check: (c) => c.milestones.has('hullSurvey') },
    ],
  },
  {
    id: 'ch5',
    num: 5,
    title: 'Choir Calibration',
    subtitle: 'Tune the 5-crystal harmonic array',
    hint: 'Open the Crystal Harmonic Synth (press H or use the Survey Lab tuner) and complete all 3 signal locks.',
    tasks: [
      { id: 't_synth', label: 'Complete the 3-stage Crystal Synth calibration (H)', check: (c) => c.synthCalibrated },
    ],
  },
  {
    id: 'ch6',
    num: 6,
    title: 'Operation Harmonic Dawn',
    subtitle: 'Ignite the orbital resonance beacon',
    hint: 'Head to the Shearwater Command Bridge and activate the Astrogation Table (E) to ignite Serath’s aurora!',
    tasks: [
      { id: 't_finale', label: 'Initiate Harmonic Dawn from the Bridge Astrogation Table', check: (c) => c.finaleCompleted },
    ],
  },
];

export function computeRank(sum, finaleCompleted) {
  const pct = sum.maxScore > 0 ? sum.score / sum.maxScore : 0;
  if (finaleCompleted && pct >= 0.9) return { title: 'GRAND HARMONIC ARCHIVIST', tier: 'S' };
  if (finaleCompleted && pct >= 0.65) return { title: 'CHIEF XENOGEOLOGIST', tier: 'A' };
  if (finaleCompleted) return { title: 'ORBITAL EXPEDITION LEAD', tier: 'A' };
  if (pct >= 0.5) return { title: 'SENIOR FIELD SURVEYOR', tier: 'B' };
  if (pct >= 0.2) return { title: 'FRONTIER SCOUT', tier: 'C' };
  return { title: 'NEW ARRIVAL', tier: 'D' };
}

export class MissionManager {
  constructor(codex, { onChapterComplete = () => {}, onFinaleReady = () => {} } = {}) {
    this.codex = codex;
    this.onChapterComplete = onChapterComplete;
    this.onFinaleReady = onFinaleReady;
    this._completedChapters = new Set();
    this._finaleReadyNotified = false;
    this._syncInitial();
  }

  _syncInitial() {
    const state = this.evaluate();
    for (const ch of state.chapters) {
      if (ch.done) this._completedChapters.add(ch.id);
    }
    this._finaleReadyNotified = state.finaleReady;
  }

  reset() {
    this._completedChapters.clear();
    this._finaleReadyNotified = false;
  }

  evaluate() {
    const c = this.codex;
    const chapters = CHAPTERS.map((ch) => {
      const tasks = ch.tasks.map((t) => ({
        id: t.id,
        label: t.label,
        done: Boolean(t.check(c)),
        progress: t.progress ? t.progress(c) : null,
      }));
      const doneCount = tasks.filter((t) => t.done).length;
      return {
        ...ch,
        tasks,
        doneCount,
        totalCount: tasks.length,
        done: doneCount === tasks.length,
      };
    });

    const completedCount = chapters.filter((ch) => ch.done).length;
    const active = chapters.find((ch) => !ch.done) || chapters[chapters.length - 1];
    // Finale unlocks once chapters 1..5 are complete (or already completed)
    const preFinaleDone = chapters.slice(0, 5).every((ch) => ch.done);
    const finaleReady = preFinaleDone && !c.finaleCompleted;
    const allDone = completedCount === chapters.length;
    const sum = c.summary();
    const rank = computeRank(sum, c.finaleCompleted);

    return {
      chapters,
      active,
      completedCount,
      totalChapters: chapters.length,
      preFinaleDone,
      finaleReady,
      allDone,
      rank,
      pct: Math.round((completedCount / chapters.length) * 100),
    };
  }

  checkProgress() {
    const state = this.evaluate();
    for (const ch of state.chapters) {
      if (ch.done && !this._completedChapters.has(ch.id)) {
        this._completedChapters.add(ch.id);
        this.onChapterComplete(ch, state);
      }
    }
    if (state.finaleReady && !this._finaleReadyNotified) {
      this._finaleReadyNotified = true;
      this.onFinaleReady(state);
    }
    return state;
  }
}
