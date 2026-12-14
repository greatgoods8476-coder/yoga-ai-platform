// Two complementary, honestly-scoped inputs, not one: Claude's vision API gives a qualitative
// read of a set of frames pulled from each short recorded movement ("the knee looked bent") --
// it cannot report a number. buildPoseMetricsBlock below adds real numbers on top: MediaPipe pose
// estimation (backend/scripts/pose_biomechanics.py, no API key needed) detects actual body
// landmarks per frame and computes real joint-angle geometry, which is included in the prompt as
// explicit measured data for the model to reason from and compare against what it sees -- the
// vision model still writes the narrative and makes the training-focus judgment call, but it is
// no longer guessing the numbers themselves. See backend/src/data/biomechanicsMarkers.js for what
// each marker/metric means, which camera angle it needs, and which have (and don't have) a real
// evidence-based reference range -- several of these metrics (frontal-plane knee valgus
// especially) have no validated absolute threshold, and the prompt is built to say so rather than
// imply false precision. The 0-100 "scores" below remain a visual trend estimate for the
// dashboard from the vision model, not a clinical measurement.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { generateVisionText, isAvailable } = require('./llmClient');
const { analyzeFrames } = require('./poseEstimation');
const { METRICS, validMetricsForAngle } = require('../data/biomechanicsMarkers');

// Five recorded movements covering foot/ankle, knee, hip (including pelvic
// tilt), overall movement quality/balance, and trunk/low back -- the
// project's focus is specifically lower body + pelvis/low back for
// football, basketball, and track athletes, so shoulder mobility was
// deliberately removed rather than kept as a lower-priority add-on.
//
// Each movement is now recorded from every angle that actually adds
// diagnostic value, not just one -- `angles` lists them in recording order.
// BIOMECHANICS_CHECKLIST asks the model for specific findings (knee valgus,
// hip drop, anterior pelvic tilt, squat depth, lumbar arch) that are only
// visible from the right plane: a front (frontal-plane) view catches
// side-to-side asymmetry -- valgus/varus, hip drop, rotational symmetry --
// while a side (sagittal-plane) view catches depth/compensation front-on
// framing hides -- squat depth, trunk lean, hip flexor length, lumbar arch,
// pelvic tilt, ankle dorsiflexion range. `knee_squat` also gets a third,
// self-held overhead angle (see its cameraSetup) because a top-down view is
// the most direct read there is of knee-to-toe tracking and toe alignment --
// the thing the frontal view can only approximate through a 2D projection.
// `movement_quality` stays front-only by design: its point is lateral
// direction-change mechanics, which a side camera genuinely can't frame
// (the athlete moves across the frame's width, not toward/away from it) --
// named honestly rather than adding a side clip that wouldn't show anything
// useful.
const MOBILITY_TEST_POSES = [
  {
    key: 'foot_ankle', label: 'Foot & Ankle Control',
    instructions: 'Rise onto your toes and lower slowly 3 times, then balance on one foot for 5 seconds and switch sides.',
    angles: [
      {
        angle: 'front',
        cameraSetup: 'Front-facing, full body in frame (head to feet). Prop the phone upright about 6-8 ft away at roughly hip height — '
          + 'this angle catches hip drop during the single-leg balance, not just the feet.',
      },
      {
        angle: 'side',
        cameraSetup: 'From the SIDE this time (turn your whole body 90°, not just the phone) — prop it about 6-8 ft away at knee-to-ankle '
          + 'height. This is the angle that actually shows ankle dorsiflexion range and calf-raise height during the toe raise, rather '
          + 'than guessing at it from the front.',
      },
    ],
  },
  {
    key: 'knee_squat', label: 'Knee Movement & Strength',
    instructions: 'Perform 3 slow bodyweight squats, then a few slow step-downs from a low step or curb on each leg if you have one available.',
    angles: [
      {
        angle: 'front',
        cameraSetup: 'Front-facing, full body in frame. Prop the phone upright about 6-8 ft away at knee-to-hip height — '
          + 'this is the angle that actually shows knees caving in or tracking outside the toes.',
      },
      {
        angle: 'side',
        cameraSetup: 'From the SIDE this time (turn your whole body 90°), full body in frame, about 6-8 ft away at hip height — this is '
          + 'what actually shows squat depth, forward trunk lean, and heel lift, rather than guessing at them from the front.',
      },
      {
        angle: 'overhead',
        cameraSetup: 'This one\'s different — no propping the phone up. Hold it yourself, out in front of you around chest-to-waist '
          + 'height, angled down at your own feet (use the 0.5x / ultra-wide lens if your phone has one, so your whole stance still '
          + 'fits in frame even held this close). Just the squats for this one — skip the step-downs while holding your phone, stay '
          + 'safe. Do 2-3 slow squats while watching your own knee line on screen: this top-down angle is the clearest view there is '
          + 'of whether your knees track straight over your toes or drift inward, and whether your toes point straight ahead or turn '
          + 'out. A little camera shake is expected since you\'re holding it yourself — that\'s fine.',
      },
    ],
  },
  {
    key: 'hip_mobility', label: 'Hip Mobility & Stability',
    instructions: 'Perform a few hip circles in each direction, then hold a deep lunge stretch on each side.',
    angles: [
      {
        angle: 'front',
        cameraSetup: 'Front-facing, full body in frame. Prop the phone upright about 6-8 ft away at hip height — this is what shows '
          + 'pelvic hiking/dropping and left/right rotational symmetry during the hip circles, rather than guessing at them from the side.',
      },
      {
        angle: 'side',
        cameraSetup: 'From the SIDE this time (turn your whole body 90°, not just the phone) — prop it about 6-8 ft away at hip height. '
          + 'A side view is what shows lunge depth and any lower-back arch compensating for tight hip flexors; a front view hides both.',
      },
    ],
  },
  {
    key: 'movement_quality', label: 'Overall Movement & Balance',
    instructions: 'Jog in place for a few seconds, change direction quickly a couple of times, then finish with a brief single-leg balance. Feel free to include a movement common in your sport.',
    angles: [
      {
        angle: 'front',
        cameraSetup: 'Front-facing, but back up further this time (10+ ft, or use a bigger space) — you\'ll be moving side to side, '
          + 'so leave enough width in frame that you don\'t step out of shot during the direction changes. This is the only angle for '
          + 'this one: the point of this movement is lateral cutting, which a side camera can\'t usefully frame since you\'d be moving '
          + 'toward and away from it instead of across it.',
      },
    ],
  },
  {
    key: 'trunk_lowback', label: 'Trunk & Low Back Mobility',
    instructions: 'Stand naturally for a moment, then reach down toward your toes, stand back up and gently arch backward a little, then rotate your torso side to side a few times with your hands on your hips.',
    angles: [
      {
        angle: 'front',
        cameraSetup: 'Front-facing, full body in frame. Prop the phone upright about 6-8 ft away at hip height — this is what actually '
          + 'shows left/right rotational symmetry and lateral flexion during the side-to-side rotation, rather than guessing at it from '
          + 'the side.',
      },
      {
        angle: 'side',
        cameraSetup: 'From the SIDE (turn your whole body 90°), full body in frame, about 6-8 ft away at hip height — this angle shows '
          + 'resting pelvic position, forward-fold depth (hips hinging vs. the lower back doing most of the rounding), and backward-arch '
          + 'range, all things a front view would hide.',
      },
    ],
  },
];

