# Decision log

Why things are the way they are. Newest first. Add an entry when a choice
changes the data model, a core behaviour, or rules out an obvious alternative.

Format: **date — title**, then *Decision*, *Why*, and (if any) *Consequences*.

---

## 2026-12-12 — Stats on Home

**Decision.** Home is, top to bottom: the stats, the row of workouts, and the
activity heatmap. The month calendar and the streak in the header are gone.
The stats are computed from the log (nothing new is stored):

A 2×2 grid:

- Top left, the **streak**, laid out like the other three: a flame (a
  bit smaller than a ring, centred) where their ring is, then "6 day streak", the streak allowing **1 day off**
  ("15 with 1 day off") and the days since the first workout ("431 since
  start"), so the day counts sit together in a block as tall as a ring. The
  number gets smaller from 100 days on, to fit the column. The two streaks
  come from one function, `streakAllowing(k)`: days in a row back from today
  with up to `k` missed days. Higher `k` and "all time" were left out as
  noise; "all time" is the same as days since the first workout.
- **Last 7 days**, **Last 30 days** and **Since \<first workout's date\>**
  (year shown if not this year), all alike: a ring with the % of days with a
  workout, then workouts and time logged. Since the first workout is the same
  kind of window, just the longest.
- **Activity**, last on the page: a heatmap (18px cells), a column per week (Monday on top, so weekends are
  the bottom rows), oldest on the left, opening at today and scrolling back
  to the first workout. Shade = time logged that day. Tap a day to open it
  in the log.

Rules: a day counts once however many workouts it has. Windows never reach
back past the first workout (20 days in, 20 of 20 is 100%). Today only
counts once it has a workout: until then windows end yesterday, as the
streak already did, so a morning before training doesn't lower anything.
Days come from `endedAt`, like the calendar. Hidden while the log is empty.

**Why.** More than the streak to look at and want to share, without noise:
layouts were tried in `scratch/` (not tracked) over several rounds; rings
for the two windows and a GitHub-style heatmap won. The reward (streak,
numbers) comes first. The calendar answered the same question as the
heatmap ("which days?") for one month only, and was the one place green
meant "worked out" (elsewhere green is a Work step): activity is orange now.
The heatmap is last so that if it ever gets a toggle (heatmap / calendar),
changing it doesn't move anything above it.

**Consequences.**
- On a 390×844 phone everything fits on one screen; smaller phones and
  landscape scroll.
- The heatmap's cells are small tap targets; a day can also be found in the
  Log tab.

## 2026-12-12 — Weights are typed, and can have decimals

**Decision.** Tapping a weight (plan editor, or a set when logging by hand)
opens the sheet with a number field on the decimal keyboard and a kg / lb
switch beside it, instead of a 1–500 number wheel and a unit wheel. `weight`
may now have decimals (`7.5`); a comma works too, and it's kept to two
decimals. Clearing the field leaves the weight not set (`0`).

**Why.** Dumbbells and plates come in halves (7.5 kg, 12.5 lb), which a wheel
of whole numbers can't hold; a wheel of every 0.5 up to 500 would be 1000
items long. Typing is faster for any weight anyway.

**Consequences.**
- Supersedes "Opening the weight wheel and tapping Done keeps the weight it
  shows (20)" (2026-12-06): an unset weight opens empty and stays unset until
  something is typed.
- No schema bump: whole-number weights are still valid. Older versions of the
  app would drop a workout with a decimal weight on import.
- The sheet moves up above the on-screen keyboard (`fitSheet`, via
  `visualViewport`).

## 2026-12-08 — Log: one flat list, dated rows; delete from the entry

**Decision.** The Log tab is one list, newest first, with a heading per year
(the current one too) and no day headings. Each row shows the date ("5 Dec"),
the name and the duration; no clock time. Deleting moved off the row to a Delete
button at the bottom of the entry's view (two taps, as everywhere else).

**Why.** There's usually one workout a day, so a heading per day doubled the
rows for nothing. A trash icon on every row was easy to hit by mistake and
crowded the list; deleting is rare and fits next to the entry's details.

## 2026-12-07 — Step icons: play for Work, dumbbell for Weighted work

**Decision.** Work's icon is an outline play triangle (▷), Weighted work's is
the dumbbell (a bar with plates, Work's icon until now), and Rest keeps the
pause (II). Same icons in the step rows, the Add cards and the Intervals "Add
step" buttons.

**Why.** Both old icons read as weights, and plain work (bodyweight, timed)
shouldn't look like it involves one. Pictures of "exercise" all said
something narrower: a runner says running, a bolt says nothing, a heartbeat
says monitoring, a stopwatch says timed, a flexed arm was too detailed at
18px. Play pairs with Rest's pause: the clock is going, or it's paused. The
dumbbell is then the only picture, for the one kind where equipment matters.

**Consequences.** The start button on Home is also a triangle, but a solid
orange one in a dark circle; the step icon is a green outline in a square
chip. Revisit if they get confused.

---

## 2026-12-06 — Typed log entries: runs, surfs and workouts by hand; editing the log

**Decision.** A log entry has a **`type`**, and each type has its own fields
on top of the common ones (`id`, `type`, `name`, `startedAt`, `endedAt`,
`createdAt`, `editedAt?`):

- `'timer'`: a run of the timer, as before (`workoutId`, `status`, `planned`,
  `dur`, `segs`).
- `'workout'`: a workout entered by hand (`workoutId?`, `dur`, `sets`).
- `'run'`: `dur`, `distance?` in km or mi, as entered.
- `'surf'`: `dur`.

Every type but `'timer'` is entered by hand, with the + on the Log tab (types
listed in `MANUAL_TYPES`). Their `dur` is optional: "Don't know" stores
`null`. A hand-entered workout can start from a plan, also with "Log without
timer" on the preview: the plan is flattened like a run, rests are dropped,
and each set starts with the plan's name, amount and weight, except sets to
failure, which start without a count that must be entered before saving.
Names, amounts, weights and order can all change, and sets can be added or
removed. Any entry can be edited later: hand-entered ones entirely (but not
their type), timer runs only in what was entered or assumed (name, set names,
reps, weights), never in what was measured (times, rests, which segments).
The entry screen shows "Created …" and "Last modified …", muted. Leaving the
editor with changes needs a second tap ("Discard?"). Schema version 2.

**Why.** The log and calendar show consistency, and runs, surfs and
notepad-only gym sessions count too. One `type` field with a schema per type
is the simplest model: a first version had `source` (timer / manual) plus
`kind` (workout / run / surf), two fields for one question, with combinations
that meant nothing (a timer run). A hand-entered workout keeps its sets in
`sets`, not `segs`, because they are a different shape (no times, no rests);
fields both share mean the same, so the "last time" hint reads either.
`status` stays on timer runs only: it's room for cancelled runs, which
doesn't apply to things entered by hand. Starting from a plan makes logging
after the fact a matter of adjusting a few numbers; blank sets to failure
avoid inventing a count. Timer runs are corrected rather than rewritten so
their measured detail stays true. The user is trusted, so every type counts
the same everywhere (stats, streak, the "last time" hint, records when
built).

**Consequences.**
- Import upgrades older files through the chain of `MIGRATIONS` instead of
  refusing them, so backups keep importing after a schema change.
- The distance unit isn't a stored preference: a new run takes the unit of
  the latest entry that has one.
- Runs and surfs have no records. The Log and calendar look the same for
  every type; how they show the types and edited entries is to be reworked
  once there are real examples.
- The original values of an edited entry aren't kept.
- A build older than this one can't read version 2 data.

## 2026-12-06 — Streak on Home

**Decision.** The Home header shows the current streak, right of the title:
an orange flame and a big number, with "day streak" small and muted below.
It counts the days in a row with at least one workout. A day with no workout
yet doesn't break it; it ends only when yesterday had none. It's hidden at 0.
Computed from the log each time (`currentStreak()`), so it stays right when
entries are removed or imported. The fire is the streak's; personal records,
when built, use a yellow star.

**Why.** Plain consecutive days is the simplest streak to understand. The
look was picked from nine variations: "12" then "day streak" reads naturally
and answers "12 what?", and needs no pill background (the first version had
one; it looked heavy).
Allowing rest days was considered but not needed for now. Counting today only
once it's done would show a broken streak every morning.

**Consequences.**
- One rest day resets the streak.

## 2026-12-06 — New steps start blank

**Decision.** New work steps (Add cards, "Add step", a new workout) start
blank: no name (was "Push-ups"), no amount (was 0:30, or 10 reps for weighted
work) and, for weighted work, no weight (was 20 kg). The row shows faint
placeholders ("Exercise", "Set", "– kg") until each is picked. No amount is
stored as `dur: 0`, which runs already skip; no weight as `weight: 0`. Rests
and an Intervals block's rounds and rest keep their defaults.

**Why.** Pre-filled values had to be changed every time, and were easy to
leave by mistake.

**Consequences.**
- An unnamed step runs labelled with its Intervals block's name, else "Work".
- A step whose amount is never set is skipped when the workout runs (and
  isn't in the preview); a workout with nothing set can't be started.
- Opening the weight wheel and tapping Done keeps the weight it shows (20),
  so what you see is what's stored.

## 2026-12-06 — Weighted work

**Decision.** Steps come in three kinds in the editor: Work, **Weighted work**
and Rest (assisted work may follow). Weighted work is a Work step with
`weight` (a whole number, 1–500) and `unit` (`'kg'` or `'lb'`, per step). Its
row shows the weight left of the amount; tapping it opens a number wheel with
a kg / lb wheel to its right. The step's icon now opens a menu of the other
kinds instead of flipping Work ↔ Rest, and the Add section has a Weighted
card. Inside Intervals every round uses the same weight. Preview, run screen
and log show it before the amount ("60 kg · 10 reps"); log segments copy it.

**Why.** A first version put the weight behind a link in the reps / time
picker; it was too hidden and mixed two things in one sheet. A separate kind
makes it obvious which steps carry a weight, and gives the weight its own
control. Stored as optional fields on Work rather than a new `type`, so
everything that handles work steps (runs, totals, the log) keeps working and
existing data stays valid with no migration. Kept simple on purpose: steps of
1, no per-round variation (pyramids, drop sets), no unit conversion.

**Consequences.**
- No schema bump: version 1 data may now contain `weight` / `unit`. Older
  builds ignore them and treat the step as plain work.
- Changing kind is a menu (two taps) rather than one tap.
- On a narrow phone the weight pill leaves less room for the exercise name in
  the editor; preview rows let a long name wrap instead.

## 2026-12-06 — Sets to failure

**Decision.** A Work step can be a set to failure: `toFailure: true` instead of
`reps`. It's the first value of the reps wheel ("Failure", above 1). During a
run it shows "To failure" and waits for **Done**, like a rep step; Done ends the
set and opens the wheel sheet asking how many reps were done. The next segment
starts only once that's answered (Done, or tapping outside the sheet, keeps the
wheel's value; there's no way to leave it blank). The wheel starts at what was
done in the same step earlier in the run, else last time it was logged, else 10.
The log segment gets `toFailure: true` and the entered count in `reps`.

**Why.** A separate flag rather than a sentinel in `reps` (`0`, `'max'`) keeps
`reps` a plain count everywhere, and old data stays valid with no migration, as
when `reps` was added. Reusing `reps` in the log for the entered count means a
log segment's `reps` is always "how many were done" (Skip aside). Asking before
the next segment starts (rather than at the end of the workout) catches the
number while it's fresh, and the rest after it isn't eaten by typing.

**Consequences.**
- No schema bump: version 1 data may now contain `toFailure`. A build older
  than this one treats such a step as timed, by its expected `dur`.
- Skipping a set to failure asks nothing, and logs no `reps`.
- Time spent answering counts toward neither segment (it shows only as a
  wall-clock gap between them).

## 2026-11-21 — Import / export as versioned JSON files

**Decision.** A workout, or the whole log, can be exported to a JSON file
tagged with `app` and the schema `version`, and imported again. Import refuses
files from another version. Imported workouts are added as new workouts,
keeping their ids unless one is already taken (then all are regenerated).
Imported log entries are merged in by `id`; existing entries are never
overwritten or removed.

**Why.** Moving to a new device, backups, and sharing a workout. Merging is
the safe choice for the log: it can't lose history, and since entry ids are
unique, re-importing the same file (or an overlapping backup) is harmless.
Replacing the log was considered, but it destroys data and is easy to do by
mistake. Keeping workout ids when they are free means a log moved alongside
its workouts still links to them (`workoutId`, `stepId`); regenerating them
on a clash keeps ids unique within the store.

**Consequences.**
- After a schema change, older export files can't be imported until import
  runs `MIGRATIONS` too.
- There's no "replace the log" or "export all workouts" yet.

## 2026-11-21 — Versioned storage, split into workouts and log

**Decision.** Storage uses three keys: `workout-timer.version`,
`workout-timer.workouts` and `workout-timer.log`. On load, numbered
migrations bring older data up to the current version (`SCHEMA_VERSION`,
now 1). Data from before versioning is converted once: workouts are kept, the
history is deleted, and the old keys are removed. The older shape-sniffing
migrations (single plan, blocks) are gone.

**Why.** With a version number we always know which migrations to run,
instead of guessing a format from its shape. Splitting the keys means an edit
in the workout editor (saved on every keystroke) rewrites only the workouts,
not a history that keeps growing. Per-workout or per-entry keys were
considered but not needed: both lists are read once at start-up, and the log
is only written when a run finishes or an entry is removed.

**Consequences.**
- The history logged before this change is lost (accepted: it had little detail).
- A build older than this one can't read the new keys.

## 2026-11-21 — The log records each run as it happened

**Decision.** A log entry stores the flattened run: one segment per Work/Rest
actually played, with its label, `stepId`, `round`, planned time, reps, time
taken (`took`, without pauses), `skipped`, and wall-clock `startedAt` /
`endedAt`. The entry has the workout's `startedAt` / `endedAt` (first and last
segment), `planned`, `dur` (sum of `took`) and `status: 'done'`. "Get ready"
is left out.

**Why.** The workout template can change or be deleted after a run, so an entry
that only makes sense next to the template loses its meaning. Storing what
happened also gives real per-step times (e.g. how long 15 push-ups take), and
`stepId` links them across runs. Wall-clock start/end next to `took` shows how
long was spent paused, per step and in total.

**Consequences.**
- All times in the log are in milliseconds (`took`, `planned`, `dur`, and the
  wall-clock `startedAt` / `endedAt`), so they can be compared directly; plan
  durations stay in seconds.
- Roughly 2 KB per 30-segment run, so thousands of runs fit in `localStorage`.
  If space gets tight, `label` can be dropped where `stepId` is set.
- Cancelled runs still aren't logged; `status` leaves room for that.
- Field names are camelCase (`startedAt`, `endedAt`), like the rest of the data.

## 2026-11-21 — Work and Rest are separate step types

**Decision.** `Work { id, type: 'work', name, dur, reps? }` and
`Rest { id, type: 'rest', dur }`. Rests no longer carry `name` or `reps`;
existing data is cleaned on load.

**Why.** A rest stored with work fields (an unused name, leftover reps) is
confusing to read and easy to misuse. The cost is that flipping Work → Rest
would lose the name; the editor keeps it in memory by step id instead, so
flipping back restores it while the app is open.

## 2026-11-21 — Intervals `rest` renamed to `restBetween`

**Decision.** The Intervals field for rest between rounds is `restBetween`.

**Why.** `rest` was also a step type, so `it.rest` read ambiguously. Renamed
while migrating data for the Work/Rest split anyway.

## 2026-11-21 — Intervals don't nest

**Decision.** An Intervals block contains only Work and Rest steps.

**Why.** Intentional, to keep the editor simple. Patterns like
"3 × (5 × 20s / 10s)" are written out as separate blocks.

## 2026-11-21 — Rep steps are an optional `reps` field on Work steps

**Decision.** A Work step becomes rep-based when it has `reps` set. Its `dur`
then holds the expected time. The step picker has a Time | Reps switch (Time by
default); Reps mode shows only a reps wheel, with a quiet "Takes about 0:45 ›"
link under it that swaps in the min/sec wheels for the estimate. (At first all
three wheels showed side by side, but that gave the estimate as much weight as
the reps.)

**Why.** Considered: two Work types, or a mode field on each step. An optional
key is the smallest change: existing data stays valid with no migration, and
everything that only needs a duration (totals, ETA, cards) keeps working by
reading `dur`.

**Consequences.**
- During a run, a rep step shows the count, has no countdown beeps or progress
  bar (hidden, not removed, so the layout doesn't move), and only ends on
  **Done** (the middle button) or Skip. Both move on; the log marks only
  Skip as `skipped`.
- Landing on a rep step while paused resumes the timer (there's no clock to hold).
- The log records how long a rep step actually took, not the estimate.
- `dur` keeps meaning "length" for timed steps and "estimate" for rep steps.
  Reviewed later the same day: kept as is, since it's simple and documented
  (a separate `expectedDur` was considered).

## 2026-11-21 — The editor saves as you edit

**Decision.** Changes are stored immediately; the Save / Start bar and the
"discard changes?" dialog are gone. Duplicate and Delete moved to the Workouts
list (⋯ menu and a two-tap trash button).

**Why.** The draft-until-Save model added a step and a way to lose work.

## 2026-11-21 — Workouts are a list of Work, Rest and Intervals items

**Decision.** Replace "blocks" (every block had rounds, steps, rest between
rounds and rest after) with a list of items: single Work / Rest steps, or
Intervals (named steps repeated N rounds, with rest between rounds). Old
data is migrated on load. Every item and step gets a stable `id`.

**Why.** Most plans are a few single steps plus one repeated block; forcing
everything into blocks made simple plans verbose. Stable ids leave room for
per-step history (e.g. how long a rep step usually takes).

**Consequences.**
- Intervals don't nest.
- "Get ready" became a fixed countdown (`PREP_SEC`) at the start of every run,
  no longer part of the plan, and plan totals exclude it.
- Rests have no name; they're always shown as "Rest".
- Opening a workout shows every Intervals block collapsed, for an overview;
  fold state is not stored.

## 2026-11-16 — Stop needs a second tap

**Decision.** Stopping (now "Cancel") a running workout needs a confirming tap
within 3 seconds; the timer keeps running meanwhile.

**Why.** A stray tap mid-workout threw the whole session away.

## 2026-11-16 — Resume audio after the app is backgrounded

**Decision.** Resume the `AudioContext` on return to the app, before each
chime, and on the next touch.

**Why.** iOS suspends it in the background and never resumes it, so beeps went
silent for the rest of the workout.

## 2026-11-15 — One label per interval

**Decision.** The run screen shows a single label: the step's name, else the
block's name, else Work / Rest. Generic names ("Work", "Interval 3") count as
empty.

**Why.** Showing block and step names together was noisy; the background colour
already says work vs rest.

## 2026-11-14 — Completed workouts are logged

**Decision.** Each finished workout appends `{ id, at, workoutId, name, dur }`
to `store.log`, shown in the Log tab and the Home calendar.

**Why.** To see consistency over time. The name is copied so the log still reads
well after a workout is renamed or deleted.

## 2026-11-14 — Plain HTML/CSS/JS PWA, data in `localStorage`

**Decision.** No framework, no build step, no backend. Installable and offline
via a network-first service worker; data stays on the device.

**Why.** It's a small personal tool; this keeps it trivial to deploy (static
hosting) and to change.

**Consequences.** No sync between devices; clearing site data loses workouts
and history.
