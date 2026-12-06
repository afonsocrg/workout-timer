# Go back a step during a run

[← Backlog](README.md)

## Idea

While running a workout, undo an accidental **Skip** or **Done** and return to
the step that was just left.

## Why

One stray tap moves on and there's no way back: the step is lost, its time
in the log is wrong, and the run carries on from the wrong place.

## Options

**How to go back**

| Option | Pros | Cons |
|---|---|---|
| "Undo" toast for a few seconds after Skip / Done | Appears exactly when an accident happens; no permanent button; one tap. | Only right after the tap; misses an accident noticed later (e.g. halfway through the next rest). |
| A permanent back button (‹) next to Cancel / Done / Skip | Always there; can go back several steps. | A fourth control on a crowded row (tight on a small phone in landscape); itself easy to tap by accident. |
| Swipe right on the run screen | No button. | Hidden; swipes happen by accident with sweaty hands; conflicts with the browser's back gesture on iOS. |

**What the step does when you return to it**

| Option | Pros | Cons |
|---|---|---|
| Resume where it was left (time left / reps waiting for Done) | Undoes exactly what happened; the time spent stays counted. | For a timed step, resumes paused or running? |
| Restart it from the beginning | Simple and predictable. | Repeats time already done; wrong if it was nearly finished. |

**What the log records**

| Option | Pros | Cons |
|---|---|---|
| Undo cleanly: the step's segment is reopened and keeps counting (`took` adds up, `skipped` cleared, `endedAt` updated); the segment it went back from is dropped or reset | The log reads as if the accident never happened. | Loses the fact that it happened (probably fine). |
| Keep everything: the left segment stays, the step appears again as a new segment | Nothing is rewritten; an honest trace. | Duplicate rows in the log entry; totals and records (reps, time per step) count the step twice unless they learn to skip them. |

## Open questions

- Which way to go back (toast, button, gesture)? Can it go back more than one
  step?
- Resume or restart? For a timed step, resume running or paused?
- What the log records (clean undo is probably what people expect).
- Time spent in the step it went back *from* (e.g. 5 s into the rest):
  dropped, or added to the step it returns to?
- A set to failure whose reps were already entered: going back clears them,
  and Done asks again?
- Going back across a rest between rounds, or into "Get ready": allowed?
- Should Done / Skip themselves get harder to tap by accident instead (e.g. a
  short hold)? Cheaper, but slows down every normal tap.