const VALID_ANGLES = new Set(['front', 'side', 'overhead']);
const ANGLE_LABEL = { front: 'front view', side: 'side view', overhead: 'overhead, self-held view' };

function anglesForPose(poseKey) {
  return (fieldByKey(poseKey)?.angles || []).map((a) => a.angle);
}

// Matches routineGenerator's category/focus_tag vocabulary so a flagged
// limitation can directly bias pose selection via the existing tagMatches().
// This isn't just "which body part looked tight" -- it's the training focus
// that actually addresses the underlying weakness behind what was observed
// (e.g. knee valgus reflects weak hip abductors/external rotators, so it
// should flag strength + balance, not just hip_opener). Real limit: the
// pose library has no dedicated foot/ankle tag, so findings there show up
// in the written assessment (and to the coach) but can't bias pose
// selection the way the tags below can -- noted honestly, not pretended.
const LIMITATION_TAGS = [
  'hip_opener', 'hamstring', 'shoulder_opener', 'spine_mobility', 'balance',
  'core', 'chest_opener', 'strength', 'posture', 'arm_balance', 'twist',
  'ankle_mobility',
];
const TREND_VALUES = ['improved', 'same', 'regressed'];
const SCORE_KEYS = ['strength', 'mobility', 'stability', 'flexibility', 'balance', 'movement_control', 'athletic_performance'];

function fieldByKey(key) {
  return MOBILITY_TEST_POSES.find((p) => p.key === key);
}

