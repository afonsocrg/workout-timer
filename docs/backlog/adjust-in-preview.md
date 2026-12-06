# Adjust a workout in the preview, just for this run

[← Backlog](README.md)

## Idea

On the preview screen, right before starting, tap a step's reps, time or
weight to change it with the usual wheels. The change applies to the run
about to start; the log records what was actually done.

## Why

Small ad hoc changes (a heavier weight today, fewer reps because you're
tired) without opening the editor and changing the saved workout.

## Options

**Saved to the workout?**

| Option | Pros | Cons |
|---|---|---|
| Never: this run only | Simple; the plan never changes by surprise. | A change you want to keep has to be made again in the editor. |
| Ask after the run ("Keep these changes?") | Decide once you know how it went. | One more prompt at the end; easy to dismiss without reading. |
| A "Save to workout" toggle on the preview | Explicit, decided up front. | One more control on the preview. |

**One round or every round** (the preview lists each round separately)

| Option | Pros | Cons |
|---|---|---|
| The step in every round | Matches the plan's model (one weight per step). | Can't do a one-off pyramid. |
| Just that round | Pyramids / drop sets for one run. | Can't be saved back to the plan, which has no per-round values (see the [decision log](../decisions.md), "Weighted work"). |

## Open questions

- Saved or not, and how?
- One round or every round?
- What can change: reps, time, weight. Also skipping a step, or adding a
  round? (Keep it to amounts and weights at first?)
- How it looks: the right-hand amounts become tappable (a hint that they're
  editable, e.g. a subtle pill), changed values are marked so it's clear the
  run differs from the saved plan, and there's a way to reset.
- Does leaving the preview drop the changes, or keep them until the run
  starts?

## Implementation notes

Edit a copy of the workout (`structuredClone`) and start the run from it, so
the saved workout is untouched. `workoutId` and step ids stay the same, so the
log still links back. Per-round changes would instead edit the flattened
segments (`buildSegments()`).
