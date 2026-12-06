# Show the last set to failure while running it

[← Backlog](README.md)

## Idea

On a set to failure, the run screen shows how it went last time, e.g.
"Last time: 12 reps · 60 kg · 3 Dec".

## Why

A target to beat, right when it matters.

## Options

**What counts as "the same exercise"**

| Option | Pros | Cons |
|---|---|---|
| Same step (`stepId`) | Exact; already used to start the reps wheel after a set to failure. | Only within one workout: Pull-ups in two workouts have separate histories. A duplicated workout starts from nothing. |
| Same exercise name, normalised | Follows the exercise across workouts. | Names drift ("Pull-ups" vs "Pullups"); renaming splits history. |

**What to show**

| Option | Pros | Cons |
|---|---|---|
| Last time | Realistic target; shows trend. | A bad day becomes the target. |
| Best | Clear goal. | Can be far off and discouraging. |
| Both | Full picture. | More text on a screen with little room, especially in landscape. |

## Open questions

- Same step or same name?
- In Intervals: last time's same round, this run's previous round, or both
  ("Round 1 today: 12 · last time: 11")?
- Last time, best, or both?
- Where on the run screen, so it fits in portrait and landscape without
  moving the big text (e.g. replacing or next to "Next: …")?
- Should the reps prompt after the set say whether it beat last time?
- With weighted work: show the weight it was done with? Is "last time" only
  at the same weight?