const BIOMECHANICS_CHECKLIST = `
Assess each movement using the specific criteria a strength coach or physical therapist would actually check for --
be concrete about what you observe, not generic:

- Foot/ankle (rise onto toes, single-leg balance): the athlete was asked to go barefoot for this test specifically so the foot/
  toe findings below are visible -- if socks or shoes are visible in frame, say so explicitly and treat the foot/ankle findings
  as limited/unreliable rather than scoring them normally, since the toe-spread, big-toe-loading, and arch-collapse signs this
  checklist asks for can't be seen through footwear. When barefoot, assess: resting foot position and stance width before the movement
  starts -- a habitually wide, outward-turned "duck feet" stance is worth naming specifically, since it more
  often reflects limited hip internal rotation or restricted ankle mobility than a natural foot shape, and a
  narrower, forward-pointing stance is the more mechanically efficient target; the toes' ability to spread/
  separate rather than staying clenched together, and whether the foot's "tripod" (heel, base of the big toe,
  base of the little toe) looks like it's sharing the load evenly rather than collapsing toward one point; ankle/
  arch collapsing or pronating inward under load (call this out even when mild -- it's a common, correctable
  pattern, not just an extreme case), ankle dorsiflexion range (read this directly from the SIDE view -- how far
  the shin travels forward over the foot during the toe raise -- rather than inferring it from the front),
  eversion/inversion control, calf-raise symmetry and height between sides (also clearest from the side), postural
  sway or hip drop during single-leg balance, read from the FRONT view (a Trendelenburg-type sign of poor hip/glute
  control) -- when a postural_sway_proxy_pct number is present for this movement, weigh it alongside what you see:
  it's a real measurement of how much the hips actually drifted during the hold, not a visual guess, so a high
  number paired with a visually subtle wobble is still worth naming as more unstable than it looks, and a low
  number should temper an overstated "very wobbly" read if the frames alone looked worse than the numbers show.
  Also look specifically at the big toe (hallux) during the heel raise, not just the ankle: does weight
  actually load through the base of the big toe as the heel lifts, or does the athlete visibly shift weight to
  the outside edge of the foot or roll the leg outward to avoid loading it? That compensation is the visual
  signature of limited big-toe/first-metatarsal joint mobility (clinically "hallux limitus") driving the
  windlass mechanism that stiffens the arch for push-off -- when the big toe can't do its job, the rest of the
  foot/leg visibly works around it. This is a distinct, more specific finding than general ankle dorsiflexion and
  is worth naming separately when seen. Arch collapse/pronation observed here is also mechanically linked up the
  chain to tibial rotation and knee valgus -- when writing the knee assessment below, actively consider whether
  pronation or arch collapse seen in this movement could be contributing to any valgus seen in the squat test,
  rather than treating the two movements as unrelated findings.
- Knee (bodyweight squats, step-downs): read from the FRONT view -- knee valgus (knees caving inward) vs. varus,
  and a first (coarse) read of knee tracking relative to the toes. Read from the SIDE view -- squat depth
  achieved, trunk lean/forward flexion, heel lift (often indicates limited ankle dorsiflexion, not a knee problem
  itself -- restricted dorsiflexion range is a real, evidence-backed driver of both increased knee valgus and
  higher peak landing forces, since the body borrows range from the knee/hip when the ankle can't supply enough),
  left/right symmetry on the step-down, control on the eccentric (lowering) phase. Read from the OVERHEAD
  (self-held, top-down) view when available -- this is the single clearest read of knee-to-toe tracking and toe
  alignment this test has: looking straight down the leg shows directly whether the knee travels over the big
  toe/second toe or drifts inward past them, and whether the toes point straight ahead or turn out, without the
  depth-blindness a front-on 2D view has for this. Treat it as a genuinely better source than the front view for
  this specific finding when both are available, not just a second opinion -- and don't penalize minor camera
  shake in this clip, since the athlete is holding the phone themselves.
- Hip (hip circles, deep lunge): read from the SIDE view -- apparent hip flexor length/tightness (limited lunge
  depth or excessive lumbar arch to compensate), anterior vs. posterior pelvic tilt under load. Read from the
  FRONT view -- rotational range and left/right symmetry during the circles, and pelvic hiking/dropping. Note: a
  mild anterior pelvic tilt is extremely common and usually symptom-free -- most people show some degree of it,
  so don't treat a normal, mild tilt as a problem on its own. What's actually worth naming is a *pronounced* or
  *asymmetric* tilt, or one paired with another sign (guarding, reported pain, notably limited lunge depth) --
  that combination is what suggests tight hip flexors and an underused core/glutes are actually limiting this
  athlete's movement, not just normal anatomy. A flattened, tucked-under posterior tilt is less common but still
  worth naming if seen.
- Trunk & low back (resting stance, toe touch, backward arch, side-to-side rotation): read from the SIDE view --
  resting pelvic position before the movement starts -- describe what you see (a forward-tipped pelvis with an
  arched lower back, or a flattened/tucked pelvis) without assuming it's a problem by itself, per the note above;
  lumbar flexion range during the forward reach -- whether the hips are doing most of the hinging or the lower
  back is doing most of the rounding -- extension control on the backward arch (smooth and controlled vs. sudden
  or guarded, and whether it's coming from the whole spine or concentrated at one point in the low back). Read
  from the FRONT view -- rotational mobility and symmetry side to side during the rotation, and lateral flexion
  symmetry, rather than guessing at left/right symmetry from the side. Note any hesitation or guarding that
  suggests discomfort rather than a true mobility ceiling, from either view.
- Overall movement/balance (jog, direction change, single-leg finish): front view only, by design -- the lateral
  direction change is the point of this movement and a side camera can't usefully frame it, so there's no second
  angle to cross-check against here the way the other movements have; read it a little more conservatively for
  that reason. Push-off mechanics -- whether propulsion
  loads through the big toe and the middle of the foot versus rolling off the outside edge or the smaller toes.
  This loaded, moving push-off is actually the more reliable place to catch a big-toe/windlass limitation than
  the static heel raise in the foot/ankle test -- a joint can look normal when checked passively but still be
  restricted once real bodyweight and speed are on it (clinically, "functional" hallux limitus), so weight
  rolling off the outside edge here, even if the foot/ankle test looked fine, is the same underlying finding and
  should be named as such, not treated as new/separate. Also note whether the feet track straight ahead during
  the jog and direction changes or drift into an outward "duck feet" pattern under speed/fatigue, which often
  shows up more here than in the static foot/ankle test. This is
  the one movement where the test can actually see how the athlete decelerates and changes direction, which is
  where most non-contact injuries (ACL tears especially) actually happen in sport -- so look specifically at:
  knee bend depth in the instant of the direction change (a shallow, stiff-legged deceleration is a real,
  evidence-backed risk marker, distinct from squat depth in the knee test above, since this is under speed);
  whether the knee caves inward (dynamic valgus) during the cut itself, which matters more here than a valgus-
  free static squat would suggest, since this is the loaded, sport-like moment that actually predicts injury;
  whether the plant foot contacts flat/heel-first versus through the front/middle of the foot (a flatter plant is
  associated with worse hip/knee rotation control); and trunk control through the cut -- excessive sideways
  (lateral) trunk lean suggests poor core control and tracks with higher knee loading, which is different from
  forward trunk lean, which isn't necessarily a fault on its own. Also note general deceleration control,
  coordination through the direction change, dynamic balance during the finishing single-leg hold -- when a
  postural_sway_proxy_pct number is present for this movement, weigh it the same way as in the foot/ankle test
  above: a real measurement of hip drift during the hold, not a visual guess, so use it to confirm or temper what
  the frames alone suggest rather than ignoring it -- general movement confidence, and how any sport-specific
  movement shown reflects the demands of their sport.
`;

