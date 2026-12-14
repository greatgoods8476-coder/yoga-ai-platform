#!/usr/bin/env python3
"""Real, numeric joint-angle extraction from video frames via MediaPipe Pose.

This is deliberately separate from the vision-LLM read in mobilityAssessment.js.
A vision-LLM looking at a still frame is giving a qualitative visual impression
-- it cannot report "the knee was at 93 degrees," only "the knee looked bent."
This script gives real coordinates: MediaPipe's pose landmarker detects 33 body
keypoints per frame (a real, if approximate, skeleton), from which ordinary
geometry computes actual joint angles. No LLM, no API key, runs fully offline.

Real, named limitations, not glossed over:
- This is 2D monocular geometry from a single camera. Depth is not measured,
  so an angle computed here is a 2D projection, not a true 3D joint angle.
  Frontal-plane measurements (knee valgus, stance width, symmetry) need a
  front-facing camera; sagittal-plane measurements (knee/hip flexion, trunk
  lean) need a side-facing camera -- exactly matching the cameraSetup field
  already defined per movement in mobilityAssessment.js. A frame shot from
  the wrong angle for a given metric will produce a number that looks
  precise but measures the wrong thing; this script does not know which
  camera angle was used and cannot correct for that itself.
- Frontal-plane 2D knee valgus specifically has no published validation
  against a true 3D motion-capture gold standard (see
  docs/AI_VIDEO_BIOMECHANICS_RESEARCH.md) -- report it as a directional
  signal (bigger number = more inward knee drift in this 2D view), not a
  clinically precise valgus angle in degrees.
- Ankle "angle" here is a 3-point (knee-ankle-foot) proxy, not true
  dorsiflexion (which is properly the angle between the tibia and the
  floor). Useful as a relative/comparative signal, not an absolute one.
- A frame with a low-visibility or occluded landmark gets a null angle for
  anything that depends on it, rather than a confident, possibly-wrong
  number -- see MIN_VISIBILITY below.
- `hip_center_xy`/`hip_width_px` are raw per-frame position data, not a
  "shake"/postural-sway measurement on their own -- this script has no
  concept of time or frame order, it just reports where the hips were in
  this one still image. Turning a *set* of these across a clip's frames into
  an actual sway/wobble signal (and deciding there are even enough frames to
  make that meaningful) is buildPoseMetricsBlock's job in mobilityAssessment.js.

Usage: pose_biomechanics.py <frame1.jpg> [frame2.jpg ...]
Outputs a JSON array to stdout, one object per input frame, in input order.
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

MIN_VISIBILITY = 0.5  # Below this, a landmark's position is not trustworthy enough to angle from.

MODEL_PATH = Path(__file__).resolve().parent / 'models' / 'pose_landmarker_lite.task'

LANDMARK_INDEX = {
    'nose': 0, 'left_shoulder': 11, 'right_shoulder': 12, 'left_elbow': 13, 'right_elbow': 14,
    'left_wrist': 15, 'right_wrist': 16, 'left_hip': 23, 'right_hip': 24, 'left_knee': 25,
    'right_knee': 26, 'left_ankle': 27, 'right_ankle': 28, 'left_heel': 29, 'right_heel': 30,
    'left_foot_index': 31, 'right_foot_index': 32,
}


def _angle(a, b, c):
    """Angle at vertex b formed by rays b->a and b->c, in degrees (0-180)."""
    import numpy as np
    ba, bc = a - b, c - b
    na, nc = np.linalg.norm(ba), np.linalg.norm(bc)
    if na == 0 or nc == 0:
        return None
    cosang = float(np.dot(ba, bc) / (na * nc))
    return float(np.degrees(np.arccos(max(-1.0, min(1.0, cosang)))))


def _angle_from_vertical(a, b):
    """Angle of line a->b from vertical (0 = perfectly upright), in degrees."""
    import numpy as np
    vec = b - a
    if np.linalg.norm(vec) == 0:
        return None
    vertical = np.array([0.0, 1.0])
    cosang = float(np.dot(vec, vertical) / np.linalg.norm(vec))
    return float(np.degrees(np.arccos(max(-1.0, min(1.0, cosang)))))


def _angle_from_horizontal(a, b):
    """Angle of line a->b from horizontal (0 = level), in degrees. Used for
    shoulder/hip line tilt -- a lateral symmetry signal, not a clinical one."""
    import numpy as np
    vec = b - a
    if np.linalg.norm(vec) == 0:
        return None
    horizontal = np.array([1.0, 0.0])
    cosang = float(np.dot(vec, horizontal) / np.linalg.norm(vec))
    deg = float(np.degrees(np.arccos(max(-1.0, min(1.0, cosang)))))
    return min(deg, 180.0 - deg)  # Fold to 0-90: direction doesn't matter, only tilt magnitude.


def analyze_frame(detector, image_path: str) -> dict:
    import numpy as np
    import mediapipe as mp

    out = {'frame': image_path, 'detected': False}
    try:
        image = mp.Image.create_from_file(image_path)
    except Exception as exc:  # noqa: BLE001 - any bad/corrupt image file degrades to "undetected", never crashes the batch
        out['error'] = f'{type(exc).__name__}: {exc}'
        return out

    h, w = image.numpy_view().shape[:2]
    result = detector.detect(image)
    if not result.pose_landmarks:
        return out

    lm = result.pose_landmarks[0]

    def pt(name):
        idx = LANDMARK_INDEX[name]
        p = lm[idx]
        if p.visibility < MIN_VISIBILITY:
            return None
        return np.array([p.x * w, p.y * h]), float(p.visibility)

    out['detected'] = True
    sides = {}
    for side in ('left', 'right'):
        shoulder = pt(f'{side}_shoulder')
        hip = pt(f'{side}_hip')
        knee = pt(f'{side}_knee')
        ankle = pt(f'{side}_ankle')
        foot = pt(f'{side}_foot_index')

        knee_angle = _angle(hip[0], knee[0], ankle[0]) if hip and knee and ankle else None
        hip_angle = _angle(shoulder[0], hip[0], knee[0]) if shoulder and hip and knee else None
        ankle_angle = _angle(knee[0], ankle[0], foot[0]) if knee and ankle and foot else None
        # Knee valgus/varus proxy: perpendicular deviation of the knee from the straight
        # hip-ankle line, as a fraction of thigh length (scale-independent), signed so
        # positive = toward the body's midline (valgus-direction drift) for this side.
        # Meaningful ONLY from a front-facing camera; see module docstring.
        valgus_proxy = None
        if hip and knee and ankle:
            hip_xy, knee_xy, ankle_xy = hip[0], knee[0], ankle[0]
            leg_vec = ankle_xy - hip_xy
            leg_len = np.linalg.norm(leg_vec)
            if leg_len > 0:
                # Signed perpendicular distance of knee from the hip-ankle line.
                cross = leg_vec[0] * (knee_xy[1] - hip_xy[1]) - leg_vec[1] * (knee_xy[0] - hip_xy[0])
                perp_dist = cross / leg_len
                sign = 1.0 if side == 'left' else -1.0  # Midline is toward +x for left side, -x for right, in image space.
                valgus_proxy = round(float(sign * perp_dist / leg_len) * 100, 2)  # % of leg length, signed

        sides[side] = {
            'knee_angle_deg': round(knee_angle, 1) if knee_angle is not None else None,
            'hip_angle_deg': round(hip_angle, 1) if hip_angle is not None else None,
            'ankle_angle_deg': round(ankle_angle, 1) if ankle_angle is not None else None,
            'knee_valgus_proxy_pct': valgus_proxy,
            'landmark_visibility': {
                k: round(v[1], 2) for k, v in
                (('shoulder', shoulder), ('hip', hip), ('knee', knee), ('ankle', ankle), ('foot', foot))
                if v is not None
            },
        }
    out['sides'] = sides

    l_sh, r_sh = pt('left_shoulder'), pt('right_shoulder')
    l_hip, r_hip = pt('left_hip'), pt('right_hip')
    l_ank, r_ank = pt('left_ankle'), pt('right_ankle')
    out['trunk_lean_from_vertical_deg'] = (
        round(_angle_from_vertical((l_sh[0] + r_sh[0]) / 2, (l_hip[0] + r_hip[0]) / 2), 1)
        if l_sh and r_sh and l_hip and r_hip else None
    )
    out['shoulder_level_tilt_deg'] = round(_angle_from_horizontal(l_sh[0], r_sh[0]), 1) if l_sh and r_sh else None
    out['hip_level_tilt_deg'] = round(_angle_from_horizontal(l_hip[0], r_hip[0]), 1) if l_hip and r_hip else None
    hip_width_px = np.linalg.norm(l_hip[0] - r_hip[0]) if l_hip and r_hip else None
    if l_ank and r_ank and hip_width_px:
        stance_width = np.linalg.norm(l_ank[0] - r_ank[0])
        out['stance_width_to_hip_width_ratio'] = round(float(stance_width / hip_width_px), 2) if hip_width_px > 0 else None
    else:
        out['stance_width_to_hip_width_ratio'] = None
    # Per-frame position only -- NOT a sway measurement by itself. A single frame has nothing to
    # drift relative to; mobilityAssessment.js's buildPoseMetricsBlock is what turns a *group* of
    # these across several frames of the same clip into postural_sway_proxy_pct (see
    # biomechanicsMarkers.js), and deliberately withholds that when too few frames are available
    # for the spread to mean anything rather than just noise.
    if l_hip and r_hip:
        out['hip_center_xy'] = [round(float((l_hip[0][0] + r_hip[0][0]) / 2), 1), round(float((l_hip[0][1] + r_hip[0][1]) / 2), 1)]
        out['hip_width_px'] = round(float(hip_width_px), 1)
    else:
        out['hip_center_xy'] = None
        out['hip_width_px'] = None
    return out


def main() -> int:
    if len(sys.argv) < 2:
        print(json.dumps({'error': 'usage: pose_biomechanics.py <frame1.jpg> [frame2.jpg ...]'}))
        return 2
    if not MODEL_PATH.is_file():
        print(json.dumps({'error': f'Pose model not found at {MODEL_PATH}. Pose estimation unavailable.'}))
        return 1

    try:
        import mediapipe as mp
        from mediapipe.tasks import python as mp_python
        from mediapipe.tasks.python import vision as mp_vision
    except ImportError as exc:
        print(json.dumps({'error': f'mediapipe not installed ({exc}); pose estimation unavailable.'}))
        return 1

    try:
        base_options = mp_python.BaseOptions(model_asset_path=str(MODEL_PATH))
        options = mp_vision.PoseLandmarkerOptions(base_options=base_options, output_segmentation_masks=False)
        detector = mp_vision.PoseLandmarker.create_from_options(options)
    except Exception as exc:  # noqa: BLE001 - a broken native lib/runtime must degrade, not crash the caller
        print(json.dumps({'error': f'Could not initialize pose landmarker ({type(exc).__name__}: {exc}); pose estimation unavailable.'}))
        return 1

    results = [analyze_frame(detector, path) for path in sys.argv[1:]]
    print(json.dumps(results, indent=2))
    return 0


if __name__ == '__main__':
    # Keep native library logs (XNNPACK/LiteRT INFO/WARNING lines) off stdout so
    # the caller's JSON parse never trips over them; stderr is fine to leave be.
    os.environ.setdefault('GLOG_minloglevel', '2')
    raise SystemExit(main())
