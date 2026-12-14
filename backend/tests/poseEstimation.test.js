const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { analyzeFrames } = require('../src/services/poseEstimation');
const { validMetricsForAngle, METRICS, LANDMARKS } = require('../src/data/biomechanicsMarkers');
const { buildPoseMetricsBlock } = require('../src/services/mobilityAssessment');

const FIXTURE = path.join(__dirname, 'fixtures', 'pose-sample.jpg');

// mediapipe is a heavy optional dependency (not required for the rest of this app's test suite
// to pass) -- skip these real-pose-estimation tests rather than hard-fail when it isn't
// installed, same spirit as this suite already tolerating no ANTHROPIC_API_KEY.
function poseEstimationAvailable() {
  try {
    execFileSync('python3', ['-c', 'import mediapipe'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
const available = poseEstimationAvailable();
const skip = available ? false : 'mediapipe is not installed in this environment';

test('analyzeFrames detects a real pose and computes plausible joint angles from the official MediaPipe sample image', { skip }, async () => {
  const result = await analyzeFrames([FIXTURE]);
  assert.ok(Array.isArray(result));
  assert.equal(result.length, 1);
  const [frame] = result;
  assert.equal(frame.detected, true);
  assert.ok(frame.sides.left.knee_angle_deg > 0 && frame.sides.left.knee_angle_deg <= 180);
  assert.ok(frame.sides.right.knee_angle_deg > 0 && frame.sides.right.knee_angle_deg <= 180);
  // The sample is a lunge: one leg should be clearly straighter than the other.
  const spread = Math.abs(frame.sides.left.knee_angle_deg - frame.sides.right.knee_angle_deg);
  assert.ok(spread > 30, `expected a clear knee-angle asymmetry in a lunge pose, got spread=${spread}`);
  // An upright torso should read close to 0 degrees of lean, not near 180 (the inverted-vector bug this caught once).
  assert.ok(frame.trunk_lean_from_vertical_deg < 30, `expected a mostly upright torso, got ${frame.trunk_lean_from_vertical_deg}`);
});

test('analyzeFrames degrades to detected:false on an image with no person, never throws', { skip }, async () => {
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'pose-test-'));
  const blank = path.join(tmp, 'blank.jpg');
  // A minimal valid JPEG with no person in it -- reuse ffmpeg (already a hard dependency of this
  // backend) rather than add another image-writing dependency just for this test.
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=black:s=320x240', '-frames:v', '1', blank], { stdio: 'ignore' });
  const result = await analyzeFrames([blank]);
  assert.equal(result[0].detected, false);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('analyzeFrames returns null for empty input without shelling out', async () => {
  const result = await analyzeFrames([]);
  assert.equal(result, null);
});

test('validMetricsForAngle only returns geometrically-valid metrics per camera angle', () => {
  const frontalOnly = validMetricsForAngle('front');
  assert.ok(frontalOnly.includes('knee_valgus_proxy_pct'));
  assert.ok(!frontalOnly.includes('knee_angle_deg')); // sagittal-only metric

  const sagittalOnly = validMetricsForAngle('side');
  assert.ok(sagittalOnly.includes('knee_angle_deg'));
  assert.ok(!sagittalOnly.includes('knee_valgus_proxy_pct')); // frontal-only metric

  // Overhead (self-held, top-down) clips: no metric formula in this project assumes that
  // projection, so this must return nothing rather than silently reusing frontal/sagittal math.
  assert.deepEqual(validMetricsForAngle('overhead'), []);

  // Every metric referenced here must actually be documented.
  for (const key of [...frontalOnly, ...sagittalOnly]) assert.ok(METRICS[key], `undocumented metric: ${key}`);
});

test('every METRICS entry documents which camera view it needs and has a meaning/reference', () => {
  for (const [key, def] of Object.entries(METRICS)) {
    assert.ok(def.requiresView, `${key} missing requiresView`);
    assert.ok(def.meaning && def.meaning.length > 20, `${key} missing a real meaning`);
    assert.ok(def.reference, `${key} missing a reference/caveat statement`);
  }
  assert.ok(Object.keys(LANDMARKS).length === 17);
});

test('buildPoseMetricsBlock aggregates multiple frames of the same movement into min/max, filtered to valid metrics', { skip }, async () => {
  const data = fs.readFileSync(FIXTURE).toString('base64');
  const photos = [
    { poseKey: 'hip_mobility', angle: 'side', mediaType: 'image/jpeg', data },
    { poseKey: 'hip_mobility', angle: 'side', mediaType: 'image/jpeg', data },
    { poseKey: 'knee_squat', angle: 'front', mediaType: 'image/jpeg', data },
    { poseKey: 'knee_squat', angle: 'overhead', mediaType: 'image/jpeg', data },
  ];
  const block = await buildPoseMetricsBlock(photos);
  assert.ok(block, 'expected a non-null block when pose estimation is available');
  assert.match(block, /hip_mobility \(side view\):/);
  assert.match(block, /knee_squat \(front view\):/);
  // hip_mobility (sagittal) got 2 identical frames -> min==max, reported with the "across N frames" form.
  assert.match(block, /across 2 frames/);
  // knee_squat's front clip is frontal-only: it must not report a sagittal-only metric like hip_angle_deg.
  const kneeSquatFrontLine = block.split('\n').find((l) => l.startsWith('knee_squat (front view):'));
  assert.ok(kneeSquatFrontLine && !kneeSquatFrontLine.includes('hip_angle_deg'));
  // knee_squat's overhead clip has no validated metric formula yet -- it must not appear at all.
  assert.ok(!block.includes('overhead'));
});

test('buildPoseMetricsBlock returns null (not a throw) for malformed photo data', async () => {
  const result = await buildPoseMetricsBlock([{ poseKey: 'foot_ankle', angle: 'front', mediaType: 'image/jpeg', data: 'not-valid-base64!!!' }]);
  assert.equal(result, null);
});
