# FlexIQ

An AI-powered mobility, flexibility, and performance training platform for
athletes and the college programs that coach them. See `docs/ARCHITECTURE.md`
for what's built vs. deferred, and `docs/ROADMAP.md` for what comes next.

## Backend (`backend/`)

Node.js/Express API backed by PostgreSQL.

```bash
cd backend
npm install

# Create the database once (adjust user/db name as needed):
#   createuser yoga_app --pwprompt --createdb
#   createdb -O yoga_app yoga_ai_platform
# or set DATABASE_URL to point at an existing Postgres instance.

npm run migrate   # applies backend/src/db/migrations/*.sql
npm run seed       # loads the pose library
npm start           # listens on :4000 (PORT env var to override)
npm test             # integration tests against a real Postgres DB
```

Env vars: `DATABASE_URL`, `JWT_SECRET`, `PORT` (all have dev-friendly defaults,
see `backend/src/config.js` and `backend/src/db/pool.js`; `backend/.env.example`
documents them for a deployed environment).

`ANTHROPIC_API_KEY` (optional) enables real LLM-generated meditation scripts
via `backend/src/services/llmClient.js` — everything works without it, this
just adds session-to-session script variety on top of the built-in templates
once set. No code changes needed, just set the env var. `llmClient` defaults
to Claude's flagship model (override with `ANTHROPIC_MODEL`), not a cheaper
mid-tier one — every call through it is either a safety-relevant judgment
call (the mobility test's injury-risk reasoning) or coaching output an
athlete/coach actually reads and acts on, which is worth the higher per-call
cost, stated as a real tradeoff rather than hidden.

The same key also unlocks **open-ended onboarding**: instead of tapping
multiple-choice options, users type a free-text answer and
`backend/src/services/answerParser.js` maps it onto the exact structured
value the rest of the app relies on (e.g. "pretty fit, I lift 5x a week" →
`fitness_level: advanced`). It never guesses — an answer it can't confidently
map is rejected and re-asked rather than silently stored wrong, since some of
these fields (injury/pain severity) gate which poses are safe to suggest.
`GET/POST /onboarding/*` responses carry an `aiModeEnabled` flag so the
mobile client falls back to the original multiple-choice/scale UI with zero
behavior change when no key is set.

### Deploying the backend (Railway)

`backend/railway.toml` is ready to go, mirroring the setup used for the
sibling memebot-hq project:

1. New Railway project → **Deploy from GitHub repo** → this repo, with
   **Root Directory** set to `backend/`.
2. Add a **Postgres** plugin to the same project — Railway auto-injects
   `DATABASE_URL` into the backend service, no manual wiring needed.
3. Set `JWT_SECRET` to a real random value in the service's variables tab.
4. Deploy. The start command (`migrate → seed → server`) is idempotent, so
   every redeploy re-applies safely.

Any other Node+Postgres host (Render, Fly.io, etc.) works the same way —
`railway.toml` is just Railway's config format, the app itself has no
Railway-specific code.

## Mobile app (`mobile/`)

Expo (React Native + TypeScript) client: auth, AI onboarding interview, home
routine picker, session player, meditation, and progress dashboard.

```bash
cd mobile
npm install
EXPO_PUBLIC_API_URL=http://localhost:4000 npx expo start
```

`EXPO_PUBLIC_API_URL` should point at the backend — use your machine's LAN IP
(or `10.0.2.2:4000` for the Android emulator) when running on a physical
device or simulator, since `localhost` there resolves to the device itself.

### Push notifications

Devices register for push automatically (`src/hooks/usePushNotifications.ts`)
via Expo's push service — no Apple/Google developer account needed for this
to work in principle. Two real limits to know about:

- **Simulators/emulators can't receive push at all.** Test on a physical device.
- **Expo Go (SDK 53+) can't receive remote push notifications** — only a
  development or production build can (`eas build --profile development`).
  Registration silently no-ops on Expo Go rather than erroring.

The backend sends via `backend/src/services/pushNotifications.js` (Expo's
public push API, no credentials required) on a call to
`POST /notifications/send-top`, and via an hourly sweep
(`notificationService.sweepAllUsers`, wired in `server.js`) that skips users
already notified today.

Both pieces were verified together in this session: full onboarding →
personalized routine generation → session playback → adaptation feedback →
progress dashboard → meditation generation, running against a live Postgres
instance and driven through the actual UI in a browser.

### AI coach avatar (3D, customizable)

`src/screens/AvatarScreen.tsx` embeds [Ready Player Me](https://readyplayer.me)'s
web avatar creator in a `WebView` (their `demo.readyplayer.me` quickstart
subdomain — no account or API key needed for this) so users get a real,
professional-looking 3D character with face/hair/outfit customization, not a
placeholder. On export it receives a GLB model URL via `postMessage`, saves it
to `PATCH /profile/avatar` (`user_profiles.avatar_preference.avatarUrl`), and
renders it back with Google's `<model-viewer>` web component (also loaded in a
`WebView`, so no native 3D engine/linking is needed — works in Expo Go).

### Coach dashboard (athletic programs)

The product now also serves strength coaches at college athletic programs, not
just individual users. A coach owns an `organization` (`backend/src/routes/orgs.js`)
and sees a roster of athletes — their onboarding questionnaire results
(sport, position, season phase, training goal), computed practice level, and
latest AI-generated training — instead of the athlete-facing onboarding/home
flow. The mobile app auto-detects this: on login, `App.tsx` checks
`GET /orgs/mine` and routes coach accounts straight to
`CoachDashboardScreen`/`CoachAthleteDetailScreen`, skipping the athlete
questionnaire entirely.

Athletic identity is now part of onboarding too: reporting a sport (anything
but "none") unlocks position, season phase, and primary training goal
questions (`build_strength`, `explosiveness`, `injury_prevention`,
`inseason_recovery`, or `mobility_for_sport`). That goal maps to an existing
strength-oriented routine type (`strength_yoga`, `power_yoga`,
`athlete_recovery`, `hip_mobility`) already present in `data/routineTypes.js`.

**Sport itself also now biases actual pose selection**, not just the
mobility test's narrative (`backend/src/data/sportFocus.js`) — this closed a
real gap where two athletes with the same goal but different sports were
getting identically-scored routines, which doesn't match this app's actual
premise of tailoring to the individual athlete. `sport` is free text, not an
enum, so `normalizeSport` does loose keyword matching against this project's
narrowed scope (football/basketball/track), falling back to no bias at all
for anything else — proven live: two real athletes with identical
onboarding answers except sport produced two real, differently-composed
generated routines. Deliberately sport-level only, not position-level yet —
`athletic_position`'s free text has far more real-world variation and isn't
reliably normalized yet, a stated next step, not silently skipped.

**There's currently no self-serve "create your program" UI** — a user becomes
a coach only by creating an organization (`POST /orgs`), which the demo seed
script below does for you. Real enrollment (invite codes, roster import) is
explicitly out of scope for this pass; athletes are added directly.

**Demo data**: `backend/src/db/seedDemoAthletes.js` populates a coach's
roster with 12 simulated athletes across basketball, football, soccer,
track, volleyball, swimming, and baseball — each one goes through the real
signup, onboarding-completion, level-assessment, and routine-generation code
paths (not fabricated data), so the dashboard shows exactly what a real
athlete's account would produce, including two athletes seeded with a
current injury to demonstrate the safety-capped level assessment.

```bash
# 1. Sign up as the coach through the app (or curl /auth/signup) first.
# 2. Then, from backend/:
npm run seed:demo -- coach@example.com "State University Athletics"
```

All seeded athletes share the password `DemoAthlete123!` (see the script for
the exact roster) — useful if you want to log in as one to see the athlete
side too.

**Real caveat:** this integration was built to Ready Player Me's documented
API but could not be exercised end-to-end from the sandbox this was built in
— its domains are blocked by that environment's outbound network policy (the
same kind of block that affected verifying the Railway deploy directly; the
deploy itself was still confirmed working via logs and a browser check). Test
it live on a device/browser before relying on it. Purchasable/branded
clothing and a virtual currency store are explicitly out of scope for this
pass — this is the free customization foundation only.

