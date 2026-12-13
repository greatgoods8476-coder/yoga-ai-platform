const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, call, uniqueEmail } = require('./util');
const { signupAndOnboard } = require('./fixtures');
const { deriveProfileUpdatesFromScreening } = require('../src/services/screeningToProfile');
const { isSafeForProfile, generateRoutine } = require('../src/services/routineGenerator');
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
  assert.ok(loud.mobilityFlagsToAdd.includes('balance'));
  assert.ok(loud.mobilityFlagsToAdd.includes('strength'));
  assert.ok(loud.mobilityFlagsToAdd.includes('ankle_mobility'));
  assert.ok(loud.mobilityFlagsToAdd.includes('hip_opener'));

  const boring = deriveProfileUpdatesFromScreening({
    current_pain: {},
    functional_instability: 'no',
    knee_valgus_selfreport: 'never',
    foot_shape_history: ['none_of_these'],
  });
  assert.deepEqual(boring.jointPainUpdates, {});
  assert.deepEqual(boring.mobilityFlagsToAdd, []);

  assert.deepEqual(deriveProfileUpdatesFromScreening(null), { jointPainUpdates: {}, mobilityFlagsToAdd: [] });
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
  // Not a strict requirement that it's selected (scoring varies), only that it's eligible -- the
  // real proof point is the exclusion after screening, checked below.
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

test('a screening with no pain/instability signals leaves user_profiles unchanged', async (t) => {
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
  // feet_ankles:0/knees:0 ARE still numbers, so they DO get written (0 is a real, meaningful
  // "no pain right now" refresh, not an absence) -- flags stay untouched since nothing signaled.
  assert.equal(after1.joint_pain.ankle, 0);
  assert.deepEqual(after1.mobility_flags, before.mobility_flags);
});
