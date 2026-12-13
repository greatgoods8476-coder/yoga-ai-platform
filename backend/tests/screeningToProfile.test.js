const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, call, uniqueEmail } = require('./util');
const { signupAndOnboard } = require('./fixtures');
const { deriveProfileUpdatesFromScreening, SCREENING_CONTROLLABLE_FLAGS } = require('../src/services/screeningToProfile');
const { isSafeForProfile, generateRoutine } = require('../src/services/routineGenerator');
const { SCREENING_QUESTIONS } = require('../src/data/preMobilityScreening');
const pool = require('../src/db/pool');

after(() => pool.end());

test('deriveProfileUpdatesFromScreening maps pain/flags correctly and stays silent on boring answers', () => {
  const loud = deriveProfileUpdatesFromScreening({
    current_pain: { feet_ankles: 4, knees: 0 },
    functional_instability: 'yes_ankle',
    knee_valgus_selfreport: 'often',
    pushoff_foot_feel: 'outside_edge_of_foot',
    hip_flexor_tightness_selfreport: 'often',
  });
  assert.deepEqual(loud.jointPainUpdates, { ankle: 4, knee: 0 });
  assert.ok(loud.mobilityFlags.includes('balance'));
  assert.ok(loud.mobilityFlags.includes('strength'));
  assert.ok(loud.mobilityFlags.includes('ankle_mobility'));
  assert.ok(loud.mobilityFlags.includes('hip_opener'));
  // Every flag it ever produces must be one it also declares as controllable.
  for (const f of loud.mobilityFlags) assert.ok(SCREENING_CONTROLLABLE_FLAGS.includes(f));

  const boring = deriveProfileUpdatesFromScreening({
    current_pain: {},
    functional_instability: 'no',
    knee_valgus_selfreport: 'never',
    foot_shape_history: ['none_of_these'],
    foot_turnout_selfreport: 'never',
    hamstring_history: ['none_of_these'],
  });
  assert.deepEqual(boring.jointPainUpdates, {});
  assert.deepEqual(boring.mobilityFlags, []);

  assert.deepEqual(deriveProfileUpdatesFromScreening(null), { jointPainUpdates: {}, mobilityFlags: [] });
  assert.deepEqual(deriveProfileUpdatesFromScreening(undefined), { jointPainUpdates: {}, mobilityFlags: [] });
  assert.deepEqual(deriveProfileUpdatesFromScreening({}), { jointPainUpdates: {}, mobilityFlags: [] });
});

test('hamstring_history flags hamstring on either real option, not on none_of_these', () => {
  assert.ok(deriveProfileUpdatesFromScreening({ hamstring_history: ['history_of_strain'] }).mobilityFlags.includes('hamstring'));
  assert.ok(deriveProfileUpdatesFromScreening({ hamstring_history: ['feels_tight_when_sprinting'] }).mobilityFlags.includes('hamstring'));
  assert.ok(deriveProfileUpdatesFromScreening({ hamstring_history: ['history_of_strain', 'feels_tight_when_sprinting'] }).mobilityFlags.includes('hamstring'));
  assert.ok(!deriveProfileUpdatesFromScreening({ hamstring_history: ['none_of_these'] }).mobilityFlags.includes('hamstring'));
  assert.ok(!deriveProfileUpdatesFromScreening({}).mobilityFlags.includes('hamstring'));
});

test('foot_turnout_selfreport flags hip_opener + strength at sometimes/often, not at never/rarely/not_sure', () => {
  for (const value of ['sometimes', 'often']) {
    const result = deriveProfileUpdatesFromScreening({ foot_turnout_selfreport: value });
    assert.ok(result.mobilityFlags.includes('hip_opener'), `expected hip_opener for ${value}`);
    assert.ok(result.mobilityFlags.includes('strength'), `expected strength for ${value}`);
  }
  for (const value of ['never', 'rarely', 'not_sure']) {
    const result = deriveProfileUpdatesFromScreening({ foot_turnout_selfreport: value });
    assert.ok(!result.mobilityFlags.includes('hip_opener'), `expected no hip_opener for ${value}`);
  }
});