// Turns the athlete's written-assessment answers into instructions that
// change WHAT the model looks for, not just narration bolted onto the
// output -- the mobility test is downstream of the written assessment, so a
// soccer player's ankle stability under load or a swimmer's overhead
// shoulder range should get real weight, and a flagged past/current injury
// should sharpen scrutiny of that specific joint rather than being ignored.
// Converts raw answers from the pre-mobility-test written screening (see
// backend/src/data/preMobilityScreening.js for what each question maps to and why) into
// readable context lines. Only answers that actually signal something get a line -- a "no"/
// "never"/"none_of_these" answer is the expected, uninteresting case and stays silent, same
// spirit as jointPain only listing nonzero entries above.
// Trims and treats whitespace-only as genuinely absent -- defense in depth alongside the route's
// own normalization, since this function should stay correct regardless of what calls it.
function freeText(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || null;
}
function dedupe(list) {
  return [...new Set(list || [])];
}

function buildScreeningLines(screening) {
  if (!screening) return [];
  const lines = [];
  const injuries = dedupe(screening.recent_injuries).filter((v) => v && v !== 'none_of_these');
  if (injuries.length) lines.push(`Recently reported injuries (last 12 months, self-reported today): ${injuries.join(', ').replace(/_/g, ' ')}`);
  const recentInjuryDetail = freeText(screening.recent_injury_detail);
  if (recentInjuryDetail) lines.push(`Injury detail (self-reported): ${recentInjuryDetail}`);

  const pain = screening.current_pain || {};
  const painPoints = Object.entries(pain).filter(([, v]) => Number(v) > 0).map(([k, v]) => `${k.replace(/_/g, ' ')}=${v}/5`);
  if (painPoints.length) lines.push(`Current self-reported pain (today's screening): ${painPoints.join(', ')}`);

  if (screening.functional_instability && screening.functional_instability !== 'no') {
    lines.push(`Athlete reports a feeling of instability/"giving way" at the ${screening.functional_instability.replace('yes_', '')} `
      + 'during cutting/pivoting/landing -- a real flag worth watching for specifically, not ordinary soreness.');
  }
  if (screening.pushoff_foot_feel && screening.pushoff_foot_feel !== 'not_sure') {
    lines.push(`Athlete's own sense of where push-off power comes from: ${screening.pushoff_foot_feel.replace(/_/g, ' ')} `
      + '(compare against what you actually observe, don\'t just take this as fact).');
  }
  const footHistory = dedupe(screening.foot_shape_history).filter((v) => v && v !== 'none_of_these' && v !== 'not_sure');
  if (footHistory.length) lines.push(`Previously told they have: ${footHistory.join(', ').replace(/_/g, ' ')}`);
  const footPainDetail = freeText(screening.foot_pain_detail);
  if (footPainDetail) lines.push(`Foot pain detail (self-reported): ${footPainDetail}`);
  if (screening.foot_turnout_selfreport && ['sometimes', 'often'].includes(screening.foot_turnout_selfreport)) {
    lines.push(`Athlete self-reports their feet turn outward (duck feet) ${screening.foot_turnout_selfreport} when standing/walking -- `
      + 'usually a hip rotation/control pattern rather than a foot one; watch the resting stance in foot_ankle and the push-off in movement_quality.');
  }

  const hamstringHistory = dedupe(screening.hamstring_history).filter((v) => v && v !== 'none_of_these');
  if (hamstringHistory.length) {
    lines.push(`Hamstring: ${hamstringHistory.join(', ').replace(/_/g, ' ')} -- note this project\'s movements don\'t directly test `
      + 'hamstring flexibility/strength themselves, so this is self-report context, not something you can confirm visually here.');
  }

  if (screening.knee_valgus_selfreport && ['sometimes', 'often'].includes(screening.knee_valgus_selfreport)) {
    lines.push(`Athlete self-reports their knees ${screening.knee_valgus_selfreport} cave inward during squats/landing -- `
      + 'scrutinize knee valgus in knee_squat and movement_quality closely.');
  }
  if (screening.patellar_pain_history === 'yes') lines.push('History of kneecap (patellar) pain reported -- pay extra attention to squat/landing depth and control.');

  if (screening.hip_flexor_tightness_selfreport && ['often', 'sometimes'].includes(screening.hip_flexor_tightness_selfreport)) {
    lines.push(`Athlete self-reports ${screening.hip_flexor_tightness_selfreport} hip flexor tightness after sitting (self-perception only -- `
      + 'confirm or contrast against what you actually observe in hip_mobility).');
  }
  const lowBackDetail = freeText(screening.low_back_detail);
  if (lowBackDetail) lines.push(`Low back, in the athlete's own words: ${lowBackDetail}`);

  if (screening.training_load_trend && screening.training_load_trend.startsWith('increased')) {
    lines.push(`Training load has ${screening.training_load_trend.replace(/_/g, ' ')} recently -- a real, if imprecise, `
      + 'non-contact-injury-risk signal worth noting, not a reason to alarm.');
  }
  const anythingElse = freeText(screening.anything_else);
  if (anythingElse) lines.push(`Athlete's own note: ${anythingElse}`);

  return lines;
}

