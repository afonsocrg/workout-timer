# Backlog

Ideas to spec before building. Each entry: what it is, why, and the open
questions to settle first. Move an item out (and into the decision log) once
it's decided and built.

---

## Post-workout effort feedback

**Idea.** When a workout finishes, ask for a quick rating of how it went in
terms of effort, and keep it with that run in the log.

**Why.** Track how hard sessions felt over time, not just that they happened.

**Open questions.**
- Scale: RPE 1–10, a 1–5 scale, or a few labels (easy / ok / hard / max)?
- Required, skippable, or editable later from the Log?
- Effort only, or also a short free-text note?
- Where it shows: Log entries, the Home calendar (e.g. colour by effort)?
- Data model: a new optional field on log entries — needs a schema version
  bump and a migration (see [data model](data-model.md)).

## Weight on work steps

**Idea.** An optional **weight** on a Work step, next to its amount (time,
reps, or to failure): e.g. Bench press · 10 reps · 60 kg. It's set in the
editor and shown in the workout preview (and on the run screen). Bodyweight
is also an option.

**Why.** For lifting, the weight is half of what defines a set; without it a
plan (and the log) can't say what was actually done.

**Open questions.**
- Units: kg only, kg/lb as an app setting, or per step?
- How "bodyweight" is stored: no weight at all, a `bodyweight: true` flag, or
  bodyweight plus extra weight (weighted pull-ups, +10 kg)? Assisted (−20 kg)?
- Picker: a wheel like the others? Range and step (0.5 / 1 / 2.5 kg)?
- In Intervals, one weight for every round, or per round (pyramids, drop
  sets)? Can it be changed during a run, and is the change kept in the log
  only or also in the plan?
- The log records the weight per segment (what was actually lifted), so
  history survives edits to the plan.
- Data model: a new optional field on Work steps and log segments. Like
  `reps` and `toFailure`, probably no schema bump; record it in the
  [decision log](decisions.md).

## Show the last set to failure while running it

**Idea.** On a set to failure, the run screen shows how it went last time:
e.g. "Last time: 12 reps · 60 kg · 3 Dec".

**Why.** A target to beat, right when it matters.

**Open questions.**
- What counts as "the same exercise": the same step (`stepId`, so only this
  workout), or the same exercise name across workouts? Names drift
  ("Pull-ups" vs "Pullups"); is a normalised name enough?
- In Intervals: last time's same round, or this run's previous round, or
  both ("Round 1 today: 12 · last time: 11")?
- Show the last time, or the best? Both?
- Where on the run screen, so it fits in portrait and landscape without
  moving the big text (e.g. replacing or next to "Next: …")?
- Should the reps prompt after the set say whether it beat last time?
- Depends on: weight (above), to show the weight it was done with.

## Personal records: 🔥 on the calendar and the log

**Idea.** When a run beats a personal record, the Home calendar shows a fire
icon on that day, and the Log shows one before that workout.

**Why.** Makes progress visible and motivating at a glance.

**Open questions.**
- What is a record? Candidates: most reps in a set to failure (per exercise,
  per weight?), heaviest weight for a number of reps, fastest time for a
  whole workout, most total reps in a workout. Which ones count at first?
- Per exercise (by name or `stepId`) or per workout?
- Computed from the log when shown (always consistent, even after an entry is
  removed or a log is imported), or stored on the entry when the run ends
  (a snapshot; can go stale)? Computing is probably cheap enough.
- Does the first time ever doing an exercise count as a record? (Probably
  not, or every first run is on fire.)
- Ties: a record only when strictly beaten?
- The log entry screen could say which record was beaten ("Pull-ups: 14 reps,
  best was 12"). The done screen too, right after the run.
- Depends on: weight (above), for weight-based records.
