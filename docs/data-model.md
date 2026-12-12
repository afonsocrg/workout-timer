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

LogEntry   = TimerEntry | WorkoutEntry | RunEntry | SurfEntry   // told apart by `type`

  every entry:   { id, type, name, startedAt, endedAt, createdAt, editedAt? }
  TimerEntry     + { type: 'timer',   workoutId, status, planned, dur, segs: LogSeg[] }
  WorkoutEntry   + { type: 'workout', workoutId?, dur | null, sets: LogSet[] }
  RunEntry       + { type: 'run',     dur | null, distance?, distUnit? }
  SurfEntry      + { type: 'surf',    dur | null }

LogSeg     { type, label, stepId?, round?, planned, reps?, toFailure?, weight?, unit?, took, skipped?, startedAt, endedAt }
LogSet     { type: 'work', label, stepId?, round?, reps?, toFailure?, weight?, unit?, took? }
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
| `weight` | number, optional | Makes it a **weighted work** step: the load in `unit`, up to 500, may have decimals (e.g. `7.5`; typed in, kept to 2 decimals); `0` = not set yet (a new weighted step; runs and logs show no weight). Works with any amount (time, reps, to failure). Inside Intervals, every round uses it. |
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

One entry per thing done: a run of the timer, or something entered by hand.
Its **`type`** says which, and each type has its own fields on top of the
common ones. There is no separate "manual" flag: every type except `'timer'`
is entered by hand (they're listed in `MANUAL_TYPES` in `app.js`).

| `type`      | What it is | Its own fields |
|-------------|------------|----------------|
| `'timer'`   | A run of the timer: **what actually happened**, measured. | `workoutId`, `status`, `planned`, `dur`, `segs` |
| `'workout'` | A workout done without the timer, entered by hand. | `workoutId?`, `dur`, `sets` |
| `'run'`     | A run (the sport), entered by hand. | `dur`, `distance?`, `distUnit?` |
| `'surf'`    | A surf session, entered by hand. | `dur` |

All entries count the same everywhere: the Log tab, the calendar, the
streak, the week and month counts, and the "last time" hint on sets to
failure (which reads `segs` and `sets` alike). The user is trusted.

**Common fields** (every type):

| Field       | Type          | Notes |
|-------------|---------------|-------|
| `id`        | string        | |
| `type`      | `'timer'` \| `'workout'` \| `'run'` \| `'surf'` | |
| `name`      | string        | Shown in the Log. Timer: copy of the workout name at the time. A hand-entered workout: the plan's name, or as typed. A new run or surf is called "Run" / "Surf". Always editable. |
| `startedAt` | number (ms)   | Timer: wall-clock start of the first segment (after "Get ready"). By hand: the "When" entered. |
| `endedAt`   | number (ms)   | Timer: wall-clock end of the last segment. By hand: `startedAt + dur`, or `startedAt` when `dur` is `null`. **The Log tab, calendar and streak go by this.** |
| `createdAt` | number (ms)   | When the entry was saved. (Timer entries from before version 2: their `endedAt`.) |
| `editedAt`  | number (ms), optional | When it was last edited. Absent if never edited. The original values aren't kept. |

#### `'timer'`: a run of the timer

One per finished run. It stays meaningful after the workout is edited or
deleted. "Get ready" is not included.

| Field       | Type          | Notes |
|-------------|---------------|-------|
| `workoutId` | string        | The workout that was run (it may since have been edited or deleted). |
| `status`    | `'done'`      | Only finished runs are logged for now; room for `'cancelled'`. |
| `planned`   | number (ms)   | Planned length: sum of the segments' `planned`. |
| `dur`       | number (ms)   | Time actually spent: sum of the segments' `took` (no pauses, no "Get ready"). |
| `segs`      | `LogSeg[]`    | The run, segment by segment, rests included (see below). |

`endedAt - startedAt - dur` = total time paused.

#### `'workout'`: a workout entered by hand

For a workout done without the timer (e.g. from a notepad at the gym). It can
start from a saved workout: its work steps are listed as sets, one per round
(the plan is flattened like a run, see "From plan to run"), with the plan's
name, amount and weight; then anything can be changed before saving.

| Field       | Type          | Notes |
|-------------|---------------|-------|
| `workoutId` | string, optional | The saved workout it started from. Absent when started from scratch. |
| `dur`       | number (ms), or `null` | How long it took, as entered. Starts at the plan's estimated length (rests included). `null` = not known ("Don't know"), shown as "–". |
| `sets`      | `LogSet[]`    | What was done, in order. No rests. May be empty. |

#### `'run'`: a run, entered by hand

| Field       | Type          | Notes |
|-------------|---------------|-------|
| `dur`       | number (ms), or `null` | As entered; `null` = not known. |
| `distance`  | number, optional | As entered, rounded to two decimals, in `distUnit`. Never converted. Absent if not entered. |
| `distUnit`  | `'km'` \| `'mi'` | Set exactly when `distance` is. A new run starts in the unit of the latest entry that has one, else km (no separate preference is stored). |

Pace (time per km or mi) is shown when both `dur` and `distance` are known.
It isn't stored.

#### `'surf'`: a surf session, entered by hand

| Field       | Type          | Notes |
|-------------|---------------|-------|
| `dur`       | number (ms), or `null` | As entered; `null` = not known. |

#### Editing an entry

Any entry can be edited after it's saved (**Edit** on the entry screen).
Saving an edit sets `editedAt`; saving with nothing changed doesn't.

- **Entered by hand** (`workout`, `run`, `surf`): everything can change
  except `type` (and `id`, `workoutId`, `createdAt`).
- **`'timer'`**: only what was entered or assumed rather than measured:
  `name`, and on each **work** segment its `label`, its `reps` (rep steps and
  sets to failure, including adding a count to a skipped set to failure) and
  its `weight` / `unit` (added, changed or removed). Its times (`startedAt`,
  `endedAt`, `dur`, `planned`, every `took`), its rests, and which segments
  there were and in what order never change.

#### Adding a type

Add it to `MANUAL_TYPES` in `app.js` (its label, the name a new one gets, and
whether it has sets or a distance), its fields to `validLogEntry()` and
`saveDraft()`, and a section here. A new optional field on an existing type
can be added without a version bump if older data stays valid; anything else
needs a migration (see "Versions and migrations").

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

### LogSet

One per set of a hand-entered workout (`type: 'workout'`), in the order
entered. Fields that a `LogSeg` also has mean the same thing, so code that
looks at exercises (the "last time" hint, records later) reads both alike.
Unlike a `LogSeg`, a set has no times into the run and is never a rest.

| Field       | Type                 | Notes |
|-------------|----------------------|-------|
| `type`      | `'work'`             | Always: sets are never rests. |
| `label`     | string               | The exercise, as entered ("Work" if left empty). |
| `stepId`    | string, optional     | The plan's Work step it came from. Absent for sets added by hand. Matches the same step in timer runs. |
| `round`     | number, optional     | 1-based round, for steps that were inside Intervals. |
| `reps`      | number (1–200), optional | Reps done. A set has **either** `reps` **or** `took`. |
| `toFailure` | `true`, optional     | It was a set to failure. Only with `reps`. When a workout starts from a plan, its sets to failure start without a count, and it must be entered before saving. |
| `weight`, `unit` | optional        | The weight it was done with, as on Work (may have decimals, `'kg'` or `'lb'`). |
| `took`      | number (ms), optional | A timed set (e.g. a 0:30 plank): how long it lasted. |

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
The push-ups took 47s against an estimate of 40s.

That is version 1. Since version 2 the same entry reads
`{ "id": "l3m4n5o6", "type": "timer", "workoutId": …, "createdAt": 1795255212000 }`
with everything else unchanged.

### Entries entered by hand

A workout from the "Quick core" plan, where the push-ups went better than
planned, with the time not known:

```json
{
  "id": "h7j8k9l0", "type": "workout", "workoutId": "k3j9x0a1", "name": "Quick core",
  "startedAt": 1795340000000, "endedAt": 1795340000000, "dur": null,
  "sets": [
    { "type": "work", "label": "Plank", "stepId": "p1a2b3c4", "took": 30000 },
    { "type": "work", "label": "Push-ups", "stepId": "u9g0h1i2", "reps": 18 }
  ],
  "createdAt": 1795345000000
}
```

A 5.2 km run in 25:30, and a surf, logged later the same day:

```json
{ "id": "m1a2b3c4", "type": "run", "name": "Run",
  "startedAt": 1795300000000, "endedAt": 1795301530000, "dur": 1530000,
  "distance": 5.2, "distUnit": "km", "createdAt": 1795302000000 }

{ "id": "s5t6u7v8", "type": "surf", "name": "Surf",
  "startedAt": 1795310000000, "endedAt": 1795317200000, "dur": 7200000,
  "createdAt": 1795320000000 }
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
`MIGRATIONS[old] = (data) => { … }` that upgrades `{ workouts, log }` from
`old` to `old + 1` (in place; it may replace either list), update this page,
and add an entry to [decisions.md](decisions.md). A shipped migration is
never edited.

The same migrations upgrade **imported files** (see "Export files"): each
migration only knows its own step, and they run in a chain, so a file from
version 1 imported into version 4 goes 1 → 2 → 3 → 4.

| Version | Shape |
|---------|-------|
| 1       | The log held only runs of the timer, with no `type` or `createdAt`. |
| 2       | As described on this page. Migration 1 → 2: every entry gets `type: 'timer'` (right after `id`) and `createdAt: endedAt`. |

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
{ "app": "workout-timer", "version": 2, "exportedAt": "2026-11-21T10:00:00.000Z",
  "workouts": Workout[] }          // or "log": LogEntry[]
```

- **Export:** one workout (⋯ menu on the Workouts tab), saved as
  `<name>.workout.json`; or the whole log (⋯ on the Log tab), saved as
  `workout-log-YYYY-MM-DD.json`. On phones this opens the share sheet.
- **`version`** is the `SCHEMA_VERSION` the data is in. On import, a file
  from an older version is upgraded one version at a time with the same
  `MIGRATIONS` as stored data, then checked. Import refuses a file from a
  newer version (the app needs updating first), a file without
  `app: "workout-timer"`, and data not in the shapes above (each log entry is
  checked against its type's fields).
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
