// What each pose-estimation marker/metric actually means, where it's valid from, and what a
// reasonable reference range looks like -- grounded in the research in
// docs/INJURY_PREVENTION_RESEARCH.md and docs/AI_VIDEO_BIOMECHANICS_RESEARCH.md, not invented.
//
// Three honesty rules this file follows throughout, because getting these wrong would be worse
// than not having numbers at all:
//   1. A metric computed from the wrong camera angle for it (e.g. a frontal-plane metric from a
//      side-on clip) measures the wrong thing even though the number looks equally precise --
//      every metric here states which camera angle it needs.
//   2. Where real research gives an approximate reference range, it's cited with its real
//      source and caveated as approximate -- most of this research used different measurement
//      conventions (e.g. "flexion angle from full extension" vs. this app's "interior joint
//      angle"), so published numbers are translated, not pasted in.
//   3. Where no validated absolute threshold exists (frontal-plane 2D knee valgus is the clearest
//      case -- see AI_VIDEO_BIOMECHANICS_RESEARCH.md), this file says so plainly and scopes the
//      metric to relative use only (left/right asymmetry, change over time for the same athlete)
//      instead of inventing a number that would look authoritative but isn't.

// pose_biomechanics.py's 17 tracked MediaPipe landmarks, in plain terms.
const LANDMARKS = {
  nose: 'Tip of the nose. Used only for general body orientation, not a biomechanics marker itself.',
  left_shoulder: 'Top of the left shoulder joint. Anchors trunk-lean and shoulder-level-tilt metrics.',
  right_shoulder: 'Top of the right shoulder joint. Same role as left_shoulder, mirrored.',
  left_elbow: 'Left elbow joint. Not used by any current metric (shoulder mobility was removed from this project\'s scope).',
  right_elbow: 'Right elbow joint. Same as left_elbow.',
  left_wrist: 'Left wrist. Not used by any current metric.',
  right_wrist: 'Right wrist. Not used by any current metric.',
  left_hip: 'Center of the left hip joint. Anchors hip_angle, trunk-lean, hip-level-tilt, and stance-width metrics.',
  right_hip: 'Center of the right hip joint. Same role as left_hip, mirrored.',
  left_knee: 'Center of the left knee joint. Anchors knee_angle and knee_valgus_proxy.',
  right_knee: 'Center of the right knee joint. Same role as left_knee, mirrored.',
  left_ankle: 'Center of the left ankle joint. Anchors knee_angle, ankle_angle, and stance-width metrics.',
  right_ankle: 'Center of the right ankle joint. Same role as left_ankle, mirrored.',
  left_heel: 'Back of the left heel. Not used by any current metric (reserved for a future push-off/heel-lift metric).',
  right_heel: 'Back of the right heel. Same as left_heel.',
  left_foot_index: 'Base of the left big toe (the first metatarsophalangeal joint area). Anchors ankle_angle.',
  right_foot_index: 'Base of the right big toe. Same role as left_foot_index, mirrored.',
};

