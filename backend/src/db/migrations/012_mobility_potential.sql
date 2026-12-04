-- Conservative "room for improvement" narrative from the mobility test --
-- deliberately scoped to what the measured limitations could realistically
-- improve with training, never a talent/ceiling prediction.
ALTER TABLE mobility_tests ADD COLUMN IF NOT EXISTS potential TEXT;
