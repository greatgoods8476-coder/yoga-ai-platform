# Injury Prevention Research → App Behavior

This is the sports-science knowledge base behind FlexIQ's mobility test and
pose recommendations — a working reference, not a standalone manuscript.
Every entry here was pulled from real search results during development
(mostly PubMed Central open-access full text, plus a few meta-analyses and
reviews), not assumed. Where evidence is thin, contested, or caveated, that's
stated plainly rather than smoothed over — overclaiming here is exactly the
kind of mistake this doc exists to prevent (see the pelvic-tilt entry below,
which is a real example of research catching an overclaim already shipped
and fixing it). See `docs/ROADMAP.md`'s changelog entries for when each
finding landed in code, and `backend/src/services/mobilityAssessment.js`
(`BIOMECHANICS_CHECKLIST`, the `LIMITATIONS` tag-reasoning) for where it
actually lives.

**Project scope this all serves**: football, basketball, and track athletes
("for now"), with the mobility test and corrective content deliberately
narrowed to feet (strength/flexibility/posture), knee (posture/strength/
stability), hip, and low back/pelvis (anterior & posterior pelvic tilt +
strength). Shoulder mobility was deliberately cut from the test. The
explicit product goal is preventing injury — **mostly non-contact injury**,
not contact injury, which is why most of this doc is about movement
mechanics under an athlete's own control (deceleration, cutting, landing,
sprinting), not collision avoidance.

## Non-contact ACL injury: mechanism and what actually predicts it

The best-supported mechanism: a **deceleration task** (planting/cutting,
landing from a jump) in the first ~50-70ms after foot contact, with the
knee close to full extension, dynamic knee valgus (caving inward), the foot
fixed flat on the ground, and body weight loading over that leg. This isn't
one single study — it's the convergent picture across systematic reviews.

- Deceleration with a **shallow knee bend** (small knee flexion angle) plus
  high impact ground-reaction force plus a valgus moment is the highest-risk
  combination in stop-jump studies.
- **Foot strike matters**: a rearfoot/flat-footed plant is associated with
  higher hip/knee internal-rotation moments; a forefoot plant appears
  protective. This is a real, actionable, and previously-missing criterion.
- **Trunk position matters**: increased lateral (sideways) trunk flexion
  during a cut is linked to higher knee loading and injury risk; sagittal
  (forward/back) trunk lean is a separate axis and isn't automatically a
  fault the same way.
- **Real caveat — the performance-injury conflict**: some techniques that
  make cutting *faster* (e.g. certain trunk/limb positions) are in direct
  tension with the technique that's *safer*. This isn't a solved problem in
  the literature, and it's a reason to coach toward "good enough and safe"
  rather than chasing a single "correct" cutting technique as if performance
  and safety always point the same way.
- Non-modifiable/structural risk factors also cited: generalized joint
  laxity, a narrow intercondylar notch, decreased hamstring-to-quad strength
  ratio, and (in women) elevated BMI — these explain why two athletes with
  identical technique can have different real risk, and why the app should
  never claim to "clear" anyone of injury risk from a visual screen alone
  (this mirrors the FMS-validity caution already documented in ROADMAP).

**What this means for the app**: the `movement_quality` biomechanics
checklist (the jog/direction-change/single-leg-finish movement — the one
test that actually captures a loaded, sport-like deceleration moment) now
explicitly checks: knee-bend depth *at the direction change specifically*
(distinct from the static squat test), dynamic valgus *during the cut*
(distinct from squat-based valgus), foot-strike pattern on the plant
(flat/heel vs. front-of-foot), and lateral (not just forward) trunk lean.
The `LIMITATIONS` tag-reasoning flags `strength`/`balance` for a shallow or
valgus deceleration, `ankle_mobility`/`strength` for a flat-footed plant,
and `core`/`balance` for excessive lateral trunk lean. A new
`deceleration-stick-landing-drill` pose directly rehearses the protective
pattern (deep, quiet, knee-aligned stick) rather than just stretching
around the problem.

