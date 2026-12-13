// Sport-specific pose-selection bias -- the real gap this closes: `sport` is collected at
// onboarding, stored on the profile, and already fed into the mobility test's AI narrative
// (mobilityAssessment.buildAthleteContextBlock), but routineGenerator.scorePose -- the engine
// that actually picks which poses go into a routine or the monthly plan -- never looked at it.
// Two athletes with the same stated goal but different sports were getting identically-scored
// pose selection. This app's whole premise is tailoring to the individual athlete, not a generic
// app, so that gap mattered.
//
// `sport` is free text (onboardingQuestions.js), not a fixed enum, so this can't just be a
// direct lookup -- normalizeSport() does loose, case-insensitive keyword matching against this
// project's explicitly narrowed scope (football, basketball, track -- see CLAUDE.md/ROADMAP),
// falling back to null (no sport-specific bias at all) for anything else. That fallback is the
// important part: an athlete whose sport isn't recognized, or who reported "none", gets exactly
// today's pre-existing behavior -- this is purely additive, never a regression.
//
// Deliberately sport-level only, not position-level: `athletic_position` is ALSO free text
// ("O-line", "offensive tackle", "lineman" could all mean the same real position), and
// pattern-matching that reliably enough to safely bias pose selection isn't something this can
// do with real confidence yet -- better to not pretend precision that isn't there than to
// misclassify someone's actual position. A real next step, not done here.
const SPORT_KEYWORDS = {
  basketball: ['basketball', 'bball', 'hoops'],
  football: ['football', 'gridiron'],
  track: ['track', 'sprint', 'sprinting', 'track and field', 'track & field'],
};

function normalizeSport(rawSport) {
  if (!rawSport || typeof rawSport !== 'string') return null;
  const lower = rawSport.toLowerCase().trim();
  if (!lower || lower === 'none') return null;
  for (const [sport, keywords] of Object.entries(SPORT_KEYWORDS)) {
    if (keywords.some((kw) => lower.includes(kw))) return sport;
  }
  return null;
}

// Values matched against a pose's `category` OR `focus_tags`, same convention as
// GOAL_CATEGORY_MAP in routineGenerator.js. Grounded in this project's own research
// (docs/INJURY_PREVENTION_RESEARCH.md): basketball's defining non-contact-injury-risk movements
// are cutting/landing (ankle_mobility, balance, strength per the deceleration/landing-mechanics
// research); football's three-point-stance/cutting demands (hip_opener, core, strength);
// track's sprint-and-push-off mechanics (hamstring eccentric strength, hip flexor demands, ankle
// dorsiflexion/windlass push-off -- hamstring, hip_opener, ankle_mobility, balance). A broad,
// sport-wide default, not a position/event-specific one -- a track thrower and a track sprinter
// get the same bias here, a real simplification stated plainly, not hidden.
const SPORT_FOCUS_MAP = {
  basketball: ['ankle_mobility', 'balance', 'strength', 'hip_opener'],
  football: ['hip_opener', 'core', 'strength', 'hamstring'],
  track: ['hamstring', 'hip_opener', 'ankle_mobility', 'balance'],
};

module.exports = { normalizeSport, SPORT_FOCUS_MAP };
