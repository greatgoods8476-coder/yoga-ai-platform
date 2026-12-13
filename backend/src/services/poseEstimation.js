// Real, numeric joint-angle extraction via MediaPipe Pose (backend/scripts/pose_biomechanics.py).
// This is deliberately separate from llmClient's vision read: a vision-LLM looking at a still
// frame gives a qualitative impression ("the knee looked bent"), never a number. This gives
// actual coordinates and geometry -- real angles, not a guess -- with no API key required, so
// (unlike the vision path) it works the same in every environment including this one.
//
// Same fallback contract as llmClient: every caller must work when this returns null (python3
// missing, mediapipe not installed, or the script otherwise fails) -- this is additive grounding
// data for the vision prompt, never a hard dependency.
const path = require('path');
const { execFile } = require('child_process');

const SCRIPT_PATH = path.join(__dirname, '..', '..', 'scripts', 'pose_biomechanics.py');
const TIMEOUT_MS = 45000;
const MAX_BUFFER = 10 * 1024 * 1024;

// Returns an array of per-frame angle objects (see pose_biomechanics.py's docstring for shape),
// in the same order as framePaths, or null if pose estimation is unavailable in this environment.
function analyzeFrames(framePaths) {
  if (!Array.isArray(framePaths) || framePaths.length === 0) return Promise.resolve(null);

  return new Promise((resolve) => {
    execFile(
      'python3',
      [SCRIPT_PATH, ...framePaths],
      { timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER },
      (error, stdout) => {
        if (error) {
          resolve(null);
          return;
        }
        try {
          const parsed = JSON.parse(stdout);
          if (!Array.isArray(parsed)) {
            resolve(null);
            return;
          }
          resolve(parsed);
        } catch {
          resolve(null);
        }
      },
    );
  });
}

module.exports = { analyzeFrames };