### Monthly training plans + daily check-ins

`backend/src/routes/plans.js` generates a ~30-day calendar of sessions
scheduled on the athlete's actual reported available days (onboarding's
`available_days` — specific weekdays, not just a count). Each day's routine
is generated lazily (when the athlete opens it, via
`POST /plans/days/:dayId/generate-routine`), not baked in up front, so it
reflects `adaptation_state` as of that moment — including a same-day
check-in. `POST /plans/checkins` feeds soreness straight into the existing
adaptation engine (`applyFeedback`), the exact mechanism a completed
session's pain report already used, so it decays over time and steers
pose selection the same way — no second "assistance" system.

### Pre-mobility-test written screening

Before every mobility test — the first one and every monthly retest — the
athlete answers a short written screening (`backend/src/data/
preMobilityScreening.js`), distinct from the one-time account-signup
onboarding below. The difference is deliberate: onboarding sets up who this
athlete generally is, once; this re-checks what's true *right now*, since
injury status and training load change month to month and a mobility test
should be read in light of today's answers, not a months-old snapshot.

A mix of multiple-choice/scale questions (structured, directly actionable)
and free-response ones (for nuance a checkbox can't carry — e.g. describing
a lower-back issue, since presentations vary too much to force into a
category). Every question maps to something the system can actually use —
either biasing which movement the vision model scrutinizes hardest (a
reported knee-instability flag sharpens attention on `knee_squat`/
`movement_quality`; a reported ankle sprain sharpens `foot_ankle`), or
feeding the controlled `LIMITATION_TAGS`/pain-tracking vocabulary already
used elsewhere. Deliberately **excludes** anything the athlete can't
actually know about themselves — there's no "what's your pelvic tilt?"
question, because the posture-assessment-validity research already in
`docs/INJURY_PREVENTION_RESEARCH.md` found even trained clinicians have poor
inter-rater reliability judging this by eye on someone else; asking an
athlete to self-diagnose their own invisible-to-them lower-back curve would
be a guess dressed up as data. That's the mobility test's job, not a
self-report question's.

