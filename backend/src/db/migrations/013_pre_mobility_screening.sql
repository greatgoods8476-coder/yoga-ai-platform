-- Pre-mobility-test written screening: a short questionnaire taken immediately before each
-- mobility test (first one and every monthly retest), separate from the one-time account
-- onboarding -- see backend/src/data/preMobilityScreening.js for the question set and why each
-- question exists. `answers` stores the raw submitted answer keyed by question key; the most
-- recent row per user is read by POST /mobility/tests and folded into the assessment's
-- athleteContext.
CREATE TABLE IF NOT EXISTS pre_mobility_screenings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answers JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pre_mobility_screenings_user ON pre_mobility_screenings(user_id, created_at DESC);
