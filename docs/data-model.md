# Data model

How workout plans and history are stored. The source of truth is the code
(`app.js`, top of the file); keep this page in sync when the shapes change,
and record the reasoning in [decisions.md](decisions.md).

## Storage

Data lives in `localStorage`, on the device, under three keys:

| Key                      | Value          | Written when |
|--------------------------|----------------|--------------|
| `workout-timer.version`  | number         | Data is created or migrated. |
| `workout-timer.workouts` | `Workout[]`    | Any edit to a workout, or the list order (Workouts tab order). |
| `workout-timer.log`      | `LogEntry[]`   | A run finishes, or an entry is added by hand, edited or removed. Oldest first (by `endedAt`). |

The workouts and the log are separate so that editing a workout (saved on
every keystroke) doesn't rewrite the whole history.

**Units:** durations in a plan are **whole seconds**; every time in the log is
in **milliseconds**. All ids are short random strings (`uid()`), unique within
the store.

## Types

```
Workout    { id, name, items: Item[] }

Item       = Step | Intervals                  // top level of a workout
Step       = Work | Rest

Work       { id, type: 'work', name, dur, reps?, toFailure?, weight?, unit? }
Rest       { id, type: 'rest', dur }
Intervals  { id, type: 'intervals', name, rounds, restBetween, steps: Step[] }

LogEntry   { id, source, kind, name, status, startedAt, endedAt, dur, createdAt, editedAt?,
             workoutId?, planned?, segs: LogSeg[], distance?, distUnit? }
LogSeg     { type, label, stepId?, round?, planned, reps?, toFailure?, weight?, unit?, took, skipped?, startedAt, endedAt }
ManualSet  { type: 'work', label, stepId?, round?, reps?, toFailure?, weight?, unit?, took? }
```

### Workout

| Field   | Type     | Notes |
|---------|----------|-------|
| `id`    | string   | Stable; a duplicated workout gets new ids for itself and every item/step. |
| `name`  | string   | Shown on cards and in the log. An emptied name becomes `"Untitled"`. |
| `items` | `Item[]` | Run in order. May be empty (the workout then can't be started). |

Every run starts with a fixed **"Get ready"** countdown (`PREP_SEC`). It is not
part of the plan and is not stored.

### Work

Used both as a top-level item and inside an Intervals block.

| Field  | Type             | Notes |
|--------|------------------|-------|
| `id`   | string           | Stable; log segments point back to it (`stepId`). |
| `type` | `'work'`         | |
| `name` | string           | Exercise name. May be empty: the run then shows the block's name, else "Work". |
| `dur`  | number (sec)     | **Timed step:** its length. **Rep step:** the *expected* time, used only to estimate the workout length. |
| `reps` | number, optional | If set (1–200), it's a rep step: the run shows the count and waits for **Done** instead of counting down. |
| `toFailure` | `true`, optional | A rep step with no fixed count: as many reps as possible. Never set together with `reps`. On **Done**, the run asks how many reps were done before moving on. |
| `weight` | number, optional | Makes it a **weighted work** step: the load, a whole number (1–500) in `unit`; `0` = not set yet (a new weighted step; runs and logs show no weight). Works with any amount (time, reps, to failure). Inside Intervals, every round uses it. |
| `unit` | `'kg'` \| `'lb'` | Set exactly when `weight` is. |

The editor treats Work and **Weighted work** as two kinds of step (own icon,
own Add card, a weight pill left of the amount), but they're one type: a
weighted step is a Work step with `weight` set (`isWeighted()`).

A step is a **rep step** exactly when `type === 'work' && (reps > 0 || toFailure)`
(`isReps()` in `app.js`).

### Rest

| Field  | Type         | Notes |
|--------|--------------|-------|
| `id`   | string       | Stable. |
| `type` | `'rest'`     | Always shown as "Rest". |
| `dur`  | number (sec) | |

Tapping a step's icon in the editor offers the other kinds (Work, Weighted
work, Rest) and changes it in place (same `id`). Fields the new kind doesn't
have are dropped (a Rest has no `name` or `reps`, plain Work no `weight`); the
editor remembers them in memory (not stored) so changing back restores them
while the app stays open.

### Intervals