function buildAthleteContextBlock(ctx) {
  if (!ctx) return '';
  const lines = [];
  if (ctx.sport && ctx.sport.toLowerCase() !== 'none') {
    let sportLine = `Sport: ${ctx.sport}`;
    if (ctx.athleticPosition && ctx.athleticPosition.toLowerCase() !== 'n/a') sportLine += ` (position/event: ${ctx.athleticPosition})`;
    if (ctx.seasonPhase) sportLine += `, currently in ${ctx.seasonPhase.replace('_', ' ')}`;
    lines.push(sportLine);
  }
  if (ctx.primaryAthleticGoal) lines.push(`Primary training goal: ${ctx.primaryAthleticGoal.replace(/_/g, ' ')}`);
  const injuries = [...(ctx.pastInjuries || []), ...(ctx.currentInjuries || [])].filter((v) => v && v.toLowerCase() !== 'none');
  if (injuries.length) lines.push(`Injury history: ${injuries.join('; ')}`);
  if (ctx.jointPain) {
    const painPoints = Object.entries(ctx.jointPain).filter(([, v]) => Number(v) > 0).map(([k, v]) => `${k}=${v}/5`);
    if (painPoints.length) lines.push(`Current joint pain: ${painPoints.join(', ')}`);
  }
  if (ctx.currentFlexibility) lines.push(`Self-reported flexibility: ${ctx.currentFlexibility}`);
  if (ctx.currentMobility) lines.push(`Self-reported joint mobility: ${ctx.currentMobility}`);
  lines.push(...buildScreeningLines(ctx.screening));
  if (!lines.length) return '';

  return '\nThe athlete\'s written intake answers (use these to focus your assessment -- weight the movements '
    + 'and compensation patterns most relevant to their sport and position more heavily, pay closer attention to '
    + 'any joint tied to a reported injury or pain, and frame limitations in terms of their stated training goal):\n'
    + lines.map((l) => `- ${l}`).join('\n') + '\n';
}