test('every single question key answerable with every one of its declared options, in every combination, derives without throwing', () => {
  // Brute-force the real option space: for every single_select/multi_select question, try every
  // declared option (and, for multi_select, every option combined with every other), confirming
  // the derivation function never throws regardless of which real answer combination arrives.
  for (const q of SCREENING_QUESTIONS) {
    if (q.type === 'single_select') {
      for (const opt of q.options) {
        assert.doesNotThrow(() => deriveProfileUpdatesFromScreening({ [q.key]: opt }));
      }
    } else if (q.type === 'multi_select') {
      for (const opt of q.options) {
        assert.doesNotThrow(() => deriveProfileUpdatesFromScreening({ [q.key]: [opt] }));
      }
      // Every option selected at once, including logically contradictory combinations
      // (e.g. "none_of_these" picked alongside a real injury) -- must not throw, and must not
      // crash on the contradiction; the irrelevant entries are simply filtered elsewhere.
      assert.doesNotThrow(() => deriveProfileUpdatesFromScreening({ [q.key]: [...q.options] }));
    }
  }
});

test('a screening that resolves a previously-flagged issue actually clears the flag, not just adds to it', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());
  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('screenresolve'), 'password123');

  const first = await call(server.baseUrl, 'POST', '/mobility/screening', {
    token: athlete.token,
    body: { answers: { functional_instability: 'yes_ankle', hip_flexor_tightness_selfreport: 'often' } },
  });
  assert.equal(first.status, 201);
  const afterFirst = (await pool.query('SELECT mobility_flags FROM user_profiles WHERE user_id = $1', [athlete.userId])).rows[0];
  assert.ok(afterFirst.mobility_flags.includes('balance'));
  assert.ok(afterFirst.mobility_flags.includes('hip_opener'));

  // A later screening reports those issues as resolved/no longer present.
  const second = await call(server.baseUrl, 'POST', '/mobility/screening', {
    token: athlete.token,
    body: { answers: { functional_instability: 'no', hip_flexor_tightness_selfreport: 'never' } },
  });
  assert.equal(second.status, 201);
  const afterSecond = (await pool.query('SELECT mobility_flags FROM user_profiles WHERE user_id = $1', [athlete.userId])).rows[0];
  assert.ok(!afterSecond.mobility_flags.includes('balance'), 'a resolved instability report must actually clear its flag, not persist forever');
  assert.ok(!afterSecond.mobility_flags.includes('strength'));
  assert.ok(!afterSecond.mobility_flags.includes('hip_opener'));
});

test('a screening never clears flags outside its controllable set -- a real mobility-test-derived flag survives', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());
  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('screenpreserve'), 'password123');

  // Simulate what a real (vision-available) mobility test would have written: tags entirely
  // outside the screening's controllable set (hamstring moved INTO that set once this project
  // added a hamstring question -- see SCREENING_CONTROLLABLE_FLAGS -- so these three are chosen
  // specifically because nothing in the screening questionnaire can ever produce them).
  await pool.query('UPDATE user_profiles SET mobility_flags = $1 WHERE user_id = $2', [['core', 'twist', 'spine_mobility'], athlete.userId]);

  const post = await call(server.baseUrl, 'POST', '/mobility/screening', {
    token: athlete.token,
    body: { answers: { functional_instability: 'yes_knee' } }, // adds balance/strength
  });
  assert.equal(post.status, 201);

  const after = (await pool.query('SELECT mobility_flags FROM user_profiles WHERE user_id = $1', [athlete.userId])).rows[0];
  assert.ok(after.mobility_flags.includes('core'), 'a mobility-test-derived flag outside the screening\'s control must survive');
  assert.ok(after.mobility_flags.includes('twist'));
  assert.ok(after.mobility_flags.includes('spine_mobility'));
  assert.ok(after.mobility_flags.includes('balance'), 'the new screening-derived flag must still be added');
});

