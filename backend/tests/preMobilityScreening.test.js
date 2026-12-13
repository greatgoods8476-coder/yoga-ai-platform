const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, call, uniqueEmail } = require('./util');
const { signupAndOnboard } = require('./fixtures');
const { SCREENING_QUESTIONS, VALID_TYPES } = require('../src/data/preMobilityScreening');
const { buildPoseMetricsBlock, buildAthleteContextBlock } = require('../src/services/mobilityAssessment');
const pool = require('../src/db/pool');

after(() => pool.end());

test('every screening question is well-formed and maps to something the system can actually use', () => {
  const keys = new Set();
  for (const q of SCREENING_QUESTIONS) {
    assert.ok(!keys.has(q.key), `duplicate question key: ${q.key}`);
    keys.add(q.key);
    assert.ok(VALID_TYPES.has(q.type), `${q.key} has an unrecognized type: ${q.type}`);
    assert.ok(q.prompt && q.prompt.length > 10, `${q.key} missing a real prompt`);
    assert.ok(q.mapsTo && q.mapsTo.length > 20, `${q.key} missing a mapsTo explaining its downstream use`);
    if (q.type === 'multi_select' || q.type === 'single_select') {
      assert.ok(Array.isArray(q.options) && q.options.length >= 2, `${q.key} needs at least 2 options`);
    }
    if (q.type === 'scale_group') {
      assert.ok(Array.isArray(q.groups) && q.groups.length >= 1, `${q.key} needs at least one group`);
      assert.ok(typeof q.min === 'number' && typeof q.max === 'number' && q.max > q.min, `${q.key} needs a valid min/max`);
    }
  }
  // No question asks the athlete to self-diagnose pelvic tilt or posture directly -- that's the
  // mobility test's job (see docs/INJURY_PREVENTION_RESEARCH.md's posture-assessment-validity finding).
  assert.ok(!SCREENING_QUESTIONS.some((q) => /pelvic tilt|your posture/i.test(q.prompt)));
});

test('GET /mobility/screening-questions returns the question set', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());
  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('screenq'), 'password123');
  const res = await call(server.baseUrl, 'GET', '/mobility/screening-questions', { token: athlete.token });
  assert.equal(res.status, 200);
  assert.equal(res.body.questions.length, SCREENING_QUESTIONS.length);
});

test('POST /mobility/screening stores a valid submission and GET /latest returns it', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());
  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('screensubmit'), 'password123');

  const answers = {
    recent_injuries: ['ankle_sprain'],
    recent_injury_detail: 'Rolled my right ankle playing pickup basketball about 3 months ago, feels about 90% back.',
    current_pain: { feet_ankles: 2, knees: 0, hips_groin: 0, low_back: 0 },
    functional_instability: 'yes_ankle',
    pushoff_foot_feel: 'outside_edge_of_foot',
    knee_valgus_selfreport: 'sometimes',
    training_load_trend: 'increased_a_lot',
  };
  const post = await call(server.baseUrl, 'POST', '/mobility/screening', { token: athlete.token, body: { answers } });
  assert.equal(post.status, 201);
  assert.deepEqual(post.body.screening.answers, answers);

  const latest = await call(server.baseUrl, 'GET', '/mobility/screening/latest', { token: athlete.token });
  assert.equal(latest.status, 200);
  assert.deepEqual(latest.body.screening.answers, answers);
});

test('POST /mobility/screening rejects an unrecognized question key and an invalid option', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());
  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('screenbad'), 'password123');

  const badKey = await call(server.baseUrl, 'POST', '/mobility/screening', {
    token: athlete.token, body: { answers: { not_a_real_question: 'x' } },
  });
  assert.equal(badKey.status, 400);

  const badOption = await call(server.baseUrl, 'POST', '/mobility/screening', {
    token: athlete.token, body: { answers: { functional_instability: 'yes_elbow' } },
  });
  assert.equal(badOption.status, 400);

  const badScale = await call(server.baseUrl, 'POST', '/mobility/screening', {
    token: athlete.token, body: { answers: { current_pain: { feet_ankles: 9 } } },
  });
  assert.equal(badScale.status, 400);
});

test('screening answers that signal something flow into the assessment prompt, boring answers stay silent', () => {
  const block = buildAthleteContextBlock({
    sport: 'basketball',
    screening: {
      recent_injuries: ['ankle_sprain'],
      current_pain: { feet_ankles: 3, knees: 0 },
      functional_instability: 'yes_knee',
      knee_valgus_selfreport: 'often',
      training_load_trend: 'increased_a_lot',
      foot_shape_history: ['none_of_these'], // boring -- should NOT appear
      patellar_pain_history: 'no', // boring -- should NOT appear
      foot_turnout_selfreport: 'often',
      hamstring_history: ['history_of_strain'],
    },
  });
  assert.match(block, /ankle sprain/);
  assert.match(block, /feet ankles=3\/5/);
  assert.match(block, /giving way.*knee/);
  assert.match(block, /knees often cave inward/);
  assert.match(block, /Training load has increased a lot/);
  assert.match(block, /feet turn outward.*often/);
  assert.match(block, /Hamstring:.*history of strain/);
  assert.doesNotMatch(block, /none_of_these/);
  assert.doesNotMatch(block, /patellar/i);
});

test('foot_turnout and hamstring_history stay silent on boring answers', () => {
  const block = buildAthleteContextBlock({
    screening: { foot_turnout_selfreport: 'never', hamstring_history: ['none_of_these'] },
  });
  assert.equal(block, '');
});

test('an empty/absent screening contributes nothing and does not crash the context block', () => {
  assert.equal(buildAthleteContextBlock({ screening: null }), '');
  assert.equal(buildAthleteContextBlock({ screening: {} }), '');
});

test('a screening with no corresponding photos still produces a null (not throwing) pose-metrics block', async () => {
  // Sanity check that the screening feature and the pose-estimation feature compose without
  // interference -- buildPoseMetricsBlock only ever looks at photos, athleteContext.screening is
  // a wholly separate path into buildAthleteContextBlock, not something it needs to know about.
  const result = await buildPoseMetricsBlock([]);
  assert.equal(result, null);
});
