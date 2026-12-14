# Roadmap

## Phase 1 — Foundation (this build)
- [x] Postgres schema: users, profiles, poses, routines, sessions, session logs, meditations, progress
- [x] Auth (email/password + JWT)
- [x] AI onboarding interview engine (adaptive, follow-ups, full field set from spec)
- [x] Routine generation engine (personalized, pose library, style/equipment/injury aware)
- [x] Adaptation engine (feedback → future routine adjustment)
- [x] Meditation script generator
- [x] Progress dashboard aggregation
- [x] Integration tests against real Postgres
- [x] Mobile app shell (Expo): onboarding, home, session player, progress

## Phase 2 — Depth
- [x] Real LLM integration — pluggable (`llmClient.js`), meditation scripts get real
      variety once `ANTHROPIC_API_KEY` is set, falls back to templates without it.
      Onboarding conversation phrasing is still templated (a smaller, lower-value swap
      to make later using the same client).
- [x] Expand pose library beyond seed set (137 poses + 18 pranayama, full taxonomy)
- [x] Staged routine sequencing (warm_up/build/peak/cooldown) + hard difficulty cap
- [x] Smart notification suggestions (streak risk, stress, re-engagement, recovery)
- [x] Push notification delivery via Expo's push service — no APNs/FCM credentials of
      our own needed. Real caveat: Expo Go (SDK 53+) can't receive remote push, only a
      development/production build can — verified the registration code path is
      crash-safe on web/no-device, not end-to-end device delivery (needs `eas build`).
- [x] Manual heart-rate entry on session completion (wearable sync — HealthKit/Google
      Fit — is still real native work, not attempted here)
- [x] Social: friends + streak leaderboard — friend requests by email, accept/decline,
      a leaderboard scoped to accepted friends only (verified two-account flow live in
      a browser). Challenges, an instructor marketplace, and live classes remain out of
      scope — genuinely large product features, not reasonable to fake.

**Phase 2 is now complete.** Everything above works without any external account beyond
what's already set up (Postgres). Where a feature has a real external dependency
(`ANTHROPIC_API_KEY` for LLM variety, an EAS build for push delivery to a physical
device, Health/Google Fit accounts for wearable sync), the integration point is built
and documented so supplying that credential is the only remaining step — see each
bullet above and the relevant `.env.example` / README section.

## Phase 2.5 — Onboarding polish
- [x] Backend hardening: helmet security headers, rate-limited `/auth`, fail-fast on a
      missing `JWT_SECRET` in production
- [x] Warmer onboarding question copy + a progress bar (`answered`/`total`) on every
      in-progress question
- [x] Practice-level assessment (`levelAssessment.js`) computed from experience,
      fitness, flexibility, and mobility answers, safety-capped to "Rooted Beginner"
      when current pain/injury is reported regardless of experience
- [x] Post-onboarding reveal screen: shows the computed level and immediately
      generates a tailored first class (reuses the existing `custom` routine
      generator), with a one-tap "Start my first class" CTA
- [x] Reminders opt-in on the reveal screen, wired into the existing notification
      sweep so it only fires within the user's preferred practice-time window
      (`workout_schedule.preferredTime`, already collected). Caveat: gating runs on
      server UTC hour since no per-user timezone is stored yet — best-effort, not a
      precise local-time schedule.

## Phase 4 (partial) — Avatar
- [x] 3D avatar rendering + customization — real face/hair/outfit customization
      and 3D rendering via Ready Player Me (embedded WebView creator) +
      `<model-viewer>` for display, GLB URL persisted on the profile. Not
      verified end-to-end from the sandbox this was built in (its domains are
      network-blocked there) — needs a live device/browser check. Purchasable
      designer-inspired clothing and a currency/store layer are explicitly
      deferred — real legal exposure (trademark/trade dress) and product scope
      that need a dedicated design pass, not bundled into this foundation.

## Phase 3 — Sensing
- [ ] On-device pose detection (MoveNet/BlazePose) in mobile app
- [ ] Live form scoring UI + corrective cue overlay
- [ ] Reference-pose angle authoring pipeline (`poses.pose_reference_angles`)

## Phase 4 — Avatar & environments
- [x] 3D avatar rendering + customization (see Phase 4 (partial) above)
- [ ] Voice synthesis + coaching personality selection
- [ ] Immersive environments (visuals + ambient audio mixer)

## Phase 5 — Platform
- [ ] Native iOS/Android shells (or React Native → native modules as needed)
- [ ] Music service OAuth integrations
- [ ] Instructor marketplace, live classes
- [ ] Premium billing/entitlements

## Phase 6 — Athletic programs (B2B2C pivot)
- [x] Org/coach/athlete data model (`organizations`, `org_memberships`) — a
      coach owns an organization and sees only that organization's athletes;
      row-level checks enforce a non-coach (or a coach of a different org)
      can't read another program's roster
- [x] Athletic identity in onboarding — sport, position, season phase, and
      primary training goal, conditionally asked only when a sport is
      reported (the general consumer onboarding is unaffected)
- [x] Strength-building yoga routing — primary training goal maps to an
      existing strength/power/recovery/mobility routine type
      (`data/routineTypes.js` already had these; no new pose-scoring logic
      needed)
