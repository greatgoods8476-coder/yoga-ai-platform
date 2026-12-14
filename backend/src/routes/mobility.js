const express = require('express');
const pool = require('../db/pool');
const { requireAuth } = require('../middleware/auth');
const { assessMobility, MOBILITY_TEST_POSES, anglesForPose } = require('../services/mobilityAssessment');
const { stepLevel, levelInfo, decideLevelChange } = require('../services/levelAssessment');
const { recordMobilityScores } = require('../services/progressMetrics');
const { SCREENING_QUESTIONS } = require('../data/preMobilityScreening');
const { deriveProfileUpdatesFromScreening, SCREENING_CONTROLLABLE_FLAGS } = require('../services/screeningToProfile');

const router = express.Router();
router.use(requireAuth);

const MAX_PHOTO_BASE64_CHARS = 4 * 1024 * 1024; // ~3MB of actual image data, generous but bounded
const VALID_POSE_KEYS = new Set(MOBILITY_TEST_POSES.map((p) => p.key));
// Which camera angles are actually valid for a given movement (e.g. movement_quality is
// front-only; knee_squat also allows the self-held overhead angle) -- mirrors each pose's
// `angles` array in mobilityAssessment.js rather than duplicating it by hand.
const VALID_ANGLES_BY_POSE_KEY = Object.fromEntries(MOBILITY_TEST_POSES.map((p) => [p.key, new Set(anglesForPose(p.key))]));
const VALID_MEDIA_TYPES = new Set(['image/jpeg', 'image/png']);
const MAX_FREE_RESPONSE_CHARS = 2000;
const SCREENING_QUESTIONS_BY_KEY = Object.fromEntries(SCREENING_QUESTIONS.map((q) => [q.key, q]));

function validateScreeningAnswer(question, value) {
  if (question.type === 'multi_select') {
    if (!Array.isArray(value) || !value.every((v) => question.options.includes(v))) return `${question.key} must be an array of: ${question.options.join(', ')}`;
  } else if (question.type === 'single_select') {
    if (!question.options.includes(value)) return `${question.key} must be one of: ${question.options.join(', ')}`;
  } else if (question.type === 'scale_group') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return `${question.key} must be an object keyed by: ${question.groups.join(', ')}`;
    for (const [k, v] of Object.entries(value)) {
      if (!question.groups.includes(k)) return `${question.key}.${k} is not a recognized area`;
      if (typeof v !== 'number' || !Number.isFinite(v) || v < question.min || v > question.max) {
        return `${question.key}.${k} must be a number between ${question.min} and ${question.max}`;
      }
    }
  } else if (question.type === 'free_response') {
    if (typeof value !== 'string' || value.length > MAX_FREE_RESPONSE_CHARS) return `${question.key} must be text under ${MAX_FREE_RESPONSE_CHARS} characters`;
  }
  return null;
}

router.get('/test-poses', (req, res) => {
  res.json({ poses: MOBILITY_TEST_POSES });
});

// `mapsTo` is internal documentation (why this question exists, what it feeds downstream) for
// developers reading preMobilityScreening.js -- not something a client needs or should see over
// the wire, so it's stripped here rather than served as-is.
const CLIENT_SCREENING_QUESTIONS = SCREENING_QUESTIONS.map(({ mapsTo, ...clientFields }) => clientFields);

router.get('/screening-questions', (req, res) => {
  res.json({ questions: CLIENT_SCREENING_QUESTIONS });
});

// Cleans up input shape without changing its meaning, before validation/storage: a free-response
// answer that's whitespace-only becomes an empty string (so the "is this worth a prompt line"
// truthy checks downstream in buildScreeningLines treat it as genuinely absent, not a blank line);
// a multi_select with an accidental duplicate (a flaky double-tap client-side, say) gets deduped.
// Unknown keys pass through untouched so the validation loop below still rejects them correctly.
function normalizeScreeningAnswers(answers) {
  const normalized = {};
  for (const [key, value] of Object.entries(answers)) {
    const question = SCREENING_QUESTIONS_BY_KEY[key];
    if (question?.type === 'free_response' && typeof value === 'string') normalized[key] = value.trim();
    else if (question?.type === 'multi_select' && Array.isArray(value)) normalized[key] = [...new Set(value)];
    else normalized[key] = value;
  }
  return normalized;
}

