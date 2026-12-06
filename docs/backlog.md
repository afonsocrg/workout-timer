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
- Show the weight it was done with (weighted work)? Is "last time" only
  at the same weight?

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
- With weighted work: records per weight, or heaviest weight for N reps?

## Assisted work

**Idea.** A third kind of work step, next to Work and Weighted work: the
weight is how much a machine or band helps (e.g. assisted pull-ups, −20 kg).

**Why.** Assisted exercises progress by needing less help, which neither
plain nor weighted work can record.

**Open questions.**
- Stored as its own field (`assist`, in `unit`) or as a negative `weight`?
- Bands don't have a number: allow a label (light / medium / heavy) instead?
- How records and "last time" treat it: less assistance is better.

## Manual log entries

**Idea.** Add an entry to the log by hand, for a workout done without the
timer (e.g. a run): it shows in the Log and on the Home calendar like any
other.

**Why.** The log and calendar are meant to show consistency over time; a
workout that wasn't timed in the app still counts.

**Open questions.**
- What's entered: name, date and start time, duration? Anything else
  (distance, a note, effort — see "Post-workout effort feedback")?
- Pick one of the saved workouts ("I did Push day, didn't time it"), or a
  free name ("Run")? Both? Free names could be suggested from earlier
  manual entries.
- For a saved workout, log it as planned (its steps, with planned times and
  reps), or just name + duration?
- Where to add it: a + on the Log tab, tapping a day on the calendar, or both?
  Can a manual entry be edited later?
- Data model: entries have `workoutId`, `planned`, `segs`. A manual entry
  probably has `status: 'manual'` (or a `manual: true` flag), no `workoutId`
  (or an optional one), and empty `segs`; `startedAt` / `endedAt` / `dur`
  from what's entered. Check what code assumes `workoutId` or non-empty
  `segs` (the log entry screen already copes with no segs).
- Should manual entries count towards personal records? Probably not, or only
  for what was entered.

## Adjust a workout in the preview, just for this run

**Idea.** On the preview screen, right before starting, tap a step's reps,
time or weight to change it with the usual wheels. The change applies to the
run about to start; the log records what was actually done.

**Why.** Small ad hoc changes (a heavier weight today, fewer reps because
you're tired) without opening the editor and changing the saved workout.

**Open questions.**
- Saved to the workout or not? Options: never (one run only); ask after the
  run ("Keep these changes?"); or a "Save to workout" toggle on the preview.
- Granularity: the preview lists every round separately (Dips, round 1/2/3).
  Does a change apply to that one round, or to the step in every round? Per
  round would allow pyramids for one run, though the plan itself can't hold
  them (see the decision log, "Weighted work").
- What can change: reps, time, weight. Also skipping a step, or adding a
  round? (Keep it to amounts and weights at first?)
- How it looks: the right-hand amounts become tappable (a hint that they're
  editable, e.g. a subtle pill), changed values marked so it's clear the run
  differs from the saved plan, and a way to reset.
- Implementation: edit a copy of the workout (`structuredClone`) and start
  the run from it, so the saved workout is untouched; `workoutId` and step
  ids stay the same so the log still links back. Per-round changes would
  instead edit the flattened segments.
- Leaving the preview drops the changes? Or keep them until the run starts?
