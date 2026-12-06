# Personal records: 🔥 on the calendar and the log

[← Backlog](README.md)

## Idea

When a run beats a personal record, the Home calendar shows a fire icon on
that day, and the Log shows one before that workout.

## Why

Makes progress visible and motivating at a glance.

## Options

**What is a record** (could start with one or two)

| Candidate | Pros | Cons |
|---|---|---|
| Most reps in a set to failure (per exercise) | Directly measured; the clearest "I got stronger". | Only for sets to failure. |
| Heaviest weight for a number of reps | The classic lifting record. | Needs weighted work, and a rule for "a number of reps" (exact, or at least?). |
| Fastest time for a whole workout | Works for timed circuits. | Only meaningful when reps steps vary; timed steps always take the same. |
| Most total reps in a workout | Simple. | Rewards rushing; changes when the workout is edited. |

**Computed or stored**

| Option | Pros | Cons |
|---|---|---|
| Computed from the log when shown | Always consistent, even after removing or importing entries. | Work on every render (probably cheap: a pass over the log). |
| Stored on the entry when the run ends | No work later; a snapshot of the moment. | Goes stale when earlier entries are removed or imported. |

## Open questions

- Which records count at first?
- Per exercise (by name or `stepId`) or per workout? (Same question as in
  [last set to failure](last-set-to-failure.md).)
- Computed or stored?
- Does the first time ever doing an exercise count? (Probably not, or every
  first run is on fire.)
- Ties: a record only when strictly beaten?
- Say which record was beaten ("Pull-ups: 14 reps, best was 12") on the log
  entry screen, and on the done screen right after the run?
- With weighted work: records per weight, or heaviest weight for N reps?
- Do [manual entries](manual-log-entries.md) count?
