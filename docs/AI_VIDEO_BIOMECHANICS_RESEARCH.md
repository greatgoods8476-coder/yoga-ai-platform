# AI Video Biomechanics Analysis Research → App Behavior

This is a working reference on how AI can actually determine an athlete's
biomechanics from video — the core technical question behind the mobility
test, since the whole product's value depends on "can the app actually see
what it claims to see." Same ground rules as `docs/INJURY_PREVENTION_RESEARCH.md`:
findings are from real search results (peer-reviewed validation studies,
scoping reviews, a few arXiv preprints flagged as such), caveats are stated
plainly, and nothing here is smoothed over to sound more impressive than the
evidence supports. This doc does **not** make an implementation decision —
it lays out what the technology can and can't actually do, sizes the gap
between that and the current implementation, and ranks options. Whether and
how to close that gap is a real engineering-investment decision for the
product owner, not something to quietly build.

**Current implementation, for reference**: the athlete records one short
clip per movement (5 movements). The app extracts exactly 2 still frames
per clip (`mobile/src/utils/extractVideoFrames.ts`/`.web.ts`) and sends
those frames as images to Claude's vision API
(`backend/src/services/mobilityAssessment.js`, `llmClient.generateVisionText`).
No pose-estimation model runs anywhere in the pipeline today — the vision
LLM is looking at two static pictures and describing what it sees.

## 1. Markerless pose estimation: what exists and what it actually outputs

- **MediaPipe/BlazePose** (Google): the most commonly available option for
  an app like this. Outputs 33 landmarks in a *local, hip-relative* 3D
  space from a single 2D video — important nuance: these are
  **view-normalized estimates, not physically calibrated ground-truth 3D
  coordinates**. It does not give you a true, camera-independent 3D joint
  angle from one camera; it gives you a plausible reconstruction anchored
  to the hip.
- **OpenPose, MMPose**: the most common models used in custom/research
  pipelines (per a recent scoping review of smartphone-based lower-limb
  assessment tools). More research-oriented, heavier to run on a phone.
- **OpenCap**: an open-source, smartphone-based system built specifically
  for biomechanics, integrated with the OpenSim simulation ecosystem. The
  single most common *complete pipeline* in that same scoping review
  (24 of the pipelines surveyed) — i.e. the closest thing to an existing,
  validated "smartphone video → biomechanics" product in this space. It's
  a research/clinical tool, not a packaged mobile SDK you'd drop into an
  Expo app.
- Two-dimensional, single-camera-plane analysis was still the *most common*
  approach overall in that review (60% of pipelines) — multi-camera 3D
  reconstruction (OpenCap-style) was 20%, monocular 3D "lifting" (inferring
  3D from one 2D view) was ~15%. This matters: even in the research
  literature, people mostly work with exactly the single-camera setup this
  app has, not an idealized multi-camera lab rig — so the accuracy numbers
  below are relevant to a realistic deployment, not just a lab best-case.

**What this means for FlexIQ**: there is no single polished product to
just "turn on." MediaPipe is the most app-feasible option technically, but
its own output is explicitly not a calibrated absolute-angle measurement —
any claim of a precise numeric joint angle from it needs the same
epistemic caution already applied to the LLM's qualitative read.