- [x] Coach dashboard (mobile app, works on web via `react-native-web`):
      roster list + per-athlete questionnaire results and latest AI-generated
      training. Coach accounts skip athlete onboarding entirely.
- [x] Demo data generator (`seedDemoAthletes.js`) — 12 simulated athletes
      through the real signup/onboarding/level-assessment/routine-generation
      pipeline, for sales demos
- [ ] Self-serve org creation / athlete enrollment (invite code, roster
      import) — currently a coach only gets an org via the seed script or a
      direct `POST /orgs` call; no UI for it yet
- [x] Monthly training plans — a ~30-day calendar scheduled on the athlete's
      actual reported available days (not a guessed pattern), each day's
      routine generated lazily so it reflects same-day check-ins
- [x] Daily check-ins — soreness reports feed straight into the existing
      adaptation engine (`applyFeedback`), reusing its soreness-penalty
      scoring rather than a second parallel system
- [x] Open-ended, fill-in-the-blank onboarding — free-text answers parsed by
      an LLM into the same structured values the rest of the app already
      relies on, with strict validation (an answer the model can't
      confidently map is rejected and re-asked, never silently guessed).
      Requires `ANTHROPIC_API_KEY`; falls back to the existing multiple-
      choice/scale UI with no regression when unset (`aiModeEnabled` flag
      from `/onboarding/start`)
- [x] AI mobility test — the athlete records a short video per stretch pose;
      the app extracts 2 frames per clip (`expo-video-thumbnails` +
      `expo-image-manipulator` for resize/compress) and sends them to
      Claude's vision API (`mobilityAssessment.js`) for a qualitative
      movement assessment plus a controlled set of "flagged limitation"
      tags. Those tags are written to `user_profiles.mobility_flags` and
      bias pose selection in `routineGenerator.scorePose` — the same
      `tagMatches` mechanism goals/routine-type already use — so every
      future routine or training-plan generation (including next month's
      plan) automatically leans into what the test found. Real scope
      limit, stated plainly: Claude analyzes images, not raw video, so
      this is a qualitative visual impression from a couple of frames, not
      numeric range-of-motion measurement — that still needs a dedicated
      pose-estimation pipeline (Phase 3) if ever wanted. Requires
      `ANTHROPIC_API_KEY`; returns 409 without it. Raw photo bytes are not
      persisted (avoids unbounded row growth) — only the assessment text
      and flagged tags survive per test.
- [x] Mobility test grounded in the written assessment, not standalone — the
      route pulls the athlete's sport, position, season phase, primary
      training goal, injury history, and joint pain straight from
      `user_profiles` (populated by onboarding) and passes it into
      `assessMobility` as `athleteContext`. The vision system prompt uses it
      to weight which compensation patterns matter most for that sport/
      position and sharpen scrutiny around any joint tied to a reported
      injury, rather than assessing the movements in a vacuum — this is why
      the written assessment is step 1 and the mobility test is step 2, not
      the other way around.
- [x] Named biomechanics checklist (`BIOMECHANICS_CHECKLIST` in
      `mobilityAssessment.js`) drives the vision assessment with the actual
      criteria a strength coach/PT would check per movement — knee valgus vs.
      varus, ankle dorsiflexion via heel lift, scapular winging, hip flexor
      tightness via lunge depth/lumbar compensation, single-leg balance hip
      drop (Trendelenburg sign), etc. — and reasons from the observed
      compensation to the training focus that corrects it (e.g. knee valgus
      → flag strength + balance, not just "knee"), not a generic body-part
      checklist.
- [x] Expanded checklist + 6th movement for foot/gait/trunk corrections —
      resting stance width and foot turnout ("duck feet"), foot tripod and
      toe-spread control, push-off loading through the big toe vs. the
      outside edge of the foot, and a dedicated `trunk_lowback` movement
      (toe touch, backward arch, side-to-side rotation) for lumbar
      flexion/extension range and trunk rotation — none of these existed in
      the original 5-movement test. `MobilityTestScreen` now also tells the
      athlete to wear shorts/leggings and tuck their shirt in before
      recording, since the assessment can't read what the camera can't see
      (no enforcement beyond the instruction — a real, stated limit, not
      silently ignored).
- [x] Conservative "potential" output (`mobility_tests.potential`) — one to
      two sentences on realistic room for improvement based specifically on
      what that test showed. Deliberately never framed as a talent or
      ceiling prediction, since a mobility test alone can't measure that and
      overstating it risks misleading or discouraging a young athlete.
- [x] Seven-dimension monthly progression scoring — strength, mobility,
      stability, flexibility, balance, movement_control, athletic_performance
      (`SCORE_KEYS`), each a 0-100 visual estimate from the same model call,
      EMA-blended into `progress_metrics` (`recordMobilityScores`) so the
      trend is smoothed rather than noisy test-to-test jumps.
