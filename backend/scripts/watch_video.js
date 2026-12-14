#!/usr/bin/env node
// Dev/review tool, not part of the served app: feed it a real recorded video of a movement and it
// extracts frames the exact same way the mobile app does (the 2 "vision" frames, plus the 6 dense
// "pose-only" frames for the sway-tracked steps), then runs them through the REAL
// mobilityAssessment.buildPoseMetricsBlock pipeline -- the exact same function production calls,
// not a reimplementation -- to get real MediaPipe joint-angle/sway numbers back. It also saves the
// extracted frames to disk and prints the relevant BIOMECHANICS_CHECKLIST criteria, so a person (or
// Claude, reading the saved frame files) can give the same qualitative, checklist-driven read the
// vision-LLM step would give, without needing a configured ANTHROPIC_API_KEY to look at real footage.
//
// Usage: node scripts/watch_video.js <video_path> <poseKey> <angle> [outDir]
//   poseKey/angle: see MOBILITY_TEST_POSES in src/services/mobilityAssessment.js
//
// This does not call the vision LLM at all -- it is purely the numeric half of the pipeline, plus
// saved frames for a human qualitative read alongside it.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const {
  buildPoseMetricsBlock, MOBILITY_TEST_POSES, anglesForPose, BIOMECHANICS_CHECKLIST,
} = require('../src/services/mobilityAssessment');

const VISION_FRAME_COUNT = 2;
// Mirrors SWAY_TRACKED_STEPS / SWAY_FRAME_TIMES_MS in mobile/src/screens/MobilityTestScreen.tsx --
// the only (poseKey, angle) pairs where the real app captures extra frames for postural_sway_proxy_pct.
const SWAY_TRACKED = new Set(['foot_ankle:front', 'foot_ankle:side', 'movement_quality:front']);
const SWAY_FRAME_COUNT = 6;

function getDurationMs(videoPath) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', videoPath]).toString().trim();
  const seconds = parseFloat(out);
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error(`Could not read a valid duration from ${videoPath}`);
  return Math.round(seconds * 1000);
}

// Evenly spaces `count` timestamps across the clip, trimmed 5% off each end to dodge black/garbage
// boundary frames some recordings have right at start/stop.
function evenlySpacedTimesMs(durationMs, count) {
  const margin = durationMs * 0.05;
  const usable = durationMs - 2 * margin;
  if (count === 1) return [Math.round(durationMs / 2)];
  const times = [];
  for (let i = 0; i < count; i++) times.push(Math.round(margin + (usable * i) / (count - 1)));
  return times;
}

function extractFrame(videoPath, timeMs, outPath) {
  execFileSync('ffmpeg', [
    '-y', '-ss', (timeMs / 1000).toFixed(3), '-i', videoPath, '-frames:v', '1', '-q:v', '3', outPath,
  ], { stdio: 'ignore' });
}

async function main() {
  const [videoPath, poseKey, angle, outDirArg] = process.argv.slice(2);
  if (!videoPath || !poseKey || !angle) {
    console.error('Usage: node scripts/watch_video.js <video_path> <poseKey> <angle> [outDir]');
    console.error('poseKey options:', MOBILITY_TEST_POSES.map((p) => p.key).join(', '));
    process.exit(1);
  }
  if (!fs.existsSync(videoPath)) {
    console.error(`No such file: ${videoPath}`);
    process.exit(1);
  }
  const pose = MOBILITY_TEST_POSES.find((p) => p.key === poseKey);
  if (!pose) {
    console.error(`Unknown poseKey "${poseKey}". Options: ${MOBILITY_TEST_POSES.map((p) => p.key).join(', ')}`);
    process.exit(1);
  }
  const validAngles = anglesForPose(poseKey);
  if (!validAngles.includes(angle)) {
    console.error(`Invalid angle "${angle}" for ${poseKey}. Options: ${validAngles.join(', ')}`);
    process.exit(1);
  }

  const outDir = outDirArg || fs.mkdtempSync(path.join(os.tmpdir(), 'watch-video-'));
  fs.mkdirSync(outDir, { recursive: true });

  const durationMs = getDurationMs(videoPath);

  const visionTimes = evenlySpacedTimesMs(durationMs, VISION_FRAME_COUNT);
  const visionFramePaths = visionTimes.map((_, i) => path.join(outDir, `vision-${i}.jpg`));
  visionTimes.forEach((t, i) => extractFrame(videoPath, t, visionFramePaths[i]));

  const key = `${poseKey}:${angle}`;
  let poseOnlyFramePaths = [];
  if (SWAY_TRACKED.has(key)) {
    const swayTimes = evenlySpacedTimesMs(durationMs, SWAY_FRAME_COUNT);
    poseOnlyFramePaths = swayTimes.map((_, i) => path.join(outDir, `sway-${i}.jpg`));
    swayTimes.forEach((t, i) => extractFrame(videoPath, t, poseOnlyFramePaths[i]));
  }

  const toPhoto = (filePath) => ({ poseKey, angle, mediaType: 'image/jpeg', data: fs.readFileSync(filePath).toString('base64') });
  const photos = visionFramePaths.map(toPhoto);
  const poseOnlyFrames = poseOnlyFramePaths.map(toPhoto);

  const block = await buildPoseMetricsBlock(photos, poseOnlyFrames);

  console.log('='.repeat(78));
  console.log(`MOVEMENT: ${pose.label}  (${angle} view)`);
  console.log(`Instructions given to the athlete: ${pose.instructions}`);
  console.log(`Video: ${videoPath}  (${(durationMs / 1000).toFixed(1)}s)`);
  console.log('='.repeat(78));

  console.log('\n--- NUMERIC POSE-ESTIMATION READ (real MediaPipe, same code path as production) ---');
  console.log(block || '(no usable pose/body detected in these frames -- check the video actually shows a full body in frame)');

  console.log('\n--- FULL BIOMECHANICS CHECKLIST (what a qualitative/coach read of these frames should cover) ---');
  console.log(BIOMECHANICS_CHECKLIST.trim());

  console.log('\n--- FRAMES SAVED FOR VISUAL REVIEW ---');
  console.log('Vision frames (what the real AI narrative step would see):');
  visionFramePaths.forEach((p) => console.log('  ' + p));
  if (poseOnlyFramePaths.length) {
    console.log('Pose-only / sway frames (numeric pipeline only, denser sampling):');
    poseOnlyFramePaths.forEach((p) => console.log('  ' + p));
  }
  console.log(`\nAll frames written to: ${outDir}`);
}

main().catch((e) => {
  console.error('watch_video.js failed:', e.message);
  process.exit(1);
});
