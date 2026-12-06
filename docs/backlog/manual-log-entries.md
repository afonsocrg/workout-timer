# Manual log entries, and editing the log

[← Backlog](README.md)

## Idea

Two related changes, specced together since they share the entry editor:

1. **Manual entries:** log something done without the timer: a run, a surf,
   or a workout done from a notepad. A workout can start from a saved plan
   (expanded into its sets, then adjusted) or from nothing.
2. **Editing entries:** any entry can be corrected after it's saved, including
   timer entries (more reps than planned, a different weight).

## Why

The log and calendar show consistency over time; activities outside the app
still count. Some people don't want a phone at the gym but still want the
log, and with their plans in the app, logging a session is picking what they
did and adjusting it. And a timer entry records what the plan said for reps
and weight, which isn't always what happened.

## Decided

### Two sources, typed manual entries

- Every entry has a **source**: `timer` (a run of the timer, as today) or
  `manual` (entered by hand).
- Manual entries have a **kind**, each with its own fields. Kinds live in one
  table in the code, so adding one later is small:

  | Kind      | Fields |
  |-----------|--------|
  | `workout` | name, when, duration (optional), sets |
  | `run`     | when, duration (optional), distance (optional) |
  | `surf`    | when, duration (optional) |

  Run and surf have no personal records for now.
- The user is trusted: manual entries count like timer entries everywhere
  (calendar, streak, stats, the "last time" hint on sets to failure, and
  [personal records](personal-records.md) once built).

### Manual workout from a plan

- The plan is expanded the way a run is (`buildSegments()`): Intervals become
  one row per round. **Rests are dropped**: only work sets are listed.
- Each set starts with the plan's name, amount (reps or time) and weight.
  A **set to failure starts blank** and has to be filled in (or the set
  removed) before saving, so no count is made up.
- Everything can be edited before saving: names, amounts, weights, order
  (drag), removing and adding sets. Same controls as the workout editor
  (`bindStepAmount`, `bindStepWeight`, `bindDragHandle`).
- The entry keeps `workoutId`, and each set its `stepId` and `round`, so the
  "last time" hint and records can match exercises across timer and manual
  entries.
- Nothing is written back to the plan.
- A workout can also be logged from nothing: name it and add sets.

### Duration

- Optional on every manual kind. A manual workout from a plan starts with the
  plan's estimate (the preview's total, rests included); the user can change
  it or pick **"I don't know"**, and can still save. Stored as `dur: null`.
- Wherever a duration is shown or summed, `null` shows as nothing ("–") and
  adds nothing.

### Distance

- Entered in the unit the user picks: **km or mi**, stored as entered
  (`distance` + `distUnit`), no conversion, like weights.
- The unit defaults to the one used in the last run entry, else km. Derived
  from the log like `defaultUnit()` for weights, so no separate preference to
  store.
- Pace (time per km / mi) is shown when both duration and distance are known;
  not stored.

### Editing entries

- **Manual entries:** everything can be edited after saving, in the same
  editor used to create them. The kind can't change.
- **Timer entries:** what was *entered or assumed* can be corrected, what was
  *measured* can't:
  - editable: the entry's name; each work set's name, reps (including the
    count of a set to failure, or adding one to a skipped one) and weight;
  - not editable: times (`took`, `startedAt`, `endedAt`, `dur`, `planned`),
    which sets there were, and their order.
- An edited entry gets `editedAt`, so it's known that it's been changed.
  Original values aren't kept.

### Where to add one

- A **+ on the Log tab**, which asks Workout / Run / Surf. "When" defaults to
  now; can be any past date and time.
- **"Log without the timer"** on a workout's preview: opens the manual
  workout editor already filled from that plan.

### Looks

Not a concern for now: build it plainly, reusing the existing rows. Once there
are real manual and edited entries to look at, rework how the Log (and the
calendar) show them. Separate backlog item, when it comes to it.

## Data model (proposed)

```
LogEntry  { id, source, kind, name, status, startedAt, endedAt, dur, createdAt, editedAt?,
            workoutId?, planned?, segs, distance?, distUnit? }
```

| Field       | Timer entry | Manual entry |
|-------------|-------------|--------------|
| `source`    | `'timer'` | `'manual'` |
| `kind`      | `'workout'` | `'workout'` \| `'run'` \| `'surf'` |
| `name`      | Workout name | Workout name; for run / surf, editable, starting as "Run" / "Surf" |
| `status`    | `'done'` | `'done'` |
| `startedAt` | Measured | The "when" entered |
| `endedAt`   | Measured | `startedAt + dur`, or `startedAt` when `dur` is `null` |
| `dur`       | ms, measured | ms, or `null` (don't know) |
| `workoutId` | Always | Only when started from a plan |
| `planned`   | ms | Absent |
| `segs`      | As today | Workout: one per set, no rests (below). Run / surf: `[]` |
| `distance`, `distUnit` | – | Run only, both or neither; `distUnit` is `'km'` \| `'mi'` |
| `createdAt` | When saved (migration: `endedAt`) | When saved |
| `editedAt`  | Set when edited | Set when edited after the first save |

A manual set reuses `LogSeg` without the timing fields:

```
{ type: 'work', label, stepId?, round?, reps?, toFailure?, weight?, unit?, took? }
```

`took` (ms) is the time for a timed set (e.g. a 0:30 plank); rep sets have
none.

**Schema:** bump `SCHEMA_VERSION` to 2. `MIGRATIONS[1]` sets
`source: 'timer'`, `kind: 'workout'` and `createdAt: endedAt` on every entry. Import must then run
`MIGRATIONS` on older files instead of refusing them (already listed as a
consequence of versioning), or every existing backup becomes unimportable.

**Code that assumes timer entries** and needs a look: `validLogEntry()`
(requires `workoutId`, numeric `dur` and `planned`), `openEntry()` (reads
`took`, `startedAt` on every seg, `planned`, paused time), the Log row
(`fmt(e.dur / 1000)`), `lastRepsDone()` (fine: matches on `stepId`).

## Open questions

None: settled below (2026-12-06).

- Run and surf entries have editable names, starting from a default per kind
  ("Run", "Surf").
- The Log's stats count every entry, timer and manual.
- Distance is a typed field that brings up the phone's number keyboard
  (`inputmode="decimal"`), not wheels.
- The Log list doesn't mark edited entries. The entry screen shows, muted,
  "Created …" and, once edited, "Last modified …". This needs `createdAt` on
  every entry (when it was saved; for timer entries the migration uses
  `endedAt`), since a manual entry's "when" can be days before it was logged.
- Leaving the manual editor (or an edit) with unsaved changes asks to confirm.
