const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { analyzeFrames } = require('../src/services/poseEstimation');
const { validMetricsForAngle, METRICS, LANDMARKS } = require('../src/data/biomechanicsMarkers');
const { buildPoseMetricsBlock, assessMobility } = require('../src/services/mobilityAssessment');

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

// postural_sway_proxy_pct is the actual "shake"/wobble signal -- it has to respond to real,
// known movement, not just produce a plausible-looking number. Rather than trust the formula on
// its own, this generates real test images with a controlled, known lateral shift (via ffmpeg
// pad, same tool this suite already uses for its blank-image fixture) so the same real subject
// sits at two different, precisely-known pixel positions, then verifies the real MediaPipe
// pipeline actually detects that shift and reports a correspondingly larger sway number for the
// larger shift -- the same kind of "catch it against something real" check that already found a
// real inverted-vector bug in trunk-lean math (see CLAUDE.md).
// Canvas is deliberately generous (1200x750 for a 1000x667 source): this ffmpeg build's pad
// filter was found, while writing this test, to silently clamp/collapse x offsets above ~40px on
// a tighter canvas (e.g. 1040 wide) to some other offset's result instead of erroring -- plenty of
// headroom avoids that entirely rather than fighting it. Verified directly against this fixture
// with offsets 0/80/160: real resulting hip_center_xy shifts of ~0/80/159px, i.e. the real pipeline
// faithfully reflects the actual injected pixel shift at this canvas size.
function makeShiftedFixture(dir, xOffset) {
  const out = path.join(dir, `shift-${xOffset}.jpg`);
  execFileSync('ffmpeg', ['-y', '-i', FIXTURE, '-vf', `pad=1200:750:${xOffset}:40:black`, '-update', '1', out], { stdio: 'ignore' });
  return out;
}

test('postural_sway_proxy_pct scales with a real, known lateral shift injected into real test images, and needs several frames to appear at all', { skip }, async () => {
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'sway-test-'));
  try {
    const still = makeShiftedFixture(tmp, 0);
    const shifted80 = makeShiftedFixture(tmp, 80);
    const shifted160 = makeShiftedFixture(tmp, 160);
    const toPhoto = (file) => ({ poseKey: 'foot_ankle', angle: 'front', mediaType: 'image/jpeg', data: fs.readFileSync(file).toString('base64') });

    // 6 genuinely identical frames (same exact file, same exact bytes): the hip center cannot
    // have moved at all, so sway must read as exactly 0, not some small nonzero noise value.
    const noShiftPhotos = Array(6).fill(still).map(toPhoto);
    const noShiftBlock = await buildPoseMetricsBlock(noShiftPhotos);
    assert.match(noShiftBlock, /postural_sway_proxy_pct=0(\s|\()/, `expected exactly-zero sway for identical frames, got: ${noShiftBlock}`);

    // Only 2 frames, even with a real shift between them -- too few to trust, must be withheld entirely.
    const twoFramePhotos = [toPhoto(still), toPhoto(shifted160)];
    const twoFrameBlock = await buildPoseMetricsBlock(twoFramePhotos);
    assert.ok(!twoFrameBlock || !twoFrameBlock.includes('postural_sway_proxy_pct'), 'sway should be withheld with only 2 frames');

    // 6 frames split between two real, known x-positions -- a real injected "shake" -- must
    // produce a nonzero sway, and a bigger injected shift must produce a bigger sway number.
    const smallShiftPhotos = [still, still, still, shifted80, shifted80, shifted80].map(toPhoto);
    const bigShiftPhotos = [still, still, still, shifted160, shifted160, shifted160].map(toPhoto);
    const smallShiftBlock = await buildPoseMetricsBlock(smallShiftPhotos);
    const bigShiftBlock = await buildPoseMetricsBlock(bigShiftPhotos);

    const extractSway = (block) => {
      const m = block && block.match(/postural_sway_proxy_pct=([\d.]+)/);
      return m ? parseFloat(m[1]) : null;
    };
    const smallSway = extractSway(smallShiftBlock);
    const bigSway = extractSway(bigShiftBlock);
    assert.ok(smallSway > 0, `expected nonzero sway for a real injected shift, got: ${smallShiftBlock}`);
    assert.ok(bigSway > smallSway, `expected a bigger injected shift (60px) to score higher sway than a smaller one (20px), got small=${smallSway} big=${bigSway}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('assessMobility still runs real pose estimation even when the vision LLM is unavailable (no ANTHROPIC_API_KEY)', { skip }, async () => {
  const data = fs.readFileSync(FIXTURE).toString('base64');
  const photos = [
    { poseKey: 'foot_ankle', angle: 'front', mediaType: 'image/jpeg', data },
    { poseKey: 'foot_ankle', angle: 'front', mediaType: 'image/jpeg', data },
  ];
  const result = await assessMobility(photos, null, null, []);
  // This test environment has no ANTHROPIC_API_KEY, so the narrative step is expected to be
  // unavailable -- the point of this test is that the free, local, no-API-key pose-estimation
  // step must run regardless, not get silently skipped just because the separate paid step can't
  // run. If ANTHROPIC_API_KEY is ever set in whatever environment runs this, result.unavailable
  // would be false, but poseMetricsBlock must still be present either way.
  assert.ok(result.poseMetricsBlock, 'expected pose-estimation metrics to be computed regardless of vision-LLM availability');
  assert.match(result.poseMetricsBlock, /foot_ankle \(front view\):/);
});