| Field    | Type           | Notes |
|----------|----------------|-------|
| `id`     | string         | Stable. |
| `name`   | string         | Defaults to `"Interval N"`. Also the fallback label for its unnamed work steps. |
| `rounds` | number         | 1–99. |
| `restBetween` | number (sec) | Rest **between** rounds (not after the last one). `0` = none. |
| `steps`  | `Step[]`       | At least one. Repeated in order every round. Intervals don't nest. |

### LogEntry

Two sources:

- **Timer** (`source: 'timer'`): one per finished run. It records **what
  actually happened**, so it stays meaningful after the workout is edited or
  deleted. "Get ready" is not included.
- **Manual** (`source: 'manual'`): entered by hand, of a `kind` listed in
  `MANUAL_KINDS` in `app.js`: `'workout'` (sets, no rests), `'run'`
  (distance) or `'surf'`. Nothing in it was measured.

Both can be edited after saving. A timer entry only takes corrections to what
was entered or assumed: its name, and each work segment's `label`, `reps` and
`weight` / `unit`. Its times, and which segments there were, never change.

| Field       | Type          | Notes |
|-------------|---------------|-------|
| `id`        | string        | |
| `source`    | `'timer'` \| `'manual'` | |
| `kind`      | `'workout'` \| `'run'` \| `'surf'` | Always `'workout'` for timer entries. |
| `workoutId` | string, optional | The workout that was run (it may since have been edited or deleted). Always set on timer entries; on a manual workout, only when it started from a plan. |
| `name`      | string        | Copy of the workout name at the time; editable. A new run or surf is called "Run" / "Surf". |
| `status`    | `'done'`      | Only finished runs are logged for now; room for `'cancelled'`. |
| `startedAt` | number (ms)   | Timer: wall-clock start of the first segment (after "Get ready"). Manual: the "When" entered. |
| `endedAt`   | number (ms)   | Timer: wall-clock end of the last segment. Manual: `startedAt + dur`, or `startedAt` when `dur` is `null`. The Log tab, calendar and streak use this. |
| `planned`   | number (ms), timer only | Planned length: sum of the segments' `planned`. |
| `dur`       | number (ms), or `null` | Timer: time actually spent, sum of the segments' `took` (no pauses, no "Get ready"). Manual: as entered; `null` = not known ("Don't know"), shown as "–". |
| `segs`      | `LogSeg[]` / `ManualSet[]` | Timer: the run, segment by segment. Manual workout: its sets. Run / surf: `[]`. |
| `distance`  | number, optional | Run only: as entered (up to two decimals), in `distUnit`. No conversion. |
| `distUnit`  | `'km'` \| `'mi'` | Set exactly when `distance` is. A new run starts in the unit of the latest entry that has one. |
| `createdAt` | number (ms)   | When it was saved (for timer entries from before version 2: `endedAt`). |
| `editedAt`  | number (ms), optional | When it was last edited. Original values aren't kept. |

Timer entries: `endedAt - startedAt - dur` = total time paused.

### LogSeg

One per segment that ran, in order (the flattened plan, see below).