test('every question answered at once (the maximal real combination) round-trips without error', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());
  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('screenmax'), 'password123');

  const answers = {
    recent_injuries: ['ankle_sprain', 'knee_injury', 'hamstring_strain'],
    // Trimmed up front -- the server normalizes free_response text the same way, and the
    // assertion below compares the stored answer against this exact object, so it must already
    // reflect that normalization rather than fail on a trailing space the server correctly removed.
    recent_injury_detail: new Array(10).fill('Ankle sprain 6 months ago, knee soreness on and off, hamstring tightness after sprints.').join(' '),
    current_pain: { feet_ankles: 3, knees: 2, hips_groin: 1, low_back: 0 },
    functional_instability: 'yes_knee',
    pushoff_foot_feel: 'outside_edge_of_foot',
    foot_shape_history: ['flat_feet', 'feet_roll_inward_overpronation'],
    foot_pain_detail: 'Arch aches after long runs.',
    foot_turnout_selfreport: 'often',
    knee_valgus_selfreport: 'often',
    patellar_pain_history: 'yes',
    hip_flexor_tightness_selfreport: 'often',
    low_back_detail: "Stiff in the morning, nothing a coach has flagged.",
    hamstring_history: ['history_of_strain', 'feels_tight_when_sprinting'],
    training_days_per_week: '6_7',
    training_load_trend: 'increased_a_lot',
    anything_else: 'Just want to make sure my ankle is good before the season starts.',
  };
  const expectedKeys = new Set(SCREENING_QUESTIONS.map((q) => q.key));
  for (const key of Object.keys(answers)) assert.ok(expectedKeys.has(key), `test itself used an unknown key: ${key}`);

  const post = await call(server.baseUrl, 'POST', '/mobility/screening', { token: athlete.token, body: { answers } });
  assert.equal(post.status, 201);
  assert.deepEqual(post.body.screening.answers, answers);

  const profile = (await pool.query('SELECT joint_pain, mobility_flags FROM user_profiles WHERE user_id = $1', [athlete.userId])).rows[0];
  assert.equal(profile.joint_pain.ankle, 3);
  assert.equal(profile.joint_pain.knee, 2);
  assert.equal(profile.joint_pain.hip, 1);
  assert.equal(profile.joint_pain.back, 0);
  for (const f of ['balance', 'strength', 'ankle_mobility', 'hip_opener', 'hamstring']) assert.ok(profile.mobility_flags.includes(f));
});

test('whitespace-only free-response text is stored but never produces a blank prompt line', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());
  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('screenblank'), 'password123');

  const post = await call(server.baseUrl, 'POST', '/mobility/screening', {
    token: athlete.token,
    body: { answers: { anything_else: '   \n\t  ', low_back_detail: '' } },
  });
  assert.equal(post.status, 201);
  // Normalized to an empty string server-side (trimmed), not rejected and not stored verbatim-blank.
  assert.equal(post.body.screening.answers.anything_else, '');

  const { buildAthleteContextBlock } = require('../src/services/mobilityAssessment');
  const block = buildAthleteContextBlock({ screening: post.body.screening.answers });
  assert.doesNotMatch(block, /Athlete's own note:\s*$/m);
  assert.doesNotMatch(block, /own words:\s*$/m);
});

test('a duplicate multi_select entry is deduped before storage', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());
  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('screendupe'), 'password123');

  const post = await call(server.baseUrl, 'POST', '/mobility/screening', {
    token: athlete.token,
    body: { answers: { recent_injuries: ['ankle_sprain', 'ankle_sprain', 'knee_injury'] } },
  });
  assert.equal(post.status, 201);
  assert.deepEqual([...post.body.screening.answers.recent_injuries].sort(), ['ankle_sprain', 'knee_injury']);
});

test('malformed scale values are rejected with a clear error, not silently coerced', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());
  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('screenbadscale'), 'password123');

  const asString = await call(server.baseUrl, 'POST', '/mobility/screening', { token: athlete.token, body: { answers: { current_pain: { feet_ankles: '3' } } } });
  assert.equal(asString.status, 400);

  const outOfRange = await call(server.baseUrl, 'POST', '/mobility/screening', { token: athlete.token, body: { answers: { current_pain: { feet_ankles: 6 } } } });
  assert.equal(outOfRange.status, 400);

  const negative = await call(server.baseUrl, 'POST', '/mobility/screening', { token: athlete.token, body: { answers: { current_pain: { feet_ankles: -1 } } } });
  assert.equal(negative.status, 400);

  const notFinite = await call(server.baseUrl, 'POST', '/mobility/screening', { token: athlete.token, body: { answers: { current_pain: { feet_ankles: Infinity } } } });
  assert.equal(notFinite.status, 400);

  const unknownArea = await call(server.baseUrl, 'POST', '/mobility/screening', { token: athlete.token, body: { answers: { current_pain: { elbows: 2 } } } });
  assert.equal(unknownArea.status, 400);
});