router.post('/screening', async (req, res) => {
  const { answers: rawAnswers } = req.body || {};
  if (!rawAnswers || typeof rawAnswers !== 'object' || Array.isArray(rawAnswers)) return res.status(400).json({ error: 'answers object is required' });
  const answers = normalizeScreeningAnswers(rawAnswers);

  for (const [key, value] of Object.entries(answers)) {
    const question = SCREENING_QUESTIONS_BY_KEY[key];
    if (!question) return res.status(400).json({ error: `unrecognized screening question: ${key}` });
    const problem = validateScreeningAnswer(question, value);
    if (problem) return res.status(400).json({ error: problem });
  }

  const { rows } = await pool.query(
    'INSERT INTO pre_mobility_screenings (user_id, answers) VALUES ($1, $2) RETURNING id, answers, created_at',
    [req.userId, JSON.stringify(answers)]
  );

  // Applied directly to user_profiles here, not only passed into the mobility test's prompt --
  // see screeningToProfile.js for why this can't wait on the vision-LLM assessment succeeding.
  // Always runs (even on an all-boring/empty submission): a screening is a fresh "what's true
  // right now" read, so a prior submission's flagged issue that no longer shows up in THIS one
  // (resolved, or a correction) must actually clear, not persist forever as a stale flag.
  const { jointPainUpdates, mobilityFlags } = deriveProfileUpdatesFromScreening(answers);
  const { rows: profileRows } = await pool.query(
    'SELECT joint_pain, mobility_flags FROM user_profiles WHERE user_id = $1',
    [req.userId]
  );
  if (profileRows[0]) {
    const mergedJointPain = { ...(profileRows[0].joint_pain || {}), ...jointPainUpdates };
    // Replace only the subset of flags this screening can ever control; anything a real mobility
    // test flagged outside that subset (e.g. 'hamstring', 'core') is left exactly as it was.
    const otherFlags = (profileRows[0].mobility_flags || []).filter((f) => !SCREENING_CONTROLLABLE_FLAGS.includes(f));
    const mergedFlags = [...new Set([...otherFlags, ...mobilityFlags])];
    await pool.query(
      'UPDATE user_profiles SET joint_pain = $1, mobility_flags = $2, updated_at = now() WHERE user_id = $3',
      [JSON.stringify(mergedJointPain), mergedFlags, req.userId]
    );
  }

  res.status(201).json({ screening: rows[0] });
});

router.get('/screening/latest', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT id, answers, created_at FROM pre_mobility_screenings WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
    [req.userId]
  );
  res.json({ screening: rows[0] || null });
});

// Shared by `photos` (sent to the vision LLM + pose estimation) and the optional `poseOnlyFrames`
// (pose estimation only, never the vision LLM -- see assessMobility/buildPoseMetricsBlock) since
// both are the same shape and need the same checks.
function photoValidationError(p) {
  if (!p || !VALID_POSE_KEYS.has(p.poseKey)) return `invalid poseKey: ${p && p.poseKey}`;
  if (!VALID_ANGLES_BY_POSE_KEY[p.poseKey].has(p.angle)) {
    return `invalid angle for ${p.poseKey}: ${p.angle} (must be one of: ${[...VALID_ANGLES_BY_POSE_KEY[p.poseKey]].join(', ')})`;
  }
  if (!p.data || typeof p.data !== 'string') return 'each photo needs base64 data';
  if (p.data.length > MAX_PHOTO_BASE64_CHARS) return 'PHOTO_TOO_LARGE';
  if (!VALID_MEDIA_TYPES.has(p.mediaType)) return 'mediaType must be image/jpeg or image/png';
  return null;
}

