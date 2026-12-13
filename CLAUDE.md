# Working notes for any Claude session on this repo

This file is the one thing every session reads automatically. Its only job is
to make sure nothing already learned or decided gets silently re-litigated or
re-discovered from scratch. **Read the docs below before making changes in
the area they cover** — most of what looks like an open question in this
project has already been researched, decided, and written down.

## What this project actually is, right now

FlexIQ: an AI mobility/flexibility/performance training platform, scope
**deliberately narrowed** to feet (strength/flexibility/posture), knee
(posture/strength/stability), hip, and low back/pelvis (anterior & posterior
pelvic tilt + its strength) — for football, basketball, and track athletes,
"for now." The stated product goal is preventing injury, **mostly
non-contact** (ACL tears, hamstring strains, ankle sprains from deceleration/
cutting/landing mechanics), not collision avoidance. Shoulder mobility was
deliberately cut from the mobility test to match this scope — don't add it
back without the product owner explicitly reopening that decision.

## Read these before touching the related code — don't re-derive what's in them

- **`docs/ROADMAP.md`** — the running log of what's done, what's deliberately
  deferred, and why. Read this first, always. It's written as a changelog
  with reasoning, not just a checklist.
- **`docs/ARCHITECTURE.md`** — system design and what's realistically in
  scope for this build vs. a much bigger future one.
- **`docs/YOGA_KNOWLEDGE.md`** — the pose library's taxonomy (`category` vs.
  `focus_tags`), and which safety rules are actually enforced in code vs.
  which are a simplified heuristic.
- **`docs/INJURY_PREVENTION_RESEARCH.md`** — the sports-science knowledge
  base behind the mobility test's assessment criteria: non-contact ACL
  mechanics, jump-landing mechanics, hamstring eccentric strength, the
  foot-to-knee kinetic chain down to the big toe, FMS-validity cautions,
  pelvic-tilt calibration. Every claim here is sourced; a few entries are
  corrections to an earlier overclaim this project itself shipped and then
  caught via research — that pattern (ship, research, correct if wrong) is
  the house style, not a one-off.
- **`docs/AI_VIDEO_BIOMECHANICS_RESEARCH.md`** — how AI can (and can't yet)
  read biomechanics from video: pose-estimation validity by camera plane and
  by metric, frame-rate/motion-capture limits, and the real pose-estimation
  pipeline that got built as a result (see below). Read this before changing
  anything about how frames are captured, analyzed, or interpreted.
- **`backend/src/data/biomechanicsMarkers.js`** — not a doc but functions as
  one: what each of the 33 MediaPipe landmarks and each computed metric
  means, which camera angle it requires to be geometrically valid, and —
  critically — which metrics have a real evidence-based reference range and
  which explicitly don't (frontal-plane knee valgus has no published
  validation against 3D motion capture; don't invent a threshold for it).

## Non-negotiable house style (established the hard way, don't relax it)

- **Never overclaim precision a measurement doesn't have.** A number that
  looks exact isn't automatically trustworthy — several times this session,
  a metric or claim was shipped, then research or a direct code check found
  it was wrong or overconfident, and got corrected. Treat that as the
  expected workflow, not a failure mode: ship, verify against real evidence
  or a real test, fix what's wrong, say so in the commit.
- **Every research claim needs a real source**, preferably PubMed Central
  open-access, cited with a link. Never use a paywall-bypass tool — this is
  a hard line, not a judgment call to revisit.
- **Graceful degradation, not a hard dependency, for every optional backend
  piece.** `llmClient` degrades to `null`/`unavailable` with no
  `ANTHROPIC_API_KEY`; `poseEstimation.analyzeFrames` degrades to `null`
  with no `python3`/`mediapipe`. Every caller of either must work correctly
  in the degraded case — this sandbox usually runs in exactly that state
  (no `ANTHROPIC_API_KEY` set), so a change that only works with a live key
  cannot be verified here and should be flagged as such, not assumed fine.
- **Test against something real, not a mock**, wherever feasible — e.g.
  `tests/poseEstimation.test.js` uses a real bundled MediaPipe sample image,
  which is exactly what caught a real inverted-vector bug in trunk-lean
  math before it shipped. A test that can't catch a real bug like that is
  worth less than it looks.
- **Recording device is an iPhone.** Frame extraction already happens
  on-device (`extractVideoFrames.ts`/`.web.ts`) before frames ever reach the
  backend, which already handles iPhone video rotation/orientation
  correctly (verified, not assumed) — don't add separate EXIF-rotation
  handling for this, it would be solving an already-solved problem.

## Environment reality (this sandbox specifically)

- `/workspace/yoga-ai-platform` can disappear on a sandbox reset. Nothing is
  lost — everything is pushed to
  `https://github.com/greatgoods8476-coder/yoga-ai-platform.git` (`main`).
  Re-clone, `npm install` in `backend/` and `mobile/`, start Postgres
  (`pg_ctlcluster 16 main start`), recreate the `yoga_app` role/
  `yoga_ai_platform` database if missing, `node src/db/migrate.js`,
  `node src/db/seed.js`.
- No `ANTHROPIC_API_KEY` is set here — the vision-LLM half of the mobility
  test cannot be exercised live, only its "unavailable" code path.
- Pose estimation (`backend/scripts/pose_biomechanics.py`) needs
  `python3` + `mediapipe` + `opencv-python-headless`
  (`pip install -r backend/scripts/requirements.txt`) plus system libs
  (`libegl1 libgl1 libgles2 libglx-mesa0 libgbm1 libglib2.0-0` on Debian/
  Ubuntu) — these are **not** installed by a fresh clone/npm install and
  need the apt step too. Needs no API key and does work live in this
  sandbox once those are installed.
- `backend/nixpacks.toml` configures the Railway deploy for the pose
  dependencies above, but has **not** been verified against a live Railway
  deploy from this sandbox (network can't reach Railway directly) — confirm
  it actually builds before trusting it in production.

## Workflow notes

- Deploy-gating ("queue fixes, don't push until told") was an earlier-session
  instruction that was explicitly lifted — the current, standing instruction
  is to push as work completes. If a future instruction reintroduces
  gating, honor it and log queued fixes somewhere durable (not a gitignored
  scratch file that gets lost on reset).
- Run the full relevant test suite (`npm test` in `backend/`, `npx tsc
  --noEmit` in `mobile/`) before every push, not just a syntax check — this
  has caught real regressions directly.