function buildSystem(hasPrevious, athleteContext) {
  let system = 'You are an experienced strength & conditioning coach and movement specialist assessing an '
    + 'athlete\'s mobility, stability, and movement quality from frames of them performing a set of movements. '
    + 'Apply real biomechanical reasoning -- name the specific compensation patterns and asymmetries you can '
    + 'actually see, the way an experienced coach would, not generic encouragement. This is a visual impression '
    + 'from a few frames, not a clinical diagnosis or a goniometer measurement -- never state exact degrees or '
    + 'numbers you can\'t actually see, and don\'t present this as a substitute for an in-person evaluation by a '
    + 'certified athletic trainer or physical therapist when something looks like it needs one.\n'
    + buildAthleteContextBlock(athleteContext) + '\n'
    + BIOMECHANICS_CHECKLIST + '\n'
    + 'Respond in this exact structure:\n'
    + '1. A short assessment (4-6 sentences) covering foot/ankle, knee, hip/pelvic alignment, trunk/low back, and '
    + 'overall movement quality/balance as relevant to what you can see, naming specific compensation patterns '
    + 'where you spot them (e.g. "knee valgus on the left step-down," "limited ankle dorsiflexion evident from '
    + 'early heel lift," "anterior pelvic tilt visible in the resting stance before the forward reach").\n';

  if (hasPrevious) {
    system += '2. A line starting exactly "PROGRESS:" with 1-3 sentences comparing this test to the athlete\'s '
      + 'previous one (given below) -- what got better, worse, or stayed the same.\n'
      + `3. A line starting exactly "TREND:" with exactly one of: ${TREND_VALUES.join(', ')}.\n`
      + '4. A line starting exactly "LIMITATIONS:" ';
  } else {
    system += '2. A line starting exactly "LIMITATIONS:" ';
  }

  system += `followed by a comma-separated list using ONLY these exact tags: ${LIMITATION_TAGS.join(', ')}. `
    + 'For each tag, choose it because it is the training focus that would actually address the underlying '
    + 'weakness behind what you observed -- reason from cause to correction, not just from body part to '
    + 'matching-sounding tag. Examples: knee valgus or a hip drop during single-leg balance reflects weak hip '
    + 'abductors/external rotators, so flag strength and balance (not just hip_opener); heel lift during the '
    + 'squat/step-down, or visibly restricted range on the ankle dorsiflexion check itself, reflects a tight '
    + 'calf/limited ankle range -- a real, evidence-backed contributor to knee valgus and harder landings, not '
    + 'just a flexibility nice-to-have -- so flag ankle_mobility; a shallow, stiff-legged deceleration or a knee '
    + 'caving inward during the direction change (not the static squat) is one of the most evidence-backed '
    + 'non-contact injury risk markers there is, so flag strength and balance; landing or planting flat-footed '
    + 'instead of through the front/middle of the foot during the direction change suggests the same underlying '
    + 'ankle/calf reactivity issue, so flag ankle_mobility and strength; excessive sideways trunk lean during the '
    + 'direction change reflects poor core control under load, so flag core and balance; a *pronounced* or '
    + 'asymmetric anterior pelvic tilt (not a normal, mild one -- most people have some degree of that) paired '
    + 'with limited lunge depth or guarding suggests tight hip flexors and an underused core/glutes are actually '
    + 'limiting this athlete, so flag hip_opener and core; a flattened, tucked-under posterior pelvic tilt '
    + 'suggests tight hamstrings/glutes and underused hip flexors, so flag hamstring and hip_opener; limited '
    + 'rotational range in the hip circles suggests thoracic or hip '
    + 'rotation work, so flag twist; a habitual duck-feet stance, excessive outward foot turnout, or push-off '
    + 'rolling off the outside of the foot instead of the big toe reflects tight hip external rotators and/or '
    + 'weak hip internal rotators, so flag hip_opener and strength -- but distinguish that whole-leg pattern from '
    + 'a foot that points forward yet still rolls off the outside edge specifically at push-off, which instead '
    + 'points to limited big-toe/first-joint mobility itself (restricted windlass function), so flag '
    + 'ankle_mobility in that case instead; visible ankle/arch collapse under load '
    + 'reflects poor foot and ankle stability, so flag balance and strength; limited forward-fold range where the '
    + 'lower back rounds instead of the hips hinging, or a guarded/limited backward arch, reflects limited spinal '
    + 'mobility and/or poor trunk control, so flag spine_mobility and core; limited or asymmetric trunk rotation '
    + 'suggests thoracic/trunk rotation work, so flag twist. Only include a '
    + 'tag when you actually saw the underlying issue -- omit anything you '
    + 'didn\'t observe. If nothing stands out, write "LIMITATIONS: none".\n'
    + `${hasPrevious ? '5' : '3'}. A line starting exactly "POTENTIAL:" with 1-2 sentences describing realistic room `
    + 'for improvement based specifically on what this test showed. Frame this only as what consistent training on '
    + 'the limitations just identified could reasonably improve over the coming weeks -- never as a prediction of '
    + 'the athlete\'s talent, ceiling, or future performance, since a mobility test alone cannot measure that, and '
    + 'overstating it could discourage or mislead a young athlete.\n'
    + `${hasPrevious ? '6' : '4'}. A line starting exactly "SCORES:" followed by comma-separated key=value pairs, `
    + `one for each of exactly these keys: ${SCORE_KEYS.join(', ')}. Each value is your best-effort visual `
    + 'estimate from 0-100 of that quality (0 = severely limited, 100 = excellent), based only on what these '
    + 'movements actually show. Example: "SCORES: strength=65, mobility=70, stability=60, flexibility=72, '
    + 'balance=68, movement_control=64, athletic_performance=66".';

  return system;
}

function parseSection(raw, label) {
  const re = new RegExp(`^${label}:\\s*(.+)$`, 'im');
  const match = raw.match(re);
  return match ? { text: match[1].trim(), index: match.index } : null;
}

function parseScores(raw) {
  const section = parseSection(raw, 'SCORES');
  if (!section) return { scores: null, index: null };

  const scores = {};
  for (const pair of section.text.split(',')) {
    const [rawKey, rawValue] = pair.split('=').map((s) => s && s.trim());
    if (!rawKey || !SCORE_KEYS.includes(rawKey)) continue;
    const n = parseInt(rawValue, 10);
    if (Number.isFinite(n) && n >= 0 && n <= 100) scores[rawKey] = n;
  }
  return { scores: Object.keys(scores).length > 0 ? scores : null, index: section.index };
}

// photos: [{ poseKey, mediaType, data (base64) }]
// previousTest (optional): { assessment, flaggedLimitations } from the
// athlete's last mobility test, to get a genuine before/after comparison
// instead of just a standalone snapshot.
// athleteContext (optional): { sport, athleticPosition, seasonPhase,
// primaryAthleticGoal, pastInjuries, currentInjuries, jointPain,
// currentFlexibility, currentMobility } pulled from the athlete's written
// intake -- the mobility test is intentionally downstream of that
// questionnaire, not a standalone form.
// Returns { unavailable: true } if no LLM is configured, otherwise
// { assessment, flaggedLimitations, progressNote, trend, potential, scores }
// (progressNote/trend are null with no previous test; potential/scores are
// null if the model didn't return a parseable section for them). potential
// is deliberately scoped to "room for improvement on what this test showed"
// -- never a talent/ceiling prediction, which a mobility test can't support.
const EXT_BY_MEDIA_TYPE = { 'image/jpeg': '.jpg', 'image/png': '.png' };

