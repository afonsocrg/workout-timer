# Manual log entries

[← Backlog](README.md)

## Idea

Add an entry to the log by hand, for a workout done without the timer (e.g. a
run). It shows in the Log and on the Home calendar like any other.

## Why

The log and calendar are meant to show consistency over time; a workout that
wasn't timed in the app still counts.

## Options

**What the entry is of**

| Option | Pros | Cons |
|---|---|---|
| A free name ("Run") | Covers anything, including activities that aren't workouts in the app. | Typing; names drift (suggest earlier manual names to help). |
| One of the saved workouts | One tap; links to the workout (`workoutId`). | Only for workouts that exist in the app. |
| Both | Covers both cases. | A slightly bigger form. |

**For a saved workout**

| Option | Pros | Cons |
|---|---|---|
| Log it as planned (its steps, planned times and reps) | The entry screen shows the steps. | Claims detail that wasn't measured; could feed records with made-up numbers. |
| Just name + duration | Honest. | No step detail. |

**Where to add it**

| Option | Pros | Cons |
|---|---|---|
| A + on the Log tab | Obvious place. | Needs a date picker. |
| Tapping a day on the Home calendar | Date already chosen. | Today a tap on a day jumps to it in the Log; would need to change. |

## Open questions

- What's entered: name, date and start time, duration? Anything else
  (distance, a note, effort — see [effort feedback](effort-feedback.md))?
- Free name, saved workout, or both?
- For a saved workout: as planned, or just name + duration?
- Where to add it; can it be edited later?
- Data model: entries have `workoutId`, `planned`, `segs`. A manual entry
  probably has `status: 'manual'` (or `manual: true`), no `workoutId` (or an
  optional one) and empty `segs`, with `startedAt` / `endedAt` / `dur` from
  what's entered. Check what code assumes a `workoutId` or non-empty `segs`
  (the log entry screen already copes with no segs).
- Do manual entries count towards [personal records](personal-records.md)?
  Probably not, or only for what was entered. They do count towards the
  streak on Home (it's computed from the log).