- [x] Full athlete-side flow rebuild end to end: a first-open welcome moment
      (`WelcomeScreen`, gated behind a one-time `AsyncStorage` flag) —
      deliberately built with no video, no external footage, and no
      generation dependency after an earlier video-based approach was
      dropped: three animated "level" bars stack up in sequence (echoing the
      app's real level/progression system), the slogan ("UNLOCK YOUR NEXT
      LEVEL.") and a subline fade in underneath, then the screen is tappable
      to continue and auto-advances a couple seconds later either way. Ships
      today with zero rights risk and zero dependency on this workspace's
      video-generation credits (currently 0). Then: a
      "Start Now" assessment landing screen with time estimates
      (`AssessmentStartScreen`), the baseline mobility test running
      immediately after the written assessment completes, a calendar-based
      "Your Month, Mapped Out" plan reveal (`PlanRevealScreen` +
      `PlanCalendar`) with a choice between customizing the coach avatar or
      auto-generating a default one from Ready Player Me's `quickStart` mode
      keyed off the onboarding-collected `instructor_gender`
      (`DefaultAvatarScreen` — real caveat: whether RPM's quickStart truly
      exports with zero taps versus one confirm tap isn't verifiable from
      this sandbox, since its domain is network-blocked here; the screen
      stays visible rather than hidden so it degrades to "one quick tap"
      instead of silently breaking either way), a simplified two-button Home
      screen (Scheduled Stretch / Custom Stretch, replacing the old 10-card
      routine grid), and a Monthly Exam entry point that appears once the
      active plan's end date is reached, retests mobility, and re-reveals
      the regenerated plan (skipping the avatar setup card the second time
      around, since the athlete already has a coach by then).
- [x] Monthly retest + rank up/down cycle — retaking the mobility test with
      a prior test on file gets a genuine before/after comparison
      (`progress_note`, `trend`) from the same model call, not a separate
      pass. Promotion/demotion (`levelAssessment.stepLevel`) only fires when
      two independent signals agree — the model's qualitative trend AND a
      concrete, checkable one (did the flagged-limitation count actually go
      down or up) — via `decideLevelChange`; a conflicting signal (e.g. the
      model says "improved" but flags went up) makes no change rather than
      guessing. The new level immediately shapes the next plan/routine
      generated, and the coach dashboard surfaces the athlete's latest
      trend + assessment (`GET /orgs/:id/athletes/:userId` →
      `latestMobilityTest`).
- [x] Scope narrowed to feet/knee/hip-pelvis/low-back for football,
      basketball, and track athletes (per direct product decision) —
      shoulder mobility removed from the mobility test entirely (now 5
      movements, not 6) rather than kept as a lower-priority add-on, since
      it's outside this focus.
- [x] Anterior/posterior pelvic tilt assessment, calibrated against real
      research rather than assumption — a WebSearch pass on pelvic tilt/hip
      flexor/low-back-pain literature found that a mild anterior tilt is
      extremely common and usually symptom-free (present in a large
      majority of people), and that the popular "tight hip flexors → weak
      glutes → low back pain" causal chain is widely believed in practice
      but thinly evidenced. `BIOMECHANICS_CHECKLIST`'s hip and
      `trunk_lowback` bullets and the LIMITATIONS tag-reasoning were written
      first, then rewritten after that finding so the model is explicitly
      told not to flag a normal, mild tilt as a problem — only a
      *pronounced* or *asymmetric* tilt, or one paired with another sign
      (guarding, pain, limited lunge depth), gets flagged. Two new
      correction poses added for when it is flagged: `pelvic-tilt-control-
      drill` (supine posterior-tilt activation to find neutral) and
      `dead-bug-core-drill` (anti-extension core control under limb
      movement).
- [x] Fixed a real, previously-undiscovered bug in
      `sorenessParser.js`'s `SORENESS_AREAS`: it used no-space compound
      names (`hipflexors`, `innerthighs`, etc.) that never matched any pose
      in the library, which actually uses spaced names (`'hip flexors'`,
      `'inner thighs'`, etc.). This meant soreness reports on any
      compound-word area could never bias pose selection via
      `routineGenerator.scorePose`'s `isSore` check, while single-word
      areas worked fine. Rewrote `SORENESS_AREAS` to the real vocabulary and
      verified every entry now has at least one matching pose.
- [x] Pose library grown 137 → 155, focused on the narrowed scope: hip
      flexor/adductor/IT-band/quad length work, calf/soleus/ankle
      dorsiflexion drills, foot tripod/arch activation, hip internal
      rotation, narrow-stance and knee-tracking alignment drills, and the
      two pelvic-tilt/core-control drills above.
- [x] Non-contact injury prevention research pass (deceleration/cutting,
      jump-landing, hamstring eccentric strength, FIFA 11+/neuromuscular
      training evidence) — see `docs/INJURY_PREVENTION_RESEARCH.md` for the
      full findings and sources. Concretely: the `movement_quality`
      biomechanics checklist and LIMITATIONS tag-reasoning now check
      knee-bend depth and dynamic valgus *during the direction change*
      specifically (distinct from the static squat test), plant-foot strike
      pattern, and lateral (not forward) trunk lean during the cut — these
      are the actual evidence-backed non-contact ACL risk markers, not
      generic "watch their balance" language. Added two new strength drills
      the pose library had no equivalent of: `nordic-hamstring-curl`
      (eccentric hamstring strength — the one clearly evidence-backed lever
      for hamstring-strain prevention) and `deceleration-stick-landing-drill`
      (rehearses the deep-knee-bend, knee-aligned, quiet landing pattern the
      literature associates with lower injury risk). Pose library now at
      157. Deliberately did *not* add sprint-mechanics-based assessment
      criteria — the hamstring-injury/sprint-mechanics link is explicitly
      unsettled in the literature itself, not just under-researched here.
- [ ] Seat/roster-based billing for programs — deferred pending a pricing
      model decision (seat-based vs. flat program license)
- [x] Researched ankle dorsiflexion specifically (foot intrinsic-muscle
      strength literature came back thin — a genuine evidence gap, not
      something found and skipped) — multiple reviews tie a dorsiflexion
      range *deficit* to real injury risk: ankle sprain, Achilles
      tendinopathy, metatarsal stress fracture, and patellar tendinopathy,
      mechanistically via increased knee-valgus displacement and higher
      peak ground-reaction forces during landing/squatting/step-down (the
      body borrows range from the knee/hip when the ankle can't supply
      enough). Concentric dorsiflexion strength was a risk factor in female
      athletes specifically, not males, in the one meta-analysis that
      tested it. This directly strengthens (not just validates) the
      existing `foot_ankle`/`knee_squat` checklist bullets, which already
      called out heel lift as a dorsiflexion proxy.
  - **Found and fixed a real bug this surfaced**: four calf/ankle poses
    added earlier this session (`standing-calf-stretch`,
    `soleus-wall-stretch`, `ankle-dorsiflexion-drill`,
    `kneeling-plantar-stretch`) had empty `focusTags`, meaning they could
    never actually be surfaced by a flagged mobility limitation despite
    existing for exactly that purpose — a gap of the same shape as the
    soreness-vocabulary bug above. Added a new `ankle_mobility` tag to
    `LIMITATION_TAGS`, tagged all four poses with it, added LIMITATIONS
    tag-reasoning for heel lift/restricted dorsiflexion, and wired it into
    the `mobility` goal category map and the general mobility routine
    types so it's reachable from both the mobility-test and the
    written-onboarding paths, not just one.
- [x] Researched postural assessment validity ("good vs. bad posture"
      comparison standards) — found there is no single validated "ideal
      posture" standard to compare athletes against: visual judgment of
      lumbar lordosis/kyphosis against a plumb line has poor validity
      against actual radiographs (one classic study: correct on only 9 of
      96 trials) and inter-rater reliability is often poor even when
      intra-rater reliability is fair. This is a direct caution against
      ever building a rigid "this is what the ideal body should look like"
      comparison claim — it reinforces the same conservative, qualitative,
      flag-only-the-pronounced-deviation approach already taken for pelvic
      tilt and the FMS-validity finding above, rather than introducing a
      new, differently-shaped overclaim.
- [x] **Real pose estimation shipped** — `backend/scripts/pose_biomechanics.py`
      (MediaPipe pose landmarker, CPU-only, no API key, bundled model file)
      detects 33 real body keypoints per frame and computes actual joint
      angles (knee/hip/ankle flexion, a knee-valgus proxy, trunk lean,
      shoulder/hip level, stance width) from the exact same frames the app
      already uploads. `backend/src/data/biomechanicsMarkers.js` documents
      every landmark/metric's meaning, which camera angle it needs, and
      (honestly) which metrics have no validated reference range — frontal
      knee valgus specifically does not, per `AI_VIDEO_BIOMECHANICS_RESEARCH.md`,
      and is scoped to relative/comparative use only rather than an invented
      cutoff. `mobilityAssessment.buildPoseMetricsBlock` aggregates across a
      movement's frames (min/max — deepest point, peak drift) and injects the
      result into the vision prompt as explicit measured data, filtered to
      only the metrics geometrically valid for that movement's camera angle.
      7 new tests (`tests/poseEstimation.test.js`, using a bundled real
      MediaPipe sample image fixture, not a mock) cover real detection,
      graceful degradation on a blank/corrupt image, and the per-movement
      metric filtering; caught and fixed a real inverted-vector bug in the
      trunk-lean calculation during testing (an upright torso was reading
      ~178° instead of ~2°) before it shipped. `backend/nixpacks.toml` adds
      the Railway build config for this, but — stated plainly, not glossed
      over — it is **not verified against a live deploy** from this sandbox.
- [ ] Decouple pose-estimation from vision-LLM availability — `assessMobility`
      currently gates on `ANTHROPIC_API_KEY` before ever computing pose
      metrics, even though pose estimation itself needs no API key. In an
      environment with no key set (this sandbox included, during any real
      test), the numeric data is never computed even though it could be.
      Scoped out of the batch above to keep its blast radius to what's been
      fully tested; tracked here as the clear next step.
- [ ] Denser/motion-aware frame sampling per movement (currently 2 static
      frames) — `docs/AI_VIDEO_BIOMECHANICS_RESEARCH.md`'s "option 1":
      raises the odds the captured frames actually contain the ~50-100ms
      high-risk instant of a cut/landing, benefiting both the vision-LLM
      read and the new pose-estimation layer. A real, separate change to
      `extractVideoFrames.ts`/`.web.ts` and capture frame rate, not done
      in this batch.
- [x] **Pre-mobility-test written screening, backend complete** — a short
      questionnaire (`backend/src/data/preMobilityScreening.js`, 14
      questions, mixed multiple-choice/scale/free-response) taken before
      every mobility test, not just once at signup, since injury status and
      training load change month to month. Every question maps to a real
      downstream use (biasing which movement the vision model scrutinizes,
      or the controlled tag/pain vocabulary already in place) and none asks
      the athlete to self-diagnose something only a trained eye or the
      mobility test itself could judge (no pelvic-tilt self-report, per the
      posture-assessment-validity finding above). `GET
      /mobility/screening-questions`, `POST /mobility/screening`, `GET
      /mobility/screening/latest`; `POST /mobility/tests` automatically
      folds the latest screening into `athleteContext`
      (`buildScreeningLines`) — a boring answer stays silent in the prompt,
      same spirit as existing joint-pain reporting. New ground covered:
      current foot/ankle pain is tracked for the first time
      (`current_pain.feet_ankles`), closing a real gap (the original
      onboarding's `joint_pain` only covered back/neck/hip/knee). 12 new
      tests; also verified live against a real running server and real
      Postgres instance, not just the test harness — real signup, real
      question fetch, real submission, independent re-fetch confirming
      actual persistence, and real validation rejection on bad input.
- [x] **Mobile UI for the written screening, built and live-verified.**
      `mobile/src/screens/PreMobilityScreeningScreen.tsx` steps through the
      16 questions one at a time (progress bar, auto-advance on a
      single-select tap, explicit Next/Finish for multi-select/scale-group/
      free-response, a per-question skip link plus a top-level "Skip
      screening" exit — every question is optional by design). Wired into
      both places a mobility test can happen: the first-time sequence and
      every Monthly Exam retest; `AssessmentStartScreen` updated from two
      steps to three. Verified live, not just typechecked: driven
      end-to-end through a real Expo web preview with Playwright (real
      signup → onboarding → all four question types exercised → real
      submission), with the resulting Postgres row read back directly to
      confirm it matches what was actually submitted. That pass caught and
      fixed three real bugs before shipping: scale-group labels reading as
      "Feet Ankles" instead of "Feet & Ankles", single-select questions
      having no way to skip just that one question, and the API serving
      its internal `mapsTo` dev-documentation field to the client for no
      reason. It also surfaced an unrelated, pre-existing bug: several
      pose-library `benefits`/`breathingCue` strings and the mobility
      test's own camera-setup instructions used a literal `--` where the
      rest of the app's copy uses a real em dash — fixed everywhere found
      (poses.js, mobilityAssessment.js, MobilityTestScreen.tsx), not just
      in the new screen. 114/114 backend tests passing; mobile typechecks
      clean.
- [x] **Written screening wired directly into the monthly plan**, not only
      into the mobility test's narrative (`backend/src/services/
      screeningToProfile.js`) — a reported pain level or instability flag
      writes straight onto `user_profiles.joint_pain`/`mobility_flags` the
      moment a screening is submitted, so it affects pose selection
      immediately rather than waiting on the vision-LLM call to succeed
      (which it never does in this sandbox, and won't in any environment
      with no/rate-limited/down API key). Surfaced and fixed a real,
      previously-silent gap in the process: `routineGenerator.JOINT_PAIN_TAGS`
      never included `'ankle'`, even though poses already use `'ankle'` as a
      contraindication tag — meaning a reported ankle issue could never
      exclude anything, for anyone, until now. Proven two ways: an
      automated test (`tests/screeningToProfile.test.js`) submits a real
      screening through the test-harness server and confirms
      `isSafeForProfile`/`generateRoutine` actually flip from allowing to
      excluding a real ankle-contraindicated pose; the same chain was
      independently re-run live against a standalone server process with
      real HTTP calls end to end (signup → onboarding → a real plan → a
      real screening → a second real plan), with the resulting
      `user_profiles` row queried directly from Postgres afterward to
      confirm the actual persisted values, not inferred behavior. 98/98
      backend tests passing; mobile typechecks clean (no mobile changes).
- [x] `llmClient`'s default model bumped to the flagship model (Opus),
      not a cheaper mid-tier one, now that this is headed toward a real
      sale (a school's athletic program, targeted for spring semester) —
      every call through it is either a safety-relevant judgment call or
      coaching output someone will actually act on. Still overridable via
      `ANTHROPIC_MODEL`; the cost tradeoff is stated in code and in
      README, not hidden.
- [x] **Hardened the screening for every real answer combination**, not
      just the happy path — systematically worked through the actual
      combination space rather than assuming it was fine: partial/skipped
      questions, every option (including logically contradictory
      multi-select combinations, e.g. "none of these" picked alongside a
      real injury), whitespace-only free text, duplicate multi-select
      entries, malformed scale values (wrong type, out of range, negative,
      non-finite), and — the one that found a real bug — **resubmitting a
      screening that resolves a previously-flagged issue**. That last case
      exposed that `mobility_flags` was only ever being unioned, never
      recomputed: a flag from a resolved/corrected report would have stuck
      around forever with no way to clear it short of a real mobility test
      overwriting the whole array. Fixed in
      `screeningToProfile.js`/`routes/mobility.js`: each submission now
      fully recomputes and replaces only the subset of flags the screening
      can ever control (`SCREENING_CONTROLLABLE_FLAGS`), leaving anything a
      real mobility test flagged outside that subset (e.g. `hamstring`,
      `core`) completely untouched — verified by a test that sets
      mobility-test-style flags directly and confirms a screening
      submission doesn't wipe them. 8 new tests, including a brute-force
      test that tries every declared option of every question (and, for
      multi-select, every option at once) and confirms none of it throws.
      Live-proved the trickiest case again, not just unit-tested: a real
      screening reporting an ankle/hip issue, then a second real screening
      reporting it resolved, with the actual Postgres row checked after
      each — flags went from `['balance','strength','hip_opener']` to `[]`.
      106/106 backend tests passing; mobile typechecks clean.
- [x] **Found and closed a real "we're not actually tailoring to the
      athlete" gap**: `sport`, `athletic_position`, and `season_phase` were
      collected at onboarding, stored, and already fed into the mobility
      test's AI narrative — but `routineGenerator.scorePose`, the engine
      that actually picks poses for routines and the monthly plan, never
      referenced any of them. Two athletes with the same stated goal but
      different sports got identically-scored pose selection — exactly the
      opposite of this project's actual premise. Closed for sport
      specifically (`backend/src/data/sportFocus.js`): `normalizeSport`
      does loose, case-insensitive keyword matching against this project's
      narrowed scope (football/basketball/track) since `sport` is free
      text, not an enum, falling back to `null` (today's pre-existing
      behavior, zero bias) for anything unrecognized — purely additive,
      never a regression for an athlete outside those three sports or with
      no sport reported. `SPORT_FOCUS_MAP` biases `scorePose` the same
      `tagMatches` way goals/mobility_flags already do (+2), grounded in
      this project's own non-contact-injury research (basketball's
      cutting/landing demands → `ankle_mobility`/`balance`/`strength`;
      football's stance/cutting demands → `hip_opener`/`core`/`strength`;
      track's sprint/push-off mechanics → `hamstring`/`hip_opener`/
      `ankle_mobility`). Deliberately sport-level only, not
      position-level — `athletic_position`'s free text can't be reliably
      normalized yet without real risk of misclassifying someone's actual
      position, stated as a known scope limit, not silently skipped.
      Proven two ways: an automated test confirms two identical profiles
      differing only in `sport` produce genuinely different `scorePose`
      output for the same pose, and messy real-world input ("Track AND
      FIELD") scores identically to the clean form; live-proved against the
      real server too — two real athletes, identical onboarding answers
      except sport, produced two real, differently-composed generated
      routines (36 vs. 35 poses, confirmed non-identical pose selection).
      111/111 backend tests passing; mobile typechecks clean.
- [ ] **Position-level tailoring — a known, real next step, not done.**
      `athletic_position` is free text with far more real-world variation
      than `sport` (a lineman vs. a skill-position player have very
      different movement demands within the same sport "football"), and
      reliably normalizing it needs more care than this pass gives it —
      stated here rather than attempted half-confidently.
- [x] **Two real gaps found by reviewing the screening against this
      project's own research, not just assuming it was complete**: no
      question asked about hamstring history at all, despite `hamstring`
      being a core flag and this project's own research putting real
      weight on it (eccentric strength as the one clearly evidence-backed
      lever for strain prevention, the new `nordic-hamstring-curl` drill);
      and no question asked about duck-feet/toe-out self-perception,
      despite that being a named, recurring pattern in
      `BIOMECHANICS_CHECKLIST` with its own corrective drill. Added
      `hamstring_history` (multi-select: history of strain / feels tight
      sprinting / none) and `foot_turnout_selfreport` (same never→often
      scale as the existing knee-valgus question, for consistency) — now
      16 questions total. `foot_turnout_selfreport` is treated as a hip
      signal (`hip_opener` + `strength`), not an ankle one, matching the
      checklist's own reasoning that duck-feet usually reflects hip
      rotator imbalance, not foot shape. `hamstring` was added to
      `SCREENING_CONTROLLABLE_FLAGS`, which also meant updating an
      existing test that had used `'hamstring'` as its example of "a flag
      only a real mobility test can set" — it no longer qualifies, a
      direct, visible consequence of closing the gap, not a regression.
      Named limit, stated plainly: this project's movements don't directly
      test hamstring flexibility/strength themselves (no dedicated
      hamstring movement in the 5-movement test), so this flag is
      self-report context the model is told it can't visually confirm,
      not a substitute for a real test. Proven the same two ways as
      everything else here: automated tests for each new question's exact
      flag-triggering threshold, and a live run against the real server —
      submitted a real screening reporting hamstring strain history and
      frequent duck-feet, and the real Postgres row came back with exactly
      `['hip_opener', 'strength', 'hamstring']`. 114/114 backend tests
      passing; mobile typechecks clean.
- [x] **Mobility test equipment/attire instructions made explicit** — the
      product is scoped to clients who only have a yoga mat and themselves
      (no gym, no equipment), and the "Before you start" box on
      `MobilityTestScreen` now says so directly, plus three concrete
      visibility requirements the biomechanics checklist actually depends
      on: barefoot (no socks or shoes — the foot/ankle checklist asks for
      toe-spread, big-toe loading, and arch-collapse signs that are
      invisible through footwear), shorts or pants rolled/cuffed high
      enough for the knees to be visible (broadened from "shorts or
      leggings only," which didn't account for joggers that can simply be
      rolled up), and shirt tucked in for torso alignment. The vision
      prompt side was the real gap: nothing in
      `backend/src/services/mobilityAssessment.js` ever told the model the
      athlete was asked to go barefoot, so a client who shows up in socks
      had no way of being flagged as a reliability limitation rather than
      silently scored as if the foot findings were fully visible. Fixed by
      adding an explicit instruction to the foot/ankle section of
      `BIOMECHANICS_CHECKLIST`: if footwear is visible in frame, say so and
      treat the foot/ankle findings as limited rather than scoring them
      normally. 114/114 backend tests passing; verified live — created a
      real account, drove the full written-assessment → screening →
      mobility-test flow in a real Expo web build against a real running
      backend, and screenshotted the actual rendered "Before you start"
      box to confirm the new copy displays cleanly with no truncation or
      console errors.
- [x] **Each movement now records from every camera angle that actually adds
      diagnostic value, not one fixed angle per movement** — a real, direct
      product decision, not a nice-to-have. Previously each of the 5
      movements had exactly one camera angle, which meant `knee_squat`'s own
      checklist text already asked the model to judge squat depth, trunk
      lean, and heel lift — all genuinely side-view-dependent observations —
      from a front-only clip; closing that gap, not just adding confidence,
      was the actual motivation here. Now: `foot_ankle`, `hip_mobility`, and
      `trunk_lowback` each record front + side (2 clips); `knee_squat`
      records front + side **+ a third, self-held overhead clip** (3 clips)
      specifically for the clearest possible read of knee-to-toe tracking
      and toe alignment — a direct, top-down view of this is simply better
      evidence than inferring it through a front-on 2D projection, which
      `biomechanicsMarkers.js` already documented as its weakest-validated
      metric; `movement_quality` stays front-only by design, named
      honestly, since its whole point is lateral direction-change mechanics
      a side camera can't usefully frame. 10 total clips, not 5.
      The overhead angle doesn't fit this project's "yoga mat and
      themselves, no other equipment" constraint if it required a mount or
      furniture — directly discussed with the product owner, who chose
      having the athlete hold the phone themselves (chest-to-waist height,
      angled down, ultra-wide/0.5x lens if available) over requiring a
      tripod or allowing furniture as a prop, so the equipment constraint
      holds exactly as stated. The overhead cameraSetup text explicitly
      tells the athlete to skip the step-downs for that one clip (a real
      fall-risk if attempted one-handed while filming) and do just the
      squats.
      Changes: `MOBILITY_TEST_POSES` restructured from a flat `cameraSetup`
      string per pose to an `angles: [{ angle, cameraSetup }]` array;
      `BIOMECHANICS_CHECKLIST` rewritten per movement to say which angle
      each specific finding should be read from, instead of one undifferentiated
      list; the vision prompt now names each clip's angle and tells the
      model clips repeating a movement under a different angle are the same
      movement, not a repeat, to cross-reference rather than read
      independently. `biomechanicsMarkers.js`'s `validMetricsForMovement
      (poseKey)` — which assumed one fixed angle per movement — is replaced
      by `validMetricsForAngle(angle)`, keyed directly on the angle a given
      clip actually carries; `buildPoseMetricsBlock` now groups frames by
      (poseKey, angle) instead of poseKey alone, since a frontal and a
      sagittal clip of the *same* movement need their numbers kept separate
      and labeled, not merged under one ambiguous label — this is exactly
      the ambiguity `biomechanicsMarkers.js` already warned about for its
      one 'either' metric (`trunk_lean_from_vertical_deg`), now actually
      enforced rather than theoretical. Named honestly: the overhead angle
      has no validated numeric MediaPipe metric yet (`validMetricsForAngle
      ('overhead')` returns `[]`, by design) — a top-down projection needs
      different geometry than the front/side formulas this project has, so
      that clip reaches the vision model's qualitative read only, not the
      numeric pipeline, until that's built. `POST /mobility/tests` now
      validates each photo's `angle` against that specific pose's allowed
      angles (`movement_quality` rejects `side`, for instance), and stores
      `angle` alongside `poseKey`/`mediaType`. Mobile: `MobilityTestScreen`
      flattens poses into a flat list of (pose, angle) recording steps (10
      steps, not 5), with a per-step angle badge and "Step N of 10" counter.
      114/114 backend tests passing (poseEstimation's real-MediaPipe tests
      included, not skipped — mediapipe is installed in this sandbox);
      mobile typechecks clean; `GET /mobility/test-poses` verified directly
      against a real running backend to return the exact intended angle
      list per movement; the new step UI verified live via Playwright
      against a real signup → screening → mobility-test flow, screenshotted
      showing "Step 1 of 10" / "Front view" / 10 progress dots rendering
      correctly. Not yet verified: actually recording through all 10 steps
      end-to-end in this sandbox, since headless Chromium has no real
      camera and `expo-image-picker`'s web camera capture didn't respond to
      a synthetic fake-device feed in the time spent on it — the recording
      mechanism itself is unchanged, pre-existing, iPhone-verified logic
      (per the "Recording device is an iPhone" note above), not something
      this change touched, so this is a known test-environment limitation,
      not a new unverified code path.
- [x] **Real numeric "shake"/postural-sway detection** (`postural_sway_proxy_pct`),
      requested directly — not just more camera angles, but a measurable
      read on body stability/wobble during a movement, which the checklist
      could only describe qualitatively before ("postural sway... a
      Trendelenburg-type sign") with nothing numeric behind it. A real gap:
      MediaPipe only ever saw 2 widely-spaced frames per clip, which can
      show *that* something moved between two instants but not real
      wobble/jitter — this finally implements the long-pending "denser
      frame sampling" item from `AI_VIDEO_BIOMECHANICS_RESEARCH.md` (option
      1, documented months earlier, never built until now), scoped
      specifically to where it pays off.
      Mechanism: `foot_ankle` (front + side) and `movement_quality`
      (front) — the two places in this test with an actual static
      single-leg-balance hold — now additionally capture 6 densely-spaced
      frames per clip that go **only** to local pose estimation, never to
      the vision-LLM call (`api.submitMobilityTest`'s new `poseOnlyFrames`
      parameter, validated and merged server-side in
      `buildPoseMetricsBlock`, kept entirely out of `assessMobility`'s
      `images` array) — this was a deliberate architecture choice to keep
      the real cost (vision-API tokens) flat while still getting 4x the
      frames for free, local-only MediaPipe compute. The other 7 (pose,
      angle) steps are untouched, still 2 frames, no extra recording
      burden added where sway isn't the point.
      `pose_biomechanics.py` now additionally reports each frame's
      `hip_center_xy`/`hip_width_px` (raw position data, explicitly *not* a
      sway measurement by itself per its own docstring);
      `buildPoseMetricsBlock` turns a *group* of these across a clip's
      frames into `postural_sway_proxy_pct` — the hip-center's max drift
      from its own average position, as a percent of hip width — but only
      when at least 4 usable frames exist for that specific (movement,
      angle) clip (`MIN_FRAMES_FOR_SWAY`), returning nothing rather than a
      noisy number otherwise. Named honestly in `biomechanicsMarkers.js`:
      no published study validates this exact 2D proxy against the real
      clinical gold standard (force-plate center-of-pressure), so it's
      scoped to relative/comparative use only, same as `knee_valgus_proxy_pct`'s
      own caveat — and a front clip catches side-to-side sway while a side
      clip catches forward-backward sway, each blind to the other axis, so
      the two aren't directly comparable even for the same movement.
      Checklist text updated so the model is told to weigh this number
      alongside (not instead of) what it visually sees, in both directions:
      a high number should surface instability that looked visually subtle,
      and a low number should temper an overstated "very wobbly" read.
      **Verified against real, controlled data, not just asserted structure**:
      generated test images with a precisely-known pixel shift injected via
      ffmpeg into the real bundled MediaPipe sample photo, confirmed the
      real pose-estimation pipeline's measured hip-center shift matched the
      injected shift almost exactly (an 80px injected shift read back as
      ~80px, a 160px shift as ~159px), then verified `postural_sway_proxy_pct`
      reports exactly 0 for genuinely identical frames, is withheld entirely
      below 4 frames, and scores a larger injected shift higher than a
      smaller one — the same "catch it against something real" standard
      that already caught a real inverted-vector bug in this codebase's
      trunk-lean math. (One real bug caught *while building this test*,
      not in the product: an early version of the test's own ffmpeg-based
      fixture generator silently collapsed certain pixel-shift values to
      the wrong output on a too-small canvas — caught by diffing file
      hashes across a probe range before trusting the test, fixed by using
      a larger canvas, never shipped.)
- [x] **Real bug fixed: the free, local, no-API-key pose-estimation step was
      silently skipped whenever the separate, paid vision-LLM step was
      unavailable.** `assessMobility` checked `isAvailable()` (the vision
      LLM) first and returned immediately on no key — meaning
      `buildPoseMetricsBlock`/MediaPipe, which needs no key and costs
      nothing but local CPU, never even ran in that case. This had been
      named as a known gap in an earlier conversation but not yet fixed;
      found again while verifying the sway feature end-to-end against the
      real running server and fixed now. `assessMobility` computes
      `poseMetricsBlock` unconditionally before the availability check, and
      returns it on every path (including `unavailable: true`) so the two
      independent fallback paths (`llmClient` needing a key,
      `poseEstimation` needing python3/mediapipe) are no longer accidentally
      coupled — a server with no `ANTHROPIC_API_KEY` but mediapipe installed
      (this sandbox, for instance) now gets every bit of free numeric signal
      this pipeline can produce, same as a fully-configured server would,
      even though it still can't produce the narrative without a key.
      Covered by a new regression test
      (`assessMobility still runs real pose estimation even when the vision
      LLM is unavailable`) so this can't silently regress again. 116/116
      backend tests passing.
      Verified live end-to-end against this sandbox's real running
      backend + real Postgres: submitted a full, realistic 10-step test (20
      vision frames across all movements/angles + 18 pose-only sway frames,
      38 images total) through the actual `POST /mobility/tests` HTTP
      route — it passed every validation step cleanly and reached the
      expected `409 unavailable` response (no `ANTHROPIC_API_KEY` in this
      sandbox), proving the entire real request path works end-to-end for
      a realistic full submission, not just the unit-level pieces in
      isolation. Mobile step UI re-verified live via Playwright after all
      of the above (still "Step 1 of 10", 10 progress dots, no console
      errors).
      **What's still genuinely unverified, named plainly**: the vision-LLM
      narrative itself has never run for real anywhere in this project —
      this sandbox has no `ANTHROPIC_API_KEY`, so that remains the one
      thing that needs a real key and a real device test to confirm before
      this is truly "done," not just "built and proven as far as this
      sandbox can prove it."