// Groups by (poseKey, angle) -- a movement's frames may come from several photos across several
// angles now, so grouping by poseKey alone would mix frontal and sagittal measurements under one
// label with no way to tell which is which, exactly the ambiguity biomechanicsMarkers.js warns
// about for the 'either' metric. Runs real pose estimation on each frame, keeps only the metrics
// that are geometrically valid for that specific clip's angle, and reduces each metric across the
// group's frames to its most informative single reading for a movement like this: the minimum
// (deepest point reached -- e.g. squat/landing depth) and maximum (most extreme point reached --
// e.g. peak valgus drift) rather than every individual frame value, which would be noise for the
// prompt. Returns a plain-text block for the prompt, or null if pose estimation is unavailable
// in this environment or detected nothing usable -- callers must work fine with null, same
// fallback contract as llmClient.
// Minimum frames a (movement, angle) group needs before postural_sway_proxy_pct is reported at
// all -- below this, any "spread" computed is just noise dressed up as a number. See
// biomechanicsMarkers.js for why this needs real frame-to-frame data, not the 2 widely-spaced
// vision-LLM frames alone.
const MIN_FRAMES_FOR_SWAY = 4;

// How much the hip-center position drifted from its own average position across a group's
// frames, as a percent of (median) hip width -- the actual numeric "shake" signal. Returns null
// (not 0) when there aren't enough usable frames or hip landmarks weren't detected consistently,
// so a missing reading never gets silently reported as a perfectly steady one.
function computePosturalSway(frames) {
  const usable = frames.filter((f) => f && f.detected && Array.isArray(f.hip_center_xy) && typeof f.hip_width_px === 'number' && f.hip_width_px > 0);
  if (usable.length < MIN_FRAMES_FOR_SWAY) return null;

  const cx = usable.reduce((sum, f) => sum + f.hip_center_xy[0], 0) / usable.length;
  const cy = usable.reduce((sum, f) => sum + f.hip_center_xy[1], 0) / usable.length;
  const widths = usable.map((f) => f.hip_width_px).sort((a, b) => a - b);
  const medianWidth = widths[Math.floor(widths.length / 2)];
  if (!(medianWidth > 0)) return null;

  const maxDrift = Math.max(...usable.map((f) => Math.hypot(f.hip_center_xy[0] - cx, f.hip_center_xy[1] - cy)));
  return Math.round((maxDrift / medianWidth) * 1000) / 10; // % of hip width, 1 decimal
}

// `poseOnlyFrames` (optional): additional frames that exist purely to give pose estimation more
// data points to work with -- e.g. for computing postural_sway_proxy_pct, which needs several
// frames spread across a clip to mean anything. These are never sent to the vision-LLM call
// (assessMobility keeps `images` built from `photos` alone) -- they cost nothing in vision-API
// tokens, only local MediaPipe compute, which is free and fast.
async function buildPoseMetricsBlock(photos, poseOnlyFrames = []) {
  let tmpDir;
  try {
    const allFrames = [...photos, ...poseOnlyFrames];
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mobility-pose-'));
    const framePaths = allFrames.map((p, i) => {
      const ext = EXT_BY_MEDIA_TYPE[p.mediaType] || '.jpg';
      const framePath = path.join(tmpDir, `frame-${i}${ext}`);
      fs.writeFileSync(framePath, Buffer.from(p.data, 'base64'));
      return framePath;
    });

    const results = await analyzeFrames(framePaths);
    if (!results) return null;

    const byGroup = {}; // "poseKey::angle" -> frames
    allFrames.forEach((p, i) => {
      const groupKey = `${p.poseKey}::${p.angle}`;
      (byGroup[groupKey] = byGroup[groupKey] || []).push(results[i]);
    });

    const lines = [];
    for (const [groupKey, frames] of Object.entries(byGroup)) {
      const [poseKey, angle] = groupKey.split('::');
      const detected = frames.filter((f) => f && f.detected);
      if (detected.length === 0) continue;
      const allowed = new Set(validMetricsForAngle(angle));
      if (allowed.size === 0) continue; // e.g. 'overhead': no validated metric formulas for this projection yet

      const values = {}; // metricKey (optionally "side.metricKey") -> array of numbers across frames
      for (const frame of detected) {
        for (const [metricKey] of Object.entries(METRICS)) {
          if (!allowed.has(metricKey)) continue;
          if (metricKey in frame && typeof frame[metricKey] === 'number') {
            (values[metricKey] = values[metricKey] || []).push(frame[metricKey]);
          }
        }
        for (const side of ['left', 'right']) {
          const sideData = frame.sides && frame.sides[side];
          if (!sideData) continue;
          for (const [metricKey] of Object.entries(METRICS)) {
            if (!allowed.has(metricKey)) continue;
            const v = sideData[metricKey];
            if (typeof v === 'number') {
              const k = `${side}.${metricKey}`;
              (values[k] = values[k] || []).push(v);
            }
          }
        }
      }

      const parts = [];
      for (const [key, nums] of Object.entries(values)) {
        if (nums.length === 1) {
          parts.push(`${key}=${nums[0]}`);
        } else {
          const min = Math.min(...nums);
          const max = Math.max(...nums);
          parts.push(`${key}: min=${min}, max=${max} (across ${nums.length} frames)`);
        }
      }

      // Cross-frame metric, not a per-frame value -- computed once per group rather than through
      // the generic per-frame loop above.
      if (allowed.has('postural_sway_proxy_pct')) {
        const sway = computePosturalSway(detected);
        if (sway !== null) parts.push(`postural_sway_proxy_pct=${sway} (across ${detected.length} frames)`);
      }
      if (parts.length > 0) lines.push(`${poseKey} (${angle} view): ${parts.join('; ')}`);
    }

    if (lines.length === 0) return null;
    return 'Automated pose-estimation measurements (MediaPipe body-landmark detection, not a visual '
      + "guess -- real joint-angle geometry computed from detected body landmarks in these athlete's own "
      + 'frames). Weigh these alongside what you see, but note: these are 2D single-camera measurements, '
      + 'some metrics (frontal-plane knee valgus especially) have no validated absolute threshold and '
      + 'should be read as relative/comparative signals only (asymmetry, or change from a previous test), '
      + "not as precise clinical angles -- don't overstate the precision these numbers imply.\n"
      + lines.join('\n');
  } catch {
    return null;
  } finally {
    if (tmpDir) fs.rm(tmpDir, { recursive: true, force: true }, () => {});
  }
}

