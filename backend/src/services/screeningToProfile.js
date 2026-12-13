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
    const footHistory = answers.foot_shape_history || [];
    if (footHistory.includes('flat_feet') || footHistory.includes('feet_roll_inward_overpronation')) flags.add('ankle_mobility');
    if (['often', 'sometimes'].includes(answers.hip_flexor_tightness_selfreport)) flags.add('hip_opener');
  }

  return { jointPainUpdates, mobilityFlagsToAdd: [...flags] };
}

module.exports = { deriveProfileUpdatesFromScreening };