Sources: [Biomechanical risk factors of non-contact ACL injuries](https://cdr.lib.unc.edu/downloads/vx021q54t) ·
[Prevention of non-contact ACL injuries, Part 1: mechanisms (PubMed)](https://pubmed.ncbi.nlm.nih.gov/19452139/) ·
[Biomechanical determinants of performance and injury risk during cutting: a performance-injury conflict?](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8363537/) ·
[Biomechanical risk factors for increased ACL loading and injury: a systematic review](https://pmc.ncbi.nlm.nih.gov/articles/PMC11826863/) ·
[Sensorimotor and molecular mechanisms of non-contact ACL injury](https://pmc.ncbi.nlm.nih.gov/articles/PMC13676431)

## Jump-landing mechanics (basketball-specific)

Case-control and cohort studies consistently associate **shallower knee
flexion on landing** and **more knee valgus** with higher injury risk —
injured adolescent basketball players landed with ~57° average peak knee
flexion vs. ~66° for uninjured controls in one case-control study (caveat:
cross-sectional, can't prove landing style *causes* injury rather than
reflecting it). Basketball players specifically showed less peak knee
flexion and more valgus than floorball players in a larger comparison,
suggesting good landing mechanics don't just develop automatically from
playing the sport — they need to be coached. Poor core strength/endurance
is linked to worse trunk control on landing (more trunk flexion or lateral
flexion), and a short core-training block measurably reduced trunk flexion
and knee internal rotation during landing in volleyball players. One
further nuance: *more* forward trunk flexion on landing (not lateral) was
linked to *lower* patellar tendon force in elite volleyball/basketball
players — reinforcing that forward trunk lean and sideways trunk lean are
not the same thing and shouldn't be flagged the same way.

**What this means for the app**: same checklist/tag changes as the ACL
section above (the jump-landing and cutting-deceleration literature point to
the same core criteria), plus the new `deceleration-stick-landing-drill` and
`nordic-hamstring-curl` poses, plus the earlier `pelvic-tilt-control-drill`/
`dead-bug-core-drill` additions, which build the exact core control this
research says is protective on landing.

Sources: [Knee movement patterns of injured vs. uninjured adolescent basketball players landing from a jump](https://pmc.ncbi.nlm.nih.gov/articles/PMC1450282/) ·
[Knee control and jump-landing technique in young basketball and floorball players](https://pubmed.ncbi.nlm.nih.gov/26701826) ·
[Prediction of knee injury risk during drop-jump landing via core-related measurements](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8493216/) ·
[Immediate effects of altering sagittal trunk position during jump-landings in athletes with/without patellar tendinopathy](https://researchsystem.canberra.edu.au/ws/files/8249351/00005768_900000000_97162.pdf)

## Change-of-direction (cutting) technique: trainable, and worth training

Cutting technique can genuinely be coached in youth/adolescent athletes
without hurting performance — a real, encouraging finding, not just
theoretical:

- A six-week change-of-direction speed + technique-modification program in
  male youth soccer players reduced high-risk movement deficits and
  *improved* cutting performance at the same time — not a speed-for-safety
  trade-off in that study.
- Separately, adolescent-specific cutting-technique training improved
  movement quality without impairing cutting performance.
- **Puberty changes cutting mechanics for the worse, especially in girls**:
  a longitudinal study of 172 high-school female athletes found cutting
  strategy shifts toward greater quadriceps/ligament dominance through
  puberty, which tracks with higher ACL risk — meaning *when* in an
  athlete's development this is coached may matter, not just whether.
- Sharper cutting angles (90°/135°/180°) are associated with higher
  injury-related knee loading than shallower ones, and there's an observed
  "angle-velocity trade-off" — athletes naturally take a shallower angle
  when approaching faster. Drilling a range of angles, not just the sharpest
  one, is a reasonable coaching implication.

**What this means for the app**: supports keeping `movement_quality`'s
"change direction quickly a couple of times" as a real-content test rather
than a throwaway filler movement, and supports a future direction (not yet
built) of giving cutting-specific coaching cues in the assessment output,
not just generic "work on balance."

Sources: [Cutting technique modification manuscript](https://e-space.mmu.ac.uk/635468/3/Manuscript_20240304_static_LT%20-%205th%20march.pdf) ·
[When puberty strikes: longitudinal changes in cutting kinematics in 172 high-school female athletes](https://www.researchgate.net/publication/353671219_When_puberty_strikes_Longitudinal_changes_in_cutting_kinematics_in_172_high-school_female_athletes) ·
[Effects of six-weeks change-of-direction speed and technique modification training](https://www.mdpi.com/2075-4663/7/9/205) ·
[Kinematics of 90° change of direction in young football players — CUTtheACL study](https://www.researchgate.net/publication/380400748_Kinematics_of_90_change_of_direction_in_young_football_players_Insights_for_ACL_injury_prevention_from_the_CUTtheACL_study_on_6008_trials)

## Structured neuromuscular warm-ups (FIFA 11+) actually reduce injury rates

Unlike most of the mechanism research above (which is observational/model-
based), this is real intervention evidence with injury *outcomes*, not just
risk-factor proxies:

- A network meta-analysis found FIFA 11+ had the **largest effect on ACL
  injury risk** among compared exercise programs vs. usual training.
- A 2025 meta-analysis of RCTs found FIFA 11+ significantly reduced ankle
  injury rates (RR 0.67); another meta-analysis of 9 studies / ~11,700
  athletes found a 38% relative risk reduction for ankle injuries overall,
  with a 43% reduction specifically attributed to FIFA 11+.
- A broader review found neuromuscular training (FIFA 11+ especially)
  significantly reduces lower-limb injury rates vs. standard warm-ups, with
  higher adherence and coach education improving the effect size — i.e. this
  is a program that actually works, but only if it's actually done
  consistently and taught well, not just handed out as a PDF.
- **Caveat**: sex-specific findings are inconsistent across reviews — one
  says women benefit more (especially for ACL), another found the ankle-
  injury effect wasn't significant in women. Don't over-read either
  direction from a single review.

**What this means for the app**: this is the strongest evidence in this
whole doc that *structured, consistent* neuromuscular/movement-quality
training (not just stretching) measurably prevents the exact injuries this
product targets. It's the evidence base behind continuing to prescribe the
strength/control drills (`wall-squat-knee-tracking-drill`,
`deceleration-stick-landing-drill`, `pelvic-tilt-control-drill`,
`dead-bug-core-drill`, `nordic-hamstring-curl`) as real prescribed training,
not filler alongside the stretches.

Sources: [FIFA 11+ and ACL injury risk — network meta-analysis (JSAMS)](https://www.jsams.org/article/S1440-2440(24)00049-5/fulltext) ·
[Impact of FIFA 11+ on ankle injury reduction — systematic review and meta-analysis](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12371935/) ·
[Effectiveness of neuromuscular training in preventing lower-limb soccer injuries](https://pmc.ncbi.nlm.nih.gov/articles/PMC11899896/) ·
[Impact of FIFA 11+ on injury incidence — systematic review of RCTs](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12856364/)

## Hamstring strain: eccentric strength is the one clearly modifiable lever

- Meta-analyses converge on **eccentric hamstring training (the Nordic
  curl) roughly halving hamstring strain rates** in programs that include
  it (figures across sources range ~50-70%; treat the higher end cautiously
  since it traces to a narrative review, not a meta-analysis).
  Mechanistically it targets eccentric hamstring strength specifically, a
  well-established modifiable risk factor independent of overall strength.
- A fast, stretch-shortening variant produced higher peak knee-flexor force
  than the standard slow-eccentric version in elite athletes and may also
  help sprint performance — but most of the actual *injury-prevention*
  evidence used the slow version, so that's still the safer default to
  prescribe.
- **Sprint mechanics as a separate risk factor are genuinely unsettled.**
  Some studies link a higher peak hip-extension moment in early stance, or
  excessive anterior pelvic tilt / delayed hip extension / longer ground
  contact time, to higher hamstring-strain risk; a faster sprinter's greater
  hip flexion at footstrike may itself raise strain load even though it
  helps speed (another performance-injury conflict, same shape as the
  cutting one above). But a 2023 review of this specific question concluded
  the evidence "was unable to provide a clear and nonconflicting
  perspective," with only 3 of its sources judged low risk of bias. This is
  a real, named evidence gap, not a settled finding — don't build anything
  that claims to assess sprint-mechanics hamstring risk from a mobility
  test, since the underlying science itself doesn't support a confident
  claim there yet.
- Foot-intrinsic-muscle strength specifically (as opposed to ankle
  dorsiflexion range/strength, already covered in ROADMAP) returned almost
  nothing in search — a genuine, named evidence gap, not something found
  and omitted.

**What this means for the app**: added `nordic-hamstring-curl` as a real
prescribed strength drill (not a stretch) — the pose library previously had
hamstring *flexibility* content only, nothing addressing the one lever with
actual meta-analytic injury-reduction evidence behind it. Deliberately did
**not** add any sprint-mechanics-based assessment criteria to the mobility
test, since the evidence for that link is explicitly unsettled.

Sources: [Nordic hamstring curls — narrative review](https://www.researchgate.net/publication/382697586_Nordic_Hamstring_Curls_are_a_Remedy_for_Hamstring_Muscle_Injury_A_Narrative_Review) ·
[Differences in peak knee flexor force between eccentric-only and combined Nordic variants](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9961423/) ·
[Speed matters in Nordic hamstring exercise](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10383276/) ·
[Exploring the role of sprint biomechanics in hamstring strain injuries — current opinion](https://link.springer.com/article/10.1007/s40279-023-01925-x) ·
[Mechanisms of hamstring strain injuries in sprinting — scoping review](https://pmc.ncbi.nlm.nih.gov/articles/PMC13661361)

## Earlier findings (already in ROADMAP.md, cross-referenced here for completeness)

- **FMS-style composite movement screens are not well-supported as
  standalone injury predictors** in recent research (NCAA D2, high-school
  cohorts, a 2021 critical review) — this is *why* the app's assessment
  output never claims to "clear" an athlete of injury risk, only that
  something's "worth a closer look."
- **Dynamic knee valgus is a real, repeatedly-identified risk marker** in
  prospective 3D studies, but 2D/observational screens (what this app's
  vision-based test actually is) "catch high-valgus athletes better than
  high-load athletes," and no single test predicts ACL injury alone —
  consistent with keeping valgus as one signal among several.
- **Prior injury is the single most significant risk factor for future
  injury**; individualized, gradual reloading beats fixed periodization;
  early return-to-play raises reinjury risk. This is the evidence behind
  `decideLevelChange`'s two-signal-agreement gating and the athlete-context
  injury-history weighting already in `mobilityAssessment.js`.
- **Anterior pelvic tilt**: a mild tilt is extremely common (~85% of males,
  ~75% of females) and usually symptom-free; the popular "tight hip flexors
  → weak glutes → low back pain" causal chain is widely believed in
  practice but thinly evidenced. This is the finding that caused an
  already-shipped overclaim to be rewritten — see the `BIOMECHANICS_CHECKLIST`
  hip/trunk bullets, which now only flag a *pronounced or asymmetric* tilt.
- **Ankle dorsiflexion deficit** (range, and in female athletes specifically
  concentric strength) is tied to real injury risk — ankle sprain, Achilles
  tendinopathy, metatarsal stress fracture, patellar tendinopathy —
  mechanistically via increased knee valgus and higher landing forces when
  the ankle can't supply enough range. This surfaced a real bug (four
  calf/ankle poses with no tags, unreachable by the limitation-flagging
  pipeline) that's now fixed with a dedicated `ankle_mobility` tag.
- **No validated "ideal posture" standard exists** — visual judgment of
  lumbar lordosis/kyphosis against a plumb line has poor validity against
  actual radiographs and inconsistent inter-rater reliability even when
  intra-rater reliability is fair. This is a direct argument against ever
  building a rigid "this is what the ideal body should look like"
  comparison claim into the product.

## The foot-to-knee kinetic chain, down to the big toe specifically

The user asked for granularity down to "foot arch, big toe movement to knee
mobility" specifically, so this is a deeper dive on one link of the chain
rather than a new topic area.

- **The big toe needs a lot of dorsiflexion for normal push-off** —
  estimates vary a lot by measurement method (passive vs. loaded, barefoot
  vs. shod), from ~45-65° in a stiff shoe up to 60-90° barefoot in older
  literature. The exact number matters less than the mechanism: hallux
  dorsiflexion drives the **windlass mechanism** — it tensions the plantar
  fascia, which raises and stiffens the medial arch for propulsion. Newer
  biomechanics work (high-speed X-ray of running, cadaver loading studies)
  complicates the classic 1954 "rigid cable" model of this — the fascia
  behaves more dynamically than that, and the arch was found to be *more*
  flexible, not stiffer, when the windlass engages — but the core
  functional link (big toe motion → arch/propulsion behavior) holds up.
- **"Functional hallux limitus" is the clinically important version of
  this for an athletic population**: the joint can test as having normal
  range when checked passively (non-weight-bearing), but becomes
  pathologically restricted only once real bodyweight and gait speed are
  on it. This is exactly why this app's `movement_quality` test (a real
  loaded push-off during the jog/direction-change) is a more reliable place
  to catch this than the static heel-raise in `foot_ankle` — a structural
  point now reflected directly in the checklist text.
- **When the big toe can't do its job, the body visibly compensates** —
  gait studies on hallux limitus/rigidus patients found reduced step
  length, increased forefoot supination at push-off, and (per clinical
  review, not a controlled trial) compensations extending well beyond the
  foot into the knee, hip, and even lumbar region: externally rotating the
  leg to roll off the medial foot edge, excessive supination, vertical
  toe-off, or prolonged double-leg stance. This is a distinct finding from
  a generic duck-feet/hip-rotation pattern, and the checklist now tells the
  model to tell the two apart (a foot that already points forward but
  still rolls off the outside edge specifically at toe-off points at the
  toe/joint itself, not the hip).
- **Foot pronation/arch collapse is mechanically coupled further up the
  chain**: subtalar pronation is linked to tibial internal rotation (the
  tibia rotates inward as the foot everts under load), and gait studies
  found pronated feet show more knee internal rotation and more severe
  dynamic knee valgus — described in one study as affecting "the whole
  lower limb kinematic chain," not just the local joint. This is the direct
  evidence that an arch-collapse finding in the `foot_ankle` test and a
  knee-valgus finding in the `knee_squat` test may be the *same* underlying
  issue seen at two joints, not two unrelated findings — so the checklist
  now explicitly tells the model to reason across those two movements
  rather than scoring them independently. Caveat: this chain is well
  supported *mechanistically*, but the causal size of the effect in people
  who go on to get hurt is still not firmly established — stated as a
  coupling pattern worth naming, not a guaranteed injury predictor.
- **Intrinsic foot muscle training is measurably real but its performance
  payoff is thin**: an MRI study found the short-foot exercise and related
  toe-isolation exercises (toe-spread, first-toe extension, 2nd-5th-toe
  extension) activate the intrinsic foot muscles substantially (roughly
  9-35% more than rest, varying by exercise). What's *not* well-established
  yet is whether that activation reliably translates into better running
  performance or fewer injuries — one review called the evidence for
  running improving intrinsic foot muscle strength "limited," and said
  more research specifically in healthy athletic populations is still
  needed. This is why the new `big-toe-independence-drill` is framed as
  "builds a specific motor-control pattern the EMG research links to
  windlass/arch function," not as a performance or injury-prevention
  guarantee — the activation evidence is solid, the downstream payoff
  claim is not yet.

**What this means for the app**: the `foot_ankle` checklist bullet now
explicitly separates "ankle dorsiflexion" from "big-toe/first-joint
dorsiflexion specifically" and names the visual compensation pattern
(weight rolling to the outside edge, external leg rotation) that indicates
a hallux-specific limitation rather than a general ankle one. The
`movement_quality` bullet connects a loaded push-off finding back to the
same underlying issue even if the static heel-raise test looked normal.
The LIMITATIONS tag-reasoning now distinguishes a whole-leg duck-feet
pattern (hip-driven, flag `hip_opener`/`strength`) from a toe-specific
roll-off (flag `ankle_mobility` instead), and explicitly instructs reasoning
across the foot and knee movements as one chain rather than two independent
scores. Added `big-toe-independence-drill` (toe-isolation motor control) to
the pose library alongside the existing `short-foot-arch-activation`,
`ankle-dorsiflexion-drill`, and `kneeling-plantar-stretch` — pose library
now at 158.

Sources: [Functional Hallux Limitus (ResearchGate)](https://www.researchgate.net/publication/24433088_Functional_Hallux_Limitus) ·
[Exploring the association of hallux limitus with baropodometric gait pattern changes](https://pmc.ncbi.nlm.nih.gov/articles/PMC11939645/) ·
[The extensibility of the plantar fascia influences the windlass mechanism during human running](https://royalsocietypublishing.org/rspb/article/288/1943/20202095/86044/The-extensibility-of-the-plantar-fascia-influences) ·
[Influence of the windlass mechanism on arch-spring mechanics during dynamic foot arch deformation](https://pmc.ncbi.nlm.nih.gov/articles/PMC6127178/) ·
[Evaluating the coupling between foot pronation and tibial internal rotation](https://www.researchgate.net/publication/268230633_Evaluating_the_Coupling_Between_Foot_Pronation_and_Tibial_Internal_Rotation_Continuously_Using_Vector_Coding) ·
[Foot-targeted rehabilitation for pronation-related anterior knee pain](https://pmc.ncbi.nlm.nih.gov/articles/PMC13477494/) ·
[Effects of Hallux Limitus on plantar foot pressure and foot kinematics during walking](https://www.researchgate.net/publication/6806601_Effects_of_Hallux_Limitus_on_Plantar_Foot_Pressure_and_Foot_Kinematics_During_Walking) ·
[Intrinsic foot muscle activation during specific exercises — MRI study](https://pmc.ncbi.nlm.nih.gov/articles/PMC5094843/) ·
[Running performance: foot and ankle intrinsic muscle training](https://www.doctorsofrunning.com/running-performance-foot-and-ankle/)

## What's still a genuine evidence gap (not yet searched, or searched and thin)

- Foot intrinsic-muscle strength specifically (toe-flexor/short-foot
  testing) and its link to injury risk — thin results so far.
- Sprint-mechanics-to-hamstring-injury causality — actively unsettled in
  the literature itself, not just under-researched here.
- Any validated single "good posture" visual standard — doesn't appear to
  exist; treat this as a permanent constraint on product claims, not a gap
  to eventually fill.