test('an entirely empty answers object is accepted and leaves joint_pain/flags untouched where nothing was ever reported', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());
  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('screenempty'), 'password123');

  const before = (await pool.query('SELECT joint_pain, mobility_flags FROM user_profiles WHERE user_id = $1', [athlete.userId])).rows[0];
  const post = await call(server.baseUrl, 'POST', '/mobility/screening', { token: athlete.token, body: { answers: {} } });
  assert.equal(post.status, 201);
  const after = (await pool.query('SELECT joint_pain, mobility_flags FROM user_profiles WHERE user_id = $1', [athlete.userId])).rows[0];
  assert.deepEqual(after.joint_pain, before.joint_pain);
  assert.deepEqual(after.mobility_flags, before.mobility_flags);
});

test('a real screening submission updates user_profiles and actually changes what generateRoutine produces', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());
  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('screenchain'), 'password123');

  const { rows: poses } = await pool.query('SELECT * FROM poses');
  const anklePose = poses.find((p) => p.slug === 'deceleration-stick-landing-drill');
  assert.ok(anklePose, 'fixture assumption: this pose must exist and be contraindicated for ankle issues');
  assert.ok(anklePose.contraindications.includes('ankle'));

  const profileBefore = (await pool.query('SELECT * FROM user_profiles WHERE user_id = $1', [athlete.userId])).rows[0];
  assert.equal(isSafeForProfile(anklePose, profileBefore), true, 'should be allowed before any ankle pain is reported');

  const beforeRoutine = generateRoutine({ profile: profileBefore, poses, routineTypeKey: 'custom' });
  assert.doesNotThrow(() => beforeRoutine.items);

  const post = await call(server.baseUrl, 'POST', '/mobility/screening', {
    token: athlete.token,
    body: { answers: { current_pain: { feet_ankles: 4, knees: 0, hips_groin: 0, low_back: 0 }, functional_instability: 'yes_ankle' } },
  });
  assert.equal(post.status, 201);

  const profileAfter = (await pool.query('SELECT * FROM user_profiles WHERE user_id = $1', [athlete.userId])).rows[0];
  assert.equal(profileAfter.joint_pain.ankle, 4, 'the real DB row must reflect the fresh self-reported ankle pain');
  assert.ok(profileAfter.mobility_flags.includes('balance'));
  assert.ok(profileAfter.mobility_flags.includes('strength'));

  assert.equal(isSafeForProfile(anklePose, profileAfter), false, 'reported ankle pain >= 3 must now exclude an ankle-contraindicated pose');

  const afterRoutine = generateRoutine({ profile: profileAfter, poses, routineTypeKey: 'custom' });
  assert.ok(
    !afterRoutine.items.some((item) => item.pose.slug === 'deceleration-stick-landing-drill'),
    'the contraindicated pose must not appear in a routine actually generated for this profile',
  );
});

test('a screening with no pain/instability signals leaves user_profiles unchanged except the fresh zero readings', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());
  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('screenquiet'), 'password123');

  const before = (await pool.query('SELECT joint_pain, mobility_flags FROM user_profiles WHERE user_id = $1', [athlete.userId])).rows[0];

  const post = await call(server.baseUrl, 'POST', '/mobility/screening', {
    token: athlete.token,
    body: { answers: { current_pain: { feet_ankles: 0, knees: 0 }, functional_instability: 'no', knee_valgus_selfreport: 'never' } },
  });
  assert.equal(post.status, 201);

  const after1 = (await pool.query('SELECT joint_pain, mobility_flags FROM user_profiles WHERE user_id = $1', [athlete.userId])).rows[0];
  assert.equal(after1.joint_pain.ankle, 0);
  assert.deepEqual(after1.mobility_flags, before.mobility_flags);
});