router.post('/tests', async (req, res) => {
  const { photos, poseOnlyFrames: rawPoseOnlyFrames } = req.body || {};
  if (!Array.isArray(photos) || photos.length === 0) return res.status(400).json({ error: 'photos array is required' });
  // Optional: extra frames that only feed numeric pose estimation (e.g. for postural_sway_proxy_pct,
  // which needs several frames spread across a clip) -- never sent to the vision LLM, so there's no
  // vision-API cost to accepting more of these than `photos`.
  const poseOnlyFrames = Array.isArray(rawPoseOnlyFrames) ? rawPoseOnlyFrames : [];

  for (const p of [...photos, ...poseOnlyFrames]) {
    const problem = photoValidationError(p);
    if (problem === 'PHOTO_TOO_LARGE') return res.status(413).json({ error: 'photo too large' });
    if (problem) return res.status(400).json({ error: problem });
  }

  const { rows: profileRows } = await pool.query(
    `SELECT yoga_level, sport, athletic_position, season_phase, primary_athletic_goal,
            past_injuries, current_injuries, joint_pain, current_flexibility, current_mobility
     FROM user_profiles WHERE user_id = $1`,
    [req.userId]
  );
  if (profileRows.length === 0) return res.status(404).json({ error: 'profile not found' });
  const profile = profileRows[0];

  const { rows: priorRows } = await pool.query(
    'SELECT assessment, flagged_limitations FROM mobility_tests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
    [req.userId]
  );
  const previousTest = priorRows[0]
    ? { assessment: priorRows[0].assessment, flaggedLimitations: priorRows[0].flagged_limitations || [] }
    : null;

  const { rows: screeningRows } = await pool.query(
    'SELECT answers FROM pre_mobility_screenings WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
    [req.userId]
  );

  const athleteContext = {
    sport: profile.sport,
    athleticPosition: profile.athletic_position,
    seasonPhase: profile.season_phase,
    primaryAthleticGoal: profile.primary_athletic_goal,
    pastInjuries: profile.past_injuries,
    currentInjuries: profile.current_injuries,
    jointPain: profile.joint_pain,
    currentFlexibility: profile.current_flexibility,
    currentMobility: profile.current_mobility,
    screening: screeningRows[0]?.answers || null,
  };

  const result = await assessMobility(photos, previousTest, athleteContext, poseOnlyFrames);
  if (result.unavailable) return res.status(409).json({ error: 'AI mobility assessment is not configured on this server' });
  if (!result.assessment) return res.status(502).json({ error: 'could not generate an assessment, please try again' });

  let levelChange = null;
  let newYogaLevel = profile.yoga_level;
  if (previousTest && result.trend) {
    levelChange = decideLevelChange(result.trend, previousTest.flaggedLimitations.length, result.flaggedLimitations.length);
    if (levelChange) newYogaLevel = stepLevel(profile.yoga_level, levelChange);
  }

  const { rows } = await pool.query(
    `INSERT INTO mobility_tests (user_id, photos, assessment, flagged_limitations, progress_note, trend, level_change, scores, potential)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, assessment, flagged_limitations, progress_note, trend, level_change, scores, potential, created_at`,
    [
      req.userId,
      JSON.stringify([
        ...photos.map((p) => ({ poseKey: p.poseKey, angle: p.angle, mediaType: p.mediaType, role: 'vision' })),
        ...poseOnlyFrames.map((p) => ({ poseKey: p.poseKey, angle: p.angle, mediaType: p.mediaType, role: 'pose_only' })),
      ]),
      result.assessment, result.flaggedLimitations, result.progressNote, result.trend, levelChange,
      result.scores ? JSON.stringify(result.scores) : null, result.potential,
    ]
  );

  await pool.query(
    'UPDATE user_profiles SET mobility_flags = $1, yoga_level = $2, updated_at = now() WHERE user_id = $3',
    [result.flaggedLimitations, newYogaLevel, req.userId]
  );

  if (result.scores) await recordMobilityScores({ userId: req.userId, scores: result.scores });

  res.status(201).json({ test: rows[0], yogaLevel: levelInfo(newYogaLevel) });
});

router.get('/tests', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT id, assessment, flagged_limitations, progress_note, trend, level_change, scores, potential, created_at FROM mobility_tests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 12',
    [req.userId]
  );
  res.json({ tests: rows });
});

router.get('/tests/latest', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT id, assessment, flagged_limitations, progress_note, trend, level_change, scores, potential, created_at FROM mobility_tests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
    [req.userId]
  );
  res.json({ test: rows[0] || null });
});

module.exports = router;
