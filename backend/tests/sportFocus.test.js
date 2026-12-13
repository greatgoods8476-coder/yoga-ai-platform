const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSport, SPORT_FOCUS_MAP } = require('../src/data/sportFocus');
const { scorePose } = require('../src/services/routineGenerator');
const ROUTINE_TYPES = require('../src/data/routineTypes');
const pool = require('../src/db/pool');

after(() => pool.end());

test('normalizeSport handles real free-text variation and falls back to null for anything unrecognized', () => {
  assert.equal(normalizeSport('basketball'), 'basketball');
  assert.equal(normalizeSport('Basketball'), 'basketball');
  assert.equal(normalizeSport('  BASKETBALL  '), 'basketball');
  assert.equal(normalizeSport('bball'), 'basketball');
  assert.equal(normalizeSport('I play hoops'), 'basketball');
  assert.equal(normalizeSport('football'), 'football');
  assert.equal(normalizeSport('Football'), 'football');
  assert.equal(normalizeSport('track'), 'track');
  assert.equal(normalizeSport('Track and Field'), 'track');
  assert.equal(normalizeSport('sprinting'), 'track');

  // Must fall back to null (no bias), never throw, for anything outside scope.
  assert.equal(normalizeSport('none'), null);
  assert.equal(normalizeSport('None'), null);
  assert.equal(normalizeSport(''), null);
  assert.equal(normalizeSport(null), null);
  assert.equal(normalizeSport(undefined), null);
  assert.equal(normalizeSport('swimming'), null);
  assert.equal(normalizeSport('soccer'), null);
  assert.equal(normalizeSport(42), null);
  assert.equal(normalizeSport({}), null);
});

test('every SPORT_FOCUS_MAP entry only uses tags that are real, documented focus_tags/categories', async () => {
  const { rows: poses } = await pool.query('SELECT DISTINCT unnest(focus_tags) AS tag FROM poses');
  const realTags = new Set(poses.map((p) => p.tag));
  for (const [sport, tags] of Object.entries(SPORT_FOCUS_MAP)) {
    for (const tag of tags) assert.ok(realTags.has(tag), `${sport} uses an undocumented/unused tag: ${tag}`);
  }
});

test('scorePose gives a real, measurable score boost to sport-relevant poses, and none to an unrecognized sport', async () => {
  const { rows: poses } = await pool.query('SELECT * FROM poses');
  const anklePose = poses.find((p) => (p.focus_tags || []).includes('ankle_mobility'));
  assert.ok(anklePose, 'fixture assumption: at least one ankle_mobility pose must exist');

  const baseProfile = { user_id: 'test-user', goals: [], favorite_yoga_styles: [], mobility_flags: [], joint_pain: {}, current_injuries: [], yoga_level: 'rooted_beginner' };
  const routineType = ROUTINE_TYPES.custom;
  const dateStamp = '2026-01-01';

  const noSportScore = scorePose(anklePose, { ...baseProfile, sport: 'none' }, routineType, dateStamp);
  const basketballScore = scorePose(anklePose, { ...baseProfile, sport: 'basketball' }, routineType, dateStamp);
  const soccerScore = scorePose(anklePose, { ...baseProfile, sport: 'soccer' }, routineType, dateStamp);

  assert.ok(basketballScore > noSportScore, 'a recognized sport with a matching focus tag must score higher than no sport at all');
  assert.equal(soccerScore, noSportScore, 'an unrecognized sport must score identically to no sport -- a pure no-op, not a regression');
});

test('two athletes with the identical profile except sport get genuinely different scoring for the same pose pool', async () => {
  const { rows: poses } = await pool.query('SELECT * FROM poses');
  const baseProfile = { user_id: 'same-user-id', goals: [], favorite_yoga_styles: [], mobility_flags: [], joint_pain: {}, current_injuries: [], yoga_level: 'rooted_beginner' };
  const routineType = ROUTINE_TYPES.custom;
  const dateStamp = '2026-01-01'; // held fixed so the only difference between runs is `sport`, not the per-day jitter

  const basketballScores = poses.map((p) => scorePose(p, { ...baseProfile, sport: 'basketball' }, routineType, dateStamp));
  const trackScores = poses.map((p) => scorePose(p, { ...baseProfile, sport: 'track' }, routineType, dateStamp));

  assert.notDeepEqual(basketballScores, trackScores, 'identical profiles differing only in sport must not produce identical pose scoring -- that would mean the app is still treating every athlete the same');
});

test('an athlete whose sport is free text in an unexpected but recognizable form still gets tailored', async () => {
  const { rows: poses } = await pool.query('SELECT * FROM poses');
  const hamstringPose = poses.find((p) => (p.focus_tags || []).includes('hamstring'));
  assert.ok(hamstringPose);
  const baseProfile = { user_id: 'x', goals: [], favorite_yoga_styles: [], mobility_flags: [], joint_pain: {}, current_injuries: [], yoga_level: 'rooted_beginner' };
  const routineType = ROUTINE_TYPES.custom;
  const dateStamp = '2026-01-01';

  const exact = scorePose(hamstringPose, { ...baseProfile, sport: 'track' }, routineType, dateStamp);
  const messy = scorePose(hamstringPose, { ...baseProfile, sport: '  Track AND FIELD  ' }, routineType, dateStamp);
  assert.equal(exact, messy, 'messy real-world free-text input for the same sport must score identically to the clean form');
});