Sources: [Smartphone-based markerless motion capture — scoping review of tool diversity and validation practice](https://pmc.ncbi.nlm.nih.gov/articles/PMC13807752) ·
[Commercial vision sensors and AI-based pose estimation frameworks for markerless motion analysis — mini review](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12378739/) ·
[Video-based markerless motion capture for clinical/rehab biomechanics — PRISMA-ScR scoping review](https://arxiv.org/pdf/2609.18667)

## 2. Validity: how accurate is this, really, for the angles this app cares about

This is the single most important section, and the honest answer is:
**it depends heavily on which joint, which plane of motion, and how many
cameras — and the plane this app needs most (frontal-plane knee valgus) is
the weakest-validated one.**

- **Sagittal-plane angles (knee/ankle flexion, viewed from the side) are
  reasonably well validated**: one 8-movement lower-extremity study found
  markerless knee/ankle angles tracked marker-based motion capture closely
  (RMSD ≤ 5.9°, correlation ≥ 0.877). A smartphone-based gait study found
  differences under 5°, judged acceptable for gait analysis. A 2025
  benchmark of 11 open-source estimators found 2D sagittal knee-flexion
  error in the 9.3°-21.9° range — still a wide spread depending on the
  specific tool.
- **Frontal-plane angles (knee valgus — the single most-cited non-contact
  ACL risk marker in `INJURY_PREVENTION_RESEARCH.md`) are the weakest
  area.** A lower-limb systematic review explicitly flags "coronal and
  transverse-plane motion, knee valgus, and complex unilateral tasks" as
  the weakest-validated areas, even for multi-camera markerless systems —
  let alone one phone camera. **I could not find a single study that
  validates single-camera 2D knee-valgus measurement against a true
  marker-based or 3D gold standard.** The closest available work either
  compares two AI tools to each other (not to a gold standard) or measures
  sagittal-plane flexion, not frontal-plane valgus. This is a genuine,
  named evidence gap, not a thing found and glossed over — it means nobody
  has actually proven that single-camera valgus measurement works, in
  either direction.
- **Monocular (single-camera) 2D error can be substantial for complex
  tasks**: a 2026 badminton study found joint-angle mean absolute errors of
  17°-36° against marker-based reference data, attributed explicitly to
  single-camera limits and inconsistent landmark labeling. A single-vs-
  multi-camera comparison found knee-flexion RMSEs of 5-12° depending on
  the task, and the authors directly caution that "absolute single-
  timepoint measurements may not yet achieve the precision required for
  definitive clinical decision-making."
- **Ankle frontal-plane agreement is also weak**: one study found 2D
  frontal-plane agreement held for hip and knee but specifically *not* for
  the ankle — relevant since ankle eversion/pronation under load is one of
  this app's checklist criteria.

**What this means for FlexIQ**: pose estimation would likely do a
genuinely good job on sagittal-plane stuff this app already partly covers
qualitatively (squat depth, lunge depth, trunk forward lean, ankle
dorsiflexion from the side). It would be on much shakier scientific ground
for exactly the two frontal-plane measurements the product cares about
most for injury prevention — knee valgus and ankle collapse/eversion —
precisely because nobody has validated single-camera 2D for those
specifically. Any future numeric-angle feature should be honest about this
asymmetry rather than presenting a valgus "degree" reading with the same
confidence as a squat-depth reading.

Sources: [Markerless motion capture estimates of lower-extremity kinematics/kinetics comparable to marker-based across 8 movements](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9980110/) ·
[Improving gait analysis with markerless pose estimation based on smartphone location](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10886083/) ·
[Accuracy and validity of 3D markerless motion capture vs. marker-based for lower-limb assessment — systematic review](https://pmc.ncbi.nlm.nih.gov/articles/PMC13306381/) ·
[Examination of 2D frontal and sagittal markerless motion capture: implications for markerless applications](https://pmc.ncbi.nlm.nih.gov/articles/PMC10635560/) ·
[Markerless pose estimation in badminton: limited kinematic accuracy](https://journals.plos.org/plosone/article?id=10.1371%2Fjournal.pone.0362967) ·
[Validating single-camera pose estimation against multi-camera motion capture for accessible biomechanical assessment](https://pmc.ncbi.nlm.nih.gov/articles/PMC13229575/) ·
[Assessment of monocular human pose estimation models for clinical movement analysis](https://pmc.ncbi.nlm.nih.gov/articles/PMC12589393/) ·
[Assessment of dynamic knee angle deviations in the frontal plane in physiotherapy practice — agreement with two AI models](https://link.springer.com/article/10.1186/s12891-026-09958-9)

## 3. Known failure modes relevant to how this app is actually used

- **Loose clothing hurts accuracy** — this directly validates a decision
  the app already made: one lower-body study found a monocular method
  occasionally confused left/right legs during occlusion, attributed partly
  to dark, loose pants reducing leg-contour contrast; the authors
  recommended lighter, fitted clothing. The app's existing instruction to
  wear fitted shorts/leggings and tuck the shirt in isn't just about the
  vision-LLM being able to see joints in a still frame — it would matter
  just as much, maybe more, for any future pose-estimation model.
- **Facing away from the camera / occlusion degrades tracking** — same
  study. Relevant to `movement_quality`'s direction-change movement, where
  the athlete's orientation relative to the camera changes mid-movement.
- **Frame rate is a real, quantified constraint for the exact movements
  this app's injury-prevention criteria care about.** A peer-reviewed lab
  study directly comparing 30fps vs. 120fps for single-leg landing and 45°
  cutting tasks found that **60fps or lower may undersample rapid direction
  changes and sprinting, underestimating peak joint angles** — meaning a
  valgus or knee-flexion reading at the actual worst instant of a cut could
  be missed entirely at a low frame rate, not just measured imprecisely.
  Vendor/coaching guidance converges on a similar picture: 60fps as an
  absolute floor for micro-movement analysis, 120fps+ preferred, 240fps
  suggested specifically when AI skeleton tracking is involved.
  **Practical note**: most modern phones (the actual hardware this app
  runs on) support 60fps and often 120-240fps "slow-motion" capture modes
  natively — this is a real constraint on the *app's own video-capture
  code*, not on hardware availability. The current `expo-image-picker`-
  based capture flow doesn't appear to request or enforce a specific frame
  rate — this is worth checking/fixing regardless of the pose-estimation
  question, since it affects what the vision LLM gets to see too.
- **No study was found that isolates clothing/occlusion/frame-rate effects
  specifically for camera-based (not IMU/wearable) pose estimation under
  fast athletic movement** — the clearest evidence is for marker-based or
  IMU systems, with camera-based fast-motion failure modes a real,
  acknowledged gap in what's searchable.

**What this means for FlexIQ**: the existing "wear fitted clothing, tuck
your shirt in" instruction is well-founded for more than today's purpose —
keep it regardless of any pose-estimation decision. Capture frame rate is a
concrete, checkable, low-cost thing to verify/fix in the current recording
flow (`MobilityTestScreen.tsx`) independent of whether pose estimation is
ever added, since the `movement_quality` test's direction-change moment is
exactly the kind of fast event a default/low frame rate could miss cleanly
capturing frames of in the first place.

Sources: [Human motion capture from loose and sparse inertial sensors with garment-aware diffusion models](https://arxiv.org/html/2506.15290v2) ·
[Do different two-dimensional camera speeds detect different lower-limb kinematics measures?](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11901006/) ·
[Camera selection for high-speed biomechanics motion capture](https://www.automation.com/en-us/articles/may-2024/select-camera-high-speed-biomechanics-motion)

## 4. AI video-based injury-risk screening specifically (the most relevant category)

This is where the product's actual ambition lives, and the research is
real but early:

- A review describes a direct comparison of **OpenPose against Vicon
  optical motion capture in 20 subjects performing landing and cutting
  tasks** — exactly the comparison this app would want proof of — but the
  specific accuracy results weren't retrievable from the available excerpt.
  This is the single most relevant study to chase down directly if this
  becomes a real initiative.
- A Japanese study estimated **peak vertical ground-reaction force from 2D
  video + pose-estimation AI**, validated against 3D motion capture and an
  actual force plate for single-leg landing, and concluded the 2D-video
  approach was "useful for clinical assessment" — a genuinely positive,
  concrete result, though it measures landing force, not knee valgus or
  ACL risk directly.
- A 2024 study links **2D video-based assessment to 3D biomechanical
  contributors of dynamic knee valgus** in the coronal plane — screening-
  oriented, not a full validated ACL-risk product, but directly on-topic.
  Worth a deeper follow-up read before any implementation decision.
- Looked for consumer/commercial video-based ACL-risk tools: found
  preprint-level and popular-press coverage (an arXiv visual-analytics
  tool, a magazine piece on a basketball-video injury-detection system) —
  **nothing at the level of a peer-reviewed, outcome-validated product**
  that proves a phone-video pipeline predicts real injuries, as opposed to
  approximating a lab biomechanics measurement. Be skeptical of any vendor
  claiming otherwise without a cited validation study.
- **Bottom line stated directly in the field's own papers**: "pose
  estimation from video remains less accurate than marker-based motion
  capture systems," and even a dedicated markerless ACL-risk pipeline paper
  states full validity would require future multi-subject validation
  against the gold standard. This is an actively-developing research area,
  not a solved, productized capability — which matters directly for how
  confidently this app could ever claim a numeric injury-risk score from
  video, now or with pose estimation added.

**What this means for FlexIQ**: nothing here says video-based biomechanics
screening is a dead end — real, encouraging results exist (the VGRF study
especially). But nothing here supports a confident, specific injury-risk
*prediction* claim either, with or without pose estimation. This reinforces
the same stance the app already takes with the vision-LLM assessment
(flag what's observed, never claim to "clear" someone of risk) — adding
pose estimation would improve measurement precision for some angles, not
suddenly license a stronger risk-prediction claim.

Sources: [Motion analysis technologies for ACL injury prevention: from laboratory assessment to field-based clinical screening](https://www.mdpi.com/2077-0383/15/12/4686) ·
[A 2D video-based assessment is associated with 3D biomechanical contributors to dynamic knee valgus in the coronal plane](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10978775/) ·
[Estimation of vertical ground reaction force during single-leg landing from 2D video](https://www.jstage.jst.go.jp/article/ptr/27/1/27_E10276/_pdf) ·
[From Markers to Models: AI motion analysis for ACL injury prevention in female footballers — systematic review (preprint)](https://www.preprints.org/manuscript/202511.1941/v1)

## 5. Architecture: how this would actually have to be built

- **On-device pose estimation in Expo/React Native is possible but
  immature for MediaPipe specifically.** The most mature, documented path
  is TensorFlow.js running MoveNet (Google's official React Native
  tutorial), using `expo-gl` for GPU acceleration — this works within
  Expo's managed workflow without ejecting. Community MediaPipe wrappers
  for React Native exist, but: one is explicitly labeled "a test package,
  do not use in production"; another requires React Native's New
  Architecture and bundling a separate `.task` model file into native iOS/
  Android projects, which likely means leaving Expo's fully-managed
  workflow. **Realistic read**: MoveNet-via-TensorFlow.js is the only
  option found here that's genuinely production-viable without a larger
  native-build investment; true BlazePose-quality output would mean taking
  on real native-build complexity this project doesn't have yet.
- **Server-side pose estimation** avoids the mobile-native-build problem
  entirely (run OpenCap/MediaPipe-Python/OpenPose on the backend, since
  Node/Express already exists there) but means uploading full video
  instead of 2 compressed frames — a real bandwidth/storage/cost increase,
  and it reopens the "raw video persistence" question the current
  implementation deliberately avoided (README/ROADMAP both note raw photo
  bytes aren't persisted today, specifically to avoid unbounded row
  growth/privacy exposure).
- **The pose-estimation-numbers → LLM-narrative pattern this app's current
  2-frame approach is implicitly a weak version of has real, recent
  academic precedent**, which is a meaningfully positive finding: a 2026
  CVPR paper (**BioCoach**) feeds 3D skeletal kinematics (not raw video) to
  a vision-language model through a dedicated "biomechanical context
  module" (ranges of motion, movement cycles, constraint checks), explicitly
  because, per a related paper (**SportsGPT**), "current systems primarily
  present raw data (e.g., complex joint-angle curves, 3D plots)... rendering
  the information unintelligible to general users without professional
  interpretation" — i.e. the two-stage idea (numbers from pose estimation,
  narrative/prescription from an LLM) is an active, credible research
  direction, not a naive idea unique to this project. Both are recent
  (2026) and not yet productized tools to adopt directly, but they validate
  the *shape* of a future architecture.

**What this means for FlexIQ**: if numeric pose estimation is ever added,
the architecturally soundest version of it — backed by real precedent, not
just intuition — is exactly "extract joint angles/keypoints with pose
estimation, hand the numeric time-series (not raw video) to the LLM for the
narrative coaching write-up," which is a natural evolution of the current
"vision LLM looks at frames" design rather than a replacement of it. The
realistic *mobile* path for that today is TensorFlow.js/MoveNet, not
MediaPipe, given Expo's managed-workflow constraint.

Sources: [TensorFlow.js in a React Native app (official tutorial)](https://www.tensorflow.org/js/tutorials/applications/react_native) ·
[react-native-mediapipe-posedetection package](https://socket.dev/npm/package/react-native-mediapipe-posedetection) ·
[From 3D Pose to Prose: Biomechanics-Grounded Vision-Language Coaching (BioCoach, CVPR 2026)](https://arxiv.org/abs/2603.26938) ·
[Getting an exercise form coaching assist from AI (Drexel news on BioCoach)](https://drexel.edu/news/archive/2026/june/biocoach-ai-cv-exercise-form-coaching) ·
[SportsGPT: an LLM-driven framework for interpretable sports motion assessment and training guidance](https://arxiv.org/pdf/2512.14121)

## 6. The current 2-frame vision-LLM approach: an honest ceiling

Putting sections 1-5 together, here is concretely what today's
implementation can and cannot do, regardless of how good the prompt is:

**Plausibly within reach today:**
- A held, static-position fault visible in at least one of the two frames:
  resting pelvic tilt, habitual foot turnout/duck-feet stance, visible
  rounding during a held forward fold, obvious knee valgus *if caught at
  rest or at the bottom of a slow squat*, gross asymmetry between left and
  right sides.
- A qualitative, holistic impression a human coach glancing at two photos
  of the same quality could plausibly form — which is exactly the honest
  framing already used in the README/ROADMAP.

**Structurally out of reach, no matter how the prompt is written:**
- **Anything about timing or velocity** — deceleration speed, how quickly
  the knee buckles during a cut, whether a landing is "quiet" or abrupt —
  because there is no motion data between two sparse, independently-chosen
  frames. This directly undercuts the newly-added `movement_quality`
  criteria from the injury-prevention research pass (knee-bend depth *at
  the instant of the direction change*, dynamic valgus *during the cut*):
  the two extracted frames are very unlikely to land on that exact
  high-risk instant, which per section 3 above happens inside a ~50-100ms
  window that even a 60fps camera (16.7ms/frame) only samples a handful of
  times, let alone a 2-frame extraction from the whole clip.
- **Any numeric joint-angle precision** — the vision LLM gives a 0-100
  "visual estimate," explicitly not a measured degree value, and per
  section 2, even dedicated pose-estimation models are weakly validated for
  the frontal-plane angles (valgus, ankle eversion) this app cares about
  most.
- **Reliable catching of a brief, fast event at all** — if the 2 extracted
  frames happen to land before or after the actual deceleration moment
  (likely, given they're not triggered by motion detection), the assessment
  is working from frames that may not even contain the event being assessed
  for that movement.

This is not a reason to abandon the current approach — the qualitative,
static-impression layer is genuinely useful and matches what it honestly
claims to do in the documentation. It is a reason to be precise about
*which* of the newly-added checklist criteria (section on movement_quality
in `mobilityAssessment.js`) the current pipeline can actually deliver on
versus which ones it's asking the model to report on frames that likely
don't contain the relevant instant.

## Options to close the gap, ranked by feasibility for this app

No ML team, Expo/React Native mobile client, Node/Express backend, real but
limited engineering resources. Ranked easiest/lowest-risk first:

1. **(Recommended first step) Keep the current vision-LLM approach, but
   make capture sample more frames and fix capture frame rate.** Extract
   more frames per clip (e.g. 6-10 evenly spaced, or motion-triggered around
   the peak-motion moment instead of 2 arbitrary ones) and verify/raise the
   recording frame rate in `MobilityTestScreen.tsx`'s capture config. This
   is a small, low-risk change to existing code (`extractVideoFrames.ts`/
   `.web.ts`, already platform-split) — no new dependency, no native build
   change, no new privacy surface beyond what's already shipped. It won't
   produce numeric angles or true motion tracking, but it meaningfully
   raises the odds the frames sent to the LLM actually contain the
   high-risk instant, and costs almost nothing to try.
2. **Add on-device pose estimation via TensorFlow.js/MoveNet** to extract
   2D keypoints and derive the sagittal-plane angles it's reasonably
   validated for (squat/lunge depth, trunk lean, ankle dorsiflexion from
   the side), send those numeric angles alongside the frames to the LLM for
   the narrative write-up — the BioCoach/SportsGPT-validated pattern from
   section 5. Real cost: a genuine new dependency and on-device ML
   integration (`expo-gl`, model loading/runtime, a testing matrix across
   devices), and it should **not** be marketed as solving frontal-plane
   valgus/ankle-eversion measurement, since section 2 shows that's
   unvalidated even for dedicated pose-estimation research, let alone a
   phone running MoveNet. This is a real, multi-week engineering
   investment, not a quick add.
3. **A full MediaPipe/BlazePose integration for richer landmark output**
   is the highest-fidelity option found but currently means leaving Expo's
   managed workflow (New Architecture + bundled native model files per the
   community packages found, or a production-grade custom native module)
   — a materially larger engineering commitment than option 2, for output
   that's still only partially better-validated (better landmark count,
   same frontal-plane weakness).
4. **Server-side pose estimation** (run OpenCap-style processing on the
   backend) avoids the mobile-native-build problem but requires uploading
   and at least transiently storing full video instead of two compressed
   frames — reopens a privacy/storage decision the product deliberately
   closed earlier (README/ROADMAP: "raw photo bytes are not persisted...
   avoids unbounded row growth"), and adds real backend compute cost. Only
   worth it if option 2 proves valuable first and the team wants
   lab-grade precision badly enough to accept that trade-off.

**This doc stops at the recommendation.** Implementing option 1 is a small
enough change it could reasonably happen as a normal fix; options 2-4 are
real investment decisions that should go back to the product owner before
any code is written for them.

## Implementation update: option 4, refined, has now actually been built

Option 4 above assumed server-side pose estimation would require "uploading
and at least transiently storing full video instead of two compressed
frames," reopening the privacy/storage decision this product deliberately
closed. That assumption doesn't hold for the version actually built:
`backend/scripts/pose_biomechanics.py` (MediaPipe pose landmarker, CPU-only,
no GPU/API key needed) runs on the **exact same JPEG stills the app already
uploads** — no video upload, no new privacy surface, no storage change. Each
still frame is decoded to a temp file only for the duration of the Python
subprocess call and deleted immediately after
(`mobilityAssessment.buildPoseMetricsBlock`). So this is really option 2's
output (real numeric joint angles, sent alongside the frames to the LLM for
narrative interpretation — the exact BioCoach-validated hybrid pattern from
section 5) delivered via server-side execution instead of on-device, which
sidesteps both option 2's "genuine new on-device dependency and testing
matrix across devices" cost and option 4's assumed privacy/storage cost.
Full detail, including what it can't honestly claim (frontal-plane knee
valgus still has no validated absolute threshold — this is carried through
explicitly in `backend/src/data/biomechanicsMarkers.js` and the prompt text
itself, not glossed over): see README.md's "Pose estimation (real joint
angles, not a visual guess)" section and `docs/ROADMAP.md`.

**What this does NOT change**: option 1 (denser frame sampling, verified
capture frame rate) is still a real, separate, not-yet-done improvement —
more and better-timed frames would make both the vision-LLM read and this
pose-estimation layer more likely to actually catch the ~50-100ms high-risk
instant of a cut, rather than landing between frames. Options 3's full
BlazePose/leaving-Expo tradeoff remains unneeded now that option 4
(refined) delivers comparable numeric output without that cost.

**A real gap this surfaced, not yet fixed**: `assessMobility` currently
gates on `isAvailable()` (the vision LLM / `ANTHROPIC_API_KEY`) *before*
ever computing pose metrics, even though pose estimation itself needs no
API key at all. In an environment with no `ANTHROPIC_API_KEY` set (this
sandbox included), the numeric pose data is never computed during a real
test, even though it could be. Decoupling pose-estimation from vision-LLM
availability — so numeric angles are still produced/useful on their own —
is a clear, scoped next step, tracked in ROADMAP rather than done here to
keep this batch's blast radius contained to what's been fully tested.
