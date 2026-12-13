// Pre-mobility-test written screening: a short questionnaire taken immediately before each
// mobility test (first one and every monthly retest), not the one-time account-signup
// onboarding in onboardingQuestions.js. Two different jobs: onboarding sets up who this athlete
// generally is; this re-checks what's true RIGHT NOW, since injury status and training load
// change month to month and the mobility test should be read in light of today's answers, not
// a snapshot from account creation.
//
// Every question here is deliberately scoped to something this app can actually act on -- map
// its answer to a real downstream use (a LIMITATION_TAGS/SORENESS_AREAS vocabulary term, a
// contraindication, or a specific cross-check against what the mobility test's vision model
// should look for) and cite the research backing it where one exists. A question that doesn't
// map to anything the system can use, or that asks the athlete to self-diagnose something only
// a trained eye (or the mobility test itself) could actually judge, doesn't belong here --
// that's exactly why there's no "what's your pelvic tilt?" question: the posture-assessment
// validity research in docs/INJURY_PREVENTION_RESEARCH.md found even trained clinicians have
// poor inter-rater reliability judging this by eye on someone ELSE, so asking an athlete to
// self-report their own invisible-to-them lower-back curve would be asking for a guess dressed
// up as data. That's the mobility test's job, not a self-report question's.
//
// `type`: 'multi_select' | 'single_select' | 'scale' | 'free_response'.
// `mapsTo`: plain-language note on exactly what this answer is used for downstream -- read
// before adding a question here without one.

