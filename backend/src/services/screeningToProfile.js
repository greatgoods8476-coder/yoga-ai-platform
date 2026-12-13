// Pure mapping from a pre-mobility-screening submission to profile updates that directly affect
// routine/plan generation -- deliberately NOT routed through the vision-LLM mobility assessment.
// That path already picks up screening context (buildScreeningLines in mobilityAssessment.js),
// but it only reaches the plan if the vision call actually succeeds (a live ANTHROPIC_API_KEY,
// which this sandbox doesn't have, and any environment's key can be unset/rate-limited/down).
// Safety-relevant self-report shouldn't wait on that: a reported foot/ankle pain level or a
// reported instability should affect pose selection the moment it's submitted, the same way
// joint_pain and mobility_flags already do for every other signal in this app -- see
// routineGenerator.isSafeForProfile and scorePose's tagMatches(profile.mobility_flags).
//
// Once a real mobility test does run (vision available), its own `mobility_flags` write directly
// replaces whatever this wrote -- this is a same-day fallback for the common case where it can't
// run yet, not a competing source of truth.
const JOINT_PAIN_MAP = {
  feet_ankles: 'ankle', // routineGenerator.JOINT_PAIN_TAGS must include 'ankle' for this to do anything -- see that file.
  knees: 'knee',
  hips_groin: 'hip',
  low_back: 'back',
};

// The full set of flags this function can EVER produce. Exported so the caller can do a correct
// replace-within-subset merge (see routes/mobility.js) instead of a pure union -- a screening is a
// fresh "what's true right now" read (see preMobilityScreening.js), so if an athlete's answers
// stop signaling an issue this submission (resolved, or a correction of a prior answer), the
// flag this derived needs to actually go away, not persist forever. A pure union could never do
// that; only ever knowing the full controllable set lets the caller safely drop exactly what
// this derivation no longer supports while leaving anything a real mobility test flagged (which
// can include tags outside this set entirely, e.g. 'core'/'twist'/'spine_mobility') untouched.
const SCREENING_CONTROLLABLE_FLAGS = ['balance', 'strength', 'ankle_mobility', 'hip_opener', 'hamstring'];

function deriveProfileUpdatesFromScreening(answers) {
  const jointPainUpdates = {};
  const pain = (answers && answers.current_pain) || {};
  for (const [screeningKey, jointPainKey] of Object.entries(JOINT_PAIN_MAP)) {
    if (typeof pain[screeningKey] === 'number') jointPainUpdates[jointPainKey] = pain[screeningKey];
  }

  const flags = new Set();
  if (answers) {
    if (answers.functional_instability && answers.functional_instability !== 'no') {
      flags.add('balance');
      flags.add('strength');
    }
    if (['sometimes', 'often'].includes(answers.knee_valgus_selfreport)) {
      flags.add('strength');
      flags.add('balance');
    }
    if (answers.pushoff_foot_feel === 'outside_edge_of_foot') flags.add('ankle_mobility');
    const footHistory = (answers.foot_shape_history || []).filter((v, i, arr) => arr.indexOf(v) === i);
    if (footHistory.includes('flat_feet') || footHistory.includes('feet_roll_inward_overpronation')) flags.add('ankle_mobility');
    if (['often', 'sometimes'].includes(answers.hip_flexor_tightness_selfreport)) flags.add('hip_opener');
    // Duck-feet is treated as a hip signal, not an ankle one -- matching BIOMECHANICS_CHECKLIST's
    // own reasoning (usually tight hip external rotators / weak hip internal rotators).
    if (['sometimes', 'often'].includes(answers.foot_turnout_selfreport)) {
      flags.add('hip_opener');
      flags.add('strength');
    }
    const hamstringHistory = (answers.hamstring_history || []).filter((v, i, arr) => arr.indexOf(v) === i);
    if (hamstringHistory.includes('history_of_strain') || hamstringHistory.includes('feels_tight_when_sprinting')) flags.add('hamstring');
  }

  // The FULL recomputed set this submission supports, not a delta to add -- see
  // SCREENING_CONTROLLABLE_FLAGS above for why that distinction matters.
  return { jointPainUpdates, mobilityFlags: [...flags] };
}

module.exports = { deriveProfileUpdatesFromScreening, SCREENING_CONTROLLABLE_FLAGS };
