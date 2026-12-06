# Personal best and last time on a set to failure

[← Backlog](README.md)

## Idea

While running a set to failure, show under "To failure" (maybe highlighted)
two numbers for that exercise:

- **Personal best**: the most reps ever done in it.
- **Last time**: how many reps were done in it in the previous workout.

E.g. "Best 15 · Last time 12". How exactly it looks is still open.

## Why

A target to beat, right when it matters, and a sense of the trend.

## The main question: what is "the same exercise"?

Both numbers need to find the earlier sets of *this* exercise in the log.
Two parts to settle:

**1. Across workouts**

| Option | Pros | Cons |
|---|---|---|
| Same step (`stepId`) | Exact; already used to start the reps wheel after a set to failure. | Only within one workout: Pull-ups in two workouts have separate histories. A duplicated workout starts from nothing. |
| Same exercise name, normalised (case, spaces, "pull-ups" = "pullups") | Follows the exercise across workouts. | Names drift; renaming a step splits its history. |
| Same step, falling back to the name | Exact when it can be, still works in a new or duplicated workout. | Two rules to explain. |

**2. Rounds inside an Intervals block** (e.g. 5 rounds of push-ups to failure)

| Option | Pros | Cons |
|---|---|---|
| Every round is the same exercise | Simple; best = best of any round. | Round 5 is always compared with a best set fresh in round 1, so it looks bad every time. |
| Match round to round (1st with 1st, 2nd with 2nd…) | Fair: fatigue is the same as last time. | Breaks when the number of rounds changes; best per round is less meaningful. |
| Mixed: personal best over any round, last time from the same round | Each number answers its own question. | Two rules; needs a clear label ("last time, round 2: 10"). |

## Other open questions

- Layout: under "To failure" in portrait, and in landscape where height is
  scarce (check 667×375). Highlighted how?
- With weighted work: is the best only at the same weight? Show the weight
  next to "last time"?
- Should the reps prompt after the set say whether it beat the best or last
  time? (Overlaps with [personal records](personal-records.md).)
- Should a skipped set, or one with no reps entered, count as "last time"?