// Which camera angle each computed metric actually requires to mean what it claims to mean.
// 'sagittal' = side-on camera (the movement's cameraSetup says "from the side").
// 'frontal' = front-facing camera (the movement's c(default) cameraSetup, full body facing camera).
const METRICS = {
  knee_angle_deg: {
    requiresView: 'sagittal',
    meaning: 'Interior angle at the knee (hip-knee-ankle). 180 deg = leg fully straight; smaller = more '
      + 'bent/flexed. This is the clearest, best-validated of these metrics -- sagittal-plane flexion '
      + 'angles are the category the AI_VIDEO_BIOMECHANICS_RESEARCH.md research found reasonably well '
      + 'validated against marker-based motion capture.',
    reference: 'A case-control study of adolescent basketball players (see '
      + 'INJURY_PREVENTION_RESEARCH.md\'s jump-landing section) found uninjured players landed with '
      + 'deeper knee bend than previously-injured players: roughly 66 deg of flexion-from-straight '
      + '(this app\'s convention: ~114 deg interior angle) vs. roughly 57 deg of flexion-from-straight '
      + '(~123 deg interior angle) in the injured group. Translated loosely to this app\'s convention: '
      + 'an interior knee angle noticeably above ~123 deg during a loaded landing/deceleration moment is '
      + 'closer to the shallower, higher-risk pattern in that one study -- a directional flag worth a '
      + 'closer look, not a hard clinical cutoff from a single small study.',
  },
  hip_angle_deg: {
    requiresView: 'sagittal',
    meaning: 'Interior angle at the hip (shoulder-hip-knee). 180 deg = standing fully upright/extended; '
      + 'smaller = more forward hip flexion (as in a lunge or forward hinge).',
    reference: 'No specific published numeric threshold translated here yet -- used descriptively '
      + '(deeper lunge = smaller angle = more hip flexor length demonstrated) and for left/right '
      + 'symmetry, not against an absolute cutoff.',
  },
  ankle_angle_deg: {
    requiresView: 'sagittal',
    meaning: 'A 3-point proxy (knee-ankle-foot-index), NOT true clinical ankle dorsiflexion (which is '
      + 'properly measured as the angle between the tibia and the floor). This proxy moves in the same '
      + 'direction as real dorsiflexion/plantarflexion changes but is not calibrated to the same scale.',
    reference: 'Do not compare this number against published dorsiflexion degree thresholds (e.g. the '
      + '"60-90 deg at push-off" figures in INJURY_PREVENTION_RESEARCH.md) -- those used a different '
      + 'measurement convention. Valid uses: comparing the same athlete\'s own left vs. right side, or '
      + 'the same athlete\'s own value across repeat tests over time.',
  },
  knee_valgus_proxy_pct: {
    requiresView: 'frontal',
    meaning: 'Signed perpendicular deviation of the knee from the straight hip-ankle line, as a percent '
      + 'of leg length. Positive = knee drifting toward the body\'s midline (the valgus direction); '
      + 'negative = drifting outward (varus direction). A 2D projection of a 3D event -- it cannot see '
      + 'depth, so it is blind to any inward/outward knee motion that happens toward/away from the camera.',
    reference: 'AI_VIDEO_BIOMECHANICS_RESEARCH.md found NO published study validating single-camera 2D '
      + 'knee valgus measurement against a true 3D motion-capture gold standard -- this is explicitly the '
      + 'weakest-validated metric in this whole set. Do not treat any specific number here as a clinical '
      + 'valgus angle. Valid use: a relative, same-athlete signal -- a left/right asymmetry, or a change '
      + 'between this test and the athlete\'s previous one -- not an absolute "this many percent is unsafe" '
      + 'cutoff, because no such cutoff has been validated for this measurement method.',
  },
  trunk_lean_from_vertical_deg: {
    requiresView: 'either (meaning depends on which)',
    meaning: 'Angle of the shoulder-midpoint-to-hip-midpoint line from vertical. From a SIDE camera this '
      + 'is sagittal (forward/backward) lean; from a FRONT camera this is lateral (side-to-side) lean. '
      + 'These mean different, and research-wise opposite-signed, things -- the research found MORE '
      + 'forward trunk flexion on landing can reduce patellar tendon load (not automatically a fault), '
      + 'while excessive LATERAL trunk lean during a cut is linked to higher knee loading (a real risk '
      + 'signal). Never interpret this number without knowing which camera angle produced it.',
    reference: 'No single numeric threshold given deliberately -- the sign of the finding depends on '
      + 'camera angle, as explained above.',
  },
  shoulder_level_tilt_deg: {
    requiresView: 'frontal',
    meaning: 'Angle of the shoulder-to-shoulder line from horizontal (0 = level). A lateral asymmetry/'
      + 'hiking signal, folded to 0-90 deg (direction not reported, only magnitude).',
    reference: 'No published absolute threshold translated here -- used for left/right symmetry only.',
  },
  hip_level_tilt_deg: {
    requiresView: 'frontal',
    meaning: 'Angle of the hip-to-hip line from horizontal (0 = level). A pelvic hike/drop asymmetry '
      + 'signal (e.g. the Trendelenburg-type sign already named in BIOMECHANICS_CHECKLIST during '
      + 'single-leg balance).',
    reference: 'No published absolute threshold translated here -- used for left/right symmetry only.',
  },
  stance_width_to_hip_width_ratio: {
    requiresView: 'frontal',
    meaning: 'Ankle-to-ankle distance divided by hip-to-hip distance. Roughly 1.0 is a stance about as '
      + 'wide as the hips; larger numbers are a wider stance.',
    reference: 'No published absolute threshold translated here -- a wide habitual stance is named '
      + 'qualitatively in BIOMECHANICS_CHECKLIST ("duck feet") rather than against a specific ratio '
      + 'cutoff, since no such cutoff has been validated.',
  },
  postural_sway_proxy_pct: {
    requiresView: 'either',
    meaning: 'How far the hip-center position drifted from its own average position across every frame '
      + 'captured for this clip, as a percent of hip width -- the actual "shake"/wobble signal: a higher '
      + 'number means more postural correction/instability during the hold, near 0 means a rock-steady '
      + 'stance. A FRONT clip catches side-to-side sway; a SIDE clip catches forward-backward sway -- each '
      + 'is blind to the other axis, so the two aren\'t directly comparable and a movement with both a '
      + 'front and side clip can genuinely show a different sway reading from each. This needs several '
      + 'frames spread across the clip to mean anything -- it is only computed when at least 4 usable '
      + 'frames are available for that specific (movement, angle) clip, and withheld entirely otherwise, '
      + 'since 1-2 points can only show total displacement, not real wobble.',
    reference: 'No published study validates this 2D hip-center-drift proxy against the real clinical '
      + 'gold standard for postural sway (force-plate center-of-pressure measurement) -- read it exactly '
      + 'like knee_valgus_proxy_pct: a relative, same-athlete signal (left vs. right single-leg balance, '
      + 'or a change from this athlete\'s own previous test), never an absolute wobble score.',
  },
};

// Movements now each record from whichever camera angles actually apply (mirrors the `angles`
// array in mobilityAssessment.js's MOBILITY_TEST_POSES) rather than one fixed angle per movement
// -- so which metrics are geometrically valid depends on the angle a given clip was actually shot
// from, not on which movement it is.
const ANGLE_TO_VIEW = { front: 'frontal', side: 'sagittal' };

// Returns only the metrics that are geometrically valid for the given camera angle (plus any
// 'either' metric, always included since its meaning is just conditioned on the angle). An
// 'overhead' (self-held, top-down) clip returns no metrics at all: every formula in METRICS
// assumes a front or side projection, and a top-down view needs genuinely different geometry
// (e.g. true transverse-plane knee-to-toe alignment) that this project hasn't built yet -- named
// honestly as a gap rather than silently computing a number from the wrong projection. The
// overhead clip still reaches the vision model directly, which can judge knee path/toe alignment
// visually even without a numeric metric backing it.
function validMetricsForAngle(angle) {
  const view = ANGLE_TO_VIEW[angle];
  if (!view) return [];
  return Object.keys(METRICS).filter((key) => {
    const req = METRICS[key].requiresView;
    return req === view || req.startsWith('either');
  });
}

module.exports = { LANDMARKS, METRICS, validMetricsForAngle };