| Field       | Type                 | Notes |
|-------------|----------------------|-------|
| `type`      | `'work'` \| `'rest'` | |
| `label`     | string               | As shown on screen, e.g. "Push-ups". |
| `stepId`    | string, optional     | The Work/Rest it came from. Absent for rest between rounds and for merged rests. |
| `round`     | number, optional     | 1-based round, for steps inside Intervals. |
| `planned`   | number (ms)          | Planned length; for a rep step, the expected time. |
| `reps`      | number, optional     | For rep steps: the planned count; for a set to failure, the count entered after it (absent if it was skipped). |
| `toFailure` | `true`, optional     | The step was a set to failure. |
| `weight`, `unit` | optional        | The weight it was done with, as on Work. |
| `took`      | number (ms)          | Time spent on it, without pauses. |
| `skipped`   | `true`, optional     | Ended early with **Skip** (Done on a rep step doesn't count as skipping). |
| `startedAt` | number (ms)          | Wall-clock start. |
| `endedAt`   | number (ms)          | Wall-clock end. `endedAt - startedAt - took` = time paused in it. |

## From plan to run

When a workout starts, `buildSegments()` flattens it into a list of segments
`{ type: 'prep' | 'work' | 'rest', label, dur, stepId?, round?, reps?, toFailure?, weight?, unit? }`:

1. A `prep` segment ("Get ready", `PREP_SEC`) comes first.
2. Each Step becomes one segment; timed steps with `dur: 0` are skipped (rep
   steps never are).
3. Each Intervals block becomes `rounds` copies of its steps, with a
   rest segment between rounds when `restBetween > 0`.
4. Back-to-back rests merge into one (losing `stepId` / `round`); a rest at
   the very end is dropped.

Labels: a work segment shows the step's name, else the block's name, else
"Work". Names like "Work", "Rest", "Interval 3" count as empty
(`isGenericName()`).

None of this is written back to the plan. While running, each segment also
collects `startedAt`, `took`, `endedAt` and `skipped`; at the end they become
the log entry's `segs` (`logEntry()`).

## Examples

The helpers at the top of `app.js` build valid objects with fresh ids:

```js
work(name, dur)                          // timed work step
rest(dur)                                // rest step
intervals(name, rounds, restBetween, steps)  // Intervals block
```

A rep step is a work step with `reps` added:

```js
{ ...work('Push-ups', 40), reps: 15 }    // 15 push-ups, expected to take ~40s
```

### Simple: 30s plank, then 15 push-ups

```js
{
  id: uid(), name: 'Quick core',
  items: [
    work('Plank', 30),
    rest(20),
    { ...work('Push-ups', 40), reps: 15 },
  ],
}
```

Runs as: Get ready → Plank 0:30 → Rest 0:20 → Push-ups ×15 (until Done).

A set to failure has `toFailure` instead of `reps`:

```js
{ ...work('Pull-ups', 45), toFailure: true }   // as many as possible, ~45s
```

Weighted work adds `weight` and `unit`:

```js
{ ...work('Bench press', 40), reps: 10, weight: 60, unit: 'kg' }
```

### Tabata: 8 × (20s on / 10s off)

```js
{
  id: uid(), name: 'Tabata',
  items: [intervals('Tabata', 8, 10, [work('', 20)])],
}
```

The work step has no name, so each one is labelled "Tabata". The rest between
rounds comes from the block's `rest`, so there's no trailing rest after round 8.

### Circuit with mixed time and reps

```js
{
  id: uid(), name: 'Circuit',
  items: [
    work('Jumping jacks', 120),
    rest(30),
    intervals('Circuit', 3, 60, [
      { ...work('Squats', 45), reps: 20 },
      rest(20),
      { ...work('Push-ups', 40), reps: 15 },
      rest(20),
      work('Plank', 40),
    ]),
  ],
}
```

Estimated length: 120 + 30 + 3 × (45 + 20 + 40 + 20 + 40) + 2 × 60 = 765s
(12:45), plus "Get ready".

### As stored

`workout-timer.version`: `1`

`workout-timer.workouts`:

```json
[
  {
    "id": "k3j9x0a1",
    "name": "Quick core",
    "items": [
      { "id": "p1a2b3c4", "type": "work", "name": "Plank", "dur": 30 },
      { "id": "r5d6e7f8", "type": "rest", "dur": 20 },
      { "id": "u9g0h1i2", "type": "work", "name": "Push-ups", "dur": 40, "reps": 15 }
    ]
  }
]
```

`workout-timer.log`:

```json
[
  {
    "id": "l3m4n5o6", "workoutId": "k3j9x0a1", "name": "Quick core", "status": "done",
    "startedAt": 1795255100000, "endedAt": 1795255212000,
    "planned": 90000, "dur": 97000,
    "segs": [
      { "type": "work", "label": "Plank", "stepId": "p1a2b3c4", "planned": 30000, "took": 30000,
        "startedAt": 1795255100000, "endedAt": 1795255130000 },
      { "type": "rest", "label": "Rest", "stepId": "r5d6e7f8", "planned": 20000, "took": 20000,
        "startedAt": 1795255130000, "endedAt": 1795255165000 },
      { "type": "work", "label": "Push-ups", "stepId": "u9g0h1i2", "planned": 40000, "reps": 15, "took": 47000,
        "startedAt": 1795255165000, "endedAt": 1795255212000 }
    ]
  }
]
```

Here the rest lasted 35s of wall time but `took` 20s: it was paused for 15s.
The push-ups took 47s against an estimate of 40s. (Since version 2 this entry
also has `"source": "timer", "kind": "workout"` and `createdAt`.)

### ManualSet

One per set of a manual workout, in the order entered. The same fields as a
`LogSeg` mean the same things, so the "last time" hint on sets to failure
(matched by `stepId`) works across timer and manual entries.

| Field       | Type                 | Notes |
|-------------|----------------------|-------|
| `type`      | `'work'`             | Manual workouts have no rests. |
| `label`     | string               | The exercise, as entered ("Work" if left empty). |
| `stepId`, `round` | optional       | Set when the set came from a plan (expanded like a run: one set per round). |
| `reps`      | number, optional     | Reps done. For a set to failure, required. |
| `toFailure` | `true`, optional     | It was a set to failure. |
| `weight`, `unit` | optional        | As on Work. |
| `took`      | number (ms), optional | For a timed set (e.g. a 0:30 plank): its length. Rep sets have none. |

A manual run of 5.2 km:

```json
{ "id": "m1a2b3c4", "source": "manual", "kind": "run", "name": "Run", "status": "done",
  "startedAt": 1795300000000, "endedAt": 1795301530000, "dur": 1530000,
  "distance": 5.2, "distUnit": "km", "segs": [], "createdAt": 1795302000000 }
```

## Versions and migrations

`workout-timer.version` says which shape the other two keys are in. The
current version is `SCHEMA_VERSION` in `app.js`. On load, `loadStore()`:

1. **No version** (fresh install, or data from before versioning): see below,
   then writes all three keys at the current version.
2. **Older version `n`:** runs `MIGRATIONS[n]`, `MIGRATIONS[n + 1]`, … up to
   the current version, then writes all three keys.
3. **Current version:** reads the data as is.

To change a stored shape: bump `SCHEMA_VERSION`, add
`MIGRATIONS[old] = (data) => { … }` that upgrades `{ workouts, log }` in place,
update this page, and add an entry to [decisions.md](decisions.md). A shipped
migration is never edited.

| Version | Shape |
|---------|-------|
| 1       | Log entries were all timer runs: no `source`, `kind` or `createdAt`. |
| 2       | As described on this page. Migration: every entry gets `source: 'timer'`, `kind: 'workout'`, `createdAt: endedAt`. |

### Before versioning

Data saved before versioning lived in one `workout-timer-v2` key. It's
converted once and the old keys (`workout-timer-v2`, `workout-timer-plan-v1`,
`workout-timer-ui`) are removed:

- **Workouts are kept:** rests lose `name` / `reps`, Intervals `rest` becomes
  `restBetween`, `type: 'circuit'` becomes `intervals`. Workouts still in an
  even older format (`blocks`) are dropped.
- **The history is dropped:** old entries can't be rebuilt in the new shape.
- With nothing to convert, the app starts with the built-in sample workouts.

## Export files

Workouts and the log can be exported to, and imported from, JSON files:

```
{ "app": "workout-timer", "version": 1, "exportedAt": "2026-11-21T10:00:00.000Z",
  "workouts": Workout[] }          // or "log": LogEntry[]
```

- **Export:** one workout (⋯ menu on the Workouts tab), saved as
  `<name>.workout.json`; or the whole log (⋯ on the Log tab), saved as
  `workout-log-YYYY-MM-DD.json`. On phones this opens the share sheet.
- **`version`** is the `SCHEMA_VERSION` the data is in. A file from an older
  version is upgraded with the same `MIGRATIONS` as stored data. Import refuses
  a file from a newer version, a file without `app: "workout-timer"`, and data
  not in the shapes above.
- **Importing workouts** adds them at the end of the list. They keep their ids,
  so an imported log still points at them, unless any id is already taken
  (e.g. the same workout imported twice): then the copy gets fresh ids, like
  Duplicate. Several files can be picked at once; a file that can't be read is
  skipped (and named in the message) while the others are still imported.
- **Importing a log** merges: entries whose `id` is already in the log are
  skipped, the rest are added and the log is re-sorted by `endedAt`. Nothing
  is overwritten or removed, and importing the same file twice changes nothing.

## Not stored

- Which Intervals blocks are collapsed in the editor (view state only).
- A step's name, reps (or `toFailure`) and weight while its kind is changed to one without them (in memory only).
- The flattened run segments and timer state.

## Open questions

None right now. Settled ones are in [decisions.md](decisions.md).