const SCREENING_QUESTIONS = [
  // --- Section A: injury history & current status -----------------------------------------
  // Prior injury is the single most significant risk factor for future injury (see
  // INJURY_PREVENTION_RESEARCH.md) -- this section exists because of that finding specifically,
  // not as generic intake.
  {
    key: 'recent_injuries', section: 'injury_history', type: 'multi_select',
    prompt: 'Have you had any of these injuries in the last 12 months?',
    options: ['ankle_sprain', 'knee_injury', 'hamstring_strain', 'hip_or_groin_strain', 'low_back_injury', 'foot_injury_or_stress_fracture', 'none_of_these'],
    mapsTo: 'Feeds athleteContext.recentInjuries -- the mobility test\'s vision model is told to scrutinize the related joint/movement more closely (e.g. recent ankle_sprain -> look harder at foot_ankle and movement_quality for residual instability), mirroring how injury history already weights BIOMECHANICS_CHECKLIST scrutiny.',
  },
  {
    key: 'recent_injury_detail', section: 'injury_history', type: 'free_response',
    prompt: 'If you picked any injury above, briefly describe it -- what happened, which side, how long ago, and whether it feels fully recovered. (Skip if none.)',
    mapsTo: 'Passed through verbatim into athleteContext as free text for the assessment system prompt -- nuance (fully recovered vs. still guarded) that a checkbox can\'t carry, same role free-text past_injuries/current_injuries already play in onboarding.',
  },
  {
    key: 'current_pain', section: 'injury_history', type: 'scale_group',
    prompt: 'Right now, any pain or discomfort (0 = none, 5 = severe) in each of these areas?',
    groups: ['feet_ankles', 'knees', 'hips_groin', 'low_back'],
    min: 0, max: 5,
    mapsTo: 'Refreshes joint_pain-style data every cycle instead of relying on a static signup-time value -- feet/ankles specifically isn\'t tracked anywhere else in this app today, a real gap given the project\'s foot-focused scope. A score >=3 anywhere safety-caps attention the same way existing joint_pain does, and biases which movement the vision model is told to scrutinize hardest.',
  },
  {
    key: 'functional_instability', section: 'injury_history', type: 'single_select',
    prompt: "Does anything currently feel unstable, or like it might \"give way,\" when you cut, pivot, or land from a jump?",
    options: ['no', 'yes_knee', 'yes_ankle', 'yes_hip'],
    mapsTo: 'A reported positive here is a real red flag worth a closer look (functional instability), not just ordinary soreness -- flagged to the vision model as something to specifically watch for during movement_quality and knee_squat, and surfaced to a coach distinctly from a plain soreness report.',
  },

  // --- Section B: foot & ankle --------------------------------------------------------------
  {
    key: 'pushoff_foot_feel', section: 'foot_ankle', type: 'single_select',
    prompt: 'When you push off to sprint or jump, where do you feel the power coming from?',
    options: ['big_toe', 'middle_of_foot', 'outside_edge_of_foot', 'not_sure'],
    mapsTo: 'A direct self-report companion to the push-off criterion already in BIOMECHANICS_CHECKLIST (big toe vs. outside-edge loading) -- given to the vision model as a stated self-perception to confirm or contrast against what it actually observes in movement_quality, not taken as fact on its own.',
  },
  {
    key: 'foot_shape_history', section: 'foot_ankle', type: 'multi_select',
    prompt: 'Has anyone (coach, PT, doctor) ever told you that you have any of these?',
    options: ['flat_feet', 'high_arches', 'feet_roll_inward_overpronation', 'none_of_these', 'not_sure'],
    mapsTo: 'Primes the vision model to look for arch collapse/pronation in foot_ankle and knee_squat with extra attention when a prior diagnosis is reported, without treating the self-report alone as confirmation.',
  },
  {
    key: 'foot_pain_detail', section: 'foot_ankle', type: 'free_response',
    prompt: 'Any current or recurring foot pain -- arch, heel, ball of the foot, or toes? Describe where and when it happens. (Skip if none.)',
    mapsTo: 'Free text into athleteContext; can surface plantar fascia / big-toe (hallux) issues the structured options above don\'t have a category for.',
  },
  {
    key: 'foot_turnout_selfreport', section: 'foot_ankle', type: 'single_select',
    prompt: 'When you stand or walk naturally, do your feet turn outward ("duck feet") instead of pointing straight ahead?',
    options: ['never', 'rarely', 'sometimes', 'often', 'not_sure'],
    mapsTo: 'Self-report companion to the duck-feet/stance-width criterion already in BIOMECHANICS_CHECKLIST\'s foot_ankle bullet -- a self-reported "sometimes"/"often" flags hip_opener and strength, matching the checklist\'s own reasoning (duck-feet usually reflects tight hip external rotators and/or weak hip internal rotators, not foot shape), so this is treated as a hip signal, not an ankle one.',
  },

  // --- Section C: knee ------------------------------------------------------------------------
  {
    key: 'knee_valgus_selfreport', section: 'knee', type: 'single_select',
    prompt: 'During squats, lunges, or landing from a jump, do your knees ever visibly cave inward toward each other?',
    options: ['never', 'rarely', 'sometimes', 'often', 'not_sure'],
    mapsTo: 'Self-report companion to the knee-valgus criterion in knee_squat/movement_quality -- a self-reported "often" raises the bar for how carefully the vision model (and the pose-estimation valgus proxy) should scrutinize this athlete\'s squat and cutting mechanics specifically.',
  },
  {
    key: 'patellar_pain_history', section: 'knee', type: 'single_select',
    prompt: 'Any history of kneecap (patellar) pain -- especially with stairs, squatting, or after sitting a long time?',
    options: ['yes', 'no'],
    mapsTo: 'Patellar tendinopathy risk factors (landing mechanics, knee flexion range) are already in INJURY_PREVENTION_RESEARCH.md -- a positive here raises scrutiny on landing/squat depth specifically.',
  },

  // --- Section D: hip & low back/pelvis ------------------------------------------------------
  {
    key: 'hip_flexor_tightness_selfreport', section: 'hip_low_back', type: 'single_select',
    prompt: 'Do you feel tightness in the front of your hips (hip flexors), especially after sitting?',
    options: ['often', 'sometimes', 'rarely', 'never'],
    mapsTo: 'Self-report companion to the hip_mobility lunge-depth/hip-flexor criterion -- used as context, not a substitute for what the vision model observes (a mild anterior pelvic tilt is normal per the research; this question doesn\'t ask the athlete to diagnose that, only how tight they feel).',
  },
  {
    key: 'low_back_detail', section: 'hip_low_back', type: 'free_response',
    prompt: "Describe your lower back, in your own words: any stiffness, a specific movement that bothers it, or anything a coach/PT has told you about it before.",
    mapsTo: 'Deliberately open-ended rather than multiple choice -- low-back presentations vary too much (flexion-intolerant vs. extension-intolerant vs. rotation-related) to force into a checkbox, and this is exactly the kind of nuance the trunk_lowback movement is designed to observe directly rather than rely on self-report alone.',
  },

  // --- Section D.5: hamstring -----------------------------------------------------------------
  // Its own section, not folded into hip_low_back, given how much weight this project's own
  // research puts on it (INJURY_PREVENTION_RESEARCH.md: eccentric strength as the one clearly
  // evidence-backed lever for hamstring-strain prevention, Nordic curls, FIFA 11+) -- yet nothing
  // in this questionnaire asked about it at all until now, a real gap given `hamstring` is a core
  // flag/focus-tag already used throughout the pose library.
  {
    key: 'hamstring_history', section: 'hamstring', type: 'multi_select',
    prompt: 'Any history of hamstring strains, or does the back of your thigh feel tight/at-risk when sprinting or kicking?',
    options: ['history_of_strain', 'feels_tight_when_sprinting', 'none_of_these'],
    mapsTo: 'Flags the hamstring tag directly -- the one area this questionnaire had no question for at all despite it being core to this project\'s non-contact-injury research (eccentric strength, the new nordic-hamstring-curl drill). A positive here also sharpens scrutiny on hip_mobility\'s hip-extension-adjacent movements, though hamstring flexibility/strength itself isn\'t something the current movement set directly tests -- that\'s a real, named limit (see ROADMAP), not glossed over.',
  },

  // --- Section E: training context -------------------------------------------------------------
  {
    key: 'training_days_per_week', section: 'training_load', type: 'single_select',
    prompt: 'How many days a week are you currently training/practicing your sport (not counting this app)?',
    options: ['0_1', '2_3', '4_5', '6_7'],
    mapsTo: 'Context for the monthly plan\'s volume, same spirit as available_days already used in plan scheduling.',
  },
  {
    key: 'training_load_trend', section: 'training_load', type: 'single_select',
    prompt: 'Compared to a month ago, has your training load changed?',
    options: ['increased_a_lot', 'increased_a_little', 'stayed_the_same', 'decreased'],
    mapsTo: 'A sharp recent increase in training load is a real, if imprecise, injury-risk signal -- found to be more strongly associated with non-contact injuries specifically in the most recent team-sport meta-analysis (see INJURY_PREVENTION_RESEARCH.md) -- surfaced as context, never as a precise "acute:chronic ratio" claim, since that specific formula\'s predictive power is contested in the same research.',
  },

  // --- Section F: open catch-all ---------------------------------------------------------------
  {
    key: 'anything_else', section: 'other', type: 'free_response',
    prompt: 'Anything else about your body, your training, or old injuries a coach should know before testing your mobility?',
    mapsTo: 'Open catch-all, passed through verbatim into athleteContext -- the same role free-text fields already play elsewhere in this app; nothing here is parsed into a stricter structure, intentionally, since forcing a MC/scale shape onto a genuinely novel answer would risk losing exactly the detail that makes it worth asking.',
  },
];

const VALID_KEYS = new Set(SCREENING_QUESTIONS.map((q) => q.key));
const VALID_TYPES = new Set(['multi_select', 'single_select', 'scale_group', 'free_response']);

module.exports = { SCREENING_QUESTIONS, VALID_KEYS, VALID_TYPES };