async function assessMobility(photos, previousTest = null, athleteContext = null, poseOnlyFrames = []) {
  // Computed unconditionally, before the vision-LLM availability check below: MediaPipe pose
  // estimation needs no API key and costs nothing but local CPU, so it must never be skipped just
  // because the (separate, paid) vision-LLM step happens to be unavailable -- a server with no
  // ANTHROPIC_API_KEY should still get every bit of free numeric signal this pipeline can give,
  // even though it can't produce the narrative without a key. See CLAUDE.md's "graceful
  // degradation, not a hard dependency" rule -- the old code had these two independent fallback
  // paths accidentally coupled, which meant this sandbox (no key, but mediapipe installed) could
  // never actually exercise the pose-estimation path through this function at all.
  const poseMetricsBlock = await buildPoseMetricsBlock(photos, poseOnlyFrames);

  if (!isAvailable()) {
    return {
      unavailable: true, assessment: null, flaggedLimitations: [], progressNote: null, trend: null, potential: null, scores: null,
      poseMetricsBlock,
    };
  }

  const hasPrevious = !!(previousTest && previousTest.assessment);
  const system = buildSystem(hasPrevious, athleteContext);

  const poseLabels = photos
    .map((p) => `${fieldByKey(p.poseKey)?.label || p.poseKey} (${ANGLE_LABEL[p.angle] || p.angle})`)
    .join(', ');
  let prompt = `These frames show an athlete performing, in this order: ${poseLabels}. When a movement appears `
    + 'more than once with a different view named, those are the same movement filmed from a different camera '
    + "angle, not a repeat of the movement -- cross-reference what each angle shows rather than treating them as "
    + 'independent observations.';
  if (hasPrevious) {
    prompt += `\n\nTheir previous mobility assessment was: "${previousTest.assessment}"`
      + (previousTest.flaggedLimitations?.length
        ? ` (flagged limitations at the time: ${previousTest.flaggedLimitations.join(', ')})`
        : ' (no limitations flagged at the time)') + '.';
  }

  if (poseMetricsBlock) prompt += `\n\n${poseMetricsBlock}`;

  const images = photos.map((p) => ({ mediaType: p.mediaType, data: p.data }));
  const raw = await generateVisionText({ system, prompt, images, maxTokens: 700 });
  if (!raw) {
    return { unavailable: false, assessment: null, flaggedLimitations: [], progressNote: null, trend: null, potential: null, scores: null, poseMetricsBlock };
  }

  const limitationsSection = parseSection(raw, 'LIMITATIONS');
  let flaggedLimitations = [];
  if (limitationsSection) {
    const list = limitationsSection.text.toLowerCase();
    if (list !== 'none') {
      flaggedLimitations = list.split(',').map((s) => s.trim()).filter((t) => LIMITATION_TAGS.includes(t));
    }
  }

  const { scores, index: scoresIndex } = parseScores(raw);
  const potentialSection = parseSection(raw, 'POTENTIAL');
  const potential = potentialSection?.text || null;

  let progressNote = null;
  let trend = null;
  let assessmentEnd = raw.length;
  for (const idx of [limitationsSection?.index, potentialSection?.index, scoresIndex]) {
    if (idx !== undefined && idx !== null) assessmentEnd = Math.min(assessmentEnd, idx);
  }

  if (hasPrevious) {
    const trendSection = parseSection(raw, 'TREND');
    if (trendSection && TREND_VALUES.includes(trendSection.text.toLowerCase())) trend = trendSection.text.toLowerCase();

    const progressSection = parseSection(raw, 'PROGRESS');
    if (progressSection) {
      progressNote = progressSection.text;
      assessmentEnd = Math.min(assessmentEnd, progressSection.index);
    }
  }

  const assessment = raw.slice(0, assessmentEnd).trim();

  return { unavailable: false, assessment, flaggedLimitations, progressNote, trend, potential, scores, poseMetricsBlock };
}

module.exports = {
  assessMobility, buildPoseMetricsBlock, buildAthleteContextBlock,
  MOBILITY_TEST_POSES, LIMITATION_TAGS, TREND_VALUES, SCORE_KEYS,
  VALID_ANGLES, anglesForPose, BIOMECHANICS_CHECKLIST,
};
