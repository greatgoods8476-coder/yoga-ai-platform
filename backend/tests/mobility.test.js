const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, call, uniqueEmail } = require('./util');
const { signupAndOnboard } = require('./fixtures');
const pool = require('../src/db/pool');

after(() => pool.end());

test('GET /mobility/test-poses lists the fixed stretch-test poses, including trunk & low back, excluding shoulder', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());

  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('mobposes'), 'password123');
  const res = await call(server.baseUrl, 'GET', '/mobility/test-poses', { token: athlete.token });
  assert.equal(res.status, 200);
  assert.equal(res.body.poses.length, 5);
  assert.ok(res.body.poses.every((p) => p.key && p.label && p.instructions && Array.isArray(p.angles) && p.angles.length > 0));
  assert.ok(res.body.poses.every((p) => p.angles.every((a) => a.angle && a.cameraSetup)));
  assert.ok(res.body.poses.some((p) => p.key === 'trunk_lowback'));
  assert.ok(!res.body.poses.some((p) => p.key === 'shoulder_mobility'));

  // knee_squat is the one movement with a third, self-held overhead angle; movement_quality
  // stays front-only since lateral cuts don't translate to a side camera.
  const kneeSquat = res.body.poses.find((p) => p.key === 'knee_squat');
  assert.deepEqual(kneeSquat.angles.map((a) => a.angle), ['front', 'side', 'overhead']);
  const movementQuality = res.body.poses.find((p) => p.key === 'movement_quality');
  assert.deepEqual(movementQuality.angles.map((a) => a.angle), ['front']);
});

test('POST /mobility/tests reports unavailable when no LLM is configured (test env has no ANTHROPIC_API_KEY)', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());

  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('mobnoai'), 'password123');
  const res = await call(server.baseUrl, 'POST', '/mobility/tests', {
    token: athlete.token,
    body: { photos: [{ poseKey: 'foot_ankle', angle: 'front', mediaType: 'image/jpeg', data: 'ZmFrZS1pbWFnZS1kYXRh' }] },
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.error, 'AI mobility assessment is not configured on this server');
});

test('POST /mobility/tests validates photos before ever calling the model', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());

  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('mobvalidate'), 'password123');

  const noPhotos = await call(server.baseUrl, 'POST', '/mobility/tests', { token: athlete.token, body: { photos: [] } });
  assert.equal(noPhotos.status, 400);

  const badPose = await call(server.baseUrl, 'POST', '/mobility/tests', {
    token: athlete.token, body: { photos: [{ poseKey: 'not_a_real_pose', angle: 'front', mediaType: 'image/jpeg', data: 'abc' }] },
  });
  assert.equal(badPose.status, 400);

  const missingAngle = await call(server.baseUrl, 'POST', '/mobility/tests', {
    token: athlete.token, body: { photos: [{ poseKey: 'foot_ankle', mediaType: 'image/jpeg', data: 'abc' }] },
  });
  assert.equal(missingAngle.status, 400);

  // movement_quality is front-only -- side isn't a valid angle for it even though it's valid elsewhere.
  const wrongAngleForPose = await call(server.baseUrl, 'POST', '/mobility/tests', {
    token: athlete.token, body: { photos: [{ poseKey: 'movement_quality', angle: 'side', mediaType: 'image/jpeg', data: 'abc' }] },
  });
  assert.equal(wrongAngleForPose.status, 400);

  const badMediaType = await call(server.baseUrl, 'POST', '/mobility/tests', {
    token: athlete.token, body: { photos: [{ poseKey: 'foot_ankle', angle: 'front', mediaType: 'image/gif', data: 'abc' }] },
  });
  assert.equal(badMediaType.status, 400);

  const missingData = await call(server.baseUrl, 'POST', '/mobility/tests', {
    token: athlete.token, body: { photos: [{ poseKey: 'foot_ankle', angle: 'front', mediaType: 'image/jpeg' }] },
  });
  assert.equal(missingData.status, 400);
});

test('POST /mobility/tests still 409s cleanly (no crash) when a prior test exists to compare against', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());

  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('mobprior'), 'password123');
  await pool.query(
    `INSERT INTO mobility_tests (user_id, photos, assessment, flagged_limitations)
     VALUES ($1, '[]', 'previous assessment text', $2)`,
    [athlete.userId, ['hip_opener']]
  );

  const res = await call(server.baseUrl, 'POST', '/mobility/tests', {
    token: athlete.token,
    body: { photos: [{ poseKey: 'foot_ankle', angle: 'front', mediaType: 'image/jpeg', data: 'ZmFrZS1pbWFnZS1kYXRh' }] },
  });
  assert.equal(res.status, 409);

  const latest = await call(server.baseUrl, 'GET', '/mobility/tests/latest', { token: athlete.token });
  assert.equal(latest.body.test.assessment, 'previous assessment text');
});

test('GET /mobility/tests and /mobility/tests/latest return empty state cleanly before any test exists', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());

  const athlete = await signupAndOnboard(server.baseUrl, uniqueEmail('mobempty'), 'password123');
  const list = await call(server.baseUrl, 'GET', '/mobility/tests', { token: athlete.token });
  assert.deepEqual(list.body.tests, []);

  const latest = await call(server.baseUrl, 'GET', '/mobility/tests/latest', { token: athlete.token });
  assert.equal(latest.body.test, null);
});