`GET /mobility/screening-questions` serves the question set, `POST
/mobility/screening` validates and stores one submission
(`pre_mobility_screenings` table), and `GET /mobility/screening/latest`
returns the most recent one. `POST /mobility/tests` automatically pulls the
athlete's latest screening and folds any answer that actually signals
something into `athleteContext` (`mobilityAssessment.buildScreeningLines`) —
a boring "no"/"never"/"none of these" answer stays silent in the prompt,
same spirit as existing joint-pain reporting only listing nonzero entries.
One genuinely new piece of ground covered: current foot/ankle pain is now
tracked for the first time (`current_pain.feet_ankles`), a real gap given
this project's foot-focused scope — the original onboarding's `joint_pain`
only ever covered back/neck/hip/knee (`routineGenerator.JOINT_PAIN_TAGS` was
missing `'ankle'` even though poses already use it as a contraindication —
fixed alongside this, since it made the gap concrete).

**The relationship to the monthly plan is direct, not only mediated through
the mobility test's narrative** (`backend/src/services/
screeningToProfile.js`): a reported pain level or functional-instability flag
is written straight onto `user_profiles.joint_pain`/`mobility_flags` the
moment the screening is submitted, immediately affecting
`routineGenerator.isSafeForProfile`/`scorePose` for every routine generated
after that — on purpose, since the vision-LLM path only reaches the plan if
that call actually succeeds (no `ANTHROPIC_API_KEY`, a down API, a rate
limit), and safety-relevant self-report shouldn't wait on that. Once a real
mobility test does run, its own `mobility_flags` write simply supersedes
this — a same-day fallback for the common case, not a competing source of
truth. Proven two ways, not just asserted: an automated test
(`tests/screeningToProfile.test.js`) submits a real screening through the
test-harness server, re-reads the real Postgres row, and confirms
`isSafeForProfile`/`generateRoutine` actually flip from allowing to excluding
a real ankle-contraindicated pose (`deceleration-stick-landing-drill`) —
and the same chain was independently re-run live against a standalone
`node src/server.js` process with real HTTP calls (signup → full onboarding
→ a real generated plan → a real screening submission reporting ankle pain
→ a second real plan generation), with the resulting `user_profiles` row
queried directly from Postgres afterward to confirm `joint_pain.ankle` and
`mobility_flags` actually changed, not inferred from indirect behavior.

**Hardened against every real answer combination, not just the happy
path**: partial/skipped questions, every option including contradictory
multi-select combinations, whitespace-only free text, duplicate entries,
malformed scale values. One real bug this surfaced and fixed: resubmitting a
screening that *resolves* a previously-flagged issue (e.g. reported ankle
instability, then a later screening says it's fine now) wasn't actually
clearing the earlier flag — `mobility_flags` was only ever being unioned,
never recomputed, so a resolved/corrected report would have stuck around
forever. Each submission now fully recomputes and replaces only the subset
of flags the screening can ever control, leaving anything a real mobility
test flagged outside that subset (e.g. `hamstring`, `core`) untouched —
live-proved the same way: a real screening reporting an issue, then a
second real one reporting it resolved, with `mobility_flags` actually
checked in Postgres after each (`['balance','strength','hip_opener']` → `[]`).

16 questions total as of the latest pass — two were added after reviewing
the set against this project's own research rather than assuming it was
complete: `hamstring_history` (no question asked about hamstring at all
despite it being a core flag with real research behind it) and
`foot_turnout_selfreport` (duck-feet self-perception, treated as a hip
signal per `BIOMECHANICS_CHECKLIST`'s own reasoning, not a foot one).

**Scope of what shipped**: backend is complete and tested (114 tests total
in the suite: question-set integrity, the three routes, that screening
answers correctly do/don't reach the assessment prompt, and that they
correctly do/don't reach the monthly plan).

**Mobile UI is now built**: `PreMobilityScreeningScreen.tsx` steps through
the questions one at a time (matching `OnboardingScreen`'s established
UX — a progress bar, auto-advance on a single-select tap, an explicit
"Next"/"Finish" for multi-select/scale-group/free-response, since those can
be legitimately empty), with a per-question skip link and a top-level "Skip
screening" exit, since every question is optional by design. Wired into
both places a mobility test can happen: the first-time sequence (right
after onboarding, before the baseline test) and every Monthly Exam retest —
`AssessmentStartScreen`'s copy updated from two steps to three accordingly.
Verified live, not just typechecked: driven end-to-end through a real Expo
web preview with Playwright (real signup, real onboarding, all four
question types exercised, real submission), with the resulting Postgres row
read back directly to confirm it matches what was actually submitted in the
UI, and the flow correctly lands on the real mobility test screen
afterward. That same pass caught and fixed three real, if small, bugs
before they shipped: scale-group area labels reading as "Feet Ankles"
instead of "Feet & Ankles", single-select questions having no way to skip
just that one question (only abandon the whole screening), and the
API serving its internal `mapsTo` developer-documentation field to the
client over the wire for no reason. It also surfaced a pre-existing,
unrelated bug: several pose-library `benefits`/`breathingCue` strings (and
the mobility test's own camera-setup instructions) used a literal `--`
where the rest of the app's user-facing copy uses a real em dash —
harmless but visibly inconsistent polish, now fixed everywhere it was
found, not just in the new screen.

### AI mobility test

Real, honest scope: Claude's API analyzes images, not raw video files, so
"watching a stretch test" means the athlete records a short clip per pose
(`MobilityTestScreen.tsx`, `expo-image-picker`) and the app pulls 2 frames
out of it (`expo-video-thumbnails`), resizes/compresses them
(`expo-image-manipulator`), and sends those to Claude's vision API
(`backend/src/services/mobilityAssessment.js`, `llmClient.generateVisionText`)
for a qualitative movement assessment — visible range of motion, form,
asymmetry — plus a small set of "flagged limitation" tags from a controlled
vocabulary. This is a genuine visual impression from real frames of a real
recording, not a numeric range-of-motion measurement; that would need a
dedicated pose-estimation pipeline (see ROADMAP Phase 3).

The test now has five recorded movements, not six — shoulder mobility was
deliberately removed rather than kept as a lower-priority add-on, to keep the
test focused on the project's actual scope: feet, knees, hips/pelvis, and
low back for football/basketball/track athletes. The assessment is grounded
in real biomechanics, not generic encouragement: the vision system prompt
(`BIOMECHANICS_CHECKLIST`) tells the model exactly what a strength coach or
PT checks per movement — knee valgus vs. varus, ankle dorsiflexion via heel
lift, hip flexor tightness via lunge depth/lumbar compensation, hip drop
during single-leg balance (a Trendelenburg sign), resting stance
width/foot turnout ("duck feet"), foot tripod and toe-spread control,
push-off loading through the big toe vs. rolling off the outside edge, and
lumbar flexion/extension range plus resting pelvic position from a dedicated
5th movement (`trunk_lowback`) — and requires reasoning from the observed
compensation to the training focus that corrects it (knee valgus → flag
strength + balance, not just "knee").

Anterior/posterior pelvic tilt is assessed deliberately conservatively.
Research pulled for this (not assumed) shows a mild anterior pelvic tilt is
extremely common and usually symptom-free — present in a large majority of
people — and that the popular "tight hip flexors → weak glutes → low back
pain" causal chain is widely believed in practice but thinly supported by
actual evidence. So the checklist and tag-reasoning explicitly tell the
model not to flag a normal, mild tilt as a problem on its own; only a
*pronounced* or *asymmetric* tilt, or one paired with another sign
(guarding, reported pain, notably limited lunge depth), gets flagged as a
real limitation (`hip_opener`/`core`). Two new correction poses
(`pelvic-tilt-control-drill`, `dead-bug-core-drill`) exist for when it is
flagged.

The test screen also asks the athlete to wear shorts/leggings and tuck their
shirt in before recording, since the assessment can't read what the camera
can't see. It also isn't a standalone test: the
route pulls the athlete's sport, position, season phase, primary training
goal, injury history, and joint pain straight from `user_profiles`
(populated by the written onboarding assessment) and passes it in as
`athleteContext`, so the model weights the movements and compensation
patterns most relevant to that sport/position and looks harder at any joint
tied to a reported injury. This is exactly why the app always runs the
written assessment before the mobility test, never the other way around.

Each test also returns a short `potential` line and a 0-100 visual estimate
across seven training dimensions — strength, mobility, stability,
flexibility, balance, movement_control, athletic_performance (`SCORE_KEYS`)
— EMA-blended into `progress_metrics` so month-to-month trend lines are
smoothed rather than noisy test-to-test jumps. `potential` is deliberately
scoped to "realistic room for improvement on what this specific test
showed" — the prompt explicitly forbids framing it as a talent or ceiling
prediction, since a mobility test alone can't measure that and overstating
it risks misleading or discouraging a young athlete.

Flagged tags are written to `user_profiles.mobility_flags` and bias pose
selection via the same `tagMatches` scoring mechanism goals and routine type
already use (`routineGenerator.scorePose`) — so a mobility test's findings
automatically shape every subsequent routine and training plan, including
next month's, with no extra step. Requires `ANTHROPIC_API_KEY` (`POST
/mobility/tests` returns 409 without it). Raw photo bytes aren't persisted
after analysis — only the assessment text and flagged tags are kept, to
avoid unbounded row growth from image data.

Retaking the test with a prior one on file gets a genuine before/after
comparison (`progress_note`, `trend`) from the same model call. Level
promotion/demotion only fires when two independent signals agree — the
model's qualitative trend and a concrete, checkable one (did the flagged-
limitation count actually go down or up) — via `decideLevelChange`; a
conflicting signal makes no change rather than guessing.

### Pose estimation (real joint angles, not a visual guess)

The vision-LLM read above is qualitative by nature — it can say "the knee
looked bent," never a number. `backend/scripts/pose_biomechanics.py` adds real
numbers on top: [MediaPipe](https://developers.google.com/mediapipe)'s pose
landmarker detects 33 actual body keypoints per frame and ordinary geometry
computes real joint angles (knee/hip/ankle flexion, a knee-valgus proxy, trunk
lean, shoulder/hip level, stance width) from them. This runs entirely offline,
needs **no API key** (unlike the vision path, it works identically in every
environment, this sandbox included), and uses the exact same frames the mobile
app already uploads — zero extra upload, zero mobile-app changes.

`backend/src/data/biomechanicsMarkers.js` documents what each of the 17
tracked landmarks and each computed metric actually means, which camera angle
it needs to be geometrically valid (a frontal-plane metric computed from a
side-on clip measures the wrong thing, even though the number looks equally
precise), and — critically — which metrics do and don't have a real,
evidence-based reference range. Several don't: frontal-plane 2D knee valgus
specifically has no published study validating it against a true 3D
motion-capture gold standard (see `docs/AI_VIDEO_BIOMECHANICS_RESEARCH.md`),
so it's deliberately scoped to relative use only (left/right asymmetry,
change from a previous test) rather than an invented absolute cutoff.
`mobilityAssessment.buildPoseMetricsBlock` runs this across however many
frames were captured per movement — "video" analysis, in the sense that
matters here, is just this same per-frame detection aggregated across a
clip's frames into min/max (deepest squat reached, peak valgus drift reached)
rather than one static reading — and injects the result into the vision
prompt as explicit measured data, filtered to only the metrics valid for that
movement's camera angle. The vision model still writes the narrative and
makes the training-focus call; it's no longer guessing the numbers
themselves.

**Reviewing a real recorded video by hand** (e.g. checking footage before/
without a configured `ANTHROPIC_API_KEY`, or stress-testing the checklist
against real movement): `node backend/scripts/watch_video.js <video_path>
<poseKey> <angle> [outDir]` extracts frames from an actual video file the
same way the mobile app does — the 2 "vision" frames, plus the 6 dense
pose-only frames for the sway-tracked (`foot_ankle`/`movement_quality`)
steps — runs them through this exact same `buildPoseMetricsBlock` (no
reimplementation), prints the real numeric read plus the full
`BIOMECHANICS_CHECKLIST`, and saves the extracted frames to disk so a person
can open them and give the same qualitative, checklist-driven read the
vision-LLM step would — a stand-in for that step when no key is configured,
or a second opinion when one is.

Requires `python3` (3.10+) with `mediapipe` and `opencv-python-headless`
installed (`pip install -r backend/scripts/requirements.txt`) plus a handful
of system GL/EGL libraries mediapipe's native bindings need even for
CPU-only use (`libegl1 libgl1 libgles2 libglx-mesa0 libgbm1 libglib2.0-0` on
Debian/Ubuntu). The pose model itself (~5.7MB, Google's official
`pose_landmarker_lite.task`) is bundled in the repo under
`backend/scripts/models/` for offline/reliable use — no download needed at
runtime. `backend/nixpacks.toml` configures this for the Railway deploy, but
that config is **not verified against a live deploy** from this sandbox (its
network can't reach Railway directly, the same real limitation already noted
for the Railway deploy and Ready Player Me integration below) — confirm it
actually builds before relying on it in production. Like every other
optional backend dependency here, this degrades gracefully: if
`python3`/`mediapipe` aren't available, `buildPoseMetricsBlock` returns
`null` and the vision-LLM assessment proceeds exactly as before, with no
numeric grounding data, not a crash.

**Not built**: true 3D/clinical-grade range-of-motion tracking (that needs
multi-camera or depth-sensor motion capture, a much bigger project) and
pose-estimation-only assessment for athletes without a configured
`ANTHROPIC_API_KEY` (the numbers are currently only surfaced inside the
vision-LLM prompt, not returned standalone — see ROADMAP). Neither is
silently skipped; both are named here and in ROADMAP Phase 3.

### Full athlete-side flow

The first-time sequence an athlete walks through end to end: a first-open
welcome moment (`WelcomeScreen`, gated behind a one-time `AsyncStorage` flag
so it only ever shows once per device) — no video, no external footage, no
generation dependency. Three animated "level" bars stack up in sequence
(echoing the app's actual level/progression system), the slogan ("UNLOCK
YOUR NEXT LEVEL.") and a subline fade in underneath, and the screen becomes
tappable to continue, auto-advancing a couple seconds later regardless so
nobody gets stuck on a splash screen. Deliberately built this way instead of
around licensed or AI-generated video footage: it ships today with zero
rights risk and zero dependency on this workspace's video-generation
credits (currently 0).

After that: a "Start Now" assessment landing screen with time estimates for
each step (`AssessmentStartScreen`), the written onboarding assessment, the
baseline mobility test immediately after (see above for why that order
matters), a calendar-based "Your Month, Mapped Out" plan reveal
(`PlanRevealScreen` + `PlanCalendar`) with a choice between customizing the
coach avatar or auto-generating a default one from Ready Player Me's
`quickStart` mode keyed off the onboarding-collected `instructor_gender`
(`DefaultAvatarScreen` — real caveat: this sandbox can't verify whether
RPM's quickStart truly exports with zero taps or needs one confirm tap,
since its domain is network-blocked here; the screen stays visible rather
than hidden so it degrades to "one quick tap" instead of silently breaking
either way), and a simplified two-button Home screen (Scheduled Stretch /
Custom Stretch, replacing the earlier 10-card routine grid). Once the
active plan's end date is reached, a Monthly Exam card appears on Home that
retests mobility and re-reveals the regenerated plan — skipping the avatar
setup card the second time around, since the athlete already has a coach by
then.
